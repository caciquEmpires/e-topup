import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CheckoutValidationError,
  FREE_TIER_DAILY_READ_LIMIT,
  buildCatalogVersionKey,
  buildDepositMethodsVersionKey,
  buildDeterministicOrderId,
  generateCheckoutIdempotencyKey,
  getFirestoreQuotaHealth,
  isCatalogPriceUnconfirmed,
  validateServerOrderTransactionInputs,
} from './checkoutSecurity';
import {
  getFirestoreMetricsSnapshot,
  registerActiveFirestoreListener,
  resetFirestoreMetrics,
} from './firestoreMetrics';
import type { PromoCode, PublicCatalogItem, StoreSettings } from '../types/client';

function makeSettings(overrides: Partial<StoreSettings> = {}): StoreSettings {
  return {
    isPublic: true,
    activeCurrencies: ['USD', 'DOP', 'HTG'],
    dopPerUsd: 68,
    htgPerUsd: 149,
    whatsappNumber: '+50900000000',
    supportEmail: 'support@etopup.test',
    promoBannerActive: false,
    promoBannerFr: '',
    promoBannerEs: '',
    loyaltyCashbackPercent: 1,
    loyaltyRedeemPtsPerUnit: 100,
    referralBonusUsd: 0.1,
    referralMinOrderUsd: 10,
    referralWindowDays: 7,
    loyaltyEarnPerUsd: 1,
    loyaltyRedeemPtsPerUsd: 100,
    loyaltyRedeemPtsPerDop: 100,
    loyaltyRedeemPtsPerHtg: 100,
    referralBonusPts: 10,
    autoFulfillHexz: true,
    pricingPercentMargin: 11,
    pricingFixedMarginUsd: 0,
    pricingRoundingMode: 'half_dollar',
    pricingRegionRules: [],
    lastHexzSyncAtIso: '2026-12-06T01:00:00.000Z',
    lastSyncTotalProducts: 2540,
    lastSyncTopupCount: 1100,
    lastSyncGiftCardCount: 1440,
    updatedAtIso: '2026-12-06T02:00:00.000Z',
    ...overrides,
  };
}

function makeItem(overrides: Partial<PublicCatalogItem> = {}): PublicCatalogItem {
  return {
    id: 'pub-psn-10',
    category: 'gift_cards',
    brand: 'PlayStation',
    productName: 'PlayStation Store $10 US',
    badgeEmoji: '🎮',
    logoUrl: '',
    faceValue: 10,
    currency: 'USD',
    faceCurrency: 'USD',
    region: 'US',
    hexzProductId: 'hx-psn-10',
    hexzFamilyId: 'fam-psn',
    hexzSection: 'gift_card',
    hexzType: 'gift_card',
    priceUsd: 11.5,
    priceDop: 780,
    priceHtg: 1715,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: true,
    isNew: false,
    inStock: true,
    availableStock: 12,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: false,
    targetFields: [],
    targetSchema: [],
    targetFieldLabelFr: '',
    targetFieldLabelEs: '',
    acceptsGiftMessage: false,
    descriptionFr: 'Carte cadeau PlayStation US',
    descriptionEs: 'Tarjeta PlayStation US',
    instructionsFr: 'Code instantané',
    instructionsEs: 'Código instantáneo',
    minQuantity: 1,
    maxQuantity: 5,
    ...overrides,
  };
}

function makePromo(overrides: Partial<PromoCode> = {}): PromoCode {
  return {
    id: 'PROMO10',
    code: 'PROMO10',
    discountType: 'percent',
    discountValue: 10,
    currency: 'ALL',
    minOrderAmount: 5,
    maxUses: 100,
    usedCount: 2,
    active: true,
    expiresAtIso: '',
    ...overrides,
  };
}

test('buildCatalogVersionKey stays stable across general storeSettings edits and changes only on HEXZ catalog sync', () => {
  const base = makeSettings();
  const updatedBannerOnly = makeSettings({
    whatsappNumber: '+50999999999',
    promoBannerActive: true,
    updatedAtIso: '2026-12-06T09:00:00.000Z',
  });
  const afterHexzSync = makeSettings({
    lastHexzSyncAtIso: '2026-12-06T10:00:00.000Z',
    lastSyncTotalProducts: 2545,
  });

  assert.equal(buildCatalogVersionKey(base), buildCatalogVersionKey(updatedBannerOnly));
  assert.notEqual(
    buildDepositMethodsVersionKey(base),
    buildDepositMethodsVersionKey(updatedBannerOnly)
  );
  assert.notEqual(buildCatalogVersionKey(base), buildCatalogVersionKey(afterHexzSync));
});

test('isCatalogPriceUnconfirmed enforces unconfirmed status until live server verification completes', () => {
  assert.equal(
    isCatalogPriceUnconfirmed({ fromCache: true, isOnline: true, serverVerifiedForItem: false }),
    true
  );
  assert.equal(
    isCatalogPriceUnconfirmed({ fromCache: false, isOnline: false, serverVerifiedForItem: false }),
    true
  );
  assert.equal(
    isCatalogPriceUnconfirmed({ fromCache: true, isOnline: true, serverVerifiedForItem: true }),
    false
  );
});

test('buildDeterministicOrderId creates distinct stable IDs per attempt key for double-click/idempotency safety', () => {
  const k1 = generateCheckoutIdempotencyKey();
  const k2 = generateCheckoutIdempotencyKey();
  assert.ok(k1.length >= 8);
  assert.notEqual(k1, k2);

  const id1a = buildDeterministicOrderId('uid-1234567890', k1);
  const id1b = buildDeterministicOrderId('uid-1234567890', k1);
  const id2 = buildDeterministicOrderId('uid-1234567890', k2);
  assert.equal(id1a, id1b);
  assert.notEqual(id1a, id2);
});

test('validateServerOrderTransactionInputs passes valid order and computes promo & loyalty accurately', () => {
  const res = validateServerOrderTransactionInputs({
    serverItem: makeItem(),
    serverWalletExists: true,
    serverWalletBalance: 50,
    serverSettings: makeSettings(),
    serverPromo: makePromo(),
    requestedPromoCode: 'PROMO10',
    saleCurrency: 'USD',
    quantity: 2,
    expectedUnitPrice: 11.5,
    expectedTotalAmount: 20.7,
    accountStatus: 'ACTIF',
  });

  assert.equal(res.serverUnitPrice, 11.5);
  assert.equal(res.serverDiscountAmount, 2.3);
  assert.equal(res.serverTotalAmount, 20.7);
  assert.equal(res.serverBalanceBefore, 50);
  assert.equal(res.serverBalanceAfter, 29.3);
  assert.ok(res.loyaltyPointsEarned > 0);
});

test('validateServerOrderTransactionInputs rejects stale cache price, insufficient balance, stock, promo, and suspended account', () => {
  assert.throws(
    () =>
      validateServerOrderTransactionInputs({
        serverItem: makeItem({ priceUsd: 13 }),
        serverWalletExists: true,
        serverWalletBalance: 100,
        serverSettings: makeSettings(),
        serverPromo: null,
        requestedPromoCode: null,
        saleCurrency: 'USD',
        quantity: 1,
        expectedUnitPrice: 11.5,
        accountStatus: 'ACTIF',
      }),
    (err: unknown) => err instanceof CheckoutValidationError && err.code === 'PRICE_CHANGED'
  );

  assert.throws(
    () =>
      validateServerOrderTransactionInputs({
        serverItem: makeItem(),
        serverWalletExists: true,
        serverWalletBalance: 5,
        serverSettings: makeSettings(),
        serverPromo: null,
        requestedPromoCode: null,
        saleCurrency: 'USD',
        quantity: 1,
        expectedUnitPrice: 11.5,
        accountStatus: 'ACTIF',
      }),
    (err: unknown) => err instanceof CheckoutValidationError && err.code === 'INSUFFICIENT_BALANCE'
  );

  assert.throws(
    () =>
      validateServerOrderTransactionInputs({
        serverItem: makeItem({ availableStock: 1 }),
        serverWalletExists: true,
        serverWalletBalance: 100,
        serverSettings: makeSettings(),
        serverPromo: null,
        requestedPromoCode: null,
        saleCurrency: 'USD',
        quantity: 2,
        expectedUnitPrice: 11.5,
        accountStatus: 'ACTIF',
      }),
    (err: unknown) => err instanceof CheckoutValidationError && err.code === 'STOCK_INSUFFICIENT'
  );

  assert.throws(
    () =>
      validateServerOrderTransactionInputs({
        serverItem: makeItem(),
        serverWalletExists: true,
        serverWalletBalance: 100,
        serverSettings: makeSettings(),
        serverPromo: makePromo({ active: false }),
        requestedPromoCode: 'PROMO10',
        saleCurrency: 'USD',
        quantity: 1,
        expectedUnitPrice: 11.5,
        accountStatus: 'ACTIF',
      }),
    (err: unknown) => err instanceof CheckoutValidationError && err.code === 'PROMO_INVALID'
  );

  assert.throws(
    () =>
      validateServerOrderTransactionInputs({
        serverItem: makeItem(),
        serverWalletExists: true,
        serverWalletBalance: 100,
        serverSettings: makeSettings(),
        serverPromo: null,
        requestedPromoCode: null,
        saleCurrency: 'USD',
        quantity: 1,
        expectedUnitPrice: 11.5,
        accountStatus: 'SUSPENDU',
      }),
    (err: unknown) => err instanceof CheckoutValidationError && err.code === 'ACCOUNT_SUSPENDED'
  );
});

test('getFirestoreQuotaHealth & active listener registry track thresholds and detachment cleanly', () => {
  resetFirestoreMetrics(true);
  const releaseA = registerActiveFirestoreListener('clientProfile');
  const releaseB = registerActiveFirestoreListener('clientWallets');
  assert.deepEqual(getFirestoreMetricsSnapshot().activeListeners.sort(), [
    'clientProfile',
    'clientWallets',
  ]);

  releaseA();
  assert.deepEqual(getFirestoreMetricsSnapshot().activeListeners, ['clientWallets']);
  releaseB();
  assert.deepEqual(getFirestoreMetricsSnapshot().activeListeners, []);

  assert.equal(
    getFirestoreQuotaHealth({
      dailyReads: 5000,
      sessionQuotaErrors: 0,
      dailyCacheSavedReads: 15000,
    }).level,
    'ok'
  );
  assert.equal(
    getFirestoreQuotaHealth({
      dailyReads: 36000,
      sessionQuotaErrors: 0,
      dailyCacheSavedReads: 0,
    }).level,
    'warning'
  );
  assert.equal(
    getFirestoreQuotaHealth({
      dailyReads: 46000,
      sessionQuotaErrors: 0,
      dailyCacheSavedReads: 0,
    }).level,
    'critical'
  );
  assert.equal(
    getFirestoreQuotaHealth({
      dailyReads: FREE_TIER_DAILY_READ_LIMIT,
      sessionQuotaErrors: 0,
      dailyCacheSavedReads: 0,
    }).level,
    'exceeded'
  );
});
