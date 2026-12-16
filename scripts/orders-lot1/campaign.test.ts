import {shouldRetryCheckoutFulfillment} from '../../src/utils/checkoutSecurity.ts';
import {couponCheckout} from './coupon-checkout.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './campaign-fixture.ts';
import {demoCampaign,demoAudience} from './demo-content.ts';

test('module switches, campaign permissions, legacy quote, one notification and consent-aware statistics',async()=>{
  const f=await fixture(true);
  const {sale,grants,yes,no,post,path,send,stats,toggle,registry}=f;
  try {
    const initial=await (await registry()).json();
    assert.equal(initial.data.length,9);
    assert.ok(initial.data.every((row:{enabled:boolean})=>row.enabled));
    f.store.get(grants).grants.push({action:'extensions.manage',effect:'deny',scope:{}});
    assert.equal((await registry()).status,403);
    assert.equal((await toggle('statistics',false)).status,403);
    f.store.get(grants).grants.pop();
    assert.equal((await toggle('unknown',true)).status,409);
    assert.equal((await toggle('core',false)).status,409);
    assert.equal((await post(path,{target:'demo-yes',consent:true})).status,400);
    assert.equal((await toggle('promotions',false)).status,409);
    assert.equal((await toggle('statistics',false)).status,200);
    assert.equal((await stats()).status,409);
    assert.equal((await toggle('campaigns',false)).status,200);
    assert.equal((await send()).status,409);
    assert.equal((await toggle('promotions',false)).status,200);
    assert.equal((await toggle('campaigns',true)).status,409);
    for(const name of ['promotions','campaigns','statistics']) assert.equal((await toggle(name,true)).status,200);
    f.store.get(grants).grants.push({action:'notifications.simulate',scope:{},effect:'deny'});
    assert.equal((await send()).status,403);
    f.store.get(grants).grants.pop();
    f.store.get(yes).scope={...f.store.get(yes).scope,region:'other'};
    assert.equal((await send()).status,403);
    f.store.set(yes,demoAudience(true));
    for(const change of [{currency:'DOP'},{active:false},{minOrderAmount:13},{usedCount:3},{expiresAtIso:'invalid'},
      {expiresAtIso:new Date(0).toISOString()}]){
      f.store.get(sale).promo={...demoCampaign(Date.now()).promo,...change};
      assert.equal((await send()).status,409);
    }
    f.store.get(sale).promo=demoCampaign(Date.now()).promo;
    const results=await Promise.all([send(),send()].map(async response=>(await response).json()));
    assert.equal(results.filter(r=>r.duplicate).length,1);
    const delivered=results.find(r=>r.stage==='simulated');
    assert.equal(delivered.discountMinor,125);
    assert.match(delivered.preview,/Oferta/);
    assert.equal(f.store.get(yes).settings.remaining,0);
    assert.equal(f.store.get(sale).promo.usedCount,0);
    assert.deepEqual(await (await send('demo-no')).json(),{mode:'fixture',stage:'suppressed',preview:null});
    assert.equal(f.store.get(no).settings.remaining,1);
    assert.deepEqual(await (await stats()).json(),{mode:'fixture',simulated:1,suppressed:1});
    const before=f.store.get('demoContent/studio').generation;
    const order=['statistics','campaigns','promotions','storefront','media','navigation','pages','catalog'];
    for(const key of order) assert.equal((await toggle(key,false)).status,200);
    assert.equal((await toggle('catalog',false)).status,200);
    const disabled=await (await registry()).json();
    assert.equal(disabled.generation,before+8);
    assert.deepEqual(disabled.data.filter((m:{enabled:boolean})=>m.enabled).map((m:{id:string})=>m.id),['core']);
    assert.equal((await post('/studio',{generation:before,command:{action:'toggle',id:'catalog',enabled:true}})).status,409);
    for(const key of order.reverse()) assert.equal((await toggle(key,true)).status,200);
    assert.deepEqual((await (await registry()).json()).data,initial.data);
    assert.equal([...f.store.keys()].filter(k=>k.startsWith('demoContent/studio/audit/')).length,before+16);
    assert.deepEqual(await (await stats()).json(),{mode:'fixture',simulated:1,suppressed:1});
    assert.equal((await (await send()).json()).duplicate,true);
    f.store.get(grants).revoked=true;
    assert.equal((await stats()).status,403);
    assert.equal((await send()).status,403);
  } finally {f.close();}
});

test('deferred campaign rechecks consent and quota at dispatch without an early write',async()=>{
  for(const field of ['consent','remaining','configured']){
    const f=await fixture();
    try {
      f.during(()=>{
        assert.equal(f.store.get(f.sale).simulated,0);
        assert.equal(f.store.get(f.yes).settings.remaining,1);
        f.store.get(f.yes).settings[field]=field==='remaining'?0:false;
      });
      assert.deepEqual(await (await f.defer()).json(),{mode:'fixture',stage:'suppressed',preview:null});
      assert.equal(f.store.get(f.yes).settings.remaining,field==='remaining'?0:1);
      assert.equal((await (await f.send()).json()).duplicate,true);
      assert.deepEqual(await (await f.stats()).json(),{mode:'fixture',simulated:0,suppressed:1});
    } finally {f.close();}
  }
});

test('session, grants, module changes, timing and quote invalidate a pending campaign',async()=>{
  type Fixture=Awaited<ReturnType<typeof fixture>>;
  const cases:[number,(f:Fixture)=>void][]=[
    [401,f=>f.revoke()],
    [403,f=>f.store.get(f.grants).revoked=true],
    [403,f=>f.store.get(f.grants).version++],
    [403,f=>f.store.get(f.grants).grants.push({effect:'deny',action:'notifications.simulate',scope:{}})],
    [403,f=>f.store.get(f.yes).scope.market='other'],
    [409,f=>f.store.get('demoContent/studio').modules.revision++],
    [409,f=>f.store.get(f.sale).promo.discountValue=15],
    [409,f=>f.store.get(f.sale).promo.active=false],
    [409,f=>f.advance(-1)],
    [409,f=>f.advance(5001)]
  ];
  for(const [status,change] of cases){
    const f=await fixture();
    try {
      f.during(()=>change(f));
      assert.equal((await f.defer()).status,status);
      assert.equal(f.store.get(f.yes).settings.remaining,1);
      assert.equal(f.store.get(f.sale).simulated+f.store.get(f.sale).suppressed,0);
      assert.ok(![...f.store.keys()].some(k=>k.includes('/events/')));
    } finally {f.close();}
  }
});

test('eight real timers share one campaign event, quota and statistics, refusing overflow',async()=>{
  const f=await fixture(true);
  try {
    const start=Date.now();
    const responses=await Promise.all(Array.from({length:9},()=>f.defer()));
    assert.equal(responses.filter(r=>r.status===429).length,1);
    const results=await Promise.all(responses.filter(r=>r.ok).map(r=>r.json()));
    assert.equal(results.filter(r=>r.stage==='simulated').length,1);
    assert.equal(results.filter(r=>r.duplicate).length,7);
    const events=[...f.store].filter(([key])=>key.includes('/events/'));
    assert.equal(events.length,1);
    const event=events[0][1];
    assert.ok(event.due>=start+1000 && event.at>=event.due);
    assert.doesNotMatch(JSON.stringify(event),/demo-yes|reader|Bearer/);
    assert.equal(f.store.get(f.yes).settings.remaining,0);
    assert.deepEqual(await (await f.stats()).json(),{mode:'fixture',simulated:1,suppressed:0});
  } finally {f.close();}
});

test('deferred requests cannot choose timing, grant consent or read restricted statistics',async()=>{
  const f=await fixture();
  try {
    for (const extra of [{due:1},{delay:0},{consent:true}])
      assert.equal((await f.post(f.path+'/deferred',{target:'demo-yes',...extra})).status,400);
    assert.equal((await f.post(f.path+'/deferred',{target:'demo-no'})).status,409);
    f.store.get(f.grants).grants.push({action:'audit.read',effect:'deny',scope:{}});
    assert.equal((await f.stats()).status,403);
    assert.equal(f.store.get(f.sale).simulated+f.store.get(f.sale).suppressed,0);
    const result=await (await f.defer()).json();
    assert.match(result.preview,/Oferta/);
    assert.equal(result.discountMinor,125);
    assert.equal((await (await f.send()).json()).duplicate,true);
  } finally {f.close();}
});

test('campaign coupon reaches the historical wallet transaction once, including concurrent replay',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    assert.deepEqual([quote.coupon,quote.subtotalMinor,quote.discountMinor,quote.totalMinor],['DEMO',1250,125,1125]);
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const results=await Promise.all([buy('same'),buy('same')]);
    assert.equal(results.filter(r=>r.alreadyExists).length,1);
    const {orderId,receiptNumber}=results[0];
    assert.equal(results[1].receiptNumber,receiptNumber);
    const order=rows.get('clientOrders/'+orderId);
    assert.equal(order.promoCode,'DEMO');
    assert.equal(order.discountAmount,1.25);
    assert.equal(order.totalAmount,11.25);
    assert.equal(order.fulfillmentStatus,'EN_ATTENTE');
    assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
    assert.equal(rows.get('clientLedger/'+orderId).amount,11.25);
    assert.equal(rows.get('clientLedger/'+orderId).reference,receiptNumber);
    assert.equal(rows.get('promoCodes/DEMO').usedCount,1);
    assert.equal(rows.get('promoCodes/DEMO').lastOrderId,orderId);
    assert.equal(rows.get('clients/demo').loyaltyPointsUsd,11);
    assert.equal(rows.get('clientNotifications/notif-'+orderId).kind,'order');
    const before=structuredClone(rows);
    for(const change of [{promo:null},{promo:{code:'OTHER'}},{quantity:2},{totalAmount:11.24},
      {targetPayload:{account:'other'}},{giftMessage:'other'}])
      await assert.rejects(buy('same',change),{code:'PROMO_INVALID'});
    assert.deepEqual(rows,before);
  } finally {f.close();}
});

test('last coupon use is atomic and stale campaign quotes cannot debit a wallet',async()=>{
  const f=await fixture();
  try {
    const promo=f.store.get(f.sale).promo;
    promo.maxUses=1;
    promo.discountType='fixed';
    promo.discountValue=2;
    const quote=await (await f.send()).json();
    assert.equal(quote.totalMinor,1050);
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const results=await Promise.allSettled([buy('first'),buy('second')]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected')?.reason.code,'PROMO_INVALID');
    assert.equal(rows.get('clientWallets/demo_USD').balance,39.5);
    assert.equal(rows.get('promoCodes/DEMO').usedCount,1);
    assert.equal([...rows.keys()].filter(k=>k.startsWith('clientOrders/')).length,1);
    for(const change of [{code:'OTHER'},{active:false},{usedCount:1},{usedCount:-1},{currency:'DOP'},
        {expiresAtIso:'invalid'},{expiresAtIso:new Date(0).toISOString()},{minOrderAmount:13},
        {discountValue:1.99}]){
      const trial=await couponCheckout(promo,quote);
      Object.assign(trial.rows.get('promoCodes/DEMO'),change);
      const before=structuredClone(trial.rows);
      await assert.rejects(trial.buy('test'),{code:'discountValue' in change?'PRICE_CHANGED':'PROMO_INVALID'});
      assert.deepEqual(trial.rows,before);
    }
  } finally {f.close();}
});

test('editing a coupon cannot reset a concurrent redemption or lower the limit below usage',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const promo=f.store.get(f.sale).promo;
    const {rows,buy,save}=await couponCheckout(promo,quote);
    const [purchase]=await Promise.all([buy('one'),save({...promo,maxUses:4})]);
    assert.equal(rows.get('promoCodes/DEMO').usedCount,1);
    assert.equal(rows.get('promoCodes/DEMO').lastOrderId,purchase.orderId);
    assert.equal(rows.get('promoCodes/DEMO').maxUses,4);
    await buy('two');
    await assert.rejects(save({...promo,maxUses:1}),/limite/);
    assert.equal(rows.get('promoCodes/DEMO').usedCount,2);
    assert.equal(rows.get('promoCodes/DEMO').maxUses,4);
  } finally {f.close();}
});

import {area} from '../../src/server/admin/demoAudit.ts';
import {demoScope} from './demo-content.ts';
test('Une alerte pendant l’attente suspend seulement la campagne différée du périmètre',async()=>{
  const gate={active:1,version:1,updated:Date.now(),suspended:true};
  const path='demoAuditScopes/'+area(demoScope);
  const f=await fixture();
  try{
    f.during(()=>f.store.set(path,gate));
    assert.equal((await f.defer()).status,409);
    assert.equal(f.store.get(f.sale).simulated,0);
    assert.equal(f.store.get(f.yes).settings.remaining,1);
    assert.equal((await f.send()).status,200);
  }finally{f.close();}
  const g=await fixture();
  try{
    g.store.set('demoAuditScopes/'+area({...demoScope,currency:'HTG'}),gate);
    assert.equal((await g.defer()).status,200);
  }finally{g.close();}
});

test('wallet rechecks active currencies before debit but allows an exact paid replay',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const settings=rows.get('storeSettings/public');
    for(const activeCurrencies of [[],['DOP'],['USD','BAD'],null,'USD']){
      settings.activeCurrencies=activeCurrencies;
      const before=structuredClone(rows);
      await assert.rejects(buy('currency'),{code:'CURRENCY_DISABLED'});
      assert.deepEqual(rows,before);
    }
    settings.activeCurrencies=['USD'];
    const first=await buy('currency');
    rows.get('storeSettings/public').activeCurrencies=['HTG'];
    const paid=structuredClone(rows);
    const replay=await buy('currency');
    assert.equal(replay.alreadyExists,true);
    assert.equal(replay.receiptNumber,first.receiptNumber);
    assert.deepEqual(rows,paid);
  } finally {f.close();}
});

test('wallet replay without coupon only returns the receipt for the same purchase',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    Object.assign(rows.get('publicCatalog/demo-item'),{requiresTarget:true,targetFields:['account']});
    const input={promo:null,discountAmount:0,totalAmount:12.5,targetPayload:{account:'demo'},giftMessage:'Démo'};
    const results=await Promise.all([buy('plain',input),buy('plain',input)]);
    assert.deepEqual(results.map(r=>r.alreadyExists).sort(),[false,true]);
    assert.equal(results[0].receiptNumber,results[1].receiptNumber);
    assert.equal(rows.get('clientWallets/demo_USD').balance,37.5);
    const before=structuredClone(rows);
    for(const change of [{item:{id:'other'}},{quantity:2},{unitPrice:10},{totalAmount:10},
      {discountAmount:1},{saleCurrency:'HTG'},{targetPayload:{account:'other'}},{giftMessage:'other'}])
      await assert.rejects(buy('plain',{...input,...change}),{code:'ORDER_CONFLICT'});
    await assert.rejects(buy('plain',{...input,promo:{code:'DEMO'}}),{code:'PROMO_INVALID'});
    assert.deepEqual(rows,before);
    const path='clientOrders/'+results[0].orderId;
    for(const change of [{receiptNumber:null},{receiptNumber:'   '},{receiptNumber:456},{receiptNumber:'a'.repeat(65)},{paymentMethod:'STRIPE'},{paymentStatus:'REMBOURSE'},{paymentStatus:'EN_ATTENTE'}]){
      rows.set(path,{...before.get(path),...change});
      const snapshot=structuredClone(rows);
      await assert.rejects(buy('plain',input),{code:'ORDER_CONFLICT'});
      assert.deepEqual(rows,snapshot);
    }
  } finally {f.close();}
});

test('wallet checkout rejects mismatched wallet data without staging a debit',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const path='clientWallets/demo_USD';
    const wallet=rows.get(path);
    for(const change of [{ownerUid:'another'},{currency:'HTG'},{balance:'50'},{balance:50.001}]){
      rows.set(path,{...wallet,...change});
      const before=structuredClone(rows);
      await assert.rejects(buy('wallet-mismatch'),{code:'INVALID_BALANCE'});
      assert.deepEqual(rows,before);
    }
  } finally {f.close();}
});

test('referral uses only the public mapping and credits once on concurrent checkout retries',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy,reads}=await couponCheckout(f.store.get(f.sale).promo,quote);
    Object.assign(rows.get('clients/demo'),{referredByUid:'CODE',createdAt:new Date()});
    rows.set('referralCodes/CODE',{code:'CODE',ownerUid:'sponsor'});
    rows.set('clients/sponsor',{loyaltyPointsUsd:7});
    const [order]=await Promise.all([buy('same'),buy('same')]);
    assert.ok(reads.includes('referralCodes/CODE'));
    assert.equal(rows.get('clients/sponsor').loyaltyPointsUsd,17);
    assert.equal(rows.get('clients/sponsor').lastReferralOrderId,order.orderId);
    assert.equal(rows.get('clients/demo').referralRewarded,true);
    assert.equal(rows.get('clientNotifications/notif-ref-'+order.orderId).ownerUid,'sponsor');
    assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
  } finally {f.close();}
});

test('display defaults never qualify incomplete legacy referrals for a bonus',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    for(const change of [{createdAt:undefined},{createdAt:null},{createdAt:new Date().toISOString()},
      {createdAt:new Date(0)},{createdAt:new Date(Date.now()+86400000)},
      {referralRewarded:undefined},{referralRewarded:0},{referralRewarded:null},{referredByUid:['CODE']}]){
      const {rows,buy,reads}=await couponCheckout(f.store.get(f.sale).promo,quote);
      Object.assign(rows.get('clients/demo'),{referredByUid:'CODE',createdAt:new Date(),
        createdAtIso:new Date().toISOString(),referralRewarded:false},change);
      rows.set('referralCodes/CODE',{code:'CODE',ownerUid:'sponsor'});
      rows.set('clients/sponsor',{loyaltyPointsUsd:7});
      const order=await buy('legacy');
      assert.ok(!reads.some(path=>path.startsWith('referralCodes/')));
      assert.deepEqual(rows.get('clients/sponsor'),{loyaltyPointsUsd:7});
      assert.equal(rows.has('clientNotifications/notif-ref-'+order.orderId),false);
      assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
    }
  } finally {f.close();}
});

test('invalid referral mappings cannot redirect credit or consume the reward',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    for(const mapping of [undefined,{ownerUid:'sponsor'},{code:'OTHER',ownerUid:'sponsor'},
      ...['demo',' sponsor ',['sponsor'],'bad/path','x'.repeat(129)].map(ownerUid=>({code:'CODE',ownerUid}))]){
      const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
      Object.assign(rows.get('clients/demo'),{referredByUid:'CODE',createdAt:new Date()});
      if(mapping)rows.set('referralCodes/CODE',mapping);
      rows.set('clients/sponsor',{loyaltyPointsUsd:7});
      const order=await buy('invalid');
      assert.deepEqual(rows.get('clients/sponsor'),{loyaltyPointsUsd:7});
      assert.equal(rows.get('clients/demo').referralRewarded,false);
      assert.equal(rows.has('clientNotifications/notif-ref-'+order.orderId),false);
      assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
    }
  } finally {f.close();}
});

test('an explicit zero bonus never falls back to ten points or consumes the referral',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy,reads}=await couponCheckout(f.store.get(f.sale).promo,quote);
    Object.assign(rows.get('clients/demo'),{referredByUid:'CODE',createdAt:new Date()});
    rows.get('storeSettings/public').referralBonusUsd=0;
    rows.set('referralCodes/CODE',{code:'CODE',ownerUid:'sponsor'});
    const order=await buy('zero');
    assert.equal(reads.includes('referralCodes/CODE'),false);
    assert.equal(rows.get('clients/demo').referralRewarded,false);
    assert.equal(rows.has('clientNotifications/notif-ref-'+order.orderId),false);
    assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
  } finally {f.close();}
});

test('missing sponsor rolls back the purchase and below-threshold orders skip the lookup',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy,reads}=await couponCheckout(f.store.get(f.sale).promo,quote);
    Object.assign(rows.get('clients/demo'),{referredByUid:'CODE',createdAt:new Date()});
    rows.set('referralCodes/CODE',{code:'CODE',ownerUid:'missing'});
    const before=structuredClone(rows);
    await assert.rejects(buy('missing'),/Missing target/);
    assert.deepEqual(rows,before);
    reads.length=0;
    rows.get('storeSettings/public').referralMinOrderUsd=12;
    await buy('below');
    assert.equal(reads.includes('referralCodes/CODE'),false);
    assert.equal(rows.get('clients/demo').referralRewarded,false);
    assert.equal(rows.get('clientWallets/demo_USD').balance,38.75);
  } finally {f.close();}
});

test('wallet validates the live target before spending funds or consuming a coupon',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const path='publicCatalog/demo-item';
    rows.set(path,{...rows.get(path),requiresTarget:true,targetSchema:[
      {key:'account',type:'text',minLength:3},
      {key:'region',type:'select',options:[{value:'A'}]}
    ]});
    const before=structuredClone(rows);
    for(const targetPayload of [undefined,{account:'abc'},{account:'ab',region:'A'},
      {account:'abc',region:'B'},{account:'abc',region:'A',extra:'ignored'},
      {account:'a'.repeat(161),region:'A'}]){
      await assert.rejects(buy('target',{targetPayload}),{code:'INVALID_TARGET'});
      assert.deepEqual(rows,before);
    }
    const order=await buy('target',{targetPayload:{region:'A',account:' abc '}});
    assert.equal(rows.get('clientOrders/'+order.orderId).targetPayloadJson,'{"account":"abc","region":"A"}');
  } finally {f.close();}
});

test('wallet never shortens a target to fit an order or match a prior receipt',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const path='publicCatalog/demo-item';
    rows.set(path,{...rows.get(path),requiresTarget:true,targetFields:['a','b','c']});
    const target={a:'x'.repeat(160),b:'y'.repeat(160),c:'"'};
    target.c+='z'.repeat(400-JSON.stringify(target).length);
    const before=structuredClone(rows);
    await assert.rejects(buy('size',{targetPayload:{...target,c:target.c+'z'}}),{code:'INVALID_TARGET'});
    assert.deepEqual(rows,before);
    const order=await buy('size',{targetPayload:target});
    assert.equal(rows.get('clientOrders/'+order.orderId).targetPayloadJson,JSON.stringify(target));
    rows.delete(path);
    const paid=structuredClone(rows);
    const retry=await buy('size',{targetPayload:{c:target.c,b:target.b,a:target.a}});
    assert.equal(retry.alreadyExists,true);
    assert.equal(retry.receiptNumber,order.receiptNumber);
    await assert.rejects(buy('size',{targetPayload:{...target,a:target.a+'1'}}),{code:'PROMO_INVALID'});
    assert.deepEqual(rows,paid);
  } finally {f.close();}
});

test('checkout rejects absent, foreign, malformed and suspended profiles despite cached active data',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const path='clients/demo';
    const profile=rows.get(path);
    for(const change of [null,{uid:'other'},{accountStatus:'UNKNOWN'},{accountStatus:'SUSPENDU'}]){
      if(change) rows.set(path,{...profile,...change});
      else rows.delete(path);
      const before=structuredClone(rows);
      const code=change?.accountStatus==='SUSPENDU'?'ACCOUNT_SUSPENDED':'INVALID_PROFILE';
      await assert.rejects(buy('profile-check',{profile}),{code});
      assert.deepEqual(rows,before);
    }
  } finally {f.close();}
});

test('missing public settings keep manual fulfillment, default rewards and persisted receipt identity',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
    rows.delete('storeSettings/public');
    rows.get('publicCatalog/demo-item').hexzProductId='demo-product';
    const {orderId}=await buy('manual-defaults',{
      settings:{autoFulfillHexz:true,loyaltyCashbackPercent:10},
      clientEmail:'other@example.test',clientName:'Other'
    });
    const order=rows.get('clientOrders/'+orderId);
    assert.equal(order.fulfillmentStatus,'EN_ATTENTE');
    assert.equal(order.loyaltyPointsEarned,11);
    assert.equal(order.clientEmail,'demo@example.test');
    assert.equal(order.clientName,'Demo');
  } finally {f.close();}
});

test('wallet delivery uses the persisted switch and product on creation and replay without another debit',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    for(const flag of [undefined,false,'true',true]){
      const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
      const path='storeSettings/public';
      rows.get(path).autoFulfillHexz=flag;
      rows.get('publicCatalog/demo-item').hexzProductId='demo-product';
      const decision=(result:Awaited<ReturnType<typeof buy>>,product='demo-product')=>
        shouldRetryCheckoutFulfillment({...result,hexzProductId:product,autoFulfillHexz:result.autoFulfillAllowed});
      const first=await buy('guard');
      assert.equal(first.existingFulfillmentStatus,flag===true?'EN_COURS':'EN_ATTENTE');
      assert.equal(decision(first),flag===true);
      assert.equal(decision(first,'replacement'),false);
      for(const enabled of [true,false,undefined]){
        if(enabled===undefined) rows.delete(path);
        else rows.get(path).autoFulfillHexz=enabled;
        const before=structuredClone(rows);
        const retry=await buy('guard');
        assert.equal(retry.receiptNumber,first.receiptNumber);
        assert.equal(decision(retry),enabled===true);
        assert.deepEqual(rows,before);
      }
    }
  } finally {f.close();}
});

test('wallet rejects malformed coupon data before pricing and never reads an invalid coupon path',async()=>{
  const f=await fixture();
  try {
    const quote=await (await f.send()).json();
    const {rows,buy,reads}=await couponCheckout(f.store.get(f.sale).promo,quote);
    const path='promoCodes/DEMO';
    const original=rows.get(path);
    for(const code of ['DE/MO','DEMO/doc/leaf',' ','A','X'.repeat(41),null,5]){
      const count=reads.length;
      await assert.rejects(buy('invalid-path',{promo:{code}}),{code:'PROMO_INVALID'});
      assert.equal(reads.length,count);
    }
    for(const change of [{active:'false'},{code:null},{discountType:'unknown'},{minOrderAmount:-1},
      {currency:''},{discountValue:'10'},{maxUses:1000001},{usedCount:'0'},{expiresAtIso:null}]){
      rows.set(path,{...original,...change});
      const before=structuredClone(rows);
      await assert.rejects(buy('invalid-data'),{code:'PROMO_INVALID'});
      assert.deepEqual(rows,before);
    }
  } finally {f.close();}
});
