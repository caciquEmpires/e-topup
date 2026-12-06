import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFirestoreMetricsSnapshot,
  recordFirestoreCacheHit,
  recordFirestoreCacheMiss,
  recordFirestoreDelete,
  recordFirestoreError,
  recordFirestoreRead,
  recordFirestoreWrite,
  resetFirestoreMetrics,
} from './firestoreMetrics';
import {
  clearAllStorefrontIdbCaches,
  getStorefrontIdbKey,
  isStorefrontCacheEntryFresh,
  readAdminHexzIdbCache,
  readStorefrontIdbCache,
  STOREFRONT_CACHE_TTL_MS,
  writeAdminHexzIdbCache,
  writeStorefrontIdbCache,
} from './storefrontCacheDb';
import type { AdminHexzItem, PublicCatalogItem, PublicPlatform } from '../types/client';

function makeSampleCatalogItem(idx: number): PublicCatalogItem {
  return {
    id: `pub-item-${idx}`,
    category: idx % 2 === 0 ? 'topup_game' : 'gift_cards',
    brand: `Brand ${(idx % 40) + 1}`,
    productName: `Sample Digital Product Pack #${idx} — Region Global Edition`,
    badgeEmoji: '🎮',
    logoUrl: '',
    faceValue: 10 + (idx % 100),
    currency: 'USD',
    faceCurrency: 'USD',
    region: 'GLOBAL',
    hexzProductId: `hexz-${idx}`,
    hexzFamilyId: `fam-${idx % 40}`,
    hexzSection: idx % 2 === 0 ? 'topup' : 'gift_card',
    hexzType: idx % 2 === 0 ? 'topup' : 'gift_card',
    priceUsd: 9.99,
    priceDop: 610,
    priceHtg: 1350,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: idx < 16,
    isNew: idx < 8,
    inStock: true,
    availableStock: 25,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: idx % 2 === 0,
    targetFields: idx % 2 === 0 ? ['playerId'] : [],
    targetSchema: [],
    targetFieldLabelFr: 'ID Joueur',
    targetFieldLabelEs: 'ID Jugador',
    acceptsGiftMessage: false,
    descriptionFr:
      'Description détaillée du produit numérique avec livraison instantanée et support multi-devises.',
    descriptionEs:
      'Descripción detallada del producto digital con entrega instantánea y soporte multidivisa.',
    instructionsFr: 'Entrez votre identifiant exact puis validez la commande.',
    instructionsEs: 'Ingrese su identificador exacto y confirme el pedido.',
    minQuantity: 1,
    maxQuantity: 10,
  };
}

function makeSamplePlatform(idx: number): PublicPlatform {
  return {
    id: `plat-${idx}`,
    category: idx % 2 === 0 ? 'topup_game' : 'gift_cards',
    familyId: `fam-${idx}`,
    brand: `Brand ${idx + 1}`,
    logoUrl: '',
    badgeEmoji: '🎮',
    regions: ['GLOBAL', 'US'],
    sections: ['topup'],
    faceCurrencies: ['USD'],
    productCount: 60,
    inStockCount: 60,
    minPriceUsd: 1.99,
    minPriceDop: 125,
    minPriceHtg: 270,
    published: true,
  };
}

test('firestoreMetrics tracks reads, writes, deletes, cache hits/misses, and quota errors', () => {
  resetFirestoreMetrics(true);
  recordFirestoreRead('publicCatalog', 2200, 'loadPublicStorefrontCached');
  recordFirestoreRead('publicPlatforms', 120, 'loadPublicStorefrontCached');
  recordFirestoreWrite('clientOrders', 2, 'createOrder');
  recordFirestoreDelete('promoCodes', 1, 'deletePromo');
  recordFirestoreCacheMiss('publicCatalog', 'loadPublicStorefrontCached');
  recordFirestoreCacheHit('publicCatalog', 2200, 'loadPublicStorefrontCached');
  recordFirestoreError('clientNotifications', true, 'subscribeClientNotifications');

  const snap = getFirestoreMetricsSnapshot();
  assert.equal(snap.sessionReads, 2320);
  assert.equal(snap.sessionWrites, 2);
  assert.equal(snap.sessionDeletes, 1);
  assert.equal(snap.sessionCacheHits, 1);
  assert.equal(snap.sessionCacheMisses, 1);
  assert.equal(snap.sessionCacheSavedReads, 2200);
  assert.equal(snap.sessionErrors, 1);
  assert.equal(snap.sessionQuotaErrors, 1);
  assert.equal(snap.byCollection.publicCatalog.reads, 2200);
  assert.equal(snap.byCollection.publicCatalog.cacheHits, 1);
  assert.equal(snap.byCollection.publicCatalog.cacheMisses, 1);
  assert.equal(snap.byCollection.clientNotifications.errors, 1);
});

test('isStorefrontCacheEntryFresh validates versionKey, forceRefresh, non-empty data, and TTL', () => {
  const now = 1_750_000_000_000;
  const entry = {
    versionKey: 'v1|sync1',
    cachedAtMs: now - 10_000,
    catalog: [makeSampleCatalogItem(1)],
  };

  assert.equal(isStorefrontCacheEntryFresh(entry, 'v1|sync1', false, now), true);
  assert.equal(isStorefrontCacheEntryFresh(entry, 'v1|sync1', true, now), false);
  assert.equal(isStorefrontCacheEntryFresh(entry, 'v2|sync2', false, now), false);
  assert.equal(
    isStorefrontCacheEntryFresh(entry, 'v1|sync1', false, now + STOREFRONT_CACHE_TTL_MS + 1),
    false
  );
  assert.equal(
    isStorefrontCacheEntryFresh(
      { versionKey: 'v1|sync1', cachedAtMs: now, catalog: [] },
      'v1|sync1',
      false,
      now
    ),
    false
  );
});

test('storefrontCacheDb isolates admin/client keys and persists large (>2 MB) catalog payloads without overflow', async () => {
  await clearAllStorefrontIdbCaches();
  assert.notEqual(getStorefrontIdbKey(false), getStorefrontIdbKey(true));

  const largeCatalog = Array.from({ length: 2500 }, (_, i) => makeSampleCatalogItem(i));
  const platforms = Array.from({ length: 40 }, (_, i) => makeSamplePlatform(i));
  const payloadBytes = JSON.stringify(largeCatalog).length;
  assert.ok(payloadBytes > 2_000_000, `Expected >2MB catalog payload, got ${payloadBytes}`);

  await writeStorefrontIdbCache(false, {
    versionKey: 'u1|s1',
    cachedAtMs: Date.now(),
    catalog: largeCatalog,
    platforms,
    depositMethods: [],
  });

  const clientRead = await readStorefrontIdbCache(false);
  const adminRead = await readStorefrontIdbCache(true);
  assert.ok(clientRead);
  assert.equal(clientRead.catalog.length, 2500);
  assert.equal(clientRead.platforms.length, 40);
  assert.equal(adminRead, null);

  const hexzItems: AdminHexzItem[] = [
    {
      id: 'h-1',
      publicItemId: 'pub-item-1',
      hexzProductId: 'hx-1',
      sku: 'SKU-1',
      category: 'topup_game',
      familyId: 'fam-1',
      familyName: 'Free Fire',
      productName: '100 Diamonds',
      region: 'GLOBAL',
      section: 'topup',
      hexzType: 'topup',
      supplierPriceUsd: 0.95,
      supplierCurrency: 'USD',
      availableStock: 50,
      inStock: true,
      hexzStatus: 'active',
      hexzRemoved: false,
      hexzUpdatedAt: '2026-12-01T00:00:00.000Z',
      priceUpdatedAt: '2026-12-01T00:00:00.000Z',
      lastSyncedAtIso: '2026-12-01T00:00:00.000Z',
    },
  ];
  await writeAdminHexzIdbCache({
    versionKey: 'sync-1',
    cachedAtMs: Date.now(),
    items: hexzItems,
  });

  const hexzRead = await readAdminHexzIdbCache();
  assert.ok(hexzRead);
  assert.equal(hexzRead.items.length, 1);

  await clearAllStorefrontIdbCaches();
  assert.equal(await readStorefrontIdbCache(false), null);
  assert.equal(await readAdminHexzIdbCache(), null);
});
