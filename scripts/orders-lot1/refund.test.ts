import assert from 'node:assert/strict';
import test from 'node:test';
import {scenario,evidence,file,order} from './refund-scenario.ts';
import {orderPath,policy} from './proof-fixture.ts';
import {observeFixtureDelivery} from '../../src/server/orders/fixtureDelivery.ts';

async function setup(t:import('node:test').TestContext){
  const sample=await scenario();
  t.after(()=>{sample.close();});
  return sample;
}
test('Demande et accord en concurrence, réponse ambiguë et rapprochement unique',async t=>{
  const {post,rows,intent,ledger,db}=await setup(t);
  const pair=async(fn:()=>Promise<Response>)=>{
    const responses=await Promise.all([fn(),fn()]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  };
  await pair(()=>post('request','request',0));
  const {snapshot,summary}=await (await post('approve','inspect',1)).json();
  assert.equal(summary.amountMinor,'1200');
  assert.equal(summary.method,'stripe-double');
  assert.doesNotMatch(JSON.stringify(summary),/customer|checkout|paymentId|eventKey/);
  assert.equal((await post('execute','execute',1,{snapshot})).status,409);
  await pair(()=>post('approve','approve',1,{snapshot,confirm:true}));
  assert.equal(rows.get(intent)?.state,'reserved');
  await pair(()=>post('execute','execute',2,{snapshot}));
  assert.equal(rows.get(intent)?.state,'uncertain');
  assert.equal((await post('execute','execute',3,{snapshot})).status,409);
  await assert.rejects(observeFixtureDelivery(db,{scope:'demo',version:'v1',attempt:'demo-x',orderId:order,step:'in-progress'}));
  assert.equal((await post('execute','reconcile',3,{snapshot})).status,409);
  assert.equal(rows.has(ledger),false);
  assert.equal(rows.get(orderPath)?.refundHold,true);
  Object.assign(rows.get(evidence)!,{resultSnapshot:snapshot,result:'confirmed'});
  await pair(()=>post('execute','reconcile',3,{snapshot}));
  assert.equal(rows.get(ledger)?.amount,'1200');
  assert.equal(rows.get(intent)?.state,'confirmed');
  assert.equal(rows.get(file)?.status,'confirmed');
  assert.equal((await post('request','request',0)).status,409);
  assert.equal([...rows.keys()].filter(k=>k.startsWith(file+'/audit/')).length,4);
});
test('Refus explicite, session récente, second facteur, refus de commande et séparation',async t=>{
  const {post,session,rows,intent}=await setup(t);
  const {snapshot}=await (await post('request','request',0)).json();
  const approve=()=>post('approve','approve',1,{confirm:true,snapshot});
  assert.equal((await post('approve','approve',1,{snapshot})).status,400);
  assert.equal((await post('approve','approve',1,{snapshot,confirm:true,amount:'42'})).status,400);
  assert.equal((await post('approve','approve',1,{snapshot:'x',confirm:true})).status,409);
  assert.equal((await post('request','approve',1,{confirm:true,snapshot})).status,404);
  rows.set('demoRefundPolicies/request',{...rows.get('demoRefundPolicies/approve'),uid:'request'});
  assert.equal((await post('request','approve',1,{confirm:true,snapshot})).status,409);
  session.age=301;
  assert.equal((await approve()).status,404);
  session.age=0;session.mfa=false;
  assert.equal((await approve()).status,404);
  session.mfa=true;
  rows.set('ordersOperatorPolicies/approve',{...policy,denyOrders:[order]});
  assert.equal((await approve()).status,404);
  rows.set('ordersOperatorPolicies/approve',policy);
  assert.equal((await post('approve','reject',1,{snapshot})).status,400);
  assert.equal((await post('approve','reject',1,{snapshot,reason:'incorrect'})).status,200);
  assert.equal(rows.get(file+'/audit/2')?.reason,'incorrect');
  assert.equal(rows.has(intent),false);
  assert.equal((await approve()).status,409);
});
test('Le plafond, le litige, les engagements et les nouvelles preuves bloquent l’exécution',async t=>{
  const {post,rows,send,intent}=await setup(t);
  const {snapshot}=await (await post('request','request',0)).json();
  assert.equal((await post('approve','approve',1,{snapshot,confirm:true})).status,200);
  const run=()=>post('execute','execute',2,{snapshot});
  const original=rows.get(evidence)!;
  for(const change of [{disputed:true},{limitMinor:'1199'},{confirmedMinor:'1'},{engagedMinor:'1'},
    {policyVersion:'p2'},{version:'v2'},{line:'other'},{verified:false},{reference:'c'.repeat(64)}]){
    rows.set(evidence,{...original,...change});
    assert.equal((await run()).status,409);
  }
  rows.set(evidence,original);
  const rights=rows.get('demoRefundPolicies/approve')!;
  rows.set('demoRefundPolicies/approve',{...rights,revoked:true});
  assert.equal((await run()).status,404);
  rows.set('demoRefundPolicies/approve',rights);
  assert.equal(await send({eventId:'new'}),'review');
  assert.equal((await run()).status,409);
  assert.equal(rows.get(intent)?.state,'reserved');
});
test('Un refus du double lié à la référence libère la réservation sans compensation',async t=>{
  const {post,rows,ledger}=await setup(t);
  const {snapshot}=await (await post('request','request',0)).json();
  assert.equal((await post('approve','approve',1,{snapshot,confirm:true})).status,200);
  assert.equal((await post('execute','execute',2,{snapshot})).status,200);
  Object.assign(rows.get(evidence)!,{resultSnapshot:'wrong',result:'failed'});
  assert.equal((await post('execute','reconcile',3,{snapshot})).status,409);
  rows.get(evidence)!.resultSnapshot=snapshot;
  assert.equal((await post('execute','reconcile',3,{snapshot})).status,200);
  assert.equal(rows.get(orderPath)?.refundHold,false);
  assert.equal(rows.has(ledger),false);
});

test('Une approbation absente, altérée ou expirée conserve le montant bloqué',async t=>{
  const {post,rows,intent,ledger}=await setup(t);
  const {snapshot}=await (await post('request','request',0)).json();
  assert.equal((await post('approve','approve',1,{snapshot,confirm:true})).status,200);
  const path=file+'/audit/2';
  const approved=rows.get(path)!;
  const original=rows.get(intent)!;
  const run=()=>post('execute','execute',2,{snapshot});
  rows.delete(path);
  assert.equal((await run()).status,409);
  rows.set(path,{...approved,confirmed:false});
  assert.equal((await run()).status,409);
  const at=Date.now()-301000;
  rows.set(path,{...approved,at,authenticatedAt:at});
  rows.set(intent,{...original,approvedAt:at});
  assert.equal((await run()).status,409);
  rows.set(path,approved);
  for(const change of [{amount:'1199'},{method:'bank-double'},{currency:'HTG'},{order:'other'}]){
    rows.set(intent,{...original,...change});
    assert.equal((await run()).status,409);
  }
  assert.equal(rows.get(orderPath)?.refundHold,true);
  assert.equal(rows.has(ledger),false);
});
