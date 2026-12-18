import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import Stripe from 'stripe';
import { DEFAULT_STORE_SETTINGS } from '../data/clientDefaults';
import {
  createStripeApiRouter,
  createStripeWebhookHandler,
  type LiveHexzFulfillResult,
  type StripeAuthenticatedRequest,
} from '../server/stripeRouter';
import { StripeRuleLimit, StripeWriteConflict, type StripeCheckoutStore } from '../server/stripeRestStore';
import {
  StripeFirestorePermissionError,
  type CreateGatewayDepositInput,
  type StripeStoreHealth,
  type StripeWalletStore,
  type StripeWebhookMutationInput,
  type StripeWebhookMutationResult,
} from '../server/stripeWalletStore';
import type {
  ClientDeposit,
  ClientDepositStatus,
  ClientLedgerEntry,
  ClientWallet,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  StripePaymentConfig,
  StripeTransaction,
  WalletCurrency,
} from '../types/client';
import { roundForCurrency } from './clientMath';
import {
  assertManualDepositPendingForTransition,
  canCreditRealWalletFromStripeTx,
  canTriggerRealHexzOrderFromStripeTx,
  computeStripeProductQuote,
  computeStripeTopupQuote,
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  detectClientTopupTampering,
  extractStripeSettlementSnapshot,
  resolveStripeKeysFromEnv,
  sanitizeStripePaymentConfig,
  STRIPE_GATEWAY_METHOD_ID,
  StripeTopupValidationError,
  validateAdminStripeConfigUpdate,
  validateStripeRuntimeMode,
} from './stripeTopup';

class InMemoryStripeWalletStore implements StripeWalletStore {
  permissionDenied = false;
  settings: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    dopPerUsd: 68,
    htgPerUsd: 148.99,
  };
  config: StripePaymentConfig = {
    ...DEFAULT_STRIPE_PAYMENT_CONFIG,
    active: true,
    adaptivePricingEnabled: true,
  };
  deposits = new Map<string, ClientDeposit>();
  wallets = new Map<string, ClientWallet>();
  ledger: ClientLedgerEntry[] = [];
  notifications: Array<{ id: string; ownerUid: string; titleFr: string }> = [];
  stripeEvents = new Map<
    string,
    { eventId: string; eventType: string; depositId: string; resultingStatus?: ClientDepositStatus }
  >();

  private assertAccess(): void {
    if (this.permissionDenied) {
      throw new StripeFirestorePermissionError(
        'PERMISSION_DENIED: Cloud Firestore IAM role missing in test simulation.'
      );
    }
  }

  async probeHealth(): Promise<StripeStoreHealth> {
    if (this.permissionDenied) {
      return {
        ok: false,
        permissionDenied: true,
        error: '7 PERMISSION_DENIED IAM',
      };
    }
    return { ok: true, permissionDenied: false, error: null };
  }

  async getStoreSettings(): Promise<StoreSettings> {
    this.assertAccess();
    return { ...this.settings };
  }

  async getPaymentConfig(): Promise<StripePaymentConfig> {
    this.assertAccess();
    return { ...this.config };
  }

  async savePaymentConfig(
    config: StripePaymentConfig,
    _adminEmail: string
  ): Promise<StripePaymentConfig> {
    this.assertAccess();
    this.config = sanitizeStripePaymentConfig({
      ...config,
      updatedAtIso: new Date().toISOString(),
    });
    return { ...this.config };
  }

  async createGatewayDeposit(input: CreateGatewayDepositInput): Promise<ClientDeposit> {
    this.assertAccess();
    const nowIso = new Date().toISOString();
    const dep: ClientDeposit = {
      id: input.id,
      ownerUid: input.ownerUid,
      clientEmail: input.clientEmail,
      clientName: input.clientName,
      methodId: STRIPE_GATEWAY_METHOD_ID,
      methodName: 'Carte Bancaire (Stripe)',
      kind: 'gateway',
      currency: input.quote.requestedCurrency,
      grossAmount: input.quote.requestedCreditAmount,
      feeAmount: 0,
      netCreditAmount: input.quote.requestedCreditAmount,
      paymentRef: `STRIPE-${input.id}`,
      senderName: input.clientName,
      note: input.adaptivePricingEnabled ? 'Stripe Checkout (Adaptive Pricing)' : 'Stripe Checkout (USD)',
      status: 'CREE',
      adminNote: '',
      requestedCurrency: input.quote.requestedCurrency,
      requestedCreditAmount: input.quote.requestedCreditAmount,
      usdReferenceAmount: input.quote.usdReferenceAmount,
      appliedDopPerUsd: input.quote.appliedDopPerUsd,
      appliedHtgPerUsd: input.quote.appliedHtgPerUsd,
      clientFeeUsd: input.quote.clientFeeUsd,
      capturedCurrency: 'USD',
      capturedAmount: input.quote.totalChargeUsd,
      settlementCurrency: 'USD',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    this.deposits.set(dep.id, dep);
    return { ...dep };
  }

  async attachStripeSessionToDeposit(
    depositId: string,
    stripeSessionId: string,
    paymentRef: string
  ): Promise<void> {
    this.assertAccess();
    const existing = this.deposits.get(depositId);
    if (existing) {
      this.deposits.set(depositId, {
        ...existing,
        stripeSessionId,
        paymentRef,
        updatedAtIso: new Date().toISOString(),
      });
    }
  }

  async markGatewayDepositFailedCreation(depositId: string, reason: string): Promise<void> {
    this.assertAccess();
    const existing = this.deposits.get(depositId);
    if (existing) {
      this.deposits.set(depositId, {
        ...existing,
        status: 'ECHEC',
        failureReason: reason,
        adminNote: reason,
      });
    }
  }

  async markGatewayDepositCancelled(depositId: string, ownerUid: string): Promise<ClientDeposit | null> {
    this.assertAccess();
    const existing = this.deposits.get(depositId);
    if (!existing || existing.ownerUid !== ownerUid) return null;
    if (existing.status === 'CREE') {
      const next: ClientDeposit = {
        ...existing,
        status: 'ANNULE',
        adminNote: 'Paiement annulé sur la page Stripe Checkout',
      };
      this.deposits.set(depositId, next);
      return { ...next };
    }
    return { ...existing };
  }

  async getDepositByIdForUser(depositId: string, uid: string): Promise<ClientDeposit | null> {
    this.assertAccess();
    const existing = this.deposits.get(depositId);
    if (!existing || existing.ownerUid !== uid) return null;
    return { ...existing };
  }

  async listRecentGatewayDepositsAdmin(limitCount = 40): Promise<ClientDeposit[]> {
    this.assertAccess();
    return Array.from(this.deposits.values()).slice(0, limitCount);
  }

  async processStripeWebhookEventAtomic(
    input: StripeWebhookMutationInput
  ): Promise<StripeWebhookMutationResult> {
    this.assertAccess();
    const seen = this.stripeEvents.get(input.eventId);
    if (seen) {
      return {
        duplicate: true,
        alreadyCredited: false,
        depositFound: Boolean(seen.depositId),
        depositId: seen.depositId || undefined,
        status: seen.resultingStatus,
      };
    }

    let resolvedId = input.depositId;
    if (!resolvedId && input.stripeSessionId) {
      for (const d of this.deposits.values()) {
        if (d.stripeSessionId === input.stripeSessionId) {
          resolvedId = d.id;
          break;
        }
      }
    }
    if (!resolvedId && input.stripePaymentIntentId) {
      for (const d of this.deposits.values()) {
        if (d.stripePaymentIntentId === input.stripePaymentIntentId) {
          resolvedId = d.id;
          break;
        }
      }
    }
    if (!resolvedId && input.stripeChargeId) {
      for (const d of this.deposits.values()) {
        if (d.stripeChargeId === input.stripeChargeId) {
          resolvedId = d.id;
          break;
        }
      }
    }

    if (!resolvedId || !this.deposits.has(resolvedId)) {
      this.stripeEvents.set(input.eventId, {
        eventId: input.eventId,
        eventType: input.eventType,
        depositId: resolvedId || '',
      });
      return {
        duplicate: false,
        alreadyCredited: false,
        depositFound: false,
        depositId: resolvedId,
      };
    }

    const dep = this.deposits.get(resolvedId)!;
    const snap = input.snapshot ?? null;
    const settlementPatch: Partial<ClientDeposit> = {
      ...(input.stripeSessionId ? { stripeSessionId: input.stripeSessionId } : {}),
      ...(snap?.stripePaymentIntentId || input.stripePaymentIntentId
        ? { stripePaymentIntentId: snap?.stripePaymentIntentId || input.stripePaymentIntentId }
        : {}),
      ...(snap?.stripeChargeId || input.stripeChargeId
        ? { stripeChargeId: snap?.stripeChargeId || input.stripeChargeId }
        : {}),
      ...(snap
        ? {
            presentmentCurrency: snap.presentmentCurrency,
            presentmentAmount: snap.presentmentAmount,
            capturedCurrency: snap.capturedCurrency,
            capturedAmount: snap.capturedAmount,
            settlementCurrency: snap.settlementCurrency,
            stripeFeeUsd: snap.stripeFeeUsd ?? dep.stripeFeeUsd ?? null,
            conversionFeeUsd: snap.conversionFeeUsd ?? dep.conversionFeeUsd ?? null,
            merchantNetUsd: snap.merchantNetUsd ?? dep.merchantNetUsd ?? null,
            exchangeRate: snap.exchangeRate ?? dep.exchangeRate ?? null,
          }
        : {}),
    };

    if (input.action === 'credit') {
      if (dep.status === 'APPROUVE') {
        this.deposits.set(dep.id, { ...dep, ...settlementPatch });
        this.stripeEvents.set(input.eventId, {
          eventId: input.eventId,
          eventType: input.eventType,
          depositId: dep.id,
          resultingStatus: 'APPROUVE',
        });
        return {
          duplicate: false,
          alreadyCredited: true,
          depositFound: true,
          depositId: dep.id,
          status: 'APPROUVE',
        };
      }

      const creditCurrency = dep.requestedCurrency || dep.currency;
      const creditAmount = roundForCurrency(
        dep.requestedCreditAmount ?? dep.netCreditAmount,
        creditCurrency
      );
      const walletId = `${dep.ownerUid}_${creditCurrency}`;
      const existingWallet = this.wallets.get(walletId);
      const before = existingWallet?.balance ?? 0;
      const after = roundForCurrency(before + creditAmount, creditCurrency);
      const txId = `depst-tx-${dep.id}`;

      this.wallets.set(walletId, {
        id: walletId,
        ownerUid: dep.ownerUid,
        currency: creditCurrency,
        balance: after,
        lastTxId: txId,
        updatedAtIso: new Date().toISOString(),
      });
      this.ledger.push({
        id: txId,
        ownerUid: dep.ownerUid,
        currency: creditCurrency,
        type: 'DEPOSIT',
        direction: 'CREDIT',
        amount: creditAmount,
        balanceBefore: before,
        balanceAfter: after,
        reference: settlementPatch.stripePaymentIntentId || dep.paymentRef,
        descriptionFr: `Recharge carte Stripe approuvée (${creditAmount} ${creditCurrency})`,
        descriptionEs: `Recarga tarjeta Stripe aprobada (${creditAmount} ${creditCurrency})`,
        createdAtIso: new Date().toISOString(),
      });
      this.notifications.push({
        id: `notif-${txId}`,
        ownerUid: dep.ownerUid,
        titleFr: `Recharge carte créditée (${creditAmount} ${creditCurrency})`,
      });
      this.deposits.set(dep.id, {
        ...dep,
        ...settlementPatch,
        status: 'APPROUVE',
        creditedAtIso: new Date().toISOString(),
      });
      this.stripeEvents.set(input.eventId, {
        eventId: input.eventId,
        eventType: input.eventType,
        depositId: dep.id,
        resultingStatus: 'APPROUVE',
      });
      return {
        duplicate: false,
        alreadyCredited: false,
        depositFound: true,
        depositId: dep.id,
        status: 'APPROUVE',
      };
    }

    let nextStatus: ClientDepositStatus = dep.status;
    let disputeStatus = dep.disputeStatus;
    let failureReason = dep.failureReason;
    if (input.action === 'pending' && dep.status === 'CREE') {
      nextStatus = 'EN_ATTENTE';
    } else if (input.action === 'fail' && dep.status !== 'APPROUVE' && dep.status !== 'REMBOURSE') {
      nextStatus = 'ECHEC';
      failureReason = input.failureReason || 'failed';
    } else if (input.action === 'expire' && (dep.status === 'CREE' || dep.status === 'EN_ATTENTE')) {
      nextStatus = 'EXPIRE';
    } else if (input.action === 'refund') {
      nextStatus = 'REMBOURSE';
    } else if (input.action === 'dispute_created') {
      nextStatus = 'LITIGE';
      disputeStatus = input.disputeStatus || 'needs_response';
    } else if (input.action === 'dispute_closed') {
      disputeStatus = input.disputeStatus || 'closed';
      if (disputeStatus === 'won' && dep.creditedAtIso) {
        nextStatus = 'APPROUVE';
      }
    }

    this.deposits.set(dep.id, {
      ...dep,
      ...settlementPatch,
      status: nextStatus,
      disputeStatus,
      failureReason,
    });
    this.stripeEvents.set(input.eventId, {
      eventId: input.eventId,
      eventType: input.eventType,
      depositId: dep.id,
      resultingStatus: nextStatus,
    });
    return {
      duplicate: false,
      alreadyCredited: false,
      depositFound: true,
      depositId: dep.id,
      status: nextStatus,
    };
  }
}

test('computeStripeTopupQuote computes server FX/cents accurately for USD, HTG, and DOP and enforces bounds', () => {
  const settings = { activeCurrencies: ['USD', 'HTG', 'DOP'] as WalletCurrency[], dopPerUsd: 68, htgPerUsd: 148.99 };
  const freeCfg = { ...DEFAULT_STRIPE_PAYMENT_CONFIG, active: true, feePercent: 0, feeFixedUsd: 0 };

  const qUsd = computeStripeTopupQuote({
    requestedCurrency: 'USD',
    requestedCreditAmount: 25,
    settings,
    config: freeCfg,
  });
  assert.equal(qUsd.usdReferenceCents, 2500);
  assert.equal(qUsd.clientFeeCents, 0);
  assert.equal(qUsd.totalChargeUsdCents, 2500);

  const qHtg = computeStripeTopupQuote({
    requestedCurrency: 'HTG',
    requestedCreditAmount: 1489.9,
    settings,
    config: freeCfg,
  });
  assert.equal(qHtg.requestedCreditAmount, 1489.9);
  assert.equal(qHtg.usdReferenceCents, 1000);
  assert.equal(qHtg.totalChargeUsdCents, 1000);

  const qDopWithFee = computeStripeTopupQuote({
    requestedCurrency: 'DOP',
    requestedCreditAmount: 680,
    settings,
    config: { ...freeCfg, feePercent: 3.5, feeFixedUsd: 0.5, minFeeUsd: 0.75, maxFeeUsd: 10 },
  });
  assert.equal(qDopWithFee.usdReferenceCents, 1000);
  assert.equal(qDopWithFee.clientFeeCents, 85); // 0.35 + 0.50 = 0.85 USD
  assert.equal(qDopWithFee.totalChargeUsdCents, 1085);

  assert.throws(
    () =>
      computeStripeTopupQuote({
        requestedCurrency: 'USD',
        requestedCreditAmount: 2,
        settings,
        config: freeCfg,
      }),
    (err: unknown) => err instanceof StripeTopupValidationError && err.code === 'below_min_usd'
  );

  assert.throws(
    () =>
      computeStripeTopupQuote({
        requestedCurrency: 'HTG',
        requestedCreditAmount: 1000,
        settings: { ...settings, activeCurrencies: ['USD'] },
        config: freeCfg,
      }),
    (err: unknown) => err instanceof StripeTopupValidationError && err.code === 'currency_disabled'
  );
});

test('detectClientTopupTampering, validateStripeRuntimeMode, and validateAdminStripeConfigUpdate block forged payloads and mismatched keys', () => {
  assert.ok(detectClientTopupTampering({ currency: 'USD', creditAmount: 10, feePercent: 0 }));
  assert.ok(detectClientTopupTampering({ currency: 'USD', creditAmount: 10, usdReferenceAmount: 1 }));
  assert.equal(detectClientTopupTampering({ currency: 'USD', creditAmount: 10 }), null);

  const liveKeyInTestMode = validateStripeRuntimeMode({
    stripeModeEnv: 'test',
    secretKey: 'sk_live_fake_key_123456',
    webhookSecret: 'whsec_test_123',
  });
  assert.equal(liveKeyInTestMode.modeValid, false);

  const testKeyInLiveMode = validateStripeRuntimeMode({
    stripeModeEnv: 'live',
    secretKey: 'sk_test_fake_key_123456',
    webhookSecret: 'whsec_test_123',
  });
  assert.equal(testKeyInLiveMode.modeValid, false);

  const validTest = validateStripeRuntimeMode({
    stripeModeEnv: 'test',
    secretKey: 'sk_test_fake_key_123456',
    webhookSecret: 'whsec_test_123',
  });
  assert.equal(validTest.modeValid, true);
  assert.equal(validTest.error, null);

  const badAdmin = validateAdminStripeConfigUpdate({ minUsd: 500, maxUsd: 100 });
  assert.equal(badAdmin.ok, false);
});

test('extractStripeSettlementSnapshot extracts Adaptive Pricing presentment and settlement fees accurately', () => {
  const snapshot = extractStripeSettlementSnapshot({
    session: {
      id: 'cs_test_123',
      currency: 'usd',
      amount_total: 1000,
      payment_intent: {
        id: 'pi_test_123',
        latest_charge: {
          id: 'ch_test_123',
          currency: 'usd',
          amount: 1000,
          balance_transaction: {
            currency: 'usd',
            amount: 1000,
            fee: 79,
            net: 921,
            exchange_rate: 1.07,
            fee_details: [
              { type: 'stripe_fee', amount: 59, currency: 'usd', description: 'Stripe processing fees' },
              { type: 'currency_conversion_fee', amount: 20, currency: 'usd', description: 'Currency conversion fee' },
            ],
          },
        },
      },
      presentment_details: {
        presentment_currency: 'eur',
        presentment_amount: 940,
      },
    },
  });

  assert.equal(snapshot.presentmentCurrency, 'EUR');
  assert.equal(snapshot.presentmentAmount, 9.4);
  assert.equal(snapshot.capturedCurrency, 'USD');
  assert.equal(snapshot.capturedAmount, 10);
  assert.equal(snapshot.stripeFeeUsd, 0.79);
  assert.equal(snapshot.conversionFeeUsd, 0.2);
  assert.equal(snapshot.merchantNetUsd, 9.21);
  assert.equal(snapshot.exchangeRate, 1.07);
  assert.equal(snapshot.stripePaymentIntentId, 'pi_test_123');
  assert.equal(snapshot.stripeChargeId, 'ch_test_123');
});

test('assertManualDepositPendingForTransition prevents double-crediting or rejecting non-pending manual deposits', () => {
  assert.doesNotThrow(() => assertManualDepositPendingForTransition('EN_ATTENTE', 'approve'));
  assert.throws(() => assertManualDepositPendingForTransition('APPROUVE', 'approve'));
  assert.throws(() => assertManualDepositPendingForTransition('APPROUVE', 'reject'));
  assert.throws(() => assertManualDepositPendingForTransition('CREE', 'approve'));
});

test('Stripe Express endpoints + Webhook cryptographically handle USD/HTG/DOP wallets, Adaptive Pricing, idempotency, refunds, disputes, and PERMISSION_DENIED fail-closed', async () => {
  const store = new InMemoryStripeWalletStore();
  const realStripe = new Stripe('sk_test_00000000000000000000000000');
  const webhookSecret = 'whsec_test_integration_secret_123456';

  const capturedCreateParams: Array<Record<string, unknown>> = [];
  const mockedSessionsById = new Map<string, Record<string, unknown>>();
  let sessionCounter = 0;
  let failCreation = false;

  const fakeStripeClientFactory = () =>
    ({
      webhooks: realStripe.webhooks,
      checkout: {
        sessions: {
          create: async (params: Record<string, unknown>) => {
            if(failCreation)throw Error('private-fixture-detail');
            sessionCounter += 1;
            const id = `cs_test_mock_${sessionCounter}`;
            capturedCreateParams.push(params);
            const sess = {
              id,
              url: `https://checkout.stripe.com/c/pay/${id}`,
              status: 'open',
              payment_status: 'unpaid',
              metadata: params.metadata,
              client_reference_id: params.client_reference_id,
              currency: 'usd',
              amount_total: (params.line_items as Array<{ price_data: { unit_amount: number } }>)[0]
                .price_data.unit_amount,
            };
            mockedSessionsById.set(id, sess);
            return sess;
          },
          retrieve: async (id: string) => {
            return (
              mockedSessionsById.get(id) ?? {
                id,
                currency: 'usd',
                amount_total: 1000,
                payment_status: 'paid',
              }
            );
          },
        },
      },
      balanceTransactions: {
        retrieve: async () => ({
          currency: 'usd',
          amount: 1000,
          fee: 59,
          net: 941,
          fee_details: [{ type: 'stripe_fee', amount: 59, currency: 'usd' }],
        }),
      },
    }) as unknown as Stripe;

  const app = express();
  app.post(
    '/api/stripe/webhook',
    express.raw({ type: 'application/json' }),
    createStripeWebhookHandler({
      store,
      stripeClientFactory: fakeStripeClientFactory,
      getEnv: () => ({
        stripeMode: 'test',
        secretKey: 'sk_test_00000000000000000000000000',
        webhookSecret,
      }),
    })
  );
  app.use(express.json());
  app.use(
    '/api',
    createStripeApiRouter({
      store,
      stripeClientFactory: fakeStripeClientFactory,
      getEnv: () => ({
        stripeMode: 'test',
        secretKey: 'sk_test_00000000000000000000000000',
        webhookSecret,
        appUrl: 'https://e-topup.test',
      }),
      requireVerifiedUser: (req: StripeAuthenticatedRequest, _res, next) => {
        req.userUid = 'user-test-1';
        req.userEmail = 'client@test.local';
        req.userName = 'Jean Client';
        next();
      },
      requireVerifiedAdmin: (req: StripeAuthenticatedRequest, _res, next) => {
        req.adminUid = 'admin-1';
        req.adminEmail = 'Harrysthilaire98@gmail.com';
        next();
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Public config check
    const cfgRes = await fetch(`${baseUrl}/api/stripe/config`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = (await cfgRes.json()) as { available: boolean; mode: string; dopPerUsd: number };
    assert.equal(cfgJson.available, true);
    assert.equal(cfgJson.mode, 'test');
    assert.equal(cfgJson.dopPerUsd, 68);

    // 2. Client payload tampering blocked with 400
    const tamperRes = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currency: 'HTG',
        creditAmount: 1489.9,
        feePercent: 0,
        usdReferenceAmount: 0.5,
      }),
    });
    assert.equal(tamperRes.status, 400);

    // 3. Create Checkout Sessions for HTG, DOP, and USD
    const csHtgRes = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currency: 'HTG',
        creditAmount: 1489.9,
        idempotencyKey: 'htg_attempt_1',
      }),
    });
    assert.equal(csHtgRes.status, 201);
    const csHtg = (await csHtgRes.json()) as { depositId: string; sessionId: string };
    assert.deepEqual(capturedCreateParams[0].adaptive_pricing, { enabled: true });

    // Read-only GET /api/stripe/topups/:id NEVER credits wallet
    const pollBeforeWebhook = await fetch(`${baseUrl}/api/stripe/topups/${csHtg.depositId}`);
    assert.equal(pollBeforeWebhook.status, 200);
    const pollBeforeJson = (await pollBeforeWebhook.json()) as { deposit: ClientDeposit };
    assert.equal(pollBeforeJson.deposit.status, 'CREE');
    assert.equal(store.wallets.size, 0);

    // 4. Webhook with bad signature rejected (400)
    const badSigRes = await fetch(`${baseUrl}/api/stripe/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=123,v1=deadbeef' },
      body: JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed' }),
    });
    assert.equal(badSigRes.status, 400);

    // 5. Valid signed webhook credits HTG wallet once
    mockedSessionsById.set(csHtg.sessionId, {
      id: csHtg.sessionId,
      currency: 'usd',
      amount_total: 1000,
      payment_status: 'paid',
      metadata: { depositId: csHtg.depositId, ownerUid: 'user-test-1' },
      presentment_details: { presentment_currency: 'cad', presentment_amount: 1420 },
      payment_intent: {
        id: 'pi_htg_1',
        latest_charge: {
          id: 'ch_htg_1',
          currency: 'usd',
          amount: 1000,
          balance_transaction: {
            currency: 'usd',
            amount: 1000,
            fee: 79,
            net: 921,
            exchange_rate: 1.42,
            fee_details: [{ type: 'currency_conversion_fee', amount: 20, currency: 'usd' }],
          },
        },
      },
    });

    const signAndSendWebhook = async (eventObj: Record<string, unknown>) => {
      const payload = JSON.stringify(eventObj);
      const header = realStripe.webhooks.generateTestHeaderString({
        payload,
        secret: webhookSecret,
      });
      return fetch(`${baseUrl}/api/stripe/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': header,
        },
        body: payload,
      });
    };

    const whHtg1 = await signAndSendWebhook({
      id: 'evt_htg_paid_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: csHtg.sessionId,
          payment_status: 'paid',
          metadata: { depositId: csHtg.depositId },
        },
      },
    });
    assert.equal(whHtg1.status, 200);
    const whHtg1Json = (await whHtg1.json()) as StripeWebhookMutationResult;
    assert.equal(whHtg1Json.duplicate, false);
    assert.equal(whHtg1Json.status, 'APPROUVE');
    assert.equal(store.wallets.get('user-test-1_HTG')?.balance, 1489.9);
    assert.equal(store.deposits.get(csHtg.depositId)?.presentmentCurrency, 'CAD');
    assert.equal(store.deposits.get(csHtg.depositId)?.stripeFeeUsd, 0.79);

    // 6. Replay SAME event.id -> duplicate=true, no double credit
    const whHtgDup = await signAndSendWebhook({
      id: 'evt_htg_paid_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: csHtg.sessionId,
          payment_status: 'paid',
          metadata: { depositId: csHtg.depositId },
        },
      },
    });
    assert.equal(whHtgDup.status, 200);
    assert.equal(((await whHtgDup.json()) as StripeWebhookMutationResult).duplicate, true);
    assert.equal(store.wallets.get('user-test-1_HTG')?.balance, 1489.9);

    // 7. Different event.id targeting ALREADY APPROUVE deposit -> alreadyCredited=true, no double credit
    const whHtgSecondEvt = await signAndSendWebhook({
      id: 'evt_htg_paid_2',
      object: 'event',
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          id: csHtg.sessionId,
          payment_status: 'paid',
          metadata: { depositId: csHtg.depositId },
        },
      },
    });
    assert.equal(whHtgSecondEvt.status, 200);
    assert.equal(((await whHtgSecondEvt.json()) as StripeWebhookMutationResult).alreadyCredited, true);
    assert.equal(store.wallets.get('user-test-1_HTG')?.balance, 1489.9);
    assert.equal(store.ledger.length, 1);

    // 8. Independent DOP & USD wallets credited accurately + async pending -> succeeded
    const csDopRes = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'DOP', creditAmount: 680, idempotencyKey: 'dop_attempt_1' }),
    });
    const csDop = (await csDopRes.json()) as { depositId: string; sessionId: string };
    mockedSessionsById.set(csDop.sessionId, {
      id: csDop.sessionId,
      currency: 'usd',
      amount_total: 1000,
      payment_status: 'unpaid',
      metadata: { depositId: csDop.depositId },
    });
    await signAndSendWebhook({
      id: 'evt_dop_pending',
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: { id: csDop.sessionId, payment_status: 'unpaid', metadata: { depositId: csDop.depositId } } },
    });
    assert.equal(store.deposits.get(csDop.depositId)?.status, 'EN_ATTENTE');
    assert.equal(store.wallets.get('user-test-1_DOP'), undefined);

    mockedSessionsById.set(csDop.sessionId, {
      id: csDop.sessionId,
      currency: 'usd',
      amount_total: 1000,
      payment_status: 'paid',
      metadata: { depositId: csDop.depositId },
      payment_intent: 'pi_dop_1',
    });
    await signAndSendWebhook({
      id: 'evt_dop_async_ok',
      object: 'event',
      type: 'checkout.session.async_payment_succeeded',
      data: { object: { id: csDop.sessionId, payment_status: 'paid', metadata: { depositId: csDop.depositId } } },
    });
    assert.equal(store.deposits.get(csDop.depositId)?.status, 'APPROUVE');
    assert.equal(store.wallets.get('user-test-1_DOP')?.balance, 680);

    // 9. Cancel & expired & refund & dispute transitions
    const csUsdRes = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'USD', creditAmount: 20, idempotencyKey: 'usd_attempt_1' }),
    });
    const csUsd = (await csUsdRes.json()) as { depositId: string; sessionId: string };
    const cancelRes = await fetch(`${baseUrl}/api/stripe/topups/${csUsd.depositId}/cancel`, {
      method: 'POST',
    });
    assert.equal(((await cancelRes.json()) as { deposit: ClientDeposit }).deposit.status, 'ANNULE');

    // Dispute created & won on HTG charge
    await signAndSendWebhook({
      id: 'evt_dispute_open',
      object: 'event',
      type: 'charge.dispute.created',
      data: { object: { id: 'dp_1', charge: 'ch_htg_1', payment_intent: 'pi_htg_1', status: 'needs_response' } },
    });
    assert.equal(store.deposits.get(csHtg.depositId)?.status, 'LITIGE');

    await signAndSendWebhook({
      id: 'evt_dispute_won',
      object: 'event',
      type: 'charge.dispute.closed',
      data: { object: { id: 'dp_1', charge: 'ch_htg_1', payment_intent: 'pi_htg_1', status: 'won' } },
    });
    assert.equal(store.deposits.get(csHtg.depositId)?.status, 'APPROUVE');

    // Refunded HTG charge
    await signAndSendWebhook({
      id: 'evt_refund_1',
      object: 'event',
      type: 'charge.refunded',
      data: { object: { id: 'ch_htg_1', payment_intent: 'pi_htg_1', balance_transaction: 'txn_ref_1' } },
    });
    assert.equal(store.deposits.get(csHtg.depositId)?.status, 'REMBOURSE');

    failCreation=true;
    const failedCheckout=await fetch(baseUrl+'/api/stripe/checkout-session',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({currency:'USD',creditAmount:10,idempotencyKey:'legacy_error_1'}),
    });
    assert.equal(failedCheckout.status,502);
    const failedDeposit=Array.from(store.deposits.values()).at(-1);
    assert.equal(failedDeposit?.status,'ECHEC');
    assert.doesNotMatch(JSON.stringify(failedDeposit),/private-fixture-detail/);
    assert.doesNotMatch(await failedCheckout.text(),/private-fixture-detail/);
    failCreation=false;

    // 10. PERMISSION_DENIED fails closed with HTTP 503 for checkout and webhook
    store.permissionDenied = true;
    const permDeniedCheckout = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'USD', creditAmount: 10 }),
    });
    assert.equal(permDeniedCheckout.status, 503);

    const permDeniedWebhook = await signAndSendWebhook({
      id: 'evt_perm_denied',
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: { id: csHtg.sessionId, payment_status: 'paid', metadata: { depositId: csHtg.depositId } } },
    });
    assert.equal(permDeniedWebhook.status, 503);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('resolveStripeKeysFromEnv strictly separates test and live keys and refuses fallback across modes', () => {
  const testEnv = {
    STRIPE_MODE: 'test',
    STRIPE_SECRET_KEY_TEST: 'sk_test_abc123',
    STRIPE_PUBLISHABLE_KEY_TEST: 'pk_test_abc123',
    STRIPE_SECRET_KEY_LIVE: 'sk_live_prod999',
    STRIPE_PUBLISHABLE_KEY_LIVE: 'pk_live_prod999',
  };
  const resolvedTest = resolveStripeKeysFromEnv(testEnv);
  assert.equal(resolvedTest.mode, 'test');
  assert.equal(resolvedTest.secretKey, 'sk_test_abc123');
  assert.equal(resolvedTest.publishableKey, 'pk_test_abc123');

  const resolvedLive = resolveStripeKeysFromEnv({ ...testEnv, STRIPE_MODE: 'live' });
  assert.equal(resolvedLive.mode, 'live');
  assert.equal(resolvedLive.secretKey, 'sk_live_prod999');
  assert.equal(resolvedLive.publishableKey, 'pk_live_prod999');

  // If STRIPE_MODE=live but only TEST key is present, it MUST NOT fall back to TEST key
  const liveMissingKey = resolveStripeKeysFromEnv({
    STRIPE_MODE: 'live',
    STRIPE_SECRET_KEY_TEST: 'sk_test_abc123',
  });
  assert.equal(liveMissingKey.mode, 'live');
  assert.equal(liveMissingKey.secretKey, '');
});

test('computeStripeProductQuote computes Card vs USDC 1.5% estimated fees and promo discounts accurately', () => {
  const settings: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    activeCurrencies: ['USD', 'HTG', 'DOP'],
    dopPerUsd: 68,
    htgPerUsd: 148.99,
  };
  const item: PublicCatalogItem = {
    id: 'ff-520',
    category: 'topup_game',
    brand: 'Free Fire',
    productName: '520 Diamonds',
    badgeEmoji: '💎',
    logoUrl: '',
    faceValue: 520,
    currency: 'USD',
    faceCurrency: 'DIAMONDS',
    region: 'Global',
    hexzProductId: 'hx-ff-520',
    hexzFamilyId: 'ff',
    hexzSection: 'Diamonds',
    hexzType: 'topup',
    priceUsd: 10,
    priceDop: 680,
    priceHtg: 1489.9,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: true,
    isNew: false,
    inStock: true,
    availableStock: null,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: true,
    targetFields: ['playerId'],
    targetSchema: [],
    targetFieldLabelFr: 'ID Joueur',
    targetFieldLabelEs: 'ID Jugador',
    acceptsGiftMessage: false,
    descriptionFr: '',
    descriptionEs: '',
    instructionsFr: '',
    instructionsEs: '',
    minQuantity: 1,
    maxQuantity: 10,
  };
  const cfg: StripePaymentConfig = {
    ...DEFAULT_STRIPE_PAYMENT_CONFIG,
    active: true,
    feePercent: 3.9,
    feeFixedUsd: 0.3,
    cryptoFeePercent: 1.5,
    cryptoFeeFixedUsd: 0,
    enableCryptoUsdc: true,
    minUsd: 2,
    maxUsd: 1000,
    minFeeUsd: 0,
    maxFeeUsd: 100,
  };

  for (const list of [[], ['HTG'], ['USD','EUR'], 'USD', null, ['USD','DOP','HTG','USD']]) {
    const restricted = { ...settings, activeCurrencies: list as WalletCurrency[] };
    assert.throws(() => computeStripeProductQuote({
      item, quantity: 1, saleCurrency: 'USD', promo: null,
      paymentMethodChoice: 'card', settings: restricted, config: cfg,
    }), { code: 'currency_disabled' });
    assert.throws(() => computeStripeTopupQuote({
      requestedCurrency: 'USD', requestedCreditAmount: 10, settings: restricted, config: cfg,
    }), { code: 'currency_disabled' });
  }

  for (const quantity of [1.5, 501, Infinity]) {
    assert.throws(() => computeStripeProductQuote({
      item: { ...item, maxQuantity: 1000 }, quantity, saleCurrency: 'USD', promo: null,
      paymentMethodChoice: 'card', settings, config: cfg,
    }), { code: 'invalid_quantity' });
  }

  assert.throws(() => computeStripeProductQuote({
    item, quantity: 1, saleCurrency: 'USD', paymentMethodChoice: 'card', settings, config: cfg,
    promo: {id:'SMALL',code:'SMALL',discountType:'percent',discountValue:0.001,
      currency:'USD',minOrderAmount:0,maxUses:1,usedCount:0,active:true,expiresAtIso:''},
  }), {code:'invalid_promo'});

  const cardQuote = computeStripeProductQuote({
    item,
    quantity: 1,
    saleCurrency: 'USD',
    promo: null,
    paymentMethodChoice: 'card',
    settings,
    config: cfg,
  });
  assert.equal(cardQuote.usdReferenceAmount, 10);
  assert.equal(cardQuote.estimatedFeeUsd, 0.69); // 10 * 3.9% + 0.30
  assert.equal(cardQuote.totalChargeUsd, 10.69);

  const usdcQuote = computeStripeProductQuote({
    item,
    quantity: 1,
    saleCurrency: 'HTG',
    promo: null,
    paymentMethodChoice: 'crypto',
    settings,
    config: cfg,
  });
  assert.equal(usdcQuote.saleCurrency, 'HTG');
  assert.equal(usdcQuote.netProductAmount, 1489.9);
  assert.equal(usdcQuote.usdReferenceAmount, 10);
  assert.equal(usdcQuote.estimatedFeeUsd, 0.15); // 1.5%
  assert.equal(usdcQuote.totalChargeUsd, 10.15);
});

class InMemoryStripeCheckoutStore implements StripeCheckoutStore {
  settings: StoreSettings = {
    ...DEFAULT_STORE_SETTINGS,
    activeCurrencies: ['USD', 'HTG', 'DOP'],
    dopPerUsd: 68,
    htgPerUsd: 148.99,
    autoFulfillHexz: true,
  };
  config: StripePaymentConfig = {
    ...DEFAULT_STRIPE_PAYMENT_CONFIG,
    active: true,
    enableCryptoUsdc: true,
    minUsd: 2,
    maxUsd: 1000,
  };
  catalog = new Map<string, PublicCatalogItem>();
  promos = new Map<string, PromoCode>();
  transactions = new Map<string, StripeTransaction>();
  liveWalletCredits: Array<{ uid: string; currency: WalletCurrency; amount: number; ledgerId: string }> = [];
  liveOrders: Array<{ orderId: string; receiptNumber: string; hexzOrderId?: string }> = [];

  async getPublicStoreSettings(): Promise<StoreSettings> {
    return this.settings;
  }
  async getPublicStripeConfig(): Promise<StripePaymentConfig> {
    return this.config;
  }
  async getPublicCatalogItem(catalogItemId: string): Promise<PublicCatalogItem | null> {
    return this.catalog.get(catalogItemId) ?? null;
  }
  async getPromoCodeForUser(code: string): Promise<PromoCode | null> {
    return this.promos.get(code.toUpperCase()) ?? null;
  }
  async getAdminPaymentConfig(): Promise<StripePaymentConfig> {
    return this.config;
  }
  async saveAdminPaymentConfig(config: StripePaymentConfig): Promise<StripePaymentConfig> {
    this.config = sanitizeStripePaymentConfig(config);
    return this.config;
  }
  async createStripeTransaction(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>
  ): Promise<StripeTransaction> {
    const now = new Date().toISOString();
    const full: StripeTransaction = { ...tx, id: txId, createdAtIso: now, updatedAtIso: now };
    this.transactions.set(txId, full);
    return full;
  }
  async findCheckoutTransaction(txId: string, ownerUid: string) {
    const tx = this.transactions.get(txId);
    return tx?.ownerUid === ownerUid ? tx : null;
  }
  async getStripeTransaction(txId: string): Promise<StripeTransaction | null> {
    return this.transactions.get(txId) ?? null;
  }
  async listStripeTransactionsAdmin(): Promise<StripeTransaction[]> {
    return Array.from(this.transactions.values());
  }
  async upsertDiscoveredSessionAdmin(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>
  ): Promise<boolean> {
    if (this.transactions.has(txId)) return false;
    await this.createStripeTransaction(txId, tx);
    return true;
  }
  async updateStripeTransactionAdmin(
    txId: string,
    patchFields: Record<string, unknown>
  ): Promise<void> {
    const cur = this.transactions.get(txId);
    if (!cur) throw new Error('Transaction introuvable');
    this.transactions.set(txId, {
      ...cur,
      ...(patchFields as Partial<StripeTransaction>),
      updatedAtIso: new Date().toISOString(),
    });
  }
  async approveWalletTopupLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    adminEmail: string;
    adminNote?: string;
  }): Promise<{ nextBalance: number; ledgerId: string }> {
    const ledgerId = `stled-${params.tx.id}`;
    this.liveWalletCredits.push({
      uid: params.tx.ownerUid,
      currency: params.tx.requestedCurrency,
      amount: params.tx.requestedAmount,
      ledgerId,
    });
    await this.updateStripeTransactionAdmin(params.tx.id, {
      status: 'APPROUVE',
      walletCredited: true,
      testModeSimulated: false,
      creditedLedgerId: ledgerId,
      approvedByEmail: params.adminEmail,
      approvedAtIso: new Date().toISOString(),
      adminNote: params.adminNote || 'Approuvé LIVE',
    });
    return { nextBalance: params.tx.requestedAmount, ledgerId };
  }
  async approveProductOrderLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    orderId: string;
    receiptNumber: string;
    hexzOrderId?: string;
    adminEmail: string;
    adminNote?: string;
  }): Promise<{ orderId: string }> {
    this.liveOrders.push({
      orderId: params.orderId,
      receiptNumber: params.receiptNumber,
      hexzOrderId: params.hexzOrderId,
    });
    await this.updateStripeTransactionAdmin(params.tx.id, {
      status: 'APPROUVE',
      hexzTriggered: true,
      testModeSimulated: false,
      createdOrderId: params.orderId,
      createdHexzOrderId: params.hexzOrderId || '',
      approvedByEmail: params.adminEmail,
      approvedAtIso: new Date().toISOString(),
      adminNote: params.adminNote || 'Approuvé LIVE',
    });
    return { orderId: params.orderId };
  }
}

test('Stripe Checkout API manual-verification flow supports Guest (Card & USDC fallback), Product, Wallet, and strictly isolates TEST vs LIVE', async () => {
  const txStore = new InMemoryStripeCheckoutStore();
  txStore.catalog.set('ff-520', {
    id: 'ff-520',
    category: 'topup_game',
    brand: 'Free Fire',
    productName: '520 Diamonds',
    badgeEmoji: '💎',
    logoUrl: '',
    faceValue: 520,
    currency: 'USD',
    faceCurrency: 'DIAMONDS',
    region: 'Global',
    hexzProductId: 'hx-ff-520',
    hexzFamilyId: 'ff',
    hexzSection: 'Diamonds',
    hexzType: 'topup',
    priceUsd: 10,
    priceDop: 680,
    priceHtg: 1489.9,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: true,
    isNew: false,
    inStock: true,
    availableStock: null,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: true,
    targetFields: ['playerId'],
    targetSchema: [],
    targetFieldLabelFr: 'ID Joueur',
    targetFieldLabelEs: 'ID Jugador',
    acceptsGiftMessage: false,
    descriptionFr: '',
    descriptionEs: '',
    instructionsFr: '',
    instructionsEs: '',
    minQuantity: 1,
    maxQuantity: 10,
  });

  let couponFixture = false;
  let activeMode: 'test' | 'live' = 'test';
  let cryptoAccountEnabled = true;
  let hexzCalls = 0;
  let sessionCounter = 0;
  let failCreation = false;
  let returnReads = 0;
  const sessionsById = new Map<string, Record<string, unknown>>();

  const fakeStripeFactory = () =>
    ({
      checkout: {
        sessions: {
          create: async (params: Record<string, unknown>) => {
            const pmt = (params.allowed_payment_method_types ??
              params.payment_method_types) as string[] | undefined;
            if (pmt?.includes('crypto') && !cryptoAccountEnabled) {
              throw new Error('crypto payment method is not activated on this Stripe account');
            }
            if(failCreation)throw Error('private-fixture-detail');
            sessionCounter += 1;
            const prefix = activeMode === 'live' ? 'cs_live_mock_' : 'cs_test_mock_';
            const id = `${prefix}${sessionCounter}`;
            const unitAmount = (
              params.line_items as Array<{ price_data: { unit_amount: number } }>
            )[0].price_data.unit_amount;
            const sess = {
              id,
              url: `https://checkout.stripe.com/c/pay/${id}`,
              livemode: activeMode === 'live',
              status: 'open',
              payment_status: 'unpaid',
              currency: 'usd',
              amount_total: unitAmount,
              client_reference_id: params.client_reference_id,
              metadata: params.metadata,
            };
            sessionsById.set(id, sess);
            return sess;
          },
          retrieve: async (id: string) => {
            returnReads++;
            const sess = sessionsById.get(id);
            if (!sess) throw new Error('Session introuvable');
            return sess;
          },
          list: async () => ({
            data: Array.from(sessionsById.values()),
          }),
        },
      },
    }) as unknown as Stripe;

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createStripeApiRouter({
      txStore,
      stripeClientFactory: fakeStripeFactory,
      getEnv: () => ({
        stripeMode: activeMode,
        secretKey: activeMode === 'live' ? 'sk_live_mock_123456' : 'sk_test_mock_123456',
        publishableKey: activeMode === 'live' ? 'pk_live_mock_123456' : 'pk_test_mock_123456',
        appUrl: 'https://e-topup.test',
      }),
      requireVerifiedUser: (req: StripeAuthenticatedRequest, _res, next) => {
        req.userUid = couponFixture ? 'demo-coupon' : activeMode === 'live' ? 'demo-product' : 'uid-client-1';
        req.userEmail = 'client@e-topup.test';
        req.userName = 'Client Test';
        req.userToken = 'tok-user-1';
        next();
      },
      requireVerifiedAdmin: (req: StripeAuthenticatedRequest, _res, next) => {
        req.adminUid = 'uid-admin-1';
        req.adminEmail = 'harrysthilaire98@gmail.com';
        req.adminToken = 'tok-admin-1';
        next();
      },
      triggerLiveHexzOrder: async (params): Promise<LiveHexzFulfillResult> => {
        hexzCalls += 1;
        return {
          hexzOrderId: `hxord-${params.orderId}`,
          hexzReferenceCode: 'REF-HEXZ-LIVE',
          deliveredCodes: ['CODE-1234'],
          fulfillmentStatus: 'LIVRE',
        };
      },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    for (const path of ['guest/checkout-session','product-checkout-session','checkout-session']) {
      for (const origin of ['https://other.test','https://e-topup.test.other.test','null']) {
        const blocked = await fetch(baseUrl+'/api/stripe/'+path, {
          method:'POST', headers:{origin,'content-type':'application/json'}, body:'{}',
        });
        assert.equal(blocked.status,403);
      }
    }
    for (const path of ['guest/checkout-session','product-checkout-session']) {
      const invalid = await fetch(baseUrl+'/api/stripe/'+path, {
        method:'POST',headers:{origin:'https://e-topup.test','content-type':'application/json'},
        body:JSON.stringify({guestEmail:'fixture@example.test',catalogItemId:'ff-520',quantity:1.5,
          saleCurrency:'USD',paymentMethodChoice:'card',targetPayload:{playerId:'987654321'}}),
      });
      assert.equal(invalid.status,400);
      assert.equal(((await invalid.json()) as {code:string}).code,'invalid_quantity');
    }
    assert.equal(sessionCounter,0);
    assert.equal(txStore.transactions.size,0);

    for (const path of ['guest/checkout-session','product-checkout-session']) {
      const invalid = await fetch(baseUrl+'/api/stripe/'+path, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({guestEmail:'demo@example.test',catalogItemId:'ff-520',quantity:1,
          saleCurrency:'USD',paymentMethodChoice:'card',targetPayload:{playerId:'1'.repeat(161)}}),
      });
      assert.equal(invalid.status,400);
      assert.equal((await invalid.json() as {code:string}).code,'invalid_target_payload');
      assert.equal(sessionCounter,0);
    }
    couponFixture = true;
    txStore.promos.set('SAVE', {id:'SAVE',code:'SAVE',currency:'USD',active:true,discountType:'percent',
      discountValue:10,minOrderAmount:0,maxUses:1,usedCount:0,expiresAtIso:''});
    const couponRequest=(change:object)=>fetch(baseUrl+'/api/stripe/product-checkout-session',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({catalogItemId:'ff-520',quantity:1,saleCurrency:'USD',paymentMethodChoice:'card',
        targetPayload:{playerId:'987654321'},...change}),
    });
    for(const promoCode of ['MISSING','SA/VE',false,null]){
      const result=await couponRequest({promoCode});
      assert.equal(result.status,400);
      assert.equal((await result.json() as {code:string}).code,'invalid_promo');
    }
    for(const promoQuote of [{discountMinor:101,netMinor:900},{discountMinor:100,netMinor:901},null]){
      const result=await couponRequest({promoCode:'save',promoQuote});
      assert.equal(result.status,409);
      assert.equal((await result.json() as {code:string}).code,'promo_changed');
    }
    assert.equal(sessionCounter,0);
    assert.equal(txStore.transactions.size,0);
    couponFixture = false;
    // 1. Guest checkout validates email & targetPayload before creating Stripe session
    const badGuestRes = await fetch(`${baseUrl}/api/stripe/guest/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        guestEmail: 'invalid-email',
        catalogItemId: 'ff-520',
        quantity: 1,
        saleCurrency: 'USD',
      }),
    });
    assert.equal(badGuestRes.status, 400);

    // 2. Guest checkout with USDC succeeds when Stripe Crypto is active
    const guestUsdcRes = await fetch(`${baseUrl}/api/stripe/guest/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        guestEmail: 'guest@e-topup.test',
        guestName: 'Invité Test',
        catalogItemId: 'ff-520',
        quantity: 1,
        saleCurrency: 'USD',
        paymentMethodChoice: 'crypto',
        targetPayload: { playerId: '987654321' },
        idempotencyKey: 'guest_usdc_1',
      }),
    });
    assert.equal(guestUsdcRes.status, 201);
    const guestUsdcJson = (await guestUsdcRes.json()) as {
      txId: string;
      internalRef: string;
      sessionId: string;
    };
    assert.match(guestUsdcJson.internalRef, /^ETP-INV-/);

    const guestCookie = guestUsdcRes.headers.get('set-cookie') || '';
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=3600', 'Path=/api/stripe/return-status']) {
      assert.ok(guestCookie.split('; ').includes(flag));
    }
    assert.ok(!guestCookie.includes(guestUsdcJson.sessionId));
    const proof = guestCookie.split(';')[0];
    const checkReturn = async (cookie: string, id = guestUsdcJson.sessionId, ref = guestUsdcJson.internalRef) => {
      const query = new URLSearchParams({session_id:id,tx_ref:ref,outcome:'success'});
      const response = await fetch(baseUrl+'/api/stripe/return-status?'+query, {headers:{cookie}});
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control') || '', /no-store/);
      return await response.json() as Record<string, unknown>;
    };
    const unavailable = { verificationStatus:'UNAVAILABLE', internalRef:null, sessionId:null,
      manualVerificationRequired:true, walletCredited:false, hexzTriggered:false };
    for (const cookie of ['', proof+'x', proof+'; '+proof, proof.replace('guest_product','client_product')]) {
      assert.deepEqual(await checkReturn(cookie),unavailable);
    }
    assert.deepEqual(await checkReturn(proof, 'cs_test_another'),unavailable);
    assert.deepEqual(await checkReturn(proof, guestUsdcJson.sessionId, 'ETP-INV-OTHER'),unavailable);
    assert.equal(returnReads,0);
    const originalGuest = sessionsById.get(guestUsdcJson.sessionId)!;
    const open = await checkReturn(proof);
    assert.equal(open.verificationStatus,'UNPAID');
    assert.equal(open.flow,'guest_product');
    assert.ok(!JSON.stringify(open).includes('guest@'));
    assert.ok(!('metadata' in open));
    for (const patch of [{livemode:true},{id:'cs_test_wrong'},{metadata:{etpFlow:'wallet_topup'}}]) {
      sessionsById.set(guestUsdcJson.sessionId,{...originalGuest,...patch});
      assert.deepEqual(await checkReturn(proof),unavailable);
    }
    sessionsById.set(guestUsdcJson.sessionId,{...originalGuest,status:'expired'});
    assert.equal((await checkReturn(proof)).verificationStatus,'EXPIRED');
    sessionsById.set(guestUsdcJson.sessionId,originalGuest);
    assert.equal(txStore.transactions.size,0);

    // If Stripe account doesn't have crypto enabled, backend reports a clean 400 error (no silent fallback to card)
    cryptoAccountEnabled = false;
    const guestUsdcUnsupportedRes = await fetch(`${baseUrl}/api/stripe/guest/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        guestEmail: 'guest2@e-topup.test',
        catalogItemId: 'ff-520',
        quantity: 1,
        saleCurrency: 'USD',
        paymentMethodChoice: 'crypto',
        targetPayload: { playerId: '111222333' },
        idempotencyKey: 'guest_usdc_fb',
      }),
    });
    assert.equal(guestUsdcUnsupportedRes.status, 400);
    const guestUsdcUnsupportedJson = (await guestUsdcUnsupportedRes.json()) as {
      code?: string;
      error?: string;
    };
    assert.equal(guestUsdcUnsupportedJson.code, 'crypto_not_activated');
    cryptoAccountEnabled = true;

    // 3. Authenticated wallet top-up + read-only return-status check NEVER credits wallet
    const topupRes = await fetch(`${baseUrl}/api/stripe/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currency: 'HTG',
        creditAmount: 1489.9,
        paymentMethodChoice: 'card',
        idempotencyKey: 'test_topup_1',
      }),
    });
    assert.equal(topupRes.status, 201);
    const topupJson = (await topupRes.json()) as { txId: string; internalRef: string; sessionId: string };

    const retryTopup = (creditAmount=1489.9) => fetch(baseUrl+'/api/stripe/checkout-session', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({currency:'HTG',creditAmount,paymentMethodChoice:'card',idempotencyKey:'test_topup_1'}),
    });
    const created=sessionCounter;
    const reads=returnReads;
    const savedTx=structuredClone(txStore.transactions.get(topupJson.txId));
    assert.equal((await retryTopup(2979.8)).status,409);
    assert.equal(returnReads,reads);
    const retried=await retryTopup();
    assert.equal(retried.status,200);
    assert.ok(retried.headers.get('set-cookie')?.includes('HttpOnly'));
    assert.equal((await retried.json() as {sessionId:string}).sessionId,topupJson.sessionId);
    const lookup=txStore.findCheckoutTransaction;
    txStore.findCheckoutTransaction=async()=>{throw Error('local read failed');};
    try {
      assert.equal((await retryTopup()).status,503);
    } finally {
      txStore.findCheckoutTransaction=lookup;
    }
    const openTopup=sessionsById.get(topupJson.sessionId)!;
    sessionsById.delete(topupJson.sessionId);
    const missingTopup=await retryTopup();
    assert.equal(missingTopup.status,503);
    assert.equal(missingTopup.headers.get('set-cookie'),null);
    sessionsById.set(topupJson.sessionId,{...openTopup,amount_total:1});
    assert.equal((await retryTopup()).status,409);
    sessionsById.set(topupJson.sessionId,openTopup);

    // Simulate user paid on Stripe Checkout in TEST mode
    const existingTopupSess = sessionsById.get(topupJson.sessionId)!;
    sessionsById.set(topupJson.sessionId, {
      ...existingTopupSess,
      status: 'complete',
      payment_status: 'paid',
    });

    assert.equal((await retryTopup()).status,409);
    assert.equal(sessionCounter,created);
    assert.deepEqual(txStore.transactions.get(topupJson.txId),savedTx);

    const retRes = await fetch(
      `${baseUrl}/api/stripe/return-status?session_id=${encodeURIComponent(
        topupJson.sessionId
      )}&tx_ref=${encodeURIComponent(topupJson.internalRef)}&outcome=success`,
      {headers:{cookie: (topupRes.headers.get('set-cookie') || '').split(';')[0]}}
    );
    assert.equal(retRes.status, 200);
    const retJson = (await retRes.json()) as {
      verificationStatus: string;
      manualVerificationRequired: boolean;
      walletCredited: boolean;
      hexzTriggered: boolean;
    };
    assert.equal(retJson.verificationStatus, 'PENDING_ADMIN_VERIFICATION');
    assert.equal(retJson.manualVerificationRequired, true);
    assert.equal(retJson.walletCredited, false);
    assert.equal(retJson.hexzTriggered, false);
    assert.equal(txStore.liveWalletCredits.length, 0);

    // 4. Admin cannot approve BEFORE verifying on Stripe
    const approveBeforeVerify = await fetch(`${baseUrl}/api/admin/stripe/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: topupJson.txId }),
    });
    assert.equal(approveBeforeVerify.status, 400);

    // 5. Admin verifies Guest session (auto-imported into txStore from Stripe metadata) & TEST topup
    const guestSess = sessionsById.get(guestUsdcJson.sessionId)!;
    sessionsById.set(guestUsdcJson.sessionId, {
      ...guestSess,
      status: 'complete',
      payment_status: 'paid',
      payment_intent: {
        id: 'pi_test_guest_1',
        payment_method: { type: 'crypto' },
        latest_charge: {
          id: 'ch_test_guest_1',
          currency: 'usd',
          amount: 1015,
          balance_transaction: {
            currency: 'usd',
            amount: 1015,
            fee: 15,
            net: 1000,
            fee_details: [{ type: 'stripe_fee', amount: 15, currency: 'usd' }],
          },
        },
      },
    });

    const pending = await checkReturn(proof);
    assert.equal(pending.verificationStatus,'PENDING_ADMIN_VERIFICATION');
    assert.equal(pending.manualVerificationRequired,true);
    assert.equal(pending.walletCredited,false);
    assert.equal(pending.hexzTriggered,false);
    assert.ok(!txStore.transactions.has(guestUsdcJson.txId));
    assert.equal(hexzCalls,0);

    const verifyGuestRes = await fetch(`${baseUrl}/api/admin/stripe/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: guestUsdcJson.sessionId }),
    });
    assert.equal(verifyGuestRes.status, 200);
    const verifyGuestJson = (await verifyGuestRes.json()) as { ok: boolean; tx: StripeTransaction };
    assert.equal(verifyGuestJson.ok, true);
    assert.equal(verifyGuestJson.tx.status, 'VERIFIE_STRIPE');
    assert.equal(verifyGuestJson.tx.realStripeFeeUsd, 0.15);
    assert.equal(verifyGuestJson.tx.netMerchantUsd, 10);

    // Approve Guest TEST transaction -> strictly simulated (NO HEXZ call, NO real order)
    const approveGuestTestRes = await fetch(`${baseUrl}/api/admin/stripe/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: guestUsdcJson.txId }),
    });
    assert.equal(approveGuestTestRes.status, 200);
    const approveGuestTestJson = (await approveGuestTestRes.json()) as {
      simulated: boolean;
      tx: StripeTransaction;
    };
    assert.equal(approveGuestTestJson.simulated, true);
    assert.equal(approveGuestTestJson.tx.testModeSimulated, true);
    assert.equal(approveGuestTestJson.tx.hexzTriggered, false);
    assert.equal(hexzCalls, 0);
    assert.equal(txStore.liveOrders.length, 0);

    // Verify & Approve TEST wallet topup -> strictly simulated (NO real wallet credit)
    const checkMismatch = async (txId:string, sessionId:string, changes:Record<string,unknown>[]) => {
      const original = sessionsById.get(sessionId)!;
      const before = structuredClone(txStore.transactions.get(txId));
      for (const patch of changes) {
        const metadata = {...(original.metadata as Record<string,string>), ...patch};
        sessionsById.set(sessionId,{...original,metadata});
        const refusal = await fetch(baseUrl+'/api/admin/stripe/verify-session',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({txId}),
        });
        assert.equal(refusal.status,409);
        assert.deepEqual(txStore.transactions.get(txId),before);
        assert.equal(hexzCalls,0);
        assert.equal(txStore.liveWalletCredits.length,0);
      }
      sessionsById.set(sessionId,original);
    };
    await checkMismatch(topupJson.txId,topupJson.sessionId,[
      {etpUid:'different'},{etpFlow:'guest_product'},{etpCur:'USD'},{etpReqAmt:'2000'},
      {etpReqAmt:undefined},{etpTotUsd:'0'},{etpMethod:'crypto'},{etpRef:'different'},
    ]);
    const verifyTopupTest = await fetch(`${baseUrl}/api/admin/stripe/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: topupJson.txId }),
    });
    assert.equal(verifyTopupTest.status, 200);

    const originalUpdate = txStore.updateStripeTransactionAdmin;
    txStore.updateStripeTransactionAdmin = async () => { throw new StripeWriteConflict(); };
    try {
      for (const route of ['verify-session', 'reject', 'approve']) {
        const conflict = await fetch(baseUrl + '/api/admin/stripe/' + route, {
          method: 'POST', headers: {'Content-Type':'application/json'},
          body: JSON.stringify({txId:topupJson.txId}),
        });
        assert.equal(conflict.status, 409);
        assert.match(await conflict.text(), /Actualisez/);
      }
      txStore.updateStripeTransactionAdmin=async()=>{throw Error('private-fixture-detail');};
      for(const route of ['verify-session','reject','approve']){
        const response=await fetch(baseUrl+'/api/admin/stripe/'+route,{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({txId:topupJson.txId}),
        });
        assert.equal(response.status,route==='verify-session'?502:500);
        assert.doesNotMatch(await response.text(),/private-fixture-detail/);
      }
      let attempts=0;
      txStore.updateStripeTransactionAdmin = async () => {
        attempts++;
        throw new StripeRuleLimit();
      };
      for (const route of ['verify-session', 'reject', 'approve']) {
        const response=await fetch(baseUrl + '/api/admin/stripe/' + route, {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({txId:topupJson.txId}),
        });
        assert.equal(response.status,422);
        assert.deepEqual(await response.json(),{code:'FIRESTORE_RULE_LIMIT',error:new StripeRuleLimit().message});
      }
      assert.equal(attempts,3);
      assert.equal(txStore.transactions.get(topupJson.txId)?.status,'VERIFIE_STRIPE');
    } finally {
      txStore.updateStripeTransactionAdmin = originalUpdate;
    }

    const approveTopupTest = await fetch(`${baseUrl}/api/admin/stripe/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: topupJson.txId }),
    });
    assert.equal(approveTopupTest.status, 200);
    const approveTopupTestJson = (await approveTopupTest.json()) as {
      simulated: boolean;
      tx: StripeTransaction;
    };
    assert.equal(approveTopupTestJson.simulated, true);
    assert.equal(approveTopupTestJson.tx.walletCredited, false);
    assert.equal(txStore.liveWalletCredits.length, 0);

    // Verify guard helpers explicitly reject test transactions in live mode
    assert.equal(
      canCreditRealWalletFromStripeTx(approveTopupTestJson.tx, 'live').allowed,
      false
    );
    assert.equal(
      canTriggerRealHexzOrderFromStripeTx(approveGuestTestJson.tx, 'live').allowed,
      false
    );

    // 6. Switch runtime to LIVE mode: approving a verified LIVE product checkout triggers HEXZ once and records order
    activeMode = 'live';
    const liveProdRes = await fetch(`${baseUrl}/api/stripe/product-checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        catalogItemId: 'ff-520',
        quantity: 1,
        saleCurrency: 'USD',
        paymentMethodChoice: 'card',
        targetPayload: { playerId: '777888999' },
        idempotencyKey: 'live_prod_1',
      }),
    });
    assert.equal(liveProdRes.status, 201);
    const liveProdJson = (await liveProdRes.json()) as { txId: string; sessionId: string };
    const retryProduct=(playerId:string)=>fetch(baseUrl+'/api/stripe/product-checkout-session',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({catalogItemId:'ff-520',quantity:1,saleCurrency:'USD',paymentMethodChoice:'card',
        targetPayload:{playerId},idempotencyKey:'live_prod_1'}),
    });
    const countBefore=sessionCounter;
    const replayProduct=await retryProduct('777888999');
    assert.equal(replayProduct.status,200);
    assert.equal((await replayProduct.json() as {sessionId:string}).sessionId,liveProdJson.sessionId);
    assert.ok(replayProduct.headers.get('set-cookie'));
    assert.equal((await retryProduct('123456789')).status,409);
    const originalProduct=sessionsById.get(liveProdJson.sessionId)!;
    sessionsById.set(liveProdJson.sessionId,{...originalProduct,
      metadata:{...(originalProduct.metadata as Record<string,string>),etpUid:'another'}});
    const mismatched=await retryProduct('777888999');
    assert.equal(mismatched.status,409);
    assert.equal(mismatched.headers.get('set-cookie'),null);
    sessionsById.set(liveProdJson.sessionId,originalProduct);
    assert.equal(sessionCounter,countBefore);

    const liveSess = sessionsById.get(liveProdJson.sessionId)!;
    sessionsById.set(liveProdJson.sessionId, {
      ...liveSess,
      livemode: true,
      status: 'complete',
      payment_status: 'paid',
    });

    await checkMismatch(liveProdJson.txId,liveProdJson.sessionId,[
      {etpCatId:'another'},{etpTarget:'{}'},{etpHexzId:'another'},{etpQty:'1.5'},
      {etpUnitP:'1'},{etpDisc:'1'},{etpPromo:'different'},{etpGiftMsg:'different'},
    ]);
    await fetch(`${baseUrl}/api/admin/stripe/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: liveProdJson.txId }),
    });

    const decision = (route: string, txId: string) => fetch(baseUrl + '/api/admin/stripe/' + route, {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({txId}),
    });
    const initialTx = structuredClone(txStore.transactions.get(liveProdJson.txId)!);
    assert.equal(initialTx.status, 'VERIFIE_STRIPE');
    for (const route of ['approve','reject']) {
      for (const id of ['bad/path', 'a'.repeat(121), ' ' + liveProdJson.txId]) {
        assert.equal((await decision(route,id)).status,400);
      }
      activeMode = 'test';
      assert.equal((await decision(route,liveProdJson.txId)).status,409);
      activeMode = 'live';
      assert.equal((await decision(route,topupJson.txId)).status,409);
      assert.deepEqual(txStore.transactions.get(liveProdJson.txId),initialTx);
      for (const patch of [{livemode:false},{id:'different'}]) {
        txStore.transactions.set(liveProdJson.txId,{...initialTx,...patch});
        assert.equal((await decision(route,liveProdJson.txId)).status,409);
      }
      txStore.transactions.set(liveProdJson.txId,initialTx);
    }
    for (const status of ['REJETE','ANNULE','REMBOURSE','EXPIRE'] as const) {
      txStore.transactions.set(liveProdJson.txId,{...initialTx,status});
      assert.equal((await decision('reject',liveProdJson.txId)).status,409);
      const verification=await decision('verify-session',liveProdJson.txId);
      assert.equal(verification.status,200);
      assert.equal(((await verification.json()) as {unchanged:boolean}).unchanged,true);
      assert.deepEqual(txStore.transactions.get(liveProdJson.txId),{...initialTx,status});
    }
    txStore.transactions.set(liveProdJson.txId,initialTx);
    assert.equal(hexzCalls,0);
    assert.equal(txStore.liveOrders.length,0);

    for(const targetPayloadJson of ['{"playerId":', '{"wrong":"demo"}', '', 'null']) {
      txStore.transactions.set(liveProdJson.txId,{...initialTx,targetPayloadJson});
      assert.equal((await decision('approve',liveProdJson.txId)).status,409);
      assert.equal(hexzCalls,0);
      assert.equal(txStore.liveOrders.length,0);
    }
    txStore.transactions.set(liveProdJson.txId,initialTx);
    const approveLiveRes = await fetch(`${baseUrl}/api/admin/stripe/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: liveProdJson.txId }),
    });
    assert.equal(approveLiveRes.status, 200);
    const approveLiveJson = (await approveLiveRes.json()) as {
      simulated: boolean;
      tx: StripeTransaction;
    };
    assert.equal(approveLiveJson.simulated, false);
    assert.equal(approveLiveJson.tx.hexzTriggered, true);
    assert.equal(hexzCalls, 1);
    assert.equal(txStore.liveOrders.length, 1);

    // 7. Re-approving an already approved transaction is rejected with 409 (no duplicate HEXZ order)
    const doubleApproveRes = await fetch(`${baseUrl}/api/admin/stripe/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ txId: liveProdJson.txId }),
    });
    assert.equal(doubleApproveRes.status, 409);
    assert.equal(hexzCalls, 1);

    couponFixture=true;
    const beforePromo=sessionCounter;
    const accepted=await couponRequest({promoCode:'save',promoQuote:{discountMinor:100,netMinor:900},
      idempotencyKey:'discount_test_01'});
    assert.equal(accepted.status,201);
    const discounted=await accepted.json() as {quote:{netProductAmount:number;discountAmount:number}};
    assert.equal(discounted.quote.netProductAmount,9);
    assert.equal(discounted.quote.discountAmount,1);
    assert.equal(sessionCounter,beforePromo+1);
    couponFixture=false;
    failCreation=true;
    const count=txStore.transactions.size;
    for(const path of ['guest/checkout-session','checkout-session','product-checkout-session']){
      const payload=path==='checkout-session'?{currency:'HTG',creditAmount:1489.9}:{
        guestEmail:'demo@example.test',catalogItemId:'ff-520',quantity:1,saleCurrency:'USD',
        targetPayload:{playerId:'777888999'},
      };
      const response=await fetch(baseUrl+'/api/stripe/'+path,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...payload,paymentMethodChoice:'card',idempotencyKey:'failure_case_01'}),
      });
      assert.equal(response.status,502,path);
      assert.doesNotMatch(await response.text(),/private-fixture-detail/);
      assert.equal(response.headers.get('set-cookie'),null);
    }
    assert.equal(txStore.transactions.size,count);
    txStore.listStripeTransactionsAdmin=async()=>{throw Error('private-fixture-detail');};
    txStore.saveAdminPaymentConfig=async()=>{throw Error('private-fixture-detail');};
    const activation = await fetch(baseUrl+'/api/admin/stripe/config',{
      method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...txStore.config,active:true}),
    });
    assert.equal(activation.status,403);
    for(const route of ['transactions','config']){
      const response=await fetch(baseUrl+'/api/admin/stripe/'+route,route==='config'?{
        method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...txStore.config,active:false}),
      }:{});
      assert.equal(response.status,500,route);
      assert.doesNotMatch(await response.text(),/private-fixture-detail/);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});


test('admin discovery bounds pages and writes, deduplicates guests and rejects unrelated verification', async () => {
  const store = new InMemoryStripeCheckoutStore();
  const guest = (id: string, txId = id, intent = 'pi_' + id) => ({
    id, livemode: false, amount_total: 1200, currency: 'usd', payment_intent: intent,
    status: 'complete', payment_status: 'paid',
    metadata: { etpFlow: 'guest_product', etpUid: 'guest', etpMode: 'test', etpTxId: txId },
  });
  type Session = ReturnType<typeof guest>;
  const calls: Array<{ limit: number; starting_after?: string }> = [];
  let pages: Array<Session[] | Error> = [];
  let selected = guest('first');
  let mode = 'test';
  let authorized = false;
  const app = express();
  app.use(express.json());
  app.use(createStripeApiRouter({
    txStore: store,
    getEnv: () => ({ stripeMode: mode, secretKey: 'sk_test_mock_123456' }),
    requireVerifiedUser: (_req, res) => { res.sendStatus(403); },
    requireVerifiedAdmin: (req: StripeAuthenticatedRequest, res, next) => {
      if (!authorized) { res.sendStatus(403); return; }
      req.adminToken = 'fixture';
      next();
    },
    stripeClientFactory: () => ({ checkout: { sessions: {
      list: async (args: typeof calls[number]) => {
        calls.push(args);
        const data = pages.shift();
        if (!data || data instanceof Error) throw Error('Page unavailable');
        return { data, has_more: true };
      },
      retrieve: async () => selected,
    } } }) as unknown as Stripe,
  }));
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/admin/stripe/';
  const refresh = async (route = 'transactions') => {
    calls.length = 0;
    const response = await fetch(root + route);
    assert.equal(response.status, 200);
    return ((await response.json()) as { transactions: StripeTransaction[] }).transactions;
  };
  const verify = (body: Record<string, string>) => fetch(root + 'verify-session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await fetch(root + 'transactions')).status, 403);
    assert.equal(calls.length, 0);
    authorized = true;
    pages = [
      [guest('first'), ...Array.from({length: 39}, (_, i) => ({ ...guest('foreign' + i), livemode: true }))],
      [guest('first', 'different'), guest('second', 'first'), guest('third', 'third', 'pi_first'),
        guest('bad', 'invalid/path'), guest('distinct')],
      [guest('last')], [guest('outside')],
    ];
    const invalidQuantity = guest('fractional');
    Object.assign(invalidQuantity.metadata, { etpQty: '1.5' });
    const secondPage = pages[1];
    assert.ok(Array.isArray(secondPage));
    secondPage.unshift(invalidQuantity);
    const imported = await refresh();
    assert.deepEqual(calls.map(c => c.starting_after), [undefined, 'foreign38', 'distinct']);
    assert.ok(calls.every(c => c.limit === 40));
    assert.deepEqual(imported.map(tx => tx.id), ['first', 'distinct', 'last']);
    assert.ok(imported.every(tx => tx.isGuest && tx.status === 'EN_ATTENTE_VERIF'));
    const original = structuredClone(store.transactions.get('first'));
    pages = [[guest('first'), guest('again', 'other', 'pi_first')], [guest('again')], [guest('outside')]];
    await refresh('overview');
    assert.equal(calls.length, 2);
    assert.equal(store.transactions.size, 3);
    pages = [[guest('partial')], Error('offline')];
    assert.ok((await refresh()).some(tx => tx.id === 'partial'));
    assert.equal(calls.length, 2);
    pages = [[]];
    await refresh();
    assert.equal(calls.length, 1);
    pages = [Array.from({length: 40}, (_, i) => guest('batch' + i)), [guest('outside')]];
    await refresh();
    assert.equal(calls.length, 1);
    assert.equal(store.transactions.size, 44);
    assert.equal(store.transactions.has('outside'), false);

    assert.equal((await verify({txId: 'bad/path', sessionId: 'first'})).status, 400);
    selected = guest('first', 'first', 'pi_different');
    assert.equal((await verify({txId: 'first'})).status, 409);
    selected = guest('unrelated', 'first');
    assert.equal((await verify({txId: 'first', sessionId: selected.id})).status, 409);
    assert.equal((await verify({sessionId: selected.id})).status, 409);
    selected = { ...guest('wrongmode'), livemode: true };
    assert.equal((await verify({sessionId: selected.id})).status, 409);
    assert.equal(store.transactions.has('wrongmode'), false);
    assert.deepEqual(store.transactions.get('first'), original);
    selected = guest('not-saved');
    store.upsertDiscoveredSessionAdmin = async () => false;
    assert.equal((await verify({sessionId: selected.id})).status, 503);
    assert.equal(store.transactions.has('not-saved'), false);
    mode = 'live'; // Deliberate mismatch with the fixture key. No provider request.
    for (const route of ['approve','reject']) {
      const result=await fetch(root+route,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({txId:'first'})});
      assert.equal(result.status,503);
      assert.deepEqual(store.transactions.get('first'),original);
    }
    assert.deepEqual(await refresh(), []);
    assert.equal(calls.length, 0);
    assert.equal(store.liveOrders.length, 0);
    assert.equal(store.liveWalletCredits.length, 0);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('checkout return proof expires server-side and is scoped to mode, key and session', async t => {
  const {issueCheckoutReturn,readCheckoutReturn} = await import('../server/checkoutReturn.ts');
  t.mock.timers.enable({apis:['Date'],now:1800000000000});
  let cookie = '';
  const res = {
    set() {},
    cookie(name:string,value:string) { cookie = name + '=' + value; },
  } as unknown as Parameters<typeof issueCheckoutReturn>[0];
  const session = 'cs_test_demo', ref = 'ETP-INV-DEMO';
  issueCheckoutReturn(res,'fixture','test',session,ref,'guest_product');
  const req = {headers:{cookie}} as Parameters<typeof readCheckoutReturn>[0];
  assert.equal(readCheckoutReturn(req,'fixture','test',session,ref),'guest_product');
  assert.equal(readCheckoutReturn(req,'different','test',session,ref),null);
  assert.equal(readCheckoutReturn(req,'fixture','live',session,ref),null);
  assert.equal(readCheckoutReturn(req,'fixture','test',session+'2',ref),null);
  t.mock.timers.tick(3600000);
  assert.equal(readCheckoutReturn(req,'fixture','test',session,ref),null);
});

test('checkout origin rejects malformed configuration and only accepts a matching local fallback', async () => {
  let appUrl = 'MY_APP_URL';
  const app = express();
  app.use(createStripeApiRouter({
    getEnv: () => ({appUrl}),
    requireVerifiedAdmin: (_req,res) => { res.sendStatus(403); },
    requireVerifiedUser: (_req,res) => { res.sendStatus(403); },
    stripeClientFactory: () => { throw Error('Unexpected provider'); },
  }));
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const submit = async (origin?: string) => (await fetch(base+'/stripe/guest/checkout-session', {
    method: 'POST', headers: {'x-forwarded-host':'other.test', ...(origin ? {origin} : {})},
  })).status;
  try {
    // A valid origin reaches the absent store. No checkout can be created.
    assert.equal(await submit(base),503);
    assert.equal(await submit(),403);
    assert.equal(await submit('https://other.test'),403);
    for (const invalid of ['invalid','http://store.test','https://user@store.test','https://store.test/?next=1']) {
      appUrl = invalid;
      assert.equal(await submit('https://store.test'),403);
    }
    appUrl = 'https://store.test/';
    assert.equal(await submit('https://store.test'),503);
    assert.equal(await submit('https://other.test'),403);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
