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
      const s=f.snapshot.statements.find(x=>x.wallet.id===id||x.wallet.lastTxId===id)!;
      return {...(collection==='clientWallets'?s.wallet:s.entries[0]),descriptionFr:'sensitive',reference:'private'};
    });
    assert.equal(paths.length,4);
    assert.equal(new Set(paths).size,4);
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
