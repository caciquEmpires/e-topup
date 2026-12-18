// Isolated UI -> in-memory Express -> synthetic extraction -> manual draft.
import './loopback-only.cjs';
import './http-memory.cjs';
import express from 'express';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createVerifiedAdmin} from '../../src/server/verifiedAdmin.ts';
import {mountSupplierScan} from '../../src/server/supplierScan.ts';

const {chromium}=await import(pathToFileURL(process.env.ETOPUP_PLAYWRIGHT_MODULE).href);
const bundle=await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    import {SupplierScanModal} from './src/components/SupplierScanModal';
    import {applySupplierScan} from './src/utils/scanForm.ts';
    function Demo(){
      const [open,setOpen]=useState(true);
      return <><button onClick={()=>setOpen(true)}>Ouvrir</button>
        <SupplierScanModal isOpen={open} onClose={()=>setOpen(false)}
          onApplyToForm={(scan,manual)=>window.draft=applySupplierScan({
            saleCurrency:'USD',note:'',paymentStatus:'PAYÉ',giftCardCode:'previous',
            receiptOptions:{showGiftCardCode:true}
          },scan,manual,[],[])}/></>;
    }
    createRoot(document.querySelector('main')).render(<Demo/>);`},
  jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'synthetic-session',setup(b){
    b.onResolve({filter:/^\.\.\/firebase$/},()=>({path:'identity',namespace:'fixture'}));
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({
      contents:"export const auth={currentUser:{getIdToken:async()=>'fixture'}}"
    }));
  }}]
});
const app=express();
let calls=0;
const started=Promise.withResolvers(),release=Promise.withResolvers();
const email='demo@example.test';
mountSupplierScan(app,createVerifiedAdmin(async token=>{
  assert.equal(token,'fixture');
  return {uid:'demo',email,email_verified:true};
},[email]),async (_data,mime)=>{
  assert.equal(mime,'image/png');
  if(++calls===1){
    started.resolve();
    await release.promise;
    return JSON.stringify({brand:'obsolete',giftCardCode:'obsolete'});
  }
  return JSON.stringify({brand:'Demo',productName:'Demo One',supplierPurchasePrice:5,quantity:1});
});
const server=app.listen(0,'127.0.0.1',()=>{});
const browser=await chromium.launch({executablePath:process.env.ETOPUP_CHROME_PATH,args:['--disable-background-networking']});
try {
  const page=await browser.newPage({serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  const origin='https://scan.example.test';
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin){errors.push('external');return route.abort();}
    if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<main></main><script src="/app.js"></script>'});
    if(url.pathname==='/app.js') return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text});
    if(url.pathname!=='/api/scan-supplier-screenshot') return route.abort();
    const res=await fetch('http://127.0.0.1:'+server.address().port+url.pathname,{
      method:req.method(),headers:{authorization:req.headers().authorization,'content-type':'application/json'},body:req.postData()
    });
    await route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
  });
  await page.goto(origin);
  const btn=name=>page.getByRole('button',{name,exact:true});
  const upload=async()=>{
    const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.locator('input[type=file]').setInputFiles({name:'demo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await btn("Lancer l'extraction automatique").click();
  };
  await upload();
  await Promise.race([started.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('No scan')),5000).unref())]);
  await btn('Annuler').click();
  await btn('Ouvrir').click();
  await upload();
  await btn('Corriger manuellement').waitFor();
  release.resolve();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.evaluate(()=>window.draft),undefined);
  await btn('Corriger manuellement').click();
  const draft=await page.evaluate(()=>window.draft);
  assert.equal(draft.brand,'Demo');
  assert.equal(draft.paymentStatus,'EN ATTENTE');
  assert.equal(draft.giftCardCode,'');
  assert.equal(draft.isManualProduct,true);
  await btn('Ouvrir').click();
  await upload();
  await btn('Confirmer les données').click();
  assert.equal(await page.evaluate(()=>window.draft.productName),'Demo One');
  assert.equal(calls,3);
  assert.deepEqual(errors,[]);
  console.log('PASS OCR cancellation, fresh capture, manual review and pending draft');
} finally {release.resolve();server.close(()=>{});await browser.close();}
