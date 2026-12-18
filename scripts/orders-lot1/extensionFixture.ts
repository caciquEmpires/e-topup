import express from 'express';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openMerchantStore} from '../../src/server/admin/merchantStore.ts';
import {merchantRouter} from '../../src/server/admin/merchantRouter.ts';
import {assets,contentPolicy,demoScope} from './demo-content.ts';

export async function extensionFixture(){
  const dir=mkdtempSync(join(tmpdir(),'private-modules-'));
  const file=join(dir,'store.sqlite');
  const policy=contentPolicy('demo-operator');
  const scope={...demoScope};
  const open=()=>openMerchantStore(file,{
    media:()=>assets,
    current:()=>({actor:{uid:policy.uid,version:policy.version},policy}),
    snapshot:()=>{throw Error('source disabled');}
  });
  const app=express();
  app.use('/api/admin',merchantRouter(async token=>token===policy.uid?{scope,store:open()}:undefined));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error('loopback unavailable');
  return {origin:'http://127.0.0.1:'+address.port,policy,scope,open,
    close:()=>{server.close();rmSync(dir,{recursive:true,force:true});}};
}
