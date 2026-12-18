// Disposable Auth and Firestore emulators only. No provider transport.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import express from 'express';
import {getAuth} from 'firebase-admin/auth';
import {Timestamp} from 'firebase-admin/firestore';
import {createVerifiedUser} from '../../src/server/verifiedUser.ts';
import {mountOrderDelivery} from '../../src/server/orderDelivery.ts';
import {buildHexzOrderNote} from '../../src/utils/hexzBinding.ts';
import {normalizeHexzOrder} from '../../src/utils/hexzApi.ts';

const require=createRequire(import.meta.url);
const host='127.0.0.1';

async function listen(app,servers){
  const server=app.listen(0,host);
  servers.push(server);
  await once(server,'listening');
  return host+':'+server.address().port;
}

export async function checkDelivery({admin,seed,projectId,databaseId,port}){
  assert.equal(projectId,'demo-finance-audit');
  assert.equal(databaseId,'etopup-fixtures');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,host+':'+port);
  assert.equal(require('firebase-tools/package.json').version,'15.0.0');
  const {createApp}=require('firebase-tools/lib/emulator/auth/server');
  const servers=[];
  const originalHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  try {
    const authHost=await listen(await createApp(projectId,true),servers);
    process.env.FIREBASE_AUTH_EMULATOR_HOST=authHost;
    const auth=getAuth(admin);
    async function session(uid,emailVerified){
      const email=uid+'@example.test',password=randomBytes(32).toString('hex');
      await auth.createUser({uid,email,emailVerified,password});
      const login=await fetch('http://'+authHost+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{
        method:'POST',redirect:'error',headers:{'content-type':'application/json'},
        body:JSON.stringify({email,password,returnSecureToken:true})
      });
      assert.equal(login.status,200);
      const {idToken}=await login.json();
      const decoded=await auth.verifyIdToken(idToken);
      assert.equal(decoded.uid,uid);
      assert.equal(decoded.email_verified,emailVerified);
      return idToken;
    }
    const uid='demo-buyer',owner=await session(uid,true);
    const other=await session('demo-other',true),unverified=await session('demo-pending',false);
    const target={projectId,databaseId};
    const prefix='/v1/projects/'+projectId+'/databases/'+databaseId+'/documents';
    const localFetch=async (url,init)=>{
      const endpoint=new URL(url);
      assert.equal(endpoint.origin,'https://firestore.googleapis.com');
      assert.ok(endpoint.pathname.startsWith(prefix+'/') || endpoint.pathname===prefix+':commit');
      return fetch('http://'+host+':'+port+endpoint.pathname,{...init,redirect:'error'});
    };
    const bundle=await build({entryPoints:['src/utils/firestoreRest.ts'],platform:'node',format:'cjs',bundle:true,write:false});
    const {readFirestoreDocRest:read,commitFirestoreWritesRest:commit}=new Function('module','fetch',
      bundle.outputFiles[0].text+'\nreturn module.exports;')({exports:{}},localFetch);
    const app=express();
    const now=Timestamp.now();
    const base={ownerUid:uid,receiptNumber:'DEMO-01',clientEmail:uid+'@example.test',clientName:'Demo',
      catalogItemId:'demo',category:'gift_cards',brand:'Demo',productName:'Fixture',region:'US',
      quantity:1,unitPrice:2,discountAmount:0,totalAmount:2,saleCurrency:'USD',paymentMethod:'WALLET',
      paymentStatus:'PAYE',fulfillmentStatus:'EN_COURS',loyaltyPointsEarned:0,refundStatus:'AUCUN',
      hexzProductId:'demo-product',createdAt:now,updatedAt:now};
    const order=id=>seed.doc('clientOrders/'+id);
    for(const id of ['manual','linked','conflict'])await order(id).create(id==='manual'?base:{...base,hexzOrderId:id});
    await seed.doc('publicCatalog/demo').create({published:true,hexzProductId:'demo-product'});
    await seed.doc('storeSettings/public').create({isPublic:true,autoFulfillHexz:false});
    const direct=bearerToken=>read({target,bearerToken,collection:'clientOrders',docId:'linked'});
    for(const token of [other,unverified]){
      const refused=await direct(token);
      assert.equal(refused.status,403);
      assert.equal(refused.data,null);
      assert.ok(!refused.errorText?.includes('maximum of 1000 expressions'));
    }
    const visible=await direct(owner);
    assert.equal(visible.status,200);
    assert.equal(visible.data.ownerUid,uid);
    console.log('PASS Auth Emulator direct Firestore reads');
    let creates=0,lookups=0;
    const commits=[];
    mountOrderDelivery(app,createVerifiedUser(token=>auth.verifyIdToken(token)),{
      target,read,commit:async request=>{
        const response=await commit(request);
        commits.push(response.ok?'OK':JSON.parse(response.errorText).error.status);
        return response;
      },
      create:async()=>{creates++;throw Error('Unexpected creation');},
      lookup:async id=>{
        lookups++;
        if(id==='conflict')await order(id).update({refundStatus:'DEMANDE'});
        const data=normalizeHexzOrder({id,status:'completed',note:buildHexzOrderNote(uid,id)});
        return {ok:true,order:{...data,codes:['synthetic-code']}};
      }
    });
    const api=await listen(app,servers);
    const post=(id,action,token)=>fetch('http://'+api+'/api/client/orders/'+id+'/'+action,{
      method:'POST',redirect:'error',headers:token?{authorization:'Bearer '+token}:{}
    });
    for(const action of ['fulfill','sync']){
      for(const [token,status] of [[null,401],['invalid',401],[unverified,403],[other,403]]){
        assert.equal((await post('linked',action,token)).status,status);
      }
    }
    assert.equal(lookups,0);
    assert.equal((await order('linked').get()).get('fulfillmentStatus'),'EN_COURS');
    console.log('PASS Auth Emulator delivery refusals');
    const manual=await post('manual','fulfill',owner);
    assert.equal(manual.status,200);
    assert.equal((await manual.json()).manualFulfillment,true);
    assert.equal((await order('manual').get()).get('fulfillmentStatus'),'EN_ATTENTE');
    const linked=await post('linked','sync',owner);
    assert.equal(linked.status,200);
    const saved=await order('linked').get();
    assert.equal(saved.get('fulfillmentStatus'),'LIVRE');
    assert.deepEqual(saved.get('deliveredCodes'),['synthetic-code']);
    console.log('PASS Auth Emulator manual delivery and synchronization');
    const conflict=await post('conflict','sync',owner);
    assert.equal(conflict.status,409);
    assert.ok(!(await conflict.text()).includes('synthetic-code'));
    const unchanged=await order('conflict').get();
    assert.equal(unchanged.get('refundStatus'),'DEMANDE');
    assert.equal(unchanged.get('fulfillmentStatus'),'EN_COURS');
    assert.equal(unchanged.get('deliveredCodes'),undefined);
    assert.equal((await post('conflict','fulfill',owner)).status,409);
    assert.deepEqual(commits,['OK','OK','FAILED_PRECONDITION']);
    assert.equal(lookups,2);
    assert.equal(creates,0);
    console.log('PASS Auth Emulator concurrent refund');
  } finally {
    for(const server of servers.reverse())await new Promise(done=>server.close(done));
    if(originalHost===undefined)delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    else process.env.FIREBASE_AUTH_EMULATOR_HOST=originalHost;
  }
}
