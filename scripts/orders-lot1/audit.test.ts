import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture,grant,policy,event} from './proof-fixture.ts';
import {area,risk} from '../../src/server/admin/demoAudit.ts';

const key=area({entity:'entity',market:'market',region:'global',currency:'USD'});
const path='demoAuditScopes/'+key;
test('Journal masqué, preuve et consultation corrélées, conflits dédupliqués',async()=>{
  const {rows,send,detail}=fixture();
  await send();
  await send();
  const code=(await detail())?.receipt?.code;
  assert.ok(code);
  rows.set(grant,{...policy,denyDocuments:['*']});
  assert.equal((await detail())?.receipt,null);
  for(const paymentId of ['other','other','third']) assert.equal(await send({paymentId}),'review');
  const events=[...rows].filter(([k])=>k.startsWith(path+'/events/')).map(([,v])=>v);
  assert.deepEqual(events.map(e=>e.action),['payment.confirmed','receipt.read','incident.open','incident.open']);
  assert.equal(new Set(events.map(e=>e.correlation)).size,1);
  assert.doesNotMatch(JSON.stringify(events),/reader|customer|paymentId|demo-proof|attempt|eventKey/);
  for(const raw of [event.orderId,code]) assert.ok(!JSON.stringify(events).includes(raw));
  assert.equal(rows.get(path)?.active,2);
  assert.equal(rows.get(path)?.suspended,true);
  assert.ok(![...rows.keys()].some(k=>/demoRefundIntents|demoRefundLedger|clientWallets/.test(k)));
});

test('Une mesure absente reste indisponible et une mesure incohérente est refusée',()=>{
  assert.equal(risk(undefined),null);
  const valid={active:1,suspended:true,version:1,updated:Date.now()};
  for(const invalid of [{active:-1},{suspended:false},{updated:null},{version:0},{active:1.1}]){
    assert.throws(()=>risk({...valid,...invalid}));
  }
  assert.deepEqual(risk({...valid,private:'hidden'}),valid);
});

test('La fermeture du dernier incident garde la suspension et interdit un compteur négatif',async()=>{
  const {db,rows,send}=fixture();
  await send();
  await send({paymentId:'other'});
  const {changeRisk}=await import('../../src/server/admin/demoAudit.ts');
  const scope={entity:'entity',market:'market',region:'global',currency:'USD'} as const;
  await db.runTransaction(tx=>changeRisk(db,tx,scope,-1));
  assert.equal(rows.get(path)?.active,0);
  assert.equal(rows.get(path)?.suspended,true);
  await assert.rejects(db.runTransaction(tx=>changeRisk(db,tx,scope,-1)));
  assert.equal(rows.get(path)?.version,2);
});
