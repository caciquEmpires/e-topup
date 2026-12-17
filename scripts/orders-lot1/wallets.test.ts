import {listenLocal} from './listen-local.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { Auth } from 'firebase-admin/auth';
import { demoWallets, financePolicy } from './demo-wallets.ts';
import { reconcile, walletReport } from '../../src/server/admin/walletReport.ts';
import { fixtureFinance } from '../../src/server/admin/fixtureRouter.ts';
import { Forbidden } from '../../src/server/admin/access.ts';

test('three independent currencies, one cent deviation and no changes to source', () => {
  const data = demoWallets(), original = structuredClone(data);
  assert.deepEqual(data.map(reconcile).map(r => [r.currency,r.expected,r.difference,r.status]), [
    ['HTG','7.25','0.00','matched'],['DOP','7.25','0.01','review'],['USD','7.25','0.00','matched']
  ]);
  assert.deepEqual(original,data);
});
test('duplicate, truncated, broken chain, invalid amount, wrong account and currency', () => {
  const [s] = demoWallets();
  const [a,b] = s.entries;
  assert.deepEqual(reconcile({...s,entries:[a,a,b]}).anomalies,['duplicate']);
  assert.deepEqual(reconcile({...s,complete:false}).anomalies,['incomplete']);
  assert.deepEqual(reconcile({...s,entries:[a,{...b,balanceBefore:8}]}).anomalies,['before']);
  assert.deepEqual(reconcile({...s,wallet:{...s.wallet,lastTxId:'wrong'}}).anomalies,['last-entry']);
  for(const change of [{amount:1.001},{amount:NaN},{amount:-1},{ownerUid:'other'},{currency:'DOP' as const},{direction:'DEBIT' as const}])
    assert.throws(()=>reconcile({...s,entries:[{...a,...change},b]}));
  assert.throws(()=>reconcile({...s,entries:Array(251).fill(a)}));
});
test('revocation, stale version, explicit deny, partial grant, expiry, mismatched market and export rights', () => {
  const data = demoWallets(), actor = {uid:'demo',version:1}, p = financePolicy(actor.uid);
  for(const policy of [undefined,{...p,revoked:true},{...p,version:2},{...p,uid:'other'},
    {...p,grants:[...p.grants,{action:'wallets.reconcile' as const,effect:'deny' as const,scope:{market:'demo-market'}}]},
    {...p,grants:p.grants.map(g=>({...g,scope:{currency:g.scope.currency}}))},
    {...p,grants:p.grants.map(g=>({...g,until:100}))},
    {...p,grants:p.grants.filter(g=>g.action!=='finance.export')}])
    assert.throws(()=>walletReport(actor,policy,data,true,100),Forbidden);
  for(const key of ['region','market','entity']) {
    const [s] = demoWallets();
    assert.throws(()=>walletReport(actor,p,[{...s,scope:{...s.scope,[key]:'other'}}],false,100),Forbidden);
  }
});
test('authenticated Express report, protected CSV, immediate revocation and no personal fields', async () => {
  const auth = {verifyIdToken: async (token:string, check:boolean) => {
    if (token !== 'fixture' || !check) throw Error();
    return {uid:'demo',email_verified:true};
  }} as unknown as Auth;
  const policy = financePolicy('demo');
  const app = express();
  app.use('/finance',fixtureFinance(auth,async () => ({policy,statements:demoWallets()})));
  const server = await listenLocal(app);
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const get = (suffix='', token='fixture') => fetch('http://127.0.0.1:'+addr.port+'/finance/wallets'+suffix,
      {headers:{authorization:'Bearer '+token}});
    assert.equal((await get('','bad')).status,401);
    assert.equal((await get('?uid=admin')).status,400);
    const r = await get();
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.equal((await r.json()).rows.length,3);
    const csv = await get('?format=csv');
    assert.equal(csv.status,200);
    const body = await csv.text();
    assert.match(body,/DOP,0.00,10.00,2.75,7.25,7.26,0.01,review,balance/);
    assert.doesNotMatch(body,/synthetic-only|ownerUid|demo-entity/);
    policy.grants = policy.grants.filter(g=>g.action!=='finance.export');
    assert.equal((await get('?format=csv')).status,403);
    assert.equal((await get()).status,200);
    policy.revoked = true;
    assert.equal((await get()).status,403);
  } finally { server.close(()=>{}); }
});
