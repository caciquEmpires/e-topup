import {stripeConcurrency} from './stripe-concurrency.mjs';
import {combinedTrial,referralTrial,prioritizeLoyalty,stripeTrial,stripeGuardTrial} from './loyalty-trial.mjs';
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
const {initializeFirestore,connectFirestoreEmulator,terminate,doc,runTransaction,getDocFromServer,setLogLevel}=require('firebase/firestore');
import {initializeApp as adminApp,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';

const [, ,java,jar,...options]=process.argv;
const named=options[0]==='--named';
if(named)options.shift();
const experiment=options[0]==='--referral-trial';
const combined=experiment || options[0]==='--combined-trial';
if(combined)options.shift();
assert.ok(options.length<=1);
const [mode]=options;
const databaseId=named?'etopup-fixtures':'(default)';
const authDelivery=named && mode==='--auth-delivery';
const guarded=mode==='--stripe-guard-trial';
const stripeExperiment=guarded || mode==='--stripe-trial';
const percent=mode==='--percent-coupons';
const coupons=percent || mode==='--coupons';
const referrals=mode==='--referral-checkout';
const checkout=referrals || coupons || mode==='--checkout' || mode==='--checkout-trial';
const profiles=mode==='--profiles' || mode==='--profiles-trial';
assert.ok(authDelivery || stripeExperiment || checkout || profiles || mode===undefined || mode==='--loyalty' || mode==='--loyalty-trial');
if(combined)assert.ok([undefined,'--checkout','--referral-checkout','--coupons','--percent-coupons','--profiles','--loyalty'].includes(mode));
const originalAccess=!!mode && !stripeExperiment;
const trial=(combined && originalAccess) || mode==='--checkout-trial' || mode==='--loyalty-trial' || mode==='--profiles-trial';
let limits=0;
assert.equal(createHash('sha256').update(readFileSync(jar)).digest('hex'),
  '9b6498b7f62714d67f48f59b3818883cd682dbcd46b9f59511de81c97bb5166c');
const host='127.0.0.1',projectId='demo-finance-audit';
const raw=readFileSync('firestore.rules','utf8');
const original=experiment?referralTrial(raw):combined?combinedTrial(raw):raw;
const simulated=original.replace(/function isAdmin\(\) \{[^}]+\}/,block=>
  block.replace(/'[^'\s]+@[^'\s]+'/g,"'demoOperator@example.test'"));
assert.ok(simulated!==original);

// Load the service with a local db and a transparent error handler. Keep the
// SDK, transaction retries, timestamps, pricing helpers and document IDs intact.
const bundle=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export {updateClientOrderManualFulfillAdmin,submitDepositRequest,approveClientDepositAtomic,rejectClientDepositAdmin,
      requestClientOrderRefund,approveClientRefundAtomic,rejectClientRefundAtomic,
      updateClientPreferences,updateClientSecurityPin,claimReferralCodeForClient,
      requestClientAccountDeletion,createClientOrderAtomic,convertLoyaltyPointsAtomic} from './src/services/clientFirestore.ts';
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
const localRules=combined?(originalAccess?original:simulated):guarded?stripeGuardTrial(simulated):stripeExperiment?stripeTrial(simulated):trial?prioritizeLoyalty(original):originalAccess?original:simulated;
writeFileSync(join(dir,'firestore.rules'),localRules,{mode:0o600,flag:'wx'});
const child=spawn(java,['-Xmx384m','-XX:ActiveProcessorCount=2','-jar',resolve(jar),'--host',host,
  '--port',String(port),'--project_id',projectId,'--rules','firestore.rules'],{cwd:dir,stdio:['ignore','pipe','pipe']});
const closed=once(child,'close');
const watchdog=setTimeout(()=>{child.kill('SIGKILL');process.exitCode=1},95000);
const stop=()=>{child.kill('SIGTERM');process.exitCode=1};
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
const clients=[];
let admin,seed,control;
setLogLevel('silent');
function account(uid,verified=true){
  const app=initializeApp({projectId,apiKey:'demo'},uid+verified);
  const db=initializeFirestore(app,{},databaseId);
  connectFirestoreEmulator(db,host,port,{mockUserToken:{sub:uid,email:uid+'@example.test',email_verified:verified}});
  clients.push({app,db});
  const api=service(require,{exports:{}},db);
  return {...api,db,probeOrder:path=>runTransaction(db,async tx=>{
    assert.equal((await tx.get(doc(db,path))).exists(),false);
  }),read:async path=>{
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
  if(named){
    const endpoint='http://'+host+':'+port+'/emulator/v1/projects/'+projectId+'/databases/'+databaseId+':securityRules';
    const installed=await fetch(endpoint,{method:'PUT',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({rules:{files:[{name:'firestore.rules',content:localRules}]}})});
    assert.equal(installed.status,200,'Named database rules installation failed');
    control=getFirestore(admin);
  }
  seed=getFirestore(admin,databaseId);
  const operator=account('demoOperator'),unverified=account('demoOperator',false),other=account('other');
  const sentinel='clientWallets/other_USD';
  if(named){
    const fixture={ownerUid:'other',currency:'USD',balance:11};
    await control.doc(sentinel).create(fixture);
    await seed.doc(sentinel).create({...fixture,balance:23});
    assert.equal((await other.read(sentinel)).balance,23);
    await denied(unverified.read(sentinel));
    await denied(account('outsider').read(sentinel));
  }
  if(authDelivery){
    const {checkDelivery}=await import('./auth-delivery.mjs');
    await checkDelivery({admin,seed,projectId,databaseId,port});
  }
  const currencies=authDelivery?[]:['USD','DOP','HTG'];
  if(experiment)console.log('PASS referral trial only');
  else if(combined)console.log('PASS combined trial only');
  else if(stripeExperiment || trial)console.log('PASS trial only');
  if(!originalAccess)await stripeConcurrency(seed,projectId,port,currencies,databaseId);
  for(const currency of currencies) for(const units of (profiles || checkout)?[0]:originalAccess?[50,100]:[0]){
    const uid='buyer'+currency+units,client=account(uid),email=uid+'@example.test';
    const wallet='clientWallets/'+uid+'_'+currency;
    if(originalAccess){
      const now=Timestamp.now();
      const bucket='loyaltyPoints'+currency[0]+currency.slice(1).toLowerCase();
      const profile='clients/'+uid;
      await seed.doc(profile).create({uid,email,displayName:'Demo',language:'fr',theme:'light',preferredCurrency:currency,
        referralCode:'demo'+currency,referredByUid:'',referralRewarded:false,loyaltyPoints:0,photoUrl:'',phone:'',country:'Demo',
        lastOrderId:'',lastReferralOrderId:'',lastLoyaltyTxId:'',lastLoyaltyCurrency:'',
        securityPinHash:'',deletionReason:'',loyaltyPointsUsd:0,loyaltyPointsHtg:0,loyaltyPointsDop:0,[bucket]:100,
        hasSecurityPin:false,accountStatus:'ACTIF',createdAt:now,updatedAt:now});
      if(checkout){
        const key='first'+currency;
        const id='ord-'+uid.slice(0,8)+'-'+key;
        const orderPath='clientOrders/'+id;
        const item={id:'demo'+currency,category:'gift_cards',brand:'Demo',productName:'Demo',region:'demo-global',
          priceUsd:2,priceHtg:2,priceDop:2,published:true,inStock:true,availableStock:5,isPromo:false,hexzRemoved:false};
        await seed.doc('publicCatalog/'+item.id).create(item);
        await seed.doc(wallet).create({ownerUid:uid,currency,balance:9,createdAt:now,updatedAt:now});
        const before=await client.read(profile);
        const funds=await client.read(wallet);
        const input={uid,clientEmail:email,clientName:'Demo',item,saleCurrency:currency,quantity:1,unitPrice:2,
          promo:null,discountAmount:0,totalAmount:2,currentWalletBalance:9,profile:before,
          settings:{autoFulfillHexz:false,loyaltyCashbackPercent:1},idempotencyKey:key};
        assert.equal((await seed.doc(orderPath).get()).exists,false);
        // The old direct read must remain denied. Nearby receipts cannot
        // satisfy the bounded lookup, even when they belong to this buyer.
        await denied(client.probeOrder(orderPath));
        for(const suffix of ['0','1'])await seed.doc(orderPath+suffix).create({ownerUid:uid});
        const unchanged=async()=>{
          for(const path of [orderPath,'clientLedger/'+id,'clientNotifications/notif-'+id])
            assert.equal((await seed.doc(path).get()).exists,false);
          assert.deepEqual(await client.read(wallet),funds);
          assert.deepEqual(await client.read(profile),before);
        };
        await denied(other.createClientOrderAtomic(input));
        if(referrals){
          const {checkReferral}=await import('./referral-emulator.mjs');
          await checkReferral({seed,client,input,now,currency,wallet,profile,id,denied,experiment,require,service});
          continue;
        }
        if(coupons){
          const {checkCoupon}=await import('./coupon-emulator.mjs');
          await checkCoupon({percent,seed,client,input,now,currency,wallet,profile,bucket,unchanged});
          continue;
        }
        const config=seed.doc('storeSettings/public');
        for(const activeCurrencies of [currencies.filter(c=>c!==currency),[],[currency,'BAD'],currency]){
          await config.set({isPublic:true,activeCurrencies});
          await assert.rejects(client.createClientOrderAtomic({...input,settings:{...input.settings,activeCurrencies:[currency]}}),
            {code:'CURRENCY_DISABLED'});
          await unchanged();
        }
        await config.delete();
        const originalProfile=(await seed.doc(profile).get()).data();
        for(const change of [null,{uid:'other'},{accountStatus:'UNKNOWN'},{accountStatus:'SUSPENDU'}]){
          if(change)await seed.doc(profile).set({...originalProfile,...change});
          else await seed.doc(profile).delete();
          const code=change?.accountStatus==='SUSPENDU'?'ACCOUNT_SUSPENDED':'INVALID_PROFILE';
          await assert.rejects(client.createClientOrderAtomic(input),{code});
          assert.deepEqual((await seed.doc(profile).get()).data(),change?{...originalProfile,...change}:undefined);
          await seed.doc(profile).set(originalProfile);
          await unchanged();
        }
        await assert.rejects(client.createClientOrderAtomic({...input,quantity:1.1}),{code:'INVALID_QUANTITY'});
        await assert.rejects(client.createClientOrderAtomic({...input,unitPrice:1,totalAmount:1}),{code:'PRICE_CHANGED'});
        await assert.rejects(client.createClientOrderAtomic({...input,quantity:5,totalAmount:10}),{code:'INSUFFICIENT_BALANCE'});
        await assert.rejects(client.createClientOrderAtomic({...input,targetPayload:{extra:'demo'}}),{code:'INVALID_TARGET'});
        await unchanged();
        console.log('PASS scoped lookup, access, price and balance',currency);
        if(combined && currency==='USD'){
          const {checkoutRefusals}=await import('./checkout-refusals.mjs');
          const count=await checkoutRefusals({require,service,db:client.db,raw,input,unchanged});
          assert.equal(count,68);
          console.log('CHECK combined refusals',count);
        }
        let result;
        try{
          result=await client.createClientOrderAtomic(input);
        }catch(error){
          if(error.code!=='permission-denied' || !error.message.includes('maximum of 1000 expressions') ||
            !error.message.includes("for 'create'"))throw error;
          await unchanged();
          console.log('BLOCKED first checkout',currency,'write expression limit, no changes');
          process.exitCode=2;
          continue;
        }
        assert.equal(result.orderId,id);
        assert.equal(result.alreadyExists,false);
        assert.equal((await client.read(wallet)).balance,7);
        assert.equal((await client.read('clientLedger/'+id)).amount,2);
        assert.equal((await client.read(orderPath)).paymentStatus,'PAYE');
        const receipt=await client.read(orderPath);
        assert.equal(receipt.receiptNumber,result.receiptNumber);
        assert.equal(receipt.fulfillmentStatus,'EN_ATTENTE');
        assert.equal((await client.read(profile))[bucket],102);
        assert.equal((await client.read('clientNotifications/notif-'+id)).kind,'order');
        await config.set({isPublic:true,activeCurrencies:currencies.filter(c=>c!==currency)});
        const replay=await client.createClientOrderAtomic(input);
        await config.delete();
        assert.equal(replay.alreadyExists,true);
        assert.equal(replay.receiptNumber,result.receiptNumber);
        assert.equal((await client.read(wallet)).balance,7);
        assert.equal((await client.read(profile))[bucket],102);
        assert.equal((await seed.collection('clientLedger').where('ownerUid','==',uid).get()).size,1);
        console.log('PASS first checkout',currency);
        continue;
      }
      if(profiles){
        await denied(other.updateClientPreferences(uid,{language:'es'}));
        await client.updateClientPreferences(uid,{language:'es',theme:'dark',displayName:'Local'});
        const edited=await client.read(profile);
        assert.equal(edited.language,'es');
        assert.equal(edited.theme,'dark');
        assert.equal(edited.displayName,'Local');
        await client.updateClientSecurityPin(uid,true,'fixture');
        assert.equal((await client.read(profile)).hasSecurityPin,true);
        await client.updateClientSecurityPin(uid,false,'');
        assert.equal((await client.read(profile)).securityPinHash,'');
        console.log('PASS preferences and PIN',currency);
        // Never count a denied operation as a successful profile update.
        const checkUpdate=async (label,action)=>{
          const before=await client.read(profile);
          try{await action()}catch(error){
            if(error.code!=='permission-denied' || !error.message.includes('maximum of 1000 expressions'))throw error;
            assert.deepEqual(await client.read(profile),before);
            console.log('BLOCKED',label,currency,'expression limit, no changes');
            process.exitCode=2;
            return false;
          }
          return true;
        };
        const code='SPONSOR'+currency;
        await seed.doc('referralCodes/'+code).create({code,ownerUid:'sponsor'+currency,createdAt:now});
        await seed.doc('clients/sponsor'+currency).create({uid:'sponsor'+currency,loyaltyPointsUsd:7});
        assert.equal((await client.read('referralCodes/'+code)).ownerUid,'sponsor'+currency);
        await denied(client.read('clients/sponsor'+currency));
        console.log('PASS sponsor privacy',currency);
        const linked=await checkUpdate('referral',()=>client.claimReferralCodeForClient(uid,code.toLowerCase()));
        if(linked){
          assert.equal((await client.read(profile)).referredByUid,code);
          await seed.doc('referralCodes/SECOND'+currency).create({code:'SECOND'+currency,ownerUid:'second',createdAt:now});
          await denied(client.claimReferralCodeForClient(uid,'SECOND'+currency));
          console.log('PASS referral link and refusal to replace',currency);
        }
        const removed=await checkUpdate('deletion',()=>client.requestClientAccountDeletion(uid,'Demo'));
        const final=await client.read(profile);
        assert.equal(final.accountStatus,removed?'SUPPRESSION_DEMANDEE':'ACTIF');
        assert.equal(final[bucket],100);
        assert.equal(final.referredByUid,linked?code:'');
        assert.equal(final.referralRewarded,false);
        if(removed)console.log('PASS deletion request',currency);
        const key='retry'+currency;
        const id='ord-'+uid.slice(0,8)+'-'+key;
        const order={ownerUid:uid,catalogItemId:'demo',saleCurrency:currency,quantity:1,unitPrice:2,
          hexzProductId:'demo-product',hexzOrderId:'',refundStatus:'AUCUN',
          totalAmount:2,promoCode:'',discountAmount:0,targetPayloadJson:'',giftMessage:'',receiptNumber:'REC-'+currency,
          paymentMethod:'WALLET',paymentStatus:'PAYE',fulfillmentStatus:'EN_ATTENTE',createdAt:now,updatedAt:now};
        await seed.doc('clientOrders/'+id).create(order);
        const input={uid,idempotencyKey:key,item:{id:'demo'},saleCurrency:currency,quantity:1,unitPrice:2,
          totalAmount:2,promo:null,discountAmount:0};
        const retry=await client.createClientOrderAtomic(input);
        assert.equal(retry.alreadyExists,true);
        assert.equal(retry.receiptNumber,order.receiptNumber);
        assert.equal(retry.autoFulfillAllowed,false);
        const settings=seed.doc('storeSettings/public');
        for(const flag of [true,false,'true']){
          await settings.set({isPublic:true,autoFulfillHexz:flag});
          const replay=await client.createClientOrderAtomic(input);
          assert.equal(replay.autoFulfillAllowed,flag===true);
          assert.equal(replay.receiptNumber,order.receiptNumber);
        }
        await settings.delete();
        assert.deepEqual((await seed.doc('clientOrders/'+id).get()).data(),order);
        await seed.doc('clientOrders/'+id).update({receiptNumber:null});
        await assert.rejects(client.createClientOrderAtomic(input),{code:'ORDER_CONFLICT'});
        await seed.doc('clientOrders/'+id).set(order);
        await assert.rejects(client.createClientOrderAtomic({...input,quantity:2}),{code:'ORDER_CONFLICT'});
        await denied(other.createClientOrderAtomic(input));
        assert.deepEqual((await seed.doc('clientOrders/'+id).get()).data(),order);
        assert.equal((await seed.collection('clientLedger').where('ownerUid','==',uid).get()).size,0);
        console.log('PASS existing wallet order replay',currency);
        continue;
      }
      const conversion={uid,currency,currentCurrencyLoyaltyPoints:100,pointsToRedeem:units,
        currentWalletBalance:9,settings:{loyaltyRedeemPtsPerUnit:100}};
      await seed.doc(wallet).create({ownerUid:uid,currency,balance:9,createdAt:now,updatedAt:now});
      await denied(other.convertLoyaltyPointsAtomic(conversion));
      const config=seed.doc('storeSettings/public');
      for(const rate of [50,200,'100']){
        await config.set({isPublic:true,loyaltyRedeemPtsPerUnit:rate});
        await assert.rejects(client.convertLoyaltyPointsAtomic(conversion),/Taux de conversion/);
      }
      await config.delete();
      await seed.doc(profile).update({accountStatus:'SUSPENDU'});
      await assert.rejects(client.convertLoyaltyPointsAtomic(conversion),/Profil indisponible/);
      await seed.doc(profile).update({accountStatus:'ACTIF'});
      const inflated={...conversion,settings:{loyaltyRedeemPtsPerUnit:10}};
      await assert.rejects(client.convertLoyaltyPointsAtomic(inflated),/Taux de conversion/);
      // Preserve the rules-level refusal independently of the service guard.
      // Simulate a stale settings snapshot only in the disposable SDK client.
      const sdk=require('firebase/firestore');
      let submitted=false;
      const stale={...sdk,runTransaction:(db,work)=>runTransaction(db,async tx=>{
        await work({
          get:async ref=>ref.path==='storeSettings/public'?{data:()=>inflated.settings}:tx.get(ref),
          update:(...args)=>tx.update(...args),
          set:(...args)=>tx.set(...args),
        });
        submitted=true;
      })};
      const staleClient=service(name=>name==='firebase/firestore'?stale:require(name),{exports:{}},client.db);
      await denied(staleClient.convertLoyaltyPointsAtomic(inflated));
      assert.ok(submitted);
      if(combined){
        // Change the rate after all reads on attempt one. Firestore must retry
        // the transaction and the service must reject the stale confirmation.
        let attempts=0;
        const changed={...sdk,runTransaction:(db,work)=>runTransaction(db,async tx=>{
          attempts++;
          await work(tx);
          if(attempts===1)await config.set({isPublic:true,loyaltyRedeemPtsPerUnit:50});
        })};
        const retryClient=service(name=>name==='firebase/firestore'?changed:require(name),{exports:{}},client.db);
        await assert.rejects(retryClient.convertLoyaltyPointsAtomic(conversion),/Taux de conversion/);
        assert.equal(attempts,2);
        await config.delete();
      }
      assert.equal((await seed.collection('clientLedger').where('ownerUid','==',uid).get()).size,0);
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
    const input={uid,clientEmail:email,clientName:'Demo',method:{id:'manual',kind:'manual',nameFr:'Demo',currency},
      grossAmount:10,feeAmount:1,netCreditAmount:9,paymentRef:'demo-'+currency,senderName:'Demo',note:''};
    const methodRef=seed.doc('depositMethods/manual');
    const terms={...input.method,active:true,isConfigured:true,visibleInClient:true,
      minAmount:5,maxAmount:100,feePercent:5,feeFixed:0.5};
    const pending=async()=> (await seed.collection('clientDeposits').where('ownerUid','==',uid).get()).size;
    const baseline=await pending();
    if(currency==='USD'){
      const {DEFAULT_DEPOSIT_METHODS}=await import('../../src/data/clientDefaults.ts');
      const method=DEFAULT_DEPOSIT_METHODS.find(m=>m.id==='bank-usd');
      const legacy=await client.submitDepositRequest({...input,method,feeAmount:0,netCreditAmount:10});
      const saved=await client.read('clientDeposits/'+legacy);
      assert.equal(saved.status,'EN_ATTENTE');
      assert.equal(saved.netCreditAmount,10);
      await seed.doc('clientDeposits/'+legacy).delete();
    }
    for(const change of [{active:false},{isConfigured:false},{kind:'gateway'},{feePercent:'5'},
      {feeFixed:1},{accountValue:'changed'},{minAmount:11},{maxAmount:9},{currency:'OTHER'}]){
      await methodRef.set({...terms,...change});
      await assert.rejects(client.submitDepositRequest(input),/Dépôt non enregistré/);
    }
    await methodRef.set({...terms,visibleInClient:false});
    await denied(client.submitDepositRequest(input));
    await methodRef.set(terms);
    await assert.rejects(client.submitDepositRequest({...input,feeAmount:0,netCreditAmount:10}),/Dépôt non enregistré/);
    const publicConfig=seed.doc('storeSettings/public');
    await publicConfig.set({isPublic:true,activeCurrencies:currencies.filter(c=>c!==currency)});
    await assert.rejects(client.submitDepositRequest(input),/Dépôt non enregistré/);
    await publicConfig.delete();
    // Simulate a tariff change after the first transaction reads.
    const sdk=require('firebase/firestore');
    let attempts=0;
    const changed={...sdk,runTransaction:(db,work)=>runTransaction(db,async tx=>{
      attempts++;
      await work(tx);
      if(attempts===1)await methodRef.update({feeFixed:1});
    })};
    const retry=service(name=>name==='firebase/firestore'?changed:require(name),{exports:{}},client.db);
    await assert.rejects(retry.submitDepositRequest(input),/Dépôt non enregistré/);
    assert.equal(attempts,2);
    assert.equal(await pending(),baseline);
    await methodRef.set(terms);
    const submission={...input,idempotencyKey:'submit-'+currency};
    for(const change of [{idempotencyKey:'invalid/key'},{paymentRef:'x'.repeat(121)},
      {senderName:'x'.repeat(121)},{note:'x'.repeat(301)}]){
      await assert.rejects(client.submitDepositRequest({...submission,...change}),/informations de dépôt invalides/);
    }
    // Simulate a lost acknowledgement after Firestore has committed.
    const lost={...sdk,runTransaction:async(db,work)=>{
      await runTransaction(db,work);
      throw Error('Simulated lost response');
    }};
    const offline={...lost,getDocFromServer:async()=>{throw Error('Simulated offline read');}};
    const disconnected=service(name=>name==='firebase/firestore'?offline:require(name),{exports:{}},client.db);
    const uncertain={...submission,idempotencyKey:'uncertain-'+currency,paymentRef:'uncertain'};
    await assert.rejects(disconnected.submitDepositRequest(uncertain),/Simulated lost response/);
    assert.equal(await pending(),baseline+1);
    const recovered=await client.submitDepositRequest(uncertain);
    assert.equal(await pending(),baseline+1);
    assert.equal((await client.read('clientDeposits/'+recovered)).paymentRef,'uncertain');
    await seed.doc('clientDeposits/'+recovered).delete();
    const interrupted=service(name=>name==='firebase/firestore'?lost:require(name),{exports:{}},client.db);
    const id=await interrupted.submitDepositRequest(submission);
    const path='clientDeposits/'+id;
    const saved=(await seed.doc(path).get()).data();
    assert.equal(await client.submitDepositRequest(submission),id);
    for(const change of [{paymentRef:'changed'},{senderName:'changed'},{note:'changed'},
      {grossAmount:20,feeAmount:1.5,netCreditAmount:18.5}]){
      await assert.rejects(client.submitDepositRequest({...submission,...change}),/autre demande/);
    }
    await denied(other.submitDepositRequest(submission));
    assert.deepEqual((await seed.doc(path).get()).data(),saved);
    assert.equal(await pending(),baseline+1);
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
    assert.equal(await client.submitDepositRequest(submission),id);
    assert.equal((await client.read(path)).status,'APPROUVE');
    const secondInput={...input,paymentRef:'second',idempotencyKey:'second-'+currency};
    const [one,two]=await Promise.all([client.submitDepositRequest(secondInput),client.submitDepositRequest(secondInput)]);
    assert.equal(one,two);
    assert.equal(await pending(),baseline+2);
    const rejected='clientDeposits/'+one;
    const second=await operator.read(rejected);
    await operator.rejectClientDepositAdmin(second,'Demo');
    await assert.rejects(client.submitDepositRequest(secondInput),/clôturée/);
    assert.equal((await client.read(rejected)).status,'REJETE');
    assert.equal(await pending(),baseline+2);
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
    const base=(await seed.doc(orderPath).get()).data();
    const open=await operator.read(orderPath);
    const deliver=(order,giftCardCode='demo')=>operator.updateClientOrderManualFulfillAdmin({
      order,giftCardCode,fulfillmentStatus:'LIVRE'
    });
    const notices=async()=> (await seed.collection('clientNotifications').where('ownerUid','==',uid).get())
      .docs.filter(row=>row.data().kind==='order');
    const count=(await notices()).length;
    await denied(other.requestClientOrderRefund(orderId,'Demo'));
    await client.requestClientOrderRefund(orderId,'Demo');
    const request=await operator.read(orderPath);
    await assert.rejects(deliver(open),/Livraison bloquée/);
    await assert.rejects(deliver(request),/Livraison bloquée/);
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
    await assert.rejects(deliver(open),/Livraison bloquée/);
    await assert.rejects(deliver(refunded),/Livraison bloquée/);
    assert.deepEqual(await client.read(orderPath),refunded);
    assert.equal((await notices()).length,count);

    const manual='clientOrders/manual-'+currency;
    await seed.doc(manual).create({...base,receiptNumber:'MAN-'+currency,refundStatus:'REJETE',
      giftCardCode:'demo',deliveredCodes:['demo','second']});
    const review=await operator.read(manual);
    await denied(other.updateClientOrderManualFulfillAdmin({order:review,fulfillmentStatus:'LIVRE',giftCardCode:'demo'}));
    await assert.rejects(deliver({...review,deliveredCodes:['demo']}),/Livraison bloquée/);
    await assert.rejects(deliver(review,'x'.repeat(401)),/trop long/);
    assert.deepEqual(await client.read(manual),review);
    const decisions=await Promise.allSettled([deliver(review),deliver(review)]);
    assert.equal(decisions.filter(r=>r.status==='fulfilled').length,1);
    assert.match(decisions.find(r=>r.status==='rejected').reason.message,/Livraison bloquée/);
    const delivered=await client.read(manual);
    assert.equal(delivered.fulfillmentStatus,'LIVRE');
    assert.deepEqual(delivered.deliveredCodes,['demo','second']);
    await assert.rejects(deliver(review,'stale'),/Livraison bloquée/);
    assert.equal((await notices()).length,count+1);
    const code='x'.repeat(400);
    await deliver(delivered,code);
    const corrected=await client.read(manual);
    assert.equal(corrected.giftCardCode,code);
    assert.deepEqual(corrected.deliveredCodes,[code]);
    assert.equal((await notices()).length,count+2);
    assert.equal((await client.read(wallet)).balance,9);
    console.log('PASS manual delivery',currency);
  }
  if(named){
    assert.deepEqual((await control.listCollections()).map(c=>c.id),['clientWallets']);
    const docs=await control.collection('clientWallets').get();
    assert.equal(docs.size,1);
    assert.equal(docs.docs[0].ref.path,sentinel);
    assert.deepEqual(docs.docs[0].data(),{ownerUid:'other',currency:'USD',balance:11});
    console.log('PASS named database isolation');
  }
} finally {
  try {
    await Promise.all(clients.map(async({db,app})=>{await terminate(db);await deleteApp(app)}));
    if(seed)await seed.terminate();
    if(control)await control.terminate();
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
