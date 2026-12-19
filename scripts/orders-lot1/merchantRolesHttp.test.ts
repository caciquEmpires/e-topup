import test from 'node:test';
import assert from 'node:assert/strict';
import {extensionFixture} from './extensionFixture.ts';

const command={uid:'demo-member',role:'analyst',minutes:15};
function client(origin:string){
  return (body:object,step='review')=>fetch(origin+'/api/admin/roles/'+step,{
    method:'POST',headers:{authorization:'Bearer demo-operator','content-type':'application/json'},
    body:JSON.stringify(body)});
}

test('Rôles · accès financier délégué borné, retrait immédiat et audit',async()=>{
  const f=await extensionFixture(),post=client(f.origin);
  try{
    const response=await post(command);
    assert.match(response.headers.get('cache-control')!,/no-store/);
    const view=await response.json();
    assert.equal(view.revision,0);
    assert.doesNotMatch(JSON.stringify(view),/demo-member|demo-operator|grants/);
    const grant={...command,confirmation:view.confirmation};
    assert.equal((await post({...grant,minutes:60},'confirm')).status,409);
    const results=await Promise.all([post(grant,'confirm'),post(grant,'confirm')]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const db=f.asAnalyst(1);
    try{
      assert.equal((await db.financeReport(f.scope,'json')).asOf,new Date(f.snapshot.asOf).toISOString());
      await assert.rejects(db.financeReport(f.scope,'csv'));
      const revoke={...command,minutes:0};
      const {confirmation}=await (await post(revoke)).json();
      assert.equal((await post({...revoke,confirmation},'confirm')).status,200);
      await assert.rejects(db.financeReport(f.scope,'json'));
    }finally{db.close();}
    const admin=f.open();
    try{assert.deepEqual(admin.history(f.scope).map(row=>row.action),['role.revoke','wallets.reconcile','role.grant']);}
    finally{admin.close();}
  }finally{f.close();}
});

test('Rôles · MFA, annuaire, profil, périmètre et commandes refusées',async()=>{
  const f=await extensionFixture(),post=client(f.origin);
  try{
    for(const patch of [{role:'owner'},{minutes:61},{scope:f.scope},{uid:'invalid/id'}])
      assert.equal((await post({...command,...patch})).status,400);
    assert.equal((await post({...command,uid:f.policy.uid})).status,403);
    const {confirmation}=await (await post(command)).json();
    const commit=()=>post({...command,confirmation},'confirm');
    f.member.policy.version++;
    assert.equal((await commit()).status,409);
    f.member.scope.currency='HTG';
    assert.equal((await post(command)).status,403);
    f.member.scope.currency='USD';
    f.member.locked=true;
    assert.equal((await commit()).status,403);
    f.member.locked=false;
    f.manager.secondFactor=false;
    assert.equal((await post(command)).status,403);
    f.manager.secondFactor=true;
    f.manager.authTime-=300001;
    assert.equal((await post(command)).status,403);
    const admin=f.open();
    try{assert.equal(admin.history(f.scope).length,0);}finally{admin.close();}
  }finally{f.close();}
});

import express from 'express';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {merchantRouter} from '../../src/server/admin/merchantRouter.ts';

type Fixture=Awaited<ReturnType<typeof extensionFixture>>;
async function instance(f:Fixture,options?:Parameters<typeof merchantRouter>[2]){
  const app=express();
  app.use('/api/admin',merchantRouter(async token=>token===f.policy.uid?
    {scope:f.scope,store:f.open()}:undefined,undefined,options));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  assert.ok(address&&typeof address!=='string');
  return {post:client('http://127.0.0.1:'+address.port),close:()=>server.close()};
}

test('Rôles · bascule entre instances, concurrence et révocation sur le registre commun',async()=>{
  const f=await extensionFixture(),options={key:randomBytes(32),registry:'directory-a'};
  const a=await instance(f,options),b=await instance(f,options),c=await instance(f,options);
  const other=await instance(f,{...options,registry:'directory-b'});
  const rotated=await instance(f,{...options,key:randomBytes(32)});
  try{
    const view=await (await a.post(command)).json();
    assert.doesNotMatch(JSON.stringify(view),/directory-a|demo-member|demo-operator/);
    const grant={...command,confirmation:view.confirmation};
    for(const post of [other.post,rotated.post,client(f.origin)])
      assert.equal((await post(grant,'confirm')).status,409);
    const responses=await Promise.all([b.post(grant,'confirm'),c.post(grant,'confirm')]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    const analyst=f.asAnalyst(1);
    try{
      await analyst.financeReport(f.scope,'json');
      const revoke={...command,minutes:0};
      const {confirmation}=await (await b.post(revoke)).json();
      assert.equal((await a.post({...revoke,confirmation},'confirm')).status,200);
      await assert.rejects(analyst.financeReport(f.scope,'json'));
      assert.equal((await c.post(grant,'confirm')).status,409);
    }finally{analyst.close();}
    const db=f.open();
    try{assert.deepEqual(db.history(f.scope).map(r=>r.action),['role.revoke','wallets.reconcile','role.grant']);}
    finally{db.close();}
  }finally{for(const s of [a,b,c,other,rotated])s.close();f.close();}
});

test('Rôles · après renouvellement du second facteur une nouvelle revue est nécessaire',async()=>{
  const f=await extensionFixture(),post=client(f.origin);
  try{
    f.manager.authTime-=10000;
    const old=await (await post(command)).json();
    f.manager.authTime=Date.now();
    assert.equal((await post({...command,confirmation:old.confirmation},'confirm')).status,409);
    const fresh=await (await post(command)).json();
    assert.equal((await post({...command,confirmation:fresh.confirmation},'confirm')).status,200);
  }finally{f.close();}
});

test('Rôles · configuration dédiée obligatoire en mode partagé',()=>{
  const verify=async()=>undefined,key=randomBytes(32);
  for(const options of [{key,registry:''},{key,registry:'invalid/path'},{key:randomBytes(31),registry:'a'}])
    assert.throws(()=>merchantRouter(verify,undefined,options),/Configuration des rôles/);
  assert.throws(()=>merchantRouter(verify,{key,journal:'audit'},{key:Buffer.from(key),registry:'a'}),/distinctes/);
});

test('Rôles · le délai de deux minutes reste celui de la revue initiale après bascule',async t=>{
  const f=await extensionFixture(),options={key:randomBytes(32),registry:'directory-a'};
  const a=await instance(f,options),b=await instance(f,options);
  try{
    t.mock.timers.enable({apis:['Date'],now:Date.now()});
    const {confirmation}=await (await a.post(command)).json();
    t.mock.timers.tick(120000);
    assert.equal((await b.post({...command,confirmation},'confirm')).status,409);
    const fresh=await (await b.post(command)).json();
    t.mock.timers.tick(30000);
    const result=await a.post({...command,confirmation:fresh.confirmation},'confirm');
    assert.equal(result.status,200);
    assert.equal((await result.json()).expires,fresh.until);
  }finally{a.close();b.close();f.close();}
});
