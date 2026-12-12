import {appendAudit} from './demoAudit.ts';
import { effective } from './delegation.ts';
import { Router, json } from 'express';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { verifiedOperator } from '../orders/readOrders.ts';
import { type Policy, authorize, Forbidden } from './access.ts';
import { change, renderEdition, type Command, type Workspace } from './content.ts';
import { inspectModules } from './extensions.ts';

export function contentRouter(auth:Auth,db:Firestore,assets:ReadonlySet<string>) {
  const router=Router();
  const root=db.collection('demoContent').doc('studio');
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(verifiedOperator(auth));
  router.use(json({limit:'40kb'}));
  router.route('/').get(async (req,res)=>{
    const {lang='fr',view='preview'}=req.query;
    if ((lang!=='fr' && lang!=='es') || (view!=='preview' && view!=='release' && view!=='modules' && view!=='draft')) {
      res.sendStatus(400); return;
    }
    const uid=res.locals.uid;
    try {
      const result=await db.runTransaction(async tx=>{
        const [grant,doc]=await tx.getAll(db.collection('demoContentPolicies').doc(uid),root);
        const policy=await effective(db,tx,grant.data() as Policy|undefined,Date.now(),res.locals.authTime);
        const work=doc.data() as Workspace;
        if (!policy) throw new Forbidden();
        authorize(policy,{uid,version:policy.version},view==='modules'?'extensions.manage':
          view==='release'?'cms.publish':'cms.edit',work.scope,Date.now());
        const data=view==='modules'?inspectModules(work.modules):view==='draft'?
          {draft:work.draft,assets:[...assets],versions:work.versions.map(x=>x.revision),published:work.published}:
          renderEdition(work,lang,view==='preview',assets);
        return {generation:work.generation,data};
      },{readOnly:true});
      res.json(result);
    } catch(e) {res.sendStatus(e instanceof Forbidden?403:503);}
  }).post(async (req,res)=>{
    const uid=res.locals.uid;
    const {generation,command}=req.body??{};
    if (!Number.isSafeInteger(generation) || !['save','restore','toggle','publish'].includes(command?.action)) {
      res.sendStatus(400); return;
    }
    try {
      const result=await db.runTransaction(async tx=>{
        const [grant,doc]=await tx.getAll(db.collection('demoContentPolicies').doc(uid),root);
        const policy=await effective(db,tx,grant.data() as Policy|undefined,Date.now(),res.locals.authTime);
        if (!policy) throw new Forbidden();
        const current=doc.data() as Workspace;
        const now=Date.now();
        let next:Workspace;
        try { next=change(current,generation,command,{uid,version:policy.version},policy,now,assets); }
        catch (e) { if (e instanceof Forbidden) throw e; return null; }
        if (current!==next) {
          appendAudit(db,tx,current.scope,`cms.${(command as Command).action}`,uid,'studio',next.generation);
          tx.set(root,next);
          tx.create(root.collection('audit').doc(String(next.generation)),{
            generation:next.generation,action:command.action,at:now,revision:next.draft.revision,actor:uid
          });
        }
        return {generation:next.generation,revision:next.draft.revision,published:next.published};
      });
      if (!result) res.sendStatus(409);
      else res.json(result);
    } catch(e) {res.sendStatus(e instanceof Forbidden?403:503);}
  });
  return router;
}
