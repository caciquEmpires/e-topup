import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeWalletQrString,
  encodeWalletQrUrl,
  resolvePublicQrOrigin,
} from './walletQr';
import type { GiftCardOrderForm } from '../types/receipt';

const sampleForm: GiftCardOrderForm = {
  receiptNumber: 'ETP-GC-261202-9999',
  customerName: 'Jean Marc',
  customerWhatsapp: '+509 3712-4490',
  customerEmail: 'jean@example.com',
  customerOrderId: 'CMD-001',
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
  paymentReference: 'MC-123',
  note: '',
  supplierOrderRef: '',
  supplierOrderDate: '',
  receiptOptions: {
    showSupplierRef: false,
    showRegionNotice: true,
    showWhatsappContact: true,
    showUnitBreakdown: true,
    showGiftCardCode: true,
    customFooterNote: 'Merci',
  },
};

test('resolvePublicQrOrigin converts private ais-dev origin to public ais-pre origin', () => {
  assert.equal(
    resolvePublicQrOrigin('https://ais-dev-abc123.us-east1.run.app'),
    'https://ais-pre-abc123.us-east1.run.app'
  );
  assert.equal(
    resolvePublicQrOrigin('https://e-topup-gift-card.run.app'),
    'https://e-topup-gift-card.run.app'
  );
});

test('encodeWalletQrUrl and decodeWalletQrString round-trip compact v2 payload and activation code', () => {
  const url = encodeWalletQrUrl(sampleForm, 'https://ais-dev-etopup.run.app');
  assert.ok(url.startsWith('https://ais-pre-etopup.run.app/#wallet_claim='));
  assert.ok(!url.includes('?wallet_claim='));

  const decoded = decodeWalletQrString(url);
  assert.ok(decoded);
  assert.equal(decoded.receiptNumber, 'ETP-GC-261202-9999');
  assert.equal(decoded.brand, 'Netflix');
  assert.equal(decoded.productName, 'Netflix $15');
  assert.equal(decoded.faceValue, 15);
  assert.equal(decoded.giftCardCode, 'NAA3NEPPGGT3S58W');
});

test('decodeWalletQrString also supports legacy v1 JSON payloads', () => {
  const legacyJson = JSON.stringify({
    v: 1,
    receiptNumber: 'ETP-GC-OLD-001',
    brand: 'Disney+',
    productName: 'Disney 10 USD',
    faceValue: 10,
    currency: 'USD',
    region: 'US',
    giftCardCode: 'DISNEY-123',
  });
  const decoded = decodeWalletQrString(legacyJson);
  assert.ok(decoded);
  assert.equal(decoded.brand, 'Disney+');
  assert.equal(decoded.giftCardCode, 'DISNEY-123');
});

test('encodeWalletQrUrl omits gift card code when showGiftCardCode is disabled', () => {
  const hiddenCodeForm: GiftCardOrderForm = {
    ...sampleForm,
    receiptOptions: {
      ...sampleForm.receiptOptions,
      showGiftCardCode: false,
    },
  };
  const url = encodeWalletQrUrl(hiddenCodeForm, 'https://etopup.example');
  const decoded = decodeWalletQrString(url);
  assert.ok(decoded);
  assert.equal(decoded.giftCardCode, '');
});

test('decodeWalletQrString rejects invalid or unrelated payloads', () => {
  assert.equal(decodeWalletQrString(''), null);
  assert.equal(decodeWalletQrString('https://google.com'), null);
  assert.equal(decodeWalletQrString('not-valid-json-or-base64'), null);
});

test('decodeWalletQrString still reads legacy ?wallet_claim= links and new #wallet_claim= links', () => {
  const form = {
    receiptNumber: 'ETP-1', brand: 'Netflix', productName: 'Netflix $15', faceValue: '15',
    currency: 'USD', region: 'US', giftCardCode: 'ABCD-EFGH-1234',
    receiptOptions: { showGiftCardCode: true },
  } as unknown as Parameters<typeof encodeWalletQrUrl>[0];
  const fragmentUrl = encodeWalletQrUrl(form, 'https://etopup.example');
  const token = fragmentUrl.split('#wallet_claim=')[1];
  const viaFragment = decodeWalletQrString(fragmentUrl);
  const viaLegacyQuery = decodeWalletQrString(`https://etopup.example/?wallet_claim=${token}`);
  assert.equal(viaFragment?.giftCardCode, 'ABCD-EFGH-1234');
  assert.equal(viaLegacyQuery?.giftCardCode, 'ABCD-EFGH-1234');
  assert.equal(decodeWalletQrString(`#wallet_claim=${token}`)?.brand, 'Netflix');
});
