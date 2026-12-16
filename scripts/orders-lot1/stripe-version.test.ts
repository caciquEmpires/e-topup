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

test('checkout lookup is owner scoped and cannot confuse a malformed response with absence',async t=>{
  const path='projects/demo-version/databases/(default)/documents/stripeTransactions/fixture';
  const readTime='2026-01-01T00:00:00Z';
  let response: unknown=[{readTime}];
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    const {structuredQuery:q}=JSON.parse(String(init.body));
    assert.equal(q.limit,1);
    assert.deepEqual(q.where.compositeFilter.filters.map(({fieldFilter:f}:any)=>[f.field.fieldPath,f.op,f.value]),[
      ['ownerUid','EQUAL',{stringValue:'demo'}],
      ['__name__','GREATER_THAN_OR_EQUAL',{referenceValue:path}],
      ['__name__','LESS_THAN_OR_EQUAL',{referenceValue:path}],
    ]);
    return Response.json(response);
  });
  const find=()=>store().findCheckoutTransaction('fixture','demo','local');
  assert.equal(await find(),null);
  for (response of [[],{},[{}],[{readTime,document:{}}],[{document:{name:path+'1'}}],
    [{document:{name:path,fields:{ownerUid:{stringValue:'other'}}}}]]) {
    await assert.rejects(find());
  }
});

test('a competing create never returns a fabricated successful checkout',async t=>{
  const adapter=store();
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    if(init.method==='GET')return Response.json({fields:{internalRef:{stringValue:'demo'}}});
    assert.deepEqual(JSON.parse(String(init.body)).writes[0].currentDocument,{exists:false});
    return Response.json({error:{status:'ALREADY_EXISTS'}},{status:409});
  });
  const tx=await adapter.getStripeTransaction('fixture','demo');
  assert.ok(tx);
  await assert.rejects(adapter.createStripeTransaction('fixture',tx,'demo'),StripeWriteConflict);
});

test('guarded trial preserves the Stripe predicates and fails closed on schema drift',async()=>{
  const {readFileSync}=await import('node:fs');
  const {stripeTrial,stripeGuardTrial}=await import('./loyalty-trial.mjs');
  const original=readFileSync('firestore.rules','utf8');
  const bound=stripeTrial(original);
  const guarded=stripeGuardTrial(original);
  // Reverse both moves independently, including the false branch of each guard.
  const schema=guarded.match(/function isValidStripeTransaction\(data\) \{[^;]+;/)?.[0];
  const update=guarded.match(/function stripeUpdate\(next, prev\) \{[^;]+;/)?.[0];
  assert.ok(schema && update);
  const status=schema.match(/\n        && data\.status in \[[^\]]+\](?=\n        \? )/)?.[0];
  assert.ok(status);
  const restored=schema.replace(status+'\n        ? ','\n        && ')
    .replace("\n        && isOptionalString(data, 'verificationMessage'",status+"\n        && isOptionalString(data, 'verificationMessage'")
    .replace(/ : false;$/,';');
  const predicate=update.replace(/ \? isValidStripeTransaction\(next\) : false;$/,';')
    .replace('&& isAdmin()', '&& isAdmin()\n        && isValidStripeTransaction(next)');
  assert.equal(guarded.replace(schema,restored).replace(update,predicate)===bound,true);
  assert.throws(()=>stripeGuardTrial(original.replace('function isValidStripeTransaction(data)', 'function changed(data)')));
  assert.throws(()=>stripeGuardTrial(original.replace('&& isValidStripeTransaction(incoming())\n        && incoming().ownerUid == existing().ownerUid','&& false')));
});

test('REST checkout never substitutes a different coupon or coerces malformed terms',async t=>{
  const coupon={
    code:{stringValue:'SAVE'},currency:{stringValue:'ALL'},active:{booleanValue:true},
    discountType:{stringValue:'percent'},discountValue:{doubleValue:12.5},
    maxUses:{integerValue:'1'},usedCount:{integerValue:'0'},minOrderAmount:{integerValue:'0'}
  };
  let fields:Record<string,unknown>=coupon;
  const reads=t.mock.method(globalThis,'fetch',async ()=>Response.json({fields}));
  const adapter=store();
  for(const code of ['SA/VE','SA VE','ßAVE','A'.repeat(41)])
    assert.equal(await adapter.getPromoCodeForUser(code,'fixture'),null);
  assert.equal(reads.mock.callCount(),0);
  const valid=await adapter.getPromoCodeForUser(' save ','fixture');
  assert.equal(valid?.discountValue,12.5);
  assert.equal(valid?.code,'SAVE');
  for(const change of [{code:{stringValue:'OTHER'}},{currency:{stringValue:'EUR'}},
    {discountType:{stringValue:'unknown'}},{active:{stringValue:'true'}},
    {discountValue:{stringValue:'12.5'}},{expiresAtIso:{nullValue:null}},{usedCount:{integerValue:'1'}}]){
    fields={...coupon,...change};
    assert.equal(await adapter.getPromoCodeForUser('SAVE','fixture'),null);
  }
});

test('store settings distinguish legacy absence, malformed currencies and failed reads',async t=>{
  let response=new Response(null,{status:404});
  t.mock.method(globalThis,'fetch',async ()=>response);
  const adapter=store();
  assert.deepEqual((await adapter.getPublicStoreSettings()).activeCurrencies.sort(),['DOP','HTG','USD']);
  response=Response.json({fields:{activeCurrencies:{stringValue:'USD'}}});
  assert.deepEqual((await adapter.getPublicStoreSettings()).activeCurrencies,[]);
  response=Response.json({fields:{activeCurrencies:{arrayValue:{values:[{stringValue:'HTG'}]}}}});
  assert.deepEqual((await adapter.getPublicStoreSettings()).activeCurrencies,['HTG']);
  for(const status of [403,503]){
    response=new Response(null,{status});
    await assert.rejects(adapter.getPublicStoreSettings(),/Paramètres de vente indisponibles/);
  }
});
