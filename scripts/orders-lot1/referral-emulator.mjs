// Disposable named database. Only the seed account may inspect both profiles.
import assert from 'node:assert/strict';

export async function checkReferral({seed,client,input,now,currency,wallet,profile,id,denied}){
  const code='SPONSOR'+currency,ownerUid='sponsor'+currency;
  const sponsor='clients/'+ownerUid;
  const notice='clientNotifications/notif-ref-'+id;
  const mapping=seed.doc('referralCodes/'+code);
  const buyer=seed.doc(profile);
  const original=(await buyer.get()).data();
  await seed.doc(sponsor).create({...original,uid:ownerUid,email:ownerUid+'@example.test',
    referralCode:code,loyaltyPointsUsd:7});
  await denied(client.read(sponsor));
  await mapping.create({code:'OTHER',ownerUid,createdAt:now});
  const claim=value=>client.claimReferralCodeForClient(input.uid,value);
  await assert.rejects(claim(code),/Code de parrainage invalide/);
  await mapping.update({code});
  await assert.rejects(claim('SPON/SOR'+currency),/Code de parrainage invalide/);
  assert.deepEqual((await buyer.get()).data(),original);
  // Separate checkout from the independently tested link operation.
  await buyer.update({referredByUid:code});
  await seed.doc('storeSettings/public').set({isPublic:true,autoFulfillHexz:false,
    dopPerUsd:1,htgPerUsd:1,referralMinOrderUsd:1,referralBonusUsd:0.1,referralWindowDays:7});
  const paths=[profile,wallet,sponsor,notice,'clientOrders/'+id,'clientLedger/'+id,'clientNotifications/notif-'+id];
  const snapshot=async()=>Promise.all(paths.map(async path=>(await seed.doc(path).get()).data()));
  const before=await snapshot();
  const buy=()=>client.createClientOrderAtomic(input);
  let result;
  try{result=await buy();}
  catch(error){
    if(error.code!=='permission-denied'||!error.message.includes('maximum of 1000 expressions'))throw error;
    assert.deepEqual(await snapshot(),before);
    process.exitCode=2;
    console.log('BLOCKED referral checkout',currency,'expression limit, no changes');
    return;
  }
  assert.equal(result.orderId,id);
  assert.equal(result.alreadyExists,false);
  const after=await snapshot();
  const [account,funds,recipient,notification,order,ledger,confirmation]=after;
  assert.equal(account.referralRewarded,true);
  assert.equal(funds.balance,7);
  assert.equal(recipient.loyaltyPointsUsd,17);
  assert.equal(recipient.lastReferralOrderId,id);
  assert.equal(notification.ownerUid,ownerUid);
  assert.equal(notification.kind,'loyalty');
  assert.equal(order.paymentStatus,'PAYE');
  assert.equal(ledger.amount,2);
  assert.equal(confirmation.ownerUid,input.uid);
  await denied(client.read(notice));
  assert.equal((await buy()).alreadyExists,true);
  assert.deepEqual(await snapshot(),after);
  console.log('PASS referral checkout and replay',currency);
}
