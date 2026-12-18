import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureProviders} from '../../src/server/orders/fixtureProof.ts';
import {fixture,orderPath,demoBinding} from './proof-fixture.ts';
import {demoSource,paymentDoubles} from './payment-doubles.ts';

test('all payment doubles confirm once, deliver one private receipt and leave balances untouched',async()=>{
  for(const provider of fixtureProviders){
    const {db,rows,detail}=fixture();
    const currency=provider==='mobile-double'?'HTG':provider==='bank-double'?'DOP':'USD';
    rows.get(orderPath)!.total={amount:'12.00',currency};
    const source=demoSource(provider,currency,demoBinding);
    const accept=paymentDoubles(db,[source.profile],new Map([[provider,source.key]]));
    const proof=source.sign();
    assert.deepEqual(await Promise.all([accept(provider,...proof),accept(provider,...proof)]),['confirmed','replay']);
    const receipt=(await detail())?.receipt;
    assert.equal(receipt?.kind,'demo-non-fiscal');
    assert.equal(receipt?.total?.currency,currency);
    assert.doesNotMatch(JSON.stringify(receipt),/customer|checkout|demo-payment|demo-event/);
    assert.equal(await accept(provider,...source.sign({eventId:'different'})),'review');
    assert.equal([...rows.keys()].filter(k=>k.startsWith('demoReceipts/')).length,1);
    assert.equal([...rows.keys()].filter(k=>k.startsWith('demoNoticeQueue/')).length,1);
    assert.ok(![...rows.keys()].some(k=>/clientWallets|clientLedger|delivery|clientDeposits/.test(k)));
  }
});

test('configuration rejects extra fields, ambiguous sources, unsafe limits and disabled routes',async()=>{
  const {db,rows}=fixture();
  const before=structuredClone(rows);
  const a=demoSource('bank-double','USD',demoBinding),b=demoSource('mobile-double','USD',demoBinding);
  const keys=new Map([[a.profile.provider,a.key],[b.profile.provider,b.key]]);
  for(const change of [{url:'forbidden'},{mode:'live'},{limitMinor:'0'},{limitMinor:'1.20'},
    {limitMinor:'01200'},{scope:'unknown'},{enabled:1},{currency:'EUR'},{provider:'unknown'}]){
    assert.throws(()=>paymentDoubles(db,[Object.assign({},a.profile,change)],keys));
  }
  assert.throws(()=>paymentDoubles(db,[a.profile,a.profile],keys));
  assert.throws(()=>paymentDoubles(db,[a.profile,b.profile],new Map([['bank-double',a.key],['mobile-double',a.key]])));
  for(const change of [{enabled:false},{limitMinor:'1199'},{scope:'demo-other'},{currency:'DOP' as const}]){
    const accept=paymentDoubles(db,[{...a.profile,...change}],keys);
    await assert.rejects(accept('bank-double',...a.sign()));
    await assert.rejects(accept('mobile-double',...b.sign()));
  }
  assert.deepEqual(rows,before);
});

test('signed provider responses must be final, correctly denominated, scoped and authentic',async()=>{
  for(const provider of fixtureProviders){
    const {db,rows}=fixture();
    const before=structuredClone(rows);
    const {key,profile,payload,sign}=demoSource(provider,'USD',demoBinding);
    const accept=paymentDoubles(db,[profile],new Map([[provider,key]]));
    const invalid=provider==='paypal-double'?[{finalCapture:false},{amount:{currency_code:'USD',value:'12.001'}},
      {amount:{currency_code:'HTG',value:'12.00'}}]:provider==='stripe-double'?
      [{livemode:true},{amount_received:12.5},{amount_received:'1200'}]:
      [{amount:'12e2'},{amount:1200},{amount:'-1200'},{amount:provider==='mobile-double'?'12.00':'1200'}];
    for(const change of [...invalid,{status:'pending'},{status:'refunded'},{extra:true}])
      await assert.rejects(accept(provider,...sign({payload:{...payload,...change}})));
    for(const change of [{mode:'live'},{provider:'unknown'},{binding:{...demoBinding,checkout:'other'}},
        {binding:{...demoBinding,version:'other'}},{binding:{...demoBinding,scope:'other'}},
        {binding:{...demoBinding,customer:'other'}},{eventId:'invalid/id'}])
      await assert.rejects(accept(provider,...sign(change)));
    const [raw,signature]=sign();
    raw[1]^=1;
    await assert.rejects(accept(provider,raw,signature));
    assert.deepEqual(rows,before);
  }
});

test('cross-provider collisions and inconsistent claims require review, never silent replay',async()=>{
  const {db,rows}=fixture();
  const a=demoSource('paypal-double','USD',demoBinding),b=demoSource('stripe-double','USD',demoBinding);
  const accept=paymentDoubles(db,[a.profile,b.profile],new Map([['paypal-double',a.key],['stripe-double',b.key]]));
  await assert.rejects(accept('stripe-double',...a.sign({provider:'stripe-double',payload:b.payload})));
  assert.equal(await accept('paypal-double',...a.sign()),'confirmed');
  assert.equal(await accept('stripe-double',...b.sign()),'review');
  const claim=[...rows.entries()].find(([k])=>k.startsWith('demoPaymentClaims/'))![1];
  claim.eventKey='other';
  assert.equal(await accept('paypal-double',...a.sign()),'review');
  assert.equal([...rows.keys()].filter(k=>k.startsWith('demoReceipts/')).length,1);
});

test('a receipt never presents a changed total or another event as the original purchase',async()=>{
  for(const change of [{amountMinor:'1201'},{currency:'HTG'},{eventKey:'b'.repeat(64)},
      {code:'c'.repeat(64)},{at:'invalid'},{kind:'other'}]){
    const {rows,send,detail}=fixture();
    await send();
    Object.assign(rows.get('demoReceipts/'+demoBinding.orderId)!,change);
    assert.equal((await detail())?.receipt,null);
    assert.equal(await send(),'review');
  }
  const {rows,send,detail}=fixture();
  await send();
  rows.get(orderPath)!.total={amount:'12.01',currency:'USD'};
  assert.equal((await detail())?.receipt,null);
  await assert.rejects(send(),/incompatible/);
});
