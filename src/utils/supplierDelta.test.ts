import test from 'node:test';
import assert from 'node:assert/strict';
import { syncSupplierPage } from '../server/catalog/supplierDelta.ts';

const links = ['A', 'B'].map(supplierId => ({ supplierId, sku:'sku1', reference:supplierId + '1' }));
const state = { revision:3, supplierId:'A', cursor:null, availability:new Map<string,boolean>() };
const change = { reference:'A1', available:true };
test('bounded private supplier reconciliation and replay', async () => {
  const result = await syncSupplierPage(links, state, async (id, cursor, limit) => {
    assert.deepEqual([id,cursor,limit], ['A',null,25]);
    return { changes:[change], next:'p2' };
  });
  const replay = await syncSupplierPage(links, result, async () => ({ changes:[change], next:null }));
  assert.equal(replay.availability.get('sku1'), true);
  assert.equal(replay.availability.size, 1);
  assert.equal(state.availability.size, 0);
});
test('foreign, duplicate or excessive changes reject the entire page', async () => {
  for (const changes of [[change,{...change,reference:'B1'}],[change,change],Array(26).fill(change)]) {
    await assert.rejects(syncSupplierPage(links, state, async () => ({changes,next:null})));
  }
  assert.equal(state.availability.size, 0);
});
