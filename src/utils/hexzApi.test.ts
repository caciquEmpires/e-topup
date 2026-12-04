import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { INITIAL_SUPPLIER_CATALOG } from '../data/initialCatalog';
import {
  buildHexzAuthHeaders,
  buildHexzSignedHeaders,
  parseHexzApiKey,
} from './hexzServerCrypto';
import { DEFAULT_STORE_SETTINGS } from '../data/clientDefaults';
import {
  buildHexzCatalogDiffPlan,
  buildHexzPublicDocId,
  classifyHexzSection,
  extractFaceCurrencyFromName,
  extractFaceValueFromName,
  formatHexzRegionLabel,
  getHexzProductBadge,
  groupHexzCatalogByPlatform,
  inferBrandFromHexzProduct,
  mapHexzLikesOrderToScanExtraction,
  mapHexzOrderToScanExtraction,
  mergeHexzCatalogIntoStore,
  normalizeHexzCatalogItems,
  normalizeHexzLikesOptions,
  normalizeHexzLikesOrder,
  normalizeHexzOrder,
  normalizeHexzPlayerValidation,
  validateHexzCreateLikesInput,
  validateHexzCreateOrderInput,
  validateHexzPlayerInput,
} from './hexzApi';

test('parseHexzApiKey extracts keyId and 43-char secret containing underscores and hyphens', () => {
  const sampleSecret = 'QU73XUbvrXw4oiUa2oaPC1OGYWeg5g_4aTVQd5B-PVY';
  assert.equal(sampleSecret.length, 43);
  const fullKey = `hxd_test_esbab2tvvaxd_${sampleSecret}`;

  const parsed = parseHexzApiKey(fullKey);
  assert.equal(parsed.isSandbox, true);
  assert.equal(parsed.canSign, true);
  assert.equal(parsed.keyId, 'hxd_test_esbab2tvvaxd');
  assert.equal(parsed.secret, sampleSecret);
});

test('parseHexzApiKey identifies live keys and preserves Bearer fallback on non-standard format', () => {
  const liveSecret = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
  assert.equal(liveSecret.length, 43);
  const parsedLive = parseHexzApiKey(`hxd_live_prod999_${liveSecret}`);
  assert.equal(parsedLive.isSandbox, false);
  assert.equal(parsedLive.canSign, true);
  assert.equal(parsedLive.keyId, 'hxd_live_prod999');

  const fallback = parseHexzApiKey('hxd_test_custom_short');
  assert.equal(fallback.isSandbox, true);
  assert.equal(fallback.canSign, false);
  const headers = buildHexzAuthHeaders({
    rawKey: 'hxd_test_custom_short',
    method: 'GET',
    pathWithQuery: '/api/v1/ping',
  });
  assert.equal(headers.Authorization, 'Bearer hxd_test_custom_short');
});

test('buildHexzSignedHeaders matches HEXZ HMAC-SHA256 specification', () => {
  const secret = '1234567890123456789012345678901234567890123';
  const rawBody = JSON.stringify({ items: [{ catalog_item_id: 'abc', quantity: 1 }] });
  const headers = buildHexzSignedHeaders({
    keyId: 'hxd_test_abc123',
    secret,
    method: 'POST',
    pathWithQuery: '/api/v1/orders',
    rawBody,
    timestamp: '1700000000',
    nonce: 'nonce1234567890abcdef',
    idempotencyKey: 'etp-order-12345',
  });

  const expectedBodySha = createHash('sha256').update(rawBody).digest('hex');
  const expectedBase = `1700000000\nnonce1234567890abcdef\nPOST\n/api/v1/orders\n${expectedBodySha}`;
  const expectedSig = createHmac('sha256', secret).update(expectedBase).digest('hex');

  assert.equal(headers['X-Hexz-Key'], 'hxd_test_abc123');
  assert.equal(headers['X-Hexz-Timestamp'], '1700000000');
  assert.equal(headers['X-Hexz-Nonce'], 'nonce1234567890abcdef');
  assert.equal(headers['X-Hexz-Signature'], expectedSig);
  assert.equal(headers['Idempotency-Key'], 'etp-order-12345');
  assert.equal(headers['Content-Type'], 'application/json');
});

test('brand, region, and face value extraction work for HEXZ catalog items', () => {
  assert.equal(inferBrandFromHexzProduct('Disney Plus', 'Disney 10 USD'), 'Disney+');
  assert.equal(inferBrandFromHexzProduct('Netflix', 'Netflix $15'), 'Netflix');
  assert.equal(inferBrandFromHexzProduct('Free Fire', 'Free Fire 110 Diamantes'), 'Free Fire');

  assert.equal(formatHexzRegionLabel('US'), 'US (Estados Unidos)');
  assert.equal(formatHexzRegionLabel('LATAM'), 'LATAM');

  assert.equal(extractFaceValueFromName('Netflix $15'), 15);
  assert.equal(extractFaceValueFromName('Disney 10 USD'), 10);
  assert.equal(extractFaceValueFromName('1 Month Game Pass Ultimate'), null);
});

test('normalizeHexzCatalogItems preserves stock_by_region and accepts_gift_message, and groupHexzCatalogByPlatform summarizes platforms', () => {
  const products = normalizeHexzCatalogItems([
    {
      product_id: 'ff-100',
      sku: 'FF-LATAM-100',
      name: 'Free Fire 100 Diamantes',
      family_id: 'free-fire',
      family_name: 'Free Fire',
      region: 'LATAM',
      section: 'recharge',
      price: '0.6278',
      currency: 'USD',
      requires_target: true,
      target_fields: ['player_id'],
      accepts_gift_message: false,
      in_stock: true,
      logo_url: 'https://distribution.hexzrecargas.com/logos/freefire.webp',
    },
    {
      product_id: 'ff-evo',
      sku: 'FF-EVO-BOX',
      name: 'Free Fire Caja EVO',
      family_id: 'free-fire',
      family_name: 'Free Fire',
      region: 'LATAM',
      section: 'evo',
      price: '0.5500',
      currency: 'USD',
      requires_target: true,
      target_fields: ['player_id'],
      accepts_gift_message: true,
      max_quantity: 500,
      in_stock: true,
      available_stock: 50,
      stock_by_region: {
        LATAM: { product_id: 'ff-evo', available_stock: 50, in_stock: true },
        US: { product_id: 'ff-evo-us', available_stock: 0, in_stock: false },
      },
    },
  ]);

  assert.equal(products.length, 2);
  assert.equal(products[1].acceptsGiftMessage, true);
  assert.equal(products[1].stockByRegion?.LATAM.availableStock, 50);

  const platforms = groupHexzCatalogByPlatform(products);
  assert.equal(platforms.length, 1);
  assert.equal(platforms[0].familyName, 'Free Fire');
  assert.equal(platforms[0].optionCount, 2);
  assert.equal(platforms[0].minPriceString, '0.5500');
  assert.deepEqual(platforms[0].sections, ['recharge', 'evo']);
});

test('mergeHexzCatalogIntoStore updates matching prices and adds new items when enabled', () => {
  const products = normalizeHexzCatalogItems([
    {
      product_id: 'prod-netflix-15',
      sku: 'NF-US-15',
      name: 'Netflix $15',
      family_id: 'netflix',
      family_name: 'Netflix',
      region: 'US',
      section: 'gift_card',
      price: '14.5000',
      currency: 'USD',
      in_stock: true,
    },
    {
      product_id: 'prod-roblox-25',
      sku: 'RBX-US-25',
      name: 'Roblox 25 USD',
      family_id: 'roblox',
      family_name: 'Roblox',
      region: 'US',
      section: 'gift_card',
      price: '24.1000',
      currency: 'USD',
      in_stock: true,
      available_stock: 15,
    },
  ]);

  const merged = mergeHexzCatalogIntoStore(INITIAL_SUPPLIER_CATALOG, products, {
    addMissingProducts: true,
  });

  assert.equal(merged.updatedCount, 1);
  assert.equal(merged.addedCount, 1);
  const netflix = merged.nextCatalog.find((i) => i.id === 'netflix-15-us');
  assert.equal(netflix?.supplierPurchasePrice, 14.5);
  assert.equal(netflix?.sellingPrice, 16.5);
});

test('normalizeHexzOrder and mapHexzOrderToScanExtraction map HEXZ order, actionRequired, & codes cleanly', () => {
  const order = normalizeHexzOrder(
    {
      order: {
        id: 'ord-hexz-1',
        reference_code: 'HXD-20261202-ABCD1234',
        status: 'completed',
        sandbox: true,
        total_amount: '14.7612',
        currency: 'USD',
        on_failure: 'retry',
        created_at: '2026-12-02T14:30:00.000Z',
        items: [
          {
            id: 'line-1',
            product_id: 'p-1',
            product_name: 'Netflix $15',
            region: 'US',
            quantity: 1,
            delivered_count: 1,
            unit_price: '14.7612',
            status: 'completed',
          },
        ],
      },
    },
    {
      order: {
        order_id: 'ord-hexz-1',
        items: [{ id: 'line-1', codes: ['TEST-9988-7766-5544'] }],
      },
    }
  );

  assert.ok(order);
  assert.equal(order.onFailure, 'retry');
  assert.deepEqual(order.codes, ['TEST-9988-7766-5544']);

  const extracted = mapHexzOrderToScanExtraction(order);
  assert.equal(extracted.brand, 'Netflix');
  assert.equal(extracted.giftCardCode, 'TEST-9988-7766-5544');
});

test('player validation and Free Fire likes normalization/validation work strictly', () => {
  const playerValid = normalizeHexzPlayerValidation({
    success: true,
    status: 'valid',
    product_id: 'ff-100',
    player: { name: 'Sandbox Player', region: 'SAC' },
  });
  assert.equal(playerValid?.status, 'valid');
  assert.equal(playerValid?.playerName, 'Sandbox Player');

  const validInput = validateHexzPlayerInput({
    productId: 'ff-100',
    targetPayload: { player_id: ' 123456789 ' },
  });
  assert.equal(validInput.ok, true);

  const opts = normalizeHexzLikesOptions({
    available: true,
    price_per_100: '0.1200',
    currency: 'USD',
    min_quantity: 200,
    max_quantity: 50000,
    step: 100,
    daily_estimate: { min: 50, max: 200 },
    regions: [{ code: 'SAC', name: 'Latin America (SAC)' }],
  });
  assert.equal(opts?.available, true);
  assert.equal(opts?.pricePer100Number, 0.12);

  const likesOrder = normalizeHexzLikesOrder({
    likes_order: {
      id: 'lk-1',
      reference_code: 'HXL-20261202-1234',
      status: 'in_progress',
      sandbox: true,
      player_id: '123456789',
      region: 'SAC',
      quantity: 1000,
      delivered_quantity: 200,
      remaining_quantity: 800,
      progress_percent: 20,
      total_amount: '1.2000',
      currency: 'USD',
    },
  });
  assert.equal(likesOrder?.referenceCode, 'HXL-20261202-1234');
  const receipt = mapHexzLikesOrderToScanExtraction(likesOrder!);
  assert.equal(receipt.brand, 'Free Fire');
  assert.equal(receipt.supplierPurchasePrice, 1.2);

  const badLikes = validateHexzCreateLikesInput({
    playerId: '12345',
    region: 'SAC',
    quantity: 150,
    idempotencyKey: 'etp-likes-1234',
  });
  assert.equal(badLikes.ok, false);
});

test('validateHexzCreateOrderInput validates giftMessage and onFailure strictly', () => {
  const valid = validateHexzCreateOrderInput({
    catalogItemId: 'prod-1',
    quantity: 2,
    idempotencyKey: 'etp-order-20261202-a',
    targetPayload: { player_id: ' 123456789 ' },
    giftMessage: 'Bon anniversaire!',
    onFailure: 'refund',
    note: 'Client test',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.giftMessage, 'Bon anniversaire!');
    assert.equal(valid.data.onFailure, 'refund');
  }

  const badPolicy = validateHexzCreateOrderInput({
    catalogItemId: 'prod-1',
    quantity: 1,
    idempotencyKey: 'etp-order-20261202-b',
    onFailure: 'ignore',
  });
  assert.equal(badPolicy.ok, false);
});

test('getHexzProductBadge returns clean emojis for platforms, products, and sections', () => {
  assert.equal(getHexzProductBadge({ familyName: 'Free Fire', section: 'recharge' }).emoji, '🔥');
  assert.equal(
    getHexzProductBadge({ familyName: 'Free Fire', productName: 'Free Fire 100 Diamantes', section: 'recharge' }).emoji,
    '💎'
  );
  assert.equal(
    getHexzProductBadge({ familyName: 'Free Fire', productName: 'Free Fire Caja EVO', section: 'evo' }).emoji,
    '🎁'
  );
  assert.equal(
    getHexzProductBadge({ familyName: 'Blood Strike', section: 'recharge' }).emoji,
    '🎯'
  );
  assert.equal(getHexzProductBadge({ familyName: 'Mobile Legends' }).emoji, '⚔️');
  assert.equal(getHexzProductBadge({ familyName: 'Genshin Impact' }).emoji, '✨');
  assert.equal(getHexzProductBadge({ familyName: 'Roblox' }).emoji, '🧱');
  assert.equal(getHexzProductBadge({ familyName: 'Netflix', section: 'gift_card' }).emoji, '🎬');
  assert.equal(getHexzProductBadge({ familyName: 'A-Cash', section: 'pin' }).emoji, '🔑');
  assert.equal(getHexzProductBadge({ familyName: 'Unknown Brand', section: 'gift_card' }).emoji, '💳');
});

test('classifyHexzSection strictly separates TOPUP GAME sections from gift_card and extracts face currency', () => {
  assert.equal(classifyHexzSection('recharge').category, 'topup_game');
  assert.equal(classifyHexzSection('evo').category, 'topup_game');
  assert.equal(classifyHexzSection('pass').category, 'topup_game');
  assert.equal(classifyHexzSection('pin').category, 'topup_game');
  assert.equal(classifyHexzSection('gift_card').category, 'gift_cards');
  assert.equal(classifyHexzSection('GIFT_CARD').category, 'gift_cards');

  assert.equal(extractFaceCurrencyFromName('PlayStation 20 USD', 'USD'), 'USD');
  assert.equal(extractFaceCurrencyFromName('Steam €25 EUR', 'USD'), 'EUR');
  assert.equal(extractFaceCurrencyFromName('iTunes 50 BRL', 'USD'), 'BRL');
});

test('buildHexzCatalogDiffPlan separates categories, preserves variants & customPriceOverride, and soft-deactivates removed items', () => {
  const hexzProducts = normalizeHexzCatalogItems([
    {
      product_id: 'ff-100-latam',
      sku: 'FF-LATAM-100',
      name: 'Free Fire 100 Diamantes',
      family_id: 'free-fire',
      family_name: 'Free Fire',
      region: 'LATAM',
      section: 'recharge',
      price: '0.7000',
      currency: 'USD',
      requires_target: true,
      target_fields: ['player_id'],
      in_stock: true,
    },
    {
      product_id: 'psn-10-us',
      sku: 'PSN-US-10',
      name: 'PlayStation 10 USD',
      family_id: 'playstation',
      family_name: 'PlayStation',
      region: 'US',
      section: 'gift_card',
      price: '9.2000',
      currency: 'USD',
      in_stock: true,
    },
    {
      product_id: 'psn-20-eu',
      sku: 'PSN-EU-20',
      name: 'PlayStation 20 EUR',
      family_id: 'playstation',
      family_name: 'PlayStation',
      region: 'EU',
      section: 'gift_card',
      price: '20.1000',
      currency: 'USD',
      in_stock: true,
    },
  ]);

  const existingCustomId = buildHexzPublicDocId('psn-10-us');
  const removedOldId = buildHexzPublicDocId('old-xbox-5');

  const plan = buildHexzCatalogDiffPlan({
    hexzProducts,
    existingPublicItems: [
      {
        id: existingCustomId,
        category: 'gift_cards',
        brand: 'PlayStation',
        productName: 'PlayStation 10 USD',
        badgeEmoji: '🎮',
        logoUrl: '',
        faceValue: 10,
        currency: 'USD',
        faceCurrency: 'USD',
        region: 'US (Estados Unidos)',
        hexzProductId: 'psn-10-us',
        hexzFamilyId: 'playstation',
        hexzSection: 'gift_card',
        hexzType: 'gift_card',
        priceUsd: 12.5,
        priceDop: 850,
        priceHtg: 1862,
        promoPriceUsd: null,
        promoPriceDop: null,
        promoPriceHtg: null,
        isPromo: false,
        isPopular: true,
        isNew: false,
        inStock: true,
        availableStock: null,
        published: true,
        customPriceOverride: true,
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
      },
      {
        id: removedOldId,
        category: 'gift_cards',
        brand: 'Xbox',
        productName: 'Old Xbox 5 USD',
        badgeEmoji: '🎁',
        logoUrl: '',
        faceValue: 5,
        currency: 'USD',
        faceCurrency: 'USD',
        region: 'US (Estados Unidos)',
        hexzProductId: 'old-xbox-5',
        hexzFamilyId: 'xbox',
        hexzSection: 'gift_card',
        hexzType: 'gift_card',
        priceUsd: 6,
        priceDop: 408,
        priceHtg: 894,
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
      },
    ],
    existingAdminItems: [],
    existingPlatforms: [],
    settings: DEFAULT_STORE_SETTINGS,
    nowIso: '2026-12-03T10:00:00.000Z',
  });

  assert.equal(plan.stats.totalFetched, 3);
  assert.equal(plan.stats.topupCount, 1);
  assert.equal(plan.stats.giftCardCount, 2);
  assert.equal(plan.stats.deactivatedCount, 1);

  const psnUs = plan.publicUpserts.find((p) => p.hexzProductId === 'psn-10-us');
  const psnEu = plan.publicUpserts.find((p) => p.hexzProductId === 'psn-20-eu');
  const ffLatam = plan.publicUpserts.find((p) => p.hexzProductId === 'ff-100-latam');

  // Strict category separation: PlayStation gift_card must stay in gift_cards, Free Fire in topup_game
  assert.equal(psnUs?.category, 'gift_cards');
  assert.equal(psnEu?.category, 'gift_cards');
  assert.equal(psnEu?.faceCurrency, 'EUR');
  assert.equal(ffLatam?.category, 'topup_game');

  // Manual price override preserved
  assert.equal(psnUs?.priceUsd, 12.5);
  assert.equal(psnUs?.customPriceOverride, true);
  assert.equal(psnUs?.isPopular, true);

  // Removed item soft-deactivated (not deleted)
  assert.equal(plan.publicDeactivations[0].hexzRemoved, true);
  assert.equal(plan.publicDeactivations[0].published, false);
  assert.equal(plan.publicDeactivations[0].inStock, false);

  // Wholesale price isolated strictly in adminUpserts (never on publicUpserts)
  const adminPsn = plan.adminUpserts.find((a) => a.hexzProductId === 'psn-10-us');
  assert.equal(adminPsn?.supplierPriceUsd, 9.2);
  assert.equal('supplierPriceUsd' in (psnUs as object), false);
});
