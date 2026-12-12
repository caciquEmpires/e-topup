import {prioritizeLoyalty} from './loyalty-trial.mjs';
// Disposable Firestore instance. Only fixture setup uses the Admin SDK.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);
const {initializeApp,deleteApp}=require('firebase/app');
const {initializeFirestore,connectFirestoreEmulator,terminate,doc,getDocFromServer,setLogLevel}=require('firebase/firestore');
import {initializeApp as adminApp,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';

const [, ,java,jar,mode]=process.argv;
assert.ok(mode===undefined || mode==='--loyalty' || mode==='--loyalty-trial');
const loyaltyOnly=!!mode;
const trial=mode==='--loyalty-trial';
let limits=0;
assert.equal(createHash('sha256').update(readFileSync(jar)).digest('hex'),
  '9b6498b7f62714d67f48f59b3818883cd682dbcd46b9f59511de81c97bb5166c');
const host='127.0.0.1',projectId='demo-finance-audit';
const original=readFileSync('firestore.rules','utf8');
const simulated=original.replace(/function isAdmin\(\) \{[^}]+\}/,block=>
  block.replace(/'[^'\s]+@[^'\s]+'/g,"'demoOperator@example.test'"));
assert.ok(simulated!==original);

// Load the service with a local db and a transparent error handler. Keep the
// SDK, transaction retries, timestamps, pricing helpers and document IDs intact.
const bundle=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export {submitDepositRequest,approveClientDepositAtomic,rejectClientDepositAdmin,
      requestClientOrderRefund,approveClientRefundAtomic,rejectClientRefundAtomic,
      convertLoyaltyPointsAtomic} from './src/services/clientFirestore.ts';
  `},
  platform:'node',format:'cjs',bundle:true,packages:'external',write:false,
  plugins:[{name:'local-only',setup(b){
    b.onLoad({filter:/\/src\/firebase\.ts$/},()=>({contents:`
      export const db=localDatabase,OperationType={},isFirestoreQuotaError=()=>false;
      export function handleFirestoreError(error){throw error}
    `}));
  }}]
});
const service=new Function('require','module','localDatabase',bundle.outputFiles[0].text+'\nreturn module.exports;');
const reservation=createServer().listen(0,host);
await once(reservation,'listening');
const {port}=reservation.address();
await new Promise(done=>reservation.close(done));
const dir=mkdtempSync(join(tmpdir(),'et-finance-'));
writeFileSync(join(dir,'firestore.rules'),trial?prioritizeLoyalty(original):loyaltyOnly?original:simulated,{mode:0o600,flag:'wx'});
const child=spawn(java,['-Xmx384m','-XX:ActiveProcessorCount=2','-jar',resolve(jar),'--host',host,
  '--port',String(port),'--project_id',projectId,'--rules','firestore.rules'],{cwd:dir,stdio:['ignore','pipe','pipe']});
const closed=once(child,'close');
const watchdog=setTimeout(()=>{child.kill('SIGKILL');process.exitCode=1},95000);
const stop=()=>{child.kill('SIGTERM');process.exitCode=1};
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
const clients=[];
let admin,seed;
setLogLevel('silent');
function account(uid,verified=true){
  const app=initializeApp({projectId,apiKey:'demo'},uid+verified);
  const db=initializeFirestore(app,{});
  connectFirestoreEmulator(db,host,port,{mockUserToken:{sub:uid,email:uid+'@example.test',email_verified:verified}});
  clients.push({app,db});
  const api=service(require,{exports:{}},db);
  return {...api,read:async path=>{
    const snap=await getDocFromServer(doc(db,path));
    assert.ok(snap.exists(),path);
    const data=snap.data();
    return {...data,id:snap.id,updatedAtIso:data.updatedAt?.toDate().toISOString()};
  }};
}
const denied=promise=>assert.rejects(promise,error=>error.code==='permission-denied');
async function race(first,second){
  const results=await Promise.allSettled([first,second]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,
    results.map(r=>r.reason?.code??r.status).join(','));
}
try{
  await new Promise((ok,fail)=>{
    const timeout=setTimeout(()=>fail(Error('Emulator startup timeout')),20000);
    let output='';
    const ready=chunk=>{
      output=(output+String(chunk)).slice(-2000);
      if(output.includes('API endpoint: http://'+host+':'+port)){
        clearTimeout(timeout);ok();
      }
    };
    child.stderr.on('data',chunk=>{if(String(chunk).includes('maximum of 1000 expressions'))limits++});
    child.stdout.on('data',ready);child.stderr.on('data',ready);
    child.once('close',()=>{clearTimeout(timeout);fail(Error('Emulator exited'))});
    child.once('error',fail);
  });
  process.env.FIRESTORE_EMULATOR_HOST=host+':'+port;
  admin=adminApp({projectId});
  seed=getFirestore(admin);
  const operator=account('demoOperator'),unverified=account('demoOperator',false),other=account('other');
  const currencies=['USD','DOP','HTG'];
  for(const currency of currencies) for(const units of loyaltyOnly?[50,100]:[0]){
    const uid='buyer'+currency+units,client=account(uid),email=uid+'@example.test';
    const wallet='clientWallets/'+uid+'_'+currency;
    if(loyaltyOnly){
      const now=Timestamp.now();
      const bucket='loyaltyPoints'+currency[0]+currency.slice(1).toLowerCase();
      const profile='clients/'+uid;
      await seed.doc(profile).create({uid,email,displayName:'Demo',language:'fr',theme:'light',preferredCurrency:currency,
        referralCode:'demo'+currency,referredByUid:'',referralRewarded:false,loyaltyPoints:0,photoUrl:'',phone:'',country:'Demo',
        lastOrderId:'',lastReferralOrderId:'',lastLoyaltyTxId:'',lastLoyaltyCurrency:'',
        securityPinHash:'',deletionReason:'',loyaltyPointsUsd:0,loyaltyPointsHtg:0,loyaltyPointsDop:0,[bucket]:100,
        hasSecurityPin:false,accountStatus:'ACTIF',createdAt:now,updatedAt:now});
      const conversion={uid,currency,currentCurrencyLoyaltyPoints:100,pointsToRedeem:units,
        currentWalletBalance:9,settings:{loyaltyRedeemPtsPerUnit:100}};
      await seed.doc(wallet).create({ownerUid:uid,currency,balance:9,createdAt:now,updatedAt:now});
      await denied(other.convertLoyaltyPointsAtomic(conversion));
      await denied(client.convertLoyaltyPointsAtomic({...conversion,settings:{loyaltyRedeemPtsPerUnit:10}}));
      assert.equal((await client.read(profile))[bucket],100);
      assert.equal((await client.read(wallet)).balance,9);
      const previous=limits;
      try{
        if(trial)await race(client.convertLoyaltyPointsAtomic(conversion),client.convertLoyaltyPointsAtomic(conversion));
        else await client.convertLoyaltyPointsAtomic(conversion);
      }catch(error){
        if(trial)throw error;
        assert.equal(error.code,'permission-denied');
        assert.ok(limits>previous,'Unexpected refusal');
        assert.equal((await client.read(profile))[bucket],100);
        assert.equal((await client.read(wallet)).balance,9);
        assert.equal((await seed.collection('clientLedger').where('ownerUid','==',uid).get()).size,0);
        console.log('BLOCKED loyalty',currency,units,'expression limit, no changes');
        process.exitCode=2;
        continue;
      }
      const points=await client.read(profile),converted=await client.read(wallet);
      assert.equal(points[bucket],100-units);
      assert.equal(converted.balance,9+units/100);
      assert.equal(converted.lastTxId,points.lastLoyaltyTxId);
      const loyalty=await client.read('clientLedger/'+converted.lastTxId);
      assert.equal(loyalty.type,'LOYALTY_CONVERSION');
      assert.equal(loyalty.amount,units/100);
      await denied(other.read('clientLedger/'+converted.lastTxId));
      await assert.rejects(client.convertLoyaltyPointsAtomic(conversion),/Solde ou points/);
      assert.equal((await seed.collection('clientLedger').where('ownerUid','==',uid).get()).size,1);
      console.log(trial?'PASS trial':'PASS original',currency,units);

      continue;
    }
    const input={uid,clientEmail:email,clientName:'Demo',method:{id:'manual',nameFr:'Demo',currency},
      grossAmount:10,feeAmount:1,netCreditAmount:9,paymentRef:'demo-'+currency,senderName:'Demo',note:''};
    const id=await client.submitDepositRequest(input);
    const path='clientDeposits/'+id;
    const deposit=await operator.read(path);
    assert.equal(deposit.status,'EN_ATTENTE');
    await denied(other.read(path));
    await denied(unverified.read(path));
    await denied(client.approveClientDepositAtomic(deposit,''));
    await race(operator.approveClientDepositAtomic(deposit,''),operator.approveClientDepositAtomic(deposit,''));
    assert.equal((await client.read(path)).status,'APPROUVE');
    const credited=await client.read(wallet);
    assert.equal(credited.balance,9);
    assert.equal((await client.read('clientLedger/'+credited.lastTxId)).amount,9);
    assert.equal((await client.read('clientNotifications/notif-'+credited.lastTxId)).kind,'deposit');
    await assert.rejects(operator.rejectClientDepositAdmin(deposit,''),/rejeté/);
    const rejected='clientDeposits/'+await client.submitDepositRequest({...input,paymentRef:'second'});
    const second=await operator.read(rejected);
    await operator.rejectClientDepositAdmin(second,'Demo');
    await assert.rejects(operator.approveClientDepositAtomic(second,''),/approuvé/);
    assert.equal((await client.read(wallet)).balance,9);
    console.log('PASS deposit',currency);

    const now=Timestamp.now();
    // Start with a paid order and matching original debit. No checkout or fulfillment calls.
    const orderId='order-'+currency,orderPath='clientOrders/'+orderId,receiptNumber='REC-'+currency;
    const initial=seed.batch();
    initial.create(seed.doc(orderPath),{ownerUid:uid,receiptNumber,clientEmail:email,clientName:'Demo',
      catalogItemId:'demo',category:'gift_cards',brand:'Demo',productName:'Fixture',region:'US',
      quantity:1,unitPrice:2.25,discountAmount:0,totalAmount:2.25,saleCurrency:currency,
      paymentMethod:'WALLET',paymentStatus:'PAYE',fulfillmentStatus:'ECHEC',loyaltyPointsEarned:0,
      refundStatus:'AUCUN',createdAt:now,updatedAt:now});
    initial.create(seed.doc('clientLedger/'+orderId),{ownerUid:uid,currency,type:'PURCHASE',direction:'DEBIT',
      amount:2.25,balanceBefore:9,balanceAfter:6.75,reference:receiptNumber,
      descriptionFr:'Test',descriptionEs:'Test',createdAt:now});
    initial.update(seed.doc(wallet),{balance:6.75,lastTxId:orderId,updatedAt:now});
    await initial.commit();
    await denied(other.requestClientOrderRefund(orderId,'Demo'));
    await client.requestClientOrderRefund(orderId,'Demo');
    const request=await operator.read(orderPath);
    await denied(client.approveClientRefundAtomic(request));
    assert.equal((await client.read(wallet)).balance,6.75);
    assert.equal((await client.read(orderPath)).refundStatus,'DEMANDE');
    await race(operator.approveClientRefundAtomic(request),operator.approveClientRefundAtomic(request));
    await assert.rejects(operator.rejectClientRefundAtomic(request),/bloqué/);
    const refunded=await client.read(orderPath),restored=await client.read(wallet);
    assert.equal(refunded.paymentStatus,'REMBOURSE');
    assert.equal(refunded.refundStatus,'APPROUVE');
    assert.equal(restored.balance,9);
    assert.equal(restored.lastTxId,'ref-'+orderId);
    const reversal=await client.read('clientLedger/'+restored.lastTxId);
    assert.equal(reversal.type,'REFUND');
    assert.equal(reversal.reference,receiptNumber);
    assert.equal(reversal.amount,2.25);
    assert.equal((await client.read('clientNotifications/notif-'+restored.lastTxId)).kind,'refund');
    await denied(other.read('clientLedger/'+restored.lastTxId));
    console.log('PASS refund',currency);
  }
} finally {
  try {
    await Promise.all(clients.map(async({db,app})=>{await terminate(db);await deleteApp(app)}));
    if(seed)await seed.terminate();
    if(admin)await deleteAdmin(admin);
  } finally {
    child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),6000);
    await closed;
    clearTimeout(timer);
    clearTimeout(watchdog);
    rmSync(dir,{recursive:true,force:true});
  }
}
