import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CheckoutValidationError,
  FREE_TIER_DAILY_READ_LIMIT,
  FREE_TIER_DAILY_WRITE_LIMIT,
  buildCatalogVersionKey,
  buildDepositMethodsVersionKey,
  buildDeterministicOrderId,
  estimateCatalogMaintenanceWrites,
  evaluateDailyCatalogMaintenanceGuard,
  findOrdersEligibleForAutoRecovery,
  findStaleUndeliveredPaidOrders,
  createCheckoutAttempt,
  generateCheckoutIdempotencyKey,
  getFirestoreQuotaHealth,
  getPacificDateKey,
  isCatalogPriceUnconfirmed,
  isClientOrderRetryEligible,
  selectPublishedPlatformsForIndex,
  shouldRetryCheckoutFulfillment,
  validateServerOrderTransactionInputs,
} from './checkoutSecurity';
import type { PublicPlatform } from '../types/client';
import {
  getFirestoreMetricsSnapshot,
  registerActiveFirestoreListener,
  resetFirestoreMetrics,
} from './firestoreMetrics';
import type { ClientOrder, PromoCode, PublicCatalogItem, StoreSettings } from '../types/client';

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

function makeOrder(overrides: Partial<ClientOrder> = {}): ClientOrder {
  return {
    id: 'ord-u1-k1',
    ownerUid: 'u1',
    receiptNumber: 'ETP-261206-1001',
    clientEmail: 'client@test.local',
    clientName: 'Client Test',
    catalogItemId: 'pub-psn-10',
    category: 'gift_cards',
    brand: 'PlayStation',
    productName: 'PlayStation Store $10 US',
    region: 'US',
    hexzProductId: 'hx-psn-10',
    quantity: 1,
    unitPrice: 11.5,
    promoCode: '',
    discountAmount: 0,
    totalAmount: 11.5,
    saleCurrency: 'USD',
    paymentMethod: 'WALLET',
    paymentStatus: 'PAYE',
    fulfillmentStatus: 'EN_COURS',
    hexzOrderId: '',
    hexzReferenceCode: '',
    giftCardCode: '',
    deliveredCodes: [],
    targetPayloadJson: '',
    giftMessage: '',
    fulfillmentError: '',
    loyaltyPointsEarned: 11,
    refundStatus: 'AUCUN',
    refundReason: '',
    createdAtIso: '2026-12-06T03:00:00.000Z',
    updatedAtIso: '2026-12-06T03:00:00.000Z',
    ...overrides,
  };
}

test('checkout retries only the original pending product without refund or provider order', () => {
  const initial = { hexzProductId: 'hx-psn-10', autoFulfillHexz: true };
  assert.equal(shouldRetryCheckoutFulfillment({ ...initial, alreadyExists: false }), false);
  assert.equal(shouldRetryCheckoutFulfillment({ ...initial, alreadyExists: true }), false);
  const retry = {
    ...initial, alreadyExists: true, existingHexzOrderId: '', existingRefundStatus: 'AUCUN',
    existingFulfillmentStatus: 'EN_COURS', existingHexzProductId: initial.hexzProductId,
  };
  assert.equal(shouldRetryCheckoutFulfillment(retry), true);
  const created = { ...retry, alreadyExists: false };
  assert.equal(shouldRetryCheckoutFulfillment(created), true);
  assert.equal(shouldRetryCheckoutFulfillment({ ...created, existingFulfillmentStatus: 'EN_ATTENTE' }), false);
  assert.equal(shouldRetryCheckoutFulfillment({ ...created, existingHexzProductId: 'changed' }), false);
  assert.equal(shouldRetryCheckoutFulfillment({ ...retry, existingFulfillmentStatus: 'EN_ATTENTE' }), true);
  for (const change of [
    { existingHexzOrderId: 'hz-ord-999' }, { autoFulfillHexz: false },
    { existingRefundStatus: 'DEMANDE' }, { existingRefundStatus: 'APPROUVE' },
    { existingFulfillmentStatus: 'LIVRE' }, { existingFulfillmentStatus: 'ECHEC' },
    { existingHexzProductId: '' }, { existingHexzProductId: 'other' },
  ]) assert.equal(shouldRetryCheckoutFulfillment({ ...retry, ...change }), false);
});

test('findOrdersEligibleForAutoRecovery & isClientOrderRetryEligible select only auto-HEXZ PAYE orders missing hexzOrderId and exclude manual delivery', () => {
  const settings = makeSettings({ autoFulfillHexz: true });
  const catalog = [
    makeItem(),
    makeItem({ id: 'manual-only', hexzProductId: '' }),
  ];
  const orders = [
    makeOrder({ id: 'o-recover', fulfillmentStatus: 'EN_COURS', hexzOrderId: '' }),
    makeOrder({
      id: 'o-waiting-auto',
      fulfillmentStatus: 'EN_ATTENTE',
      hexzOrderId: '',
      hexzProductId: 'hx-psn-10',
    }),
    makeOrder({
      id: 'o-waiting-manual',
      fulfillmentStatus: 'EN_ATTENTE',
      catalogItemId: 'manual-only',
      hexzProductId: '',
      hexzOrderId: '',
    }),
    makeOrder({
      id: 'o-inprogress-manual',
      fulfillmentStatus: 'EN_COURS',
      catalogItemId: 'manual-only',
      hexzProductId: '',
      hexzOrderId: '',
    }),
    makeOrder({
      id: 'o-already-sent',
      fulfillmentStatus: 'EN_COURS',
      hexzOrderId: 'hz-123',
    }),
    makeOrder({
      id: 'o-delivered',
      fulfillmentStatus: 'LIVRE',
      hexzOrderId: 'hz-124',
    }),
    makeOrder({
      id: 'o-refunded',
      paymentStatus: 'REMBOURSE',
      fulfillmentStatus: 'EN_COURS',
      hexzOrderId: '',
    }),
  ];

  const eligible = findOrdersEligibleForAutoRecovery(orders, catalog, settings);
  assert.deepEqual(
    eligible.map((o) => o.id),
    ['o-recover', 'o-waiting-auto']
  );
  assert.equal(isClientOrderRetryEligible(orders[2], catalog, settings), false);
  assert.equal(isClientOrderRetryEligible(orders[3], catalog, settings), false);
  assert.deepEqual(
    findOrdersEligibleForAutoRecovery(orders, catalog, makeSettings({ autoFulfillHexz: false })),
    []
  );
});

test('findStaleUndeliveredPaidOrders flags paid non-refunded orders undelivered for more than 5 minutes', () => {
  const nowMs = Date.parse('2026-12-06T03:10:00.000Z');
  const orders = [
    makeOrder({
      id: 'fresh-2m',
      createdAtIso: '2026-12-06T03:08:00.000Z',
      fulfillmentStatus: 'EN_COURS',
    }),
    makeOrder({
      id: 'stale-8m',
      createdAtIso: '2026-12-06T03:02:00.000Z',
      fulfillmentStatus: 'EN_COURS',
    }),
    makeOrder({
      id: 'stale-20m-fail',
      createdAtIso: '2026-12-06T02:50:00.000Z',
      fulfillmentStatus: 'ECHEC',
    }),
    makeOrder({
      id: 'stale-but-delivered',
      createdAtIso: '2026-12-06T02:00:00.000Z',
      fulfillmentStatus: 'LIVRE',
    }),
    makeOrder({
      id: 'stale-but-refunded',
      createdAtIso: '2026-12-06T02:00:00.000Z',
      paymentStatus: 'REMBOURSE',
      fulfillmentStatus: 'ECHEC',
    }),
  ];

  const alerts = findStaleUndeliveredPaidOrders(orders, nowMs);
  assert.deepEqual(
    alerts.map((a) => ({ id: a.order.id, ageMinutes: a.ageMinutes })),
    [
      { id: 'stale-20m-fail', ageMinutes: 20 },
      { id: 'stale-8m', ageMinutes: 8 },
    ]
  );
});

test('evaluateDailyCatalogMaintenanceGuard blocks duplicate same-day full HEXZ sync and global reprice and estimates writes', () => {
  const estSync = estimateCatalogMaintenanceWrites({
    kind: 'full_hexz_sync',
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(estSync, 19407);

  const estReprice = estimateCatalogMaintenanceWrites({
    kind: 'global_reprice',
    catalogCount: 9590,
    nonCustomCatalogCount: 9000,
    platformCount: 225,
  });
  assert.equal(estReprice, 9227);

  // First sync allowed on new Pacific day (2026-12-06T08:05Z = 00:05 PST vs 2026-12-06T07:30Z = 23:30 PST Dec 5)
  assert.equal(getPacificDateKey('2026-12-06T07:30:00.000Z'), '2026-12-05');
  assert.equal(getPacificDateKey('2026-12-06T08:05:00.000Z'), '2026-12-06');

  const firstSync = evaluateDailyCatalogMaintenanceGuard({
    kind: 'full_hexz_sync',
    todayKey: getPacificDateKey('2026-12-06T08:05:00.000Z'),
    record: null,
    lastHexzSyncAtIso: '2026-12-06T07:30:00.000Z',
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(firstSync.allowed, true);
  assert.equal(firstSync.alreadyRanToday, false);
  assert.equal(firstSync.dailyWriteLimit, FREE_TIER_DAILY_WRITE_LIMIT);

  // Second sync same Pacific day (detected via storeSettings.lastHexzSyncAtIso alone, even with record: null) blocked
  const secondSyncFromSettings = evaluateDailyCatalogMaintenanceGuard({
    kind: 'full_hexz_sync',
    todayKey: getPacificDateKey('2026-12-06T16:00:00.000Z'),
    record: null,
    lastHexzSyncAtIso: '2026-12-06T08:30:00.000Z',
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(secondSyncFromSettings.allowed, false);
  assert.equal(secondSyncFromSettings.alreadyRanToday, true);
  assert.ok(secondSyncFromSettings.reason?.includes('Pacifique'));

  // Reprice on same Pacific day after server-recorded sync warns about cumulative writes even without localStorage record
  const firstRepriceSameDay = evaluateDailyCatalogMaintenanceGuard({
    kind: 'global_reprice',
    todayKey: getPacificDateKey('2026-12-06T16:00:00.000Z'),
    record: null,
    lastHexzSyncAtIso: '2026-12-06T08:30:00.000Z',
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(firstRepriceSameDay.allowed, true);
  assert.equal(firstRepriceSameDay.exceedsDailyWriteBudget, true);
  assert.ok(firstRepriceSameDay.projectedDailyWrites > FREE_TIER_DAILY_WRITE_LIMIT);
  assert.ok(firstRepriceSameDay.reason);

  const secondRepriceSameDay = evaluateDailyCatalogMaintenanceGuard({
    kind: 'global_reprice',
    todayKey: '2026-12-06',
    record: {
      dateKey: '2026-12-06',
      fullHexzSyncCount: 1,
      globalRepriceCount: 1,
      estimatedWritesToday: 29224,
    },
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(secondRepriceSameDay.allowed, false);
  assert.equal(secondRepriceSameDay.alreadyRanToday, true);

  // Next Pacific day resets guard cleanly
  const nextDayReprice = evaluateDailyCatalogMaintenanceGuard({
    kind: 'global_reprice',
    todayKey: '2026-12-07',
    record: {
      dateKey: '2026-12-06',
      fullHexzSyncCount: 1,
      globalRepriceCount: 1,
      estimatedWritesToday: 29224,
    },
    catalogCount: 9590,
    platformCount: 225,
  });
  assert.equal(nextDayReprice.allowed, true);
  assert.equal(nextDayReprice.alreadyRanToday, false);
});

test('selectPublishedPlatformsForIndex keeps only published non-empty platforms and counts accurately up to 500', () => {
  const makePlat = (id: string, overrides: Partial<PublicPlatform> = {}): PublicPlatform => ({
    id,
    category: 'gift_cards',
    familyId: id,
    brand: id.toUpperCase(),
    logoUrl: '',
    badgeEmoji: '🎁',
    regions: ['US'],
    sections: ['gift_card'],
    faceCurrencies: ['USD'],
    productCount: 5,
    inStockCount: 5,
    minPriceUsd: 5,
    minPriceDop: 340,
    minPriceHtg: 745,
    published: true,
    ...overrides,
  });

  const input: PublicPlatform[] = [
    makePlat('psn'),
    makePlat('xbox'),
    makePlat('psn'), // duplicate id
    makePlat('hidden', { published: false }),
    makePlat('empty', { productCount: 0, inStockCount: 0 }),
  ];

  const res = selectPublishedPlatformsForIndex(input);
  assert.equal(res.publishedCount, 2);
  assert.deepEqual(
    res.publishedPlatforms.map((p) => p.id),
    ['psn', 'xbox']
  );
  assert.equal(res.truncated, false);

  const many = Array.from({ length: 505 }, (_, i) => makePlat(`plat-${i}`));
  const capped = selectPublishedPlatformsForIndex(many);
  assert.equal(capped.publishedCount, 500);
  assert.equal(capped.truncated, true);
});


test('checkout rejects fractional quantities, unsafe balances and invalid price confirmations', () => {
  const input = {
    serverItem: makeItem(), serverWalletExists: true, serverWalletBalance: 50,
    serverSettings: makeSettings(), serverPromo: null, requestedPromoCode: null,
    saleCurrency: 'USD', quantity: 1, expectedUnitPrice: 11.5, expectedTotalAmount: 11.5,
    accountStatus: 'ACTIF',
  } as const;
  for (const quantity of [1.1, 1.5, NaN, Infinity, 501]) {
    assert.throws(() => validateServerOrderTransactionInputs({
      ...input, quantity, serverItem: makeItem({ maxQuantity: 999 }),
    }), { code: 'INVALID_QUANTITY' });
  }
  for (const serverWalletBalance of [50.005, NaN, Infinity, -1, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => validateServerOrderTransactionInputs({ ...input, serverWalletBalance }),
      { code: 'INVALID_BALANCE' });
  }
  for (const invalid of [NaN, Infinity, -1]) {
    for (const change of [{ expectedUnitPrice: invalid }, { expectedTotalAmount: invalid }]) {
      assert.throws(() => validateServerOrderTransactionInputs({ ...input, ...change }), { code: 'PRICE_CHANGED' });
    }
  }
  assert.equal(validateServerOrderTransactionInputs({ ...input, serverWalletBalance: 11.51 }).serverBalanceAfter, 0.01);
});

test('a pending checkout key stays local to the form, account and exact order',()=>{
  const attempt=createCheckoutAttempt();
  const input={currency:'USD',amount:10,target:{player:'demo'}};
  const first=attempt.keyFor('buyer',input);
  assert.equal(attempt.keyFor('buyer',structuredClone(input)),first);
  assert.notEqual(createCheckoutAttempt().keyFor('buyer',input),first);
  const second=attempt.keyFor('other',input);
  assert.notEqual(second,first);
  input.target.player='changed';
  const third=attempt.keyFor('other',input);
  assert.notEqual(third,second);
  input.amount=12;
  const fourth=attempt.keyFor('other',input);
  assert.notEqual(fourth,third);
  attempt.clear();
  assert.notEqual(attempt.keyFor('other',input),fourth);
});
