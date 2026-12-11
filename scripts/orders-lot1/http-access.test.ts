import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { createOrdersStore } from '../../src/server/orders/readOrders.ts';
import { createCatalogDraftRouter } from '../../src/server/catalog/catalogDraft.ts';

function snapshot(value: Record<string,unknown>) {
  return {exists:true,get:(key:string)=>value[key],data:()=>value};
}
function docs(policy:Record<string,unknown>,row:Record<string,unknown>) {
  const ref = {collection:()=>ref,doc:()=>ref};
  const tx = {getAll:async()=>[snapshot(policy),snapshot(row)]};
  return {...ref,runTransaction:async (fn:(arg:typeof tx)=>unknown)=>fn(tx)} as unknown as Firestore;
}
test('direct order detail refuses broad deny even with matching grant',async()=>{
  const p = {read:['*'],finance:['*'],version:'v1',denyScopes:[] as string[],denyFinanceScopes:[] as string[],denyOrders:[] as string[]};
  const store = createOrdersStore(docs(p,{scopeId:'demo',reference:'A',source:'client'}));
  const detail = ()=>store.detail('reader','demo','a'.repeat(64));
  assert.ok((await detail())?.finance);
  p.denyFinanceScopes=['*'];
  assert.equal((await detail())?.finance,undefined);
  p.denyOrders=['*'];
  assert.equal(await detail(),null);
  p.denyScopes=['*'];
  await assert.rejects(detail(),/refusé/);
});

test('private supplier preview rechecks grants and draft revision after supplier call',async()=>{
  const policy = {read:true,monitorSuppliers:true,deny:false};
  const draft = {revision:1,brands:[],categories:[],suppliers:[{id:'a',name:'A'}],
    supplierLinks:[{sku:'A',supplierId:'a',reference:'private'}],
    products:[{id:'one',variants:[{sku:'A',offers:[{currency:'USD',marketId:'demo',price:'1.20'}]}]}]};
  const auth = {verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
  let during=()=>{};
  const app=express();
  app.use(createCatalogDraftRouter(auth,docs(policy,draft),async()=>{
    during();
    return {changes:[{reference:'private',available:true}],next:null};
  }));
  const server=app.listen(0,'127.0.0.1',()=>{});
  try {
    const addr=server.address();
    assert.ok(addr && typeof addr!=='string');
    const call=()=>fetch('http://127.0.0.1:'+addr.port+'/supply-preview?revision=1',{headers:{authorization:'Bearer fixture'}});
    const response=await call();
    assert.equal(response.status,200);
    assert.equal((await response.json()).offers[0].availability,'available');
    during=()=>{policy.deny=true;};
    assert.equal((await call()).status,403);
    policy.deny=false;
    during=()=>{draft.revision++;};
    assert.equal((await call()).status,409);
    policy.monitorSuppliers=false;
    assert.equal((await call()).status,403);
  } finally {server.close(()=>{});}
});
