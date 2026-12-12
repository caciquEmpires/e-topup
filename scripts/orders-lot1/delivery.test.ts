import assert from 'node:assert/strict';
import test from 'node:test';
import { observeFixtureDelivery } from '../../src/server/orders/fixtureDelivery.ts';
import { event, fixture, grant, orderPath, policy } from './proof-fixture.ts';

const {orderId,version,scope}=event;
const start={orderId,version,scope,attempt:'demo-shipment',step:'in-progress'} as const;
const finish={...start,step:'delivered'} as const;
const path='demoDeliveryEvidence/'+orderId+'/steps/';

test('Un statut déclaré ou un reçu incompatible ne permet pas une livraison', async()=>{
  const {db,rows,send,detail}=fixture();
  assert.equal((await detail())?.deliveryEvidence,'declared');
  await assert.rejects(observeFixtureDelivery(db,start),/incompatible/);
  await send();
  for(const input of [finish,{...start,scope:'other'},{...start,version:'v2'},
      {...start,attempt:'invalid'},{...start,orderId:'b'.repeat(64)}]){
    await assert.rejects(observeFixtureDelivery(db,input),/incompatible/);
  }
  rows.get('demoReceipts/'+orderId)!.amountMinor='1';
  await assert.rejects(observeFixtureDelivery(db,start),/incompatible/);
  assert.equal(rows.get(orderPath)?.delivery,'pending');
  assert.ok(!rows.has(path+start.step));
});

test('Une seule tentative, deux étapes immuables, aucune écriture financière', async()=>{
  const {db,rows,send,detail}=fixture();
  await send();
  const before=structuredClone(rows);
  assert.equal(await observeFixtureDelivery(db,start),'recorded');
  assert.equal((await detail())?.history.at(-1)?.kind,'processing');
  await assert.rejects(observeFixtureDelivery(db,{...finish,attempt:'demo-other'}),/incompatible/);
  assert.deepEqual(await Promise.all([finish,finish,start].map(input=>observeFixtureDelivery(db,input))),
    ['recorded','replay','replay']);
  const additions=[...rows].filter(([key])=>!before.has(key));
  assert.deepEqual(additions.filter(([key])=>key.startsWith(path)).map(([,row])=>row.step),['in-progress','delivered']);
  const reads=additions.filter(([key])=>key.startsWith('demoAuditScopes/'));
  assert.deepEqual(reads.map(([,row])=>row.action),['receipt.read']);
  assert.equal(additions.length,3);
  for(const [key,value] of before) if(key!==orderPath) assert.deepEqual(rows.get(key),value);
  rows.set(grant,{...policy,denyDocuments:['*']});
  const result=await detail();
  assert.equal(result?.receipt,null);
  assert.equal(rows.size,before.size+3);
  assert.equal(result?.deliveryEvidence,'fixture-confirmed');
  assert.deepEqual(result?.history.map(x=>x.kind),['created','published','confirmed','processing','delivered']);
  assert.doesNotMatch(JSON.stringify(result),/demo-shipment|receiptHash|eventKey|paymentId|attempt/i);
});

test('Une rupture du suivi retire la provenance et empêche le rejeu', async()=>{
  for(const patch of [{orderId:'b'.repeat(64)},{scope:'other'},{attempt:'demo-other'},
      {receiptHash:'b'.repeat(64)},{version:'v2'},{at:'2099-01-01T00:00:00.000Z'},null]){
    const {db,rows,send,detail}=fixture();
    await send();
    await observeFixtureDelivery(db,start);
    await observeFixtureDelivery(db,finish);
    if(patch) Object.assign(rows.get(path+finish.step)!,patch);
    else rows.delete(path+start.step);
    const result=await detail();
    assert.equal(result?.deliveryEvidence,'unknown');
    assert.equal(result?.history.at(-1)?.kind,'confirmed');
    await assert.rejects(observeFixtureDelivery(db,finish),/incompatible/);
  }
});
