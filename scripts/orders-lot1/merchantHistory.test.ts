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
