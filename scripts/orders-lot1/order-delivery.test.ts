import {listenLocal} from './listen-local.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {createVerifiedUser} from '../../src/server/verifiedUser.ts';
import {mountOrderDelivery} from '../../src/server/orderDelivery.ts';
import {buildHexzOrderNote} from '../../src/utils/hexzBinding.ts';
import {normalizeHexzOrder} from '../../src/utils/hexzApi.ts';
import type {FirestoreRestCommitWrite} from '../../src/utils/firestoreRest.ts';

async function fixture(beforeCreate = async () => {}) {
  const app=express();
  const version='2026-12-13T09:00:00.123456Z';
  const order:Record<string,unknown>={ownerUid:'demo',paymentStatus:'PAYE',refundStatus:'AUCUN',
    fulfillmentStatus:'EN_COURS',catalogItemId:'item',hexzProductId:'p',quantity:2,targetPayloadJson:'{"player":"001"}'};
  const item:Record<string,unknown>={hexzProductId:'p',requiresTarget:true,targetFields:['player']};
  const flags={lookup:true,commit:true,create:true,enabled:true,missing:false,stale:false,foreign:false};
  const writes:FirestoreRestCommitWrite[]=[];
  const creates:{payload:Record<string,unknown>;key:string}[]=[];
  const lookups:string[]=[];
  let reads=0;
  const verify=createVerifiedUser(async token=>{
    if(token==='invalid')throw Error('Invalid fixture');
    return {uid:token==='missing-uid'?' ':'demo',email:token==='missing-email'?'':'demo@example.test',
      email_verified:token!=='pending'};
  });
  mountOrderDelivery(app,verify,{
    target:{projectId:'demo-local',databaseId:'(default)'},
    read:async ({collection,bearerToken})=>{
      assert.equal(bearerToken,'fixture');
      if(collection==='clientOrders' && flags.stale) reads++;
      if(collection==='storeSettings' && flags.missing) return {ok:false,status:503,exists:false,data:null};
      return {ok:true,status:200,exists:true,updateTime:flags.stale && reads>1?'changed':version,
        data:collection==='clientOrders'?order:collection==='publicCatalog'?item:{autoFulfillHexz:flags.enabled}};
    },
    commit:async data=>{
      assert.equal(data.bearerToken,'fixture');
      assert.deepEqual(data.writes[0].currentDocument,{updateTime:version});
      writes.push(...data.writes);
      return {ok:flags.commit,status:flags.commit?200:409};
    },
    lookup:async id=>{
      lookups.push(id);
      const result=normalizeHexzOrder({id,status:'completed',note:buildHexzOrderNote(flags.foreign?'other':'demo','ord')});
      assert.ok(result);
      return {ok:flags.lookup,order:flags.lookup?{...result,codes:['private-demo']}:null};
    },
    create:async (payload,key)=>{
      creates.push({payload,key});
      await beforeCreate();
      return {ok:flags.create,data:flags.create?{id:'link',status:'completed',note:payload.note}:null};
    }
  });
  const server = await listenLocal(app);
  const address=server.address();assert.ok(address && typeof address!=='string');
  const post=(action='fulfill',id='ord',token='fixture')=>fetch(
    'http://127.0.0.1:'+address.port+'/api/client/orders/'+id+'/'+action,
    {method:'POST',headers:token?{authorization:'Bearer '+token}:{}}
  );
  return {order,item,flags,writes,creates,lookups,post,close:()=>server.close(()=>{})};
}

test('a failed lookup never turns into a second creation, even with only a reference',async()=>{
  const f=await fixture();
  try {
    f.flags.lookup=false;
    for(const field of ['hexzOrderId','hexzReferenceCode']){
      f.order[field]='link';
      for(const action of ['fulfill','sync'])assert.equal((await f.post(action)).status,503);
      delete f.order[field];
    }
    assert.deepEqual(f.lookups,Array(4).fill('link'));
    assert.equal(f.creates.length+f.writes.length,0);
  } finally {f.close();}
});

test('pending refunds, mismatched products, malformed targets and stale versions stop before creation',async()=>{
  const f=await fixture();
  try {
    const initial={...f.order};
    for(const change of [{refundStatus:'DEMANDE'},{paymentStatus:'REMBOURSE'},{fulfillmentStatus:'LIVRE'},
      {giftCardCode:'demo'},{deliveredCodes:['demo']},{quantity:1.5},{quantity:501},{hexzProductId:'changed'},
      {targetPayloadJson:'{'},{targetPayloadJson:''},{targetPayloadJson:'{"wrong":"a"}'},
      {targetPayloadJson:JSON.stringify({player:'a'.repeat(161)})}]){
      Object.assign(f.order,change);
      assert.equal((await f.post()).status,409);
      for(const field of Object.keys(change))delete f.order[field];
      Object.assign(f.order,initial);
    }
    assert.equal((await f.post('fulfill','x'.repeat(60))).status,409);
    f.flags.stale=true;
    assert.equal((await f.post()).status,409);
    assert.equal(f.creates.length+f.writes.length+f.lookups.length,0);
  } finally {f.close();}
});

test('manual mode and unavailable settings do not create supplier orders',async()=>{
  const f=await fixture();
  try {
    f.flags.enabled=false;
    assert.equal((await (await f.post()).json()).manualFulfillment,true);
    f.flags.missing=true;
    assert.equal((await (await f.post()).json()).manualFulfillment,true);
    assert.equal(f.writes.length,2);
    assert.equal(f.creates.length+f.lookups.length,0);
  } finally {f.close();}
});

test('delivery keeps the original key and destination, and only returns codes after a versioned write',async()=>{
  const f=await fixture();
  try {
    const response=await f.post();
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).hexzOrder.codes,['private-demo']);
    assert.equal(f.creates[0].key,'etp-cli-ord');
    assert.deepEqual(f.creates[0].payload.items,[{catalog_item_id:'p',quantity:2,target_payload:{player:'001'}}]);
    assert.equal(f.writes.length,1);
    f.order.hexzOrderId='link';
    f.flags.commit=false;
    for(const action of ['fulfill','sync']){
      const result=await f.post(action);
      assert.equal(result.status,409);
      assert.doesNotMatch(await result.text(),/private-demo/);
    }
    assert.equal(f.creates.length,1);
  } finally {f.close();}
});

test('uncertain creation and unrelated supplier responses expose no codes and leave the order untouched',async()=>{
  const f=await fixture();
  try {
    f.flags.create=false;
    assert.equal((await f.post()).status,503);
    f.flags.create=true;
    f.flags.foreign=true;
    const result=await f.post();
    assert.equal(result.status,403);
    assert.doesNotMatch(await result.text(),/private-demo/);
    assert.equal(f.writes.length,0);
    assert.equal(f.creates[0].key,f.creates[1].key);
  } finally {f.close();}
});

test('overlapping requests on one instance create only once and release the guard',async()=>{
  let enter!:()=>void, release!:()=>void;
  const started=new Promise<void>(resolve=>{enter=resolve;});
  const ready=new Promise<void>(resolve=>{release=resolve;});
  const f=await fixture(async()=>{enter();await ready;});
  try {
    const first=f.post();
    await started;
    assert.equal((await f.post()).status,409);
    release();
    assert.equal((await first).status,200);
    f.order.hexzOrderId='link';
    assert.equal((await f.post()).status,200);
    assert.equal(f.creates.length,1);
  } finally {release();f.close();}
});

test('delivery and sync require a verified identity before reading an order',async()=>{
  const f=await fixture();
  try {
    for(const action of ['fulfill','sync']){
      for(const token of ['','invalid'])assert.equal((await f.post(action,'ord',token)).status,401);
      for(const token of ['pending','missing-email','missing-uid']){
        assert.equal((await f.post(action,'ord',token)).status,403);
      }
    }
    assert.equal(f.creates.length+f.lookups.length+f.writes.length,0);
  } finally {f.close();}
});
