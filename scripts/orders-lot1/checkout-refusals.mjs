// Only for the disposable emulator. Modify one pending write in the SDK
// transaction, leaving all other writes and transaction retries intact.
import assert from 'node:assert/strict';

export async function checkoutRefusals({require,service,db,raw,input,unchanged}) {
  const sdk=require('firebase/firestore');
  let count=0;
  async function reject(collection,field,change) {
    let touched=false;
    const patched={...sdk,runTransaction:(database,work,options)=>
      sdk.runTransaction(database,tx=>work({
        get:ref=>tx.get(ref),
        ...Object.fromEntries(['set','update'].map(method=>[method,(ref,data,...rest)=>{
          if(ref.parent.id===collection){
            touched=true;
            data={...data};
            if(change!==undefined)data[field]=change;
            else if(method==='update')data[field]=sdk.deleteField();
            else {
              assert.ok(Object.hasOwn(data,field));
              delete data[field];
            }
          }
          return tx[method](ref,data,...rest);
        }]))
      }),options)};
    const client=service(name=>name==='firebase/firestore'?patched:require(name),{exports:{}},db);
    await assert.rejects(client.createClientOrderAtomic(input),err=>
      err.code==='permission-denied' && !err.message.includes('maximum of 1000 expressions'),
      collection+'.'+field);
    assert.ok(touched);
    await unchanged();
    count++;
  }
  for(const [schema,collection] of Object.entries({
    Profile:'clients',Wallet:'clientWallets',Order:'clientOrders',
    LedgerEntry:'clientLedger',Notification:'clientNotifications'
  })){
    const fn=raw.split('function isValidClient'+schema+'(')[1].split(';')[0];
    const keys=fn.split('hasAll([')[1].split(']')[0];
    for(const [,field] of keys.matchAll(/'(\w+)'/g))await reject(collection,field);
    await reject(collection,'unexpected',true);
  }
  for(const value of [null,123,'x'.repeat(141)])await reject('clientOrders','giftMessage',value);
  await reject('clientOrders','discountAmount',1);
  return count;
}
