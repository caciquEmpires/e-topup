import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmailShareContent,
  buildWhatsappSummary,
  computeCatalogMargin,
  computeOrderTotals,
  computePvuBreakdown,
  computePvuForCurrency,
  parseOptionalNumber,
  validateOrderForm,
} from './orderMath';
import type { GiftCardOrderForm } from '../types/receipt';

function makeSampleForm(overrides: Partial<GiftCardOrderForm> = {}): GiftCardOrderForm {
  return {
    receiptNumber: 'ETP-GC-261202-4420',
    customerName: 'Jean Marc',
    customerWhatsapp: '+509 3712-4490',
    customerEmail: 'jean@example.com',
    customerOrderId: 'CMD-901',
    catalogItemId: 'netflix-15-us',
    isManualProduct: false,
    brand: 'Netflix',
    productName: 'Netflix $15',
    faceValue: '15',
    currency: 'USD',
    region: 'US (Estados Unidos)',
    quantity: 1,
    giftCardCode: 'NAA3NEPPGGT3S58W',
    supplierPurchasePrice: '14.7612',
    unitSellingPrice: '16.50',
    extraFees: '0',
    saleCurrency: 'USD',
    paymentMethod: 'MonCash',
    paymentStatus: 'PAYÉ',
    paymentReference: 'MC-88921',
    note: 'Livraison rapide',
    supplierOrderRef: 'HX-4410',
    supplierOrderDate: '01/12/2026, 22:36',
    receiptOptions: {
      showSupplierRef: true,
      showRegionNotice: true,
      showWhatsappContact: true,
      showUnitBreakdown: true,
      showGiftCardCode: true,
      customFooterNote: 'Merci pour votre confiance',
    },
    ...overrides,
  };
}

test('parseOptionalNumber handles French decimals and empty values', () => {
  assert.equal(parseOptionalNumber('9,7282'), 9.7282);
  assert.equal(parseOptionalNumber('12.50'), 12.5);
  assert.equal(parseOptionalNumber(''), null);
  assert.equal(parseOptionalNumber('-5'), null);
});

test('computePvuBreakdown matches exact Netflix $15 formula across USD, DOP, HTG', () => {
  const pvu = computePvuBreakdown(14.7612);
  assert.equal(pvu.usd, 16.5);
  assert.equal(pvu.dop, 1122);
  assert.equal(pvu.htg, 2460);

  assert.equal(computePvuForCurrency(14.7612, 'USD'), 16.5);
  assert.equal(computePvuForCurrency(14.7612, 'DOP'), 1122);
  assert.equal(computePvuForCurrency(14.7612, 'HTG'), 2460);
  assert.equal(computePvuForCurrency(null, 'DOP'), null);
});

test('computeOrderTotals calculates subtotal, total, and margin accurately in USD and DOP', () => {
  const totalsUsd = computeOrderTotals({
    quantity: 2,
    unitSellingPrice: '12.50',
    extraFees: '1.00',
    supplierPurchasePrice: '9.7282',
    saleCurrency: 'USD',
  });

  assert.equal(totalsUsd.subtotal, 25);
  assert.equal(totalsUsd.totalAmount, 26);
  assert.equal(totalsUsd.supplierTotalCost, 19.46);
  assert.equal(totalsUsd.grossMargin, 5.54);
  assert.equal(totalsUsd.marginPercent, 28.47);

  const totalsDop = computeOrderTotals({
    quantity: 1,
    unitSellingPrice: '1122',
    extraFees: '0',
    supplierPurchasePrice: '14.7612',
    saleCurrency: 'DOP',
  });
  assert.equal(totalsDop.totalAmount, 1122);
  assert.ok(totalsDop.grossMargin !== null && totalsDop.grossMargin > 0);
});

test('computeOrderTotals leaves margin null when supplier price is missing', () => {
  const totals = computeOrderTotals({
    quantity: 1,
    unitSellingPrice: '20',
    extraFees: '0',
    supplierPurchasePrice: '',
  });
  assert.equal(totals.totalAmount, 20);
  assert.equal(totals.grossMargin, null);
  assert.equal(totals.marginPercent, null);
});

test('computeCatalogMargin never fabricates margin if sellingPrice is null', () => {
  const res = computeCatalogMargin(4.864, null);
  assert.equal(res.margin, null);
  assert.equal(res.marginPercent, null);

  const res2 = computeCatalogMargin(4.864, 6.5);
  assert.equal(res2.margin, 1.636);
  assert.equal(res2.marginPercent, 33.63);
});

test('validateOrderForm rejects missing required fields', () => {
  const emptyForm = makeSampleForm({
    customerName: '',
    brand: '',
    productName: '',
    region: '',
    unitSellingPrice: '',
  });

  const errors = validateOrderForm(emptyForm);
  assert.ok(errors.length >= 5);
});

test('buildWhatsappSummary and buildEmailShareContent include gift card code and claim link', () => {
  const form = makeSampleForm();
  const summary = buildWhatsappSummary(form, '01/12/2026');
  assert.match(summary, /E-TOPUP — REÇU ÉLECTRONIQUE/);
  assert.match(summary, /ETP-GC-261202-4420/);
  assert.match(summary, /NAA3NEPPGGT3S58W/);
  assert.match(summary, /Netflix \$15/);

  const email = buildEmailShareContent(
    form,
    '01/12/2026',
    'https://etopup.app/?wallet_claim=abc'
  );
  assert.match(email.subject, /ETP-GC-261202-4420/);
  assert.match(email.body, /NAA3NEPPGGT3S58W/);
  assert.match(email.body, /wallet_claim=abc/);
  assert.match(email.mailtoHref, /^mailto:jean%40example\.com\?subject=/);
});
