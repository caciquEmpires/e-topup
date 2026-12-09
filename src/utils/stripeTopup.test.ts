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
  type StripeAuthenticatedRequest,
} from '../server/stripeRouter';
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
  StoreSettings,
  StripePaymentConfig,
  WalletCurrency,
} from '../types/client';
import { roundForCurrency } from './clientMath';
import {
  assertManualDepositPendingForTransition,
  computeStripeTopupQuote,
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  detectClientTopupTampering,
  extractStripeSettlementSnapshot,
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

  const fakeStripeClientFactory = () =>
    ({
      webhooks: realStripe.webhooks,
      checkout: {
        sessions: {
          create: async (params: Record<string, unknown>) => {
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
