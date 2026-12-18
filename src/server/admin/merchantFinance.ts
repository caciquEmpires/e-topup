import {authorize,Forbidden,type Scope,type Operator} from './access.ts';
import type {Principal} from './merchantStore.ts';
import {walletReport,type Statement,type reconcile} from './walletReport.ts';

// Supplied independently by the server from the same consistent snapshot.
// Never derive this inventory from the page of statements being checked.
export type FinanceSnapshot={
  scope:Scope; asOf:number; complete:boolean;
  inventory:readonly {walletId:string;opening:number;previousTxId:string;entryIds:readonly string[]}[];
  statements:readonly Statement[];
};
export type FinanceSource=(scope:Scope,actor:Operator)=>Promise<FinanceSnapshot>;
export class IncompleteReport extends Error {}
type Row=ReturnType<typeof reconcile>;
function decimal(n:bigint){
  return (n<0n?'-':'')+(n<0n?-n:n).toString().padStart(3,'0').replace(/(..)$/,'.$1');
}
function totals(rows:Row[]){
  const fields=['opening','credits','debits','expected','actual','difference'] as const;
  const sum={} as Record<typeof fields[number],string>;
  for(const field of fields){
    sum[field]=decimal(rows.reduce((acc,row)=>acc+BigInt(row[field].replace('.','')),0n));
  }
  const review=rows.filter(r=>r.status==='review').length;
  return {...sum,count:rows.length,review,matched:rows.length-review,status:review?'review':'matched'};
}
function validate(snapshot:FinanceSnapshot,scope:Scope,key:(s:Scope)=>string){
  const {inventory,statements,complete,asOf}=snapshot;
  const invalid=():never=>{throw new IncompleteReport();};
  if(complete!==true||key(snapshot.scope)!==key(scope)||!Number.isSafeInteger(asOf)||asOf<=0||asOf>Date.now()||
     !Array.isArray(inventory)||!Array.isArray(statements)||!inventory.length||
     inventory.length>30||inventory.length!==statements.length)invalid();
  const remaining=new Map(inventory.map(item=>[item.walletId,item]));
  const seen=new Set<string>();
  for(const s of statements){
    const item=remaining.get(s.wallet.id);
    if(!item||!remaining.delete(s.wallet.id)||key(s.scope)!==key(scope)||s.complete!==true||
       item.opening!==s.opening||typeof item.previousTxId!=='string'||item.previousTxId!==s.previousTxId||
       typeof s.wallet.lastTxId!=='string'||!Array.isArray(item.entryIds)||!Array.isArray(s.entries)||
       item.entryIds.length!==s.entries.length||s.entries.length>250)invalid();
    for(const [i,entry] of s.entries.entries()){
      if(typeof entry.id!=='string'||!entry.id||entry.id===item.previousTxId||
         item.entryIds[i]!==entry.id||seen.has(entry.id))invalid();
      seen.add(entry.id);
    }
  }
  if(remaining.size)invalid();
}

export function merchantFinance(source:FinanceSource|undefined,current:()=>Principal,
  transaction:<T>(fn:()=>T)=>T,key:(s:Scope)=>string,
  record:(scope:Scope,actor:Operator,action:string,detail:string)=>void){
  return async function financeReport(scope:Scope,format:'json'|'csv'){
    if(format!=='json'&&format!=='csv')throw new Forbidden();
    const s=Object.freeze({entity:scope.entity,market:scope.market,region:scope.region,currency:scope.currency});
    const csv=format==='csv';
    function check(){
      const {actor,policy,delegatedRole,secondFactor,authTime}=current();
      const now=Date.now();
      authorize(policy,actor,'wallets.reconcile',s,now);
      if(csv){
        authorize(policy,actor,'finance.export',s,now);
        if(delegatedRole!==undefined||secondFactor!==true||typeof authTime!=='number'||
           !Number.isSafeInteger(authTime)||authTime>now||now-authTime>300000)throw new Forbidden();
      }
      return {actor:{uid:actor.uid,version:actor.version},policy,delegatedRole};
    }
    const initial=check();
    if(!source)throw new IncompleteReport();
    const snapshot=await source(s,Object.freeze(initial.actor));
    return transaction(()=>{
      const {actor,policy,delegatedRole}=check();
      if(initial.actor.uid!==actor.uid||initial.actor.version!==actor.version||
         initial.delegatedRole!==delegatedRole)throw new Forbidden();
      validate(snapshot,s,key);
      const data=walletReport(actor,policy,snapshot.statements,csv,Date.now());
      const asOf=new Date(snapshot.asOf).toISOString();
      record(s,actor,csv?'finance.export':'wallets.reconcile',
        JSON.stringify({asOf,count:snapshot.statements.length,verifiedInventory:true}));
      return typeof data==='string'?{asOf,csv:data}:
        {asOf,currency:s.currency,totals:totals(data),rows:data};
    });
  };
}
