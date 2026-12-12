import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {campaignRouter} from '../../src/server/admin/campaignRouter.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {assets,demoWorkspace,demoCampaign,demoAudience,contentPolicy} from './demo-content.ts';

test('module switches, campaign permissions, legacy quote, one notification and consent-aware statistics',async()=>{
  const sale='demoCampaigns/demo-sale', grants='demoContentPolicies/reader';
  const yes='demoAudience/demo-yes',no='demoAudience/demo-no';
  let store=new Map<string,any>([[sale,demoCampaign(Date.now())],[yes,demoAudience(true)],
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
  const auth={verifyIdToken:async()=>({uid:'reader',email_verified:true})} as unknown as Auth;
  const app=express();
  app.use('/studio',contentRouter(auth,db,assets));
  app.use('/campaigns',campaignRouter(auth,db));
  const server=app.listen(0,'127.0.0.1',()=>{});
  try {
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
    const initial=await (await registry()).json();
    assert.equal(initial.data.length,9);
    assert.ok(initial.data.every((row:{enabled:boolean})=>row.enabled));
    store.get(grants).grants.push({action:'extensions.manage',effect:'deny',scope:{}});
    assert.equal((await registry()).status,403);
    assert.equal((await toggle('statistics',false)).status,403);
    store.get(grants).grants.pop();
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
    store.get(grants).grants.push({action:'notifications.simulate',scope:{},effect:'deny'});
    assert.equal((await send()).status,403);
    store.get(grants).grants.pop();
    store.get(yes).scope={...store.get(yes).scope,region:'other'};
    assert.equal((await send()).status,403);
    store.set(yes,demoAudience(true));
    for(const change of [{currency:'DOP'},{active:false},{minOrderAmount:13},{usedCount:3},{expiresAtIso:'invalid'},
      {expiresAtIso:new Date(0).toISOString()}]){
      store.get(sale).promo={...demoCampaign(Date.now()).promo,...change};
      assert.equal((await send()).status,409);
    }
    store.get(sale).promo=demoCampaign(Date.now()).promo;
    const results=await Promise.all([send(),send()].map(async response=>(await response).json()));
    assert.equal(results.filter(r=>r.duplicate).length,1);
    const delivered=results.find(r=>r.stage==='simulated');
    assert.equal(delivered.discountMinor,125);
    assert.match(delivered.preview,/Oferta/);
    assert.equal(store.get(yes).settings.remaining,0);
    assert.equal(store.get(sale).promo.usedCount,0);
    assert.deepEqual(await (await send('demo-no')).json(),{mode:'fixture',stage:'suppressed',preview:null});
    assert.equal(store.get(no).settings.remaining,1);
    assert.deepEqual(await (await stats()).json(),{mode:'fixture',simulated:1,suppressed:1});
    const before=store.get('demoContent/studio').generation;
    const order=['statistics','campaigns','promotions','storefront','media','navigation','pages','catalog'];
    for(const key of order) assert.equal((await toggle(key,false)).status,200);
    assert.equal((await toggle('catalog',false)).status,200);
    const disabled=await (await registry()).json();
    assert.equal(disabled.generation,before+8);
    assert.deepEqual(disabled.data.filter((m:{enabled:boolean})=>m.enabled).map((m:{id:string})=>m.id),['core']);
    assert.equal((await post('/studio',{generation:before,command:{action:'toggle',id:'catalog',enabled:true}})).status,409);
    for(const key of order.reverse()) assert.equal((await toggle(key,true)).status,200);
    assert.deepEqual((await (await registry()).json()).data,initial.data);
    assert.equal([...store.keys()].filter(k=>k.startsWith('demoContent/studio/audit/')).length,before+16);
    assert.deepEqual(await (await stats()).json(),{mode:'fixture',simulated:1,suppressed:1});
    assert.equal((await (await send()).json()).duplicate,true);
    store.get(grants).revoked=true;
    assert.equal((await stats()).status,403);
    assert.equal((await send()).status,403);
  } finally {server.close(()=>{});}
});
