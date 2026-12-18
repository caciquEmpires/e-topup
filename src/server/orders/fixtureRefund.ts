// Single-line, full-amount demonstration. Only the in-memory runner mounts this router.
import {createHash} from 'node:crypto';
import {Router,json} from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {authorize,Forbidden,type Policy,type Scope} from '../admin/access.ts';
import {fixtureProviders} from './fixtureProof.ts';
import {minor,receiptCode} from './fixtureReceipt.ts';
import {verifiedOperator} from './readOrders.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const key=(s:unknown):s is string=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const id=(s:unknown):s is string=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
class Review extends Error {}
const requireMatch=(ok:unknown)=>{if(!ok) throw new Review();};
const rights={
  request:'refunds.request',inspect:'refunds.approve',approve:'refunds.approve',reject:'refunds.approve',
  execute:'refunds.execute',reconcile:'refunds.execute',
} as const;
type Action=keyof typeof rights;

export function fixtureRefundRouter(auth:Auth,db:Firestore) {
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth),json({limit:'2kb'}));
  router.post('/:order',async(req,res)=>{
    const order=req.params.order,uid:string=res.locals.uid;
    const action:Action=req.body?.action;
    if(!key(order)||typeof action!=='string'||!Object.hasOwn(rights,action)||
        !Number.isSafeInteger(req.body.version)||
        Object.keys(req.body).some(k=>!['action','version','snapshot','confirm','reason'].includes(k))||
        (action==='approve'&&req.body.confirm!==true)||
        (action==='reject'&&!['incorrect','insufficient-evidence'].includes(req.body.reason)))
      return void res.sendStatus(400);
    try {
      const result=await db.runTransaction(async tx=>{
        const ref=(name:string,value=order)=>db.collection(name).doc(value);
        const file=ref('demoRefundCases');
        const [binding,receipt,evidence,record]=await tx.getAll(ref('ordersCommercialRegistry'),
          ref('demoReceipts'),ref('demoRefundEvidence'),file);
        const link=binding.data(),issue=receipt.data(),proof=evidence.data(),previous=record.data();
        if(!link||!issue||!proof||!id(link.scopeId)||!key(issue.paymentKey)||!key(issue.eventKey))
          throw new Forbidden();
        const scope:Scope={entity:link.entityId,market:link.marketId,region:link.regionId,currency:issue.currency};
        const now=Date.now();
        async function check(user:string,op:Action,version?:number) {
          const [access,operator]=await tx.getAll(ref('demoRefundPolicies',user),ref('ordersOperatorPolicies',user));
          const policy=access.data() as Policy|undefined,rules=operator.data();
          if(!policy||!rules||![rules.read,rules.denyOrders,rules.denyScopes].every(Array.isArray)||
             ![link!.scopeId,'*'].some(x=>rules.read.includes(x))||
             [order,'*'].some(x=>rules.denyOrders.includes(x))||
             [link!.scopeId,'*'].some(x=>rules.denyScopes.includes(x))) throw new Forbidden();
          authorize(policy,{uid:user,version:version??policy.version},rights[op],scope,now);
          return policy.version;
        }
        const policyVersion=await check(uid,action);
        const age=Date.now()-res.locals.authTime;
        if(!Number.isSafeInteger(age)||age<0||age>300000||!res.locals.secondFactor) throw new Forbidden();
        const rowRef=ref('ordersReadPartitions',link.scopeId).collection('rows').doc(order);
        const intentRef=ref('demoRefundIntents',issue.paymentKey);
        const ledgerRef=ref('demoRefundLedger',issue.paymentKey);
        const [row,claim,event,intent,ledger,block]=await tx.getAll(rowRef,ref('demoPaymentClaims',issue.paymentKey),
          ref('demoProofEvents',issue.eventKey),intentRef,ledgerRef,ref('demoRefundBlocks'));
        const amount=minor(row.get('total')),method=claim.get('provider');
        requireMatch(link.verified===true&&link.state==='verified'&&link.kind==='server-checkout'&&
          link.source==='client'&&row.get('source')==='client'&&link.scopeId===row.get('scopeId')&&
          id(link.customerId)&&link.customerId===row.get('customerId')&&id(link.version)&&
          issue.version===link.version&&issue.scope===link.scopeId&&issue.kind==='demo-non-fiscal'&&
          issue.code===receiptCode(issue.eventKey,order,link.version)&&hash(issue.code)===row.get('proofReceiptHash')&&
          event.get('orderId')===order&&event.get('at')===issue.at&&issue.at===row.get('confirmedAt')&&
          row.get('proofVersion')===link.version&&row.get('declaredPayment')==='paid'&&
          amount&&amount!=='0'&&amount===issue.amountMinor&&amount===row.get('confirmedMinor')&&
          scope.currency===row.get('total').currency&&scope.currency===row.get('confirmedCurrency')&&
          claim.get('orderId')===order&&claim.get('eventKey')===issue.eventKey&&fixtureProviders.includes(method)&&
          !block.exists&&row.get('delivery')==='pending'&&
          proof.kind==='demo-failed-delivery'&&proof.verified===true&&proof.paymentKey===issue.paymentKey&&
          proof.version===link.version&&proof.disputed===false&&proof.confirmedMinor==='0'&&proof.engagedMinor==='0'&&
          proof.limitMinor===amount&&id(proof.line)&&key(proof.reference)&&id(proof.policyVersion));
        const summary={order,version:link.version,scope,partition:link.scopeId,method,amountMinor:amount,
          payment:issue.paymentKey,receipt:issue.code,line:proof.line,reason:proof.kind,reference:proof.reference,
          limitMinor:proof.limitMinor,policyVersion:proof.policyVersion,disputed:false,priorConfirmedMinor:'0',priorEngagedMinor:'0'};
        const snapshot=hash(JSON.stringify([summary,link.customerId,issue.at]));
        const version=previous?.version??0;
        requireMatch(req.body.version===version&&!ledger.exists);
        if(action==='inspect'){
          requireMatch(previous?.status==='requested'&&previous.snapshot===snapshot);
          return {mode:'fixture',status:'requested',version,snapshot,summary};
        }
        if(action!=='request') requireMatch(previous&&previous.snapshot===snapshot&&req.body.snapshot===snapshot);
        const actor=hash(uid);
        const audit={actor,action,snapshot,at:now,version:version+1,confirmed:action==='approve',
          authenticatedAt:res.locals.authTime,policyVersion};
        let status:string;
        if(action==='request'){
          requireMatch(!previous&&!intent.exists&&!row.get('refundHold'));
          status='requested';
          tx.create(file,{status,snapshot,version:1,requester:actor,summary});
        } else if(action==='approve'||action==='reject'){
          requireMatch(previous?.status==='requested'&&key(previous.requester)&&previous.requester!==actor&&!intent.exists&&!row.get('refundHold'));
          status=action==='approve'?'approved':'rejected';
          if(action==='approve'){
            tx.create(intentRef,{snapshot,order,amount,method,currency:scope.currency,approver:uid,
              policyVersion,approvedAt:now,state:'reserved'});
            tx.update(rowRef,{refundHold:true});
          }
        } else {
          const approval=await tx.get(file.collection('audit').doc('2'));
          const approver=intent.get('approver');
          requireMatch(id(approver)&&approval.get('actor')===hash(approver)&&approval.get('action')==='approve'&&
            approval.get('confirmed')===true&&approval.get('snapshot')===snapshot&&approval.get('at')===intent.get('approvedAt')&&
            Number.isSafeInteger(approval.get('authenticatedAt'))&&approval.get('at')>=approval.get('authenticatedAt')&&
            approval.get('at')-approval.get('authenticatedAt')<=300000&&
            approval.get('policyVersion')===intent.get('policyVersion')&&Number.isSafeInteger(intent.get('policyVersion'))&&intent.get('snapshot')===snapshot&&
            intent.get('order')===order&&intent.get('amount')===amount&&intent.get('method')===method&&
            intent.get('currency')===scope.currency&&row.get('refundHold')===true);
          await check(approver,'approve',intent.get('policyVersion'));
          if(action==='execute'){
            requireMatch(previous?.status==='approved'&&intent.get('state')==='reserved'&&
              now>=approval.get('at')&&now-approval.get('authenticatedAt')<=300000);
            // Ambiguous double response. Never submit another attempt.
            status='uncertain';
          } else {
            requireMatch(previous?.status==='uncertain'&&intent.get('state')==='uncertain'&&
              proof.resultSnapshot===snapshot&&['confirmed','failed'].includes(proof.result));
            status=proof.result;
            if(status==='confirmed') tx.create(ledgerRef,{snapshot,amount,currency:scope.currency,at:now,order});
            tx.update(rowRef,{refundHold:status==='confirmed',fixtureRefund:status});
          }
          tx.update(intentRef,{state:status});
        }
        if(previous) tx.update(file,{version:version+1,status});
        tx.create(file.collection('audit').doc(String(version+1)),action==='reject'?{...audit,reason:req.body.reason}:audit);
        return {mode:'fixture',status,version:version+1,snapshot,summary};
      });
      res.json(result);
    }catch(error){res.sendStatus(error instanceof Forbidden?404:error instanceof Review?409:503);}
  });
  return router;
}
