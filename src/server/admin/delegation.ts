import {appendAudit} from './demoAudit.ts';
import { createHash } from 'node:crypto';
import { Router,json } from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore,Transaction } from 'firebase-admin/firestore';
import { authorize, Forbidden, type Policy, type Right, type Scope } from './access.ts';
import { verifiedOperator } from '../orders/readOrders.ts';

// Only pre-registered demo accounts may receive a temporary role. No role can mint another role.
const roles = {
  editor: {collection:'demoContentPolicies',right:'cms.edit'},
  reviewer: {collection:'demoIncidentPolicies',right:'incidents.manage'},
  analyst: {collection:'demoFinancePolicies',right:'wallets.reconcile'}
} as const;
type Role=keyof typeof roles;
type Binding={issuer:string;version:number;scope:Scope;right:Right;until:number};
export type Managed=Policy & {managed?:boolean;delegation?:Binding|null;recovery?:{locked:boolean;after:number}};
const subject=(s:string)=>createHash('sha256').update(s).digest('hex');
const identifier=(s:unknown):s is string=>typeof s==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const deny=():never=>{throw new Forbidden('Délégation refusée');};

function assertManager(manager:Policy|undefined,grant:Binding,now:number,issue:boolean) {
  const actor={uid:grant.issuer,version:grant.version};
  authorize(manager,actor,'roles.manage',grant.scope,now);
  if (issue) authorize(manager,actor,grant.right,grant.scope,now);
}

// Read the manager in the same transaction as the protected resource. No cached authorization.
export async function effective(db:Firestore,tx:Transaction,base:Managed|undefined,now:number,authTime?:number):Promise<Policy|undefined> {
  if(base?.recovery!==undefined){
    const gate=base.recovery;
    if(!gate||gate.locked!==false||!Number.isSafeInteger(gate.after)||gate.after<0||
       typeof authTime!=='number'||!Number.isSafeInteger(authTime)||authTime<=gate.after||authTime>now) return deny();
  }
  if(!base?.managed) return base;
  const binding=base.delegation;
  if (!binding || binding.issuer===base.uid || !identifier(binding.issuer) ||
      !Number.isSafeInteger(binding.until) || binding.until<=now || base.revoked!==false ||
      !Object.values(roles).some(r=>r.right===binding.right)) return deny();
  const [managerDoc,profile]=await tx.getAll(db.collection('demoRoleManagers').doc(binding.issuer),
    db.collection('demoRoleTargets').doc(base.uid));
  const manager=managerDoc.data() as Policy|undefined;
  const scope=profile.get('scope');
  if (profile.get('eligible')!==true || profile.get('owner')!==false || !scope ||
      (['entity','market','region','currency'] as const).some(axis=>scope[axis]!==binding.scope[axis])) return deny();
  assertManager(manager,binding,now,true);
  return {uid:base.uid,version:base.version,revoked:false,grants:[
    ...base.grants.filter(g=>g.effect==='deny'),
    {effect:'allow',scope:binding.scope,action:binding.right,until:binding.until},
  ]};
}

export function delegationRouter(auth:Auth,db:Firestore) {
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth),json({limit:'3kb'}));
  router.post('/:role/:target',async(req,res)=>{
    const {target,role}=req.params;
    const {version,until,operation}=req.body??{};
    const uid=res.locals.uid as string;
    if(!Object.hasOwn(roles,role) || !identifier(target) || !Number.isSafeInteger(version) ||
        !['grant','revoke'].includes(operation)) return void res.sendStatus(400);
    if(uid===target) return void res.sendStatus(403);
    const {collection,right}=roles[role as Role];
    try {
      const result=await db.runTransaction(async tx=>{
        const now=Date.now(), age=now-res.locals.authTime;
        if(!Number.isSafeInteger(age) || age<0 || age>300000 || res.locals.secondFactor!==true) return deny();
        const recipient=db.collection(collection).doc(target);
        const [managerDoc,profile,record]=await tx.getAll(db.collection('demoRoleManagers').doc(uid),
          db.collection('demoRoleTargets').doc(target),recipient);
        const manager=managerDoc.data() as Policy|undefined;
        const old=record.data() as Managed|undefined;
        const scope=profile.get('scope') as Scope;
        if(!manager || !scope || profile.get('eligible')!==true || profile.get('owner')!==false ||
            !old || old.uid!==target || old.managed!==true || old.revoked!==false ||
            !Array.isArray(old.grants) || old.grants.some(g=>g.effect!=='deny')) return deny();
        const binding={issuer:uid,version:manager.version,scope,right,until};
        assertManager(manager,binding,now,operation==='grant');
        if(version!==old.version) return null;
        if(operation==='grant') {
          if(!Number.isSafeInteger(until) || until<=now || until-now>3600000) return deny();
          authorize({...old,grants:[...old.grants,{effect:'allow',scope,action:right,until}]},
            {uid:target,version},right,scope,now);
        }
        const next=version+1;
        appendAudit(db,tx,scope,operation==='grant'?'role.grant':'role.revoke',uid,role+'/'+target,next);
        tx.update(recipient,{version:next,delegation:operation==='grant'?binding:null});
        tx.create(recipient.collection('audit').doc(String(next)),{
          action:operation,role,actor:subject(uid),subject:subject(target),version:next,at:now,
        });
        return {role,version:next,operation};
      });
      if(!result) return void res.sendStatus(409);
      res.json(result);
    } catch(e){res.sendStatus(e instanceof Forbidden?403:503);}
  });
  return router;
}
