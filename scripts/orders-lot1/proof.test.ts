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
  const server=app.listen(0,'127.0.0.1',()=>{});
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
