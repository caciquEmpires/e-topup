import test from 'node:test';
import assert from 'node:assert/strict';
import { transition, prepareNotification, simulateNotification, notificationStats } from '../../src/server/orders/fixtureActions.ts';
import { demoScope as scope } from './demo-content.ts';
import type { Policy } from '../../src/server/admin/access.ts';
const actor={uid:'demo',version:1};
const policy:Policy={...actor,revoked:false,grants:[
  {scope,effect:'allow',action:'incidents.manage'},
  {scope,effect:'allow',action:'notifications.simulate'},
  {scope,effect:'allow',action:'audit.read'}
]};
test('incident requires assignment, investigation and evidence, no automatic refund',()=>{
  const open={status:'open' as const,version:1};
  const resolve={type:'resolve' as const,proof:'a'.repeat(64)};
  assert.throws(()=>transition(open,1,resolve,scope,actor,policy,100));
  const assigned=transition(open,1,{type:'assign',uid:'demo'},scope,actor,policy,100);
  assert.throws(()=>transition(assigned,1,{type:'investigate'},scope,actor,policy,100));
  const review=transition(assigned,2,{type:'investigate'},scope,actor,policy,100);
  assert.throws(()=>transition(review,3,{...resolve,proof:''},scope,actor,policy,100));
  assert.throws(()=>transition(review,3,resolve,scope,actor,{...policy,revoked:true},100));
  assert.deepEqual(transition(review,3,resolve,scope,actor,policy,100),{
    status:'resolved',assignee:'demo',version:4,proof:resolve.proof});
});
test('in-app simulation respects consent, quota, scope, template, deduplication and revocation',()=>{
  const notice=prepareNotification('a'.repeat(64),scope,'demo-offer-v1');
  const settings={lang:'es' as const,channel:'in-app' as const,consent:true,configured:true,remaining:1};
  for(const x of [undefined,{...settings,remaining:0},{...settings,consent:false},{...settings,configured:false}])
    assert.equal(simulateNotification(notice,x,actor,policy,10).item.stage,'suppressed');
  const sent=simulateNotification(notice,settings,actor,policy,10);
  assert.match(sent.preview!,/Oferta/);
  assert.equal(sent.remaining,0);
  assert.equal(simulateNotification(sent.item,settings,actor,policy,10).preview,null);
  assert.throws(()=>simulateNotification(notice,settings,actor,{...policy,revoked:true},10));
  assert.deepEqual(notificationStats([sent.item,sent.item],actor,policy,10),{queued:0,simulated:1,suppressed:0});
  assert.throws(()=>notificationStats([{...notice,scope:{...scope,region:'other'}}],actor,policy,10));
  assert.throws(()=>notificationStats([notice,sent.item],actor,policy,10));
});
