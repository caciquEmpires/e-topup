import assert from 'node:assert/strict';
import test from 'node:test';
import {extensionFixture} from './extensionFixture.ts';
import {demoSite} from './demo-content.ts';
import {inspectModules} from '../../src/server/admin/extensions.ts';

test('Extensions · écriture conditionnelle, portée, audit, révocation et contrôle du CMS privé',async()=>{
  const f=await extensionFixture();
  const root=f.origin+'/api/admin/';
  const headers={Authorization:'Bearer demo-operator','Content-Type':'application/json'};
  const get=()=>fetch(root+'extensions',{headers});
  const post=(data:object,path='extensions')=>fetch(root+path,{method:'POST',headers,body:JSON.stringify(data)});
  try{
    assert.equal((await fetch(root+'extensions')).status,401);
    const first=await get();
    assert.match(first.headers.get('cache-control')??'',/no-store/);
    const {revision,context}=await first.json();
    const cmd={revision,context,id:'storefront',enabled:false};
    for(const id of ['stripe','webhook','core','toString',['pages']]){
      assert.equal((await post({...cmd,id})).status,400);
    }
    assert.equal((await post({...cmd,scope:f.scope})).status,400);
    assert.equal((await post({...cmd,context:'stale'})).status,409);
    assert.equal((await post({...cmd,id:'catalog'})).status,409);
    const draft={context:(await (await fetch(root+'studio?view=draft',{headers})).json()).context,generation:0,registryRevision:0,command:{action:'save',site:demoSite}};
    assert.equal((await post(draft,'studio')).status,200);
    const race=await Promise.all([post(cmd),post(cmd)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const read=await (await get()).json();
    assert.equal(read.revision,1);
    assert.equal(read.active.includes('storefront'),false);
    const preview=async()=> (await fetch(root+'studio?view=preview',{headers})).json();
    assert.equal((await preview()).data,null);
    assert.equal((await post({...cmd,revision:1,enabled:true})).status,200);
    assert.equal((await preview()).data.revision,1);
    const db=f.open();
    try{assert.equal(db.history(f.scope).filter(r=>r.action==='extensions.manage').length,2);}
    finally{db.close();}
    f.policy.grants=f.policy.grants.filter(g=>g.action!=='extensions.manage');
    assert.equal((await get()).status,403);
    assert.equal((await post({...cmd,revision:2})).status,403);
  }finally{f.close();}
});

test('Extensions · refuser une dépendance non textuelle même si sa conversion est valide',()=>{
  assert.throws(()=>inspectModules({revision:0,active:['core',['pages'] as never]}));
});
