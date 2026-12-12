import {assertManualDepositPendingForTransition, STRIPE_GATEWAY_METHOD_ID} from '../../src/utils/stripeTopup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// Exercise the actual transaction callbacks without loading the browser Firebase app.
const source = readFileSync(new URL('../../src/services/clientFirestore.ts', import.meta.url), 'utf8');
function fixture() {
  const order = { id: 'order1', paymentStatus: 'PAYE', refundStatus: 'DEMANDE', paymentMethod: 'WALLET',
    ownerUid: 'demo', saleCurrency: 'USD', totalAmount: 7, receiptNumber: 'R1' };
  const rows = new Map([
    ['clientOrders/order1', { ...order }], ['clients/demo', { loyaltyPointsUsd: 100 }],
    ['clientWallets/demo_USD', { ownerUid: 'demo', currency: 'USD', balance: 10 }]
  ]);
  let version = 0;
  async function runTransaction(_, callback) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const start = version;
      const draft = structuredClone(rows);
      await callback({
        get: async key => ({ exists: () => draft.has(key), data: () => draft.get(key) }),
        update(key, values) { assert.ok(draft.has(key)); Object.assign(draft.get(key), values); },
        set(key, values) {
          if (key.startsWith('clientLedger/') && draft.has(key)) throw Error('Immutable ledger');
          draft.set(key, values);
        }
      });
      if (version !== start) continue;
      version++;
      for (const [k, v] of draft) rows.set(k, v);
      return;
    }
    throw Error('Conflict');
  }
  const deps = { assertManualDepositPendingForTransition, STRIPE_GATEWAY_METHOD_ID, clamp:x=>x, db: {}, doc: (_, collection, id) => collection + '/' + id, runTransaction,
    sanitizeId: x => x, roundForCurrency: x => x, serverTimestamp: () => 1, WALLET_CURRENCIES: ['USD','HTG','DOP'],
    handleFirestoreError: e => { throw e; }, OperationType: { WRITE: 1 },
    computeLoyaltyConversionCredit: () => 2, MIN_LOYALTY_REDEEM_POINTS: 10 };
  function load(name) {
    const start = source.indexOf('export async function ' + name + '(');
    assert.ok(start >= 0);
    const fn = source.slice(start + 7, source.indexOf('\n}\n', start) + 2);
    return Function(...Object.keys(deps), 'return (' + stripTypeScriptTypes(fn) + ')')(...Object.values(deps));
  }
  return { rows, order, approve:load('approveClientDepositAtomic'), refund: load('approveClientRefundAtomic'), convert: load('convertLoyaltyPointsAtomic') };
}
test('concurrent manual approvals produce one wallet credit and one ledger entry', async () => {
  const { rows, order, refund } = fixture();
  const results = await Promise.allSettled([refund(order), refund(order)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(rows.get('clientWallets/demo_USD').balance, 17);
  assert.equal(rows.get('clientLedger/ref-order1').balanceBefore, 10);
  assert.equal(rows.get('clientOrders/order1').refundStatus, 'APPROUVE');
});
test('Stripe, currency, owner, amount and stale approval mismatches fail closed', async () => {
  for (const change of [{paymentMethod:'STRIPE'}, {saleCurrency:'DOP'}, {ownerUid:'other'},
    {totalAmount:8}, {paymentStatus:'REMBOURSE'}, {refundStatus:'REJETE'}, {receiptNumber:'R2'}]) {
    const { rows, order, refund } = fixture();
    Object.assign(rows.get('clientOrders/order1'), change);
    const before = structuredClone(rows);
    await assert.rejects(refund(order), /bloqué/);
    assert.deepEqual(rows, before);
  }
});
test('two simultaneous loyalty conversions reject the stale snapshot', async () => {
  const { rows, convert } = fixture();
  const input = { uid:'demo', currency:'USD', currentWalletBalance:10, currentCurrencyLoyaltyPoints:100, pointsToRedeem:50 };
  const results = await Promise.allSettled([convert(input), convert(input)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(rows.get('clients/demo').loyaltyPointsUsd, 50);
  assert.equal(rows.get('clientWallets/demo_USD').balance, 12);
  assert.equal([...rows.keys()].filter(k => k.startsWith('clientLedger/')).length, 1);
});

test('legacy manual refund and conversion ledger reconcile into a private immutable CSV projection',async()=>{
  const {walletReport}=await import('../../src/server/admin/walletReport.ts');
  const {rows,order,refund,convert}=fixture();
  await refund(order);
  await convert({uid:'demo',currency:'USD',currentWalletBalance:17,currentCurrencyLoyaltyPoints:100,pointsToRedeem:50});
  const scope={entity:'demo-entity',market:'demo-market',currency:'USD',region:'demo-global'};
  const actor={uid:'fixture',version:1};
  const policy={...actor,revoked:false,grants:['wallets.reconcile','finance.export'].map(action=>({
    action,scope,effect:'allow'
  }))};
  const entries=[...rows].filter(([path])=>path.startsWith('clientLedger/'))
    .map(([path,value])=>({...value,id:path.split('/')[1]}));
  assert.equal(entries.length,2);
  const statement={scope,opening:10,previousTxId:'',complete:true,entries,
    wallet:{...rows.get('clientWallets/demo_USD'),id:'demo_USD'}};
  const before=structuredClone(statement);
  const report=walletReport(actor,policy,[statement],false,100);
  assert.equal(report[0].status,'matched',JSON.stringify(report));
  const csv=walletReport(actor,policy,[statement],true,100);
  assert.ok(csv.includes('USD,10.00,9.00,0.00,19.00,19.00,0.00,matched,'));
  assert.doesNotMatch(csv,/demo|order1|R1|fixture/);
  assert.deepEqual(statement,before);
  statement.entries.reverse();
  assert.equal(walletReport(actor,policy,[statement],false,100)[0].status,'review');
});

const manual = {id:'demo-in',ownerUid:'demo',currency:'USD',status:'EN_ATTENTE',methodId:'manual',
  methodName:'Demo',paymentRef:'demo-ref',senderName:'Demo',grossAmount:1.15,feeAmount:0.1,netCreditAmount:1.05};
test('manual deposit credits exactly once with or without an existing wallet', async () => {
  for (const currency of ['USD','HTG','DOP']) {
    const {rows,approve}=fixture();
    const deposit={...manual,currency};
    rows.set('clientDeposits/demo-in',{...deposit});
    const results=await Promise.allSettled([approve(deposit,''),approve(deposit,'')]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const wallet=rows.get('clientWallets/demo_'+currency);
    assert.equal(wallet.balance,currency==='USD'?11.05:1.05);
    assert.equal(wallet.currency,currency);
    assert.equal(rows.get('clientDeposits/demo-in').status,'APPROUVE');
    const entry=rows.get('clientLedger/'+wallet.lastTxId);
    assert.equal(entry.amount,1.05);
    assert.equal(entry.balanceAfter,wallet.balance);
    assert.equal(rows.get('clientNotifications/notif-'+wallet.lastTxId).ownerUid,'demo');
  }
});
test('stale or inconsistent manual approvals leave all documents intact',async()=>{
  async function refusal(stored,reviewed=manual,wallet={}) {
    const {rows,approve}=fixture();
    rows.set('clientDeposits/demo-in',{...manual,...stored});
    Object.assign(rows.get('clientWallets/demo_USD'),wallet);
    const before=structuredClone(rows);
    await assert.rejects(approve(reviewed,''),/approuvé|webhook/);
    assert.deepEqual(rows,before);
  }
  for(const change of [{ownerUid:'other'},{currency:'HTG'},{currency:undefined},{methodId:'other'},
      {kind:'gateway'},{methodId:STRIPE_GATEWAY_METHOD_ID},{paymentRef:'other'},{senderName:'other'},
      {status:'REJETE'},{netCreditAmount:undefined},{grossAmount:2.15,netCreditAmount:2.05}])
    await refusal(change);
  for(const change of [{feeAmount:0},{grossAmount:Infinity},{netCreditAmount:-1},{netCreditAmount:0.001,grossAmount:0.101},
      {netCreditAmount:0,grossAmount:0.1},{feeAmount:-1,grossAmount:0.05}])
    await refusal(change,{...manual,...change});
  for(const wallet of [{ownerUid:'other'},{currency:'DOP'},{balance:NaN},{balance:-1},{balance:undefined},
      {balance:0.001},{balance:Number.MAX_SAFE_INTEGER/100}]) await refusal({},manual,wallet);
});
