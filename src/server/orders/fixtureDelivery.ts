import {createHash} from 'node:crypto';
// Observation of an isolated demonstration only. Never initiates a delivery.
import type { Firestore } from 'firebase-admin/firestore';
import { minor, receiptCode } from './fixtureReceipt.ts';

type Step = 'in-progress' | 'delivered';
type Observation = {orderId:string;scope:string;version:string;attempt:string;step:Step};
const reject = ():never => {throw Error('Observation de livraison incompatible');};
const valid = (s:unknown) => typeof s==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);

export const validAttempt = (value:unknown) =>
  typeof value==='string' && /^demo-[a-z0-9-]{1,40}$/.test(value);
const timestamp = (value:unknown) => typeof value==='string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString()===value;

export function deliveryLog(db:Firestore,id:string) {
  return db.collection('demoDeliveryEvidence').doc(id).collection('steps');
}

export async function observeFixtureDelivery(db:Firestore, observation:Observation) {
  const {orderId,scope,version,attempt,step}=observation;
  if(typeof orderId!=='string'||!/^[a-f0-9]{64}$/.test(orderId)||!valid(scope)||!valid(version)||
      !validAttempt(attempt)||
      !['in-progress','delivered'].includes(step)) return reject();
  const registry=db.collection('ordersCommercialRegistry').doc(orderId);
  const row=db.collection('ordersReadPartitions').doc(scope).collection('rows').doc(orderId);
  const receipt=db.collection('demoReceipts').doc(orderId);
  const log=deliveryLog(db,orderId);
  return db.runTransaction(async tx=>{
    const [binding,current,issue,start,end]=await tx.getAll(registry,row,receipt,log.doc('in-progress'),log.doc('delivered'));
    const eventKey=issue.get('eventKey');
    const total=current.get('total');
    const amount=minor(total);
    const confirmed=current.get('confirmedAt');
    if(current.get('refundHold')===true||binding.get('verified')!==true||binding.get('state')!=='verified'||binding.get('kind')!=='server-checkout'||
        binding.get('source')!=='client'||binding.get('scopeId')!==scope||binding.get('version')!==version||
        !valid(binding.get('customerId'))||binding.get('customerId')!==current.get('customerId')||
        current.get('source')!=='client'||current.get('scopeId')!==scope||current.get('proofVersion')!==version||
        current.get('declaredPayment')!=='paid'||!amount||amount==='0'||current.get('confirmedMinor')!==amount||
        current.get('confirmedCurrency')!==total.currency||!['USD','HTG','DOP'].includes(total.currency)||
        issue.get('version')!==version||issue.get('scope')!==scope||issue.get('kind')!=='demo-non-fiscal'||
        issue.get('at')!==confirmed||!timestamp(confirmed)||
        issue.get('currency')!==total.currency||issue.get('amountMinor')!==amount||
        typeof eventKey!=='string'||!/^[a-f0-9]{64}$/.test(eventKey)||
        issue.get('code')!==receiptCode(eventKey,orderId,version)||
        current.get('proofReceiptHash')!==createHash('sha256').update(issue.get('code')).digest('hex')) return reject();
    const now=new Date().toISOString();
    const at=start.get('at');
    const code=current.get('proofReceiptHash');
    for(const [record,state] of [[start,'in-progress'],[end,'delivered']] as const){
      if(record.exists && (record.get('attempt')!==attempt||record.get('step')!==state||
          record.get('version')!==version||record.get('scope')!==scope||record.get('receiptHash')!==code||
          record.get('orderId')!==orderId||!timestamp(record.get('at'))||record.get('at')>now)) return reject();
    }
    if((start.exists&&current.get('deliveryVersion')!==version)||confirmed>now||(start.exists && at<confirmed)||(end.exists && (!start.exists||end.get('at')<at))||
        current.get('delivery')!==(end.exists?'delivered':start.exists?'in-progress':'pending')||
        (step==='delivered'&&!start.exists)) return reject();
    if(step==='in-progress'?start.exists:end.exists) return 'replay';
    tx.create(log.doc(step),{orderId,version,scope,attempt,step,at:now,receiptHash:code});
    tx.update(row,{delivery:step,deliveryVersion:version});
    return 'recorded';
  });
}
