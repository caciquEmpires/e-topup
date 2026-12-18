import {listenLocal} from './listen-local.ts';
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
  const server = await listenLocal(app);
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

test('supply snapshot locks revision and generation, exact offer only, denies expired or disputed stock',async()=>{
  const policy={read:true,monitorSuppliers:true,syncFixture:true,deny:false};
  const draft={revision:1,brands:[],categories:[],markets:[{id:'one',name:'One',currencies:['USD','DOP']},
    {id:'two',name:'Two',currencies:['USD']}],suppliers:[{id:'a',name:'A'}],
    supplierLinks:[{sku:'A',supplierId:'a',reference:'private'}],
    products:[{id:'one',variants:[{sku:'A',offers:[{currency:'USD',marketId:'one',price:'1.20'},
      {currency:'USD',marketId:'two',price:'3.50'}]}]}]};
  let stored:Record<string,unknown>|undefined;
  const ref={collection:()=>ref,doc:()=>ref};
  const tx={getAll:async()=>[snapshot(policy),snapshot(draft),stored?snapshot(stored):{...snapshot({}),exists:false}],
    set:(_:unknown,data:Record<string,unknown>)=>{stored=data;}};
  const db={...ref,runTransaction:async (fn:(t:typeof tx)=>unknown)=>fn(tx)} as unknown as Firestore;
  const auth={verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
  let during=()=>{},duplicate=false;
  const app=express();
  app.use(createCatalogDraftRouter(auth,db,async(_,cursor)=>{
    during();
    return {changes:[{reference:'private',available:true}],next:duplicate&&!cursor?'more':null};
  }));
  const server = await listenLocal(app);
  try {
    const addr=server.address();
    assert.ok(addr&&typeof addr!=='string');
    const base='http://127.0.0.1:'+addr.port+'/supply-';
    const headers={authorization:'Bearer fixture','content-type':'application/json'};
    const monitor=()=>fetch(base+'monitor?revision=1',{headers});
    const sync=()=>fetch(base+'sync',{method:'POST',headers,body:JSON.stringify({revision:1})});
    const offer=(market='one',currency='USD')=>fetch(base+'offer?sku=A&revision=1&marketId='+market+'&currency='+currency,{headers});
    assert.equal((await monitor()).status,409);
    assert.equal((await offer()).status,409);
    policy.syncFixture=false;
    assert.equal((await sync()).status,403);
    policy.syncFixture=true;
    assert.equal((await sync()).status,200);
    assert.ok(stored);
    assert.doesNotMatch(JSON.stringify(stored),/private|price/);
    assert.equal((await (await offer()).json()).price,'1.20');
    assert.equal((await (await offer('two')).json()).price,'3.50');
    assert.equal((await offer('one','DOP')).status,409);
    assert.equal((await offer('unknown')).status,409);
    draft.products[0].variants[0].offers[0].price='8.25';
    assert.equal((await offer()).status,409);
    draft.products[0].variants[0].offers[0].price='1.20';
    stored.observedAt=Date.now()-61000;
    stored.expiresAt=Number(stored.observedAt)+60000;
    assert.equal((await offer()).status,409);
    const stale=await (await monitor()).json();
    assert.ok(stale.stale);assert.deepEqual(stale.health,[]);
    during=()=>{stored={...stored,generation:2};};
    assert.equal((await sync()).status,409);
    during=()=>{policy.deny=true;};
    assert.equal((await sync()).status,403);
    assert.equal((await offer()).status,403);
    assert.equal((await monitor()).status,403);
    policy.deny=false;
    during=()=>{};
    duplicate=true;
    assert.equal((await sync()).status,200);
    assert.equal((await offer()).status,409);
    assert.equal((await sync()).status,200);
    const failure=await (await monitor()).json();
    assert.equal(failure.alerts.length,1);
    assert.equal(failure.alerts[0].failures,2);
    assert.equal(failure.alerts[0].reason,'unavailable');
    assert.doesNotMatch(JSON.stringify(failure),/private|price|reference|sku/i);
    duplicate=false;
    assert.equal((await sync()).status,200);
    const recovery=await (await monitor()).json();
    assert.deepEqual(recovery.alerts,[]);
    assert.deepEqual(recovery.recovered,['a']);
    assert.equal((await sync()).status,200);
    assert.deepEqual((await (await monitor()).json()).recovered,[]);
    draft.revision++;
    assert.equal((await offer()).status,409);
  } finally {server.close(()=>{});}
});
