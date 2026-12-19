import type {SupplySource} from '../../src/server/admin/merchantSupply.ts';
import type {Statement} from '../../src/server/admin/walletReport.ts';
import type {FinanceSnapshot} from '../../src/server/admin/merchantFinance.ts';
import express from 'express';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openMerchantStore} from '../../src/server/admin/merchantStore.ts';
import {merchantRouter} from '../../src/server/admin/merchantRouter.ts';
import {assets,contentPolicy,demoScope} from './demo-content.ts';

export async function extensionFixture(){
  const dir=mkdtempSync(join(tmpdir(),'private-modules-'));
  const file=join(dir,'store.sqlite');
  const policy=contentPolicy('demo-operator');
  const scope={...demoScope};
  policy.grants.push({action:'wallets.reconcile',scope,effect:'allow'},{action:'finance.export',scope,effect:'allow'});
  policy.grants.push({action:'roles.manage',scope,effect:'allow'},{action:'incidents.manage',scope,effect:'allow'});
  const manager={secondFactor:true,authTime:Date.now()};
  const member={eligible:true,locked:false,owner:false,scope:{...scope},
    policy:{uid:'demo-member',version:1,revoked:false,grants:[]}};
  const directory={recipient:(uid:string)=>uid===member.policy.uid?member:undefined,managerByHash:()=>policy};
  const stats={reads:0};
  const statement=(ownerUid:string,balance:number):Statement=>({
    scope,opening:0.1,complete:true,previousTxId:'opening-'+ownerUid,
    wallet:{ownerUid,id:ownerUid+'_USD',balance,currency:'USD',lastTxId:'tx-'+ownerUid},
    entries:[{id:'tx-'+ownerUid,ownerUid,currency:'USD',amount:0.2,type:'DEPOSIT',
      direction:'CREDIT',balanceBefore:0.1,balanceAfter:0.3}]
  });
  const snapshot:FinanceSnapshot={scope,asOf:Date.now(),complete:true,
    inventory:['one','two'].map(id=>({walletId:id+'_USD',opening:0.1,previousTxId:'opening-'+id,entryIds:['tx-'+id]})),
    statements:[statement('one',0.31),statement('two',0.29)]};
  const draft:ReturnType<SupplySource['draft']>={revision:1,brands:[],categories:[],markets:[],
    products:[{id:'x',brandId:'b',categoryId:'c',name:'x',variants:[{sku:'item',name:'item',offers:[]}]}],
    suppliers:['a','b'].map(id=>({id,name:id})),
    supplierLinks:['a','b'].map(supplierId=>({supplierId,sku:'item',reference:'private-ref'}))};
  const provider={offline:true,outages:[] as string[],allowed:true,calls:0,draft};
  policy.grants.push({action:'suppliers.monitor',scope,effect:'allow'});
  const supply:SupplySource={draft:()=>draft,canSync:()=>provider.allowed,feed:()=>async id=>{
    provider.calls++;
    if(provider.offline&&(id==='b'||provider.outages.includes(id)))throw Error('private failure');
    return {next:null,changes:[{reference:'private-ref',available:true}]};
  }};
  const open=()=>openMerchantStore(file,{
    directory,supply,media:()=>assets,
    finance:async()=>{stats.reads++;return snapshot;},
    current:()=>({...manager,actor:{uid:policy.uid,version:policy.version},policy}),
    snapshot:()=>{throw Error('source disabled');}
  });
  const asAnalyst=(version:number)=>openMerchantStore(file,{
    directory,finance:async()=>snapshot,snapshot:()=>{throw Error('disabled');},
    current:()=>({actor:{uid:member.policy.uid,version},policy:undefined,delegatedRole:'analyst'})
  });
  const reviewer=()=>openMerchantStore(file,{
    directory,supply,snapshot:()=>{throw Error('disabled');},
    current:()=>({actor:{uid:member.policy.uid,version:1},policy:undefined,delegatedRole:'reviewer'})
  });
  const app=express();
  app.use('/api/admin',merchantRouter(async token=>token===policy.uid?{scope,store:open()}:
    token===member.policy.uid?{scope,store:reviewer()}:undefined));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error('loopback unavailable');
  return {file,member,manager,asAnalyst,provider,stats,origin:'http://127.0.0.1:'+address.port,policy,scope,open,snapshot,
    close:()=>{server.close();rmSync(dir,{recursive:true,force:true});}};
}
