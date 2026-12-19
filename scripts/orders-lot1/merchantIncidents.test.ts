import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {extensionFixture} from './extensionFixture.ts';

type View={generation:number;context:string;items:{version:number;status:string;mine:boolean;id:string}[]};
function api(origin:string,uid='demo-member'){
  return (command?:object,path='supply-incidents')=>fetch(origin+'/api/admin/'+path,{
    method:command?'POST':'GET',headers:{authorization:'Bearer '+uid,'content-type':'application/json'},
    body:command?JSON.stringify(command):undefined
  });
}
function cmd(view:View,action:string){
  const {id,version}=view.items[0];
  return {id,version,generation:view.generation,context:view.context,action};
}

test('Incidents · réviseur isolé, prise concurrente, révocation et reprise par le gestionnaire',async()=>{
  const f=await extensionFixture(),admin=f.open();
  const client=api(f.origin),manager=api(f.origin,f.policy.uid);
  try{
    assert.equal((await client()).status,403);
    admin.changeRole(f.member.policy.uid,'reviewer',0,Date.now()+60000);
    assert.equal((await client(undefined,'supply')).status,403);
    assert.equal((await (await client()).json()).stale,true);
    await admin.syncSupply(f.scope,0);
    const response=await client();
    assert.match(response.headers.get('cache-control')!,/no-store/);
    const first=await response.json();
    assert.doesNotMatch(JSON.stringify(first),/demo-member|demo-operator|private|reference|health|owner/);
    assert.equal(first.items.length,1);
    const claim=cmd(first,'claim');
    for(const patch of [{action:'resolve'},{uid:'other'},{scope:f.scope},{version:-1}])
      assert.equal((await client({...claim,...patch})).status,400);
    assert.equal((await manager(claim)).status,409);
    const race=await Promise.all([client(claim),client(claim)]);
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const assigned=await (await client()).json();
    assert.equal(assigned.items[0].mine,true);
    const other=await (await manager()).json();
    assert.equal(other.items[0].mine,false);
    assert.equal(other.items[0].canRelease,false);
    assert.equal((await manager(cmd(other,'release'))).status,403);
    assert.equal(assigned.items[0].canRelease,true);
    assert.equal((await manager(cmd(other,'investigate'))).status,403);
    const active=await (await client(cmd(assigned,'investigate'))).json();
    assert.equal(active.items[0].status,'investigating');
    admin.changeRole(f.member.policy.uid,'reviewer',1,null);
    assert.equal((await client(cmd(active,'release'))).status,403);
    assert.equal((await client()).status,403);
    const current=await (await manager()).json();
    assert.equal(current.items[0].canRelease,true);
    const released=await (await manager(cmd(current,'release'))).json();
    assert.equal(released.items[0].status,'open');
    assert.equal(released.items[0].version,3);
    assert.equal(f.provider.calls,2);
    assert.deepEqual(admin.history(f.scope).map(e=>e.action),[
      'incident.release','role.revoke','incident.investigate','incident.claim','supply.sync','role.grant']);
  }finally{admin.close();f.close();}
});

test('Incidents · conservation pendant synchronisation, rétablissement et nouvelle panne',async()=>{
  const f=await extensionFixture(),admin=f.open(),manager=api(f.origin,f.policy.uid);
  try{
    await admin.syncSupply(f.scope,0);
    const first=await (await manager()).json();
    const syncing=admin.syncSupply(f.scope,1);
    admin.reviewIncidents(f.scope,{...cmd(first,'claim'),action:'claim'});
    await syncing;
    const continued=await (await manager()).json();
    assert.equal(continued.items[0].status,'assigned');
    assert.equal(continued.items[0].failures,2);
    assert.equal((await manager(cmd(first,'claim'))).status,409);
    f.provider.offline=false;
    await admin.syncSupply(f.scope,2);
    assert.deepEqual((await (await manager()).json()).items,[]);
    assert.equal(admin.history(f.scope).filter(e=>e.action==='incident.recovered').length,1);
    f.provider.offline=true;
    await admin.syncSupply(f.scope,3);
    const again=await (await manager()).json();
    assert.equal(again.items[0].status,'open');
    assert.equal(again.items[0].version,0);
    f.provider.draft.revision++;
    assert.equal((await manager(cmd(again,'claim'))).status,409);
    assert.deepEqual(await (await manager()).json(),{stale:true,items:[]});
  }finally{admin.close();f.close();}
});

test('Incidents · échec du journal annule la prise en charge',async()=>{
  const f=await extensionFixture(),admin=f.open(),manager=api(f.origin,f.policy.uid);
  try{
    await admin.syncSupply(f.scope,0);
    const initial=await (await manager()).json();
    const db=new DatabaseSync(f.file);
    try{db.exec("CREATE TRIGGER fail BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit'); END");}
    finally{db.close();}
    assert.equal((await manager(cmd(initial,'claim'))).status,503);
    assert.deepEqual((await (await manager()).json()).items,initial.items);
  }finally{admin.close();f.close();}
});

test('Incidents · aucun traitement du relevé expiré, aucun appel automatique',async()=>{
  const f=await extensionFixture(),admin=f.open(),manager=api(f.origin,f.policy.uid);
  try{
    await admin.syncSupply(f.scope,0);
    const first=await (await manager()).json();
    const db=new DatabaseSync(f.file);
    try{db.exec("UPDATE supply SET observation=json_set(observation,'$.observedAt',1)");}
    finally{db.close();}
    assert.deepEqual(await (await manager()).json(),{stale:true,items:[]});
    assert.equal((await manager(cmd(first,'claim'))).status,409);
    assert.equal(f.provider.calls,2);
    assert.equal(admin.history(f.scope).length,1);
  }finally{admin.close();f.close();}
});
