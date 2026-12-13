import test from 'node:test';
import assert from 'node:assert/strict';
import {StarterTierFirestoreStripeStore, StripeWriteConflict} from '../../src/server/stripeRestStore.ts';
import {buildFirestoreUpdateWrite} from '../../src/utils/firestoreRest.ts';

const target={projectId:'demo-version',databaseId:'(default)'};
const store=()=>new StarterTierFirestoreStripeStore(target.projectId,target.databaseId);
test('a missing Firestore revision cannot authorize a decision',async t=>{
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    assert.equal(init.method,'GET');
    return Response.json({fields:{updatedAt:{timestampValue:'2026-01-01T00:00:00Z'}}});
  });
  const adapter=store();
  const tx=await adapter.getStripeTransaction('fixture','demo');
  assert.ok(tx);
  await assert.rejects(adapter.updateStripeTransactionAdmin(tx.id,{status:'REJETE'},'demo',tx),StripeWriteConflict);
  assert.throws(()=>buildFirestoreUpdateWrite({target,collection:'test',docId:'fixture',patchFields:{},
    existsPrecondition:true,updateTimePrecondition:'2026-01-01T00:00:00Z'}));
});

test('product order pins the exact server revision and never retries a conflict',async t=>{
  const updateTime='2026-01-01T00:00:00.123456Z';
  let commits=0;
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    if(init.method==='GET')return Response.json({fields:{isGuest:{booleanValue:true}},updateTime});
    commits++;
    const {writes}=JSON.parse(String(init.body));
    assert.equal(writes.length,2);
    assert.deepEqual(writes[0].currentDocument,{exists:false});
    assert.deepEqual(writes[1].currentDocument,{updateTime});
    return Response.json({error:{status:'FAILED_PRECONDITION'}},{status:400});
  });
  const adapter=store();
  const tx=await adapter.getStripeTransaction('fixture','demo');
  assert.ok(tx);
  assert.equal(JSON.stringify(tx).includes(updateTime),false);
  await assert.rejects(adapter.updateStripeTransactionAdmin('another',{},'demo',tx),StripeWriteConflict);
  await assert.rejects(adapter.approveProductOrderLiveAtomicAdmin({tx,orderId:'demo-order',receiptNumber:'sample',
    fulfillmentStatus:'EN_ATTENTE',adminEmail:'demo@example.test',adminToken:'demo'}),StripeWriteConflict);
  assert.equal(commits,1);
});

test('Stripe emulator variant is reversible and confined to its update predicate',async()=>{
  const {readFileSync}=await import('node:fs');
  const {stripeTrial}=await import('./loyalty-trial.mjs');
  const original=readFileSync('firestore.rules','utf8');
  const variant=stripeTrial(original);
  const start=original.indexOf('allow update: if ',original.indexOf('match /stripeTransactions/{txId}'));
  const end=original.indexOf(';',start);
  const expression=original.slice(start+'allow update: if '.length,end)
    .replaceAll('incoming()','next').replaceAll('existing()','prev');
  const bound='function stripeUpdate(next, prev) {\n        return '+expression+
    ';\n      }\n      allow update: if stripeUpdate(incoming(), existing())';
  assert.ok(start>0 && end>start && variant===original.slice(0,start)+bound+original.slice(end));
});
