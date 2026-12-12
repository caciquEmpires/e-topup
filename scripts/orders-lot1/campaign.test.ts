import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {campaignRouter} from '../../src/server/admin/campaignRouter.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {assets,demoWorkspace,demoCampaign,demoAudience,contentPolicy} from './demo-content.ts';

async function fixture(realTime=false) {
  let now=Date.now();
  let onWait=()=>{};
  let authenticated=true;
  const clock={now:()=>now,wait:async(ms:number)=>{now+=ms;onWait();}};
  const sale='demoCampaigns/demo-sale', grants='demoContentPolicies/reader';
  const yes='demoAudience/demo-yes',no='demoAudience/demo-no';
  let store=new Map<string,any>([[sale,demoCampaign(now)],[yes,demoAudience(true)],
    [no,demoAudience(false)],[grants,contentPolicy('reader')],['demoContent/studio',demoWorkspace()]]);
  type Ref={path:string;doc:(id:string)=>Ref;collection:(id:string)=>Ref};
  const ref=(path:string):Ref=>({path,doc:id=>ref(path+'/'+id),collection:id=>ref(path+'/'+id)});
  let tail=Promise.resolve<unknown>(null);
  const db={collection:ref,runTransaction:(work:(t:unknown)=>Promise<unknown>)=>{
    const pending=tail.then(async()=>{
      const draft=structuredClone(store);
      const result=await work({
        getAll:(...refs:Ref[])=>refs.map(r=>({data:()=>draft.get(r.path),exists:draft.has(r.path)})),
        update:(r:Ref,data:Record<string,unknown>)=>{
          const row=draft.get(r.path);
          for(const [key,value] of Object.entries(data)){
            if (key==='settings.remaining') row.settings.remaining=value;
            else row[key]=value;
          }
        },
        set:(r:Ref,data:object)=>draft.set(r.path,data),
        create:(r:Ref,data:object)=>{assert.ok(!draft.has(r.path));draft.set(r.path,data);}
      });
      store=draft;return result;
    });
    tail=pending.catch(()=>undefined);return pending;
  }} as unknown as Firestore;
  const auth={verifyIdToken:async(_token:string,check:boolean)=>{
    assert.equal(check,true);
    if(!authenticated) throw Error('expired');
    return {uid:'reader',email_verified:true};
  }} as unknown as Auth;
  const app=express();
  app.use('/studio',contentRouter(auth,db,assets));
  app.use('/campaigns',campaignRouter(auth,db,realTime?undefined:clock));
  const server=app.listen(0,'127.0.0.1',()=>{});
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const root='http://127.0.0.1:'+address.port;
  const headers={authorization:'Bearer fixture','content-type':'application/json'};
  const post=(path:string,data:object)=>fetch(root+path,{method:'POST',headers,body:JSON.stringify(data)});
  const path='/campaigns/demo-sale';
  const send=(target='demo-yes')=>post(path,{target});
  const stats=()=>fetch(root+path,{headers});
  const toggle=(id:string,enabled:boolean)=>post('/studio',{generation:store.get('demoContent/studio').generation,
    command:{action:'toggle',id,enabled}});
  const registry=()=>fetch(root+'/studio?view=modules',{headers});
  return {sale,grants,yes,no,post,path,send,stats,toggle,registry,
    get store(){return store;}, close:()=>server.close(()=>{}),
    defer:()=>post(path+'/deferred',{target:'demo-yes'}),
    during:(fn:()=>void)=>{onWait=fn;}, revoke:()=>{authenticated=false;},
    advance:(ms:number)=>{now+=ms;}};
}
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
