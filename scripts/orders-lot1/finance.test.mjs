import {fixture} from './finance-fixture.mjs';
import {STRIPE_GATEWAY_METHOD_ID} from '../../src/utils/stripeTopup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';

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
  assert.equal(rows.get('clientWallets/demo_USD').balance, 10.5);
  assert.equal([...rows].filter(([k,v]) => k.startsWith('clientLedger/') && v.type === 'LOYALTY_CONVERSION').length, 1);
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
  const entries=[...rows].filter(([path])=>path.startsWith('clientLedger/') && path!=='clientLedger/order1')
    .map(([path,value])=>({...value,id:path.split('/')[1]}));
  assert.equal(entries.length,2);
  const statement={scope,opening:10,previousTxId:'',complete:true,entries,
    wallet:{...rows.get('clientWallets/demo_USD'),id:'demo_USD'}};
  const before=structuredClone(statement);
  const report=walletReport(actor,policy,[statement],false,100);
  assert.equal(report[0].status,'matched',JSON.stringify(report));
  const csv=walletReport(actor,policy,[statement],true,100);
  assert.ok(csv.includes('USD,10.00,7.50,0.00,17.50,17.50,0.00,matched,'));
  assert.doesNotMatch(csv,/demo|order1|R1|fixture/);
  assert.deepEqual(statement,before);
  statement.entries.reverse();
  assert.equal(walletReport(actor,policy,[statement],false,100)[0].status,'review');
});

const date='2026-12-01T00:00:00.000Z';
const manual = {updatedAtIso:date,id:'demo-in',ownerUid:'demo',currency:'USD',status:'EN_ATTENTE',methodId:'manual',
  methodName:'Demo',paymentRef:'demo-ref',senderName:'Demo',grossAmount:1.15,feeAmount:0.1,netCreditAmount:1.05};
test('manual deposit credits exactly once with or without an existing wallet', async () => {
  for (const currency of ['USD','HTG','DOP']) {
    const {rows,approve}=fixture();
    const deposit={...manual,currency};
    rows.set('clientDeposits/demo-in',{...deposit,updatedAt:date});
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
    rows.set('clientDeposits/demo-in',{...manual,updatedAt:date,...stored});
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

test('a competing refusal cannot overwrite an approved refund or be credited after rejection',async()=>{
  for(const approveFirst of [true,false]){
    const {order,refund,reject,rows}=fixture();
    const results=await Promise.allSettled((approveFirst?[refund,reject]:[reject,refund]).map(fn=>fn(order)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const approved=rows.get('clientOrders/order1').refundStatus==='APPROUVE';
    assert.equal(rows.has('clientLedger/ref-order1'),approved);
    assert.equal(rows.get('clientWallets/demo_USD').balance,approved?17:10);
    assert.equal(rows.get('clientOrders/order1').paymentStatus,approved?'REMBOURSE':'PAYE');
    await assert.rejects(reject(order));
    await assert.rejects(refund(order));
  }
  const {order,refund,reject,rows}=fixture();
  await refund(order);
  await assert.rejects(reject(order));
  assert.equal(rows.get('clientOrders/order1').refundStatus,'APPROUVE');
});

test('both decisions require the same reviewed request, payment, delivery and revision',async()=>{
  for(const change of [{updatedAt:'2026-12-02T00:00:00.000Z'},{updatedAt:null},{refundReason:'changed'},
    {fulfillmentStatus:'LIVRE'},{refundStatus:'REJETE'},{paymentStatus:'ANNULE'}]){
    const {order,refund,reject,rows}=fixture();
    Object.assign(rows.get('clientOrders/order1'),change);
    const before=structuredClone(rows);
    for(const decide of [refund,reject])await assert.rejects(decide(order),/bloqué/);
    assert.deepEqual(rows,before);
  }
});

test('refund requires a matching original wallet debit and exact nonnegative cent balances',async()=>{
  for(const change of [null,{amount:8},{ownerUid:'other'},{currency:'HTG'},{type:'REFUND'},
    {direction:'CREDIT'},{reference:'R2'},{balanceAfter:11},{balanceBefore:17.001}]){
    const {order,rows,refund}=fixture();
    if(change)Object.assign(rows.get('clientLedger/order1'),change);
    else rows.delete('clientLedger/order1');
    const before=structuredClone(rows);
    await assert.rejects(refund(order));
    assert.deepEqual(rows,before);
  }
  for(const balance of [-1,0.001,NaN,Infinity,Number.MAX_SAFE_INTEGER,null]){
    const {order,rows,refund}=fixture();
    rows.get('clientWallets/demo_USD').balance=balance;
    const before=structuredClone(rows);
    await assert.rejects(refund(order));
    assert.deepEqual(rows,before);
  }
  for(const currency of ['HTG','DOP','USD']){
    const {order,rows,refund}=fixture();
    Object.assign(order,{saleCurrency:currency,totalAmount:0.2});
    Object.assign(rows.get('clientOrders/order1'),order);
    Object.assign(rows.get('clientLedger/order1'),{currency,amount:0.2,balanceBefore:0.3,balanceAfter:0.1});
    rows.set('clientWallets/demo_'+currency,{currency,ownerUid:'demo',balance:0.1});
    await refund(order);
    assert.equal(rows.get('clientWallets/demo_'+currency).balance,0.3);
  }
});

test('manual deposit decisions reject revised evidence and leave a final refusal intact',async()=>{
  for(const change of [{updatedAt:'2026-12-02T00:00:00.000Z'},{note:'changed'},{paymentRef:'new'}]){
    const {rows,approve,decline}=fixture();
    rows.set('clientDeposits/demo-in',{...manual,updatedAt:date,...change});
    const before=structuredClone(rows);
    for(const decide of [approve,decline])await assert.rejects(decide(manual,'Demo'));
    assert.deepEqual(rows,before);
  }
  const {rows,approve,decline}=fixture();
  rows.set('clientDeposits/demo-in',{...manual,updatedAt:date});
  await decline(manual,'Demo');
  await assert.rejects(approve(manual,'Demo'));
  assert.equal(rows.get('clientDeposits/demo-in').status,'REJETE');
  assert.equal(rows.get('clientWallets/demo_USD').balance,10);
  assert.equal(rows.get('clientNotifications/notif-rej-demo-in').ownerUid,'demo');
});

test('loyalty credits reject malformed or overflowing balances before any points are spent',async()=>{
  for(const balance of [-1,0.001,Number.MAX_SAFE_INTEGER,NaN,Infinity]){
    const {rows,convert}=fixture();
    rows.get('clientWallets/demo_USD').balance=balance;
    const before=structuredClone(rows);
    await assert.rejects(convert({uid:'demo',currency:'USD',currentWalletBalance:balance,
      currentCurrencyLoyaltyPoints:100,pointsToRedeem:50}));
    assert.deepEqual(rows,before);
  }
});

test('loyalty requires the active owner and the confirmed credit at the current rate',async()=>{
  const input={uid:'demo',currency:'USD',currentWalletBalance:10,currentCurrencyLoyaltyPoints:100,
    pointsToRedeem:50,settings:{loyaltyRedeemPtsPerUnit:100}};
  for(const change of [{uid:'another'},{accountStatus:'SUSPENDU'},{accountStatus:'SUPPRESSION_DEMANDEE'},
    {accountStatus:undefined}]){
    const {rows,convert,writes}=fixture();
    Object.assign(rows.get('clients/demo'),change);
    await assert.rejects(convert(input),/Profil indisponible/);
    assert.equal(writes.length,0);
  }
  for(const rate of [50,200,0,-1,null,'100',true,NaN,Infinity]){
    const {rows,convert,writes}=fixture();
    rows.set('storeSettings/public',{loyaltyRedeemPtsPerUnit:rate});
    const before=structuredClone(rows);
    await assert.rejects(convert(input),/Taux de conversion/);
    assert.deepEqual(rows,before);
    assert.equal(writes.length,0);
  }
  const {rows,convert}=fixture();
  const settings={loyaltyRedeemPtsPerUnit:200};
  await assert.rejects(convert({...input,settings}),/Taux de conversion/);
  rows.set('storeSettings/public',settings);
  assert.equal(await convert({...input,settings}),0.25);
  assert.equal(rows.get('clientWallets/demo_USD').balance,10.25);
  assert.equal(rows.get('clients/demo').loyaltyPointsUsd,50);
  const id=rows.get('clientWallets/demo_USD').lastTxId;
  assert.equal(rows.get('clientLedger/'+id).amount,0.25);
});

test('manual deposit quote uses the current fees, bounds and exact cents',async()=>{
  const {assertManualDepositQuote}=await import('../../src/utils/financialReview.ts');
  const method={id:'demo',nameFr:'Demo',currency:'USD',kind:'manual',active:true,isConfigured:true,
    visibleInClient:true,minAmount:1.15,maxAmount:10,feePercent:5,feeFixed:0.04};
  const quote={method,grossAmount:1.15,feeAmount:0.10,netCreditAmount:1.05};
  const check=(values,live=method,currencies=['USD'])=>assertManualDepositQuote(values,live,currencies);
  check(quote);
  check({...quote,grossAmount:10,feeAmount:0.54,netCreditAmount:9.46});
  for(const change of [{grossAmount:1.151},{grossAmount:NaN},{feeAmount:'0.10'},
    {netCreditAmount:1.06},{feeAmount:0,netCreditAmount:1.15}]){
    assert.throws(()=>check({...quote,...change}),/Dépôt non enregistré/);
  }
  for(const change of [{feePercent:51},{feeFixed:-1},{minAmount:NaN},{maxAmount:Infinity},
    {feePercent:'5'},{active:'true'},{visibleInClient:false},{isConfigured:false}]){
    assert.throws(()=>check(quote,{...method,...change}),/Dépôt non enregistré/);
  }
  assert.throws(()=>check(quote,method,[]),/Dépôt non enregistré/);
});
