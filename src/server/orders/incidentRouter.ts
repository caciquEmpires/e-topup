import {appendAudit,area,changeRisk} from '../admin/demoAudit.ts';
import { effective } from '../admin/delegation.ts';
import { createHash } from 'node:crypto';
import { Router, json } from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { authorize, Forbidden, type Policy, type Scope } from '../admin/access.ts';
import { prepareNotification, simulateNotification, transition } from './fixtureActions.ts';
import { verifiedOperator } from './readOrders.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const valid=(value:unknown):value is string=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
type Action=Parameters<typeof transition>[2]|{type:'remind'};
type File=Parameters<typeof transition>[0] & {
  monitorArea?:string|null; orderId:string; orderVersion:string; scope:string; currency:Scope['currency']; priority:'critical'; kind:'conflict';
};
class Conflict extends Error {}

// Only registered by the isolated demo launcher. The API cannot submit payment or resolution evidence.
export function incidentRouter(auth:Auth,db:Firestore) {
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth));
  router.use(json({limit:'4kb'}));
  router.all('/:id',async(req,res)=>{
    const id=req.params.id,uid:string=res.locals.uid;
    const write=req.method==='POST';
    if(!write && req.method!=='GET') return void res.sendStatus(405);
    if(!valid(id)) return void res.sendStatus(404);
    const action:Action|undefined=write?req.body?.action:undefined;
    if(write && (!action || !['assign','investigate','resolve','remind'].includes(action.type) ||
        !Number.isSafeInteger(req.body?.version) ||
        (action.type==='assign' && (typeof action.uid!=='string'|| !/^[a-zA-Z0-9_-]{1,64}$/.test(action.uid))) ||
        (action.type==='resolve' && !valid(action.proof)))) return void res.sendStatus(400);
    try {
      const result=await db.runTransaction(async tx=>{
        const record=db.collection('demoProofConflicts').doc(id);
        const file=(await tx.get(record)).data() as File|undefined;
        if(!file || !valid(file.orderId) || file.kind!=='conflict') throw new Forbidden();
        const [link,row]=await tx.getAll(db.collection('ordersCommercialRegistry').doc(file.orderId),
          db.collection('ordersReadPartitions').doc(file.scope).collection('rows').doc(file.orderId));
        if(link.get('verified')!==true || link.get('state')!=='verified' || link.get('version')!==file.orderVersion ||
            link.get('scopeId')!==file.scope || row.get('scopeId')!==file.scope ||
            row.get('total')?.currency!==file.currency) throw new Forbidden();
        const scope:Scope={entity:link.get('entityId'),market:link.get('marketId'),region:link.get('regionId'),currency:file.currency};
        async function member(user:string) {
          const [operator,access]=await tx.getAll(db.collection('ordersOperatorPolicies').doc(user),
            db.collection('demoIncidentPolicies').doc(user));
          const rules=operator.data(),policy=await effective(db,tx,access.data() as Policy|undefined,Date.now());
          if (!policy || !rules || ![rules.read,rules.denyScopes,rules.denyOrders].every(Array.isArray) ||
              !(rules.read.includes('*')||rules.read.includes(file!.scope)) ||
              [file!.scope,'*'].some(v=>rules.denyScopes.includes(v)) ||
              [file!.orderId,'*'].some(v=>rules.denyOrders.includes(v))) throw new Forbidden();
          authorize(policy,{uid:user,version:policy.version},'incidents.manage',scope,Date.now());
          return policy;
        }
        const policy=await member(uid);
        let current:Parameters<typeof transition>[0]=file;
        const reminder=record.collection('reminders').doc('assigned');
        if(action?.type==='remind'){
          const now=Date.now();
          authorize(policy,{uid,version:policy.version},'notifications.simulate',scope,now);
          if(file.assignee!==uid) throw new Forbidden();
          const settings=db.collection('demoIncidentPreferences').doc(uid);
          const [queued,prefs]=await tx.getAll(reminder,settings);
          const notice=prepareNotification(id,scope,'demo-incident-v1');
          if(file.status!=='assigned'||file.version!==req.body.version||queued.get('version')!==file.version||
             queued.get('actor')!==hash(uid)||queued.get('key')!==notice.key||
             !Number.isSafeInteger(queued.get('due'))||queued.get('due')>now) throw new Conflict();
          if(queued.get('stage')!=='queued') return {id,stage:'replay',preview:null};
          const result=simulateNotification(notice,prefs.data() as Parameters<typeof simulateNotification>[1],
            {uid,version:policy.version},policy,now);
          if(result.preview) tx.update(settings,{remaining:result.remaining});
          tx.update(reminder,{stage:result.item.stage,processedAt:now});
          return {id,stage:result.item.stage,preview:result.preview};
        }
        if(action){
          if(action.type==='assign' && action.uid!==uid) await member(action.uid);
          if(action.type==='resolve'){
            const proof=await tx.get(db.collection('demoIncidentEvidence').doc(action.proof));
            if(proof.get('caseId')!==id || proof.get('version')!==file.version ||
                proof.get('orderVersion')!==file.orderVersion || proof.get('verified')!==true) throw new Conflict();
          }
          try {
            current=transition({status:file.status,version:file.version,...(file.assignee?{assignee:file.assignee}:{})},
              req.body.version,action,scope,{uid,version:policy.version},policy,Date.now());
          } catch(error) {if(error instanceof Forbidden) throw error;throw new Conflict();}
          if(file.monitorArea&&file.monitorArea!==area(scope)) throw new Conflict();
          if(action.type==='resolve'&&file.monitorArea) await changeRisk(db,tx,scope,-1);
          if(action.type==='assign'){
            const notice=prepareNotification(id,scope,'demo-incident-v1');
            // Demo delay only. A due reminder cannot advance a case or authorize money movement.
            tx.create(reminder,{key:notice.key,actor:hash(action.uid),version:current.version,
              due:Date.now()+60000,stage:notice.stage});
          }
          if(action.type==='investigate'){
            const queued=await tx.get(reminder);
            if(queued.get('stage')==='queued') tx.update(reminder,{stage:'cancelled',processedAt:Date.now()});
          }
          appendAudit(db,tx,scope,`incident.${action.type}`,uid,id,current.version,file.orderId);
          tx.update(record,current);
          tx.create(record.collection('audit').doc(String(current.version)),{
            action:action.type,version:current.version,actor:hash(uid),at:new Date(),status:current.status,
          });
        }
        return {id,priority:file.priority,status:current.status,version:current.version,mine:current.assignee===uid};
      });
      res.json(result);
    } catch(error){res.sendStatus(error instanceof Forbidden?404:error instanceof Conflict?409:503);}
  });
  return router;
}
