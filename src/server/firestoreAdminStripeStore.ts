import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { App } from 'firebase-admin/app';
import { DEFAULT_DEPOSIT_METHODS, DEFAULT_STORE_SETTINGS } from '../data/clientDefaults.ts';
import type {
  ClientDeposit,
  ClientDepositStatus,
  StoreSettings,
  StripePaymentConfig,
  WalletCurrency,
} from '../types/client.ts';
import { roundForCurrency, WALLET_CURRENCIES } from '../utils/clientMath.ts';
import {
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  sanitizeStripePaymentConfig,
  STRIPE_GATEWAY_METHOD_ID,
} from '../utils/stripeTopup.ts';
import {
  isFirestorePermissionError,
  StripeFirestorePermissionError,
  type CreateGatewayDepositInput,
  type StripeStoreHealth,
  type StripeWalletStore,
  type StripeWebhookMutationInput,
  type StripeWebhookMutationResult,
} from './stripeWalletStore.ts';

const VALID_DEPOSIT_STATUSES: ReadonlySet<ClientDepositStatus> = new Set([
  'EN_ATTENTE',
  'APPROUVE',
  'REJETE',
  'CREE',
  'ANNULE',
  'ECHEC',
  'EXPIRE',
  'REMBOURSE',
  'LITIGE',
]);

function sanitizeDocId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return clean || `doc-${Date.now()}`;
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date(0).toISOString();
}

function normalizeDepositStatus(raw: unknown): ClientDepositStatus {
  if (typeof raw === 'string' && VALID_DEPOSIT_STATUSES.has(raw as ClientDepositStatus)) {
    return raw as ClientDepositStatus;
  }
  return 'EN_ATTENTE';
}

function mapAdminDepositDoc(id: string, d: Record<string, unknown>): ClientDeposit {
  const cur = WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
    ? (d.currency as WalletCurrency)
    : 'USD';
  return {
    id,
    ownerUid: String(d.ownerUid ?? ''),
    clientEmail: String(d.clientEmail ?? ''),
    clientName: String(d.clientName ?? ''),
    methodId: String(d.methodId ?? ''),
    methodName: String(d.methodName ?? ''),
    kind: d.kind === 'gateway' || d.methodId === STRIPE_GATEWAY_METHOD_ID ? 'gateway' : 'manual',
    currency: cur,
    grossAmount: Number(d.grossAmount ?? 0),
    feeAmount: Number(d.feeAmount ?? 0),
    netCreditAmount: Number(d.netCreditAmount ?? 0),
    paymentRef: String(d.paymentRef ?? ''),
    senderName: String(d.senderName ?? ''),
    note: String(d.note ?? ''),
    status: normalizeDepositStatus(d.status),
    adminNote: String(d.adminNote ?? ''),
    requestedCurrency: WALLET_CURRENCIES.includes(d.requestedCurrency as WalletCurrency)
      ? (d.requestedCurrency as WalletCurrency)
      : cur,
    requestedCreditAmount:
      typeof d.requestedCreditAmount === 'number' ? d.requestedCreditAmount : Number(d.netCreditAmount ?? 0),
    usdReferenceAmount: typeof d.usdReferenceAmount === 'number' ? d.usdReferenceAmount : undefined,
    appliedDopPerUsd: typeof d.appliedDopPerUsd === 'number' ? d.appliedDopPerUsd : undefined,
    appliedHtgPerUsd: typeof d.appliedHtgPerUsd === 'number' ? d.appliedHtgPerUsd : undefined,
    clientFeeUsd: typeof d.clientFeeUsd === 'number' ? d.clientFeeUsd : undefined,
    stripeFeeUsd: typeof d.stripeFeeUsd === 'number' ? d.stripeFeeUsd : null,
    conversionFeeUsd: typeof d.conversionFeeUsd === 'number' ? d.conversionFeeUsd : null,
    merchantNetUsd: typeof d.merchantNetUsd === 'number' ? d.merchantNetUsd : null,
    presentmentCurrency: typeof d.presentmentCurrency === 'string' ? d.presentmentCurrency : undefined,
    presentmentAmount: typeof d.presentmentAmount === 'number' ? d.presentmentAmount : null,
    capturedCurrency: typeof d.capturedCurrency === 'string' ? d.capturedCurrency : undefined,
    capturedAmount: typeof d.capturedAmount === 'number' ? d.capturedAmount : null,
    settlementCurrency: typeof d.settlementCurrency === 'string' ? d.settlementCurrency : undefined,
    exchangeRate: typeof d.exchangeRate === 'number' ? d.exchangeRate : null,
    stripeSessionId: typeof d.stripeSessionId === 'string' ? d.stripeSessionId : undefined,
    stripePaymentIntentId:
      typeof d.stripePaymentIntentId === 'string' ? d.stripePaymentIntentId : undefined,
    stripeChargeId: typeof d.stripeChargeId === 'string' ? d.stripeChargeId : undefined,
    disputeStatus: typeof d.disputeStatus === 'string' ? d.disputeStatus : undefined,
    failureReason: typeof d.failureReason === 'string' ? d.failureReason : undefined,
    creditedAtIso: typeof d.creditedAtIso === 'string' ? d.creditedAtIso : undefined,
    refundedAtIso: typeof d.refundedAtIso === 'string' ? d.refundedAtIso : undefined,
    createdAtIso: toIso(d.createdAt),
    updatedAtIso: toIso(d.updatedAt),
  };
}

function wrapFirestoreError(err: unknown): never {
  if (isFirestorePermissionError(err)) {
    throw new StripeFirestorePermissionError(
      'Le compte de service serveur ne dispose pas encore du rôle Firestore sur ce projet GCP (7 PERMISSION_DENIED).'
    );
  }
  throw err instanceof Error ? err : new Error(String(err));
}

export class FirestoreAdminStripeStore implements StripeWalletStore {
  private db: Firestore;
  private permDeniedCachedUntilMs = 0;

  constructor(app: App, databaseId: string) {
    this.db =
      databaseId && databaseId !== '(default)'
        ? getFirestore(app, databaseId)
        : getFirestore(app);
  }

  async probeHealth(): Promise<StripeStoreHealth> {
    const now = Date.now();
    if (now < this.permDeniedCachedUntilMs) {
      return {
        ok: false,
        permissionDenied: true,
        error:
          'Mode Starter Tier gratuit : le compte de service serveur ne dispose pas de permission IAM Firestore (7 PERMISSION_DENIED). Les dépôts manuels, HEXZ et les portefeuilles clients fonctionnent via les règles Firestore ; seul le crédit automatique Stripe webhook nécessite un projet avec accès IAM.',
      };
    }

    try {
      await this.db.collection('paymentConfig').doc('stripe').get();
      this.permDeniedCachedUntilMs = 0;
      return { ok: true, permissionDenied: false, error: null };
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        this.permDeniedCachedUntilMs = now + 60_000;
        return {
          ok: false,
          permissionDenied: true,
          error:
            'Mode Starter Tier gratuit : le compte de service serveur ne dispose pas de permission IAM Firestore (7 PERMISSION_DENIED). Les dépôts manuels, HEXZ et les portefeuilles clients fonctionnent via les règles Firestore ; seul le crédit automatique Stripe webhook nécessite un projet avec accès IAM.',
        };
      }
      return {
        ok: false,
        permissionDenied: false,
        error: err instanceof Error ? err.message : 'Erreur Firestore serveur.',
      };
    }
  }

  async getStoreSettings(): Promise<StoreSettings> {
    try {
      const snap = await this.db.collection('storeSettings').doc('public').get();
      if (!snap.exists) return { ...DEFAULT_STORE_SETTINGS };
      const d = snap.data() || {};
      return {
        ...DEFAULT_STORE_SETTINGS,
        activeCurrencies: Array.isArray(d.activeCurrencies)
          ? (d.activeCurrencies.filter((c) =>
              WALLET_CURRENCIES.includes(c as WalletCurrency)
            ) as WalletCurrency[])
          : DEFAULT_STORE_SETTINGS.activeCurrencies,
        dopPerUsd: Number(d.dopPerUsd ?? DEFAULT_STORE_SETTINGS.dopPerUsd) || DEFAULT_STORE_SETTINGS.dopPerUsd,
        htgPerUsd: Number(d.htgPerUsd ?? DEFAULT_STORE_SETTINGS.htgPerUsd) || DEFAULT_STORE_SETTINGS.htgPerUsd,
        autoFulfillHexz: d.autoFulfillHexz !== false,
      };
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async getPaymentConfig(): Promise<StripePaymentConfig> {
    try {
      const snap = await this.db.collection('paymentConfig').doc('stripe').get();
      if (!snap.exists) {
        return { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
      }
      const data = snap.data() || {};
      return sanitizeStripePaymentConfig({
        ...data,
        updatedAtIso: data.updatedAt ? toIso(data.updatedAt) : undefined,
      });
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async savePaymentConfig(
    config: StripePaymentConfig,
    adminEmail: string
  ): Promise<StripePaymentConfig> {
    try {
      const sanitized = sanitizeStripePaymentConfig(config);
      const nowIso = new Date().toISOString();
      const batch = this.db.batch();

      batch.set(
        this.db.collection('paymentConfig').doc('stripe'),
        {
          active: sanitized.active,
          feePercent: sanitized.feePercent,
          feeFixedUsd: sanitized.feeFixedUsd,
          minUsd: sanitized.minUsd,
          maxUsd: sanitized.maxUsd,
          minFeeUsd: sanitized.minFeeUsd,
          maxFeeUsd: sanitized.maxFeeUsd,
          adaptivePricingEnabled: sanitized.adaptivePricingEnabled,
          updatedByEmail: adminEmail,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const stripeDefaultMethod = DEFAULT_DEPOSIT_METHODS.find(
        (m) => m.id === STRIPE_GATEWAY_METHOD_ID
      );
      if (stripeDefaultMethod) {
        batch.set(
          this.db.collection('depositMethods').doc(STRIPE_GATEWAY_METHOD_ID),
          {
            code: stripeDefaultMethod.code,
            nameFr: stripeDefaultMethod.nameFr,
            nameEs: stripeDefaultMethod.nameEs,
            kind: 'gateway',
            currency: 'USD',
            minAmount: sanitized.minUsd,
            maxAmount: sanitized.maxUsd,
            feePercent: sanitized.feePercent,
            feeFixed: sanitized.feeFixedUsd,
            instructionsFr: stripeDefaultMethod.instructionsFr,
            instructionsEs: stripeDefaultMethod.instructionsEs,
            accountLabel: 'Stripe Checkout (Test Mode)',
            accountValue: sanitized.active ? 'Stripe activé' : 'Stripe en pause',
            active: sanitized.active,
            isConfigured: true,
            visibleInClient: true,
            sortOrder: stripeDefaultMethod.sortOrder,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();
      return { ...sanitized, updatedAtIso: nowIso };
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async createGatewayDeposit(input: CreateGatewayDepositInput): Promise<ClientDeposit> {
    try {
      const depId = sanitizeDocId(input.id);
      const nowIso = new Date().toISOString();
      const docPayload = {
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
        paymentRef: `STRIPE-${depId}`,
        senderName: input.clientName,
        note: input.adaptivePricingEnabled
          ? 'Stripe Checkout (Adaptive Pricing)'
          : 'Stripe Checkout (USD)',
        status: 'CREE' as ClientDepositStatus,
        adminNote: '',
        requestedCurrency: input.quote.requestedCurrency,
        requestedCreditAmount: input.quote.requestedCreditAmount,
        usdReferenceAmount: input.quote.usdReferenceAmount,
        appliedDopPerUsd: input.quote.appliedDopPerUsd,
        appliedHtgPerUsd: input.quote.appliedHtgPerUsd,
        clientFeeUsd: input.quote.clientFeeUsd,
        presentmentCurrency: null,
        presentmentAmount: null,
        capturedCurrency: 'USD',
        capturedAmount: input.quote.totalChargeUsd,
        settlementCurrency: 'USD',
        stripeFeeUsd: null,
        conversionFeeUsd: null,
        merchantNetUsd: null,
        exchangeRate: null,
        stripeSessionId: '',
        stripePaymentIntentId: '',
        stripeChargeId: '',
        disputeStatus: '',
        failureReason: '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      await this.db.collection('clientDeposits').doc(depId).set(docPayload);
      return mapAdminDepositDoc(depId, {
        ...docPayload,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async attachStripeSessionToDeposit(
    depositId: string,
    stripeSessionId: string,
    paymentRef: string
  ): Promise<void> {
    try {
      await this.db
        .collection('clientDeposits')
        .doc(sanitizeDocId(depositId))
        .set(
          {
            stripeSessionId,
            paymentRef: paymentRef.slice(0, 120),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async markGatewayDepositFailedCreation(depositId: string, reason: string): Promise<void> {
    try {
      await this.db
        .collection('clientDeposits')
        .doc(sanitizeDocId(depositId))
        .set(
          {
            status: 'ECHEC',
            failureReason: reason.slice(0, 280),
            adminNote: reason.slice(0, 280),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async markGatewayDepositCancelled(
    depositId: string,
    ownerUid: string
  ): Promise<ClientDeposit | null> {
    try {
      const cleanId = sanitizeDocId(depositId);
      const ref = this.db.collection('clientDeposits').doc(cleanId);
      let updatedData: ClientDeposit | null = null;

      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const data = snap.data() || {};
        if (data.ownerUid !== ownerUid) return;
        const mapped = mapAdminDepositDoc(snap.id, data);
        if (mapped.status === 'CREE') {
          tx.update(ref, {
            status: 'ANNULE',
            adminNote: 'Paiement annulé sur la page Stripe Checkout',
            updatedAt: FieldValue.serverTimestamp(),
          });
          updatedData = {
            ...mapped,
            status: 'ANNULE',
            adminNote: 'Paiement annulé sur la page Stripe Checkout',
          };
        } else {
          updatedData = mapped;
        }
      });

      return updatedData;
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async getDepositByIdForUser(depositId: string, uid: string): Promise<ClientDeposit | null> {
    try {
      const snap = await this.db
        .collection('clientDeposits')
        .doc(sanitizeDocId(depositId))
        .get();
      if (!snap.exists) return null;
      const d = snap.data() || {};
      if (d.ownerUid !== uid) return null;
      return mapAdminDepositDoc(snap.id, d);
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  async listRecentGatewayDepositsAdmin(limitCount = 40): Promise<ClientDeposit[]> {
    try {
      const snap = await this.db
        .collection('clientDeposits')
        .where('methodId', '==', STRIPE_GATEWAY_METHOD_ID)
        .limit(Math.min(100, Math.max(1, limitCount)))
        .get();
      const items = snap.docs.map((d) => mapAdminDepositDoc(d.id, d.data() || {}));
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      return items;
    } catch (err) {
      wrapFirestoreError(err);
    }
  }

  private async resolveDepositIdForWebhook(input: StripeWebhookMutationInput): Promise<string | null> {
    if (input.depositId) {
      return sanitizeDocId(input.depositId);
    }
    if (input.stripeSessionId) {
      const bySession = await this.db
        .collection('clientDeposits')
        .where('stripeSessionId', '==', input.stripeSessionId)
        .limit(1)
        .get();
      if (!bySession.empty) return bySession.docs[0].id;
    }
    if (input.stripePaymentIntentId) {
      const byPi = await this.db
        .collection('clientDeposits')
        .where('stripePaymentIntentId', '==', input.stripePaymentIntentId)
        .limit(1)
        .get();
      if (!byPi.empty) return byPi.docs[0].id;
    }
    if (input.stripeChargeId) {
      const byCharge = await this.db
        .collection('clientDeposits')
        .where('stripeChargeId', '==', input.stripeChargeId)
        .limit(1)
        .get();
      if (!byCharge.empty) return byCharge.docs[0].id;
    }
    return null;
  }

  async processStripeWebhookEventAtomic(
    input: StripeWebhookMutationInput
  ): Promise<StripeWebhookMutationResult> {
    try {
      const cleanEventId = sanitizeDocId(input.eventId);
      const resolvedDepositId = await this.resolveDepositIdForWebhook(input);
      const eventRef = this.db.collection('stripeEvents').doc(cleanEventId);

      return await this.db.runTransaction(async (tx) => {
        // 1. Sole idempotency source of truth: stripeEvents/{eventId}
        const eventSnap = await tx.get(eventRef);
        if (eventSnap.exists) {
          const prev = eventSnap.data() || {};
          return {
            duplicate: true,
            alreadyCredited: false,
            depositFound: Boolean(prev.depositId),
            depositId: typeof prev.depositId === 'string' ? prev.depositId : undefined,
            status: prev.resultingStatus ? normalizeDepositStatus(prev.resultingStatus) : undefined,
          };
        }

        if (!resolvedDepositId) {
          tx.set(eventRef, {
            eventId: input.eventId,
            eventType: input.eventType,
            action: input.action,
            depositId: '',
            outcome: 'deposit_not_found',
            processedAt: FieldValue.serverTimestamp(),
          });
          return {
            duplicate: false,
            alreadyCredited: false,
            depositFound: false,
          };
        }

        const depositRef = this.db.collection('clientDeposits').doc(resolvedDepositId);
        const depositSnap = await tx.get(depositRef);
        if (!depositSnap.exists) {
          tx.set(eventRef, {
            eventId: input.eventId,
            eventType: input.eventType,
            action: input.action,
            depositId: resolvedDepositId,
            outcome: 'deposit_not_found',
            processedAt: FieldValue.serverTimestamp(),
          });
          return {
            duplicate: false,
            alreadyCredited: false,
            depositFound: false,
            depositId: resolvedDepositId,
          };
        }

        const dep = mapAdminDepositDoc(depositSnap.id, depositSnap.data() || {});
        const creditCurrency = dep.requestedCurrency || dep.currency;
        const creditAmount = roundForCurrency(
          dep.requestedCreditAmount ?? dep.netCreditAmount,
          creditCurrency
        );
        const walletId = `${dep.ownerUid}_${creditCurrency}`;
        const walletRef = this.db.collection('clientWallets').doc(walletId);

        // Pre-read wallet BEFORE any writes when action could credit
        const walletSnap = input.action === 'credit' ? await tx.get(walletRef) : null;

        const nowIso = new Date().toISOString();
        const snap = input.snapshot ?? null;
        const settlementPatch: Record<string, unknown> = {};
        if (input.stripeSessionId) settlementPatch.stripeSessionId = input.stripeSessionId;
        if (snap?.stripePaymentIntentId || input.stripePaymentIntentId) {
          settlementPatch.stripePaymentIntentId =
            snap?.stripePaymentIntentId || input.stripePaymentIntentId;
        }
        if (snap?.stripeChargeId || input.stripeChargeId) {
          settlementPatch.stripeChargeId = snap?.stripeChargeId || input.stripeChargeId;
        }
        if (snap) {
          settlementPatch.presentmentCurrency = snap.presentmentCurrency;
          settlementPatch.presentmentAmount = snap.presentmentAmount;
          settlementPatch.capturedCurrency = snap.capturedCurrency;
          settlementPatch.capturedAmount = snap.capturedAmount;
          settlementPatch.settlementCurrency = snap.settlementCurrency;
          if (snap.stripeFeeUsd !== null) settlementPatch.stripeFeeUsd = snap.stripeFeeUsd;
          if (snap.conversionFeeUsd !== null) settlementPatch.conversionFeeUsd = snap.conversionFeeUsd;
          if (snap.merchantNetUsd !== null) settlementPatch.merchantNetUsd = snap.merchantNetUsd;
          if (snap.exchangeRate !== null) settlementPatch.exchangeRate = snap.exchangeRate;
        }

        if (input.action === 'credit') {
          if (dep.status === 'APPROUVE') {
            if (Object.keys(settlementPatch).length > 0) {
              tx.update(depositRef, {
                ...settlementPatch,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
            tx.set(eventRef, {
              eventId: input.eventId,
              eventType: input.eventType,
              action: input.action,
              depositId: dep.id,
              ownerUid: dep.ownerUid,
              resultingStatus: 'APPROUVE',
              outcome: 'already_credited',
              processedAt: FieldValue.serverTimestamp(),
            });
            return {
              duplicate: false,
              alreadyCredited: true,
              depositFound: true,
              depositId: dep.id,
              status: 'APPROUVE' as ClientDepositStatus,
            };
          }

          if (dep.status === 'REMBOURSE' || dep.status === 'REJETE') {
            tx.set(eventRef, {
              eventId: input.eventId,
              eventType: input.eventType,
              action: input.action,
              depositId: dep.id,
              ownerUid: dep.ownerUid,
              resultingStatus: dep.status,
              outcome: 'ignored_terminal_status',
              processedAt: FieldValue.serverTimestamp(),
            });
            return {
              duplicate: false,
              alreadyCredited: false,
              depositFound: true,
              depositId: dep.id,
              status: dep.status,
            };
          }

          const currentBalance = walletSnap?.exists
            ? Number(walletSnap.data()?.balance ?? 0)
            : 0;
          const nextBalance = roundForCurrency(
            currentBalance + creditAmount,
            creditCurrency
          );
          const txId = sanitizeDocId(`depst-tx-${dep.id}`);
          const ledgerRef = this.db.collection('clientLedger').doc(txId);
          const notifRef = this.db.collection('clientNotifications').doc(sanitizeDocId(`notif-${txId}`));

          if (walletSnap?.exists) {
            tx.update(walletRef, {
              balance: nextBalance,
              lastTxId: txId,
              updatedAt: FieldValue.serverTimestamp(),
            });
          } else {
            tx.set(walletRef, {
              ownerUid: dep.ownerUid,
              currency: creditCurrency,
              balance: nextBalance,
              lastTxId: txId,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          const refValue =
            snap?.stripePaymentIntentId ||
            input.stripePaymentIntentId ||
            input.stripeSessionId ||
            dep.paymentRef;

          tx.set(ledgerRef, {
            ownerUid: dep.ownerUid,
            currency: creditCurrency,
            type: 'DEPOSIT',
            direction: 'CREDIT',
            amount: creditAmount,
            balanceBefore: currentBalance,
            balanceAfter: nextBalance,
            reference: String(refValue).slice(0, 120),
            descriptionFr: `Recharge carte Stripe approuvée (${creditAmount} ${creditCurrency})`,
            descriptionEs: `Recarga tarjeta Stripe aprobada (${creditAmount} ${creditCurrency})`,
            createdAt: FieldValue.serverTimestamp(),
          });

          tx.update(depositRef, {
            ...settlementPatch,
            status: 'APPROUVE',
            creditedAtIso: nowIso,
            paymentRef: String(refValue).slice(0, 120),
            adminNote: 'Crédité automatiquement par webhook Stripe vérifié',
            updatedAt: FieldValue.serverTimestamp(),
          });

          tx.set(notifRef, {
            ownerUid: dep.ownerUid,
            kind: 'deposit',
            titleFr: `Recharge carte créditée (${creditAmount} ${creditCurrency})`,
            titleEs: `Recarga con tarjeta acreditada (${creditAmount} ${creditCurrency})`,
            bodyFr: `Votre paiement Stripe (${dep.usdReferenceAmount?.toFixed(2) ?? ''} USD réf.) a été validé et crédité.`,
            bodyEs: `Tu pago Stripe (${dep.usdReferenceAmount?.toFixed(2) ?? ''} USD ref.) fue confirmado y acreditado.`,
            read: false,
            linkView: 'wallet',
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          tx.set(eventRef, {
            eventId: input.eventId,
            eventType: input.eventType,
            action: input.action,
            depositId: dep.id,
            ownerUid: dep.ownerUid,
            resultingStatus: 'APPROUVE',
            outcome: 'credited',
            processedAt: FieldValue.serverTimestamp(),
          });

          return {
            duplicate: false,
            alreadyCredited: false,
            depositFound: true,
            depositId: dep.id,
            status: 'APPROUVE' as ClientDepositStatus,
          };
        }

        let nextStatus: ClientDepositStatus = dep.status;
        const patch: Record<string, unknown> = {
          ...settlementPatch,
          updatedAt: FieldValue.serverTimestamp(),
        };

        if (input.action === 'pending') {
          if (dep.status === 'CREE') {
            nextStatus = 'EN_ATTENTE';
            patch.status = 'EN_ATTENTE';
            patch.adminNote = 'Paiement Stripe en attente de confirmation bancaire asynchrone';
          }
        } else if (input.action === 'fail') {
          if (dep.status !== 'APPROUVE' && dep.status !== 'REMBOURSE') {
            nextStatus = 'ECHEC';
            patch.status = 'ECHEC';
            patch.failureReason = (input.failureReason || 'Paiement asynchrone échoué').slice(0, 280);
            patch.adminNote = patch.failureReason;
          }
        } else if (input.action === 'expire') {
          if (dep.status === 'CREE' || dep.status === 'EN_ATTENTE') {
            nextStatus = 'EXPIRE';
            patch.status = 'EXPIRE';
            patch.adminNote = 'Session Stripe Checkout expirée';
          }
        } else if (input.action === 'refund') {
          nextStatus = 'REMBOURSE';
          patch.status = 'REMBOURSE';
          patch.refundedAtIso = nowIso;
          patch.adminNote = 'Remboursement enregistré via webhook Stripe';
          const notifRef = this.db
            .collection('clientNotifications')
            .doc(sanitizeDocId(`notif-stref-${cleanEventId}`));
          tx.set(notifRef, {
            ownerUid: dep.ownerUid,
            kind: 'refund',
            titleFr: `Paiement Stripe remboursé`,
            titleEs: `Pago Stripe reembolsado`,
            bodyFr: `La transaction Stripe ${dep.paymentRef} a été marquée remboursée.`,
            bodyEs: `La transacción Stripe ${dep.paymentRef} fue marcada como reembolsada.`,
            read: false,
            linkView: 'wallet',
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (input.action === 'dispute_created') {
          nextStatus = 'LITIGE';
          patch.status = 'LITIGE';
          patch.disputeStatus = input.disputeStatus || 'needs_response';
          patch.adminNote = `Litige Stripe ouvert (${patch.disputeStatus})`;
        } else if (input.action === 'dispute_closed') {
          const dStatus = input.disputeStatus || 'closed';
          patch.disputeStatus = dStatus;
          if (dStatus === 'won' && dep.creditedAtIso) {
            nextStatus = 'APPROUVE';
            patch.status = 'APPROUVE';
            patch.adminNote = 'Litige Stripe clôturé en faveur du marchand (won)';
          } else {
            nextStatus = dep.status === 'LITIGE' ? 'LITIGE' : dep.status;
            patch.adminNote = `Litige Stripe clôturé (${dStatus})`;
          }
        }

        tx.update(depositRef, patch);
        tx.set(eventRef, {
          eventId: input.eventId,
          eventType: input.eventType,
          action: input.action,
          depositId: dep.id,
          ownerUid: dep.ownerUid,
          resultingStatus: nextStatus,
          outcome: `status_${nextStatus.toLowerCase()}`,
          processedAt: FieldValue.serverTimestamp(),
        });

        return {
          duplicate: false,
          alreadyCredited: false,
          depositFound: true,
          depositId: dep.id,
          status: nextStatus,
        };
      });
    } catch (err) {
      wrapFirestoreError(err);
    }
  }
}
