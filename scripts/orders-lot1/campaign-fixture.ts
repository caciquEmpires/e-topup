import {listenLocal} from './listen-local.ts';
import assert from 'node:assert/strict';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {campaignRouter} from '../../src/server/admin/campaignRouter.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {assets,demoWorkspace,demoCampaign,demoAudience,contentPolicy} from './demo-content.ts';

export async function fixture(realTime=false) {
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
  const server = await listenLocal(app);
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
