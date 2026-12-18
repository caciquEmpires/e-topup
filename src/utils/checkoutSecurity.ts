import type {
  ClientOrder,
  ClientProfile,
  PromoCode,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
  WalletCurrency,
} from '../types/client';
import {
  readActiveCurrencies,
  computeLoyaltyPointsEarned,
  getPublicItemPricing,
  roundForCurrency,
  validateAndComputePromo,
} from './clientMath';
import type { FirestoreMetricsSnapshot } from './firestoreMetrics';

export const FREE_TIER_DAILY_READ_LIMIT = 50000;
export const FREE_TIER_DAILY_WRITE_LIMIT = 20000;
export const STALE_ORDER_ALERT_THRESHOLD_MS = 5 * 60 * 1000;

export type CheckoutValidationErrorCode =
  | 'PRODUCT_UNAVAILABLE'
  | 'STOCK_INSUFFICIENT'
  | 'INVALID_TARGET'
  | 'INVALID_QUANTITY'
  | 'INVALID_PROFILE'
  | 'CURRENCY_DISABLED'
  | 'ACCOUNT_SUSPENDED'
  | 'PRICE_CHANGED'
  | 'PROMO_INVALID'
  | 'ORDER_CONFLICT'
  | 'INVALID_BALANCE'
  | 'INSUFFICIENT_BALANCE'
  | 'WALLET_MISSING';

export class CheckoutValidationError extends Error {
  code: CheckoutValidationErrorCode;
  serverUnitPrice?: number;
  serverTotalAmount?: number;
  serverBalance?: number;
  serverInStock?: boolean;
  serverAvailableStock?: number | null;

  constructor(
    code: CheckoutValidationErrorCode,
    message: string,
    details?: {
      serverUnitPrice?: number;
      serverTotalAmount?: number;
      serverBalance?: number;
      serverInStock?: boolean;
      serverAvailableStock?: number | null;
    }
  ) {
    super(message);
    this.name = 'CheckoutValidationError';
    this.code = code;
    this.serverUnitPrice = details?.serverUnitPrice;
    this.serverTotalAmount = details?.serverTotalAmount;
    this.serverBalance = details?.serverBalance;
    this.serverInStock = details?.serverInStock;
    this.serverAvailableStock = details?.serverAvailableStock;
  }
}

/**
 * Versioning stricte du cache catalogue :
 * uniquement pilotée par la dernière synchro HEXZ et les compteurs de produits,
 * jamais invalidée par la modification d'un paramètre général (WhatsApp, bannière, dépôts...).
 */
export function buildCatalogVersionKey(
  settings: Pick<
    StoreSettings,
    | 'lastHexzSyncAtIso'
    | 'lastSyncTotalProducts'
    | 'lastSyncTopupCount'
    | 'lastSyncGiftCardCount'
  >
): string {
  const syncIso = (settings.lastHexzSyncAtIso || '').trim() || 'default';
  const total = Math.max(0, Math.round(Number(settings.lastSyncTotalProducts ?? 0)));
  const topup = Math.max(0, Math.round(Number(settings.lastSyncTopupCount ?? 0)));
  const gift = Math.max(0, Math.round(Number(settings.lastSyncGiftCardCount ?? 0)));
  return `${syncIso}|${total}|${topup}|${gift}`;
}

/**
 * Versioning dédié aux méthodes de dépôt (lié à storeSettings.updatedAtIso).
 */
export function buildDepositMethodsVersionKey(
  settings: Pick<StoreSettings, 'updatedAtIso'>
): string {
  return (settings.updatedAtIso || '').trim() || 'default';
}

export function isCatalogPriceUnconfirmed(params: {
  fromCache: boolean;
  isOnline: boolean;
  serverVerifiedForItem?: boolean;
}): boolean {
  if (params.serverVerifiedForItem) return false;
  return Boolean(params.fromCache) || !params.isOnline;
}

export function selectPublishedPlatformsForIndex(platforms: PublicPlatform[]): {
  publishedPlatforms: PublicPlatform[];
  publishedCount: number;
  truncated: boolean;
} {
  const seen = new Set<string>();
  const filtered: PublicPlatform[] = [];
  for (const p of platforms) {
    if (!p || typeof p.id !== 'string') continue;
    const id = p.id.trim();
    if (!id || seen.has(id)) continue;
    if (!p.published || p.productCount <= 0) continue;
    seen.add(id);
    filtered.push(p);
  }
  filtered.sort((a, b) => a.brand.localeCompare(b.brand));
  const truncated = filtered.length > 500;
  const publishedPlatforms = filtered.slice(0, 500);
  return {
    publishedPlatforms,
    publishedCount: publishedPlatforms.length,
    truncated,
  };
}

export function sanitizeOrderIdSegment(raw: string, fallback = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `${fallback}-${Date.now()}`;
}

export function generateCheckoutIdempotencyKey(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
    }
  } catch {
    // Fallback below
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}_${rand}`;
}

// One pending authenticated request per mounted form. Never persist the target or account.
export function createCheckoutAttempt() {
  let pending: {signature: string; key: string} | undefined;
  return {
    keyFor(uid: string, request: object) {
      const signature = JSON.stringify([uid, request]);
      if (pending?.signature !== signature) {
        pending = {signature, key: generateCheckoutIdempotencyKey()};
      }
      return pending.key;
    },
    clear() { pending = undefined; },
  };
}

export function buildDeterministicOrderId(uid: string, idempotencyKey: string): string {
  const uidPart = sanitizeOrderIdSegment(uid.slice(0, 8), 'u').slice(0, 8);
  const keyPart = sanitizeOrderIdSegment(idempotencyKey, `${Date.now()}`).slice(0, 48);
  return sanitizeOrderIdSegment(`ord-${uidPart}-${keyPart}`, 'ord');
}

export interface ServerCheckoutValidationInput {
  serverItem: PublicCatalogItem | null;
  serverWalletExists: boolean;
  serverWalletBalance: number;
  serverSettings: StoreSettings;
  serverPromo: PromoCode | null;
  requestedPromoCode: string | null;
  saleCurrency: WalletCurrency;
  quantity: number;
  expectedUnitPrice: number;
  expectedTotalAmount?: number;
  accountStatus: ClientProfile['accountStatus'];
  nowMs?: number;
}

export interface ServerCheckoutValidationResult {
  serverUnitPrice: number;
  serverDiscountAmount: number;
  serverTotalAmount: number;
  serverBalanceBefore: number;
  serverBalanceAfter: number;
  loyaltyPointsEarned: number;
  validatedPromo: PromoCode | null;
}

/**
 * Validation financière autoritaire côté transaction (avant écriture).
 * Vérifie produit publié/en stock, stock disponible, prix serveur, code promo,
 * statut du compte et solde suffisant du portefeuille.
 */
export function validateServerOrderTransactionInputs(
  input: ServerCheckoutValidationInput
): ServerCheckoutValidationResult {
  if (input.accountStatus === 'SUSPENDU') {
    throw new CheckoutValidationError(
      'ACCOUNT_SUSPENDED',
      'Votre compte est suspendu. Opération refusée.'
    );
  }

  if (!readActiveCurrencies(input.serverSettings.activeCurrencies).includes(input.saleCurrency)) {
    throw new CheckoutValidationError('CURRENCY_DISABLED', 'Cette devise est désactivée. Choisissez une autre devise.');
  }

  const item = input.serverItem;
  if (!item || !item.published || item.hexzRemoved || !item.inStock) {
    throw new CheckoutValidationError(
      'PRODUCT_UNAVAILABLE',
      'Ce produit n’est plus disponible à la vente sur le serveur.',
      {
        serverInStock: Boolean(item?.inStock),
        serverAvailableStock: item?.availableStock ?? null,
      }
    );
  }

  const qty = input.quantity;
  const minQty = Math.max(1, item.minQuantity || 1);
  const maxQty = Math.min(500, Math.max(minQty, item.maxQuantity || 10));
  if (!Number.isSafeInteger(qty) || qty < minQty || qty > maxQty) {
    throw new CheckoutValidationError(
      'INVALID_QUANTITY',
      `Quantité invalide (autorisée : ${minQty} à ${maxQty}).`
    );
  }

  if (
    typeof item.availableStock === 'number' &&
    Number.isFinite(item.availableStock) &&
    item.availableStock < qty
  ) {
    throw new CheckoutValidationError(
      'STOCK_INSUFFICIENT',
      `Stock serveur insuffisant (disponible : ${item.availableStock}).`,
      {
        serverInStock: item.inStock,
        serverAvailableStock: item.availableStock,
      }
    );
  }

  const serverPricing = getPublicItemPricing(item, input.saleCurrency);
  const serverUnitPrice = serverPricing.effectivePrice;
  if (
    !Number.isFinite(serverUnitPrice) ||
    serverUnitPrice <= 0
  ) {
    throw new CheckoutValidationError(
      'PRODUCT_UNAVAILABLE',
      'Tarif produit invalide côté serveur pour cette devise.'
    );
  }

  if (!Number.isFinite(input.expectedUnitPrice) || input.expectedUnitPrice <= 0 ||
      (input.expectedTotalAmount !== undefined &&
       (!Number.isFinite(input.expectedTotalAmount) || input.expectedTotalAmount < 0))) {
    throw new CheckoutValidationError('PRICE_CHANGED', 'Veuillez vérifier le montant de la commande.');
  }
  const subtotal = roundForCurrency(serverUnitPrice * qty, input.saleCurrency);
  if (subtotal <= 0 || !Number.isSafeInteger(Math.round(subtotal * 100))) {
    throw new CheckoutValidationError('PRODUCT_UNAVAILABLE', 'Montant hors limites pour cette commande.');
  }

  let validatedPromo: PromoCode | null = null;
  let serverDiscountAmount = 0;
  if (input.requestedPromoCode) {
    const check = validateAndComputePromo(
      subtotal,
      input.serverPromo,
      input.saleCurrency,
      input.nowMs !== undefined ? new Date(input.nowMs) : undefined
    );
    const code = input.requestedPromoCode.trim().toUpperCase();
    if (!input.serverPromo || !check.valid || !/^[A-Z0-9_-]{2,40}$/.test(code) ||
        input.serverPromo.code !== code || input.serverPromo.id !== code ||
        !Number.isSafeInteger(input.serverPromo.usedCount) || input.serverPromo.usedCount < 0 ||
        !Number.isSafeInteger(input.serverPromo.maxUses) || input.serverPromo.maxUses < 1 ||
        !Number.isFinite(check.discountAmount) || check.discountAmount <= 0) {
      throw new CheckoutValidationError(
        'PROMO_INVALID',
        'Ce code promotionnel n’est plus valide ou a atteint sa limite.'
      );
    }
    validatedPromo = input.serverPromo;
    serverDiscountAmount = check.discountAmount;
  }

  const serverTotalAmount = Math.max(
    0,
    roundForCurrency(subtotal - serverDiscountAmount, input.saleCurrency)
  );

  // A coupon quote must still match the exact amount confirmed at checkout.
  if (validatedPromo && (serverUnitPrice !== input.expectedUnitPrice ||
      serverTotalAmount !== input.expectedTotalAmount)) {
    throw new CheckoutValidationError('PRICE_CHANGED',
      'Le montant avec remise a changé. Veuillez confirmer le nouveau total.',
      { serverUnitPrice, serverTotalAmount });
  }

  // Refuser si le prix affiché en cache diverge du prix serveur réel
  if (Math.abs(serverUnitPrice - input.expectedUnitPrice) > 0.01) {
    throw new CheckoutValidationError(
      'PRICE_CHANGED',
      `Le tarif serveur a changé (${serverUnitPrice} ${input.saleCurrency} au lieu de ${input.expectedUnitPrice} ${input.saleCurrency}). Veuillez vérifier le nouveau montant.`,
      {
        serverUnitPrice,
        serverTotalAmount,
        serverInStock: item.inStock,
        serverAvailableStock: item.availableStock,
      }
    );
  }

  if (
    typeof input.expectedTotalAmount === 'number' &&
    Math.abs(serverTotalAmount - input.expectedTotalAmount) > 0.02
  ) {
    throw new CheckoutValidationError(
      'PRICE_CHANGED',
      `Le total serveur (${serverTotalAmount} ${input.saleCurrency}) diffère du montant affiché. Veuillez confirmer le nouveau total.`,
      {
        serverUnitPrice,
        serverTotalAmount,
      }
    );
  }

  if (!input.serverWalletExists) {
    throw new CheckoutValidationError(
      'WALLET_MISSING',
      `Portefeuille ${input.saleCurrency} introuvable côté serveur.`
    );
  }

  const serverBalanceBefore = input.serverWalletBalance;
  const cents = Math.round(serverBalanceBefore * 100);
  if (serverBalanceBefore < 0 || !Number.isSafeInteger(cents) || cents / 100 !== serverBalanceBefore) {
    throw new CheckoutValidationError('INVALID_BALANCE', 'Solde du portefeuille invalide.');
  }
  const serverBalanceAfter = roundForCurrency(
    serverBalanceBefore - serverTotalAmount,
    input.saleCurrency
  );
  if (serverBalanceAfter < 0 || serverBalanceBefore < serverTotalAmount) {
    throw new CheckoutValidationError(
      'INSUFFICIENT_BALANCE',
      'Solde insuffisant pour cette devise (vérifié côté serveur).',
      {
        serverBalance: serverBalanceBefore,
        serverTotalAmount,
      }
    );
  }

  const loyaltyPointsEarned = computeLoyaltyPointsEarned(
    serverTotalAmount,
    input.saleCurrency,
    input.serverSettings
  );

  return {
    serverUnitPrice,
    serverDiscountAmount,
    serverTotalAmount,
    serverBalanceBefore,
    serverBalanceAfter,
    loyaltyPointsEarned,
    validatedPromo,
  };
}

export interface FirestoreQuotaHealth {
  dailyLimit: number;
  dailyReads: number;
  percentUsed: number;
  remainingReads: number;
  level: 'ok' | 'warning' | 'critical' | 'exceeded';
  cacheEfficiencyPercent: number;
}

export function getFirestoreQuotaHealth(
  snapshot: Pick<
    FirestoreMetricsSnapshot,
    'dailyReads' | 'sessionQuotaErrors' | 'dailyCacheSavedReads'
  >,
  dailyLimit = FREE_TIER_DAILY_READ_LIMIT
): FirestoreQuotaHealth {
  const safeLimit = Math.max(1, dailyLimit);
  const dailyReads = Math.max(0, Math.round(snapshot.dailyReads || 0));
  const savedReads = Math.max(0, Math.round(snapshot.dailyCacheSavedReads || 0));
  const percentUsed = Math.min(999, Math.round((dailyReads / safeLimit) * 1000) / 10);
  const remainingReads = Math.max(0, safeLimit - dailyReads);

  let level: FirestoreQuotaHealth['level'] = 'ok';
  if (snapshot.sessionQuotaErrors > 0 || dailyReads >= safeLimit) {
    level = 'exceeded';
  } else if (percentUsed >= 90) {
    level = 'critical';
  } else if (percentUsed >= 70) {
    level = 'warning';
  }

  const totalPotentialReads = dailyReads + savedReads;
  const cacheEfficiencyPercent =
    totalPotentialReads > 0
      ? Math.round((savedReads / totalPotentialReads) * 1000) / 10
      : 0;

  return {
    dailyLimit: safeLimit,
    dailyReads,
    percentUsed,
    remainingReads,
    level,
    cacheEfficiencyPercent,
  };
}

export function shouldRetryCheckoutFulfillment(params: {
  alreadyExists?: boolean;
  existingHexzOrderId?: string | null;
  existingFulfillmentStatus?: string;
  existingRefundStatus?: string;
  existingHexzProductId?: string;
  hexzProductId?: string | null;
  autoFulfillHexz: boolean;
}): boolean {
  const hasAutoProduct = Boolean(params.hexzProductId?.trim()) && params.autoFulfillHexz;
  if (!hasAutoProduct) return false;
  if (!params.alreadyExists && params.existingFulfillmentStatus !== 'EN_COURS') return false;
  return !(params.existingHexzOrderId ?? '').trim() &&
    params.existingRefundStatus === 'AUCUN' &&
    (params.existingFulfillmentStatus === 'EN_COURS' || params.existingFulfillmentStatus === 'EN_ATTENTE') &&
    params.existingHexzProductId?.trim() === params.hexzProductId?.trim();
}

export function isClientOrderRetryEligible(
  order: Pick<
    ClientOrder,
    | 'paymentStatus'
    | 'refundStatus'
    | 'fulfillmentStatus'
    | 'hexzOrderId'
    | 'hexzProductId'
    | 'catalogItemId'
  >,
  catalog?: Pick<PublicCatalogItem, 'id' | 'hexzProductId'>[],
  settings?: Pick<StoreSettings, 'autoFulfillHexz'>
): boolean {
  if (order.paymentStatus !== 'PAYE') return false;
  if (order.refundStatus !== 'AUCUN') return false;
  if ((order.hexzOrderId || '').trim().length > 0) return false;
  if (order.fulfillmentStatus !== 'EN_COURS' && order.fulfillmentStatus !== 'EN_ATTENTE') {
    return false;
  }
  if (settings && !settings.autoFulfillHexz) return false;
  const catalogMatch = catalog?.find((c) => c.id === order.catalogItemId);
  const effectiveHexzProductId = catalogMatch
    ? (catalogMatch.hexzProductId || '').trim() || (order.hexzProductId || '').trim()
    : (order.hexzProductId || '').trim();
  return effectiveHexzProductId.length > 0;
}

export function findOrdersEligibleForAutoRecovery<
  T extends Pick<
    ClientOrder,
    | 'id'
    | 'paymentStatus'
    | 'refundStatus'
    | 'fulfillmentStatus'
    | 'hexzOrderId'
    | 'hexzProductId'
    | 'catalogItemId'
  >,
>(
  orders: T[],
  catalog?: Pick<PublicCatalogItem, 'id' | 'hexzProductId'>[],
  settings?: Pick<StoreSettings, 'autoFulfillHexz'>
): T[] {
  return orders.filter((ord) => isClientOrderRetryEligible(ord, catalog, settings));
}

export interface StaleUndeliveredOrderAlert<T extends ClientOrder = ClientOrder> {
  order: T;
  ageMinutes: number;
}

export function findStaleUndeliveredPaidOrders<T extends ClientOrder>(
  orders: T[],
  nowMs = Date.now(),
  thresholdMs = STALE_ORDER_ALERT_THRESHOLD_MS
): StaleUndeliveredOrderAlert<T>[] {
  const alerts: StaleUndeliveredOrderAlert<T>[] = [];
  for (const order of orders) {
    if (order.paymentStatus !== 'PAYE') continue;
    if (order.refundStatus !== 'AUCUN') continue;
    if (order.fulfillmentStatus === 'LIVRE') continue;
    const createdMs = Date.parse(order.createdAtIso);
    if (!Number.isFinite(createdMs)) continue;
    const ageMs = nowMs - createdMs;
    if (ageMs > thresholdMs) {
      alerts.push({
        order,
        ageMinutes: Math.max(1, Math.floor(ageMs / 60000)),
      });
    }
  }
  alerts.sort((a, b) => Date.parse(a.order.createdAtIso) - Date.parse(b.order.createdAtIso));
  return alerts;
}

export type CatalogMaintenanceKind = 'full_hexz_sync' | 'global_reprice';

export interface DailyCatalogMaintenanceRecord {
  dateKey: string;
  fullHexzSyncCount: number;
  globalRepriceCount: number;
  estimatedWritesToday: number;
  lastFullSyncIso?: string;
  lastGlobalRepriceIso?: string;
}

export interface DailyMaintenanceGuardResult {
  allowed: boolean;
  alreadyRanToday: boolean;
  estimatedWrites: number;
  projectedDailyWrites: number;
  dailyWriteLimit: number;
  exceedsDailyWriteBudget: boolean;
  reason: string | null;
}

export function estimateCatalogMaintenanceWrites(params: {
  kind: CatalogMaintenanceKind;
  catalogCount: number;
  platformCount: number;
  nonCustomCatalogCount?: number;
}): number {
  const safePlatforms = Math.max(1, Math.round(params.platformCount || 0) || 225);
  if (params.kind === 'full_hexz_sync') {
    const safeCatalog = params.catalogCount > 0 ? Math.round(params.catalogCount) : 9590;
    // Worst-case full upsert/sync touches publicCatalog + adminHexzCatalog + publicPlatforms + index + settings
    return safeCatalog * 2 + safePlatforms + 2;
  }
  const repriceItems = Math.max(
    1,
    Math.round(
      params.nonCustomCatalogCount !== undefined
        ? params.nonCustomCatalogCount
        : params.catalogCount > 0
        ? params.catalogCount
        : 9590
    )
  );
  return repriceItems + safePlatforms + 2;
}

export const FIRESTORE_QUOTA_TIMEZONE = 'America/Los_Angeles';

export function getPacificDateKey(input: number | string | Date = Date.now()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: FIRESTORE_QUOTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return year && month && day ? `${year}-${month}-${day}` : '';
}

export function evaluateDailyCatalogMaintenanceGuard(params: {
  kind: CatalogMaintenanceKind;
  todayKey: string;
  record: DailyCatalogMaintenanceRecord | null;
  lastHexzSyncAtIso?: string;
  catalogCount: number;
  platformCount: number;
  nonCustomCatalogCount?: number;
  dailyWriteLimit?: number;
}): DailyMaintenanceGuardResult {
  const dailyWriteLimit = Math.max(1, params.dailyWriteLimit ?? FREE_TIER_DAILY_WRITE_LIMIT);
  const recordForToday =
    params.record && params.record.dateKey === params.todayKey
      ? params.record
      : {
          dateKey: params.todayKey,
          fullHexzSyncCount: 0,
          globalRepriceCount: 0,
          estimatedWritesToday: 0,
        };

  const estimatedWrites = estimateCatalogMaintenanceWrites({
    kind: params.kind,
    catalogCount: params.catalogCount,
    platformCount: params.platformCount,
    nonCustomCatalogCount: params.nonCustomCatalogCount,
  });

  const syncPacificDate = params.lastHexzSyncAtIso
    ? getPacificDateKey(params.lastHexzSyncAtIso)
    : '';
  const alreadySyncedByServer = syncPacificDate.length === 10 && syncPacificDate === params.todayKey;
  const alreadySyncedToday = alreadySyncedByServer || recordForToday.fullHexzSyncCount >= 1;
  const alreadyRepricedToday = recordForToday.globalRepriceCount >= 1;

  const alreadyRanToday =
    params.kind === 'full_hexz_sync' ? alreadySyncedToday : alreadyRepricedToday;

  const serverSyncWritesContribution =
    alreadySyncedByServer && recordForToday.fullHexzSyncCount === 0
      ? estimateCatalogMaintenanceWrites({
          kind: 'full_hexz_sync',
          catalogCount: params.catalogCount,
          platformCount: params.platformCount,
        })
      : 0;
  const baseWritesToday = Math.max(recordForToday.estimatedWritesToday, serverSyncWritesContribution);
  const projectedDailyWrites = baseWritesToday + estimatedWrites;
  const exceedsDailyWriteBudget = projectedDailyWrites > dailyWriteLimit;

  let reason: string | null = null;
  if (alreadyRanToday) {
    reason =
      params.kind === 'full_hexz_sync'
        ? `Garde-fou quotidien (heure du Pacifique) : une synchronisation HEXZ complète a déjà été effectuée le ${params.todayKey}. Une 2e synchronisation risque de dépasser le quota de ${dailyWriteLimit.toLocaleString('fr-FR')} écritures/jour. Réessayez après minuit (heure du Pacifique).`
        : `Garde-fou quotidien (heure du Pacifique) : un recalcul global des prix a déjà été exécuté le ${params.todayKey}. Un 2e recalcul global risquerait de dépasser le quota de ${dailyWriteLimit.toLocaleString('fr-FR')} écritures/jour. Réessayez après minuit (heure du Pacifique).`;
  } else if (exceedsDailyWriteBudget) {
    reason = `Attention : cette opération estime ~${estimatedWrites.toLocaleString('fr-FR')} écritures (cumul estimé aujourd'hui PT : ~${projectedDailyWrites.toLocaleString('fr-FR')} / ${dailyWriteLimit.toLocaleString('fr-FR')} écritures Spark).`;
  }

  return {
    allowed: !alreadyRanToday,
    alreadyRanToday,
    estimatedWrites,
    projectedDailyWrites,
    dailyWriteLimit,
    exceedsDailyWriteBudget,
    reason,
  };
}

