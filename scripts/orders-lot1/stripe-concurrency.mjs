// Exercise the Starter REST adapter against the disposable emulator only.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createMockUserToken} from '@firebase/util';
import {Timestamp} from 'firebase-admin/firestore';

export async function stripeConcurrency(seed,projectId,port,currencies,databaseId='(default)') {
  assert.equal(projectId,'demo-finance-audit');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:'+port);
  const token=createMockUserToken({sub:'demoOperator',email:'demoOperator@example.test',email_verified:true},projectId);
  let beforeCommit;
  let orderLimit=false;
  const localFetch=async (url,init)=>{
    const target=new URL(url);
    assert.equal(target.hostname,'firestore.googleapis.com');
    assert.ok(target.pathname.startsWith('/v1/projects/'+projectId+'/databases/'+databaseId+'/'));
    if(init.method==='POST' && beforeCommit){
      const pending=beforeCommit;
      beforeCommit=undefined;
      await pending();
    }
    const response=await fetch('http://127.0.0.1:'+port+target.pathname,{...init,redirect:'error'});
    if(init.method==='POST' && response.status===403){
      const message=(await response.clone().json()).error.message;
      orderLimit=/maximum of 1000 expressions to evaluate has been reached\. for 'create' @ L\d+/.test(message);
    }
    return response;
  };
  const bundle=await build({entryPoints:['src/server/stripeRestStore.ts'],format:'cjs',
    platform:'node',bundle:true,write:false});
  const {StarterTierFirestoreStripeStore,StripeWriteConflict,StripeRuleLimit}=new Function('module','fetch',
    bundle.outputFiles[0].text+'\nreturn module.exports;')({exports:{}},localFetch);
  const store=new StarterTierFirestoreStripeStore(projectId,databaseId);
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
    // Use the same versioned REST operation for every refusal. Check that the
    // emulator actually denied access rather than hitting its expression cap.
    const owner=createMockUserToken({sub:uid,email:'buyer@example.test',email_verified:true},projectId);
    const unverified=createMockUserToken({sub:'demoOperator',email:'demoOperator@example.test',email_verified:false},projectId);
    assert.equal(await store.findCheckoutTransaction(id+'Missing',uid,owner),null);
    assert.equal((await store.findCheckoutTransaction(id,uid,owner))?.id,id);
    await assert.rejects(store.findCheckoutTransaction(id,uid,unverified));
    for(const actor of [owner,unverified]){
      await assert.rejects(store.updateStripeTransactionAdmin(id,{status:'APPROUVE'},actor,first),
        /Échec de validation Firestore \(403\)/);
      assert.deepEqual((await payment.get()).data(),initial);
    }
    console.log('PASS Stripe refusals',currency);
    let inconclusive=false;
    for(const patch of [{ownerUid:'other'},{flow:'guest_product'},{stripeMode:'test'},
      {livemode:false},{status:'INVALID'},{unexpected:true}]){
      await assert.rejects(store.updateStripeTransactionAdmin(id,patch,token,first),error=>{
        if(error instanceof StripeRuleLimit){
          inconclusive=true;
          return true;
        }
        return error.message==='Échec de validation Firestore (403).';
      });
      assert.deepEqual((await payment.get()).data(),initial);
    }
    if(inconclusive){
      console.log('BLOCKED Stripe fields',currency,'expression limit, no changes');
      process.exitCode=2;
    }else console.log('PASS Stripe fields',currency);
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

    for(const guest of [true,false]){
      const flow=guest?'guest_product':'client_product';
      const txId=flow+currency, orderId='stord-'+txId;
      const product=seed.doc('stripeTransactions/'+txId);
      const order=seed.doc('clientOrders/'+orderId);
      const notification=seed.doc('clientNotifications/notif-'+orderId);
      await product.create({...initial,internalRef:txId,flow,isGuest:guest,ownerUid:guest?'guest':uid,
        catalogItemId:'demo-item',quantity:2,unitPrice:1,stripeSessionId:'demo-'+txId});
      const decide=tx=>store.approveProductOrderLiveAtomicAdmin({tx,orderId,receiptNumber:txId,
        fulfillmentStatus:'EN_ATTENTE',adminEmail:'demoOperator@example.test',adminToken:token});
      const before=(await product.get()).data();
      const current=await store.getStripeTransaction(txId,token);
      orderLimit=false;
      try {
        assert.equal((await decide(current)).orderId,orderId);
      } catch(error) {
        if(!orderLimit || !(error instanceof StripeRuleLimit))throw error;
        assert.deepEqual((await product.get()).data(),before);
        assert.equal((await order.get()).exists,false);
        assert.equal((await notification.get()).exists,false);
        assert.equal((await wallet.get()).get('balance'),15);
        console.log('BLOCKED',flow,currency,'expression limit, no changes');
        process.exitCode=2;
        continue;
      }
      const saved=(await order.get()).data();
      assert.deepEqual([saved.ownerUid,saved.saleCurrency,saved.totalAmount,saved.quantity,
        saved.paymentMethod,saved.paymentStatus,saved.fulfillmentStatus],
        [guest?'guest':uid,currency,2,2,'STRIPE','PAYE','EN_ATTENTE']);
      const validated=(await product.get()).data();
      assert.deepEqual([validated.status,validated.createdOrderId,validated.hexzTriggered],['APPROUVE',orderId,false]);
      const message=await notification.get();
      assert.equal(message.exists,!guest);
      if(!guest)assert.equal(message.get('ownerUid'),uid);
      await assert.rejects(decide(current),StripeWriteConflict);
      assert.deepEqual((await order.get()).data(),saved);
      assert.equal((await wallet.get()).get('balance'),15);
      console.log('PASS',flow,currency);
    }
  }
}
