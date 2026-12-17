import {listenLocal} from './listen-local.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {delegationRouter,effective} from '../../src/server/admin/delegation.ts';
import {authorize,type Policy} from '../../src/server/admin/access.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {demoScope,assets,demoWorkspace} from './demo-content.ts';

const scope=demoScope;
const manager:Policy={uid:'manager',version:1,revoked:false,grants:[
  {effect:'allow',scope,action:'roles.manage'},
  {effect:'allow',scope,action:'cms.edit'},
  {effect:'allow',scope,action:'incidents.manage'},
  {effect:'allow',scope,action:'wallets.reconcile'}
]};
function fixture(){
  type Ref={path:string;doc:(id:string)=>Ref;collection:(id:string)=>Ref};
  const ref=(path:string):Ref=>{
    const child=(id:string)=>ref(path+'/'+id);
    return {path,doc:child,collection:child};
  };
  const store=new Map<string,any>([['demoRoleManagers/manager',structuredClone(manager)],
    ['demoRoleTargets/target',{eligible:true,owner:false,scope}],['demoContent/studio',demoWorkspace()]]);
  for(const name of ['demoContentPolicies','demoIncidentPolicies','demoFinancePolicies'])
    store.set(name+'/target',{uid:'target',managed:true,revoked:false,grants:[],version:1});
  function tx() {
    const draft=structuredClone(store);
    const get=(r:Ref)=>({get:(k:string)=>draft.get(r.path)?.[k],data:()=>draft.get(r.path)});
    return {get,getAll:(...refs:Ref[])=>refs.map(get),
      update:(r:Ref,data:object)=>draft.set(r.path,{...draft.get(r.path),...data}),
      create:(r:Ref,data:object)=>{assert.ok(!draft.has(r.path));draft.set(r.path,data);},
      commit:()=>{for(const [k,v] of draft) store.set(k,v);}};
  }
  const db={collection:ref,runTransaction:async(work:(t:ReturnType<typeof tx>)=>Promise<unknown>)=>{
    const t=tx();const result=await work(t);t.commit();return result;
  }} as unknown as Firestore;
  const auth={verifyIdToken:async(token:string)=>({
    uid:token==='target'?'target':'manager',email_verified:true,
    auth_time:Math.floor(Date.now()/1000)-(token==='stale'?601:0),
    firebase:{sign_in_second_factor:token==='single'?undefined:'totp'}
  })} as unknown as Auth;
  const app=express();
  app.use('/roles',delegationRouter(auth,db));
  app.use('/studio',contentRouter(auth,db,assets));
  return {app,store,db};
}
test('delegation enforces MFA, scope, eligibility, policy versions, explicit denies and immediate revocation',async()=>{
  const {app,store,db}=fixture();
  const server = await listenLocal(app);
  try{
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const root='http://127.0.0.1:'+address.port;
    const until=Date.now()+60000;
    const request=(token='manager',version=1,operation='grant',role='editor',expiration=until)=>
      fetch(root+'/roles/'+role+'/target',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({version,operation,until:expiration})});
    const read=(view='preview')=>fetch(root+'/studio?view='+view,{headers:{authorization:'Bearer target'}});
    assert.equal((await read()).status,403);
    for(const token of ['single','stale','target']) assert.equal((await request(token)).status,403);
    assert.equal((await request('manager',1,'grant','editor',until+3600000)).status,403);
    const profile='demoRoleTargets/target',priv='demoContentPolicies/target',issuer='demoRoleManagers/manager';
    store.get(profile).owner=true;
    assert.equal((await request()).status,403);
    store.get(profile).owner=false;
    store.get(profile).scope={...scope,market:'forbidden'};
    assert.equal((await request()).status,403);
    store.get(profile).scope=scope;
    store.get(priv).grants=[{effect:'deny',action:'cms.edit',scope:{market:scope.market}}];
    assert.equal((await request()).status,403);
    store.get(priv).grants=[];
    assert.equal((await request()).status,200);
    assert.equal((await request()).status,409);
    assert.equal((await read()).status,200);
    assert.equal((await read('release')).status,403);
    assert.equal((await read('modules')).status,403);
    store.get(profile).eligible=false;
    assert.equal((await read()).status,403);
    store.get(profile).eligible=true;
    store.get(issuer).version=2;
    assert.equal((await read()).status,403);
    store.get(issuer).version=1;
    store.get(issuer).revoked=true;
    assert.equal((await read()).status,403);
    store.get(issuer).revoked=false;
    await assert.rejects(db.runTransaction(tx=>effective(db,tx,store.get(priv),until)));
    assert.equal((await request('manager',2,'revoke')).status,200);
    assert.equal((await read()).status,403);
    for(const [role,collection,right] of [['reviewer','demoIncidentPolicies','incidents.manage'],
      ['analyst','demoFinancePolicies','wallets.reconcile']] as const){
      assert.equal((await request('manager',1,'grant',role)).status,200);
      const p=await db.runTransaction(tx=>effective(db,tx,store.get(collection+'/target'),Date.now()));
      const actor={uid:'target',version:2};
      authorize(p,actor,right,scope,Date.now());
      assert.throws(()=>authorize(p,actor,'finance.export',scope,Date.now()));
      assert.throws(()=>authorize(p,actor,'roles.manage',scope,Date.now()));
    }
    const audit=[...store].filter(([path])=>path.includes('/audit/')).map(([,value])=>value);
    assert.equal(audit.length,4);
    assert.doesNotMatch(JSON.stringify(audit),/"manager"|"target"|Bearer/);
  }finally{server.close(()=>{});}
});

test('Le verrou de récupération exige une nouvelle authentification et conserve les refus',async()=>{
  const {db}=fixture();
  const base={...manager,grants:[...manager.grants,{effect:'deny' as const,scope,action:'cms.edit' as const}]};
  const resolve=(locked:boolean,after:number,authTime?:number)=>db.runTransaction(tx=>
    effective(db,tx,{...base,recovery:{locked,after}},2000,authTime));
  await assert.rejects(resolve(true,1000,1500));
  for(const authTime of [undefined,NaN,999,1000,2001]) await assert.rejects(resolve(false,1000,authTime));
  for(const cutoff of [-1,NaN,0.5]) await assert.rejects(resolve(false,cutoff,1500));
  const restored=await resolve(false,1000,1500);
  assert.deepEqual(restored?.grants,base.grants);
  assert.throws(()=>authorize(restored,{uid:manager.uid,version:1},'cms.edit',scope,2000));
});
