import test from 'node:test';
import assert from 'node:assert/strict';
import {extensionFixture} from './extensionFixture.ts';

test('Journal privé · pagination stable, filtre, refus de curseur hors contexte et révocation',async()=>{
  const f=await extensionFixture();
  const url=f.origin+'/api/admin/history';
  const headers={authorization:'Bearer demo-operator'};
  const get=(suffix='')=>fetch(url+suffix,{headers});
  try{
    const db=f.open();
    try{
      for(let i=0;i<12;i++)db.change(f.scope,i,'storefront',i%2===1);
      await db.financeReport(f.scope,'json');
    }finally{db.close();}
    const response=await get();
    assert.match(response.headers.get('cache-control')!,/private, no-store/);
    const page=await response.json();
    assert.equal(page.events.length,10);
    assert.equal(page.events[0].action,'wallets.reconcile');
    assert.deepEqual(Object.keys(page.events[0]).sort(),['action','at']);
    assert.doesNotMatch(JSON.stringify(page),/demo-operator|storefront|operatorHash|detail|revision/);
    const more='?cursor='+page.next;
    const writer=f.open();
    try{writer.change(f.scope,12,'storefront',false);}finally{writer.close();}
    const tail=await (await get(more)).json();
    assert.equal(tail.events.length,3);
    assert.equal(tail.next,null);
    const filtered=await (await get('?action=extensions.manage')).json();
    assert.ok(filtered.events.every((e:{action:string})=>e.action==='extensions.manage'));
    assert.equal((await (await get('?action=extensions.manage&cursor='+filtered.next)).json()).events.length,3);
    assert.equal((await get(more+'&action=extensions.manage')).status,409);
    assert.equal((await get(more+'x')).status,409);
    f.policy.version++;
    assert.equal((await get(more)).status,409);
    f.policy.revoked=true;
    assert.equal((await get(more)).status,403);
    assert.equal((await get()).status,403);
  }finally{f.close();}
});

test('Journal privé · contrôles de méthode, périmètre et droit indépendant',async()=>{
  const f=await extensionFixture();
  const url=f.origin+'/api/admin/history';
  const headers={authorization:'Bearer demo-operator'};
  try{
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url,{headers,method:'POST'})).status,405);
    for(const q of ['scope=other','action=constructor','cursor=','action=role.grant&action=role.revoke'])
      assert.equal((await fetch(url+'?'+q,{headers})).status,400);
    assert.deepEqual(await (await fetch(url,{headers})).json(),{events:[],next:null});
    f.policy.grants=f.policy.grants.filter(g=>g.action!=='audit.read');
    assert.equal((await fetch(url,{headers})).status,403);
    assert.equal(f.provider.calls+f.stats.reads,0);
  }finally{f.close();}
});

import express from 'express';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {merchantRouter} from '../../src/server/admin/merchantRouter.ts';

type Fixture=Awaited<ReturnType<typeof extensionFixture>>;
async function instance(f:Fixture,options?:{key:Buffer;journal:string}){
  const app=express();
  app.use('/api/admin',merchantRouter(async token=>token===f.policy.uid?
    {scope:f.scope,store:f.open()}:undefined,options));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error('loopback');
  return {
    read:(cursor?:string)=>fetch('http://127.0.0.1:'+address.port+'/api/admin/history?action=extensions.manage'+
      (cursor?'&cursor='+encodeURIComponent(cursor):''),{headers:{authorization:'Bearer '+f.policy.uid}}),
    close:()=>server.close()
  };
}
function populate(f:Fixture){
  const db=f.open();
  try{for(let i=0;i<24;i++)db.change(f.scope,i,'storefront',i%2===1);}
  finally{db.close();}
}

test('Journal · reprise interinstances, rotation, cloisonnement et révocation',async()=>{
  const f=await extensionFixture(),config={key:randomBytes(32),journal:'private-a'};
  const a=await instance(f,config),b=await instance(f,config);
  const other=await instance(f,{...config,journal:'private-b'});
  const rotated=await instance(f,{...config,key:randomBytes(32)});
  const local=await instance(f);
  try{
    populate(f);
    const first=await (await a.read()).json();
    assert.equal(first.events.length,10);
    a.close();
    const second=await b.read(first.next);
    assert.equal(second.status,200);
    const page=await second.json();
    assert.equal(page.events.length,10);
    assert.doesNotMatch(JSON.stringify(page),/private-a|operatorHash|demo-operator|detail/);
    const last=await (await b.read(page.next)).json();
    assert.equal(last.events.length,4);
    assert.equal(last.next,null);
    for(const server of [other,rotated,local])assert.equal((await server.read(first.next)).status,409);
    f.policy.revoked=true;
    assert.equal((await b.read(first.next)).status,403);
    assert.equal(f.provider.calls+f.stats.reads,0);
  }finally{for(const s of [a,b,other,rotated,local])s.close();f.close();}
});

test('Journal · rupture de continuité après retrait de la ligne attendue',async()=>{
  const f=await extensionFixture(),server=await instance(f),db=new DatabaseSync(f.file);
  try{
    populate(f);
    const first=await (await server.read()).json();
    db.exec('DELETE FROM events WHERE seq=14');
    assert.equal((await server.read(first.next)).status,409);
    assert.equal((await server.read()).status,200);
  }finally{db.close();server.close();f.close();}
});

test('Journal · échéance initiale non prolongée par les pages intermédiaires',async t=>{
  const f=await extensionFixture(),db=f.open();
  try{
    populate(f);
    t.mock.timers.enable({apis:['Date'],now:Date.now()});
    const key=randomBytes(32);
    const first=db.eventPage(f.scope,key)!;
    t.mock.timers.tick(299999);
    const next=db.eventPage(f.scope,key,undefined,first.next!)!;
    assert.equal(next.events.length,10);
    t.mock.timers.tick(1);
    assert.equal(db.eventPage(f.scope,key,undefined,next.next!),null);
  }finally{db.close();f.close();}
});

test('Journal · configuration partagée invalide refusée dès le montage',()=>{
  for(const options of [{key:randomBytes(31),journal:'a'},{key:randomBytes(32),journal:''},
    {key:randomBytes(32),journal:'other/store'}])
    assert.throws(()=>merchantRouter(async()=>undefined,options),/Configuration du journal invalide/);
});
