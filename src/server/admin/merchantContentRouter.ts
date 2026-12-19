import {createHash} from 'node:crypto';
import {Router,json,type Request,type Response,type ErrorRequestHandler} from 'express';
import type {openMerchantStore} from './merchantStore.ts';
import {ContentConflict} from './merchantContent.ts';
import {Forbidden,type Scope} from './access.ts';
import {inspectModules} from './extensions.ts';

// The host must verify the token and open a request-specific store bound to
// that identity. No request-supplied policy, database name, assets or scope.
type Session={scope:Scope;store:ReturnType<typeof openMerchantStore>};
type Verify=(token:string)=>Promise<Session|undefined>;
export function merchantContentRouter(verify:Verify){
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  router.use(json({limit:'40kb',inflate:false}));
  async function handle(req:Request,res:Response){
    const token=/^Bearer ([^\s,]{1,8192})$/.exec(req.get('authorization')??'')?.[1];
    if(!token){res.sendStatus(401);return;}
    let session:Session|undefined;
    try{
      session=await verify(token);
      if(!session){res.sendStatus(401);return;}
      const {scope,store}=session;
      const context=createHash('sha256').update(JSON.stringify([
        scope.entity,scope.market,scope.region,scope.currency
      ])).digest('hex');
      if(req.method==='GET'||req.method==='HEAD'){
        const {view='preview',lang='fr'}=req.query;
        if(Object.keys(req.query).some(k=>!['view','lang'].includes(k))||
          (lang!=='fr'&&lang!=='es')){res.sendStatus(400);return;}
        if(view==='modules'){
          const state=store.registry(scope);
          res.json({registryRevision:state.revision,data:inspectModules(state)});
        }else if(view==='draft'||view==='preview'||view==='release'){
          res.json({...store.contentView(scope,view,lang),context});
        }else res.sendStatus(400);
        return;
      }
      const {generation,registryRevision,command}=req.body??{};
      if(!Number.isSafeInteger(registryRevision)||!Number.isSafeInteger(generation)||
        !['save','restore','publish'].includes(command?.action)||
        Object.keys(req.body).some(k=>!['context','generation','registryRevision','command'].includes(k))||
        Object.keys(req.query).length){res.sendStatus(400);return;}
      if(req.body.context!==context){res.sendStatus(409);return;}
      res.json(store.changeContent(scope,generation,registryRevision,command));
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:error instanceof ContentConflict?409:503);
    }finally{session?.store.close();}
  }
  router.route('/').get(handle).post(handle);
  const invalid:ErrorRequestHandler=(error,_req,res,_next)=>{res.sendStatus(error.status===413?413:400);};
  router.use(invalid);
  return router;
}
