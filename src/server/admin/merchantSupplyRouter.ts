import {Router,json,type ErrorRequestHandler} from 'express';
import {Forbidden} from './access.ts';
import {SupplyConflict} from './merchantSupply.ts';
import type {merchantExtensionsRouter} from './merchantExtensionsRouter.ts';

type Verify=Parameters<typeof merchantExtensionsRouter>[0];
export function merchantSupplyRouter(verify:Verify){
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
    const {generation,context}=req.body??{};
    if(write?(!req.is('application/json')||!Number.isSafeInteger(generation)||generation<0||
       typeof context!=='string'||!/^[a-f0-9]{64}$/.test(context)||Object.keys(req.body).length!==2):
       (req.get('transfer-encoding')||(req.get('content-length')??'0')!=='0'))return void res.sendStatus(400);
    let session:Awaited<ReturnType<Verify>>;
    try{
      session=await verify(token);
      if(!session)return void res.sendStatus(401);
      const {scope,store}=session;
      let view=store.monitorSupply(scope);
      if(write){
        if(!view.canSync)throw new Forbidden();
        if(!view.stale||generation!==view.generation||context!==view.context)throw new SupplyConflict();
        await store.syncSupply(scope,generation,context);
        view=store.monitorSupply(scope);
        if(view.context!==context||view.stale||view.generation!==generation+1)throw new SupplyConflict();
      }
      const summary={generation:view.generation,context:view.context,canSync:view.canSync,stale:view.stale};
      if(view.stale)return void res.json(summary);
      const {observedAt,health,incidents}=view;
      const remaining=60000-(Date.now()-observedAt);
      if(remaining<=0||remaining>60000)throw new SupplyConflict();
      // Expose operational status only, never the catalog, references or provider errors.
      const rows=health.map(({id,state,pages})=>{
        if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error();
        const alert=incidents.alerts.find(a=>a.id===id);
        return {id,state,pages,failures:alert?.failures??0,recovered:incidents.recovered.includes(id)};
      });
      res.json({...summary,remaining,rows});
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:error instanceof SupplyConflict?409:503);
    }finally{session?.store.close();}
  });
  const invalid:ErrorRequestHandler=(error,_req,res,_next)=>{res.sendStatus(error.status===413?413:400);};
  router.use(invalid);
  return router;
}
