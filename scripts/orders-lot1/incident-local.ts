// Ephemeral local session. No persistent worker, service credentials or outbound transport.
import './loopback-only.cjs';
import './http-memory.cjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import {incidentRouter} from '../../src/server/orders/incidentRouter.ts';
import {fixture} from './proof-fixture.ts';

const {db,rows,send}=fixture();
await send();
assert.equal(await send({paymentId:'different'}),'review');
const path=[...rows.keys()].find(k=>k.startsWith('demoProofConflicts/'))!;
const scope={entity:'entity',market:'market',region:'global',currency:'USD'};
rows.set('demoIncidentPolicies/reader',{uid:'reader',version:1,revoked:false,
  grants:['incidents.manage','notifications.simulate'].map(action=>({action,effect:'allow',scope}))});
rows.set('demoIncidentPreferences/reader',{channel:'in-app',lang:'fr',remaining:1,configured:true,consent:true});
let checks=0;
const auth={verifyIdToken:async()=>{checks++;return {uid:'reader',email_verified:true};}} as unknown as Auth;
const app=express();
app.use(incidentRouter(auth,db));
const server=app.listen(0,'127.0.0.1',()=>{});
try {
  const addr=server.address();
  assert.ok(addr&&typeof addr!=='string');
  const url='http://127.0.0.1:'+addr.port+'/'+path.split('/')[1];
  const post=async(version:number,action:unknown)=>{
    const response=await fetch(url,{method:'POST',headers:{authorization:'Bearer fixture',
      'content-type':'application/json'},body:JSON.stringify({version,action})});
    assert.equal(response.status,200);
    return response.json();
  };
  const assigned=await post(1,{type:'assign',uid:'reader'});
  assert.equal(assigned.status,'assigned');
  const due=rows.get(path+'/reminders/assigned')!.due;
  assert.ok(typeof due==='number'&&Number.isSafeInteger(due));
  await wait(Math.max(1,due-Date.now()+10));
  const notice=await post(assigned.version,{type:'remind'});
  assert.equal(notice.stage,'simulated');
  assert.equal(checks,2);
  assert.equal(rows.get(path)?.status,'assigned');
  assert.equal((await post(assigned.version,{type:'remind'})).stage,'replay');
  console.log('PASS rappel après échéance, session revérifiée, rejeu neutralisé.',notice.preview);
} finally {server.close(()=>{});}
