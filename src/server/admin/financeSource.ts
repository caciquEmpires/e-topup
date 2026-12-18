import {doc,runTransaction,type Firestore} from 'firebase/firestore';
import type {Auth} from 'firebase/auth';
import {Forbidden,type Scope,type Operator} from './access.ts';
import {IncompleteReport,type FinanceSnapshot,type FinanceSource} from './merchantFinance.ts';
import type {Statement} from './walletReport.ts';

type Inventory=Pick<FinanceSnapshot,'scope'|'inventory'|'complete'|'asOf'>;
type Read=(collection:'clientWallets'|'clientLedger',id:string)=>Promise<Record<string,unknown>|undefined>;
const valid=(id:string)=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const fail=():never=>{throw new IncompleteReport();};

// The trusted host supplies the complete inventory for the authorized scope.
// Reject over-budget reports before any document read. Never truncate a ledger.
export async function readInventory(scope:Scope,manifest:Inventory,read:Read):Promise<FinanceSnapshot>{
  const {inventory,complete,asOf}=manifest;
  if(complete!==true||!Number.isSafeInteger(asOf)||asOf<=0||asOf>Date.now()||
     manifest.scope.entity!==scope.entity||manifest.scope.market!==scope.market||
     manifest.scope.currency!==scope.currency||manifest.scope.region!==scope.region||
     !Array.isArray(inventory)||!inventory.length||inventory.length>30)return fail();
  const wallets=new Set<string>(),entries=new Set<string>();
  for(const item of inventory){
    if(!valid(item.walletId)||!item.walletId.endsWith('_'+scope.currency)||wallets.has(item.walletId)||
       !Array.isArray(item.entryIds)||item.entryIds.length>59||typeof item.previousTxId!=='string'||
       !Number.isFinite(item.opening)||item.opening<0)return fail();
    wallets.add(item.walletId);
    for(const id of item.entryIds){
      if(!valid(id)||id===item.previousTxId||entries.has(id))return fail();
      entries.add(id);
    }
    if(wallets.size+entries.size>60)return fail();
  }
  const statements:Statement[]=[];
  for(const item of inventory){
    const row=await read('clientWallets',item.walletId);
    if(!row||typeof row.ownerUid!=='string'||row.ownerUid+'_'+scope.currency!==item.walletId||
       row.currency!==scope.currency||typeof row.balance!=='number'||
       typeof row.lastTxId!=='string'||row.lastTxId!==(item.entryIds.at(-1)??item.previousTxId))return fail();
    const ledger:Statement['entries'][number][]=[];
    for(const id of item.entryIds){
      const e=await read('clientLedger',id);
      if(!e||e.ownerUid!==row.ownerUid||e.currency!==scope.currency||
        (e.direction!=='CREDIT'&&e.direction!=='DEBIT')||typeof e.amount!=='number'||
        typeof e.balanceBefore!=='number'||typeof e.balanceAfter!=='number'||
        typeof e.type!=='string')return fail();
      // reconcile checks the transaction type against its direction.
      ledger.push({id,ownerUid:row.ownerUid,currency:scope.currency,direction:e.direction,
        amount:e.amount,balanceBefore:e.balanceBefore,balanceAfter:e.balanceAfter,
        type:e.type as Statement['entries'][number]['type']});
    }
    statements.push({scope,opening:item.opening,previousTxId:item.previousTxId,complete:true,
      wallet:{id:item.walletId,ownerUid:row.ownerUid,currency:scope.currency,balance:row.balance,lastTxId:row.lastTxId},
      entries:ledger});
  }
  return {scope,inventory,complete,asOf,statements};
}

// Request-scoped Firebase client SDK only. No Admin credentials or shared session.
export function firestoreFinanceSource(db:Firestore,auth:Auth,
  inventory:(scope:Scope,actor:Operator)=>Promise<Inventory>,
  measure:(attempts:number)=>void):FinanceSource{
  return async(scope,actor)=>{
    const user=auth.currentUser;
    if(!user||user.uid!==actor.uid||db.app!==auth.app)throw new Forbidden();
    let attempts=0;
    try{
      const manifest=structuredClone(await inventory(scope,actor));
      const result=await runTransaction(db,tx=>readInventory(scope,manifest,async(collection,id)=>{
        if(auth.currentUser!==user)throw new Forbidden();
        attempts++;
        const snap=await tx.get(doc(db,collection,id));
        return snap.data();
      }),{maxAttempts:1});
      if(auth.currentUser!==user)throw new Forbidden();
      return result;
    }finally{measure(attempts);}
  };
}
