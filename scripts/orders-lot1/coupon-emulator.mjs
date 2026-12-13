// Only called from the disposable Firestore harness. Fixture setup uses seed.
// All purchases use the real client transaction with a simulated identity.
import assert from 'node:assert/strict';

export async function checkCoupon({percent,seed,client,input,now,currency,wallet,profile,bucket,unchanged}){
  const code=(percent?'PERCENT':'LAST')+currency;
  const discountAmount=percent?0.25:1;
  const totalAmount=2-discountAmount;
  const ref=seed.doc('promoCodes/'+code);
  const promo={code,active:true,currency,discountType:percent?'percent':'fixed',discountValue:percent?12.5:1,minOrderAmount:2,
    usedCount:0,maxUses:1,lastOrderId:'',createdAt:now,updatedAt:now};
  const keys=[input.idempotencyKey,'second'+currency];
  const ids=keys.map(key=>'ord-'+input.uid.slice(0,8)+'-'+key);
  const buy=idempotencyKey=>client.createClientOrderAtomic({...input,idempotencyKey,
    promo:{code:code.toLowerCase()},discountAmount,totalAmount});
  async function absent(id){
    for(const path of ['clientOrders/'+id,'clientLedger/'+id,'clientNotifications/notif-'+id])
      assert.equal((await seed.doc(path).get()).exists,false);
  }
  for(const change of [{active:'false'},{discountType:'other'},{usedCount:'0'},{expiresAtIso:null},
    {expiresAtIso:new Date(0).toISOString()},{usedCount:1},{maxUses:1000001},{minOrderAmount:-1}]){
    const invalid={...promo,...change};
    await ref.set(invalid);
    await assert.rejects(buy(keys[0]),{code:'PROMO_INVALID'});
    assert.deepEqual((await ref.get()).data(),invalid);
    await unchanged();
  }
  if(percent){
    await ref.set({...promo,discountValue:10});
    await assert.rejects(buy(keys[0]),{code:'PRICE_CHANGED'});
    assert.equal((await ref.get()).data().usedCount,0);
    await unchanged();
  }
  console.log(percent?'PASS percent refusals':'PASS coupon refusals',currency);
  await ref.set(promo);
  const results=await Promise.allSettled(keys.map(buy));
  if(results.every(r=>r.status==='rejected' && r.reason.code==='permission-denied' &&
      r.reason.message.includes('maximum of 1000 expressions'))){
    await unchanged();
    await absent(ids[1]);
    assert.deepEqual((await ref.get()).data(),promo);
    console.log(percent?'BLOCKED percent':'BLOCKED coupon',currency,'expression limit, no changes');
    process.exitCode=2;
    return;
  }
  const index=results.findIndex(r=>r.status==='fulfilled');
  assert.notEqual(index,-1);
  const winner=results[index].value;
  assert.equal(winner.alreadyExists,false);
  assert.equal(winner.orderId,ids[index]);
  const refusal=results[1-index].reason;
  // A stale commit can be denied by the rules before the SDK retries.
  // A fresh attempt below must hit the explicit exhausted-coupon check.
  assert.ok(!refusal?.message?.includes('maximum of 1000 expressions'));
  assert.ok(['permission-denied','PROMO_INVALID'].includes(refusal?.code));
  const replay=await buy(keys[index]);
  assert.equal(replay.alreadyExists,true);
  assert.equal(replay.receiptNumber,winner.receiptNumber);
  await assert.rejects(buy(keys[1-index]),{code:'PROMO_INVALID'});
  await absent(ids[1-index]);
  const saved=(await ref.get()).data();
  assert.equal(saved.usedCount,1);
  assert.equal(saved.lastOrderId,winner.orderId);
  const order=await client.read('clientOrders/'+winner.orderId);
  assert.equal(order.promoCode,code);
  assert.equal(order.discountAmount,discountAmount);
  assert.equal(order.totalAmount,totalAmount);
  assert.equal(order.fulfillmentStatus,'EN_ATTENTE');
  assert.equal((await client.read('clientLedger/'+winner.orderId)).amount,totalAmount);
  assert.equal((await client.read('clientNotifications/notif-'+winner.orderId)).kind,'order');
  assert.equal((await client.read(wallet)).balance,9-totalAmount);
  assert.equal((await client.read(profile))[bucket],101);
  console.log(percent?'PASS last percent race':'PASS last coupon race',currency);
}
