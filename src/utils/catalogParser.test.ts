import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeImportedRowsIntoCatalog,
  normalizeScanResult,
  parsePriceTableText,
} from './catalogParser';
import { INITIAL_SUPPLIER_CATALOG } from '../data/initialCatalog';

test('parsePriceTableText parses CSV/TSV price tables and skips header', () => {
  const input = [
    'Marque,Produit,Valeur faciale,Devise,Région,Prix achat,Prix vente',
    'Disney+,Disney 10 USD,10,USD,US (Estados Unidos),9.7282,12.50',
    'Roblox,Roblox 10 USD,10,USD,US (Estados Unidos),,12.00',
  ].join('\n');

  const { rows, skippedLines } = parsePriceTableText(input);
  assert.equal(skippedLines, 0);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sellingPrice, 12.5);
  assert.equal(rows[1].brand, 'Roblox');
  assert.equal(rows[1].supplierPurchasePrice, null);
});

test('mergeImportedRowsIntoCatalog updates existing supplier items without wiping supplier price', () => {
  const { rows } = parsePriceTableText(
    'Disney+,Disney 10 USD,10,USD,US (Estados Unidos),,12.50'
  );
  const updated = mergeImportedRowsIntoCatalog(INITIAL_SUPPLIER_CATALOG, rows);
  const disney10 = updated.find((i) => i.id === 'disney-10-us');
  assert.ok(disney10);
  assert.equal(disney10.supplierPurchasePrice, 9.7282);
  assert.equal(disney10.sellingPrice, 12.5);
});

test('normalizeScanResult preserves null for missing fields and computes missingFields list', () => {
  const res = normalizeScanResult({
    brand: 'Netflix',
    productName: 'Netflix $15',
    faceValue: 15,
    currency: 'USD',
    region: 'US (Estados Unidos)',
    quantity: 1,
    giftCardCode: 'NAA3NEPPGGT3S58W',
    supplierPurchasePrice: 14.7612,
    supplierOrderRef: null,
    supplierOrderDate: null,
    supplierOrderStatus: null,
    supplierNotice: 'Cualquier persona con el código puede canjearlo. Esta consulta queda registrada.',
    uncertainFields: ['Région'],
    confidenceNotes: 'Capture de commande détectée.',
  });

  assert.equal(res.brand, 'Netflix');
  assert.equal(res.giftCardCode, 'NAA3NEPPGGT3S58W');
  assert.equal(res.supplierPurchasePrice, 14.7612);
  assert.equal(res.supplierOrderRef, null);
  assert.equal(
    res.supplierNotice,
    'Cualquier persona con el código puede canjearlo. Esta consulta queda registrada.'
  );
  assert.ok(res.missingFields.includes('Référence commande fournisseur'));
  assert.ok(!res.missingFields.includes('Code / PIN carte cadeau'));
});
