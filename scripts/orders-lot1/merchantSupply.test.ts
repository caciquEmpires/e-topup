import {DatabaseSync} from 'node:sqlite';
import {SupplyConflict} from '../../src/server/admin/merchantSupply.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {extensionFixture} from './extensionFixture.ts';

test('Suivi privé, périmètre imposé, lot borné et relecture sans appel fournisseur',async()=>{
  const f=await extensionFixture();
  const url=f.origin+'/api/admin/supply';
  const headers={authorization:'Bearer demo-operator','content-type':'application/json'};
  const post=(body:unknown)=>fetch(url,{headers,method:'POST',body:JSON.stringify(body)});
  try{
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url+'?scope=other',{headers})).status,400);
    const initial=await fetch(url,{headers});
    assert.match(initial.headers.get('cache-control')!,/no-store/);
    const {context,generation,stale}=await initial.json();
    assert.equal(stale,true);
    const command={context,generation};
    assert.equal((await post({...command,feed:'other'})).status,400);
    assert.equal((await post({...command,context:'0'.repeat(64)})).status,409);
    f.provider.allowed=false;
    assert.equal((await post(command)).status,403);
    assert.equal(f.provider.calls,0);
    f.provider.allowed=true;
    const response=await post(command);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.doesNotMatch(JSON.stringify(data),/private|reference|sku|price|demo-operator/);
    assert.equal(data.rows[1].failures,1);
    assert.equal(data.rows[0].state,'ready');
    assert.equal((await post({...command,generation:1})).status,409);
    for(let i=0;i<10;i++)assert.equal((await (await fetch(url,{headers})).json()).generation,1);
    assert.equal(f.provider.calls,2);
    f.policy.revoked=true;
    assert.equal((await fetch(url,{headers})).status,403);
  }finally{f.close();}
});

test('Changement de catalogue ou de session entre lecture et synchronisation',async()=>{
  const f=await extensionFixture();
  const url=f.origin+'/api/admin/supply';
  const headers={authorization:'Bearer demo-operator','content-type':'application/json'};
  try{
    for(const change of [()=>f.provider.draft.revision++,()=>f.policy.version++]){
      const {context,generation}=await (await fetch(url,{headers})).json();
      change();
      const res=await fetch(url,{headers,method:'POST',body:JSON.stringify({context,generation})});
      assert.equal(res.status,409);
      assert.equal(f.provider.calls,0);
    }
  }finally{f.close();}
});


test('Fournisseurs · vingt connexions concurrentes, une seule collecte et un seul journal',async()=>{
  const f=await extensionFixture();
  const stores=Array.from({length:20},()=>f.open());
  try{
    const results=await Promise.allSettled(stores.map(store=>store.syncSupply(f.scope,0)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected'&&r.reason instanceof SupplyConflict).length,19);
    assert.equal(f.provider.calls,2);
    assert.deepEqual(stores[0].history(f.scope).map(e=>e.action),['supply.sync']);
  }finally{stores.forEach(store=>store.close());f.close();}
});

test('Fournisseurs · une collecte expirée ne libère pas la réservation suivante',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const f=await extensionFixture(),a=f.open(),b=f.open(),c=f.open();
  try{
    const first=a.syncSupply(f.scope,0);
    t.mock.timers.tick(60000);
    const next=b.syncSupply(f.scope,0);
    const [old,fresh]=await Promise.allSettled([first,next]);
    assert.equal(old.status,'rejected');
    assert.equal(fresh.status,'fulfilled');
    assert.equal(f.provider.calls,3);
    assert.equal(c.monitorSupply(f.scope).generation,1);
    assert.equal(c.history(f.scope).length,1);
  }finally{a.close();b.close();c.close();f.close();}
});

test('Fournisseurs · arrêt avant la deuxième source si le catalogue change et reprise immédiate',async()=>{
  const f=await extensionFixture(),a=f.open(),b=f.open();
  try{
    const first=a.syncSupply(f.scope,0);
    f.provider.draft.revision++;
    await assert.rejects(first,SupplyConflict);
    assert.equal(f.provider.calls,1);
    assert.equal(b.history(f.scope).length,0);
    const retry=await b.syncSupply(f.scope,0);
    assert.equal(retry.generation,1);
    assert.equal(f.provider.calls,3);
  }finally{a.close();b.close();f.close();}
});

test('Fournisseurs · retrait temporaire du droit entre deux sources, aucun faux incident',async()=>{
  const f=await extensionFixture(),a=f.open();
  try{
    let denyOnce=false;
    Object.defineProperty(f.provider,'allowed',{get(){
      if(!denyOnce)return true;
      denyOnce=false;
      return false;
    }});
    const first=a.syncSupply(f.scope,0);
    denyOnce=true;
    await assert.rejects(first);
    assert.equal(f.provider.calls,1);
    assert.equal(a.history(f.scope).length,0);
    assert.equal((await a.syncSupply(f.scope,0)).generation,1);
  }finally{a.close();f.close();}
});

test('Fournisseurs · échec audit, annulation puis reprise depuis une autre connexion',async()=>{
  const f=await extensionFixture(),a=f.open(),b=f.open(),db=new DatabaseSync(f.file);
  try{
    db.exec("CREATE TRIGGER reject_sync BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit offline'); END");
    await assert.rejects(a.syncSupply(f.scope,0),/audit offline/);
    assert.equal(b.monitorSupply(f.scope).generation,0);
    assert.equal(b.history(f.scope).length,0);
    db.exec('DROP TRIGGER reject_sync');
    assert.equal((await b.syncSupply(f.scope,0)).generation,1);
    assert.equal(b.history(f.scope).length,1);
  }finally{db.close();a.close();b.close();f.close();}
});

type Store=ReturnType<Awaited<ReturnType<typeof extensionFixture>>['open']>;
function disableCatalog(store:Store,scope:Parameters<Store['registry']>[0]){
  let revision=store.registry(scope).revision;
  for(const id of ['statistics','campaigns','promotions','storefront','catalog'] as const)
    revision=store.change(scope,revision,id,false).revision;
  return revision;
}

test('Extensions · catalogue inactif, refus HTTP et direct sans collecte, relecture obligatoire',async()=>{
  const f=await extensionFixture(),admin=f.open();
  const url=f.origin+'/api/admin/supply';
  const headers={authorization:'Bearer demo-operator','content-type':'application/json'};
  const get=async()=> (await fetch(url,{headers})).json();
  const post=({context,generation}:{context:string;generation:number})=>
    fetch(url,{headers,method:'POST',body:JSON.stringify({context,generation})});
  try{
    const initial=await get();
    const revision=disableCatalog(admin,f.scope);
    assert.equal((await get()).canSync,false);
    assert.equal((await post(initial)).status,403);
    await assert.rejects(admin.syncSupply(f.scope,0));
    admin.change(f.scope,revision,'catalog',true);
    assert.equal((await post(initial)).status,409);
    assert.equal(f.provider.calls,0);
    const fresh=await get();
    assert.equal(fresh.canSync,true);
    assert.equal((await post(fresh)).status,200);
    assert.equal(f.provider.calls,2);
  }finally{admin.close();f.close();}
});

test('Extensions · arrêt entre deux sources même après réactivation et reprise sans faux incident',async()=>{
  const f=await extensionFixture(),a=f.open(),b=f.open();
  try{
    const pending=a.syncSupply(f.scope,0);
    const revision=disableCatalog(b,f.scope);
    b.change(f.scope,revision,'catalog',true);
    await assert.rejects(pending,SupplyConflict);
    assert.equal(f.provider.calls,1);
    assert.equal(a.monitorSupply(f.scope).generation,0);
    assert.ok(a.history(f.scope).every(e=>e.action==='extensions.manage'));
    await a.syncSupply(f.scope,0);
    assert.equal(f.provider.calls,3);
  }finally{a.close();b.close();f.close();}
});

test('Extensions · la désactivation conserve les incidents récents sans annoncer de rétablissement',async()=>{
  const f=await extensionFixture(),store=f.open();
  try{
    await store.syncSupply(f.scope,0);
    const before=store.reviewIncidents(f.scope);
    assert.equal(before.items.length,1);
    disableCatalog(store,f.scope);
    assert.equal(store.monitorSupply(f.scope).canSync,false);
    assert.deepEqual(store.reviewIncidents(f.scope).items,before.items);
    assert.equal(store.history(f.scope).some(e=>e.action==='incident.recovered'),false);
    assert.equal(f.provider.calls,2);
  }finally{store.close();f.close();}
});

test('Extensions · aucune confirmation ni trace de succès si la persistance du registre échoue silencieusement',async()=>{
  const f=await extensionFixture(),store=f.open(),db=new DatabaseSync(f.file);
  try{
    db.exec('CREATE TRIGGER skip_registry BEFORE INSERT ON registry BEGIN SELECT RAISE(IGNORE); END');
    assert.throws(()=>store.change(f.scope,0,'storefront',false),/Registre/);
    assert.equal(store.history(f.scope).length,0);
    db.exec("DROP TRIGGER skip_registry; CREATE TRIGGER erase_registry AFTER INSERT ON events BEGIN DELETE FROM registry; END");
    assert.throws(()=>store.change(f.scope,0,'storefront',false),/Registre/);
    assert.equal(store.registry(f.scope).revision,0);
    assert.equal(store.history(f.scope).length,0);
  }finally{db.close();store.close();f.close();}
});

test('Extensions · désactivation pendant la dernière page, observation et journal refusés',async()=>{
  const f=await extensionFixture(),a=f.open(),b=f.open();
  try{
    f.provider.draft.supplierLinks=f.provider.draft.supplierLinks.slice(0,1);
    const pending=a.syncSupply(f.scope,0);
    assert.equal(f.provider.calls,1);
    const revision=disableCatalog(b,f.scope);
    await assert.rejects(pending,SupplyConflict);
    assert.equal(a.monitorSupply(f.scope).generation,0);
    assert.ok(a.history(f.scope).every(e=>e.action==='extensions.manage'));
    b.change(f.scope,revision,'catalog',true);
    assert.equal((await a.syncSupply(f.scope,0)).generation,1);
    assert.equal(f.provider.calls,2);
  }finally{a.close();b.close();f.close();}
});
