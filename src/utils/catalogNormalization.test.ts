import test from 'node:test';
import assert from 'node:assert/strict';
import type { PublicCatalogItem, PublicPlatform } from '../types/client';
import { derivePlatformsFromCatalogItems } from '../data/clientDefaults';
import { buildPlatformBucketKey } from './hexzApi';
import {
  formatCountWithUnit,
  normalizePublicCatalogItem,
  pickSmartShopCategory,
  reconcilePublicPlatformsFromCatalog,
  serializeTargetPayloadSafe,
} from './catalogNormalization';

function makeItem(overrides: Partial<PublicCatalogItem>): PublicCatalogItem {
  return {
    id: 'item-1',
    category: 'gift_cards',
    brand: 'Apple',
    productName: '$10 Gift Card',
    badgeEmoji: '🎁',
    logoUrl: '',
    faceValue: 10,
    currency: 'USD',
    faceCurrency: 'USD',
    region: 'US (Estados Unidos)',
    hexzProductId: '',
    hexzFamilyId: 'apple',
    hexzSection: 'gift_card',
    hexzType: 'gift_card',
    priceUsd: 11.5,
    priceDop: 790,
    priceHtg: 1750,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: false,
    isNew: false,
    inStock: true,
    availableStock: null,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: false,
    targetFields: [],
    targetSchema: [],
    targetFieldLabelFr: '',
    targetFieldLabelEs: '',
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

test('normalizePublicCatalogItem moves legacy non-HEXZ PlayStation/Xbox/Steam items from topup_game to gift_cards', () => {
  const stalePsn = makeItem({
    id: 'cat-psn-5',
    category: 'topup_game',
    brand: 'PlayStation',
    productName: '5 USD PSN',
    badgeEmoji: '🎮',
    hexzProductId: '',
    hexzFamilyId: '',
    hexzSection: 'recharge',
    hexzType: 'recharge',
  });
  const staleXbox = makeItem({
    id: 'cat-xbox-1',
    category: 'topup_game',
    brand: 'Xbox',
    productName: '1 USD Xbox',
    badgeEmoji: '🎮',
    hexzProductId: '',
    hexzFamilyId: '',
    hexzSection: 'pin',
    hexzType: 'pin',
  });
  const staleSteam = makeItem({
    id: 'cat-steam-20',
    category: 'topup_game',
    brand: 'Steam',
    productName: 'Wallet 20 USD',
    badgeEmoji: '🎮',
    hexzProductId: '',
    hexzFamilyId: '',
    hexzSection: 'pin',
    hexzType: 'pin',
  });

  const fixedPsn = normalizePublicCatalogItem(stalePsn);
  const fixedXbox = normalizePublicCatalogItem(staleXbox);
  const fixedSteam = normalizePublicCatalogItem(staleSteam);

  assert.equal(fixedPsn.category, 'gift_cards');
  assert.equal(fixedPsn.hexzSection, 'gift_card');
  assert.equal(fixedPsn.hexzFamilyId, 'playstation');

  assert.equal(fixedXbox.category, 'gift_cards');
  assert.equal(fixedXbox.hexzSection, 'gift_card');

  assert.equal(fixedSteam.category, 'gift_cards');
  assert.equal(fixedSteam.hexzSection, 'gift_card');
});

test('normalizePublicCatalogItem respects official HEXZ section for game pin vs gift_card', () => {
  const gamePinHexz = makeItem({
    id: 'hx-ff-pin',
    category: 'gift_cards',
    brand: 'Free Fire',
    productName: 'Free Fire 100 Diamonds PIN',
    hexzProductId: 'hx-prod-ff-1',
    hexzFamilyId: 'free-fire',
    hexzSection: 'pin',
    hexzType: 'pin',
  });
  const normalizedGamePin = normalizePublicCatalogItem(gamePinHexz);
  assert.equal(normalizedGamePin.category, 'topup_game');
  assert.equal(normalizedGamePin.hexzSection, 'pin');

  const giftCardHexz = makeItem({
    id: 'hx-psn-gc',
    category: 'topup_game',
    brand: 'PlayStation',
    productName: 'PSN $10 US',
    hexzProductId: 'hx-prod-psn-10',
    hexzFamilyId: 'playstation',
    hexzSection: 'gift_card',
    hexzType: 'gift_card',
  });
  const normalizedGift = normalizePublicCatalogItem(giftCardHexz);
  assert.equal(normalizedGift.category, 'gift_cards');
  assert.equal(normalizedGift.hexzSection, 'gift_card');
});

test('buildPlatformBucketKey stays canonical across case, punctuation, and missing familyId', () => {
  const k1 = buildPlatformBucketKey('gift_cards', 'Google Play', 'Google Play');
  const k2 = buildPlatformBucketKey('gift_cards', '', 'Google Play');
  const k3 = buildPlatformBucketKey('gift_cards', 'google-play', 'Google Play');
  assert.equal(k1, 'gift_cards--google-play');
  assert.equal(k2, 'gift_cards--google-play');
  assert.equal(k3, 'gift_cards--google-play');

  const kPlus = buildPlatformBucketKey('gift_cards', 'disney+', 'Disney+');
  const kPlusNoFam = buildPlatformBucketKey('gift_cards', '', 'Disney+');
  assert.equal(kPlus, 'gift_cards--disney');
  assert.equal(kPlusNoFam, 'gift_cards--disney');
});

test('reconcilePublicPlatformsFromCatalog drops stale topup_game gift card platforms and preserves logoUrl', () => {
  const normalizedCatalog = [
    makeItem({
      id: 'cat-psn-5',
      category: 'gift_cards',
      brand: 'PlayStation',
      hexzFamilyId: 'playstation',
      hexzSection: 'gift_card',
      logoUrl: '',
    }),
  ];

  const staleFirestorePlatforms: PublicPlatform[] = [
    {
      id: 'topup_game--playstation',
      category: 'topup_game',
      familyId: 'playstation',
      brand: 'PlayStation',
      logoUrl: 'https://cdn.example.com/psn-old.png',
      badgeEmoji: '🎮',
      regions: ['US'],
      sections: ['recharge'],
      faceCurrencies: ['USD'],
      productCount: 3,
      inStockCount: 3,
      minPriceUsd: 6.5,
      minPriceDop: 440,
      minPriceHtg: 970,
      published: true,
    },
    {
      id: 'gift_cards--playstation',
      category: 'gift_cards',
      familyId: 'playstation',
      brand: 'PlayStation',
      logoUrl: 'https://cdn.example.com/psn-gift.png',
      badgeEmoji: '🕹️',
      regions: ['US'],
      sections: ['gift_card'],
      faceCurrencies: ['USD'],
      productCount: 1,
      inStockCount: 1,
      minPriceUsd: 11.5,
      minPriceDop: 790,
      minPriceHtg: 1750,
      published: true,
    },
  ];

  const resolved = reconcilePublicPlatformsFromCatalog(
    normalizedCatalog,
    staleFirestorePlatforms,
    derivePlatformsFromCatalogItems
  );

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].category, 'gift_cards');
  assert.equal(resolved[0].id, 'gift_cards--playstation');
  assert.equal(resolved[0].logoUrl, 'https://cdn.example.com/psn-gift.png');
});

test('pickSmartShopCategory routes View-All and queries to populated category', () => {
  const giftOnlyCatalog = [
    makeItem({ id: 'g1', category: 'gift_cards', isPopular: true, isPromo: true, brand: 'Netflix' }),
  ];
  assert.equal(pickSmartShopCategory(giftOnlyCatalog, { filter: 'popular' }), 'gift_cards');
  assert.equal(pickSmartShopCategory(giftOnlyCatalog, { query: 'Netflix' }), 'gift_cards');
  assert.equal(
    pickSmartShopCategory(giftOnlyCatalog, { category: 'topup_game' }),
    'topup_game'
  );

  const mixedCatalog = [
    makeItem({
      id: 't1',
      category: 'topup_game',
      brand: 'Free Fire',
      isPopular: true,
      hexzSection: 'recharge',
    }),
    makeItem({ id: 'g1', category: 'gift_cards', isPopular: true, brand: 'Netflix' }),
    makeItem({ id: 'g2', category: 'gift_cards', isPopular: true, brand: 'Apple' }),
  ];
  assert.equal(pickSmartShopCategory(mixedCatalog, { filter: 'popular' }), 'topup_game');
  assert.equal(pickSmartShopCategory(mixedCatalog, { query: 'Apple' }), 'gift_cards');
  assert.equal(pickSmartShopCategory(mixedCatalog, { query: 'Free Fire' }), 'topup_game');
});

test('formatCountWithUnit handles singular and plural cleanly in FR and ES', () => {
  assert.equal(formatCountWithUnit(1, 'offer', 'fr'), '1 offre');
  assert.equal(formatCountWithUnit(2, 'offer', 'fr'), '2 offres');
  assert.equal(formatCountWithUnit(1, 'region', 'fr'), '1 région');
  assert.equal(formatCountWithUnit(3, 'region', 'fr'), '3 régions');

  assert.equal(formatCountWithUnit(1, 'offer', 'es'), '1 oferta');
  assert.equal(formatCountWithUnit(4, 'offer', 'es'), '4 ofertas');
  assert.equal(formatCountWithUnit(1, 'region', 'es'), '1 región');
  assert.equal(formatCountWithUnit(2, 'region', 'es'), '2 regiones');
});

test('serializeTargetPayloadSafe never exceeds maxLen and always outputs valid JSON', () => {
  assert.equal(serializeTargetPayloadSafe(undefined), '');
  assert.equal(serializeTargetPayloadSafe({}), '');

  const normal = serializeTargetPayloadSafe({ player_id: '12345678', server: 'LATAM' }, 400);
  assert.deepEqual(JSON.parse(normal), { player_id: '12345678', server: 'LATAM' });

  const huge = serializeTargetPayloadSafe(
    {
      player_id: 'A'.repeat(160),
      zone_id: 'B'.repeat(160),
      email: 'C'.repeat(160),
      extra: 'D'.repeat(160),
    },
    400
  );
  assert.ok(huge.length <= 400);
  const parsed = JSON.parse(huge);
  assert.equal(typeof parsed, 'object');
  assert.ok(Object.keys(parsed).length >= 1);
});
