// Exercise the Starter REST adapter against the disposable emulator only.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createMockUserToken} from '@firebase/util';
import {Timestamp} from 'firebase-admin/firestore';

export async function stripeConcurrency(seed,projectId,port,currencies) {
  assert.equal(projectId,'demo-finance-audit');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:'+port);
  const token=createMockUserToken({sub:'demoOperator',email:'demoOperator@example.test',email_verified:true},projectId);
  let beforeCommit;
  const localFetch=async (url,init)=>{
    const target=new URL(url);
    assert.equal(target.hostname,'firestore.googleapis.com');
    assert.ok(target.pathname.startsWith('/v1/projects/'+projectId+'/databases/'));
    if(init.method==='POST' && beforeCommit){
      const pending=beforeCommit;
      beforeCommit=undefined;
      await pending();
    }
    return fetch('http://127.0.0.1:'+port+target.pathname,{...init,redirect:'error'});
  };
  const bundle=await build({entryPoints:['src/server/stripeRestStore.ts'],format:'cjs',
    platform:'node',bundle:true,write:false});
  const {StarterTierFirestoreStripeStore,StripeWriteConflict}=new Function('module','fetch',
    bundle.outputFiles[0].text+'\nreturn module.exports;')({exports:{}},localFetch);
  const store=new StarterTierFirestoreStripeStore(projectId,'(default)');
  for(const currency of currencies){
    const uid='rest'+currency,id='manual'+currency,now=Timestamp.now();
    const wallet=seed.doc('clientWallets/'+uid+'_'+currency);
    const payment=seed.doc('stripeTransactions/'+id);
    await wallet.create({ownerUid:uid,currency,balance:9,createdAt:now,updatedAt:now});
    await payment.create({internalRef:id,flow:'wallet_topup',stripeMode:'live',livemode:true,
      ownerUid:uid,isGuest:false,customerEmail:'demo@example.test',customerName:'Demo',
      requestedCurrency:currency,requestedAmount:2,usdReferenceAmount:2,paymentMethodChoice:'card',
      estimatedFeeUsd:0,totalChargeUsd:2,stripeSessionId:'demo'+currency,status:'VERIFIE_STRIPE',
      stripePaymentStatus:'paid',testModeSimulated:false,walletCredited:false,hexzTriggered:false,
      createdAt:now,updatedAt:now});
    const read=()=>store.getStripeTransaction(id,token);
    const approve=tx=>store.approveWalletTopupLiveAtomicAdmin({tx,adminEmail:'demoOperator@example.test',adminToken:token});
    const initial=(await payment.get()).data();
    const first=await read();
    assert.ok(first);
    beforeCommit=()=>wallet.update({balance:13});
    await assert.rejects(approve(first),StripeWriteConflict);
    assert.equal((await wallet.get()).get('balance'),13);
    assert.equal((await payment.get()).get('status'),'VERIFIE_STRIPE');
    const ledger=seed.doc('clientLedger/sttop-tx-'+id);
    const notice=seed.doc('clientNotifications/notif-sttop-tx-'+id);
    for(const ref of [ledger,notice])assert.equal((await ref.get()).exists,false);
    // A fresh manual decision must retain the intervening credit.
    assert.equal((await approve(await read())).nextBalance,15);
    assert.equal((await wallet.get()).get('balance'),15);
    assert.equal((await ledger.get()).get('balanceBefore'),13);
    assert.equal((await notice.get()).exists,true);
    await read();
    await assert.rejects(store.updateStripeTransactionAdmin(id,{status:'REJETE'},token,first),StripeWriteConflict);
    assert.equal((await payment.get()).get('status'),'APPROUVE');
    // A concurrent rejection must prevent every write of a stale approval.
    const staleId='rejected'+currency;
    const rejected=seed.doc('stripeTransactions/'+staleId);
    await rejected.create({...initial,internalRef:staleId,
      stripeSessionId:'second'+currency});
    const stale=await store.getStripeTransaction(staleId,token);
    await store.updateStripeTransactionAdmin(staleId,{status:'REJETE'},token,stale);
    await assert.rejects(approve(stale),StripeWriteConflict);
    assert.equal((await rejected.get()).get('status'),'REJETE');
    assert.equal((await wallet.get()).get('balance'),15);
    for(const path of ['clientLedger/sttop-tx-', 'clientNotifications/notif-sttop-tx-']){
      assert.equal((await seed.doc(path+staleId).get()).exists,false);
    }
    console.log('PASS manual conflict',currency);
  }
}
