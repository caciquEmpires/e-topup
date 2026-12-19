import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {once} from 'node:events';
import express from 'express';
import {openMerchantStore,type Principal} from '../../src/server/admin/merchantStore.ts';
import {IncompleteReport,type FinanceSnapshot} from '../../src/server/admin/merchantFinance.ts';
import {merchantFinanceRouter} from '../../src/server/admin/merchantFinanceRouter.ts';
import {Forbidden,type Policy,type Scope} from '../../src/server/admin/access.ts';
import type {Statement} from '../../src/server/admin/walletReport.ts';

function fixture(){
  const dir=mkdtempSync(join(tmpdir(),'finance-')),file=join(dir,'audit.sqlite');
  const scope:Scope={currency:'USD',entity:'test',market:'test',region:'test'};
  const actor={uid:'test-manager',version:1};
  const policy:Policy={...actor,revoked:false,grants:[
    {action:'audit.read',scope,effect:'allow'},{action:'wallets.reconcile',scope,effect:'allow'},
    {action:'finance.export',scope,effect:'allow'}]};
  const session:Principal={actor,policy,secondFactor:true,authTime:Date.now()};
  const statement=(ownerUid:string,balance:number):Statement=>({
    scope,opening:0.1,complete:true,previousTxId:'opening-'+ownerUid,
    wallet:{ownerUid,id:ownerUid+'_USD',balance,currency:'USD',lastTxId:'tx-'+ownerUid},
    entries:[{id:'tx-'+ownerUid,ownerUid,currency:'USD',amount:0.2,type:'DEPOSIT',
      direction:'CREDIT',balanceBefore:0.1,balanceAfter:0.3}]
  });
  const snapshot:FinanceSnapshot={scope,asOf:Date.now(),complete:true,
    inventory:['one','two'].map(id=>({walletId:id+'_USD',opening:0.1,previousTxId:'opening-'+id,entryIds:['tx-'+id]})),
    statements:[statement('one',0.31),statement('two',0.29)]};
  const stats={reads:0};
  const open=(hook=()=>{})=>openMerchantStore(file,{
    current:()=>session,snapshot:()=>{throw Error('legacy source');},
    finance:async()=>{stats.reads++;hook();return snapshot;}
  });
  return {file,scope,policy,session,snapshot,stats,open,clean:()=>rmSync(dir,{recursive:true,force:true})};
}

test('Finances · centimes exacts et écarts opposés sans compensation du statut',async()=>{
  const f=fixture(),a=f.open();
  try{
    const data=await a.financeReport(f.scope,'json');
    assert.deepEqual(data.totals,{opening:'0.20',credits:'0.40',debits:'0.00',expected:'0.60',actual:'0.60',
      difference:'0.00',count:2,review:2,matched:0,status:'review'});
    assert.doesNotMatch(JSON.stringify(data),/one_USD|two_USD|tx-one|test-manager/);
    assert.equal(f.stats.reads,1);
    assert.equal(a.history(f.scope).length,1);
  }finally{a.close();f.clean();}
});

test('Finances · couverture, périmètre et ordre vérifiés avant le téléchargement',async()=>{
  const f=fixture(),a=f.open();
  try{
    const original=structuredClone(f.snapshot);
    for(const change of [
      ()=>{f.snapshot.complete=false;},
      ()=>{f.snapshot.inventory=f.snapshot.inventory.slice(1);},
      ()=>{f.snapshot.statements[0].scope={...f.scope,currency:'HTG'};},
      ()=>{f.snapshot.statements[0].complete=false;},
      ()=>{f.snapshot.inventory[0].entryIds=['different'];},
      ()=>{f.snapshot.inventory[1].opening=123;},
      ()=>{f.snapshot.inventory[0].previousTxId='wrong';},
      ()=>{f.snapshot.asOf=Date.now()+60000;}
    ]){
      change();
      await assert.rejects(a.financeReport(f.scope,'csv'),IncompleteReport);
      Object.assign(f.snapshot,structuredClone(original));
    }
    assert.equal(a.history(f.scope).length,0);
  }finally{a.close();f.clean();}
});

test('Finances · refus avant lecture, révocation en vol et échec du journal',async()=>{
  const f=fixture(),a=f.open(()=>{f.policy.revoked=true;});
  try{
    f.session.authTime=Date.now()-300001;
    await assert.rejects(a.financeReport(f.scope,'csv'),Forbidden);
    f.session.authTime=Date.now();f.session.secondFactor=false;
    await assert.rejects(a.financeReport(f.scope,'csv'),Forbidden);
    f.session.secondFactor=true;
    await assert.rejects(a.financeReport({...f.scope,entity:'other'},'csv'),Forbidden);
    assert.equal(f.stats.reads,0);
    await assert.rejects(a.financeReport(f.scope,'csv'),Forbidden);
    f.policy.revoked=false;
    assert.equal(a.history(f.scope).length,0);
    const b=f.open();
    try{
      const db=new DatabaseSync(f.file);db.exec('DROP TABLE events');db.close();
      await assert.rejects(b.financeReport(f.scope,'csv'),/events/);
    }finally{b.close();}
  }finally{a.close();f.clean();}
});

test('HTTP privé · synthèse, export CSV, refus des paramètres et droits séparés',async()=>{
  const f=fixture(),app=express();
  app.use('/finance',merchantFinanceRouter(async token=>token==='accepted'?{scope:f.scope,store:f.open()}:undefined));
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const url='http://127.0.0.1:'+address.port+'/finance/wallets';
    const headers={authorization:'Bearer accepted'};
    const download=()=>fetch(url+'/export',{headers,method:'POST'});
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url+'?scope=other',{headers})).status,400);
    assert.equal((await fetch(url+'/export',{headers,method:'POST',body:'{}'})).status,400);
    assert.equal(f.stats.reads,0);
    const response=await download();
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-disposition')??'',/attachment.*USD.csv/);
    assert.match(response.headers.get('cache-control')??'',/no-store/);
    const csv=await response.text();
    assert.equal(csv.trim().split('\r\n').length,3);
    assert.doesNotMatch(csv,/tx-|one_USD|two_USD|test-manager/);
    f.policy.grants.pop();
    assert.equal((await download()).status,403);
    assert.equal((await fetch(url,{headers})).status,200);
    f.snapshot.complete=false;
    assert.equal((await fetch(url,{headers})).status,409);
    const a=f.open();
    try{assert.deepEqual(a.history(f.scope).map(row=>row.action),['wallets.reconcile','finance.export']);}
    finally{a.close();}
  }finally{server.close();f.clean();}
});

import {readInventory} from '../../src/server/admin/financeSource.ts';

test('Source · lecture ciblée, absence de texte libre et refus des sources périmées',async()=>{
  const f=fixture();
  try{
    const paths:string[]=[];
    const data=await readInventory(f.scope,f.snapshot,async(collection,id)=>{
      paths.push(collection+'/'+id);
      const s=f.snapshot.statements.find(x=>x.wallet.id===id)!;
      return {...(collection==='clientWallets'?s.wallet:ledgerRow(id)),descriptionFr:'sensitive',reference:'private'};
    });
    assert.equal(paths.length,6);
    assert.equal(new Set(paths).size,6);
    assert.doesNotMatch(JSON.stringify(data),/sensitive|private/);
    await assert.rejects(readInventory(f.scope,f.snapshot,async()=>undefined),IncompleteReport);
    await assert.rejects(readInventory(f.scope,f.snapshot,async()=>({...f.snapshot.statements[0].wallet,lastTxId:'new'})),IncompleteReport);
  }finally{f.clean();}
});

test('Source · aucun accès avant refus de périmètre, chemin, répétition ou dépassement de budget',async()=>{
  const f=fixture();
  try{
    let reads=0;
    const read=async()=>{reads++;return undefined;};
    await assert.rejects(readInventory({...f.scope,currency:'DOP'},f.snapshot,read),IncompleteReport);
    for(const list of [['../foreign'],['same','same'],Array.from({length:59},(_,i)=>'id'+i)]){
      f.snapshot.inventory[0].entryIds=list;
      await assert.rejects(readInventory(f.scope,f.snapshot,read),IncompleteReport);
    }
    assert.equal(reads,0);
  }finally{f.clean();}
});

function ledgerRow(id:string){
  const opening=id.startsWith('opening-');
  return {ownerUid:id.split('-')[1],currency:'USD',type:'DEPOSIT',direction:'CREDIT',
    amount:opening?0.1:0.2,balanceBefore:opening?0:0.1,balanceAfter:opening?0.1:0.3,
    createdAt:{seconds:opening?1:2,nanoseconds:0}};
}

test('Source · ouverture justifiée, ordre et date limite vérifiés au sein du lot',async()=>{
  const f=fixture();
  try{
    f.snapshot.asOf=2000;
    f.snapshot.inventory=f.snapshot.inventory.slice(0,1);
    for(const patch of [undefined,{ownerUid:'other'},{currency:'DOP'},{amount:0.11},
      {balanceAfter:0.12},{type:'PURCHASE'},{createdAt:null},{createdAt:{seconds:2,nanoseconds:1}}]){
      await assert.rejects(readInventory(f.scope,f.snapshot,async(c,id)=>
        c==='clientWallets'?{...f.snapshot.statements[0].wallet}:
          id==='opening-one'?(patch&&{...ledgerRow(id),...patch}):ledgerRow(id)),IncompleteReport);
    }
    for(const createdAt of [{seconds:0,nanoseconds:0},{seconds:2,nanoseconds:1},undefined]){
      await assert.rejects(readInventory(f.scope,f.snapshot,async(c,id)=>
        c==='clientWallets'?{...f.snapshot.statements[0].wallet}:
          id==='tx-one'?{...ledgerRow(id),createdAt}:ledgerRow(id)),IncompleteReport);
    }
  }finally{f.clean();}
});

test('Source · origines, collisions et plafond incluant les justificatifs avant lecture',async()=>{
  const f=fixture();
  try{
    let reads=0;
    const read=async()=>{reads++;return undefined;};
    for(const previousTxId of ['','../bad','opening-two','tx-two']){
      f.snapshot.inventory[0].previousTxId=previousTxId;
      await assert.rejects(readInventory(f.scope,f.snapshot,read),IncompleteReport);
    }
    f.snapshot.inventory=[{walletId:'one_USD',opening:0.1,previousTxId:'opening-one',
      entryIds:Array.from({length:59},(_,i)=>'tx-'+i)}];
    await assert.rejects(readInventory(f.scope,f.snapshot,read),IncompleteReport);
    assert.equal(reads,0);
    for(const previousTxId of ['','opening-one']){
      const opening=previousTxId?0.1:0;
      f.snapshot.inventory=[{walletId:'one_USD',opening,previousTxId,entryIds:[]}];
      const result=await readInventory(f.scope,f.snapshot,async(c,id)=>{
        reads++;
        return c==='clientWallets'?{ownerUid:'one',currency:'USD',balance:opening,lastTxId:previousTxId}:ledgerRow(id);
      });
      assert.equal(result.statements[0].entries.length,0);
    }
    assert.equal(reads,3);
  }finally{f.clean();}
});

test('Source · 60 documents acceptés sans inclure le justificatif dans les flux',async()=>{
  const f=fixture();
  try{
    const entryIds=Array.from({length:58},(_,i)=>'movement-'+i);
    f.snapshot.inventory=[{walletId:'one_USD',opening:0.1,previousTxId:'opening-one',entryIds}];
    let reads=0;
    const snapshot=await readInventory(f.scope,f.snapshot,async(c,id)=>{
      reads++;
      if(c==='clientWallets')return {ownerUid:'one',currency:'USD',balance:58.1,lastTxId:entryIds.at(-1)};
      if(id==='opening-one')return ledgerRow(id);
      const i=entryIds.indexOf(id);
      return {...ledgerRow('tx-one'),amount:1,balanceBefore:i+0.1,balanceAfter:i+1.1};
    });
    assert.equal(reads,60);
    Object.assign(f.snapshot,snapshot);
    const store=f.open();
    try{
      const report=await store.financeReport(f.scope,'json');
      assert.equal(report.totals?.credits,'58.00');
      assert.equal(report.totals?.status,'matched');
    }finally{store.close();}
  }finally{f.clean();}
});

test('Finances · ni synthèse ni CSV si le journal ignore silencieusement la ligne',async()=>{
  const f=fixture(),store=f.open(),db=new DatabaseSync(f.file);
  try{
    db.exec('CREATE TRIGGER skip_event BEFORE INSERT ON events BEGIN SELECT RAISE(IGNORE); END');
    await assert.rejects(store.financeReport(f.scope,'json'),/Journal/);
    await assert.rejects(store.financeReport(f.scope,'csv'),/Journal/);
    assert.equal(store.history(f.scope).length,0);
    db.exec('DROP TRIGGER skip_event');
    assert.ok((await store.financeReport(f.scope,'csv')).csv);
    assert.equal(store.history(f.scope).length,1);
  }finally{db.close();store.close();f.clean();}
});
