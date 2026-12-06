import type {
  ClientProfile,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  WalletCurrency,
} from '../types/client';
import {
  computeLoyaltyPointsEarned,
  getPublicItemPricing,
  roundForCurrency,
  validateAndComputePromo,
} from './clientMath';
import type { FirestoreMetricsSnapshot } from './firestoreMetrics';

export const FREE_TIER_DAILY_READ_LIMIT = 50000;

export type CheckoutValidationErrorCode =
  | 'PRODUCT_UNAVAILABLE'
  | 'STOCK_INSUFFICIENT'
  | 'INVALID_QUANTITY'
  | 'ACCOUNT_SUSPENDED'
  | 'PRICE_CHANGED'
  | 'PROMO_INVALID'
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

  const qty = Math.round(Number(input.quantity) || 0);
  const minQty = Math.max(1, item.minQuantity || 1);
  const maxQty = Math.max(minQty, item.maxQuantity || 10);
  if (qty < minQty || qty > maxQty) {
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

  const subtotal = roundForCurrency(serverUnitPrice * qty, input.saleCurrency);

  let validatedPromo: PromoCode | null = null;
  let serverDiscountAmount = 0;
  if (input.requestedPromoCode) {
    const check = validateAndComputePromo(
      subtotal,
      input.serverPromo,
      input.saleCurrency,
      input.nowMs !== undefined ? new Date(input.nowMs) : undefined
    );
    if (!input.serverPromo || !check.valid) {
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

  const serverBalanceBefore = roundForCurrency(input.serverWalletBalance, input.saleCurrency);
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
