import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openMerchantStore} from '../../src/server/admin/merchantStore.ts';
import type {Scope,Policy,Right} from '../../src/server/admin/access.ts';
import type {Statement} from '../../src/server/admin/walletReport.ts';
import {pendingMetric} from '../../src/components/admin/pendingMetric.ts';
import {walletBalances} from '../../src/components/admin/metricSource.ts';

function fixture(){
  const dir=mkdtempSync(join(tmpdir(),'merchant-'));
  const file=join(dir,'db');
  const scope:Scope={entity:'test',market:'test',region:'test',currency:'USD'};
  const actor={uid:'fixture-operator',version:1};
  const rights:Right[]=['audit.read','extensions.manage','wallets.reconcile','finance.export'];
  const policy:Policy={...actor,revoked:false,grants:rights.map(action=>({action,effect:'allow',scope}))};
  const statement:Statement={scope,opening:1,previousTxId:'a',complete:true,
    wallet:{ownerUid:'sample',id:'sample_USD',currency:'USD',balance:1.25,lastTxId:'b'},
    entries:[{id:'b',ownerUid:'sample',currency:'USD',direction:'CREDIT',amount:0.25,
      type:'DEPOSIT',balanceBefore:1,balanceAfter:1.25}]};
  const current=()=>({actor,policy});
  const open=()=>openMerchantStore(file,{current,snapshot:()=>({principal:current(),statements:[statement]})});
  return {file,scope,actor,policy,statement,open,clean:()=>rmSync(dir,{recursive:true,force:true})};
}
test('Registre durable, conflit entre connexions, permissions et journal',()=>{
  const f=fixture(), a=f.open(), b=f.open(), s=f.scope;
  try {
    assert.throws(()=>a.change(s,0,'catalog',false));
    assert.throws(()=>a.change(s,0,'core',false));
    assert.throws(()=>a.change(s,0,'stripe' as never,true));
    assert.equal(a.change(s,0,'statistics',false).revision,1);
    assert.throws(()=>b.change(s,0,'statistics',true));
    assert.equal(b.change(s,1,'statistics',false).revision,1);
    assert.throws(()=>b.registry({...s,market:'foreign'}));
    f.policy.revoked=true;
    assert.throws(()=>b.change(s,1,'statistics',true));
    assert.throws(()=>b.history(s));
    f.policy.revoked=false;
    a.close(); b.close();
    const c=f.open();
    try {
      assert.equal(c.registry(s).active.includes('statistics'),false);
      assert.equal(c.history(s).length,1);
      assert.equal(c.history(s,1).length,0);
      assert.equal(c.change(s,1,'statistics',true).revision,2);
    } finally { c.close(); }
  } finally { f.clean(); }
});
test('Rapprochement, CSV minimisé, refus et séparation des périmètres',()=>{
  const f=fixture(), a=f.open(), s=f.scope;
  try {
    assert.match(String(a.report(s,true)),/USD,1.00,0.25,0.00,1.25,1.25,0.00,matched,/);
    f.statement.wallet.balance=2;
    assert.match(JSON.stringify(a.report(s)),/review/);
    f.policy.grants.pop();
    assert.throws(()=>a.report(s,true));
    f.statement.scope={...s,entity:'other'};
    assert.throws(()=>a.report(s));
    assert.equal(a.history(s).length,2);
    assert.doesNotMatch(JSON.stringify(a.history(s)),/fixture-operator|sample|1\.25/);
  } finally {a.close();f.clean();}
});
test('Panne de journal : aucun export ni changement partiel',()=>{
  const f=fixture(), a=f.open();
  try {
    const db=new DatabaseSync(f.file);
    db.exec('DROP TABLE events'); db.close();
    assert.throws(()=>a.report(f.scope,true));
    assert.throws(()=>a.change(f.scope,0,'statistics',false));
    assert.equal(a.registry(f.scope).revision,0);
  } finally {a.close();f.clean();}
});
test('Cache en vol uniquement, sans fuite entre sessions ni échec mémorisé',async()=>{
  let calls=0;
  const read=async()=>++calls;
  const source=walletBalances('a','USD')!;
  const results=await Promise.all(Array.from({length:20},()=>pendingMetric(source,read)));
  assert.deepEqual(results,Array(20).fill(1));
  assert.equal(await pendingMetric(source,read),2);
  await Promise.all([pendingMetric(source,read),pendingMetric(walletBalances('b','USD')!,read)]);
  assert.equal(calls,4);
  await assert.rejects(pendingMetric(source,async()=>{throw Error('denied')}));
  assert.equal(await pendingMetric(source,read),5);
});

test('Révocation pendant la lecture du relevé : pas de CSV',()=>{
  const f=fixture();
  let calls=0;
  const principal={actor:f.actor,policy:f.policy};
  const a=openMerchantStore(f.file,{
    current:()=>++calls===1?principal:{actor:f.actor,policy:undefined},
    snapshot:()=>({principal,statements:[f.statement]})
  });
  try {assert.throws(()=>a.report(f.scope,true),/Accès refusé/);}
  finally {a.close();f.clean();}
});

import type {Principal} from '../../src/server/admin/merchantStore.ts';

function delegationFixture(){
  const f=fixture(), scope=f.scope, uid='sample-analyst';
  f.policy.grants.push({action:'roles.manage',scope,effect:'allow'});
  const policy:Policy={uid,version:1,revoked:false,grants:[]};
  const profile={policy,eligible:true,owner:false,locked:false,scope};
  const directory={recipient:(id:string)=>id===uid?profile:undefined, managerByHash:()=>f.policy};
  const manager:Principal={actor:f.actor,policy:f.policy,authTime:Date.now(),secondFactor:true};
  const analyst:Principal={actor:{uid,version:1},delegatedRole:'analyst',policy:undefined};
  const open=(session:Principal,hook=()=>{})=>openMerchantStore(f.file,{
    directory,current:()=>session,snapshot:()=>{hook();return {principal:session,statements:[f.statement]};}
  });
  return {...f,uid,profile,manager,analyst,connect:open};
}

test('A1 · persistance, lecture limitée, refus de redélégation et révocation concurrente',()=>{
  const f=delegationFixture(), m=f.connect(f.manager);
  const a=f.connect(f.analyst), end=Date.now()+60000;
  try {
    assert.throws(()=>a.report(f.scope));
    assert.equal(m.inspectRole(f.uid,'analyst').revision,0);
    assert.equal(m.changeRole(f.uid,'analyst',0,end).revision,1);
    assert.throws(()=>m.changeRole(f.uid,'analyst',0,end),/Révision/);
    assert.match(JSON.stringify(a.report(f.scope)),/matched/);
    assert.throws(()=>a.report(f.scope,true));
    assert.throws(()=>a.report({...f.scope,market:'other'}));
    assert.throws(()=>a.history(f.scope));
    assert.throws(()=>a.changeRole(f.uid,'analyst',1,null));
    const b=f.connect(f.analyst,()=>m.changeRole(f.uid,'analyst',1,null));
    try {assert.throws(()=>b.report(f.scope),/refusée/);} finally {b.close();}
    assert.throws(()=>a.report(f.scope));
    assert.equal(m.inspectRole(f.uid,'analyst').expires,0);
    m.changeRole(f.uid,'analyst',2,end);
    assert.throws(()=>a.report(f.scope));
    f.analyst.actor.version=3;
    assert.match(JSON.stringify(a.report(f.scope)),/matched/);
    const rows=m.history(f.scope);
    assert.deepEqual(rows.map(r=>r.action),['wallets.reconcile','role.grant','role.revoke','wallets.reconcile','role.grant']);
    assert.doesNotMatch(JSON.stringify(rows),/sample-analyst|fixture-operator/);
  }finally{m.close();a.close();f.clean();}
});

test('A1 · MFA, propriétaire, limite de temps, refus explicite et perte des droits du responsable',()=>{
  const f=delegationFixture(), m=f.connect(f.manager), a=f.connect(f.analyst);
  const grant=()=>m.changeRole(f.uid,'analyst',0,Date.now()+60000);
  try{
    f.manager.secondFactor=false;assert.throws(grant);
    f.manager.secondFactor=true;f.manager.authTime=Date.now()-300001;assert.throws(grant);
    f.manager.authTime=Date.now();
    f.profile.owner=true;assert.throws(grant);f.profile.owner=false;
    assert.throws(()=>m.changeRole('unknown','analyst',0,null));
    assert.throws(()=>m.changeRole(f.uid,'editor',0,Date.now()+60000));
    assert.throws(()=>m.changeRole(f.uid,'analyst',0,Date.now()+3700000));
    assert.throws(()=>m.changeRole(f.uid,'analyst',0,Date.now()));
    f.profile.policy.grants.push({action:'wallets.reconcile',effect:'deny',scope:{}});
    assert.throws(grant);f.profile.policy.grants=[];
    grant();
    f.profile.locked=true;assert.throws(()=>a.report(f.scope));f.profile.locked=false;
    f.profile.policy.version++;assert.throws(()=>a.report(f.scope));f.profile.policy.version--;
    f.policy.revoked=true;assert.throws(()=>a.report(f.scope));f.policy.revoked=false;
    f.policy.grants=f.policy.grants.filter(g=>g.action!=='wallets.reconcile');
    assert.throws(()=>a.report(f.scope));
    assert.equal(m.changeRole(f.uid,'analyst',1,null).revision,2);
  }finally{m.close();a.close();f.clean();}
});

test('A1 · panne du journal annule la délégation',()=>{
  const f=delegationFixture(), m=f.connect(f.manager);
  try{
    const db=new DatabaseSync(f.file);
    db.exec('DROP TABLE events');db.close();
    assert.throws(()=>m.changeRole(f.uid,'analyst',0,Date.now()+60000),/events/);
    assert.equal(m.inspectRole(f.uid,'analyst').revision,0);
  }finally{m.close();f.clean();}
});

import type {SupplySource} from '../../src/server/admin/merchantSupply.ts';
test('C5 · observations multisources durables, course, rétablissement et refus',async()=>{
  const f=fixture(), scope=f.scope;
  const draft:ReturnType<SupplySource['draft']>={revision:1,brands:[],categories:[],markets:[],
    products:[{id:'x',brandId:'b',categoryId:'c',name:'x',variants:[{sku:'item',name:'item',offers:[]}]}],
    suppliers:['a','b'].map(id=>({id,name:id})),
    supplierLinks:['a','b'].map(supplierId=>({supplierId,sku:'item',reference:'private-ref'}))};
  let offline=true,allowed=false,calls=0;
  const supply:SupplySource={draft:()=>draft,canSync:()=>allowed,feed:()=>async id=>{
    calls++;
    if(offline&&id==='b')throw Error('private failure');
    return {next:null,changes:[{reference:'private-ref',available:true}]};
  }};
  const open=()=>openMerchantStore(f.file,{supply,current:()=>({actor:f.actor,policy:f.policy}),
    snapshot:()=>{throw Error('unexpected');}});
  let a=open();
  try{
    assert.throws(()=>a.monitorSupply(scope));
    f.policy.grants.push({action:'suppliers.monitor',scope,effect:'allow'});
    await assert.rejects(a.syncSupply(scope,0));assert.equal(calls,0);
    allowed=true;
    const first=await a.syncSupply(scope,0);
    assert.equal(first.incidents.alerts[0].id,'b');
    a.close();a=open();
    assert.equal(a.monitorSupply(scope).stale,false);
    assert.throws(()=>a.monitorSupply({...scope,currency:'HTG'}));
    const race=await Promise.allSettled([a.syncSupply(scope,1),a.syncSupply(scope,1)]);
    assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(a.monitorSupply(scope).incidents?.alerts[0].failures,2);
    offline=false;
    assert.deepEqual((await a.syncSupply(scope,2)).incidents.recovered,['b']);
    const changed=a.syncSupply(scope,3);draft.revision++;
    await assert.rejects(changed);assert.equal(a.monitorSupply(scope).stale,true);
    const revoked=a.syncSupply(scope,3);allowed=false;await assert.rejects(revoked);
    assert.deepEqual(a.history(scope).map(e=>e.action),['supply.sync','incident.recovered','supply.sync','supply.sync']);
    assert.doesNotMatch(JSON.stringify(a.history(scope)),/private/);
  }finally{a.close();f.clean();}
});

test('A1 · expiration effective après fermeture complète et réouverture',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const f=delegationFixture(), m=f.connect(f.manager);
  m.changeRole(f.uid,'analyst',0,Date.now()+1000);m.close();
  const a=f.connect(f.analyst);
  try{
    assert.match(JSON.stringify(a.report(f.scope)),/matched/);
    t.mock.timers.tick(1000);
    assert.throws(()=>a.report(f.scope));
  }finally{a.close();f.clean();}
});
