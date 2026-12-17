import {listenLocal} from './listen-local.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createVerifiedAdmin} from '../../src/server/verifiedAdmin.ts';
import {mountSupplierScan} from '../../src/server/supplierScan.ts';
import {parseScanApiResponse} from '../../src/utils/scanResponse.ts';
import {applySupplierScan} from '../../src/utils/scanForm.ts';
import type {GiftCardOrderForm} from '../../src/types/receipt.ts';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const body=JSON.stringify({imageBase64:'data:image/png;base64,'+png,mimeType:'image/jpeg'});
const email='merchant@example.test';
async function fixture(t: test.TestContext, configured=true) {
  const app=express();
  let time=1000;
  const calls:string[]=[];
  const verify=async (token:string)=>{
    if(token==='expired') throw Error('private-token');
    return {uid:token==='empty'?'':token,email_verified:token!=='pending',
      email:token==='other'?'other@example.test':email};
  };
  let answer:string|null|Error=JSON.stringify({brand:' Demo ',productName:'Gift',quantity:1,
    supplierPurchasePrice:'4,8640',currency:'US$',supplierOrderStatus:'paid',
    paymentStatus:'PAYÉ',paymentReference:'forbidden',adminToken:'forbidden',uncertainFields:['Région']});
  mountSupplierScan(app,createVerifiedAdmin(configured?verify:null,[email]),async(data,mime)=>{
    calls.push(mime);
    assert.equal(data,png);
    if(answer instanceof Error) throw answer;
    return answer;
  },()=>time);
  const server = await listenLocal(app);
  t.after(()=>{server.close(()=>{});});
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const url='http://127.0.0.1:'+addr.port+'/api/scan-supplier-screenshot';
  const post=(token='demo',content=body)=>fetch(url,{method:'POST',body:content,headers:{
    'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})}});
  return {calls,post,advance:(ms:number)=>{time+=ms;},reply:(value:typeof answer)=>{answer=value;}};
}

test('scan authenticates before parsing, refuses missing, expired or unverified sessions without OCR',async t=>{
  const f=await fixture(t);
  for(const [token,status] of [['',401],['expired',401],['pending',403],['other',403],['empty',403]] as const){
    const response=await f.post(token,'{');
    assert.equal(response.status,status);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.doesNotMatch(await response.text(),/private-token/);
  }
  assert.equal((await (await fixture(t,false)).post()).status,503);
  assert.equal(f.calls.length,0);
});

test('server to manual draft strips unrelated fields, never reuses a prior code or payment',async t=>{
  const f=await fixture(t);
  const response=await f.post();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(f.calls,['image/png']);
  const text=await response.text();
  assert.doesNotMatch(text,/paymentStatus|paymentReference|adminToken|forbidden/);
  const parsed=parseScanApiResponse(true,200,text,'application/json');
  assert.ok(parsed.ok);
  assert.equal(parsed.data.supplierPurchasePrice,4.864);
  assert.equal(parsed.data.currency,'USD');
  assert.ok(parsed.data.missingFields.includes('Code / PIN carte cadeau'));
  const previous={customerName:'Demo',note:'Manuel',saleCurrency:'USD',giftCardCode:'previous',
    paymentStatus:'PAYÉ',paymentReference:'previous',receiptOptions:{showGiftCardCode:true}} as GiftCardOrderForm;
  const draft=applySupplierScan(previous,parsed.data,true,[],[]);
  assert.equal(draft.paymentStatus,'EN ATTENTE');
  assert.equal(draft.paymentReference,'');
  assert.equal(draft.giftCardCode,'');
  assert.equal(draft.receiptOptions.showGiftCardCode,false);
  assert.equal(previous.giftCardCode,'previous');
  assert.equal(draft.isManualProduct,true);
  assert.equal(draft.customerName,'Demo');
  assert.equal(draft.note,'Manuel');
  const edited=applySupplierScan(previous,{...parsed.data,giftCardCode:'synthetic'},false,[],[]);
  assert.equal(edited.giftCardCode,'synthetic');
  assert.equal(edited.receiptOptions.showGiftCardCode,true);
});

test('malformed, oversized or non-image requests are rejected without analysis',async t=>{
  const f=await fixture(t);
  for(const input of ['{','{}','{"imageBase64":1}',JSON.stringify({imageBase64:'data:text/plain;base64,'+png})]){
    const response=await f.post('demo',input);
    assert.equal(response.status,400);
    assert.equal(response.headers.get('cache-control'),'no-store');
  }
  const large=await f.post('demo',JSON.stringify({imageBase64:'A'.repeat(8*1024*1024)}));
  assert.equal(large.status,413);
  assert.equal(large.headers.get('cache-control'),'no-store');
  assert.equal(f.calls.length,0);
});

test('model outages and invalid replies do not expose raw exceptions or credentials',async t=>{
  const f=await fixture(t);
  for(const [value,status] of [[null,503],[new Error('503 private-payload'),503],
      [new Error('private-payload'),500],['[]',500],['null',500],['{',500]] as const){
    f.reply(value);
    const response=await f.post('actor-'+f.calls.length);
    assert.equal(response.status,status);
    assert.doesNotMatch(await response.text(),/private-payload|stack|adminToken/);
  }
});

test('per-UID quotas enforce both rolling windows, concurrent requests and expiry',async t=>{
  const f=await fixture(t);
  const burst=await Promise.all(Array.from({length:5},()=>f.post()));
  assert.equal(burst.filter(r=>r.status===200).length,4);
  assert.equal(burst.find(r=>r.status===429)?.headers.get('retry-after'),'60');
  assert.equal((await f.post('independent')).status,200);
  for(let i=4;i<150;i++){
    if(i%4===0) f.advance(60_000);
    assert.equal((await f.post()).status,200);
  }
  const blocked=await f.post();
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get('retry-after'),String(86400-37*60));
  assert.equal(f.calls.length,151);
  f.advance((86400-37*60)*1000);
  assert.equal((await f.post()).status,200);
});
