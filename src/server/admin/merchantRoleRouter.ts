import {randomBytes} from 'node:crypto';
import {Router,json,type ErrorRequestHandler} from 'express';
import {encodePageCursor,decodePageCursor} from '../pageCursor.ts';
import {Forbidden} from './access.ts';
import {RoleConflict} from './merchantRoles.ts';
import type {merchantExtensionsRouter} from './merchantExtensionsRouter.ts';

type Verify=Parameters<typeof merchantExtensionsRouter>[0];

// Share only among private hosts backed by the same directory and delegation store.
export type RoleOptions=Readonly<{key:Buffer;registry:string}>;

// Private, two-step role changes. Neither the scope nor an absolute expiry is accepted from HTTP.
export function merchantRoleRouter(verify:Verify,options?:RoleOptions){
  if(options!==undefined&&(!options||!Buffer.isBuffer(options.key)||options.key.length!==32||
      typeof options.registry!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(options.registry)))
    throw Error('Configuration des rôles invalide');
  const router=Router(),key=options?Buffer.from(options.key):randomBytes(32);
  const registry=options?.registry;
  router.use((_req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    next();
  });
  router.use(json({limit:'1kb',inflate:false}));
  router.post('/:step',async(req,res)=>{
    const token=/^Bearer ([^\s,]{1,8192})$/.exec(req.get('authorization')??'')?.[1];
    if(!token)return void res.sendStatus(401);
    const step=req.params.step;
    const {uid,role,minutes,confirmation}=req.body??{};
    if(!['review','confirm'].includes(step)||Object.keys(req.query).length||!req.is('application/json')||
      typeof uid!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)||
      !['editor','reviewer','analyst'].includes(role)||![0,15,30,60].includes(minutes)||
      (step==='review'?Object.keys(req.body).length!==3:
        Object.keys(req.body).length!==4||typeof confirmation!=='string'||confirmation.length>200))
      return void res.sendStatus(400);
    let session:Awaited<ReturnType<Verify>>;
    try{
      session=await verify(token);
      if(!session)return void res.sendStatus(401);
      const {scope,store}=session;
      const {binding,revision,expires,now}=store.reviewRole(uid,role,scope,minutes!==0);
      // Expiry stops access but cannot by itself release an assigned incident.
      // A manager must explicitly revoke the old reviewer delegation first.
      const expiredReviewer=minutes===0&&role==='reviewer'&&revision>0&&expires>0&&expires<=now;
      const eligible=minutes!==0||expires>now||expiredReviewer;
      const context=JSON.stringify(['role-review-v2',registry,binding,minutes,expires,expiredReviewer]);
      if(step==='review'){
        return void res.json({revision,expires,expiredReviewer,until:minutes?now+minutes*60000:null,
          confirmation:eligible?encodePageCursor(String(now),context,key):null});
      }
      const issued=Number(decodePageCursor(confirmation,context,key));
      if(!Number.isSafeInteger(issued)||issued<=0||issued>now||now-issued>=120000||
        !eligible)throw new RoleConflict();
      const until=minutes?issued+minutes*60000:null;
      const result=store.changeRole(uid,role,revision,until,{scope,binding});
      res.json(result);
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:error instanceof RoleConflict?409:503);
    }finally{session?.store.close();}
  });
  const invalid:ErrorRequestHandler=(e,_req,res,_next)=>{res.sendStatus(e.status===413?413:400);};
  router.use(invalid);
  return router;
}
