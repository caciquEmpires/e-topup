import {Router,json,type ErrorRequestHandler} from 'express';
import {createHash} from 'node:crypto';
import {Forbidden,type Scope} from './access.ts';
import {modules,inspectModules,type State} from './extensions.ts';
import type {openMerchantStore} from './merchantStore.ts';

type Session={scope:Scope;store:ReturnType<typeof openMerchantStore>};
type Verify=(token:string)=>Promise<Session|undefined>;
// A stale screen must not change another scope with the same revision.
// This is a comparison token only. The verified session supplies the scope.
function view(scope:Scope,state:State){
  const {entity,market,region,currency}=scope;
  const context=createHash('sha256').update(JSON.stringify([entity,market,region,currency])).digest('hex');
  return {context,revision:state.revision,active:state.active};
}
export function merchantExtensionsRouter(verify:Verify){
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
    let session:Session|undefined;
    try{
      session=await verify(token);
      if(!session)return void res.sendStatus(401);
      const {scope,store}=session;
      const state=store.registry(scope);
      const result=view(scope,state);
      if(req.method==='GET')return void res.json(result);
      const {context,revision,id,enabled}=req.body??{};
      if(!req.is('application/json')||!Number.isSafeInteger(revision)||typeof context!=='string'||
        typeof id!=='string'||!modules.some(m=>m===id)||id==='core'||typeof enabled!=='boolean'||
        Object.keys(req.body).length!==4)return void res.sendStatus(400);
      if(context!==result.context||revision!==state.revision)return void res.sendStatus(409);
      const list=inspectModules(state);
      const target=list.find(m=>m.id===id)!;
      if(enabled?target.missing.length:list.some(m=>m.enabled&&m.requires.some(dep=>dep===id)))
        return void res.sendStatus(409);
      // The transaction checks the version, permissions and dependencies again.
      const next=store.change(scope,revision,target.id,enabled);
      res.json(view(scope,next));
    }catch(error){
      if(error instanceof Forbidden)return void res.sendStatus(403);
      res.sendStatus(error instanceof Error&&error.message==='Modification de module refusée'?409:503);
    }finally{session?.store.close();}
  });
  const invalid:ErrorRequestHandler=(e,_req,res,_next)=>{res.sendStatus(e.status===413?413:400);};
  router.use(invalid);
  return router;
}
