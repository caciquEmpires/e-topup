import {appendAudit,area,changeRisk} from '../admin/demoAudit.ts';
import {minor,receiptCode} from './fixtureReceipt.ts';
import { prepareNotification } from './fixtureActions.ts';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { OrderRow } from './readOrders.ts';

export const fixtureProviders=['stripe-double','paypal-double','mobile-double','bank-double'] as const;
export type FixtureProvider=typeof fixtureProviders[number];
export type FixtureEvent = {
  mode:'test'; provider:FixtureProvider; eventId:string; paymentId:string;
  orderId:string; version:string; checkout:string; scope:string; customer:string; currency:string;
  amountMinor:string; result:'captured';
};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const valid=(s:unknown)=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
export function matchProof(raw:Buffer, signature:string, key:Buffer) {
  if (raw.length>4096 || key.length!==32 || !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(createHmac('sha256',key).update(raw).digest(),Buffer.from(signature,'hex')))
    throw Error('Signature invalide');
  const e=JSON.parse(raw.toString('utf8')) as FixtureEvent;
  if (!e || e.mode!=='test' || !fixtureProviders.includes(e.provider) ||
      ![e.eventId,e.paymentId,e.orderId,e.version,e.checkout,e.scope,e.customer].every(valid) ||
      !/^[0-9a-f]{64}$/.test(e.orderId) || e.result!=='captured' ||
      !['USD','HTG','DOP'].includes(e.currency) || typeof e.amountMinor!=='string' ||
      !/^[1-9][0-9]{0,17}$/.test(e.amountMinor)) throw Error('Événement invalide');
  return e;
}

// Only the demo runner imports this adapter. It neither delivers nor credits anything.
export async function recordFixtureProof(db:Firestore,raw:Buffer,signature:string,key:Buffer) {
  const e=matchProof(raw,signature,key);
  const fingerprint=digest(raw.toString('base64'));
  const eventKey=digest(JSON.stringify([e.mode,e.provider,e.eventId]));
  const paymentKey=digest(JSON.stringify([e.mode,e.provider,e.paymentId]));
  const binding=db.collection('ordersCommercialRegistry').doc(e.orderId);
  const row=db.collection('ordersReadPartitions').doc(e.scope).collection('rows').doc(e.orderId);
  const event=db.collection('demoProofEvents').doc(eventKey);
  const payment=db.collection('demoPaymentClaims').doc(paymentKey);
  const receipt=db.collection('demoReceipts').doc(e.orderId);
  return db.runTransaction(async tx=>{
    const [link,source,previous,claimed,issued]=await tx.getAll(binding,row,event,payment,receipt);
    const order=source.data() as OrderRow|undefined;
    const snapshot=link.data();
    if (!snapshot || snapshot.state!=='verified' || snapshot.verified!==true ||
        !valid(snapshot.entityId) || !valid(snapshot.marketId) || snapshot.kind!=='server-checkout' || snapshot.source!=='client' ||
        snapshot.version!==e.version || snapshot.evidenceId!==e.checkout ||
        snapshot.scopeId!==e.scope || snapshot.customerId!==e.customer ||
        !order || order.scopeId!==e.scope || order.source!=='client' || source.get('customerId')!==e.customer ||
        order.declaredPayment!=='paid' || e.currency!==order.total?.currency || minor(order.total)!==e.amountMinor)
      throw Error('Preuve incompatible');
    const scope={entity:snapshot.entityId,market:snapshot.marketId,region:snapshot.regionId,
      currency:e.currency as 'USD'|'DOP'|'HTG'};
    const code=receiptCode(eventKey,e.orderId,e.version);
    if (previous.exists && issued.get('paymentKey')===paymentKey && claimed.get('provider')===e.provider &&
        source.get('proofVersion')===e.version && source.get('proofReceiptHash')===digest(code) &&
        source.get('confirmedAt')===issued.get('at') && source.get('confirmedMinor')===e.amountMinor &&
        source.get('confirmedCurrency')===e.currency &&
        issued.get('code')===code && issued.get('kind')==='demo-non-fiscal' &&
        previous.get('at')===issued.get('at') && previous.get('fingerprint')===fingerprint &&
        previous.get('orderId')===e.orderId && claimed.get('orderId')===e.orderId &&
        claimed.get('eventKey')===eventKey && issued.get('eventKey')===eventKey &&
        issued.get('version')===e.version && issued.get('scope')===e.scope &&
        issued.get('amountMinor')===e.amountMinor && issued.get('currency')===e.currency) return 'replay';
    if (previous.exists || claimed.exists || issued.exists) {
      const conflict=db.collection('demoProofConflicts').doc(fingerprint);
      const existingConflict=await tx.get(conflict);
      // Keep the original proof and receipt immutable, even on cross-order collisions.
      const affected=[...new Set([e.orderId,claimed.get('orderId'),previous.get('orderId')])]
        .filter(value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value));
      const holds=affected.map(value=>db.collection('demoRefundBlocks').doc(value));
      const blocked=await tx.getAll(...holds);
      if (!existingConflict.exists&&valid(scope.region)){
        await changeRisk(db,tx,scope,1);
        appendAudit(db,tx,scope,'incident.open','demo-proof',fingerprint,1,e.orderId);
      }
      if (!existingConflict.exists) tx.create(conflict,{monitorArea:valid(scope.region)?area(scope):null,eventKey,kind:'conflict',scope:e.scope,orderId:e.orderId,orderVersion:e.version,
        currency:e.currency,status:'open',priority:'critical',version:1,recordedAt:new Date()});
      blocked.forEach((item,i)=>{ if(!item.exists) tx.create(holds[i],{reason:'conflict'}); });
      return 'review';
    }
    const at=new Date().toISOString();
    if (valid(snapshot.regionId)) {
      appendAudit(db,tx,scope,'payment.confirmed','demo-proof',e.orderId,e.version);
      const notice=prepareNotification(code,{entity:snapshot.entityId,market:snapshot.marketId,
        region:snapshot.regionId,currency:e.currency as 'USD'|'DOP'|'HTG'},'demo-payment-v1');
      tx.create(db.collection('demoNoticeQueue').doc(notice.key),notice);
    }
    tx.create(event,{fingerprint,orderId:e.orderId,at});
    tx.create(payment,{orderId:e.orderId,eventKey,provider:e.provider});
    tx.create(receipt,{eventKey,paymentKey,version:e.version,scope:e.scope,code,at,
      amountMinor:e.amountMinor,currency:e.currency,kind:'demo-non-fiscal'});
    tx.update(row,{proofVersion:e.version,proofReceiptHash:digest(code),confirmedAt:at,confirmedMinor:e.amountMinor,confirmedCurrency:e.currency});
    tx.create(db.collection('ordersCommercialAudit').doc(code),{
      id:e.orderId,version:e.version,action:'payment-proof',recordedAt:new Date()});
    return 'confirmed';
  });
}
