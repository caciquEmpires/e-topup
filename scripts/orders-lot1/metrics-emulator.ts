// Local-only F3. Synthetic data and aggregate cross-checks, no privileged client identity.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp,AggregateField,type Query} from 'firebase-admin/firestore';
import {initializeApp as clientApp,deleteApp as deleteClient} from 'firebase/app';
import {initializeFirestore,connectFirestoreEmulator,terminate} from 'firebase/firestore';
import {merchantOrders,merchantCards,walletBalances,measurement,defaultCommercialFilters,type MetricSource}
  from '../../src/components/admin/metricSource.ts';
import {loadMetric} from '../../src/components/admin/loadMetric.ts';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
const projectId='demo-orders-lot1',uid='demo-metrics';
const admin=initializeApp({projectId}),db=getFirestore(admin);
const client=clientApp({projectId,apiKey:'demo'},'isolated');
const web=initializeFirestore(client,{});
connectFirestoreEmulator(web,'127.0.0.1',8080,{mockUserToken:{sub:uid,email_verified:true}});
const now=Date.now();
const day=86400000;

async function aggregate(source:MetricSource){
  let q:Query=db.collection(source.path);
  for(const [field,op,value] of source.conditions)
    q=q.where(field,op,typeof value==='number'?Timestamp.fromMillis(value):value);
  const result=source.operation==='count'?(await q.count().get()).data().count:
    (await q.aggregate({balance:AggregateField.sum('balance')}).get()).data().balance;
  return measurement(source.operation,result);
}
try{
  const orders=db.collection('users').doc(uid).collection('orders');
  const stock=db.collection('users').doc(uid).collection('walletCards');
  for(let part=0;part<3;part++){
    const batch=db.batch();
    for(let i=0;i<400;i++){
      batch.create(orders.doc('demo-'+part+'-'+i),{ownerId:uid,saleCurrency:'DOP',productName:i%2?'Alpha':'Beta',
        createdAt:Timestamp.fromMillis(now-[7,30,90][part]*day)});
    }
    await batch.commit();
  }
  const seed=db.batch();
  for(const [i,fields] of [{ownerId:'demo-other'},{saleCurrency:'HTG'},{createdAt:Timestamp.fromMillis(now+1)},
    {createdAt:Timestamp.fromMillis(now-90*day-1)},{createdAt:Timestamp.fromMillis(now)}].entries()){
    seed.create(orders.doc('edge-'+i),{ownerId:uid,saleCurrency:'DOP',productName:'Alpha',createdAt:Timestamp.fromMillis(now-day),...fields});
  }
  for(const [i,status] of ['ACTIF','ACTIF','UTILISÉ','ACTIF'].entries())
    seed.create(stock.doc('card-'+i),{ownerId:i===3?'demo-other':uid,status});
  for(const [i,balance] of [0.1,0.2,200,0].entries())
    seed.create(db.collection('clientWallets').doc('demo-'+i),{balance,currency:['DOP','DOP','HTG','USD'][i],ownerUid:i===0?uid:'demo-'+i});
  await seed.commit();
  const ordersFor=(filters:Partial<typeof defaultCommercialFilters>)=>merchantOrders(uid,{...defaultCommercialFilters,...filters},now)!;
  assert.equal(await aggregate(ordersFor({days:7})),401);
  assert.equal(await aggregate(ordersFor({days:30})),801);
  assert.equal(await aggregate(ordersFor({days:90})),1201);
  assert.equal(await aggregate(ordersFor({product:' Alpha '})),401);
  assert.equal(await aggregate(ordersFor({currency:'HTG'})),1);
  assert.equal(await aggregate(ordersFor({currency:'USD'})),0);
  assert.equal(await aggregate(merchantCards(uid)!),2);
  assert.equal(await aggregate(walletBalances(uid,'DOP')!),0.30);
  assert.equal(await aggregate(walletBalances(uid,'HTG')!),200);
  assert.equal(await aggregate(walletBalances(uid,'USD')!),0);
  assert.equal(await loadMetric(web,merchantCards(uid)!),2);
  const personal=walletBalances(uid,'DOP')!;
  personal.conditions.push(['ownerUid','==',uid]);
  assert.equal(await loadMetric(web,personal),0.10);
  for(const source of [ordersFor({}),merchantCards('demo-other')!,walletBalances(uid,'DOP')!])
    await assert.rejects(loadMetric(web,source),{code:'permission-denied'});
  console.log('PASS F3 1205 commandes, périodes, propriétaire, produit, 3 devises, stock et 3 refus SDK client');
}finally{await terminate(web);await deleteClient(client);await db.terminate();await deleteApp(admin);}
