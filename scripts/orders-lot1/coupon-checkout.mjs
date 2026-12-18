import {Timestamp} from 'firebase/firestore';
import { checkoutPromoCode, readCheckoutPromo } from '../../src/utils/checkoutPromo.ts';
import {DEFAULT_STORE_SETTINGS} from '../../src/data/clientDefaults.ts';
// Exercise the historical wallet transaction without importing a Firebase client.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {buildDeterministicOrderId,CheckoutValidationError,validateServerOrderTransactionInputs}
  from '../../src/utils/checkoutSecurity.ts';
import {getClientLoyaltyPointsByCurrency,evaluateReferralBonusEligibility,referralOwner,validReferralCode} from '../../src/utils/clientMath.ts';
import {matchesStoredTarget,TargetError,validateTarget} from '../../src/utils/checkoutTarget.ts';

const source=readFileSync(new URL('../../src/services/clientFirestore.ts',import.meta.url),'utf8');
function load(signature,deps){
  const start=source.indexOf(signature);
  assert.ok(start>=0);
  const fn=source.slice(start,source.indexOf('\n}\n',start)+2);
  return Function(...Object.keys(deps),'return ('+stripTypeScriptTypes(fn)+')')(...Object.values(deps));
}
const noop=()=>{};
export async function couponCheckout(promo,quote){
  const item={id:'demo-item',category:'gift_cards',brand:'Demo',productName:'Demo',region:'demo-global',
    priceUsd:12.5,published:true,inStock:true,availableStock:5,isPromo:false,hexzRemoved:false};
  /** @type {Map<string, any>} Heterogeneous Firestore documents in the transaction double. */
  const rows=new Map([
    ['publicCatalog/demo-item',item],['clients/demo',{uid:'demo',email:'demo@example.test',displayName:'Demo',accountStatus:'ACTIF',loyaltyPointsUsd:0,referredByUid:'',referralRewarded:false}],
    ['clientWallets/demo_USD',{ownerUid:'demo',currency:'USD',balance:50}],
    ['storeSettings/public',{loyaltyCashbackPercent:1,autoFulfillHexz:false}],
  ]);
  const reads=[];
  let revision=0;
  async function runTransaction(_,work){
    for(let attempt=0;attempt<3;attempt++){
      const before=revision;
      const draft=structuredClone(rows);
      let writing=false;
      const result=await work({
        get:async key=>{
          assert.equal(writing,false);
          assert.ok(!key.startsWith('clients/') || key==='clients/demo','Private client read');
          reads.push(key);
          const row=draft.get(key);
          // Structured cloning preserves Dates but drops SDK Timestamp methods.
          const snapshot=key==='clients/demo' && row?.createdAt instanceof Date
            ? {...row,createdAt:Timestamp.fromDate(row.createdAt)} : row;
          return {id:key.split('/')[1],exists:()=>draft.has(key),data:()=>snapshot};
        },
        set(key,data){writing=true;assert.ok(!draft.has(key));draft.set(key,data);},
        update(key,data){
          writing=true;
          assert.ok(draft.has(key),'Missing target');
          const row=draft.get(key);
          for(const [field,value] of Object.entries(data)){
            row[field]=typeof value==='function'?value(row[field]):value;
          }
        }
      });
      if(revision!==before) continue;
      if(writing){
        revision++;
        for(const [key,value] of draft) rows.set(key,value);
      }
      return result;
    }
    throw Error('Conflict');
  }
  const deps={
    collection:(_,name)=>name,documentId:()=>'__name__',where:(field,op,value)=>[field,op,value],
    query:(...args)=>args,limit:n=>n,getDocsFromServer:async ([name,owner,key,end,max])=>{
      assert.deepEqual([name,owner,key.slice(0,2),max],['clientOrders',['ownerUid','==','demo'],['__name__','>='],1]);
      assert.deepEqual(end,['__name__','<=',key[2]]);
      return {empty:rows.get(name+'/'+key[2])?.ownerUid!==owner[2]};
    },
    increment:n=>(previous=0)=>previous+n,
    Timestamp,DEFAULT_STORE_SETTINGS,db:{},doc:(_,name,key)=>name+'/'+key,runTransaction,buildDeterministicOrderId,
    validateServerOrderTransactionInputs,CheckoutValidationError,evaluateReferralBonusEligibility,referralOwner,validReferralCode,
    getClientLoyaltyPointsByCurrency,matchesStoredTarget,TargetError,validateTarget,serverTimestamp:()=>1,
    checkoutPromoCode,readCheckoutPromo,
    mapPublicCatalogDoc:(_,data)=>data,mapStoreSettingsDoc:data=>data,mapClientProfileDoc:(_,data)=>data,
    clamp:load('function clamp(',{}),sanitizeId:x=>x,recordFirestoreError:noop,
    recordFirestoreRead:noop,recordFirestoreWrite:noop,isFirestoreQuotaError:()=>false,
    handleFirestoreError:e=>{throw e;},OperationType:{WRITE:1}
  };
  const order=load('async function createClientOrderAtomic(',deps);
  const save=load('async function savePromoCodeAdmin(',deps);
  await save(promo);
  const buy=(idempotencyKey,overrides={})=>order({
    uid:'demo',clientEmail:'demo@example.test',clientName:'Demo',item,idempotencyKey,
    saleCurrency:quote.currency,quantity:1,unitPrice:quote.subtotalMinor/100,
    promo:{code:quote.coupon},discountAmount:quote.discountMinor/100,totalAmount:quote.totalMinor/100,
    ...overrides
  });
  return {rows,buy,save,reads};
}
