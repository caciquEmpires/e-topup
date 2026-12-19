import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {once} from 'node:events';
import express from 'express';
import {assets,contentPolicy,demoSite,demoScope as scope} from './demo-content.ts';
import {openMerchantStore,type Principal} from '../../src/server/admin/merchantStore.ts';
import {merchantContentRouter} from '../../src/server/admin/merchantContentRouter.ts';
import {Forbidden,type Policy} from '../../src/server/admin/access.ts';

function fixture(){
  const dir=mkdtempSync(join(tmpdir(),'cms-')),file=join(dir,'local.sqlite');
  const policy=contentPolicy('manager');
  policy.grants.push({action:'roles.manage',effect:'allow',scope});
  const manager:Principal={actor:{uid:policy.uid,version:1},policy,authTime:Date.now(),secondFactor:true};
  const target:Policy={uid:'editor',version:1,revoked:false,grants:[]};
  const editor:Principal={actor:{uid:'editor',version:1},delegatedRole:'editor',policy:undefined};
  const library=new Set(assets);
  const open=(principal=manager,recoveryCopy=false)=>openMerchantStore(file,{recoveryCopy,
    current:()=>principal,media:()=>library,snapshot:()=>{throw Error('not required');},
    directory:{managerByHash:()=>policy,recipient:uid=>uid===target.uid?
      {scope,policy:target,eligible:true,owner:false,locked:false}:undefined}
  });
  return {open,file,library,editor,policy,manager,clean:()=>rmSync(dir,{recursive:true,force:true})};
}
const save={action:'save',site:demoSite} as const;
const publish={action:'publish'} as const;

test('CMS privé · réouverture, traductions, restauration en brouillon et isolation',()=>{
  const f=fixture();let a=f.open();
  try{
    a.changeContent(scope,0,0,save);
    a.changeContent(scope,1,0,publish);
    a.close();a=f.open();
    assert.match(JSON.stringify(a.contentView(scope,'release','es')),/Inicio/);
    assert.equal(a.changeContent(scope,2,0,publish).generation,2);
    a.changeContent(scope,2,0,{action:'save',site:{...demoSite,theme:'dark'}});
    a.changeContent(scope,3,0,publish);
    a.changeContent(scope,4,0,{action:'restore',revision:1});
    assert.match(JSON.stringify(a.contentView(scope,'preview')),/light/);
    assert.match(JSON.stringify(a.contentView(scope,'release')),/dark/);
    assert.throws(()=>a.contentView({...scope,market:'other'},'preview'));
    assert.equal(a.history(scope).length,5);
    assert.doesNotMatch(JSON.stringify(a.history(scope)),/Accueil|Inicio|manager/);
  }finally{a.close();f.clean();}
});

test('CMS · éditeur temporaire sans droit de publication, révocation, extensions et conflit',()=>{
  const f=fixture(),a=f.open(),b=f.open(f.editor);
  try{
    a.changeRole('editor','editor',0,Date.now()+60000);
    b.changeContent(scope,0,0,save);
    assert.throws(()=>b.changeContent(scope,1,0,publish));
    assert.throws(()=>a.changeContent(scope,0,0,save));
    a.change(scope,0,'storefront',false);
    assert.equal(b.contentView(scope,'preview').data,null);
    assert.throws(()=>a.changeContent(scope,1,1,publish));
    a.change(scope,1,'media',false);
    assert.throws(()=>b.changeContent(scope,1,2,save));
    a.change(scope,2,'media',true);
    a.change(scope,3,'storefront',true);
    assert.throws(()=>a.changeContent(scope,1,0,publish));
    a.changeRole('editor','editor',1,null);
    assert.throws(()=>b.contentView(scope,'draft'));
    assert.throws(()=>b.changeContent(scope,1,4,save));
    assert.equal(a.changeContent(scope,1,4,publish).published,1);
  }finally{a.close();b.close();f.clean();}
});

test('CMS · média retiré, contenu invalide, panne de journal sans version partielle',()=>{
  const f=fixture(),a=f.open();
  try{
    assert.throws(()=>a.changeContent(scope,0,0,{action:'save',site:{...demoSite,menu:[demoSite.menu[0],demoSite.menu[0]]}}));
    a.changeContent(scope,0,0,save);
    f.library.clear();
    assert.throws(()=>a.changeContent(scope,1,0,publish));
    for(const asset of assets)f.library.add(asset);
    const db=new DatabaseSync(f.file);db.exec('DROP TABLE events');db.close();
    assert.throws(()=>a.changeContent(scope,1,0,publish),/events/);
    assert.equal(a.contentView(scope,'release').data,null);
    assert.equal(a.contentView(scope,'draft').generation,1);
  }finally{a.close();f.clean();}
});

test('HTTP privé · session, refus, requête concurrente, limites et aperçu ES',async()=>{
  const f=fixture(),app=express();
  app.use('/api/admin/studio',merchantContentRouter(async token=>token==='ok'?{scope,store:f.open()}:undefined));
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const call=(suffix='',body?:unknown,token='ok')=>fetch('http://127.0.0.1:'+address.port+'/api/admin/studio'+suffix,{
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}
    });
    const {context}=await (await call('?view=draft')).json();
    assert.match(context,/^[a-f0-9]{64}$/);
    const request={context,generation:0,registryRevision:0,command:save};
    assert.equal((await call('',{...request,context:'wrong'})).status,409);
    assert.equal((await call('',{...request,context:undefined})).status,409);
    assert.equal((await call('',request,'invalid')).status,401);
    assert.equal((await call('',{...request,scope})).status,400);
    assert.equal((await call('',{...request,command:{action:'toggle'}})).status,400);
    assert.equal((await call('',{value:'x'.repeat(42000)})).status,413);
    assert.equal((await call('',request)).status,200);
    assert.equal((await call('',request)).status,409);
    const preview=await call('?view=preview&lang=es');
    assert.match(preview.headers.get('cache-control')??'',/no-store/);
    assert.match(await preview.text(),/Inicio/);
    f.policy.revoked=true;
    assert.equal((await call('?view=draft')).status,403);
  }finally{server.close();f.clean();}
});

import {randomBytes} from 'node:crypto';
import {unsealContent} from '../../src/server/admin/contentArchive.ts';

test('Sauvegarde CMS · clé, périmètre, MFA, intégrité, restauration à vide et refus de remplacement',()=>{
  const source=fixture(),dest=fixture(),a=source.open(),b=dest.open(undefined,true),normal=dest.open();
  const key=randomBytes(32);
  try{
    a.changeContent(scope,0,0,save);
    a.changeContent(scope,1,0,publish);
    a.changeContent(scope,2,0,{action:'save',site:{...demoSite,theme:'dark'}});
    assert.throws(()=>a.archiveContent(scope,key));
    for(const f of [source,dest])f.policy.grants.push({effect:'allow',scope,action:'backup.restore'});
    source.manager.secondFactor=false;
    assert.throws(()=>a.archiveContent(scope,key));
    source.manager.secondFactor=true;
    const archive=a.archiveContent(scope,key);
    assert.ok(!archive.includes('Accueil'));
    assert.notDeepEqual(a.archiveContent(scope,key),archive);
    assert.throws(()=>normal.recoverContentCopy(scope,archive,key));
    assert.throws(()=>unsealContent(archive,'foreign',dest.library,key));
    assert.throws(()=>b.recoverContentCopy(scope,archive,randomBytes(32)));
    const damaged=Buffer.from(archive);damaged[damaged.length-1]^=1;
    assert.throws(()=>b.recoverContentCopy(scope,damaged,key));
    dest.library.clear();
    assert.throws(()=>b.recoverContentCopy(scope,archive,key));
    for(const name of assets)dest.library.add(name);
    assert.equal(b.history(scope).length,0);
    assert.equal(b.recoverContentCopy(scope,archive,key).generation,3);
    assert.throws(()=>b.recoverContentCopy(scope,archive,key));
    assert.deepEqual(a.contentView(scope,'draft'),b.contentView(scope,'draft'));
    assert.deepEqual(a.contentView(scope,'release'),b.contentView(scope,'release'));
    assert.equal(b.history(scope).length,1);
  }finally{a.close();b.close();normal.close();source.clean();dest.clean();}
});

function recoveryPair(){
  const source=fixture(),dest=fixture(),a=source.open(),b=dest.open(undefined,true);
  for(const f of [source,dest])f.policy.grants.push({effect:'allow',scope,action:'backup.restore'});
  a.changeContent(scope,0,0,save);
  a.changeContent(scope,1,0,publish);
  a.changeContent(scope,2,0,{action:'save',site:{...demoSite,theme:'dark'}});
  a.changeContent(scope,3,0,publish);
  const key=randomBytes(32),archive=a.archiveContent(scope,key);
  return {source,dest,a,b,key,archive,close:()=>{a.close();b.close();source.clean();dest.clean();}};
}

test('Outils · contrôle de deux versions CMS, journal seul conservé, reprise séparée',()=>{
  const f=recoveryPair(),{dest,b,key,archive}=f;
  const normal=dest.open();
  try{
    assert.throws(()=>normal.checkContentRecovery(scope,archive,key));
    const result=b.checkContentRecovery(scope,archive,key);
    assert.deepEqual(result,{generation:4,revision:2,published:2,versions:2});
    assert.equal(normal.contentView(scope,'draft').generation,0);
    assert.equal(normal.contentView(scope,'release').data,null);
    assert.deepEqual(normal.history(scope).map(e=>e.action),['cms.check']);
    const page=b.eventPage(scope,randomBytes(32),'cms.check');
    assert.equal(page?.events.length,1);
    assert.doesNotMatch(JSON.stringify(page),/Accueil|Inicio|manager|generation|revision/);
    assert.deepEqual(b.recoverContentCopy(scope,archive,key),{generation:4,revision:2});
    assert.throws(()=>b.checkContentRecovery(scope,archive,key));
    assert.deepEqual(normal.contentView(scope,'release','es'),f.a.contentView(scope,'release','es'));
    assert.deepEqual(normal.history(scope).map(e=>e.action),['cms.recover','cms.check']);
  }finally{normal.close();f.close();}
});

test('Outils · contrôle refusé si archive, médiathèque ou second facteur invalides',()=>{
  const f=recoveryPair(),{dest,b,archive,key}=f;
  try{
    dest.manager.authTime=Date.now()-300001;
    assert.throws(()=>b.checkContentRecovery(scope,archive,key));
    dest.manager.authTime=Date.now();
    assert.throws(()=>b.checkContentRecovery(scope,archive,randomBytes(32)));
    assert.throws(()=>b.checkContentRecovery(scope,archive.subarray(0,-1),key));
    dest.library.clear();
    assert.throws(()=>b.checkContentRecovery(scope,archive,key));
    assert.equal(b.history(scope).length,0);
    assert.equal(b.contentView(scope,'draft').generation,0);
  }finally{f.close();}
});

test('Outils · annulation sur relecture incohérente ou journal indisponible',()=>{
  const f=recoveryPair(),{b,archive,key}=f;
  const db=new DatabaseSync(f.dest.file);
  try{
    db.exec("CREATE TRIGGER corrupt AFTER INSERT ON editions BEGIN UPDATE editions SET payload='{}'; END");
    assert.throws(()=>b.checkContentRecovery(scope,archive,key),/Relecture incohérente/);
    assert.throws(()=>b.recoverContentCopy(scope,archive,key),/Relecture incohérente/);
    db.exec("DROP TRIGGER corrupt; CREATE TRIGGER fail BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit'); END");
    assert.throws(()=>b.checkContentRecovery(scope,archive,key),/audit/);
    assert.throws(()=>b.recoverContentCopy(scope,archive,key),/audit/);
    assert.equal(b.history(scope).length,0);
    assert.equal(b.contentView(scope,'draft').generation,0);
  }finally{db.close();f.close();}
});

test('Outils · retrait du second facteur pendant le contrôle ou la restauration',()=>{
  const f=recoveryPair(),{dest,archive,key}=f;
  const db=openMerchantStore(dest.file,{recoveryCopy:true,current:()=>dest.manager,
    media:()=>{dest.manager.secondFactor=false;return dest.library;},
    snapshot:()=>{throw Error('unexpected');}});
  try{
    assert.throws(()=>db.checkContentRecovery(scope,archive,key),Forbidden);
    dest.manager.secondFactor=true;
    assert.throws(()=>db.recoverContentCopy(scope,archive,key),Forbidden);
    assert.equal(f.b.history(scope).length,0);
    assert.equal(f.b.contentView(scope,'draft').generation,0);
  }finally{db.close();f.close();}
});

test('Outils · sauvegarde interrompue si le droit de restauration est retiré en cours de lecture',()=>{
  const f=recoveryPair();
  const db=openMerchantStore(f.source.file,{current:()=>f.source.manager,
    media:()=>{
      f.source.policy.grants=f.source.policy.grants.filter(g=>g.action!=='backup.restore');
      return f.source.library;
    },snapshot:()=>{throw Error('unexpected');}});
  try{
    const before=f.a.history(scope);
    assert.throws(()=>db.archiveContent(scope,f.key),Forbidden);
    assert.deepEqual(f.a.history(scope),before);
  }finally{db.close();f.close();}
});

test('Apparence · révocation pendant la résolution des médias, aucune édition ni journal partiel',()=>{
  const f=fixture();
  const db=openMerchantStore(f.file,{current:()=>f.manager,
    media:()=>{f.policy.revoked=true;return f.library;},
    snapshot:()=>{throw Error('unexpected');}});
  try{
    assert.throws(()=>db.changeContent(scope,0,0,save),Forbidden);
    f.policy.revoked=false;
    const normal=f.open();
    try{
      assert.equal(normal.contentView(scope,'draft').generation,0);
      assert.deepEqual(normal.history(scope),[]);
    }finally{normal.close();}
    assert.throws(()=>db.contentView(scope,'draft'),Forbidden);
  }finally{db.close();f.clean();}
});

test('Apparence · une délégation renouvelée impose de relire le brouillon',()=>{
  const f=fixture(),manager=f.open(),first=f.open(f.editor);
  try{
    manager.changeRole('editor','editor',0,Date.now()+60000);
    const old=first.contentView(scope,'draft');
    manager.changeRole('editor','editor',1,null);
    manager.changeRole('editor','editor',2,Date.now()+60000);
    const renewed=f.open({...f.editor,actor:{uid:'editor',version:3}});
    try{
      assert.throws(()=>renewed.changeContent(scope,0,0,save,old.context));
      const fresh=renewed.contentView(scope,'draft');
      assert.equal(fresh.generation,0);
      assert.notEqual(fresh.context,old.context);
      assert.equal(renewed.changeContent(scope,0,0,save,fresh.context).generation,1);
    }finally{renewed.close();}
  }finally{manager.close();first.close();f.clean();}
});

test('Outils · mêmes exigences de rendu pour le contrôle et la récupération effective',()=>{
  const f=recoveryPair(),{b,key,archive}=f;
  try{
    b.change(scope,0,'storefront',false);
    assert.throws(()=>b.checkContentRecovery(scope,archive,key),/indisponible/);
    assert.throws(()=>b.recoverContentCopy(scope,archive,key),/indisponible/);
    assert.equal(b.contentView(scope,'draft').generation,0);
    assert.deepEqual(b.history(scope).map(e=>e.action),['extensions.manage']);
    b.change(scope,1,'storefront',true);
    assert.equal(b.recoverContentCopy(scope,archive,key).generation,4);
    for(const lang of ['fr','es'] as const)
      assert.deepEqual(b.contentView(scope,'release',lang).data,f.a.contentView(scope,'release',lang).data);
  }finally{f.close();}
});

test('Outils · une écriture de journal ignorée, supprimée ou modifiée annule la transaction',()=>{
  const f=recoveryPair(),{b,key,archive}=f;
  const db=new DatabaseSync(f.dest.file);
  try{
    for(const trigger of [
      'BEFORE INSERT ON events BEGIN SELECT RAISE(IGNORE); END',
      'AFTER INSERT ON events BEGIN DELETE FROM events WHERE seq=NEW.seq; END',
      "AFTER INSERT ON events BEGIN UPDATE events SET detail='{}' WHERE seq=NEW.seq; END"
    ]){
      db.exec('CREATE TRIGGER skip_event '+trigger);
      assert.throws(()=>b.checkContentRecovery(scope,archive,key),/Journal/);
      assert.throws(()=>b.recoverContentCopy(scope,archive,key),/Journal/);
      assert.throws(()=>b.change(scope,0,'storefront',false),/Journal/);
      assert.throws(()=>b.changeRole('editor','editor',0,Date.now()+60000),/Journal/);
      assert.equal(b.inspectRole('editor','editor').revision,0);
      assert.equal(b.registry(scope).revision,0);
      assert.equal(b.contentView(scope,'draft').generation,0);
      assert.equal(b.history(scope).length,0);
      db.exec('DROP TRIGGER skip_event');
    }
    assert.equal(b.recoverContentCopy(scope,archive,key).generation,4);
  }finally{db.close();f.close();}
});

test('Outils · renouvellement MFA en cours de sauvegarde, contrôle ou récupération',()=>{
  const f=recoveryPair();
  try{
    for(const target of [f.source,f.dest]){
      target.manager.authTime=Date.now()-30000;
      const store=openMerchantStore(target.file,{current:()=>target.manager,recoveryCopy:target===f.dest,
        media:()=>{target.manager.authTime=(target.manager.authTime??0)+1000;return target.library;},
        snapshot:()=>{throw Error('unexpected');}});
      try{
        const count=store.history(scope).length;
        if(target===f.source)assert.throws(()=>store.archiveContent(scope,f.key),Forbidden);
        else{
          assert.throws(()=>store.checkContentRecovery(scope,f.archive,f.key),Forbidden);
          assert.throws(()=>store.recoverContentCopy(scope,f.archive,f.key),Forbidden);
          assert.equal(store.contentView(scope,'draft').generation,0);
        }
        assert.equal(store.history(scope).length,count);
      }finally{store.close();}
    }
  }finally{f.close();}
});

test('Outils · altération de la copie pendant le journal, aucun contenu résiduel',()=>{
  const f=recoveryPair(),{b,key,archive}=f;
  const db=new DatabaseSync(f.dest.file);
  try{
    db.exec("CREATE TRIGGER lose_copy AFTER INSERT ON events BEGIN DELETE FROM editions; END");
    assert.throws(()=>b.recoverContentCopy(scope,archive,key),/après journalisation/);
    assert.equal(b.contentView(scope,'draft').generation,0);
    assert.equal(b.history(scope).length,0);
  }finally{db.close();f.close();}
});
