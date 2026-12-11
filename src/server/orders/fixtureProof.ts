import { prepareNotification } from './fixtureActions.ts';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { OrderRow } from './readOrders.ts';

export type FixtureEvent = {
  mode:'test'; provider:'stripe-double'|'paypal-double'; eventId:string; paymentId:string;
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
  if (!e || e.mode!=='test' || !['stripe-double','paypal-double'].includes(e.provider) ||
      ![e.eventId,e.paymentId,e.orderId,e.version,e.checkout,e.scope,e.customer].every(valid) ||
      !/^[0-9a-f]{64}$/.test(e.orderId) || e.result!=='captured' ||
      !['USD','HTG','DOP'].includes(e.currency) || typeof e.amountMinor!=='string' ||
      !/^[1-9][0-9]{0,17}$/.test(e.amountMinor)) throw Error('Événement invalide');
  return e;
}

function minor(total:OrderRow['total']) {
  if (!total || !/^\d{1,16}(?:\.\d{1,2})?$/.test(total.amount)) return null;
  const [major,fraction='']=total.amount.split('.');
  return (BigInt(major)*100n+BigInt(fraction.padEnd(2,'0'))).toString();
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
    if (previous.exists && previous.get('fingerprint')===fingerprint &&
        claimed.get('orderId')===e.orderId && issued.get('eventKey')===eventKey) return 'replay';
    if (previous.exists || claimed.exists || issued.exists) {
      const conflict=db.collection('demoProofConflicts').doc(fingerprint);
      if (!(await tx.get(conflict)).exists) tx.create(conflict,{eventKey,kind:'conflict',scope:e.scope,orderId:e.orderId,orderVersion:e.version,
        currency:e.currency,status:'open',priority:'critical',version:1,recordedAt:new Date()});
      return 'review';
    }
    const code=digest(JSON.stringify([eventKey,e.orderId,e.version]));
    const at=new Date().toISOString();
    if (valid(snapshot.regionId)) {
      const notice=prepareNotification(code,{entity:snapshot.entityId,market:snapshot.marketId,
        region:snapshot.regionId,currency:e.currency as 'USD'|'DOP'|'HTG'},'demo-payment-v1');
      tx.create(db.collection('demoNoticeQueue').doc(notice.key),notice);
    }
    tx.create(event,{fingerprint,orderId:e.orderId,at});
    tx.create(payment,{orderId:e.orderId,eventKey});
    tx.create(receipt,{eventKey,version:e.version,scope:e.scope,code,at,
      amountMinor:e.amountMinor,currency:e.currency,kind:'demo-non-fiscal'});
    tx.update(row,{proofVersion:e.version});
    tx.create(db.collection('ordersCommercialAudit').doc(code),{
      id:e.orderId,version:e.version,action:'payment-proof',recordedAt:new Date()});
    return 'confirmed';
  });
}
