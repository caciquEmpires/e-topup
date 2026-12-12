import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { recordFixtureProof, type FixtureEvent } from '../../src/server/orders/fixtureProof.ts';
import { createOrdersStore } from '../../src/server/orders/readOrders.ts';

export const event:FixtureEvent={mode:'test',orderId:'a'.repeat(64),version:'v1',scope:'demo',customer:'c1',
  provider:'stripe-double',paymentId:'p1',eventId:'e1',currency:'USD',amountMinor:'1200',result:'captured',checkout:'ctx'};
export const orderPath='ordersReadPartitions/demo/rows/'+event.orderId;
export const grant='ordersOperatorPolicies/reader';
export const policy={version:'v1',read:['demo'],denyScopes:[],denyOrders:[],denyFinanceScopes:[],finance:[],
  documents:['demo'],denyDocuments:[]};

export function fixture(scopeId="demo"){
  const key=randomBytes(32);
  const rows=new Map<string,Record<string,unknown>>([
    ['ordersCommercialRegistry/'+event.orderId,{state:'verified',verified:true,kind:'server-checkout',source:'client',
      entityId:'entity',marketId:'market',regionId:'global',version:'v1',scopeId,customerId:'c1',evidenceId:'ctx'}],
    ['ordersReadPartitions/'+scopeId+'/rows/'+event.orderId,{scopeId,source:'client',reference:'DEMO-02',delivery:'pending',
      createdAt:'2026-01-01T10:00:00.000Z',publishedAt:'2026-01-01T10:01:00.000Z',customerId:'c1',declaredPayment:'paid',total:{amount:'12.00',currency:'USD'}}],
    [grant,{...policy,read:[scopeId],documents:[scopeId]}]
  ]);
  type Ref={path:string;doc:(s:string)=>Ref;collection:(s:string)=>Ref};
  const ref=(path:string):Ref=>{
    const child=(s:string)=>ref(path+'/'+s);return {path,collection:child,doc:child};
  };

  let tail=Promise.resolve();
  function transaction(){
    const staged=structuredClone(rows);
    function read(r:Ref){
      const d=staged.get(r.path);
      return {exists:!!d,data:()=>d,get:(k:string)=>d?.[k]};
    }
    return {get:async(r:Ref)=>read(r),getAll:async(...refs:Ref[])=>refs.map(read),
      create(r:Ref,d:Record<string,unknown>){assert.ok(!staged.has(r.path));staged.set(r.path,d);},
      update(r:Ref,d:Record<string,unknown>){assert.ok(staged.has(r.path));staged.set(r.path,{...staged.get(r.path),...d});},
      commit(){for(const [k,v] of staged)rows.set(k,v);}};
  }
  const db={collection:ref,runTransaction:(work:(tx:ReturnType<typeof transaction>)=>Promise<unknown>)=>{
    const result=tail.then(async()=>{const tx=transaction();const value=await work(tx);tx.commit();return value;});
    tail=result.then(()=>{},()=>{});
    return result;
  }} as unknown as Firestore;
  const send=(changes:Record<string,unknown>={},bad=false)=>{
    const raw=Buffer.from(JSON.stringify({...event,scope:scopeId,...changes}));
    const signature=createHmac('sha256',bad?randomBytes(32):key).update(raw).digest('hex');
    return recordFixtureProof(db,raw,signature,key);
  };
  return {db,rows,send,detail:()=>createOrdersStore(db).detail('reader',scopeId,event.orderId)};
}

const {orderId,version,checkout,scope,customer}=event;
export const demoBinding={orderId,version,checkout,scope,customer};
