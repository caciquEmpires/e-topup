import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import Stripe from 'stripe';
import type {
  StripeAdminOverview,
  StripePublicStatus,
  WalletCurrency,
} from '../types/client.ts';
import { WALLET_CURRENCIES } from '../utils/clientMath.ts';
import { createRateLimiter } from '../utils/rateLimit.ts';
import {
  buildDeterministicStripeDepositId,
  computeStripeTopupQuote,
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  detectClientTopupTampering,
  extractStripeSettlementSnapshot,
  resolveFxRatesFromSettings,
  StripeTopupValidationError,
  validateAdminStripeConfigUpdate,
  validateStripeRuntimeMode,
} from '../utils/stripeTopup.ts';
import {
  isFirestorePermissionError,
  type StripeWalletStore,
  type StripeWebhookAction,
} from './stripeWalletStore.ts';

export interface StripeAuthenticatedRequest extends Request {
  userUid?: string;
  userEmail?: string;
  userName?: string;
  adminUid?: string;
  adminEmail?: string;
}

export interface StripeEnvConfig {
  secretKey?: string;
  webhookSecret?: string;
  stripeMode?: string;
  appUrl?: string;
}

export interface StripeRouterDeps {
  store: StripeWalletStore;
  stripeClientFactory?: (secretKey: string) => Stripe;
  getEnv?: () => StripeEnvConfig;
  requireVerifiedUser: RequestHandler;
  requireVerifiedAdmin: RequestHandler;
}

function defaultStripeFactory(secretKey: string): Stripe {
  return new Stripe(secretKey);
}

function readEnvDefault(): StripeEnvConfig {
  return {
    secretKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    stripeMode: process.env.STRIPE_MODE,
    appUrl: process.env.APP_URL,
  };
}

function resolvePublicBaseUrl(req: Request, configuredAppUrl?: string): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }
  const cleanConfigured = (configuredAppUrl || '').trim();
  if (
    cleanConfigured &&
    cleanConfigured !== 'MY_APP_URL' &&
    /^https?:\/\//i.test(cleanConfigured)
  ) {
    return cleanConfigured.replace(/\/+$/, '');
  }
  const host = typeof req.get('host') === 'string' ? req.get('host') : '';
  const proto = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  if (host) {
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

function extractDepositIdFromMetadata(
  meta: Record<string, string | undefined> | null | undefined,
  clientRefId?: string | null
): string | undefined {
  const fromMeta = meta?.depositId?.trim();
  if (fromMeta) return fromMeta;
  const fromRef = clientRefId?.trim();
  if (fromRef) return fromRef;
  return undefined;
}

async function enrichWebhookEventData(
  stripeClient: Stripe | null,
  event: Stripe.Event
): Promise<{
  action: StripeWebhookAction;
  depositId?: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  stripeChargeId?: string;
  snapshot: ReturnType<typeof extractStripeSettlementSnapshot> | null;
  disputeStatus?: string;
  failureReason?: string;
}> {
  const eventType = event.type;

  if (
    eventType === 'checkout.session.completed' ||
    eventType === 'checkout.session.async_payment_succeeded' ||
    eventType === 'checkout.session.async_payment_failed' ||
    eventType === 'checkout.session.expired'
  ) {
    let session = event.data.object as Stripe.Checkout.Session;
    const initialPiId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;

    // Retrieve expanded session on paid events to capture balance_transaction fee / FX rate
    if (
      stripeClient &&
      session.id &&
      (eventType === 'checkout.session.completed' ||
        eventType === 'checkout.session.async_payment_succeeded')
    ) {
      try {
        session = await stripeClient.checkout.sessions.retrieve(session.id, {
          expand: ['payment_intent.latest_charge.balance_transaction'],
        });
      } catch {
        // Fallback cleanly to the webhook payload object if retrieval fails
      }
    }

    const depositId = extractDepositIdFromMetadata(
      session.metadata ?? undefined,
      session.client_reference_id
    );
    const snapshot = extractStripeSettlementSnapshot({ session });
    const paymentIntentId = snapshot.stripePaymentIntentId || initialPiId || '';

    let action: StripeWebhookAction = 'noop';
    let failureReason = '';
    if (eventType === 'checkout.session.completed') {
      action = session.payment_status === 'paid' ? 'credit' : 'pending';
    } else if (eventType === 'checkout.session.async_payment_succeeded') {
      action = 'credit';
    } else if (eventType === 'checkout.session.async_payment_failed') {
      action = 'fail';
      failureReason = 'Paiement bancaire asynchrone refusé par Stripe.';
    } else if (eventType === 'checkout.session.expired') {
      action = 'expire';
    }

    return {
      action,
      depositId,
      stripeSessionId: session.id,
      stripePaymentIntentId: paymentIntentId,
      stripeChargeId: snapshot.stripeChargeId,
      snapshot,
      failureReason,
    };
  }

  if (eventType === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    let balanceTx: Stripe.BalanceTransaction | null = null;
    if (stripeClient && typeof charge.balance_transaction === 'string') {
      try {
        balanceTx = await stripeClient.balanceTransactions.retrieve(charge.balance_transaction);
      } catch {
        balanceTx = null;
      }
    }
    const snapshot = extractStripeSettlementSnapshot({
      charge,
      balanceTransaction: balanceTx ?? undefined,
    });
    return {
      action: 'refund',
      depositId: extractDepositIdFromMetadata(charge.metadata ?? undefined),
      stripePaymentIntentId: snapshot.stripePaymentIntentId,
      stripeChargeId: charge.id,
      snapshot,
    };
  }

  if (eventType === 'charge.dispute.created' || eventType === 'charge.dispute.closed') {
    const dispute = event.data.object as Stripe.Dispute;
    const chargeId =
      typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id || '';
    const piId =
      typeof dispute.payment_intent === 'string'
        ? dispute.payment_intent
        : dispute.payment_intent?.id || '';
    return {
      action: eventType === 'charge.dispute.created' ? 'dispute_created' : 'dispute_closed',
      depositId: extractDepositIdFromMetadata(dispute.metadata ?? undefined),
      stripePaymentIntentId: piId,
      stripeChargeId: chargeId,
      snapshot: null,
      disputeStatus: dispute.status,
    };
  }

  return {
    action: 'noop',
    snapshot: null,
  };
}

export function createStripeWebhookHandler(deps: {
  store: StripeWalletStore;
  stripeClientFactory?: (secretKey: string) => Stripe;
  getEnv?: () => StripeEnvConfig;
}): RequestHandler {
  const factory = deps.stripeClientFactory ?? defaultStripeFactory;
  const getEnv = deps.getEnv ?? readEnvDefault;

  return async (req: Request, res: Response): Promise<void> => {
    const env = getEnv();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode,
      secretKey: env.secretKey,
      webhookSecret: env.webhookSecret,
    });

    const webhookSecret = (env.webhookSecret || '').trim();
    const secretKey = (env.secretKey || '').trim();
    if (!runtime.modeValid || !webhookSecret) {
      res.status(503).json({
        error: runtime.error || 'Webhook Stripe non configuré côté serveur.',
      });
      return;
    }

    const sig = req.headers['stripe-signature'];
    if (typeof sig !== 'string' || !sig.trim()) {
      res.status(400).json({ error: 'En-tête stripe-signature manquant.' });
      return;
    }

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({
        error: 'Corps brut requis pour la vérification cryptographique Stripe.',
      });
      return;
    }

    const stripeClient = factory(secretKey || 'sk_test_webhook_verify_only');
    let event: Stripe.Event;
    try {
      event = stripeClient.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch {
      res.status(400).json({ error: 'Signature webhook Stripe invalide.' });
      return;
    }

    // Only log event.id and event.type — never log secrets, headers, tokens, or raw payload
    console.info(`[stripe-webhook] received event=${event.id} type=${event.type}`);

    try {
      const enriched = await enrichWebhookEventData(
        secretKey ? stripeClient : null,
        event
      );

      if (enriched.action === 'noop') {
        res.json({ received: true, ignored: true, eventId: event.id });
        return;
      }

      const result = await deps.store.processStripeWebhookEventAtomic({
        eventId: event.id,
        eventType: event.type,
        action: enriched.action,
        depositId: enriched.depositId,
        stripeSessionId: enriched.stripeSessionId,
        stripePaymentIntentId: enriched.stripePaymentIntentId,
        stripeChargeId: enriched.stripeChargeId,
        snapshot: enriched.snapshot,
        disputeStatus: enriched.disputeStatus,
        failureReason: enriched.failureReason,
      });

      res.json({
        received: true,
        eventId: event.id,
        ...result,
      });
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        res.status(503).json({
          error:
            'Base Firestore inaccessible depuis le serveur (7 PERMISSION_DENIED IAM). Stripe réessaiera automatiquement le webhook.',
        });
        return;
      }
      console.error(`[stripe-webhook] processing failed for event=${event.id}:`, err);
      res.status(500).json({ error: 'Erreur interne lors du traitement du webhook Stripe.' });
    }
  };
}

export function createStripeApiRouter(deps: StripeRouterDeps): express.Router {
  const router = express.Router();
  const factory = deps.stripeClientFactory ?? defaultStripeFactory;
  const getEnv = deps.getEnv ?? readEnvDefault;
  const checkoutRateLimiter = createRateLimiter({ windowMs: 60_000, max: 8 });

  async function buildPublicStatus(): Promise<{
    status: StripePublicStatus;
    runtime: ReturnType<typeof validateStripeRuntimeMode>;
    health: Awaited<ReturnType<StripeWalletStore['probeHealth']>>;
  }> {
    const env = getEnv();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode,
      secretKey: env.secretKey,
      webhookSecret: env.webhookSecret,
    });

    const health = await deps.store.probeHealth();
    let cfg = { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
    let settings = null;
    if (health.ok) {
      [cfg, settings] = await Promise.all([
        deps.store.getPaymentConfig(),
        deps.store.getStoreSettings(),
      ]);
    }
    const fx = resolveFxRatesFromSettings(settings);
    const configured =
      runtime.modeValid && runtime.secretConfigured && runtime.webhookSecretConfigured;

    let blockReason: string | null = null;
    if (!health.ok) {
      blockReason = health.error;
    } else if (!configured) {
      blockReason = runtime.error;
    } else if (!cfg.active) {
      blockReason = 'Le paiement par carte Stripe est actuellement désactivé par l’administrateur.';
    }

    const status: StripePublicStatus = {
      available: health.ok && configured && cfg.active,
      active: cfg.active,
      mode: runtime.mode,
      configured,
      adminFirestoreReady: health.ok,
      blockReason,
      minUsd: cfg.minUsd,
      maxUsd: cfg.maxUsd,
      feePercent: cfg.feePercent,
      feeFixedUsd: cfg.feeFixedUsd,
      minFeeUsd: cfg.minFeeUsd,
      maxFeeUsd: cfg.maxFeeUsd,
      adaptivePricingEnabled: cfg.adaptivePricingEnabled,
      dopPerUsd: fx.dopPerUsd,
      htgPerUsd: fx.htgPerUsd,
    };

    return { status, runtime, health };
  }

  router.get('/stripe/config', async (_req: Request, res: Response) => {
    try {
      const { status } = await buildPublicStatus();
      res.json(status);
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        const env = getEnv();
        const runtime = validateStripeRuntimeMode({
          stripeModeEnv: env.stripeMode,
          secretKey: env.secretKey,
          webhookSecret: env.webhookSecret,
        });
        const fallbackStatus: StripePublicStatus = {
          available: false,
          active: false,
          mode: runtime.mode,
          configured:
            runtime.modeValid && runtime.secretConfigured && runtime.webhookSecretConfigured,
          adminFirestoreReady: false,
          blockReason:
            'Accès Firestore serveur bloqué (7 PERMISSION_DENIED IAM). Vérifiez les permissions du compte de service.',
          minUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.minUsd,
          maxUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.maxUsd,
          feePercent: DEFAULT_STRIPE_PAYMENT_CONFIG.feePercent,
          feeFixedUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.feeFixedUsd,
          minFeeUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.minFeeUsd,
          maxFeeUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.maxFeeUsd,
          adaptivePricingEnabled: DEFAULT_STRIPE_PAYMENT_CONFIG.adaptivePricingEnabled,
          dopPerUsd: resolveFxRatesFromSettings(null).dopPerUsd,
          htgPerUsd: resolveFxRatesFromSettings(null).htgPerUsd,
        };
        res.json(fallbackStatus);
        return;
      }
      res.status(500).json({ error: 'Impossible de charger la configuration Stripe.' });
    }
  });

  router.post(
    '/stripe/checkout-session',
    deps.requireVerifiedUser,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      const uid = req.userUid || '';
      const email = req.userEmail || '';
      if (!uid || !email) {
        res.status(401).json({ error: 'Compte utilisateur Google vérifié requis.' });
        return;
      }

      if (!checkoutRateLimiter.consume(uid)) {
        res.setHeader('Retry-After', String(checkoutRateLimiter.retryAfterSeconds(uid)));
        res.status(429).json({
          error: 'Trop de tentatives de paiement. Patientez quelques instants.',
        });
        return;
      }

      const tamperingError = detectClientTopupTampering(req.body);
      if (tamperingError) {
        res.status(400).json({ error: tamperingError });
        return;
      }

      const body = req.body as {
        currency?: unknown;
        creditAmount?: unknown;
        idempotencyKey?: unknown;
        clientName?: unknown;
      };

      const requestedCurrency =
        typeof body.currency === 'string' &&
        WALLET_CURRENCIES.includes(body.currency.trim().toUpperCase() as WalletCurrency)
          ? (body.currency.trim().toUpperCase() as WalletCurrency)
          : ('' as WalletCurrency);

      const requestedCreditAmount = Number(body.creditAmount);
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' &&
        /^[a-zA-Z0-9_-]{6,64}$/.test(body.idempotencyKey.trim())
          ? body.idempotencyKey.trim()
          : undefined;

      const env = getEnv();
      const runtime = validateStripeRuntimeMode({
        stripeModeEnv: env.stripeMode,
        secretKey: env.secretKey,
        webhookSecret: env.webhookSecret,
      });

      if (!runtime.modeValid || !runtime.secretConfigured || !runtime.webhookSecretConfigured) {
        res.status(503).json({
          error: runtime.error || 'Paiement par carte Stripe non configuré côté serveur.',
        });
        return;
      }

      const health = await deps.store.probeHealth();
      if (!health.ok) {
        res.status(503).json({
          error:
            health.error ||
            'Service de paiement temporairement indisponible (accès Firestore serveur requis).',
        });
        return;
      }

      try {
        const [config, settings] = await Promise.all([
          deps.store.getPaymentConfig(),
          deps.store.getStoreSettings(),
        ]);

        if (!config.active) {
          res.status(403).json({
            error: 'Le paiement par carte Stripe est actuellement désactivé.',
          });
          return;
        }

        const quote = computeStripeTopupQuote({
          requestedCurrency,
          requestedCreditAmount,
          settings,
          config,
        });

        const depositId = buildDeterministicStripeDepositId(uid, idempotencyKey);
        const existing = await deps.store.getDepositByIdForUser(depositId, uid);
        if (existing && existing.stripeSessionId && existing.status === 'CREE') {
          const stripe = factory((env.secretKey || '').trim());
          const existingSession = await stripe.checkout.sessions.retrieve(existing.stripeSessionId);
          if (existingSession.url && existingSession.status === 'open') {
            res.json({
              depositId: existing.id,
              sessionId: existingSession.id,
              url: existingSession.url,
              quote,
            });
            return;
          }
        }

        const clientName =
          typeof body.clientName === 'string' && body.clientName.trim()
            ? body.clientName.trim().slice(0, 120)
            : req.userName || email.split('@')[0] || 'Client E-TOPUP';

        if (!existing) {
          await deps.store.createGatewayDeposit({
            id: depositId,
            ownerUid: uid,
            clientEmail: email,
            clientName,
            quote,
            adaptivePricingEnabled: config.adaptivePricingEnabled,
          });
        }

        const baseUrl = resolvePublicBaseUrl(req, env.appUrl);
        const successUrl = `${baseUrl}/?stripe_topup=success&topup_id=${encodeURIComponent(depositId)}`;
        const cancelUrl = `${baseUrl}/?stripe_topup=cancel&topup_id=${encodeURIComponent(depositId)}`;

        const stripe = factory((env.secretKey || '').trim());
        const metadata = {
          depositId,
          ownerUid: uid,
          requestedCurrency: quote.requestedCurrency,
          requestedCreditAmount: String(quote.requestedCreditAmount),
          usdReferenceAmount: quote.usdReferenceAmount.toFixed(2),
          clientFeeUsd: quote.clientFeeUsd.toFixed(2),
        };

        try {
          const session = await stripe.checkout.sessions.create(
            {
              mode: 'payment',
              adaptive_pricing: {
                enabled: config.adaptivePricingEnabled,
              },
              client_reference_id: depositId,
              customer_email: email,
              metadata,
              payment_intent_data: {
                metadata,
              },
              line_items: [
                {
                  quantity: 1,
                  price_data: {
                    currency: 'usd',
                    unit_amount: quote.totalChargeUsdCents,
                    product_data: {
                      name: `Recharge portefeuille E-TOPUP (${quote.requestedCreditAmount} ${quote.requestedCurrency})`,
                      description:
                        quote.clientFeeUsd > 0
                          ? `Crédit ${quote.requestedCreditAmount} ${quote.requestedCurrency} + frais ${quote.clientFeeUsd.toFixed(2)} USD`
                          : `Crédit exact ${quote.requestedCreditAmount} ${quote.requestedCurrency}`,
                    },
                  },
                },
              ],
              success_url: successUrl,
              cancel_url: cancelUrl,
            },
            idempotencyKey ? { idempotencyKey: `etp-cs-${uid}-${idempotencyKey}`.slice(0, 120) } : undefined
          );

          await deps.store.attachStripeSessionToDeposit(depositId, session.id, session.id);
          res.status(201).json({
            depositId,
            sessionId: session.id,
            url: session.url,
            quote,
          });
        } catch (stripeErr) {
          const reason =
            stripeErr instanceof Error ? stripeErr.message : 'Erreur création session Stripe.';
          await deps.store.markGatewayDepositFailedCreation(depositId, reason);
          res.status(502).json({
            error: `Impossible d'initialiser Stripe Checkout : ${reason}`,
          });
        }
      } catch (err) {
        if (err instanceof StripeTopupValidationError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error:
              'Accès Firestore serveur refusé (7 PERMISSION_DENIED IAM). Aucun dépôt créé.',
          });
          return;
        }
        res.status(500).json({ error: 'Erreur lors de la préparation du paiement Stripe.' });
      }
    }
  );

  // Strict read-only status endpoint: NEVER credits a wallet.
  router.get(
    '/stripe/topups/:id',
    deps.requireVerifiedUser,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      const uid = req.userUid || '';
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!/^[a-zA-Z0-9_-]{3,128}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant de recharge invalide.' });
        return;
      }

      try {
        const deposit = await deps.store.getDepositByIdForUser(id, uid);
        if (!deposit) {
          res.status(404).json({ error: 'Recharge introuvable.' });
          return;
        }
        res.json({ deposit });
      } catch (err) {
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error: 'Accès Firestore serveur bloqué (7 PERMISSION_DENIED IAM).',
          });
          return;
        }
        res.status(500).json({ error: 'Erreur lecture statut recharge.' });
      }
    }
  );

  // Safe cancel transition when user cancels in Checkout (never touches wallet/ledger)
  router.post(
    '/stripe/topups/:id/cancel',
    deps.requireVerifiedUser,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      const uid = req.userUid || '';
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!/^[a-zA-Z0-9_-]{3,128}$/.test(id)) {
        res.status(400).json({ error: 'Identifiant de recharge invalide.' });
        return;
      }

      try {
        const existing = await deps.store.getDepositByIdForUser(id, uid);
        if (!existing) {
          res.status(404).json({ error: 'Recharge introuvable.' });
          return;
        }
        if (existing.status !== 'CREE') {
          res.json({ deposit: existing });
          return;
        }

        const env = getEnv();
        const secretKey = (env.secretKey || '').trim();
        if (secretKey && existing.stripeSessionId) {
          try {
            const stripe = factory(secretKey);
            const sess = await stripe.checkout.sessions.retrieve(existing.stripeSessionId);
            if (sess.payment_status === 'paid') {
              res.json({ deposit: existing });
              return;
            }
          } catch {
            // Proceed to local cancel state if session already unreachable
          }
        }

        const updated = await deps.store.markGatewayDepositCancelled(id, uid);
        res.json({ deposit: updated ?? existing });
      } catch (err) {
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error: 'Accès Firestore serveur bloqué (7 PERMISSION_DENIED IAM).',
          });
          return;
        }
        res.status(500).json({ error: 'Erreur lors de l’annulation.' });
      }
    }
  );

  router.get(
    '/admin/stripe/overview',
    deps.requireVerifiedAdmin,
    async (_req: StripeAuthenticatedRequest, res: Response) => {
      try {
        const [{ status, runtime, health }] = await Promise.all([buildPublicStatus()]);
        let config = { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
        let recentDeposits = [] as StripeAdminOverview['recentDeposits'];
        if (health.ok) {
          [config, recentDeposits] = await Promise.all([
            deps.store.getPaymentConfig(),
            deps.store.listRecentGatewayDepositsAdmin(40),
          ]);
        }

        const overview: StripeAdminOverview = {
          status,
          secretConfigured: runtime.secretConfigured,
          webhookSecretConfigured: runtime.webhookSecretConfigured,
          modeValid: runtime.modeValid,
          modeError: runtime.error,
          adminFirestoreError: health.error,
          config,
          recentDeposits,
        };
        res.json(overview);
      } catch (err) {
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error: 'Accès Firestore Admin bloqué (7 PERMISSION_DENIED IAM).',
          });
          return;
        }
        res.status(500).json({ error: 'Erreur chargement vue Stripe Admin.' });
      }
    }
  );

  router.put(
    '/admin/stripe/config',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      const validated = validateAdminStripeConfigUpdate(req.body);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      try {
        const saved = await deps.store.savePaymentConfig(
          validated.config,
          req.adminEmail || 'admin@e-topup.local'
        );
        res.json({ config: saved });
      } catch (err) {
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error:
              'Impossible d’enregistrer la configuration Stripe dans paymentConfig/stripe : le compte de service serveur n’a pas encore l’autorisation Firestore IAM (7 PERMISSION_DENIED).',
          });
          return;
        }
        res.status(500).json({ error: 'Erreur enregistrement configuration Stripe.' });
      }
    }
  );

  // Router-scoped JSON error fallback
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof StripeTopupValidationError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  });

  return router;
}
