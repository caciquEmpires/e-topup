import {Router,json,type ErrorRequestHandler} from 'express';
import {Forbidden} from './access.ts';
import {SupplyConflict} from './merchantSupply.ts';
import type {merchantExtensionsRouter} from './merchantExtensionsRouter.ts';

type Verify=Parameters<typeof merchantExtensionsRouter>[0];
export function merchantIncidentRouter(verify:Verify){
  const router=Router();
  router.use((_req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    next();
  });
  router.use(json({limit:'1kb',inflate:false}));
  router.all('/',async(req,res)=>{
    const token=/^Bearer ([^\s,]{1,8192})$/.exec(req.get('authorization')??'')?.[1];
    if(!token)return void res.sendStatus(401);
    if(!['GET','POST'].includes(req.method))return void res.sendStatus(405);
    if(Object.keys(req.query).length)return void res.sendStatus(400);
    const write=req.method==='POST';
    const {id,action,context,version,generation}=req.body??{};
    if(write?(!req.is('application/json')||typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||
      !['claim','investigate','release'].includes(action)||typeof context!=='string'||!/^[a-f0-9]{64}$/.test(context)||
      !Number.isSafeInteger(generation)||generation<1||!Number.isSafeInteger(version)||version<0||
      Object.keys(req.body).length!==5):
      (req.get('transfer-encoding')||(req.get('content-length')??'0')!=='0'))return void res.sendStatus(400);
    let session:Awaited<ReturnType<Verify>>;
    try{
      session=await verify(token);
      if(!session)return void res.sendStatus(401);
      const view=session.store.reviewIncidents(session.scope,write?{id,action,context,version,generation}:undefined);
      if(typeof view.observedAt!=='number')return void res.json(view);
      const remaining=60000-(Date.now()-view.observedAt);
      if(remaining<=0||remaining>60000)return void res.json({stale:true,items:[]});
      res.json({...view,remaining});
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:error instanceof SupplyConflict?409:503);
    }finally{session?.store.close();}
  });
  const invalid:ErrorRequestHandler=(e,_req,res,_next)=>{res.sendStatus(e.status===413?413:400);};
  router.use(invalid);
  return router;
}
