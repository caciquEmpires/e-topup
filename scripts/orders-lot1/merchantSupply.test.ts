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
