import { DEFAULT_DEPOSIT_METHODS, DEFAULT_STORE_SETTINGS } from '../data/clientDefaults.ts';
import type {
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  StripePaymentConfig,
  StripeTransaction,
  WalletCurrency,
} from '../types/client.ts';
import { parseTargetSchemaJson, roundForCurrency, WALLET_CURRENCIES } from '../utils/clientMath.ts';
import {
  buildFirestoreSetWrite,
  buildFirestoreUpdateWrite,
  buildStripeTransactionCreateFields,
  commitFirestoreWritesRest,
  mapFirestoreDocToStripeTransaction,
  queryFirestoreCollectionRest,
  readFirestoreDocRest,
  type FirestoreRestTarget,
} from '../utils/firestoreRest.ts';
import {
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  sanitizeStripePaymentConfig,
  STRIPE_GATEWAY_METHOD_ID,
} from '../utils/stripeTopup.ts';

export interface StripeCheckoutStore {
  getPublicStoreSettings(): Promise<StoreSettings>;
  getPublicStripeConfig(): Promise<StripePaymentConfig>;
  getPublicCatalogItem(catalogItemId: string): Promise<PublicCatalogItem | null>;
  getPromoCodeForUser(code: string, userToken: string): Promise<PromoCode | null>;
  getAdminPaymentConfig(adminToken: string): Promise<StripePaymentConfig>;
  saveAdminPaymentConfig(
    config: StripePaymentConfig,
    adminEmail: string,
    adminToken: string
  ): Promise<StripePaymentConfig>;
  createStripeTransaction(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>,
    bearerToken: string
  ): Promise<StripeTransaction>;
  findCheckoutTransaction(txId: string, ownerUid: string, token: string): Promise<StripeTransaction | null>;
  getStripeTransaction(txId: string, bearerToken: string): Promise<StripeTransaction | null>;
  listStripeTransactionsAdmin(adminToken: string, limit?: number): Promise<StripeTransaction[]>;
  upsertDiscoveredSessionAdmin(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>,
    adminToken: string
  ): Promise<boolean>;
  updateStripeTransactionAdmin(
    txId: string,
    patchFields: Record<string, unknown>,
    adminToken: string,
    snapshot: StripeTransaction
  ): Promise<void>;
  approveWalletTopupLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    adminEmail: string;
    adminToken: string;
    adminNote?: string;
  }): Promise<{ nextBalance: number; ledgerId: string }>;
  approveProductOrderLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    orderId: string;
    receiptNumber: string;
    category?: 'topup_game' | 'gift_cards';
    hexzOrderId?: string;
    hexzReferenceCode?: string;
    deliveredCodes?: string[];
    fulfillmentStatus: 'EN_ATTENTE' | 'EN_COURS' | 'LIVRE' | 'ECHEC';
    fulfillmentError?: string;
    adminEmail: string;
    adminToken: string;
    adminNote?: string;
  }): Promise<{ orderId: string }>;
}

function sanitizeDocId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return clean || `doc-${Date.now()}`;
}

export class StripeWriteConflict extends Error {
  constructor() {
    super('Les données ont changé. Actualisez la transaction avant toute nouvelle décision.');
  }
}

export class StripeRuleLimit extends Error {
  constructor() {
    super('Écriture bloquée par la limite des règles Firestore. Contrôlez le paiement et la livraison avant toute nouvelle décision.');
  }
}

function requireVersion(version?: string): string {
  if (typeof version !== 'string' || !version.trim()) throw new StripeWriteConflict();
  return version;
}

function checkCommit(result: {status: number; errorText?: string}) {
  if (result.status === 409 || result.status === 412) throw new StripeWriteConflict();
  let error;
  try { error = JSON.parse(result.errorText || '{}')?.error; } catch { /* Non-JSON response */ }
  if (result.status === 403 && error?.status === 'PERMISSION_DENIED' &&
      typeof error.message === 'string' && error.message.includes('maximum of 1000 expressions to evaluate has been reached')) {
    throw new StripeRuleLimit();
  }
  if (error?.status === 'FAILED_PRECONDITION' || error?.status === 'ABORTED') throw new StripeWriteConflict();
  throw new Error('Échec de validation Firestore (' + result.status + ').');
}

export class StarterTierFirestoreStripeStore implements StripeCheckoutStore {
  private target: FirestoreRestTarget;
  // Keep the exact server version per read, even for concurrent requests for the same ID.
  private readonly revisions = new WeakMap<StripeTransaction, {id: string; version?: string}>();

  private versionOf(tx: StripeTransaction, id: string): string {
    const revision = this.revisions.get(tx);
    if (!revision || revision.id !== id || tx.id !== id) throw new StripeWriteConflict();
    return requireVersion(revision.version);
  }

  constructor(projectId: string, databaseId: string) {
    this.target = {
      projectId,
      databaseId: databaseId || '(default)',
    };
  }

  async getPublicStoreSettings(): Promise<StoreSettings> {
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'storeSettings',
      docId: 'public',
    });
    if (!res.ok || !res.exists || !res.data) {
      return { ...DEFAULT_STORE_SETTINGS };
    }
    const d = res.data;
    return {
      ...DEFAULT_STORE_SETTINGS,
      activeCurrencies: Array.isArray(d.activeCurrencies)
        ? (d.activeCurrencies.filter((c) =>
            WALLET_CURRENCIES.includes(c as WalletCurrency)
          ) as WalletCurrency[])
        : DEFAULT_STORE_SETTINGS.activeCurrencies,
      dopPerUsd:
        Number(d.dopPerUsd ?? DEFAULT_STORE_SETTINGS.dopPerUsd) ||
        DEFAULT_STORE_SETTINGS.dopPerUsd,
      htgPerUsd:
        Number(d.htgPerUsd ?? DEFAULT_STORE_SETTINGS.htgPerUsd) ||
        DEFAULT_STORE_SETTINGS.htgPerUsd,
      autoFulfillHexz: d.autoFulfillHexz !== false,
    };
  }

  async getPublicStripeConfig(): Promise<StripePaymentConfig> {
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'publicIndexes',
      docId: 'stripe_config',
    });
    if (!res.ok || !res.exists || !res.data) {
      return { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
    }
    return sanitizeStripePaymentConfig({
      ...res.data,
      updatedAtIso:
        typeof res.data.updatedAt === 'string' ? res.data.updatedAt : undefined,
    });
  }

  async getPublicCatalogItem(catalogItemId: string): Promise<PublicCatalogItem | null> {
    const cleanId = catalogItemId.trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return null;
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'publicCatalog',
      docId: cleanId,
    });
    if (!res.ok || !res.exists || !res.data) return null;
    const d = res.data;
    const cur = WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
      ? (d.currency as WalletCurrency)
      : 'USD';

    return {
      id: cleanId,
      category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
      brand: String(d.brand ?? ''),
      productName: String(d.productName ?? ''),
      badgeEmoji: typeof d.badgeEmoji === 'string' ? d.badgeEmoji : '',
      logoUrl: typeof d.logoUrl === 'string' ? d.logoUrl : '',
      faceValue: typeof d.faceValue === 'number' ? d.faceValue : null,
      currency: cur,
      faceCurrency: typeof d.faceCurrency === 'string' ? d.faceCurrency : '',
      region: String(d.region ?? 'Global'),
      hexzProductId: typeof d.hexzProductId === 'string' ? d.hexzProductId : '',
      hexzFamilyId: typeof d.hexzFamilyId === 'string' ? d.hexzFamilyId : '',
      hexzSection: typeof d.hexzSection === 'string' ? d.hexzSection : '',
      hexzType: typeof d.hexzType === 'string' ? d.hexzType : '',
      priceUsd: Number(d.priceUsd ?? 0),
      priceDop: Number(d.priceDop ?? 0),
      priceHtg: Number(d.priceHtg ?? 0),
      promoPriceUsd: typeof d.promoPriceUsd === 'number' ? d.promoPriceUsd : null,
      promoPriceDop: typeof d.promoPriceDop === 'number' ? d.promoPriceDop : null,
      promoPriceHtg: typeof d.promoPriceHtg === 'number' ? d.promoPriceHtg : null,
      isPromo: Boolean(d.isPromo),
      isPopular: Boolean(d.isPopular),
      isNew: Boolean(d.isNew),
      inStock: d.inStock !== false,
      availableStock: typeof d.availableStock === 'number' ? d.availableStock : null,
      published: d.published === true,
      customPriceOverride: Boolean(d.customPriceOverride),
      hexzRemoved: Boolean(d.hexzRemoved),
      requiresTarget: Boolean(d.requiresTarget),
      targetFields: Array.isArray(d.targetFields)
        ? d.targetFields.filter((f): f is string => typeof f === 'string')
        : [],
      targetSchema: parseTargetSchemaJson(d.targetSchemaJson),
      targetFieldLabelFr: typeof d.targetFieldLabelFr === 'string' ? d.targetFieldLabelFr : '',
      targetFieldLabelEs: typeof d.targetFieldLabelEs === 'string' ? d.targetFieldLabelEs : '',
      acceptsGiftMessage: Boolean(d.acceptsGiftMessage),
      descriptionFr: typeof d.descriptionFr === 'string' ? d.descriptionFr : '',
      descriptionEs: typeof d.descriptionEs === 'string' ? d.descriptionEs : '',
      instructionsFr: typeof d.instructionsFr === 'string' ? d.instructionsFr : '',
      instructionsEs: typeof d.instructionsEs === 'string' ? d.instructionsEs : '',
      minQuantity: typeof d.minQuantity === 'number' && d.minQuantity >= 1 ? Math.trunc(d.minQuantity) : 1,
      maxQuantity: typeof d.maxQuantity === 'number' && d.maxQuantity >= 1 ? Math.trunc(d.maxQuantity) : 100,
    };
  }

  async getPromoCodeForUser(code: string, userToken: string): Promise<PromoCode | null> {
    const clean = code.trim().toUpperCase();
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(clean)) return null;
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'promoCodes',
      docId: clean,
      bearerToken: userToken,
    });
    if (!res.ok || !res.exists || !res.data) return null;
    const d = res.data;
    return {
      id: clean,
      code: String(d.code ?? clean),
      discountType: d.discountType === 'fixed' ? 'fixed' : 'percent',
      discountValue: Number(d.discountValue ?? 0),
      currency:
        d.currency === 'ALL' || WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
          ? (d.currency as PromoCode['currency'])
          : 'ALL',
      minOrderAmount: Number(d.minOrderAmount ?? 0),
      maxUses: Number(d.maxUses ?? 1),
      usedCount: Number(d.usedCount ?? 0),
      active: d.active === true,
      expiresAtIso: typeof d.expiresAtIso === 'string' ? d.expiresAtIso : '',
    };
  }

  async getAdminPaymentConfig(adminToken: string): Promise<StripePaymentConfig> {
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'paymentConfig',
      docId: 'stripe',
      bearerToken: adminToken,
    });
    if (res.ok && res.exists && res.data) {
      return sanitizeStripePaymentConfig({
        ...res.data,
        updatedAtIso:
          typeof res.data.updatedAt === 'string' ? res.data.updatedAt : undefined,
      });
    }
    return this.getPublicStripeConfig();
  }

  async saveAdminPaymentConfig(
    config: StripePaymentConfig,
    adminEmail: string,
    adminToken: string
  ): Promise<StripePaymentConfig> {
    const sanitized = sanitizeStripePaymentConfig(config);
    const nowIso = new Date().toISOString();
    const configFields = {
      active: sanitized.active,
      feePercent: sanitized.feePercent,
      feeFixedUsd: sanitized.feeFixedUsd,
      cryptoFeePercent: sanitized.cryptoFeePercent,
      cryptoFeeFixedUsd: sanitized.cryptoFeeFixedUsd,
      enableCryptoUsdc: sanitized.enableCryptoUsdc,
      minUsd: sanitized.minUsd,
      maxUsd: sanitized.maxUsd,
      minFeeUsd: sanitized.minFeeUsd,
      maxFeeUsd: sanitized.maxFeeUsd,
      adaptivePricingEnabled: sanitized.adaptivePricingEnabled,
      updatedBy: adminEmail.slice(0, 254),
    };

    const writes = [
      buildFirestoreSetWrite({
        target: this.target,
        collection: 'paymentConfig',
        docId: 'stripe',
        fields: configFields,
        serverTimestampFields: ['updatedAt'],
      }),
      buildFirestoreSetWrite({
        target: this.target,
        collection: 'publicIndexes',
        docId: 'stripe_config',
        fields: configFields,
        serverTimestampFields: ['updatedAt'],
      }),
    ];

    const stripeDefaultMethod = DEFAULT_DEPOSIT_METHODS.find(
      (m) => m.id === STRIPE_GATEWAY_METHOD_ID
    );
    if (stripeDefaultMethod) {
      writes.push(
        buildFirestoreSetWrite({
          target: this.target,
          collection: 'depositMethods',
          docId: STRIPE_GATEWAY_METHOD_ID,
          fields: {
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
            accountLabel: 'Stripe Checkout',
            accountValue: sanitized.active ? 'Stripe activé' : 'Stripe en pause',
            active: sanitized.active,
            isConfigured: true,
            visibleInClient: true,
            sortOrder: stripeDefaultMethod.sortOrder,
          },
          serverTimestampFields: ['updatedAt'],
        })
      );
    }

    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken: adminToken,
      writes,
    });
    if (!commitRes.ok) {
      throw new Error(
        `Échec enregistrement configuration Stripe (${commitRes.status}): ${commitRes.errorText || 'Firestore REST error'}`
      );
    }

    return {
      ...sanitized,
      updatedAtIso: nowIso,
    };
  }

  async createStripeTransaction(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>,
    bearerToken: string
  ): Promise<StripeTransaction> {
    const cleanId = sanitizeDocId(txId);
    const fields = buildStripeTransactionCreateFields(tx);
    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken,
      writes: [
        buildFirestoreSetWrite({
          target: this.target,
          collection: 'stripeTransactions',
          docId: cleanId,
          fields,
          serverTimestampFields: ['createdAt', 'updatedAt'],
          existsPrecondition: false,
        }),
      ],
    });
    if (!commitRes.ok) {
      checkCommit(commitRes);
    }
    const nowIso = new Date().toISOString();
    return {
      ...tx,
      id: cleanId,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  }

  async findCheckoutTransaction(txId: string, ownerUid: string, token: string): Promise<StripeTransaction | null> {
    const result = await queryFirestoreCollectionRest({
      target: this.target, collection: 'stripeTransactions', bearerToken: token,
      whereEqual: [{field: 'ownerUid', value: ownerUid}], exactDocId: txId, limit: 1,
    });
    if (!result.ok) throw new Error('Lecture de la transaction indisponible.');
    const [doc] = result.docs;
    if (!doc) return null;
    if (doc.id !== txId || doc.data.ownerUid !== ownerUid) throw new StripeWriteConflict();
    return mapFirestoreDocToStripeTransaction(txId, doc.data);
  }

  async getStripeTransaction(txId: string, bearerToken: string): Promise<StripeTransaction | null> {
    const cleanId = sanitizeDocId(txId);
    const res = await readFirestoreDocRest({
      target: this.target,
      collection: 'stripeTransactions',
      docId: cleanId,
      bearerToken,
    });
    if (!res.ok || !res.exists || !res.data) return null;
    const tx = mapFirestoreDocToStripeTransaction(cleanId, res.data);
    this.revisions.set(tx, {id: cleanId, version: res.updateTime});
    return tx;
  }

  async listStripeTransactionsAdmin(
    adminToken: string,
    limit = 60
  ): Promise<StripeTransaction[]> {
    const res = await queryFirestoreCollectionRest({
      target: this.target,
      collection: 'stripeTransactions',
      bearerToken: adminToken,
      orderByDesc: 'createdAt',
      limit,
    });
    if (!res.ok) {
      // Fallback without orderBy in case collection is empty or single-field index isn't ready
      const fallback = await queryFirestoreCollectionRest({
        target: this.target,
        collection: 'stripeTransactions',
        bearerToken: adminToken,
        limit,
      });
      if (!fallback.ok) {
        throw new Error(
          `Erreur lecture stripeTransactions (${fallback.status}): ${fallback.errorText || ''}`
        );
      }
      const list = fallback.docs.map((d) => mapFirestoreDocToStripeTransaction(d.id, d.data));
      list.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      return list;
    }
    return res.docs.map((d) => mapFirestoreDocToStripeTransaction(d.id, d.data));
  }

  async upsertDiscoveredSessionAdmin(
    txId: string,
    tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>,
    adminToken: string
  ): Promise<boolean> {
    const cleanId = sanitizeDocId(txId);
    const fields = buildStripeTransactionCreateFields(tx);
    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken: adminToken,
      writes: [
        buildFirestoreSetWrite({
          target: this.target,
          collection: 'stripeTransactions',
          docId: cleanId,
          fields,
          serverTimestampFields: ['createdAt', 'updatedAt'],
          existsPrecondition: false,
        }),
      ],
    });
    return commitRes.ok;
  }

  async updateStripeTransactionAdmin(
    txId: string,
    patchFields: Record<string, unknown>,
    adminToken: string,
    snapshot: StripeTransaction
  ): Promise<void> {
    const cleanId = sanitizeDocId(txId);
    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken: adminToken,
      writes: [
        buildFirestoreUpdateWrite({
          target: this.target,
          collection: 'stripeTransactions',
          docId: cleanId,
          patchFields,
          serverTimestampFields: ['updatedAt'],
          updateTimePrecondition: this.versionOf(snapshot, cleanId),
        }),
      ],
    });
    if (!commitRes.ok) checkCommit(commitRes);
  }

  async approveWalletTopupLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    adminEmail: string;
    adminToken: string;
    adminNote?: string;
  }): Promise<{ nextBalance: number; ledgerId: string }> {
    const { tx, adminEmail, adminToken, adminNote } = params;
    const creditCurrency = tx.requestedCurrency;
    const creditAmount = roundForCurrency(tx.requestedAmount, creditCurrency);
    const walletId = `${tx.ownerUid}_${creditCurrency}`;
    const ledgerId = sanitizeDocId(`sttop-tx-${tx.id}`);
    const notifId = sanitizeDocId(`notif-${ledgerId}`);
    const nowIso = new Date().toISOString();

    const walletRes = await readFirestoreDocRest({
      target: this.target,
      collection: 'clientWallets',
      docId: walletId,
      bearerToken: adminToken,
    });
    if (!walletRes.ok) {
      throw new Error(`Impossible de lire le portefeuille ${walletId} (${walletRes.status}).`);
    }

    const currentBalance =
      walletRes.exists && walletRes.data ? Number(walletRes.data.balance ?? 0) : 0;
    const nextBalance = roundForCurrency(currentBalance + creditAmount, creditCurrency);

    const walletWrite = walletRes.exists
      ? buildFirestoreUpdateWrite({
          target: this.target,
          collection: 'clientWallets',
          docId: walletId,
          patchFields: {
            balance: nextBalance,
            lastTxId: ledgerId,
          },
          serverTimestampFields: ['updatedAt'],
          updateTimePrecondition: requireVersion(walletRes.updateTime),
        })
      : buildFirestoreSetWrite({
          target: this.target,
          collection: 'clientWallets',
          docId: walletId,
          fields: {
            ownerUid: tx.ownerUid,
            currency: creditCurrency,
            balance: nextBalance,
            lastTxId: ledgerId,
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
          existsPrecondition: false,
        });

    const ledgerWrite = buildFirestoreSetWrite({
      target: this.target,
      collection: 'clientLedger',
      docId: ledgerId,
      fields: {
        ownerUid: tx.ownerUid,
        currency: creditCurrency,
        type: 'DEPOSIT',
        direction: 'CREDIT',
        amount: creditAmount,
        balanceBefore: currentBalance,
        balanceAfter: nextBalance,
        reference: (tx.stripePaymentIntentId || tx.stripeSessionId || tx.internalRef).slice(0, 120),
        descriptionFr: `Recharge Stripe approuvée par admin (${creditAmount} ${creditCurrency})`,
        descriptionEs: `Recarga Stripe aprobada por admin (${creditAmount} ${creditCurrency})`,
      },
      serverTimestampFields: ['createdAt'],
      existsPrecondition: false,
    });

    const notifWrite = buildFirestoreSetWrite({
      target: this.target,
      collection: 'clientNotifications',
      docId: notifId,
      fields: {
        ownerUid: tx.ownerUid,
        kind: 'deposit',
        titleFr: `Recharge Stripe créditée (${creditAmount} ${creditCurrency})`,
        titleEs: `Recarga Stripe acreditada (${creditAmount} ${creditCurrency})`,
        bodyFr: `Votre paiement Stripe (${tx.internalRef}) a été vérifié et approuvé.`,
        bodyEs: `Tu pago Stripe (${tx.internalRef}) fue verificado y aprobado.`,
        read: false,
        linkView: 'wallet',
      },
      serverTimestampFields: ['createdAt', 'updatedAt'],
      existsPrecondition: false,
    });

    const txUpdateWrite = buildFirestoreUpdateWrite({
      target: this.target,
      collection: 'stripeTransactions',
      docId: sanitizeDocId(tx.id),
      patchFields: {
        status: 'APPROUVE',
        walletCredited: true,
        creditedLedgerId: ledgerId,
        approvedByEmail: adminEmail.slice(0, 254),
        approvedAtIso: nowIso,
        adminNote: (
          adminNote ||
          'Paiement Stripe vérifié et crédité manuellement par administrateur (LIVE)'
        ).slice(0, 300),
      },
      serverTimestampFields: ['updatedAt'],
      updateTimePrecondition: this.versionOf(tx, tx.id),
    });

    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken: adminToken,
      writes: [walletWrite, ledgerWrite, notifWrite, txUpdateWrite],
    });
    if (!commitRes.ok) checkCommit(commitRes);

    return { nextBalance, ledgerId };
  }

  async approveProductOrderLiveAtomicAdmin(params: {
    tx: StripeTransaction;
    orderId: string;
    receiptNumber: string;
    category?: 'topup_game' | 'gift_cards';
    hexzOrderId?: string;
    hexzReferenceCode?: string;
    deliveredCodes?: string[];
    fulfillmentStatus: 'EN_ATTENTE' | 'EN_COURS' | 'LIVRE' | 'ECHEC';
    fulfillmentError?: string;
    adminEmail: string;
    adminToken: string;
    adminNote?: string;
  }): Promise<{ orderId: string }> {
    const {
      tx,
      orderId,
      receiptNumber,
      category,
      hexzOrderId,
      hexzReferenceCode,
      deliveredCodes,
      fulfillmentStatus,
      fulfillmentError,
      adminEmail,
      adminToken,
      adminNote,
    } = params;

    const cleanOrderId = sanitizeDocId(orderId);
    const nowIso = new Date().toISOString();
    const orderFields: Record<string, unknown> = {
      ownerUid: tx.ownerUid || 'guest',
      receiptNumber: receiptNumber.slice(0, 64),
      clientEmail: (tx.customerEmail || 'client@e-topup.local').slice(0, 254),
      clientName: (tx.customerName || 'Client Stripe').slice(0, 120),
      catalogItemId: tx.catalogItemId || 'stripe-product',
      category: category === 'topup_game' ? 'topup_game' : 'gift_cards',
      brand: (tx.brand || 'Produit').slice(0, 80),
      productName: (tx.productName || 'Commande Stripe').slice(0, 140),
      region: (tx.region || 'Global').slice(0, 80),
      hexzProductId: (tx.hexzProductId || '').slice(0, 128),
      quantity: tx.quantity && tx.quantity >= 1 ? Math.trunc(tx.quantity) : 1,
      unitPrice: Number(tx.unitPrice ?? tx.requestedAmount),
      promoCode: (tx.promoCode || '').slice(0, 40),
      discountAmount: Number(tx.discountAmount ?? 0),
      totalAmount: Number(tx.requestedAmount),
      saleCurrency: tx.requestedCurrency,
      paymentMethod: 'STRIPE',
      paymentStatus: 'PAYE',
      fulfillmentStatus,
      hexzOrderId: (hexzOrderId || '').slice(0, 128),
      hexzReferenceCode: (hexzReferenceCode || '').slice(0, 128),
      giftCardCode: (deliveredCodes || []).join(' · ').slice(0, 400),
      deliveredCodes: (deliveredCodes || []).slice(0, 50),
      targetPayloadJson: (tx.targetPayloadJson || '').slice(0, 400),
      giftMessage: (tx.giftMessage || '').slice(0, 140),
      fulfillmentError: (fulfillmentError || '').slice(0, 300),
      loyaltyPointsEarned: 0,
      refundStatus: 'AUCUN',
      refundReason: '',
    };

    const writes = [
      buildFirestoreSetWrite({
        target: this.target,
        collection: 'clientOrders',
        docId: cleanOrderId,
        fields: orderFields,
        serverTimestampFields: ['createdAt', 'updatedAt'],
        existsPrecondition: false,
      }),
      buildFirestoreUpdateWrite({
        target: this.target,
        collection: 'stripeTransactions',
        docId: sanitizeDocId(tx.id),
        patchFields: {
          status: 'APPROUVE',
          hexzTriggered: Boolean(hexzOrderId),
          createdOrderId: cleanOrderId,
          createdHexzOrderId: (hexzOrderId || '').slice(0, 128),
          approvedByEmail: adminEmail.slice(0, 254),
          approvedAtIso: nowIso,
          adminNote: (
            adminNote ||
            'Paiement produit Stripe vérifié et validé par administrateur (LIVE)'
          ).slice(0, 300),
        },
        serverTimestampFields: ['updatedAt'],
        updateTimePrecondition: this.versionOf(tx, tx.id),
      }),
    ];

    if (!tx.isGuest && tx.ownerUid && tx.ownerUid !== 'guest') {
      writes.push(
        buildFirestoreSetWrite({
          target: this.target,
          collection: 'clientNotifications',
          docId: sanitizeDocId(`notif-${cleanOrderId}`),
          fields: {
            ownerUid: tx.ownerUid,
            kind: 'order',
            titleFr: `Commande Stripe approuvée (${receiptNumber})`,
            titleEs: `Pedido Stripe aprobado (${receiptNumber})`,
            bodyFr: `Votre commande ${tx.productName || ''} (${tx.internalRef}) a été validée.`,
            bodyEs: `Tu pedido ${tx.productName || ''} (${tx.internalRef}) fue validado.`,
            read: false,
            linkView: 'orders',
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
          existsPrecondition: false,
        })
      );
    }

    const commitRes = await commitFirestoreWritesRest({
      target: this.target,
      bearerToken: adminToken,
      writes,
    });
    if (!commitRes.ok) checkCommit(commitRes);

    return { orderId: cleanOrderId };
  }
}
