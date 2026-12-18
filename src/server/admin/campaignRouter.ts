import {partition,risk} from './demoAudit.ts';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {Router,json} from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import type {PromoCode} from '../../types/client.ts';
import {validateAndComputePromo} from '../../utils/clientMath.ts';
import {verifiedOperator} from '../orders/readOrders.ts';
import {prepareNotification,simulateNotification} from '../orders/fixtureActions.ts';
import {authorize,Forbidden,type Scope,type Policy} from './access.ts';
import {effective} from './delegation.ts';
import {inspectModules} from './extensions.ts';
import type {Workspace} from './content.ts';

type Campaign = {
  scope:Scope; promo:PromoCode; starts:number; simulated:number; suppressed:number;
};
type Target = {
  scope:Scope; subtotalMinor:number; settings: Parameters<typeof simulateNotification>[1];
};
const same=(a:Scope,b:Scope)=>a.entity===b.entity && a.market===b.market &&
  a.region===b.region && a.currency===b.currency;
const id=(x:unknown):x is string=>typeof x==='string' && /^demo-[a-z0-9-]{1,40}$/.test(x);
const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const counter=(x:number)=>Number.isSafeInteger(x)&&x>=0&&x<Number.MAX_SAFE_INTEGER;

// One synthetic recipient per request. No client-supplied pricing, consent or audience expansion.
export function campaignRouter(auth:Auth,db:Firestore,clock={now:Date.now, wait:(ms:number)=>sleep(ms+2)}) {
  // Short-lived fixture only. No background worker or persisted credential.
  let waiting=0;
  type Plan={due:number; version:number; revision:number; scope:Scope; offer:string};
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth));
  router.use(json({limit:'2kb'}));
  router.route('/:campaign/:mode?').all(async (req,res)=>{
    const key=req.params.campaign;
    const deferred=req.params.mode==='deferred';
    const stats=req.method==='GET';
    if (req.params.mode!==undefined && !deferred) return void res.sendStatus(400);
    if (deferred && req.method!=='POST') return void res.sendStatus(405);
    const target=req.body?.target;
    if (!stats && req.method!=='POST') return void res.sendStatus(405);
    if (!id(key)||(!stats&&(!id(target)||Object.keys(req.body).length!==1))) return void res.sendStatus(400);
    const uid=res.locals.uid;
    const root=db.collection('demoCampaigns').doc(key);
    try {
      const execute=(plan?:Plan)=>db.runTransaction(async tx=>{
        const [grant,workspace,record]=await tx.getAll(db.collection('demoContentPolicies').doc(uid),
          db.collection('demoContent').doc('studio'),root);
        const now=clock.now();
        const policy=await effective(db,tx,grant.data() as Policy|undefined,now,res.locals.authTime);
        const work=workspace.data() as Workspace;
        if (!policy) throw new Forbidden();
        const actor={uid,version:policy.version};
        authorize(policy,actor,stats?'audit.read':'campaigns.simulate',work.scope,now);
        if (!stats) authorize(policy,actor,'notifications.simulate',work.scope,now);
        const modules=inspectModules(work.modules);
        if (!modules.some(m=>m.id===(stats?'statistics':'campaigns')&&m.enabled)) return null;
        const campaign=record.data() as Campaign|undefined;
        if (!campaign || !same(work.scope,campaign.scope)) throw new Forbidden();
        const {scope,promo,simulated,suppressed}=campaign;
        if (!counter(simulated)||!counter(suppressed)) return null;
        if (stats) return {mode:'fixture',simulated,suppressed};
        if(deferred){
          const [monitor]=await tx.getAll(partition(db,scope));
          if(risk(monitor.data())?.suspended) return null;
        }
        const contact=db.collection('demoAudience').doc(target);
        const event=root.collection('events').doc(hash(target));
        const [audience,prior]=await tx.getAll(contact,event);
        const client=audience.data() as Target|undefined;
        if (!client||!same(scope,client.scope)) throw new Forbidden();
        if (prior.exists) return {mode:'fixture',duplicate:true};
        const {subtotalMinor}=client;
        if (typeof promo.code!=='string'||!/^[A-Z0-9_-]{2,40}$/.test(promo.code)||
            !counter(campaign.starts)||campaign.starts>now || !Number.isFinite(Date.parse(promo.expiresAtIso)) ||
            Date.parse(promo.expiresAtIso)<=now || promo.active!==true || promo.currency!==scope.currency ||
            !counter(promo.usedCount)||!counter(promo.maxUses)||!['percent','fixed'].includes(promo.discountType)||
            !Number.isFinite(promo.discountValue)||promo.discountValue<=0||
            !Number.isFinite(promo.minOrderAmount)||promo.minOrderAmount<0||
            !counter(subtotalMinor)||subtotalMinor>1e11) return null;
        const quote=validateAndComputePromo(subtotalMinor/100,promo,scope.currency,new Date(now));
        const discountMinor=Math.round(quote.discountAmount*100);
        if (!quote.valid||!counter(discountMinor)||!discountMinor||discountMinor>=subtotalMinor) return null;
        const notice=prepareNotification(hash(key+'/'+target),scope,'demo-offer-v1');
        const {item,preview,remaining}=simulateNotification(notice,client.settings,actor,policy,now);
        const delivered=item.stage==='simulated';
        if (deferred) {
          const offer=hash(JSON.stringify([campaign.starts,promo.id,promo.code,promo.expiresAtIso,
            promo.discountType,promo.discountValue,promo.minOrderAmount,promo.maxUses,subtotalMinor,discountMinor]));
          if (!plan) {
            if (!delivered || now+1000>=Date.parse(promo.expiresAtIso)) return null;
            return {plan:{due:now+1000,version:policy.version,revision:work.modules.revision,scope,offer}};
          }
          if (plan.version!==policy.version || !same(plan.scope,scope)) throw new Forbidden();
          if (now<plan.due || now>plan.due+5000 || plan.revision!==work.modules.revision ||
              plan.offer!==offer || res.destroyed) return null;
        }
        if (delivered) tx.update(contact,{'settings.remaining':remaining});
        tx.update(root,{simulated:simulated+Number(delivered),suppressed:suppressed+Number(!delivered)});
        tx.create(event,{key:item.key,stage:item.stage,at:now,actor:hash(uid),moduleRevision:work.modules.revision,
          ...(plan?{due:plan.due}:{})});
        return {mode:'fixture',stage:item.stage,preview,...(delivered?{coupon:promo.code,subtotalMinor,discountMinor,totalMinor:subtotalMinor-discountMinor,currency:scope.currency}:{})};
      });
      let result=await execute();
      if (result && 'plan' in result && result.plan) {
        const plan=result.plan;
        if (waiting>=8) return void res.sendStatus(429);
        waiting++;
        try {
          // Never sleep inside a transaction. Check the original session again before committing.
          await clock.wait(Math.max(0,plan.due-clock.now()));
          if (res.destroyed) return;
          const token=req.get('Authorization')!.slice(7);
          const identity=await auth.verifyIdToken(token,true).catch(()=>null);
          if (!identity || identity.uid!==uid || !identity.email_verified) return void res.sendStatus(401);
          result=await execute(plan);
        } finally { waiting--; }
      }
      if (!result) res.sendStatus(409);
      else res.json(result);
    } catch (error) { res.sendStatus(error instanceof Forbidden?403:503); }
  });
  return router;
}
