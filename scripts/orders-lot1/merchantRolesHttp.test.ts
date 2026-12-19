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
