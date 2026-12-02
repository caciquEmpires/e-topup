import test from 'node:test';
import assert from 'node:assert/strict';
import type { GiftCardOrderForm } from '../types/receipt';
import { decodeWalletQrString, encodeWalletQrUrl } from './walletQr';

function createOrder(showGiftCardCode = true): GiftCardOrderForm {
  return {
    receiptNumber: 'ETP-GC-261202-9910',
    customerName: 'Marie Paul',
    customerWhatsapp: '+509 3344-5566',
    customerEmail: 'marie@example.com',
    customerOrderId: 'CMD-12',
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
    unitSellingPrice: '1122',
    extraFees: '0',
    saleCurrency: 'DOP',
    paymentMethod: 'MonCash',
    paymentStatus: 'PAYÉ',
    paymentReference: 'MC-101',
    note: '',
    supplierOrderRef: '',
    supplierOrderDate: '01/12/2026, 22:36',
    receiptOptions: {
      showSupplierRef: false,
      showRegionNotice: true,
      showWhatsappContact: true,
      showUnitBreakdown: true,
      showGiftCardCode,
      customFooterNote: '',
    },
  };
}

test('encodeWalletQrUrl and decodeWalletQrString round-trip gift card and activation code', () => {
  const url = encodeWalletQrUrl(createOrder(true), 'https://etopup.example.com');
  assert.ok(url.startsWith('https://etopup.example.com/?wallet_claim='));

  const decoded = decodeWalletQrString(url);
  assert.ok(decoded);
  assert.equal(decoded.receiptNumber, 'ETP-GC-261202-9910');
  assert.equal(decoded.brand, 'Netflix');
  assert.equal(decoded.productName, 'Netflix $15');
  assert.equal(decoded.faceValue, 15);
  assert.equal(decoded.giftCardCode, 'NAA3NEPPGGT3S58W');
});

test('encodeWalletQrUrl omits gift card code when showGiftCardCode is disabled', () => {
  const url = encodeWalletQrUrl(createOrder(false), 'https://etopup.example.com');
  const decoded = decodeWalletQrString(url);
  assert.ok(decoded);
  assert.equal(decoded.giftCardCode, '');
});

test('decodeWalletQrString rejects invalid or unrelated payloads', () => {
  assert.equal(decodeWalletQrString('https://google.com'), null);
  assert.equal(decodeWalletQrString('not-valid-json'), null);
});
