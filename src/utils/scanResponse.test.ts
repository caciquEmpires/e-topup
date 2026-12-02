import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScanApiResponse } from './scanResponse';

test('parseScanApiResponse handles HTML doctype gateway/timeout responses without throwing', () => {
  const res = parseScanApiResponse(
    false,
    504,
    '<!doctype html><html><body>504 Gateway Timeout</body></html>',
    'text/html'
  );
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.doesNotMatch(res.error, /Unexpected token/i);
    assert.match(res.error, /expiré|saturé/i);
  }
});

test('parseScanApiResponse handles 413 HTML payload-too-large responses cleanly', () => {
  const res = parseScanApiResponse(false, 413, '<!DOCTYPE html><html>Too Large</html>', 'text/html');
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.match(res.error, /trop volumineuse/i);
  }
});

test('parseScanApiResponse extracts JSON error messages and valid OCR payloads', () => {
  const errRes = parseScanApiResponse(
    false,
    503,
    JSON.stringify({ error: "Service saturé, réessayez." }),
    'application/json'
  );
  assert.equal(errRes.ok, false);
  if (!errRes.ok) {
    assert.equal(errRes.error, 'Service saturé, réessayez.');
  }

  const okRes = parseScanApiResponse(
    true,
    200,
    JSON.stringify({
      brand: 'Netflix',
      productName: 'Netflix $15',
      faceValue: 15,
      currency: 'USD',
      region: 'US (Estados Unidos)',
      quantity: 1,
      giftCardCode: 'NAA3NEPPGGT3S58W',
      supplierPurchasePrice: 14.7612,
      uncertainFields: [],
      confidenceNotes: 'Capture détectée.',
    }),
    'application/json'
  );
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.data.brand, 'Netflix');
    assert.equal(okRes.data.giftCardCode, 'NAA3NEPPGGT3S58W');
  }
});
