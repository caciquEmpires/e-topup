import {randomBytes} from 'node:crypto';
import {encodePageCursor,decodePageCursor} from '../pageCursor.ts';
import {Router,json} from 'express';
import {FieldPath,type Firestore} from 'firebase-admin/firestore';
import type {Auth} from 'firebase-admin/auth';
import {verifiedOperator} from '../orders/readOrders.ts';
import {authorize,Forbidden,type Policy,type Scope} from './access.ts';
import {actions,appendAudit,area,partition,risk} from './demoAudit.ts';

class Conflict extends Error {}
const masked=(value:unknown)=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
function project(row:Record<string,unknown>,key:string){
  const {area,at,action,actor,target,correlation,revision}=row;
  if(area!==key||!Number.isSafeInteger(at)||typeof action!=='string'||!Object.hasOwn(actions,action)||
      ![actor,target,correlation,revision].every(masked)) throw new Conflict();
  return {at,action,actor,target,correlation,revision,result:actions[action as keyof typeof actions]};
}

export function auditRouter(auth:Auth,db:Firestore){
  const router=Router(),secret=randomBytes(32);
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth),json({limit:'1kb'}));
  router.all('/:view',async(req,res)=>{
    const view=req.params.view,uid:string=res.locals.uid;
    const write=view==='resume';
    if(!['events','monitor','resume'].includes(view)) return void res.sendStatus(404);
    if(req.method!==(write?'POST':'GET')) return void res.sendStatus(405);
    const {cursor}=req.query;
    if(Object.keys(req.query).some(k=>view!=='events'||k!=='cursor')||
       (cursor!==undefined&&(typeof cursor!=='string'||!cursor.length||cursor.length>200))||
       (write&&(!Number.isSafeInteger(req.body?.version)||req.body.confirm!==true||
         req.body.reason!=='review-complete'||typeof req.body.review!=='string'||
         req.body.review.length>200||Object.keys(req.body).length!==4))) return void res.sendStatus(400);
    try {
      const result=await db.runTransaction(async tx=>{
        const access=await tx.get(db.collection('demoAuditPolicies').doc(uid));
        const policy=access.data() as (Policy&{area:Scope})|undefined;
        if(!policy?.area) throw new Forbidden();
        const {area:scope,version}=policy,now=Date.now();
        authorize(policy,{uid,version},view==='events'?'audit.read':'monitoring.read',scope,now);
        const key=area(scope),root=partition(db,scope);
        if(view==='events'){
          const context=JSON.stringify(['audit',uid,key,version]);
          let query=root.collection('events').orderBy('at','desc').orderBy(FieldPath.documentId(),'desc').limit(26);
          if(typeof cursor==='string'){
            const id=decodePageCursor(cursor,context,secret);
            if(!id||!/^\d{13}-[0-9a-f-]{36}$/.test(id)) throw new Conflict();
            query=query.startAfter(Number(id.slice(0,13)),id);
          }
          const rows=(await tx.get(query)).docs;
          const items=rows.slice(0,25).map(doc=>project(doc.data(),key));
          return {items,next:rows.length>25?encodePageCursor(rows[24].id,context,secret):null};
        }
        const state=risk((await tx.get(root)).data());
        const context=JSON.stringify(['review',uid,key,version,state?.version]);
        if(!write) return {source:'demoProofConflicts',asOf:now,state,
          review:state?.suspended&&state.active===0?encodePageCursor(String(now),context,secret):null};
        authorize(policy,{uid,version},'automation.resume',scope,now);
        const age=now-res.locals.authTime;
        if(!Number.isSafeInteger(age)||age<0||age>300000||!res.locals.secondFactor) throw new Forbidden();
        const reviewed=Number(decodePageCursor(req.body.review,context,secret));
        if(!state||!state.suspended||state.active!==0||state.version!==req.body.version||
            !Number.isSafeInteger(reviewed)||reviewed<state.updated||reviewed>now||now-reviewed>300000) throw new Conflict();
        const next={...state,version:state.version+1,suspended:false,updated:now};
        tx.update(root,next);
        appendAudit(db,tx,scope,'automation.resume',uid,key,next.version);
        return {state:next};
      },write?undefined:{readOnly:true});
      res.json(result);
    } catch(error){res.sendStatus(error instanceof Forbidden?403:error instanceof Conflict?409:503);}
  });
  return router;
}
