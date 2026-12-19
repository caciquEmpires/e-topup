import {openMerchantStore} from '../../src/server/admin/merchantStore.ts';
import {Forbidden} from '../../src/server/admin/access.ts';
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

test('Extensions et Apparence · formulaires séparés par module, opérateur et version des droits',async()=>{
  const f=await extensionFixture();
  const read=async(path:string)=>await (await fetch(f.origin+'/api/admin/'+path,{
    headers:{authorization:'Bearer '+f.policy.uid}})).json();
  const send=(path:string,body:object)=>fetch(f.origin+'/api/admin/'+path,{
    method:'POST',headers:{authorization:'Bearer '+f.policy.uid,'content-type':'application/json'},
    body:JSON.stringify(body)});
  try{
    const ext=await read('extensions'),draft=await read('studio?view=draft');
    const toggle={context:ext.context,revision:0,id:'storefront',enabled:false};
    const save={context:draft.context,generation:0,registryRevision:0,command:{action:'save',site:demoSite}};
    assert.notEqual(ext.context,draft.context);
    assert.equal((await send('extensions',{...toggle,context:draft.context})).status,409);
    assert.equal((await send('studio',{...save,context:ext.context})).status,409);
    const initial=f.policy.uid;
    for(const uid of ['demo-replacement',initial]){
      f.policy.uid=uid;
      if(uid===initial)f.policy.version++;
      assert.equal((await send('extensions',toggle)).status,409);
      assert.equal((await send('studio',save)).status,409);
    }
    const db=f.open();
    try{
      assert.equal(db.history(f.scope).length,0);
      assert.equal(db.registry(f.scope).revision,0);
      assert.equal(db.contentView(f.scope,'draft').generation,0);
    }finally{db.close();}
    const refreshed=await read('studio?view=draft');
    assert.equal((await send('studio',{...save,context:refreshed.context})).status,200);
    assert.equal((await send('extensions',{...toggle,context:(await read('extensions')).context})).status,200);
    assert.equal(f.provider.calls+f.stats.reads,0);
  }finally{f.close();}
});

test('Extensions · refus si le gestionnaire change avant inscription au journal',async()=>{
  const f=await extensionFixture();
  let calls=0;
  const db=openMerchantStore(f.file,{
    current:()=>{
      const uid=++calls===1?'operator-a':'operator-b';
      return {actor:{uid,version:f.policy.version},policy:{...f.policy,uid}};
    },
    snapshot:()=>{throw Error('unexpected');}
  });
  try{
    assert.throws(()=>db.change(f.scope,0,'storefront',false),Forbidden);
    assert.equal(db.registry(f.scope).revision,0);
    assert.deepEqual(db.history(f.scope),[]);
  }finally{db.close();f.close();}
});
