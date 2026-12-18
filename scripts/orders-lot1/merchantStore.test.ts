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
