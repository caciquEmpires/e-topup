import { issueCheckoutReturn, readCheckoutReturn } from './checkoutReturn.ts';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import Stripe from 'stripe';
import type {
  PublicCatalogItem,
  StripeAdminOverview,
  StripeAdminTxStatus,
  StripeCheckoutMethodChoice,
  StripePublicStatus,
  StripeTransaction,
  StripeTransactionFlow,
  WalletCurrency,
} from '../types/client.ts';
import { WALLET_CURRENCIES } from '../utils/clientMath.ts';
import { createRateLimiter } from '../utils/rateLimit.ts';
import {
  buildDeterministicStripeDepositId,
  buildDeterministicStripeTxId,
  buildInternalStripeRef,
  canCreditRealWalletFromStripeTx,
  canTriggerRealHexzOrderFromStripeTx,
  computeStripeProductQuote,
  computeStripeTopupQuote,
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  detectClientTopupTampering,
  evaluateStripeSessionForAdmin,
  extractStripeSettlementSnapshot,
  fromStripeMinorUnits,
  resolveFxRatesFromSettings,
  resolveStripeKeysFromEnv,
  StripeTopupValidationError,
  validateAdminStripeConfigUpdate,
  validateStripeRuntimeMode,
} from '../utils/stripeTopup.ts';
import { StripeRuleLimit, StripeWriteConflict, type StripeCheckoutStore } from './stripeRestStore.ts';
import {
  isFirestorePermissionError,
  type StripeWalletStore,
  type StripeWebhookAction,
} from './stripeWalletStore.ts';

export interface StripeAuthenticatedRequest extends Request {
  userUid?: string;
  userEmail?: string;
  userName?: string;
  userToken?: string;
  adminUid?: string;
  adminEmail?: string;
  adminToken?: string;
}

export interface StripeEnvConfig {
  mode?: 'test' | 'live';
  secretKey?: string;
  publishableKey?: string;
  webhookSecret?: string;
  stripeMode?: string;
  appUrl?: string;
}

export interface LiveHexzFulfillResult {
  hexzOrderId?: string;
  hexzReferenceCode?: string;
  deliveredCodes?: string[];
  fulfillmentStatus: 'EN_ATTENTE' | 'EN_COURS' | 'LIVRE' | 'ECHEC';
  fulfillmentError?: string;
}

export interface StripeRouterDeps {
  store?: StripeWalletStore | null;
  txStore?: StripeCheckoutStore | null;
  triggerLiveHexzOrder?: (params: {
    orderId: string;
    ownerUid: string;
    hexzProductId: string;
    quantity: number;
    targetPayload?: Record<string, string>;
    giftMessage?: string;
  }) => Promise<LiveHexzFulfillResult>;
  stripeClientFactory?: (secretKey: string) => Stripe;
  getEnv?: () => StripeEnvConfig;
  requireVerifiedUser: RequestHandler;
  requireVerifiedAdmin: RequestHandler;
}

function defaultStripeFactory(secretKey: string): Stripe {
  return new Stripe(secretKey);
}

function readEnvDefault(): StripeEnvConfig {
  const resolved = resolveStripeKeysFromEnv(process.env);
  return {
    mode: resolved.mode,
    stripeMode: resolved.mode,
    secretKey: resolved.secretKey,
    publishableKey: resolved.publishableKey,
    webhookSecret: resolved.webhookSecret,
    appUrl: resolved.appUrl,
  };
}

// Cookies for the return check belong to the checkout origin. Never take a
// redirect destination from Origin, Referer or X-Forwarded-Host.
function checkoutOrigin(req: Request, configuredAppUrl?: string): string | null {
  const configured = configuredAppUrl?.trim();
  const pinned = configured && configured !== 'MY_APP_URL';
  const host = req.get('host');
  const origin = req.get('origin');
  if (!pinned && (!host || !origin || /[\\/?#@\s]/.test(host))) return null;
  try {
    const scheme = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    const target = new URL(pinned ? configured : `${scheme}://${host}`);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if ((target.protocol !== 'https:' && !(local && target.protocol === 'http:')) ||
        target.username || target.password || target.pathname !== '/' || target.search || target.hash ||
        (origin !== undefined && origin !== target.origin)) return null;
    return target.origin;
  } catch {
    return null;
  }
}

function sanitizePaymentMethodChoice(raw: unknown): StripeCheckoutMethodChoice {
  return raw === 'crypto' ? 'crypto' : 'card';
}

function sanitizeTargetPayloadInput(
  raw: unknown,
  item: PublicCatalogItem
): { targetPayload?: Record<string, string>; targetPayloadJson: string } {
  let cleanObj: Record<string, string> | undefined;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        clean[k.trim().slice(0, 48)] = v.trim().slice(0, 160);
      }
    }
    if (Object.keys(clean).length > 0) {
      cleanObj = clean;
    }
  }
  if (item.requiresTarget && (!cleanObj || Object.keys(cleanObj).length === 0)) {
    throw new StripeTopupValidationError(
      'Veuillez renseigner les informations du compte ou joueur cible pour ce produit.',
      400,
      'missing_target_payload'
    );
  }
  return {
    targetPayload: cleanObj,
    targetPayloadJson: cleanObj ? JSON.stringify(cleanObj).slice(0, 480) : '',
  };
}

function isStripeUnsupportedCryptoError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /crypto|payment_method_types|not activated|unsupported payment method/i.test(msg);
}

async function createCheckoutSessionSafe(params: {
  stripe: Stripe;
  paymentMethodChoice: StripeCheckoutMethodChoice;
  enableCryptoUsdc: boolean;
  adaptivePricingEnabled: boolean;
  clientReferenceId: string;
  customerEmail: string;
  metadata: Record<string, string>;
  productName: string;
  productDescription: string;
  unitAmountCents: number;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey?: string;
}): Promise<Stripe.Checkout.Session> {
  const useCrypto = params.paymentMethodChoice === 'crypto' && params.enableCryptoUsdc;
  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    allowed_payment_method_types: useCrypto ? ['crypto'] : ['card'],
    ...(useCrypto
      ? {}
      : {
          adaptive_pricing: {
            enabled: params.adaptivePricingEnabled,
          },
        }),
    client_reference_id: params.clientReferenceId,
    customer_email: params.customerEmail,
    metadata: params.metadata,
    payment_intent_data: {
      metadata: params.metadata,
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: params.unitAmountCents,
          product_data: {
            name: params.productName.slice(0, 120),
            description: params.productDescription.slice(0, 300),
          },
        },
      },
    ],
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
  };

  try {
    return await params.stripe.checkout.sessions.create(
      sessionParams,
      params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined
    );
  } catch (err) {
    if (useCrypto && isStripeUnsupportedCryptoError(err)) {
      throw new StripeTopupValidationError(
        'Le paiement USDC / Crypto n’est pas encore activé sur ce compte Stripe. Sélectionnez Carte bancaire ou activez Crypto/USDC dans votre tableau de bord Stripe.',
        400,
        'crypto_not_activated'
      );
    }
    throw err;
  }
}

function reconstructTxFromStripeSession(
  session: Stripe.Checkout.Session
): { txId: string; tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'> } | null {
  const meta = session.metadata ?? {};
  const rawFlow = meta.etpFlow;
  if (
    rawFlow !== 'wallet_topup' &&
    rawFlow !== 'client_product' &&
    rawFlow !== 'guest_product'
  ) {
    return null;
  }

  const flow = rawFlow as StripeTransactionFlow;
  const quantity = meta.etpQty === undefined ? undefined : Number(meta.etpQty);
  if (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500)) {
    return null;
  }
  const txId = meta.etpTxId || session.client_reference_id || `stses-${session.id}`;
  // Do not let storage normalization merge unrelated transaction identifiers.
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(txId) || !session.id ||
      typeof session.livemode !== 'boolean' ||
      (meta.etpMode && meta.etpMode !== (session.livemode ? 'live' : 'test'))) return null;
  const internalRef = (meta.etpRef || buildInternalStripeRef(flow, txId)).slice(0, 64);
  const cur: WalletCurrency = WALLET_CURRENCIES.includes(meta.etpCur as WalletCurrency)
    ? (meta.etpCur as WalletCurrency)
    : 'USD';

  const paymentStatus = String(session.payment_status || 'unpaid');
  const sessionStatus = String(session.status || 'open');
  let initialStatus: StripeAdminTxStatus = 'EN_ATTENTE_VERIF';
  if (sessionStatus === 'expired') {
    initialStatus = 'EXPIRE';
  } else if (paymentStatus !== 'paid') {
    initialStatus = 'EN_ATTENTE_PAIEMENT';
  }

  const totalChargeUsd =
    Number(meta.etpTotUsd) ||
    fromStripeMinorUnits(session.amount_total ?? 0, session.currency || 'usd') ||
    0.5;
  const usdRef = Number(meta.etpUsdRef) || totalChargeUsd;
  const reqAmt = Number(meta.etpReqAmt) || usdRef;
  const snapshot = extractStripeSettlementSnapshot({ session });
  const piId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id || snapshot.stripePaymentIntentId || '';

  return {
    txId,
    tx: {
      internalRef,
      flow,
      stripeMode: session.livemode ? 'live' : 'test',
      livemode: Boolean(session.livemode),
      ownerUid: (meta.etpUid || 'guest').slice(0, 128),
      isGuest: flow === 'guest_product' || meta.etpUid === 'guest',
      customerEmail: (
        meta.etpCustEmail ||
        session.customer_details?.email ||
        session.customer_email ||
        'invite@e-topup.local'
      ).slice(0, 254),
      customerName: (
        meta.etpCustName ||
        session.customer_details?.name ||
        'Client Stripe'
      ).slice(0, 120),
      ...(meta.etpCatId ? { catalogItemId: meta.etpCatId.slice(0, 128) } : {}),
      ...(meta.etpBrand ? { brand: meta.etpBrand.slice(0, 80) } : {}),
      ...(meta.etpProdName ? { productName: meta.etpProdName.slice(0, 140) } : {}),
      ...(meta.etpRegion ? { region: meta.etpRegion.slice(0, 80) } : {}),
      ...(meta.etpHexzId ? { hexzProductId: meta.etpHexzId.slice(0, 128) } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(meta.etpUnitP ? { unitPrice: Math.max(0, Number(meta.etpUnitP) || 0) } : {}),
      ...(meta.etpPromo ? { promoCode: meta.etpPromo.slice(0, 40) } : {}),
      ...(meta.etpDisc ? { discountAmount: Math.max(0, Number(meta.etpDisc) || 0) } : {}),
      ...(meta.etpTarget ? { targetPayloadJson: meta.etpTarget.slice(0, 500) } : {}),
      ...(meta.etpGiftMsg ? { giftMessage: meta.etpGiftMsg.slice(0, 140) } : {}),
      requestedCurrency: cur,
      requestedAmount: reqAmt,
      usdReferenceAmount: usdRef,
      appliedDopPerUsd: Number(meta.etpDopRate) || 68,
      appliedHtgPerUsd: Number(meta.etpHtgRate) || 148.99,
      paymentMethodChoice: meta.etpMethod === 'crypto' ? 'crypto' : 'card',
      estimatedFeeUsd: Math.max(0, Number(meta.etpEstFee) || 0),
      totalChargeUsd: Math.max(0.5, totalChargeUsd),
      stripeSessionId: session.id,
      stripePaymentIntentId: piId,
      stripeChargeId: snapshot.stripeChargeId || '',
      stripePaymentStatus: paymentStatus,
      stripeSessionStatus: sessionStatus,
      paymentMethodUsed: snapshot.paymentMethodUsed || '',
      paidCurrency: snapshot.capturedCurrency || '',
      paidAmount: snapshot.capturedAmount,
      presentmentCurrency: snapshot.presentmentCurrency || '',
      presentmentAmount: snapshot.presentmentAmount,
      settlementCurrency: snapshot.settlementCurrency || 'USD',
      realStripeFeeUsd: snapshot.stripeFeeUsd,
      conversionFeeUsd: snapshot.conversionFeeUsd,
      netMerchantUsd: snapshot.merchantNetUsd,
      exchangeRate: snapshot.exchangeRate,
      status: initialStatus,
      verificationMessage:
        paymentStatus === 'paid'
          ? 'Session synchronisée depuis Stripe. Cliquez « Vérifier sur Stripe » pour confirmer les frais.'
          : 'En attente de finalisation du paiement sur Stripe.',
      adminNote: '',
      testModeSimulated: false,
      walletCredited: false,
      hexzTriggered: false,
    },
  };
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
      stripeModeEnv: env.stripeMode ?? env.mode,
      secretKey: env.secretKey,
      publishableKey: env.publishableKey,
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

    console.info(`[stripe-webhook] received event=${event.id} type=${event.type}`);

    try {
      const enriched = await enrichWebhookEventData(secretKey ? stripeClient : null, event);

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
            'Base Firestore inaccessible depuis le serveur (7 PERMISSION_DENIED IAM). Sur Starter Tier, la validation administrative manuelle reste active.',
        });
        return;
      }
      console.error(`[stripe-webhook] processing failed for event=${event.id}:`, err);
      res.status(500).json({ error: 'Erreur interne lors du traitement du webhook Stripe.' });
    }
  };
}

function respondToWriteRefusal(err: unknown, res: Response): boolean {
  if (err instanceof StripeWriteConflict) {
    res.status(409).json({error: err.message});
    return true;
  }
  if (err instanceof StripeRuleLimit) {
    res.status(422).json({code: 'FIRESTORE_RULE_LIMIT', error: err.message});
    return true;
  }
  return false;
}

const finalStripeStatuses = new Set<StripeAdminTxStatus>([
  'APPROUVE', 'REJETE', 'REMBOURSE', 'ANNULE', 'EXPIRE',
]);

export function createStripeApiRouter(deps: StripeRouterDeps): express.Router {
  const router = express.Router();
  const factory = deps.stripeClientFactory ?? defaultStripeFactory;
  const getEnv = deps.getEnv ?? readEnvDefault;
  const checkoutRateLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });
  const guestRateLimiter = createRateLimiter({ windowMs: 60_000, max: 8 });

  const bindCheckoutOrigin: RequestHandler = (req, res, next) => {
    const base = checkoutOrigin(req, getEnv().appUrl);
    if (!base) {
      res.status(403).json({ error: 'Origine de paiement non autorisée.' });
      return;
    }
    res.locals.checkoutOrigin = base;
    next();
  };

  async function buildPublicStatus(adminToken?: string): Promise<{
    status: StripePublicStatus;
    runtime: ReturnType<typeof validateStripeRuntimeMode>;
    adminFirestoreReady: boolean;
    adminFirestoreError: string | null;
    cfg: typeof DEFAULT_STRIPE_PAYMENT_CONFIG;
  }> {
    const env = getEnv();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode ?? env.mode,
      secretKey: env.secretKey,
      publishableKey: env.publishableKey,
      webhookSecret: env.webhookSecret,
    });

    let cfg = { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
    let settings = null;
    let adminFirestoreReady = false;
    let adminFirestoreError: string | null = null;

    if (deps.txStore) {
      adminFirestoreReady = true;
      [cfg, settings] = await Promise.all([
        adminToken
          ? deps.txStore.getAdminPaymentConfig(adminToken)
          : deps.txStore.getPublicStripeConfig(),
        deps.txStore.getPublicStoreSettings(),
      ]);
    } else if (deps.store) {
      const health = await deps.store.probeHealth();
      adminFirestoreReady = health.ok;
      adminFirestoreError = health.error;
      if (health.ok) {
        [cfg, settings] = await Promise.all([
          deps.store.getPaymentConfig(),
          deps.store.getStoreSettings(),
        ]);
      }
    }

    const fx = resolveFxRatesFromSettings(settings);
    const configured = runtime.modeValid && runtime.secretConfigured;

    let blockReason: string | null = null;
    if (!adminFirestoreReady) {
      blockReason = adminFirestoreError;
    } else if (!configured) {
      blockReason = runtime.error;
    } else if (!cfg.active) {
      blockReason =
        'Le paiement Stripe Checkout est actuellement désactivé par l’administrateur.';
    }

    const status: StripePublicStatus = {
      available: adminFirestoreReady && configured && cfg.active,
      active: cfg.active,
      mode: runtime.mode,
      configured,
      publishableKeyConfigured: runtime.publishableKeyConfigured,
      publishableKey: runtime.publishableKeyConfigured ? (env.publishableKey || '').trim() : null,
      manualVerificationRequired: true,
      adminFirestoreReady,
      blockReason,
      minUsd: cfg.minUsd,
      maxUsd: cfg.maxUsd,
      feePercent: cfg.feePercent,
      feeFixedUsd: cfg.feeFixedUsd,
      cryptoFeePercent: cfg.cryptoFeePercent,
      cryptoFeeFixedUsd: cfg.cryptoFeeFixedUsd,
      enableCryptoUsdc: cfg.enableCryptoUsdc,
      minFeeUsd: cfg.minFeeUsd,
      maxFeeUsd: cfg.maxFeeUsd,
      adaptivePricingEnabled: cfg.adaptivePricingEnabled,
      dopPerUsd: fx.dopPerUsd,
      htgPerUsd: fx.htgPerUsd,
    };

    return { status, runtime, adminFirestoreReady, adminFirestoreError, cfg };
  }

  router.get('/stripe/config', async (_req: Request, res: Response) => {
    try {
      const { status } = await buildPublicStatus();
      res.json(status);
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        const env = getEnv();
        const runtime = validateStripeRuntimeMode({
          stripeModeEnv: env.stripeMode ?? env.mode,
          secretKey: env.secretKey,
          publishableKey: env.publishableKey,
          webhookSecret: env.webhookSecret,
        });
        const fx = resolveFxRatesFromSettings(null);
        res.json({
          available: false,
          active: false,
          mode: runtime.mode,
          configured: runtime.modeValid && runtime.secretConfigured,
          publishableKeyConfigured: runtime.publishableKeyConfigured,
          publishableKey: runtime.publishableKeyConfigured ? (env.publishableKey || '').trim() : null,
          manualVerificationRequired: true,
          adminFirestoreReady: false,
          blockReason:
            'Accès Firestore serveur indisponible. Vérifiez la configuration Firebase.',
          minUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.minUsd,
          maxUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.maxUsd,
          feePercent: DEFAULT_STRIPE_PAYMENT_CONFIG.feePercent,
          feeFixedUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.feeFixedUsd,
          cryptoFeePercent: DEFAULT_STRIPE_PAYMENT_CONFIG.cryptoFeePercent,
          cryptoFeeFixedUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.cryptoFeeFixedUsd,
          enableCryptoUsdc: DEFAULT_STRIPE_PAYMENT_CONFIG.enableCryptoUsdc,
          minFeeUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.minFeeUsd,
          maxFeeUsd: DEFAULT_STRIPE_PAYMENT_CONFIG.maxFeeUsd,
          adaptivePricingEnabled: DEFAULT_STRIPE_PAYMENT_CONFIG.adaptivePricingEnabled,
          dopPerUsd: fx.dopPerUsd,
          htgPerUsd: fx.htgPerUsd,
        } satisfies StripePublicStatus);
        return;
      }
      res.status(500).json({ error: 'Impossible de charger la configuration Stripe.' });
    }
  });

  // 1) Authenticated Client Wallet Top-Up Checkout Session
  router.post(
    '/stripe/checkout-session',
    deps.requireVerifiedUser,
    bindCheckoutOrigin,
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
        paymentMethodChoice?: unknown;
        idempotencyKey?: unknown;
        clientName?: unknown;
      };

      const requestedCurrency =
        typeof body.currency === 'string' &&
        WALLET_CURRENCIES.includes(body.currency.trim().toUpperCase() as WalletCurrency)
          ? (body.currency.trim().toUpperCase() as WalletCurrency)
          : ('' as WalletCurrency);
      const requestedCreditAmount = Number(body.creditAmount);
      const paymentMethodChoice = sanitizePaymentMethodChoice(body.paymentMethodChoice);
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' &&
        /^[a-zA-Z0-9_-]{6,64}$/.test(body.idempotencyKey.trim())
          ? body.idempotencyKey.trim()
          : undefined;

      const env = getEnv();
      const runtime = validateStripeRuntimeMode({
        stripeModeEnv: env.stripeMode ?? env.mode,
        secretKey: env.secretKey,
        publishableKey: env.publishableKey,
        webhookSecret: env.webhookSecret,
      });

      if (!runtime.modeValid || !runtime.secretConfigured) {
        res.status(503).json({
          error: runtime.error || 'Paiement Stripe non configuré côté serveur.',
        });
        return;
      }

      // Starter-Tier REST store path
      if (deps.txStore && req.userToken) {
        try {
          const [config, settings] = await Promise.all([
            deps.txStore.getPublicStripeConfig(),
            deps.txStore.getPublicStoreSettings(),
          ]);

          if (!config.active) {
            res.status(403).json({
              error: 'Le paiement Stripe Checkout est actuellement désactivé.',
            });
            return;
          }

          const quote = computeStripeTopupQuote({
            requestedCurrency,
            requestedCreditAmount,
            paymentMethodChoice,
            settings,
            config,
          });

          const txId = buildDeterministicStripeTxId('wallet_topup', uid, idempotencyKey);
          const internalRef = buildInternalStripeRef('wallet_topup', txId);
          const clientName =
            typeof body.clientName === 'string' && body.clientName.trim()
              ? body.clientName.trim().slice(0, 120)
              : req.userName || email.split('@')[0] || 'Client E-TOPUP';

          const existing = await deps.txStore.getStripeTransaction(txId, req.userToken);
          const stripe = factory((env.secretKey || '').trim());
          if (existing?.stripeSessionId) {
            try {
              const existingSession = await stripe.checkout.sessions.retrieve(
                existing.stripeSessionId
              );
              if (existingSession.url && existingSession.status === 'open') {
                res.json({
                  txId: existing.id,
                  internalRef: existing.internalRef,
                  depositId: existing.id,
                  sessionId: existingSession.id,
                  url: existingSession.url,
                  quote,
                });
                return;
              }
            } catch {
              // Create a fresh session below if unreachable
            }
          }

          const baseUrl: string = res.locals.checkoutOrigin;
          const successUrl = `${baseUrl}/?stripe_checkout=success&flow=wallet_topup&tx_ref=${encodeURIComponent(
            internalRef
          )}&tx_id=${encodeURIComponent(txId)}&session_id={CHECKOUT_SESSION_ID}`;
          const cancelUrl = `${baseUrl}/?stripe_checkout=cancel&flow=wallet_topup&tx_ref=${encodeURIComponent(
            internalRef
          )}&tx_id=${encodeURIComponent(txId)}&session_id={CHECKOUT_SESSION_ID}`;

          const metadata: Record<string, string> = {
            etpFlow: 'wallet_topup',
            etpTxId: txId,
            etpRef: internalRef,
            etpMode: runtime.mode,
            etpUid: uid,
            etpCur: quote.requestedCurrency,
            etpReqAmt: String(quote.requestedCreditAmount),
            etpUsdRef: quote.usdReferenceAmount.toFixed(2),
            etpEstFee: quote.clientFeeUsd.toFixed(2),
            etpTotUsd: quote.totalChargeUsd.toFixed(2),
            etpMethod: quote.paymentMethodChoice,
            etpCustEmail: email.slice(0, 254),
            etpCustName: clientName.slice(0, 120),
            etpDopRate: String(quote.appliedDopPerUsd),
            etpHtgRate: String(quote.appliedHtgPerUsd),
          };

          const session = await createCheckoutSessionSafe({
            stripe,
            paymentMethodChoice: quote.paymentMethodChoice,
            enableCryptoUsdc: config.enableCryptoUsdc,
            adaptivePricingEnabled: config.adaptivePricingEnabled,
            clientReferenceId: internalRef,
            customerEmail: email,
            metadata,
            productName: `Recharge portefeuille E-TOPUP (${quote.requestedCreditAmount} ${quote.requestedCurrency})`,
            productDescription:
              quote.clientFeeUsd > 0
                ? `Crédit ${quote.requestedCreditAmount} ${quote.requestedCurrency} + frais estimés ${quote.clientFeeUsd.toFixed(2)} USD`
                : `Crédit exact ${quote.requestedCreditAmount} ${quote.requestedCurrency}`,
            unitAmountCents: quote.totalChargeUsdCents,
            successUrl,
            cancelUrl,
            idempotencyKey: idempotencyKey
              ? `etp-wt-${uid}-${idempotencyKey}`.slice(0, 120)
              : undefined,
          });

          if (!existing) {
            await deps.txStore.createStripeTransaction(
              txId,
              {
                internalRef,
                flow: 'wallet_topup',
                stripeMode: runtime.mode,
                livemode: Boolean(session.livemode),
                ownerUid: uid,
                isGuest: false,
                customerEmail: email,
                customerName: clientName,
                requestedCurrency: quote.requestedCurrency,
                requestedAmount: quote.requestedCreditAmount,
                usdReferenceAmount: quote.usdReferenceAmount,
                appliedDopPerUsd: quote.appliedDopPerUsd,
                appliedHtgPerUsd: quote.appliedHtgPerUsd,
                paymentMethodChoice: quote.paymentMethodChoice,
                estimatedFeeUsd: quote.clientFeeUsd,
                totalChargeUsd: quote.totalChargeUsd,
                stripeSessionId: session.id,
                stripePaymentIntentId: '',
                stripeChargeId: '',
                stripePaymentStatus: String(session.payment_status || 'unpaid'),
                stripeSessionStatus: String(session.status || 'open'),
                paymentMethodUsed: '',
                paidCurrency: '',
                paidAmount: null,
                presentmentCurrency: '',
                presentmentAmount: null,
                settlementCurrency: 'USD',
                realStripeFeeUsd: null,
                conversionFeeUsd: null,
                netMerchantUsd: null,
                exchangeRate: null,
                status: 'EN_ATTENTE_VERIF',
                verificationMessage: 'Session créée. Validation administrative requise après paiement.',
                adminNote: '',
                testModeSimulated: false,
                walletCredited: false,
                hexzTriggered: false,
              },
              req.userToken
            );
          }

          issueCheckoutReturn(res, (env.secretKey || '').trim(), runtime.mode, session.id, internalRef, 'wallet_topup');
          res.status(201).json({
            txId,
            internalRef,
            depositId: txId,
            sessionId: session.id,
            url: session.url,
            quote,
          });
          return;
        } catch (err) {
          if (err instanceof StripeTopupValidationError) {
            res.status(err.status).json({ error: err.message, code: err.code });
            return;
          }
          const msg = err instanceof Error ? err.message : 'Erreur préparation paiement Stripe.';
          res.status(502).json({ error: `Impossible d'initialiser Stripe Checkout : ${msg}` });
          return;
        }
      }

      // Legacy Admin SDK store fallback (for unit tests with mock StripeWalletStore)
      if (!deps.store) {
        res.status(503).json({ error: 'Store Stripe indisponible.' });
        return;
      }

      if (!runtime.webhookSecretConfigured) {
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
          paymentMethodChoice,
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

        const baseUrl: string = res.locals.checkoutOrigin;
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
            idempotencyKey
              ? { idempotencyKey: `etp-cs-${uid}-${idempotencyKey}`.slice(0, 120) }
              : undefined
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

  // 2) Authenticated Client Direct Product Purchase via Stripe Checkout
  router.post(
    '/stripe/product-checkout-session',
    deps.requireVerifiedUser,
    bindCheckoutOrigin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      const uid = req.userUid || '';
      const email = req.userEmail || '';
      if (!uid || !email || !req.userToken) {
        res.status(401).json({ error: 'Compte utilisateur Google vérifié requis.' });
        return;
      }
      if (!deps.txStore) {
        res.status(503).json({ error: 'Store Stripe Checkout indisponible.' });
        return;
      }

      if (!checkoutRateLimiter.consume(uid)) {
        res.setHeader('Retry-After', String(checkoutRateLimiter.retryAfterSeconds(uid)));
        res.status(429).json({ error: 'Trop de tentatives. Patientez quelques instants.' });
        return;
      }

      const tamperingError = detectClientTopupTampering(req.body);
      if (tamperingError) {
        res.status(400).json({ error: tamperingError });
        return;
      }

      const env = getEnv();
      const runtime = validateStripeRuntimeMode({
        stripeModeEnv: env.stripeMode ?? env.mode,
        secretKey: env.secretKey,
        publishableKey: env.publishableKey,
        webhookSecret: env.webhookSecret,
      });
      if (!runtime.modeValid || !runtime.secretConfigured) {
        res.status(503).json({
          error: runtime.error || 'Paiement Stripe non configuré côté serveur.',
        });
        return;
      }

      const body = req.body as {
        catalogItemId?: unknown;
        quantity?: unknown;
        saleCurrency?: unknown;
        promoCode?: unknown;
        targetPayload?: unknown;
        giftMessage?: unknown;
        paymentMethodChoice?: unknown;
        idempotencyKey?: unknown;
        clientName?: unknown;
      };

      const catalogItemId =
        typeof body.catalogItemId === 'string' ? body.catalogItemId.trim() : '';
      const saleCurrency =
        typeof body.saleCurrency === 'string' &&
        WALLET_CURRENCIES.includes(body.saleCurrency.trim().toUpperCase() as WalletCurrency)
          ? (body.saleCurrency.trim().toUpperCase() as WalletCurrency)
          : ('' as WalletCurrency);
      const quantity = body.quantity === undefined ? 1 : typeof body.quantity === 'number' ? body.quantity : NaN;
      const promoRaw =
        typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
      const paymentMethodChoice = sanitizePaymentMethodChoice(body.paymentMethodChoice);
      const giftMessage =
        typeof body.giftMessage === 'string' ? body.giftMessage.trim().slice(0, 140) : '';
      const idempotencyKey =
        typeof body.idempotencyKey === 'string' &&
        /^[a-zA-Z0-9_-]{6,64}$/.test(body.idempotencyKey.trim())
          ? body.idempotencyKey.trim()
          : undefined;

      try {
        const [item, config, settings, promo] = await Promise.all([
          deps.txStore.getPublicCatalogItem(catalogItemId),
          deps.txStore.getPublicStripeConfig(),
          deps.txStore.getPublicStoreSettings(),
          promoRaw ? deps.txStore.getPromoCodeForUser(promoRaw, req.userToken) : Promise.resolve(null),
        ]);

        if (!config.active) {
          res.status(403).json({
            error: 'Le paiement Stripe Checkout est actuellement désactivé.',
          });
          return;
        }
        if (!item) {
          res.status(404).json({ error: 'Produit introuvable dans le catalogue public.' });
          return;
        }

        const { targetPayloadJson } = sanitizeTargetPayloadInput(body.targetPayload, item);
        const quote = computeStripeProductQuote({
          item,
          quantity,
          saleCurrency,
          promo,
          paymentMethodChoice,
          settings,
          config,
        });

        const txId = buildDeterministicStripeTxId('client_product', uid, idempotencyKey);
        const internalRef = buildInternalStripeRef('client_product', txId);
        const clientName =
          typeof body.clientName === 'string' && body.clientName.trim()
            ? body.clientName.trim().slice(0, 120)
            : req.userName || email.split('@')[0] || 'Client E-TOPUP';

        const baseUrl: string = res.locals.checkoutOrigin;
        const successUrl = `${baseUrl}/?stripe_checkout=success&flow=client_product&tx_ref=${encodeURIComponent(
          internalRef
        )}&tx_id=${encodeURIComponent(txId)}&session_id={CHECKOUT_SESSION_ID}`;
        const cancelUrl = `${baseUrl}/?stripe_checkout=cancel&flow=client_product&tx_ref=${encodeURIComponent(
          internalRef
        )}&tx_id=${encodeURIComponent(txId)}&session_id={CHECKOUT_SESSION_ID}`;

        const metadata: Record<string, string> = {
          etpFlow: 'client_product',
          etpTxId: txId,
          etpRef: internalRef,
          etpMode: runtime.mode,
          etpUid: uid,
          etpCur: quote.saleCurrency,
          etpReqAmt: String(quote.netProductAmount),
          etpUsdRef: quote.usdReferenceAmount.toFixed(2),
          etpEstFee: quote.estimatedFeeUsd.toFixed(2),
          etpTotUsd: quote.totalChargeUsd.toFixed(2),
          etpMethod: quote.paymentMethodChoice,
          etpCatId: quote.catalogItemId,
          etpBrand: quote.brand.slice(0, 80),
          etpProdName: quote.productName.slice(0, 140),
          etpRegion: quote.region.slice(0, 80),
          etpHexzId: quote.hexzProductId.slice(0, 128),
          etpQty: String(quote.quantity),
          etpUnitP: String(quote.unitPrice),
          ...(quote.promoCode ? { etpPromo: quote.promoCode.slice(0, 40) } : {}),
          ...(quote.discountAmount > 0 ? { etpDisc: String(quote.discountAmount) } : {}),
          ...(targetPayloadJson ? { etpTarget: targetPayloadJson.slice(0, 480) } : {}),
          ...(giftMessage ? { etpGiftMsg: giftMessage.slice(0, 140) } : {}),
          etpCustEmail: email.slice(0, 254),
          etpCustName: clientName.slice(0, 120),
          etpDopRate: String(quote.appliedDopPerUsd),
          etpHtgRate: String(quote.appliedHtgPerUsd),
        };

        const stripe = factory((env.secretKey || '').trim());
        const session = await createCheckoutSessionSafe({
          stripe,
          paymentMethodChoice: quote.paymentMethodChoice,
          enableCryptoUsdc: config.enableCryptoUsdc,
          adaptivePricingEnabled: config.adaptivePricingEnabled,
          clientReferenceId: internalRef,
          customerEmail: email,
          metadata,
          productName: `${quote.brand} — ${quote.productName} (x${quote.quantity})`,
          productDescription:
            quote.estimatedFeeUsd > 0
              ? `Montant produit ${quote.netProductAmount} ${quote.saleCurrency} + frais Stripe estimés ${quote.estimatedFeeUsd.toFixed(2)} USD`
              : `Achat direct ${quote.netProductAmount} ${quote.saleCurrency} · Réf ${internalRef}`,
          unitAmountCents: quote.totalChargeUsdCents,
          successUrl,
          cancelUrl,
          idempotencyKey: idempotencyKey
            ? `etp-cp-${uid}-${idempotencyKey}`.slice(0, 120)
            : undefined,
        });

        await deps.txStore.createStripeTransaction(
          txId,
          {
            internalRef,
            flow: 'client_product',
            stripeMode: runtime.mode,
            livemode: Boolean(session.livemode),
            ownerUid: uid,
            isGuest: false,
            customerEmail: email,
            customerName: clientName,
            catalogItemId: quote.catalogItemId,
            brand: quote.brand,
            productName: quote.productName,
            region: quote.region,
            hexzProductId: quote.hexzProductId,
            quantity: quote.quantity,
            unitPrice: quote.unitPrice,
            promoCode: quote.promoCode || undefined,
            discountAmount: quote.discountAmount,
            targetPayloadJson: targetPayloadJson || undefined,
            giftMessage: giftMessage || undefined,
            requestedCurrency: quote.saleCurrency,
            requestedAmount: quote.netProductAmount,
            usdReferenceAmount: quote.usdReferenceAmount,
            appliedDopPerUsd: quote.appliedDopPerUsd,
            appliedHtgPerUsd: quote.appliedHtgPerUsd,
            paymentMethodChoice: quote.paymentMethodChoice,
            estimatedFeeUsd: quote.estimatedFeeUsd,
            totalChargeUsd: quote.totalChargeUsd,
            stripeSessionId: session.id,
            stripePaymentIntentId: '',
            stripeChargeId: '',
            stripePaymentStatus: String(session.payment_status || 'unpaid'),
            stripeSessionStatus: String(session.status || 'open'),
            paymentMethodUsed: '',
            paidCurrency: '',
            paidAmount: null,
            presentmentCurrency: '',
            presentmentAmount: null,
            settlementCurrency: 'USD',
            realStripeFeeUsd: null,
            conversionFeeUsd: null,
            netMerchantUsd: null,
            exchangeRate: null,
            status: 'EN_ATTENTE_VERIF',
            verificationMessage: 'Session créée. Validation administrative requise après paiement.',
            adminNote: '',
            testModeSimulated: false,
            walletCredited: false,
            hexzTriggered: false,
          },
          req.userToken
        );

        issueCheckoutReturn(res, (env.secretKey || '').trim(), runtime.mode, session.id, internalRef, 'client_product');
        res.status(201).json({
          txId,
          internalRef,
          sessionId: session.id,
          url: session.url,
          quote,
        });
      } catch (err) {
        if (err instanceof StripeTopupValidationError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        const msg = err instanceof Error ? err.message : 'Erreur paiement produit Stripe.';
        res.status(502).json({ error: `Impossible d'initialiser Stripe Checkout : ${msg}` });
      }
    }
  );

  // 3) Unauthenticated Guest Direct Product Purchase via Stripe Checkout
  router.post('/stripe/guest/checkout-session', bindCheckoutOrigin, async (req: Request, res: Response) => {
    const ipKey = req.ip || 'guest';
    if (!guestRateLimiter.consume(ipKey)) {
      res.setHeader('Retry-After', String(guestRateLimiter.retryAfterSeconds(ipKey)));
      res.status(429).json({
        error: 'Trop de tentatives de paiement. Patientez quelques instants.',
      });
      return;
    }

    if (!deps.txStore) {
      res.status(503).json({ error: 'Store Stripe Checkout indisponible.' });
      return;
    }

    const tamperingError = detectClientTopupTampering(req.body);
    if (tamperingError) {
      res.status(400).json({ error: tamperingError });
      return;
    }

    const env = getEnv();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode ?? env.mode,
      secretKey: env.secretKey,
      publishableKey: env.publishableKey,
      webhookSecret: env.webhookSecret,
    });
    if (!runtime.modeValid || !runtime.secretConfigured) {
      res.status(503).json({
        error: runtime.error || 'Paiement Stripe non configuré côté serveur.',
      });
      return;
    }

    const body = req.body as {
      guestEmail?: unknown;
      guestName?: unknown;
      catalogItemId?: unknown;
      quantity?: unknown;
      saleCurrency?: unknown;
      targetPayload?: unknown;
      giftMessage?: unknown;
      paymentMethodChoice?: unknown;
      idempotencyKey?: unknown;
    };

    const guestEmail =
      typeof body.guestEmail === 'string' ? body.guestEmail.trim().toLowerCase().slice(0, 254) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(guestEmail)) {
      res.status(400).json({
        error: 'Veuillez saisir une adresse e-mail valide pour recevoir votre reçu.',
      });
      return;
    }
    const guestName =
      typeof body.guestName === 'string' && body.guestName.trim()
        ? body.guestName.trim().slice(0, 120)
        : guestEmail.split('@')[0] || 'Client Invité';

    const catalogItemId =
      typeof body.catalogItemId === 'string' ? body.catalogItemId.trim() : '';
    const saleCurrency =
      typeof body.saleCurrency === 'string' &&
      WALLET_CURRENCIES.includes(body.saleCurrency.trim().toUpperCase() as WalletCurrency)
        ? (body.saleCurrency.trim().toUpperCase() as WalletCurrency)
        : ('' as WalletCurrency);
    const quantity = body.quantity === undefined ? 1 : typeof body.quantity === 'number' ? body.quantity : NaN;
    const paymentMethodChoice = sanitizePaymentMethodChoice(body.paymentMethodChoice);
    const giftMessage =
      typeof body.giftMessage === 'string' ? body.giftMessage.trim().slice(0, 140) : '';
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' &&
      /^[a-zA-Z0-9_-]{6,64}$/.test(body.idempotencyKey.trim())
        ? body.idempotencyKey.trim()
        : undefined;

    try {
      const [item, config, settings] = await Promise.all([
        deps.txStore.getPublicCatalogItem(catalogItemId),
        deps.txStore.getPublicStripeConfig(),
        deps.txStore.getPublicStoreSettings(),
      ]);

      if (!config.active) {
        res.status(403).json({
          error: 'Le paiement Stripe Checkout est actuellement désactivé.',
        });
        return;
      }
      if (!item) {
        res.status(404).json({ error: 'Produit introuvable dans le catalogue public.' });
        return;
      }

      const { targetPayloadJson } = sanitizeTargetPayloadInput(body.targetPayload, item);
      const quote = computeStripeProductQuote({
        item,
        quantity,
        saleCurrency,
        promo: null,
        paymentMethodChoice,
        settings,
        config,
      });

      const txId = buildDeterministicStripeTxId('guest_product', guestEmail, idempotencyKey);
      const internalRef = buildInternalStripeRef('guest_product', txId);

      const baseUrl: string = res.locals.checkoutOrigin;
      const successUrl = `${baseUrl}/?stripe_checkout=success&flow=guest_product&tx_ref=${encodeURIComponent(
        internalRef
      )}&session_id={CHECKOUT_SESSION_ID}`;
      const cancelUrl = `${baseUrl}/?stripe_checkout=cancel&flow=guest_product&tx_ref=${encodeURIComponent(
        internalRef
      )}&session_id={CHECKOUT_SESSION_ID}`;

      const metadata: Record<string, string> = {
        etpFlow: 'guest_product',
        etpTxId: txId,
        etpRef: internalRef,
        etpMode: runtime.mode,
        etpUid: 'guest',
        etpCur: quote.saleCurrency,
        etpReqAmt: String(quote.netProductAmount),
        etpUsdRef: quote.usdReferenceAmount.toFixed(2),
        etpEstFee: quote.estimatedFeeUsd.toFixed(2),
        etpTotUsd: quote.totalChargeUsd.toFixed(2),
        etpMethod: quote.paymentMethodChoice,
        etpCatId: quote.catalogItemId,
        etpBrand: quote.brand.slice(0, 80),
        etpProdName: quote.productName.slice(0, 140),
        etpRegion: quote.region.slice(0, 80),
        etpHexzId: quote.hexzProductId.slice(0, 128),
        etpQty: String(quote.quantity),
        etpUnitP: String(quote.unitPrice),
        ...(targetPayloadJson ? { etpTarget: targetPayloadJson.slice(0, 480) } : {}),
        ...(giftMessage ? { etpGiftMsg: giftMessage.slice(0, 140) } : {}),
        etpCustEmail: guestEmail,
        etpCustName: guestName,
        etpDopRate: String(quote.appliedDopPerUsd),
        etpHtgRate: String(quote.appliedHtgPerUsd),
      };

      const stripe = factory((env.secretKey || '').trim());
      const session = await createCheckoutSessionSafe({
        stripe,
        paymentMethodChoice: quote.paymentMethodChoice,
        enableCryptoUsdc: config.enableCryptoUsdc,
        adaptivePricingEnabled: config.adaptivePricingEnabled,
        clientReferenceId: internalRef,
        customerEmail: guestEmail,
        metadata,
        productName: `${quote.brand} — ${quote.productName} (x${quote.quantity})`,
        productDescription:
          quote.estimatedFeeUsd > 0
            ? `Commande invité ${quote.netProductAmount} ${quote.saleCurrency} + frais estimés ${quote.estimatedFeeUsd.toFixed(2)} USD`
            : `Commande invité ${quote.netProductAmount} ${quote.saleCurrency} · Réf ${internalRef}`,
        unitAmountCents: quote.totalChargeUsdCents,
        successUrl,
        cancelUrl,
        idempotencyKey: idempotencyKey
          ? `etp-gst-${idempotencyKey}`.slice(0, 120)
          : undefined,
      });

      issueCheckoutReturn(res, (env.secretKey || '').trim(), runtime.mode, session.id, internalRef, 'guest_product');
      res.status(201).json({
        txId,
        internalRef,
        sessionId: session.id,
        url: session.url,
        quote,
      });
    } catch (err) {
      if (err instanceof StripeTopupValidationError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Erreur paiement invité Stripe.';
      res.status(502).json({ error: `Impossible d'initialiser Stripe Checkout : ${msg}` });
    }
  });

  // Strict read-only return check (NEVER credits wallet or triggers HEXZ)
  router.get('/stripe/return-status', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : '';
    const txRef = typeof req.query.tx_ref === 'string' ? req.query.tx_ref : '';
    const flags = { manualVerificationRequired: true, walletCredited: false, hexzTriggered: false };
    const unavailable = { ...flags, verificationStatus: 'UNAVAILABLE', internalRef: null, sessionId: null };
    if (req.query.outcome === 'cancel') {
      res.json({ ...unavailable, verificationStatus: 'CANCELLED' });
      return;
    }

    const env = getEnv();
    const secret = (env.secretKey || '').trim();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode ?? env.mode, secretKey: secret, publishableKey: env.publishableKey,
    });
    const flow = runtime.modeValid && readCheckoutReturn(req, secret, runtime.mode, sessionId, txRef);
    if (!flow) {
      res.json(unavailable);
      return;
    }
    try {
      const sess = await factory(secret).checkout.sessions.retrieve(sessionId);
      if (sess.id !== sessionId || sess.livemode !== (runtime.mode === 'live') ||
          sess.metadata?.etpMode !== runtime.mode || sess.metadata.etpFlow !== flow ||
          sess.metadata.etpRef !== txRef) {
        res.json(unavailable);
        return;
      }
      const verificationStatus = sess.status === 'expired' ? 'EXPIRED'
        : sess.payment_status === 'paid' ? 'PENDING_ADMIN_VERIFICATION' : 'UNPAID';
      res.json({
        ...flags, verificationStatus, internalRef: txRef, flow, stripeMode: runtime.mode,
        livemode: sess.livemode, sessionId, stripeStatus: sess.status, paymentStatus: sess.payment_status,
        ...(sess.currency === 'usd' && sess.amount_total !== null
          ? { amountUsd: fromStripeMinorUnits(sess.amount_total, 'usd') } : {}),
      });
    } catch {
      res.json(unavailable);
    }
  });

  // Legacy read-only status endpoint (kept for existing unit tests)
  router.get(
    '/stripe/topups/:id',
    deps.requireVerifiedUser,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.store) {
        res.status(404).json({ error: 'Recharge introuvable.' });
        return;
      }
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

  router.post(
    '/stripe/topups/:id/cancel',
    deps.requireVerifiedUser,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.store) {
        res.status(404).json({ error: 'Recharge introuvable.' });
        return;
      }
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
            // Proceed cleanly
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

  async function syncAndListAdminTransactions(
    adminToken: string,
    runtimeMode: 'test' | 'live',
    secretKey: string
  ): Promise<StripeTransaction[]> {
    if (!deps.txStore) return [];
    const store = deps.txStore;
    const readCurrent = async () => (await store.listStripeTransactionsAdmin(adminToken, 80))
      .filter(tx => tx.stripeMode === runtimeMode && tx.livemode === (runtimeMode === 'live'));
    const existingList = await readCurrent();
    if (!secretKey) return existingList;

    const sessions = new Set(existingList.map(tx => tx.stripeSessionId));
    const transactions = new Set(existingList.map(tx => tx.id));
    const intents = new Set(existingList.map(tx => tx.stripePaymentIntentId).filter(Boolean));
    const cursors = new Set<string>();
    let cursor: string | undefined;
    let attempts = 0;
    try {
      const stripe = factory(secretKey);
      // A refresh scans at most three pages and retains the historical write ceiling.
      for (let page = 0; page < 3 && attempts < 40; page++) {
        const batch: Stripe.ApiList<Stripe.Checkout.Session> = await stripe.checkout.sessions.list({
          limit: 40,
          expand: ['data.payment_intent'],
          ...(cursor ? { starting_after: cursor } : {}),
        });
        if (!batch.data.length || batch.data.length > 40) break;
        for (const session of batch.data) {
          if (sessions.has(session.id) || session.livemode !== (runtimeMode === 'live')) continue;
          const rebuilt = reconstructTxFromStripeSession(session);
          if (!rebuilt) continue;
          const { txId, tx } = rebuilt;
          const intent = tx.stripePaymentIntentId;
          // Remember the session even when the same payment was already imported.
          sessions.add(session.id);
          if (transactions.has(txId) || (intent && intents.has(intent))) continue;
          transactions.add(txId);
          if (intent) intents.add(intent);
          attempts++;
          await store.upsertDiscoveredSessionAdmin(txId, tx, adminToken).catch(() => false);
          if (attempts === 40) break;
        }
        const last = batch.data[batch.data.length - 1].id;
        if (!batch.has_more || !last || cursors.has(last)) break;
        cursors.add(last);
        cursor = last;
      }
    } catch {
      // A later page can fail after earlier sessions were persisted.
    }
    return attempts ? readCurrent().catch(() => existingList) : existingList;
  }

  router.get(
    '/admin/stripe/overview',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      try {
        const adminToken = req.adminToken;
        const [{ status, runtime, adminFirestoreError, cfg }] = await Promise.all([
          buildPublicStatus(adminToken),
        ]);
        const env = getEnv();
        let config = cfg;
        let recentDeposits = [] as StripeAdminOverview['recentDeposits'];
        let transactions: StripeTransaction[] = [];

        if (deps.txStore && adminToken) {
          transactions = await syncAndListAdminTransactions(
            adminToken,
            runtime.mode,
            runtime.modeValid ? (env.secretKey || '').trim() : ''
          );
        } else if (deps.store && status.adminFirestoreReady) {
          [config, recentDeposits] = await Promise.all([
            deps.store.getPaymentConfig(),
            deps.store.listRecentGatewayDepositsAdmin(40),
          ]);
        }

        const overview: StripeAdminOverview = {
          status,
          secretConfigured: runtime.secretConfigured,
          publishableKeyConfigured: runtime.publishableKeyConfigured,
          webhookSecretConfigured: runtime.webhookSecretConfigured,
          modeValid: runtime.modeValid,
          modeError: runtime.error,
          adminFirestoreError,
          config,
          recentDeposits,
          transactions,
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

  router.get(
    '/admin/stripe/transactions',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.txStore || !req.adminToken) {
        res.status(503).json({ error: 'Store Stripe Admin indisponible.' });
        return;
      }
      const env = getEnv();
      const runtime = validateStripeRuntimeMode({
        stripeModeEnv: env.stripeMode ?? env.mode,
        secretKey: env.secretKey,
        publishableKey: env.publishableKey,
      });

      try {
        const transactions = await syncAndListAdminTransactions(
          req.adminToken,
          runtime.mode,
          runtime.modeValid ? (env.secretKey || '').trim() : ''
        );
        res.json({ transactions, mode: runtime.mode });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erreur chargement transactions Stripe.';
        res.status(500).json({ error: msg });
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
        if (deps.txStore && req.adminToken) {
          const saved = await deps.txStore.saveAdminPaymentConfig(
            validated.config,
            req.adminEmail || 'admin@e-topup.local',
            req.adminToken
          );
          res.json({ config: saved });
          return;
        }
        if (deps.store) {
          const saved = await deps.store.savePaymentConfig(
            validated.config,
            req.adminEmail || 'admin@e-topup.local'
          );
          res.json({ config: saved });
          return;
        }
        res.status(503).json({ error: 'Store Stripe Admin indisponible.' });
      } catch (err) {
        if (isFirestorePermissionError(err)) {
          res.status(503).json({
            error:
              'Impossible d’enregistrer la configuration Stripe dans paymentConfig/stripe.',
          });
          return;
        }
        res.status(500).json({
          error:
            err instanceof Error
              ? err.message
              : 'Erreur enregistrement configuration Stripe.',
        });
      }
    }
  );

  // Admin manual verification directly against Stripe Checkout API
  router.post(
    '/admin/stripe/verify-session',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.txStore || !req.adminToken) {
        res.status(503).json({ error: 'Store Stripe Admin indisponible.' });
        return;
      }

      const env = getEnv();
      const runtime = validateStripeRuntimeMode({
        stripeModeEnv: env.stripeMode ?? env.mode,
        secretKey: env.secretKey,
        publishableKey: env.publishableKey,
      });
      if (!runtime.modeValid || !runtime.secretConfigured) {
        res.status(503).json({ error: runtime.error || 'Clé secrète Stripe non configurée.' });
        return;
      }

      const body = req.body as { txId?: unknown; sessionId?: unknown };
      const txId = typeof body.txId === 'string' ? body.txId.trim() : '';
      let sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';

      try {
        if (txId && !/^[a-zA-Z0-9_-]{1,120}$/.test(txId)) {
          res.status(400).json({ error: 'Identifiant de transaction invalide.' });
          return;
        }
        let tx = txId ? await deps.txStore.getStripeTransaction(txId, req.adminToken) : null;
        if (tx && (tx.stripeMode !== runtime.mode || tx.livemode !== (runtime.mode === 'live') ||
            (sessionId && tx.stripeSessionId !== sessionId))) {
          res.status(409).json({ error: 'Cette session ne correspond pas à la transaction.' });
          return;
        }
        if (!sessionId && tx?.stripeSessionId) {
          sessionId = tx.stripeSessionId;
        }
        if (!sessionId) {
          res.status(400).json({ error: 'Identifiant session Stripe manquant.' });
          return;
        }

        const stripe = factory((env.secretKey || '').trim());
        const session = await stripe.checkout.sessions.retrieve(sessionId, {
          expand: [
            'payment_intent.latest_charge.balance_transaction',
            'payment_intent.payment_method',
          ],
        });

        if (session.id !== sessionId || session.livemode !== (runtime.mode === 'live') ||
            (session.metadata?.etpMode && session.metadata.etpMode !== runtime.mode)) {
          res.status(409).json({ error: 'Session incompatible avec le mode actif.' });
          return;
        }
        if (!tx) {
          const rebuilt = reconstructTxFromStripeSession(session);
          if (!rebuilt || (txId && txId !== rebuilt.txId)) {
            res.status(404).json({ error: 'Transaction e-Topup introuvable pour cette session.' });
            return;
          }
          await deps.txStore.upsertDiscoveredSessionAdmin(rebuilt.txId, rebuilt.tx, req.adminToken);
          tx = await deps.txStore.getStripeTransaction(rebuilt.txId, req.adminToken);
          if (!tx) {
            res.status(503).json({ error: 'Enregistrement de la session non confirmé.' });
            return;
          }
        }
        const intentId = typeof session.payment_intent === 'string'
          ? session.payment_intent : session.payment_intent?.id;
        if ((tx.stripePaymentIntentId && tx.stripePaymentIntentId !== intentId) ||
            tx.stripeSessionId !== session.id || tx.stripeMode !== runtime.mode ||
            tx.livemode !== session.livemode || (session.metadata?.etpTxId && session.metadata.etpTxId !== tx.id)) {
          res.status(409).json({ error: 'Cette session ne correspond pas à la transaction.' });
          return;
        }

        if (finalStripeStatuses.has(tx.status)) {
          res.json({
            ok: true,
            unchanged: true,
            message: `Transaction déjà finalisée (${tx.status}).`,
            tx,
          });
          return;
        }

        const evalRes = evaluateStripeSessionForAdmin({
          session,
          expectedTotalChargeUsd: tx.totalChargeUsd,
          expectedMode: runtime.mode,
        });

        const nowIso = new Date().toISOString();
        const patch: Record<string, unknown> = {
          status: evalRes.nextStatus,
          stripePaymentStatus: evalRes.stripePaymentStatus.slice(0, 40),
          stripeSessionStatus: evalRes.stripeSessionStatus.slice(0, 40),
          verificationMessage: evalRes.message.slice(0, 300),
          verifiedAtIso: nowIso,
          ...(evalRes.snapshot.stripePaymentIntentId
            ? { stripePaymentIntentId: evalRes.snapshot.stripePaymentIntentId.slice(0, 160) }
            : {}),
          ...(evalRes.snapshot.stripeChargeId
            ? { stripeChargeId: evalRes.snapshot.stripeChargeId.slice(0, 160) }
            : {}),
          ...(evalRes.snapshot.paymentMethodUsed
            ? { paymentMethodUsed: evalRes.snapshot.paymentMethodUsed.slice(0, 80) }
            : {}),
          ...(evalRes.snapshot.capturedCurrency
            ? { paidCurrency: evalRes.snapshot.capturedCurrency.slice(0, 16) }
            : {}),
          ...(evalRes.snapshot.capturedAmount !== null
            ? { paidAmount: evalRes.snapshot.capturedAmount }
            : {}),
          ...(evalRes.snapshot.presentmentCurrency
            ? { presentmentCurrency: evalRes.snapshot.presentmentCurrency.slice(0, 16) }
            : {}),
          ...(evalRes.snapshot.presentmentAmount !== null
            ? { presentmentAmount: evalRes.snapshot.presentmentAmount }
            : {}),
          ...(evalRes.snapshot.settlementCurrency
            ? { settlementCurrency: evalRes.snapshot.settlementCurrency.slice(0, 16) }
            : {}),
          ...(evalRes.snapshot.stripeFeeUsd !== null
            ? { realStripeFeeUsd: evalRes.snapshot.stripeFeeUsd }
            : {}),
          ...(evalRes.snapshot.conversionFeeUsd !== null
            ? { conversionFeeUsd: evalRes.snapshot.conversionFeeUsd }
            : {}),
          ...(evalRes.snapshot.merchantNetUsd !== null
            ? { netMerchantUsd: evalRes.snapshot.merchantNetUsd }
            : {}),
          ...(evalRes.snapshot.exchangeRate !== null
            ? { exchangeRate: evalRes.snapshot.exchangeRate }
            : {}),
        };

        await deps.txStore.updateStripeTransactionAdmin(tx.id, patch, req.adminToken, tx);
        const updatedTx = await deps.txStore.getStripeTransaction(tx.id, req.adminToken);

        res.json({
          ok: evalRes.ok,
          message: evalRes.message,
          tx: updatedTx ?? { ...tx, ...patch },
        });
      } catch (err) {
        if (respondToWriteRefusal(err, res)) return;
        const msg = err instanceof Error ? err.message : 'Erreur vérification Stripe.';
        res.status(502).json({ error: msg });
      }
    }
  );

  async function readManualDecision(store: StripeCheckoutStore, token: string, txId: string, res: Response) {
    // Never let document ID normalization select a different transaction.
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(txId)) {
      res.status(400).json({ error: 'Identifiant de transaction invalide.' });
      return;
    }
    const env = getEnv();
    const runtime = validateStripeRuntimeMode({
      stripeModeEnv: env.stripeMode ?? env.mode,
      secretKey: env.secretKey,
      publishableKey: env.publishableKey,
    });
    if (!runtime.modeValid) {
      res.status(503).json({ error: 'Configuration du mode Stripe incohérente.' });
      return;
    }
    const tx = await store.getStripeTransaction(txId, token);
    if (!tx) {
      res.status(404).json({ error: 'Transaction Stripe introuvable.' });
      return;
    }
    if (tx.id !== txId || tx.stripeMode !== runtime.mode || tx.livemode !== (runtime.mode === 'live')) {
      res.status(409).json({ error: 'Transaction incompatible avec la référence ou le mode actif.' });
      return;
    }
    return {tx, runtime};
  }

  // Admin manual approval: STRICT TEST-VS-LIVE ISOLATION!
  router.post(
    '/admin/stripe/approve',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.txStore || !req.adminToken) {
        res.status(503).json({ error: 'Store Stripe Admin indisponible.' });
        return;
      }

      const body = req.body as { txId?: unknown; adminNote?: unknown };
      const txId = typeof body?.txId === 'string' ? body.txId : '';
      const adminNote =
        typeof body?.adminNote === 'string' ? body.adminNote.trim().slice(0, 300) : '';
      try {
        const decision = await readManualDecision(deps.txStore, req.adminToken, txId, res);
        if (!decision) return;
        const {tx, runtime} = decision;
        if (tx.status === 'APPROUVE' || tx.walletCredited || tx.hexzTriggered) {
          res.status(409).json({
            error: 'Cette transaction a déjà été approuvée. Aucun double traitement effectué.',
            tx,
          });
          return;
        }
        if (tx.status !== 'VERIFIE_STRIPE' || tx.stripePaymentStatus !== 'paid') {
          res.status(400).json({
            error:
              'Vérifiez d’abord la session auprès de Stripe (« Vérifier sur Stripe ») avec statut payé avant d’approuver.',
          });
          return;
        }

        const adminEmail = req.adminEmail || 'admin@e-topup.local';
        const nowIso = new Date().toISOString();

        // STRICT TEST-MODE GUARD: test transactions NEVER touch real wallets or real HEXZ
        if (runtime.mode === 'test') {
          const simNote =
            adminNote ||
            'Mode TEST validé en simulation uniquement : aucun solde portefeuille réel crédité et aucune commande réelle HEXZ envoyée.';
          await deps.txStore.updateStripeTransactionAdmin(
            tx.id,
            {
              status: 'APPROUVE',
              testModeSimulated: true,
              approvedByEmail: adminEmail.slice(0, 254),
              approvedAtIso: nowIso,
              adminNote: simNote.slice(0, 300),
            },
            req.adminToken,
            tx
          );
          const updated = await deps.txStore.getStripeTransaction(tx.id, req.adminToken);
          res.json({
            ok: true,
            simulated: true,
            message: simNote,
            tx: updated ?? tx,
          });
          return;
        }

        // LIVE MODE ONLY BELOW THIS LINE
        if (tx.flow === 'wallet_topup') {
          const check = canCreditRealWalletFromStripeTx(tx, runtime.mode);
          if (!check.allowed) {
            res.status(400).json({ error: check.reason });
            return;
          }
          const credited = await deps.txStore.approveWalletTopupLiveAtomicAdmin({
            tx,
            adminEmail,
            adminToken: req.adminToken,
            adminNote: adminNote || undefined,
          });
          const updated = await deps.txStore.getStripeTransaction(tx.id, req.adminToken);
          res.json({
            ok: true,
            simulated: false,
            ledgerId: credited.ledgerId,
            nextBalance: credited.nextBalance,
            message: `Portefeuille crédité (+${tx.requestedAmount} ${tx.requestedCurrency}).`,
            tx: updated ?? tx,
          });
          return;
        }

        // LIVE product checkout (client_product or guest_product)
        const orderId = `stord-${tx.id}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
        const receiptNumber = tx.internalRef || `ETP-STR-${tx.id.slice(-6).toUpperCase()}`;
        const [settings, catItem] = await Promise.all([
          deps.txStore.getPublicStoreSettings(),
          tx.catalogItemId
            ? deps.txStore.getPublicCatalogItem(tx.catalogItemId)
            : Promise.resolve(null),
        ]);

        let hexzResult: LiveHexzFulfillResult = {
          fulfillmentStatus: 'EN_ATTENTE',
        };

        const hexzCheck = canTriggerRealHexzOrderFromStripeTx(tx, runtime.mode);
        if (
          hexzCheck.allowed &&
          settings.autoFulfillHexz !== false &&
          deps.triggerLiveHexzOrder &&
          tx.hexzProductId
        ) {
          let targetPayload: Record<string, string> | undefined;
          if (tx.targetPayloadJson) {
            try {
              targetPayload = JSON.parse(tx.targetPayloadJson) as Record<string, string>;
            } catch {
              targetPayload = undefined;
            }
          }
          hexzResult = await deps.triggerLiveHexzOrder({
            orderId,
            ownerUid: tx.ownerUid || 'guest',
            hexzProductId: tx.hexzProductId,
            quantity: tx.quantity && tx.quantity >= 1 ? tx.quantity : 1,
            targetPayload,
            giftMessage: tx.giftMessage || undefined,
          });
        }

        await deps.txStore.approveProductOrderLiveAtomicAdmin({
          tx,
          orderId,
          receiptNumber,
          category: catItem?.category,
          hexzOrderId: hexzResult.hexzOrderId,
          hexzReferenceCode: hexzResult.hexzReferenceCode,
          deliveredCodes: hexzResult.deliveredCodes,
          fulfillmentStatus: hexzResult.fulfillmentStatus,
          fulfillmentError: hexzResult.fulfillmentError,
          adminEmail,
          adminToken: req.adminToken,
          adminNote: adminNote || undefined,
        });

        const updated = await deps.txStore.getStripeTransaction(tx.id, req.adminToken);
        res.json({
          ok: true,
          simulated: false,
          orderId,
          message: `Commande ${receiptNumber} validée (LIVE).`,
          tx: updated ?? tx,
        });
      } catch (err) {
        if (respondToWriteRefusal(err, res)) return;
        const msg = err instanceof Error ? err.message : 'Erreur approbation Stripe.';
        res.status(500).json({ error: msg });
      }
    }
  );

  // Admin manual rejection
  router.post(
    '/admin/stripe/reject',
    deps.requireVerifiedAdmin,
    async (req: StripeAuthenticatedRequest, res: Response) => {
      if (!deps.txStore || !req.adminToken) {
        res.status(503).json({ error: 'Store Stripe Admin indisponible.' });
        return;
      }

      const body = req.body as { txId?: unknown; adminNote?: unknown };
      const txId = typeof body?.txId === 'string' ? body.txId : '';
      const adminNote =
        typeof body?.adminNote === 'string' && body.adminNote.trim()
          ? body.adminNote.trim().slice(0, 300)
          : 'Rejeté manuellement par l’administrateur.';
      try {
        const decision = await readManualDecision(deps.txStore, req.adminToken, txId, res);
        if (!decision) return;
        const {tx} = decision;
        if (finalStripeStatuses.has(tx.status) || tx.walletCredited || tx.hexzTriggered) {
          res.status(409).json({
            error: 'Impossible de rejeter une transaction déjà finalisée.',
          });
          return;
        }

        await deps.txStore.updateStripeTransactionAdmin(
          tx.id,
          {
            status: 'REJETE',
            adminNote,
            approvedByEmail: (req.adminEmail || 'admin@e-topup.local').slice(0, 254),
            approvedAtIso: new Date().toISOString(),
          },
          req.adminToken,
          tx
        );
        const updated = await deps.txStore.getStripeTransaction(tx.id, req.adminToken);
        res.json({
          ok: true,
          message: 'Transaction Stripe rejetée.',
          tx: updated ?? tx,
        });
      } catch (err) {
        if (respondToWriteRefusal(err, res)) return;
        const msg = err instanceof Error ? err.message : 'Erreur rejet Stripe.';
        res.status(500).json({ error: msg });
      }
    }
  );

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof StripeTopupValidationError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  });

  return router;
}
