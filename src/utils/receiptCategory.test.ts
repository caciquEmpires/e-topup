import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClientOrder, PublicCatalogItem } from '../types/client';
import type { HexzLikesOrder, HexzOrderDetail } from './hexzApi';
import { buildEmailShareContent, buildWhatsappSummary } from './orderMath';
import {
  buildClientOrderReceiptData,
  buildSavedOrderFromHexzLikesOrder,
  buildSavedOrderFromHexzOrder,
  mapHexzStatusToPaymentStatus,
  resolveReceiptCategory,
  resolveReceiptCategoryLabel,
} from './receiptCategory';
import type { GiftCardOrderForm } from '../types/receipt';

function makePublicItem(overrides: Partial<PublicCatalogItem> = {}): PublicCatalogItem {
  return {
    id: 'cat-1',
    category: 'topup_game',
    brand: 'Free Fire',
    productName: 'Free Fire 100 + 10 Diamants',
    badgeEmoji: '🎮',
    logoUrl: '',
    faceValue: 100,
    currency: 'USD',
    faceCurrency: 'USD',
    region: 'SAC (Latin America)',
    hexzProductId: 'hx-ff-100',
    hexzFamilyId: 'fam-ff',
    hexzSection: 'recharge',
    hexzType: 'recharge',
    priceUsd: 1.2,
    priceDop: 78,
    priceHtg: 170,
    promoPriceUsd: null,
    promoPriceDop: null,
    promoPriceHtg: null,
    isPromo: false,
    isPopular: true,
    isNew: false,
    inStock: true,
    availableStock: 10,
    published: true,
    customPriceOverride: false,
    hexzRemoved: false,
    requiresTarget: true,
    targetFields: ['player_id'],
    targetSchema: [{ key: 'player_id', label: 'ID Joueur', type: 'text' }],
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

test('resolveReceiptCategory covers all 6 storefront categories and edge cases', () => {
  assert.deepEqual(resolveReceiptCategory({ brand: '', productName: '' }), {
    categoryId: null,
    label: 'Boutique E-TOPUP',
    isEmpty: true,
  });

  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'Free Fire', productName: '100 + 10 diamants' }),
    'Topup Game'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'Netflix', productName: 'Netflix $15 US' }),
    'Gift Cards'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'Binance', productName: 'Binance Gift Card 50 USDT' }),
    'Gift Cards'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'Digicel', productName: 'Recharge 500 HTG' }),
    'Topup Mobile'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'USDT', productName: 'USDT TRC20 Transfert' }),
    'Topup Crypto'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'Meru Card', productName: 'Recharge Carte Virtuelle 25 USD' }),
    'Topup Money'
  );
  assert.equal(
    resolveReceiptCategoryLabel({ brand: 'EDH', productName: 'Paiement Facture Electricité' }),
    'Topup Bill'
  );

  // Explicit mobile product stored under generic fallback gift_cards resolves to Topup Mobile
  assert.equal(
    resolveReceiptCategoryLabel({
      category: 'gift_cards',
      brand: 'Digicel',
      productName: 'Digicel Minutes 250 HTG',
    }),
    'Topup Mobile'
  );

  // Catalog match resolves category accurately
  const catalog = [makePublicItem()];
  assert.equal(
    resolveReceiptCategoryLabel({
      catalogItemId: 'cat-1',
      brand: 'Free Fire',
      productName: 'Free Fire 100 + 10 Diamants',
      catalog,
    }),
    'Topup Game'
  );
});

test('buildClientOrderReceiptData maps statuses, promo discount, and player target fields', () => {
  const order: ClientOrder = {
    id: 'clord-99',
    ownerUid: 'u-1',
    receiptNumber: 'ETP-CL-261205-9991',
    clientEmail: 'client@example.com',
    clientName: 'Marie Paul',
    catalogItemId: 'cat-1',
    category: 'topup_game',
    brand: 'Free Fire',
    productName: 'Free Fire 100 + 10 Diamants',
    region: 'SAC (Latin America)',
    hexzProductId: 'hx-ff-100',
    quantity: 2,
    unitPrice: 1.5,
    promoCode: 'FF10',
    discountAmount: 0.3,
    totalAmount: 2.7,
    saleCurrency: 'USD',
    paymentMethod: 'WALLET',
    paymentStatus: 'PAYE',
    fulfillmentStatus: 'LIVRE',
    hexzOrderId: 'hx-1',
    hexzReferenceCode: 'HXD-1001',
    giftCardCode: '',
    deliveredCodes: [],
    targetPayloadJson: JSON.stringify({ player_id: '123456789' }),
    giftMessage: 'Bon jeu',
    fulfillmentError: '',
    loyaltyPointsEarned: 27,
    refundStatus: 'AUCUN',
    refundReason: '',
    createdAtIso: '2026-12-05T10:15:00.000Z',
    updatedAtIso: '2026-12-05T10:16:00.000Z',
  };

  const mapped = buildClientOrderReceiptData(order);
  assert.equal(mapped.categoryLabel, 'Topup Game');
  assert.equal(mapped.form.paymentStatus, 'PAYÉ');
  assert.equal(mapped.discountAmount, 0.3);
  assert.equal(mapped.promoCode, 'FF10');
  assert.match(mapped.form.note, /ID Joueur : 123456789/);
  assert.match(mapped.form.note, /Code promo appliqué : FF10/);

  const refunded = buildClientOrderReceiptData({ ...order, paymentStatus: 'REMBOURSE' });
  assert.equal(refunded.form.paymentStatus, 'REMBOURSÉ');

  const cancelled = buildClientOrderReceiptData({ ...order, paymentStatus: 'ANNULE' });
  assert.equal(cancelled.form.paymentStatus, 'ANNULÉ');
});

test('buildSavedOrderFromHexzOrder & Likes enforce firestore.rules bounds and accurate status', () => {
  assert.equal(mapHexzStatusToPaymentStatus('completed'), 'PAYÉ');
  assert.equal(mapHexzStatusToPaymentStatus('processing'), 'EN ATTENTE');
  assert.equal(mapHexzStatusToPaymentStatus('queued'), 'EN ATTENTE');
  assert.equal(mapHexzStatusToPaymentStatus('cancelled'), 'ANNULÉ');
  assert.equal(mapHexzStatusToPaymentStatus('failed'), 'ANNULÉ');
  assert.equal(mapHexzStatusToPaymentStatus('refunded'), 'REMBOURSÉ');

  const hexzOrder: HexzOrderDetail = {
    id: 'hx-ord-77',
    referenceCode: 'HXD-20261205-0077',
    status: 'completed',
    totalAmount: 0.9,
    currency: 'USD',
    origin: 'api',
    note: 'A'.repeat(180),
    onFailure: 'retry',
    createdAt: '2026-12-05T11:00:00.000Z',
    completedAt: '2026-12-05T11:01:00.000Z',
    sandbox: true,
    codes: ['PIN-AAAA-BBBB-CCCC'],
    codesPermissionMissing: false,
    waitingForStock: false,
    queued: false,
    delayed: false,
    statusReasonMessage: null,
    actionRequired: null,
    items: [
      {
        id: 'line-1',
        productId: 'hx-ff-100',
        productName: 'Free Fire 100 + 10 Diamants',
        region: 'SAC',
        stockRegion: 'SAC',
        quantity: 1,
        deliveredQuantity: 1,
        remainingQuantity: 0,
        deliveredCount: 1,
        unitPrice: 0.9,
        totalPrice: 0.9,
        status: 'completed',
        playerName: 'ProPlayer',
        giftMessage: null,
        waitingForStock: false,
        queued: false,
        queuePosition: null,
        codes: ['PIN-AAAA-BBBB-CCCC'],
        failureMessage: null,
      },
    ],
  };

  const saved = buildSavedOrderFromHexzOrder(hexzOrder, { section: 'recharge' });
  assert.equal(saved.id, 'hxord-HXD-20261205-0077');
  assert.equal(saved.category, 'topup_game');
  assert.equal(saved.paymentStatus, 'PAYÉ');
  assert.ok(saved.customerName.length >= 1 && saved.customerName.length <= 120);
  assert.ok(saved.receiptNumber.length >= 3 && saved.receiptNumber.length <= 64);
  assert.ok(saved.note.length <= 500);
  assert.ok(saved.giftCardCode.length <= 140);

  const likesOrder: HexzLikesOrder = {
    id: 'lks-12',
    referenceCode: 'HXL-20261205-0012',
    status: 'processing',
    playerId: '987654321',
    region: 'SAC',
    quantity: 500,
    deliveredQuantity: 0,
    remainingQuantity: 500,
    progressPercent: 0,
    pricePer100: '0.08',
    totalAmount: 0.4,
    chargedAmount: 0.4,
    refundedAmount: null,
    currency: 'USD',
    waiting: null,
    nextAttemptAt: null,
    sandbox: false,
    createdAt: '2026-12-05T11:05:00.000Z',
    failureCode: null,
  };

  const savedLikes = buildSavedOrderFromHexzLikesOrder(likesOrder);
  assert.equal(savedLikes.category, 'topup_game');
  assert.equal(savedLikes.paymentStatus, 'EN ATTENTE');
  assert.equal(savedLikes.brand, 'Free Fire');
});

test('share formatters include dynamic category label and promo discount', () => {
  const form: GiftCardOrderForm = {
    receiptNumber: 'ETP-GC-261205-1234',
    customerName: 'Paul',
    customerWhatsapp: '+509 3111-2233',
    customerEmail: 'paul@example.com',
    customerOrderId: 'CMD-1',
    catalogItemId: '',
    isManualProduct: true,
    category: 'topup_mobile',
    brand: 'Digicel',
    productName: 'Recharge 500 HTG',
    faceValue: '500',
    currency: 'HTG',
    region: 'Haiti',
    quantity: 1,
    giftCardCode: '',
    supplierPurchasePrice: '',
    unitSellingPrice: '5.00',
    extraFees: '0',
    saleCurrency: 'USD',
    paymentMethod: 'MonCash',
    paymentStatus: 'PAYÉ',
    paymentReference: 'MC-11',
    note: '',
    supplierOrderRef: '',
    supplierOrderDate: '',
    receiptOptions: {
      showSupplierRef: false,
      showRegionNotice: true,
      showWhatsappContact: true,
      showUnitBreakdown: true,
      showGiftCardCode: false,
      customFooterNote: 'Merci',
    },
  };

  const wa = buildWhatsappSummary(form, '05/12/2026', 'Topup Mobile', 1);
  assert.match(wa, /E-TOPUP — REÇU ÉLECTRONIQUE : Topup Mobile/);
  assert.match(wa, /Catégorie : Topup Mobile/);
  assert.match(wa, /Remise promo : -1[.,]00 USD/);
  assert.match(wa, /\*TOTAL : 4[.,]00 USD\*/);

  const email = buildEmailShareContent(form, '05/12/2026', '', 'Topup Mobile', 1);
  assert.match(email.subject, /ETP-GC-261205-1234/);
  assert.match(email.body, /Reçu électronique : Topup Mobile/);
});
