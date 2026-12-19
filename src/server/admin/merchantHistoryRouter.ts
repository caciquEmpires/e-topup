import {Router} from 'express';
import {randomBytes} from 'node:crypto';
import {Forbidden} from './access.ts';
import {eventKind} from './merchantEvents.ts';
import type {merchantExtensionsRouter} from './merchantExtensionsRouter.ts';

type Verify=Parameters<typeof merchantExtensionsRouter>[0];
// Private host only. Use a dedicated key and the same journal ID only for
// instances reading the same authoritative event stream.
export type HistoryOptions=Readonly<{key:Buffer;journal:string}>;
export function merchantHistoryRouter(verify:Verify,options?:HistoryOptions){
  const router=Router();
  if(options!==undefined&&(!options||!Buffer.isBuffer(options.key)||options.key.length!==32||
      typeof options.journal!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(options.journal)))
    throw Error('Configuration du journal invalide');
  const secret=options?Buffer.from(options.key):randomBytes(32);
  const journal=options?.journal;
  router.all('/',async(req,res)=>{
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    if(req.method!=='GET')return void res.sendStatus(405);
    const token=/^Bearer ([^\s,]{1,8192})$/.exec(req.get('authorization')??'')?.[1];
    if(!token)return void res.sendStatus(401);
    const {action,cursor}=req.query;
    if(req.get('transfer-encoding')||(req.get('content-length')??'0')!=='0'||
      Object.keys(req.query).some(k=>k!=='action'&&k!=='cursor')||
      (action!==undefined&&!eventKind(action))||
      (cursor!==undefined&&(typeof cursor!=='string'||!cursor.length||cursor.length>200)))
      return void res.sendStatus(400);
    let session:Awaited<ReturnType<Verify>>;
    try{
      session=await verify(token);
      if(!session)return void res.sendStatus(401);
      const page=session.store.eventPage(session.scope,secret,action,cursor,journal);
      if(!page)return void res.sendStatus(409);
      res.json(page);
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:503);
    }finally{session?.store.close();}
  });
  return router;
}
