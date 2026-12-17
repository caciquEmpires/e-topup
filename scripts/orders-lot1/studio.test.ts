import {listenLocal} from './listen-local.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { change, validateSite, renderEdition, type Workspace, type Command } from '../../src/server/admin/content.ts';
import { contentRouter } from '../../src/server/admin/contentRouter.ts';
import { assets, demoWorkspace, demoSite, contentPolicy } from './demo-content.ts';
import { demoWallets } from './demo-wallets.ts';
import { saveDemo,restoreDemo } from './backup-data.ts';

const actor={uid:'studio',version:1};
const apply=(w:Workspace,c:Command)=>change(w,w.generation,c,actor,contentPolicy(actor.uid),100,assets);
test('localized sections, menu priority, private preview, immutable releases and restore to draft',()=>{
  const w=demoWorkspace();
  assert.equal(renderEdition(w,'fr',false,assets),null);
  assert.deepEqual(renderEdition(w,'es',true,assets)?.menu.map(m=>m.label),['Inicio','Ofertas']);
  const v1=apply(w,{action:'publish'});
  assert.equal(apply(v1,{action:'publish'}),v1);
  const edited=apply(v1,{action:'save',site:{...demoSite,theme:'dark'}});
  assert.equal(renderEdition(edited,'fr',true,assets)?.theme,'dark');
  assert.equal(renderEdition(edited,'fr',false,assets)?.theme,'light');
  const v2=apply(edited,{action:'publish'});
  const draft=apply(v2,{action:'restore',revision:1});
  assert.equal(draft.draft.site.theme,'light');
  assert.equal(draft.published,2);
  assert.equal(draft.draft.revision,3);
  assert.deepEqual(draft.versions[0],v1.versions[0]);
});
test('invalid paths, links, localization, external assets, ambiguous ranks and raw markup refused',()=>{
  for (const mutate of [
    (s:typeof demoSite)=>{s.pages[1].slug='admin';},
    (s:typeof demoSite)=>{s.menu[0].slug='missing';},
    (s:typeof demoSite)=>{s.menu[0].rank=1;},
    (s:typeof demoSite)=>{s.pages[0].title.fr='<b>Test</b>';},
    (s:typeof demoSite)=>{s.pages[0].title.es='';},
    (s:typeof demoSite)=>{Object.assign(s.pages[0].sections[0],{asset:'https://example.test/a.png'});}
  ]) {const s=structuredClone(demoSite);mutate(s);assert.throws(()=>validateSite(s,assets));}
});
test('extension dependencies, disabled module data retention and stale generation',()=>{
  const w=apply(demoWorkspace(),{action:'publish'});
  for(const id of ['pages','catalog','core'] as const) assert.throws(()=>apply(w,{action:'toggle',id,enabled:false}));
  const off=apply(w,{action:'toggle',id:'storefront',enabled:false});
  assert.equal(renderEdition(off,'fr',false,assets),null);
  assert.throws(()=>apply(off,{action:'publish'}));
  const back=apply(off,{action:'toggle',id:'storefront',enabled:true});
  assert.deepEqual(back.versions,w.versions);
  assert.throws(()=>change(back,0,{action:'publish'},actor,contentPolicy(actor.uid),100,assets));
});
test('encrypted dataset round trip preserves versions and discrepancy, rejects corruption, foreign wallet and overwrite',()=>{
  const dir=mkdtempSync(join(tmpdir(),'et-demo-')),path=join(dir,'snapshot.bin');
  const key=randomBytes(32);
  const data={workspace:apply(demoWorkspace(),{action:'publish'}),wallets:demoWallets()};
  try {
    const report=saveDemo(path,data,key);
    assert.equal(report.filter(r=>r.status==='review').length,1);
    assert.deepEqual(restoreDemo(path,key),{data,report});
    assert.throws(()=>saveDemo(path,data,key));
    assert.throws(()=>restoreDemo(path,randomBytes(32)));
    const raw=readFileSync(path);
    assert.ok(!raw.includes('synthetic-only'));
    raw[raw.length-1]^=1;
    writeFileSync(path,raw);
    assert.throws(()=>restoreDemo(path,key));
    data.wallets[0].wallet.ownerUid='other';
    assert.throws(()=>saveDemo(path,data,key),/Hors/);
  } finally {unlinkSync(path);rmdirSync(dir);}
});
test('Express CMS uses current server grants, compare-and-set and minimal audit records',async()=>{
  let work=demoWorkspace();
  const log:unknown[]=[];
  const policy=contentPolicy(actor.uid);
  const ref={doc:()=>ref,collection:()=>ref};
  const tx={getAll:async()=>[{data:()=>policy},{data:()=>work}],set:(_:unknown,next:Workspace)=>{work=next;},
    create:(_:unknown,event:unknown)=>log.push(event)};
  const db={...ref,runTransaction:async (fn:(arg:typeof tx)=>unknown)=>fn(tx)} as unknown as Firestore;
  const auth={verifyIdToken:async()=>({uid:actor.uid,email_verified:true})} as unknown as Auth;
  const app=express();
  app.use(contentRouter(auth,db,assets));
  const server = await listenLocal(app);
  try {
    const addr=server.address();assert.ok(addr&&typeof addr!=='string');
    const url='http://127.0.0.1:'+addr.port+'/';
    const headers={'content-type':'application/json',authorization:'Bearer fixture'};
    const call=(generation:number,command:Command)=>fetch(url,{method:'POST',headers,body:JSON.stringify({generation,command})});
    assert.equal((await call(0,{action:'publish'})).status,200);
    const draft=await (await fetch(url+'?view=draft',{headers})).json();
    assert.deepEqual(draft.data.assets,[...assets]);
    assert.equal((await (await fetch(url+'?view=release',{headers})).json()).data.assets,undefined);
    assert.equal((await call(0,{action:'save',site:demoSite})).status,409);
    assert.equal((await (await fetch(url+'?view=release&lang=es',{headers})).json()).data.pages[0].title,'Inicio');
    policy.grants=policy.grants.filter(g=>g.action!=='cms.publish');
    assert.equal((await call(1,{action:'save',site:demoSite})).status,200);
    assert.equal((await call(2,{action:'publish'})).status,403);
    policy.revoked=true;
    assert.equal((await fetch(url+'?view=draft',{headers})).status,403);
    assert.equal((await call(2,{action:'toggle',id:'storefront',enabled:false})).status,403);
    assert.equal(log.length,4);
    assert.equal(log.filter(x=>Object.hasOwn(x as object,'correlation')).length,2);
    assert.doesNotMatch(JSON.stringify(log),/fixture|title|Accueil/);
  } finally {server.close(()=>{});}
});

test('storefront links accept only supported categories and both languages, without arbitrary destinations',()=>{
  const site=structuredClone(demoSite);
  const link=site.pages[1].sections[1];
  assert.ok(link.kind==='shop');
  Object.assign(link,{href:'https://example.test'});
  const page=validateSite(site,assets).pages[1];
  assert.deepEqual(page.sections[1],{kind:'shop',category:'gift_cards',
    label:{fr:'Voir les cartes cadeaux',es:'Ver tarjetas de regalo'}});
  link.label.es=' ';
  assert.throws(()=>validateSite(site,assets));
  link.label.es='Comprar';
  Object.assign(link,{category:'checkout'});
  assert.throws(()=>validateSite(site,assets));
});
