import {hexzChanges} from '../../src/server/catalog/hexzChanges.ts';
import {hexzDemoBinding,hexzDemoRow} from './demo-hexz.ts';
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

test('legacy HEXZ normalization requires explicit region, provider SKU, cost and unambiguous stock',async()=>{
  const binding={...hexzDemoBinding,reference:'private-1',sku:'X'};
  const row={...hexzDemoRow,product_id:'private-1'};
  const matching={product_id:row.product_id,available_stock:row.available_stock,in_stock:true};
  const raw={...row,stock_by_region:{[row.region]:matching}};
  for (const change of [{price:'4.26'},{price:undefined},{currency:undefined},{name:''},
      {section:null},{status:'inactive'},{region:'GLOBAL'},{region:undefined},{region:'one'},
      {sku:'X'},{in_stock:undefined},{available_stock:null},{available_stock:0},{min_quantity:2},
      {stock_by_region:{other:matching}},{stock_by_region:{[row.region]:{...matching,product_id:'other'}}}]) {
    assert.throws(()=>hexzChanges([{...raw,...change}],[binding]));
  }
  assert.throws(()=>hexzChanges([raw,raw],[binding]));
  assert.throws(()=>hexzChanges([raw],[binding,binding]));
  assert.throws(()=>hexzChanges(Array(26).fill(raw),[binding]));
  assert.equal(hexzChanges([{...row,in_stock:false,available_stock:0}],[binding])[0].available,false);
  const preview=(sku:string)=>supplyPreview(catalog,4,async id=>({
    changes:id==='a'?hexzChanges([raw],[{...binding,sku}]):[{reference:'private-2',available:false}],
    next:null
  }));
  const result=await preview('X');
  assert.deepEqual(result.offers.slice(0,2).map(o=>[o.marketId,o.currency,o.price,o.availability]),
    [['one','USD','12.60','available'],['two','HTG','800','available']]);
  assert.doesNotMatch(JSON.stringify(result),/private-|DEMO-CARD|4\.2500/);
  assert.equal((await preview('Y')).offers[0].availability,'unknown');
});
