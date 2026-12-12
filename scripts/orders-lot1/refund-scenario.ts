import './loopback-only.cjs';
import './http-memory.cjs';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import {fixtureRefundRouter} from '../../src/server/orders/fixtureRefund.ts';
import {event,fixture,policy} from './proof-fixture.ts';

export const order=event.orderId;
export const evidence='demoRefundEvidence/'+order;
export const file='demoRefundCases/'+order;
export async function scenario(){
  const sample=fixture();
  const {rows,db,send}=sample;
  await send();
  const paymentKey=rows.get('demoReceipts/'+order)!.paymentKey;
  rows.set(evidence,{kind:'demo-failed-delivery',verified:true,paymentKey,version:'v1',disputed:false,
    confirmedMinor:'0',engagedMinor:'0',limitMinor:'1200',line:'demo-line',reference:'b'.repeat(64),policyVersion:'p1'});
  const session={age:0,mfa:true};
  const scope={entity:'entity',market:'market',region:'global',currency:'USD'};
  for(const role of ['request','approve','execute']){
    rows.set('ordersOperatorPolicies/'+role,policy);
    rows.set('demoRefundPolicies/'+role,{uid:role,version:1,revoked:false,
      grants:[{action:'refunds.'+role,effect:'allow',scope}]});
  }
  const auth={verifyIdToken:async(uid:string)=>({uid,email_verified:true,auth_time:Math.floor(Date.now()/1000)-session.age,
    firebase:{sign_in_second_factor:session.mfa?'demo':undefined}})} as unknown as Auth;
  const app=express();
  app.use('/demo/refunds',fixtureRefundRouter(auth,db));
  const server=app.listen(0,'127.0.0.1',()=>{});
  const address=server.address();
  if(!address||typeof address==='string') throw Error('Boucle locale indisponible');
  const url='http://127.0.0.1:'+address.port+'/demo/refunds/'+order;
  const post=(role:string,action:string,version:number,extra:Record<string,unknown>={})=>
    fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+role},
      body:JSON.stringify({action,version,...extra})});
  return {...sample,session,post,close:()=>server.close(()=>{}),intent:'demoRefundIntents/'+paymentKey,
    ledger:'demoRefundLedger/'+paymentKey};
}
