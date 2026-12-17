import {listenLocal} from './listen-local.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,event,orderPath,grant,policy} from './proof-fixture.ts';
test('signed proof rejects live, OCR and all mismatched bindings without writes',async()=>{
  const {rows,send,detail}=fixture();
  const before=structuredClone(rows);
  await assert.rejects(send({},true),/Signature/);
  for(const change of [{mode:'live'},{provider:'ocr'},{version:'v2'},{customer:'c2'},{scope:'other'},
    {currency:'HTG'},{amountMinor:'1201'},{amountMinor:1200},{checkout:'other'},{result:'pending'}])
    await assert.rejects(send(change));
  assert.deepEqual(rows,before);
  assert.equal((await detail())?.paymentEvidence,'unverified');
});
test('simultaneous proof replay, stable private receipt, distinct payment conflict and revocation',async()=>{
  const {rows,send,detail}=fixture();
  assert.deepEqual(await Promise.all([send(),send()]),['confirmed','replay']);
  const receipt=(await detail())?.receipt;
  assert.equal(receipt?.kind,'demo-non-fiscal');
  assert.deepEqual((await detail())?.receipt,receipt);
  assert.match(receipt!.code,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(receipt),/customer|checkout|paymentId|eventId/);
  assert.equal(await send({paymentId:'p2'}),'review');
  assert.equal(await send({paymentId:'p2'}),'review');
  assert.equal([...rows.keys()].filter(k=>k.startsWith('demoProofConflicts/')).length,1);
  assert.equal([...rows.keys()].filter(k=>k.startsWith('demoReceipts/')).length,1);
  assert.equal([...rows.keys()].filter(k=>k.startsWith('demoNoticeQueue/')).length,1);
  rows.set(grant,{...policy,denyDocuments:['*']});
  assert.equal((await detail())?.receipt,null);
  rows.set(grant,{...policy,denyScopes:['demo']});
  await assert.rejects(detail(),/refusé/);
});
test('PayPal double requires independent confirmation and never triggers a financial operation',async()=>{
  const {rows,send}=fixture();
  assert.equal(await send({provider:'paypal-double'}),'confirmed');
  assert.equal(await send(),'review');
  assert.ok(![...rows.keys()].some(k=>/clientWallets|clientLedger|delivery|clientDeposits/.test(k)));
});

import express from 'express';
import type { Auth } from 'firebase-admin/auth';
import { incidentRouter } from '../../src/server/orders/incidentRouter.ts';

test('review conflict on Express with explicit denials, verified resolution and minimal transactional audit',async()=>{
  const {db,rows,send}=fixture();
  await send();
  assert.equal(await send({paymentId:'other'}),'review');
  const path=[...rows.keys()].find(x=>x.startsWith('demoProofConflicts/'))!;
  const caseId=path.split('/')[1];
  const auth={verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
  const app=express();
  app.use(incidentRouter(auth,db));
  const server = await listenLocal(app);
  try {
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const url='http://127.0.0.1:'+addr.port+'/'+caseId;
    const headers={'content-type':'application/json',authorization:'Bearer fixture'};
    const post=(version:number,action:unknown)=>fetch(url,{method:'POST',headers,body:JSON.stringify({version,action})});
    const read=()=>fetch(url,{headers});
    assert.equal((await read()).status,404);
    const access={uid:'reader',version:1,revoked:false,grants:[{effect:'allow',action:'incidents.manage',
      scope:{entity:'entity',market:'market',region:'global',currency:'USD'}}]};
    const rights='demoIncidentPolicies/reader';
    rows.set(rights,access);
    const view=await read();
    assert.equal(view.status,200);
    assert.doesNotMatch(await view.text(),/eventKey|paymentId|orderId|customer|reader/);
    assert.equal((await post(1,{type:'assign',uid:'other'})).status,404);
    const responses=await Promise.all([post(1,{type:'assign',uid:'reader'}),post(1,{type:'assign',uid:'reader'})]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    rows.set(grant,{...policy,denyOrders:[event.orderId]});
    assert.equal((await read()).status,404);
    rows.set(grant,policy);
    assert.equal((await post(2,{type:'investigate'})).status,200);
    assert.equal(rows.get(path+'/reminders/assigned')?.stage,'cancelled');
    const proof='b'.repeat(64);
    const resolution={type:'resolve',proof};
    assert.equal((await post(3,resolution)).status,409);
    rows.set('demoIncidentEvidence/'+proof,{caseId,version:3,orderVersion:'v1',verified:true});
    rows.set(rights,{...access,revoked:true});
    assert.equal((await post(3,resolution)).status,404);
    rows.set(rights,access);
    assert.equal((await post(3,resolution)).status,200);
    assert.equal((await read()).status,200);
    assert.equal(rows.get(path)?.status,'resolved');
    const audit=[...rows.entries()].filter(([key])=>key.startsWith(path+'/audit/'));
    assert.equal(audit.length,3);
    assert.doesNotMatch(JSON.stringify(audit),/reader|paymentId|customer|token/);
    assert.equal(rows.get(orderPath)?.declaredPayment,'paid');
    assert.ok(![...rows.keys()].some(k=>/clientWallets|clientLedger|delivery|clientDeposits/.test(k)));
    rows.set('ordersCommercialRegistry/'+event.orderId,{...rows.get('ordersCommercialRegistry/'+event.orderId),version:'v2'});
    assert.equal((await read()).status,404);
  }finally{server.close(()=>{});}
});

test('detail history is bounded to the current projection and hides revoked or transferred evidence',async()=>{
  const {rows,send,detail}=fixture();
  assert.deepEqual((await detail())?.history.map(x=>x.kind),['created','published']);
  await send();
  const view=await detail();
  assert.deepEqual(view?.history.map(x=>x.kind),['created','published','confirmed']);
  assert.equal(view?.history.at(-1)?.at,view?.receipt?.issuedAt);
  assert.doesNotMatch(JSON.stringify(view?.history),/checkout|customer|eventKey|scopeId|paymentId/);
  rows.set(grant,{...policy,denyDocuments:['demo']});
  assert.equal((await detail())?.receipt,null);
  assert.equal((await detail())?.paymentEvidence,'fixture-confirmed');
  rows.set(grant,policy);
  const registry='ordersCommercialRegistry/'+event.orderId;
  const binding=rows.get(registry)!;
  for(const change of [{version:'v2'},{scopeId:'other'},{customerId:'other'},{state:'revoked'}]){
    rows.set(registry,{...binding,...change});
    assert.equal(await detail(),null);
  }
  rows.set(registry,binding);
  rows.get(orderPath)!.total={amount:'12.01',currency:'USD'};
  assert.equal((await detail())?.paymentEvidence,'unverified');
  assert.equal((await detail())?.receipt,null);
  assert.deepEqual((await detail())?.history.map(x=>x.kind),['created','published']);
});

import {createOrdersRouter,createOrdersStore} from '../../src/server/orders/readOrders.ts';
import {randomBytes} from 'node:crypto';

test('Express returns a private history and receipt only for the current rights and scope',async()=>{
  const {db,send,rows}=fixture();
  await send();
  const auth={verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
  const app=express();
  app.use(createOrdersRouter(auth,createOrdersStore(db),randomBytes(32)));
  const server = await listenLocal(app);
  try {
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const url='http://127.0.0.1:'+addr.port+'/'+event.orderId+'?scope=';
    const read=(scope='demo')=>fetch(url+scope,{headers:{authorization:'Bearer fixture'}});
    assert.equal((await fetch(url+'demo')).status,401);
    assert.equal((await read('other')).status,404);
    const response=await read();
    assert.equal(response.headers.get('cache-control'),'no-store');
    const data=await response.json();
    assert.equal(data.history.length,3);
    assert.equal(data.receipt.kind,'demo-non-fiscal');
    assert.doesNotMatch(JSON.stringify(data),/customerId|evidenceId|proofVersion|eventKey|paymentId/);
    rows.set(grant,{...policy,documents:[]});
    const hidden=await (await read()).json();
    assert.equal(hidden.receipt,null);
    assert.ok(!JSON.stringify(hidden).includes(data.receipt.code));
    rows.set(grant,{...policy,denyScopes:['demo']});
    assert.equal((await read()).status,404);
  } finally {server.close(()=>{});}
});

test('Rappel différé lié à la session et à la version, quota et révocation sans effet financier',async t=>{
  for(const consent of [true,false]){
    const {db,rows,send}=fixture();
    await send();
    assert.equal(await send({paymentId:'other'}),'review');
    const path=[...rows.keys()].find(k=>k.startsWith('demoProofConflicts/'))!;
    const key=path+'/reminders/assigned';
    const scope={entity:'entity',market:'market',region:'global',currency:'USD'};
    const access={uid:'reader',version:1,revoked:false,grants:['incidents.manage','notifications.simulate']
      .map(action=>({action,effect:'allow',scope}))};
    const rights='demoIncidentPolicies/reader',prefs='demoIncidentPreferences/reader';
    rows.set(rights,access);
    rows.set(prefs,{channel:'in-app',lang:'es',remaining:1,configured:true,consent});
    const auth={verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
    const app=express();
    app.use(incidentRouter(auth,db));
    const server = await listenLocal(app);
    t.after(()=>{server.close(()=>{});});
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const url='http://127.0.0.1:'+addr.port+'/'+path.split('/')[1];
    const post=(action:unknown,version=2)=>fetch(url,{method:'POST',headers:{
      'content-type':'application/json',authorization:'Bearer fixture'},body:JSON.stringify({action,version})});
    const remind=()=>post({type:'remind'});
    assert.equal((await post({type:'assign',uid:'reader'},1)).status,200);
    assert.equal((await remind()).status,409);
    rows.get(key)!.due=Date.now()-1;
    rows.set(rights,{...access,revoked:true});
    assert.equal((await remind()).status,404);
    rows.set(rights,{...access,grants:access.grants.slice(0,1)});
    assert.equal((await remind()).status,404);
    rows.set(rights,access);
    assert.equal((await post({type:'remind'},1)).status,409);
    const results=await Promise.all([1,2].map(async()=> (await remind()).json()));
    assert.deepEqual(results.map(x=>x.stage).sort(),['replay',consent?'simulated':'suppressed'].sort());
    assert.equal(results.filter(x=>x.preview?.startsWith('Incidente')).length,consent?1:0);
    assert.equal(rows.get(prefs)?.remaining,consent?0:1);
    assert.equal(rows.get(path)?.status,'assigned');
    assert.equal(rows.get(orderPath)?.declaredPayment,'paid');
    assert.ok(![...rows.keys()].some(k=>/demoRefund(Cases|Intents|Ledger)|clientWallets/.test(k)));
  }
});
