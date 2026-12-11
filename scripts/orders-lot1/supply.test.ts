import test from 'node:test';
import assert from 'node:assert/strict';
import { supplyPreview } from '../../src/server/catalog/supplyPreview.ts';
import type { CatalogDraft } from '../../src/server/catalog/catalogDraft.ts';

const catalog: CatalogDraft = {
  revision:4, categories:[],brands:[],markets:[],suppliers:[{id:'a',name:'A'},{id:'b',name:'B'}],
  products:[{id:'product',name:'Product',categoryId:'games',brandId:'demo',variants:[
    {sku:'X',name:'x',offers:[{marketId:'one',currency:'USD',price:'12.60'},{marketId:'two',currency:'HTG',price:'800'}]},
    {sku:'Y',name:'y',offers:[{marketId:'one',currency:'DOP',price:'200'}]}]}],
  supplierLinks:[{sku:'X',supplierId:'a',reference:'private-1'},{sku:'X',supplierId:'b',reference:'private-2'},
    {sku:'Y',supplierId:'a',reference:'private-3'}]
};
test('two pages, two suppliers, market prices preserved and no private references',async () => {
  const before=structuredClone(catalog);
  const result=await supplyPreview(catalog,4,async (id,cursor,limit)=>{
    assert.equal(limit,25);
    const ref=id==='b'?2:cursor?3:1;
    return {changes:[{reference:'private-'+ref,available:ref===2}],next:ref===1?'second':null};
  });
  assert.deepEqual(result.health.map(x=>x.pages),[2,1]);
  assert.deepEqual(result.offers.map(x=>[x.price,x.availability]),[['12.60','available'],['800','available'],['200','unavailable']]);
  assert.doesNotMatch(JSON.stringify(result),/private-/);
  assert.deepEqual(catalog,before);
});
test('failed page chain, missing reference and disconnected supplier never mean sold out',async () => {
  const result=await supplyPreview(catalog,4,async id=>{
    if(id==='b') throw Error('offline');
    return {changes:[{reference:'private-1',available:false}],next:'loop'};
  });
  assert.ok(result.offers.every(x=>x.availability==='unknown'));
  assert.ok(result.health.every(x=>x.state==='unavailable'));
  const empty=await supplyPreview(catalog,4,async()=>({changes:[],next:null}));
  assert.ok(empty.health.every(x=>x.state==='partial'));
  assert.ok(empty.offers.every(x=>x.availability==='unknown'));
});
test('stale revisions and orphan references fail before any supplier call',async () => {
  let calls=0;
  const feed=async()=>{calls++;return {changes:[],next:null};};
  await assert.rejects(supplyPreview(catalog,3,feed));
  await assert.rejects(supplyPreview({...catalog,suppliers:[]},4,feed));
  assert.equal(calls,0);
});
