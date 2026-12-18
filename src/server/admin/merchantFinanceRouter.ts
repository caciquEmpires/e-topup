import {Router,type Request,type Response} from 'express';
import {Forbidden,type Scope} from './access.ts';
import {IncompleteReport} from './merchantFinance.ts';
import type {openMerchantStore} from './merchantStore.ts';

// Each verified session owns a store. No HTTP input can select a source or scope.
type Session={scope:Scope;store:ReturnType<typeof openMerchantStore>};
export function merchantFinanceRouter(verify:(token:string)=>Promise<Session|undefined>){
  const router=Router();
  router.use((_req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    next();
  });
  async function run(req:Request,res:Response,format:'json'|'csv'){
    const token=/^Bearer ([^\s,]{1,8192})$/.exec(req.get('authorization')??'')?.[1];
    if(!token){res.sendStatus(401);return;}
    if(Object.keys(req.query).length||req.get('transfer-encoding')||
       (req.get('content-length')??'0')!=='0'){res.sendStatus(400);return;}
    let session:Session|undefined;
    try{
      session=await verify(token);
      if(!session){res.sendStatus(401);return;}
      const report=await session.store.financeReport(session.scope,format);
      if('csv' in report){
        res.attachment('rapprochement-'+session.scope.currency+'.csv').type('text/csv')
          .set('X-Report-As-Of',report.asOf).send(report.csv);
      }else res.json(report);
    }catch(error){
      res.sendStatus(error instanceof Forbidden?403:error instanceof IncompleteReport?409:503);
    }finally{session?.store.close();}
  }
  router.get('/wallets',(req,res)=>run(req,res,'json'));
  router.post('/wallets/export',(req,res)=>run(req,res,'csv'));
  return router;
}
