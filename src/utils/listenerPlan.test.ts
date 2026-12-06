import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_TABLE_PAGE_SIZE,
  computeNextListenerLatches,
  createEmptyListenerLatches,
  HOME_SHOWCASE_LIMIT,
  mergeCatalogItems,
  mergePublicPlatformsProgressive,
  OFFER_LIST_PAGE_SIZE,
  PLATFORM_GRID_PAGE_SIZE,
} from './listenerPlan';
import {
  clearAllStorefrontIdbCaches,
  isStorefrontCacheEntryFresh,
  readDepositMethodsIdbCache,
  readHomeShowcaseIdbCache,
  readPlatformOffersIdbCache,
  readPublicPlatformsIdbCache,
  writeDepositMethodsIdbCache,
  writeHomeShowcaseIdbCache,
  writePlatformOffersIdbCache,
  writePublicPlatformsIdbCache,
} from './storefrontCacheDb';
import { derivePlatformsFromCatalogItems } from '../data/clientDefaults';
import type { DepositMethod, PublicCatalogItem, PublicPlatform } from '../types/client';

function makeItem(id: string, overrides: Partial<PublicCatalogItem> = {}): PublicCatalogItem {
  return {
    id,
    category: 'topup_game',
    brand: 'Free Fire',
    productName: '100 Diamonds',
    badgeEmoji: '🎮',
    logoUrl: '',
    faceValue: 100,
    currency: 'USD',
    faceCurrency: 'USD',
    region: 'LATAM',
    hexzProductId: `hx-${id}`,
    hexzFamilyId: 'free-fire',
    hexzSection: 'recharge',
    hexzType: 'recharge',
    priceUsd: 1.5,
    priceDop: 102,
    priceHtg: 225,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: true,
    isNew: false,
    inStock: true,
    availableStock: 20,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: true,
    targetFields: ['player_id'],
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
    ...overrides,
  };
}

test('Phase 2 page size constants match expected caps', () => {
  assert.equal(HOME_SHOWCASE_LIMIT, 16);
  assert.equal(PLATFORM_GRID_PAGE_SIZE, 24);
  assert.equal(OFFER_LIST_PAGE_SIZE, 24);
  assert.equal(ADMIN_TABLE_PAGE_SIZE, 50);
});

test('computeNextListenerLatches lazy-loads client tabs and preserves latches across Admin <-> Client toggles', () => {
  let state = createEmptyListenerLatches(null);

  // Logged out -> all false
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: null,
    isAdmin: false,
    renderAdminShell: false,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'home',
  });
  assert.equal(state.clientCore, false);
  assert.equal(state.clientWalletData, false);

  // Client Home -> only clientCore
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: false,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'home',
  });
  assert.equal(state.clientCore, true);
  assert.equal(state.clientShopPlatforms, false);
  assert.equal(state.clientWalletData, false);
  assert.equal(state.clientOrdersData, false);
  assert.equal(state.clientAccountData, false);
  assert.equal(state.walletCards, false);

  // Client opens Boutique -> clientShopPlatforms latched
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: false,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'shop',
  });
  assert.equal(state.clientShopPlatforms, true);
  assert.equal(state.clientWalletData, false);

  // Client opens Wallet -> wallet data + walletCards latched
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: false,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'wallet',
  });
  assert.equal(state.clientWalletData, true);
  assert.equal(state.walletCards, true);

  // Admin toggles from Client -> Admin (on 'order'): Client latches MUST remain true (no teardown!)
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: true,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'wallet',
  });
  assert.equal(state.merchantCatalog, true);
  assert.equal(state.merchantOrders, true);
  assert.equal(state.walletCards, true);
  assert.equal(state.adminOpsCatalog, false);
  assert.equal(state.adminOpsDeposits, false);
  assert.equal(state.adminOpsOrders, false);
  assert.equal(state.adminOpsPromos, false);
  assert.equal(state.adminOpsClients, false);
  assert.equal(state.clientCore, true);
  assert.equal(state.clientWalletData, true);
  assert.equal(state.clientShopPlatforms, true);

  // Admin opens Storefront -> Deposits sub-tab
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: true,
    adminActiveView: 'storefront',
    adminOpsSubTab: 'deposits',
    clientActiveTab: 'wallet',
  });
  assert.equal(state.adminOpsCatalog, true);
  assert.equal(state.adminOpsDeposits, true);
  assert.equal(state.adminOpsOrders, false);
  assert.equal(state.adminOpsClients, false);

  // Admin toggles back to Client -> Admin latches remain intact
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: 'admin-1',
    isAdmin: true,
    renderAdminShell: false,
    adminActiveView: 'storefront',
    adminOpsSubTab: 'deposits',
    clientActiveTab: 'home',
  });
  assert.equal(state.adminOpsDeposits, true);
  assert.equal(state.merchantOrders, true);
  assert.equal(state.clientCore, true);

  // Sign out resets everything cleanly
  state = computeNextListenerLatches(state, {
    authReady: true,
    uid: null,
    isAdmin: false,
    renderAdminShell: false,
    adminActiveView: 'order',
    adminOpsSubTab: 'catalog',
    clientActiveTab: 'home',
  });
  assert.equal(state.uid, null);
  assert.equal(state.clientCore, false);
  assert.equal(state.adminOpsDeposits, false);
  assert.equal(state.merchantOrders, false);
});

test('mergeCatalogItems deduplicates progressive chunks and preserves updates', () => {
  const initial = [makeItem('a', { priceUsd: 1 }), makeItem('b', { priceUsd: 2 })];
  const incoming = [makeItem('b', { priceUsd: 2.5 }), makeItem('c', { priceUsd: 5 })];
  const merged = mergeCatalogItems(initial, incoming);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((i) => i.id === 'b')?.priceUsd, 2.5);
  assert.equal(merged.find((i) => i.id === 'c')?.priceUsd, 5);
});

test('mergePublicPlatformsProgressive preserves full Firestore platforms when only Home 16 items are loaded', () => {
  const homeSlice = [makeItem('ff-1', { brand: 'Free Fire', hexzFamilyId: 'free-fire' })];
  const firestorePlatforms: PublicPlatform[] = [
    {
      id: 'topup_game--free-fire',
      category: 'topup_game',
      familyId: 'free-fire',
      brand: 'Free Fire',
      logoUrl: 'https://cdn.example.com/ff.png',
      badgeEmoji: '🎮',
      regions: ['LATAM', 'BR', 'GLOBAL'],
      sections: ['recharge', 'pass'],
      faceCurrencies: ['USD'],
      productCount: 18,
      inStockCount: 18,
      minPriceUsd: 0.99,
      minPriceDop: 68,
      minPriceHtg: 150,
      published: true,
    },
    {
      id: 'gift_cards--playstation',
      category: 'gift_cards',
      familyId: 'playstation',
      brand: 'PlayStation',
      logoUrl: 'https://cdn.example.com/psn.png',
      badgeEmoji: '🎁',
      regions: ['US', 'BR'],
      sections: ['gift_card'],
      faceCurrencies: ['USD', 'BRL'],
      productCount: 24,
      inStockCount: 24,
      minPriceUsd: 5,
      minPriceDop: 340,
      minPriceHtg: 745,
      published: true,
    },
  ];

  const merged = mergePublicPlatformsProgressive(
    homeSlice,
    firestorePlatforms,
    derivePlatformsFromCatalogItems
  );

  assert.equal(merged.length, 2);
  const ff = merged.find((p) => p.id === 'topup_game--free-fire');
  const psn = merged.find((p) => p.id === 'gift_cards--playstation');
  assert.ok(ff);
  assert.ok(psn);
  // Must NOT overwrite 18 with 1 from Home slice!
  assert.equal(ff.productCount, 18);
  assert.equal(ff.logoUrl, 'https://cdn.example.com/ff.png');
  // Unloaded platform must still be kept in Boutique Level 1
  assert.equal(psn.productCount, 24);
});

test('Phase 2 granular IndexedDB caches store and read Home, Platforms, DepositMethods, and PlatformOffers independently', async () => {
  await clearAllStorefrontIdbCaches();

  const sampleItems = Array.from({ length: HOME_SHOWCASE_LIMIT }, (_, i) =>
    makeItem(`home-${i}`)
  );
  await writeHomeShowcaseIdbCache({
    versionKey: 'v1',
    cachedAtMs: Date.now(),
    items: sampleItems,
  });
  const home = await readHomeShowcaseIdbCache();
  assert.ok(home);
  assert.equal(home.items.length, 16);
  assert.equal(isStorefrontCacheEntryFresh(home, 'v1'), true);

  const samplePlatforms: PublicPlatform[] = [
    {
      id: 'gift_cards--netflix',
      category: 'gift_cards',
      familyId: 'netflix',
      brand: 'Netflix',
      logoUrl: '',
      badgeEmoji: '🎁',
      regions: ['US'],
      sections: ['gift_card'],
      faceCurrencies: ['USD'],
      productCount: 6,
      inStockCount: 6,
      minPriceUsd: 15,
      minPriceDop: 1020,
      minPriceHtg: 2235,
      published: true,
    },
  ];
  await writePublicPlatformsIdbCache(false, {
    versionKey: 'v1',
    cachedAtMs: Date.now(),
    platforms: samplePlatforms,
  });
  const plats = await readPublicPlatformsIdbCache(false);
  assert.ok(plats);
  assert.equal(plats.platforms.length, 1);
  assert.equal(isStorefrontCacheEntryFresh(plats, 'v1'), true);
  assert.equal(await readPublicPlatformsIdbCache(true), null);

  const depMethods: DepositMethod[] = [
    {
      id: 'moncash-htg',
      code: 'moncash',
      nameFr: 'MonCash (HTG)',
      nameEs: 'MonCash (HTG)',
      kind: 'manual',
      currency: 'HTG',
      minAmount: 250,
      maxAmount: 250000,
      feePercent: 0,
      feeFixed: 0,
      instructionsFr: 'Test',
      instructionsEs: 'Test',
      accountLabel: 'Compte',
      accountValue: '1234',
      active: true,
      isConfigured: true,
      visibleInClient: true,
      sortOrder: 1,
    },
  ];
  await writeDepositMethodsIdbCache(false, {
    versionKey: 'v1',
    cachedAtMs: Date.now(),
    depositMethods: depMethods,
  });
  const methods = await readDepositMethodsIdbCache(false);
  assert.ok(methods);
  assert.equal(methods.depositMethods.length, 1);
  assert.equal(isStorefrontCacheEntryFresh(methods, 'v1'), true);

  await writePlatformOffersIdbCache({
    versionKey: 'v1',
    cachedAtMs: Date.now(),
    platformKey: 'gift_cards--netflix',
    items: [makeItem('nflx-1', { category: 'gift_cards', brand: 'Netflix' })],
  });
  const platOffers = await readPlatformOffersIdbCache('gift_cards--netflix');
  assert.ok(platOffers);
  assert.equal(platOffers.items.length, 1);
  assert.equal(await readPlatformOffersIdbCache('topup_game--free-fire'), null);

  await clearAllStorefrontIdbCaches();
});
