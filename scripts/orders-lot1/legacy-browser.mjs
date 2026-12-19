import {checkInstallation} from './install-browser.mjs';
// The portal, merchant components and Express session middleware run unchanged.
// Auth identities and persistence are synthetic. No provider transport is available.
import './loopback-only.cjs';
import {mountStudio,checkStudio} from './studio-browser.mjs';
import express from 'express';
import {once} from 'node:events';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createVerifiedAdmin,mountAdminSession} from '../../src/server/verifiedAdmin.ts';

const {chromium}=await import(pathToFileURL(resolve(process.env.ETOPUP_PLAYWRIGHT_MODULE)).href);
const email='demo@example.test';
const services=`
  import {DEFAULT_STORE_SETTINGS,buildFallbackPublicCatalog} from './src/data/clientDefaults';
  export const auth={get currentUser(){return window.user}}, db={},OperationType={};
  function invoke(name,args){
    if(name==='loadPublicStorefrontCached')window.catalogReads=(window.catalogReads||0)+1;
    const callback=args.find(x=>typeof x==='function');
    if(name==='subscribeStoreSettings')callback(DEFAULT_STORE_SETTINGS,true);
    else if(name.startsWith('subscribe'))callback(name==='subscribeClientProfile'?null:[]);
    else if(name==='signOutUser')return window.identity(null);
    else if(name==='isFirestoreQuotaError')return false;
    else if(name==='fetchStripeReturnStatus'){
      if(window.refreshed)return Promise.resolve({verificationStatus:'PENDING_ADMIN_VERIFICATION',internalRef:'ETP-INV-DEMO'});
      window.refreshed=true;
      return Promise.resolve({verificationStatus:'UNAVAILABLE',internalRef:null,sessionId:null});
    }
    else if(name==='fetchStripePublicStatus')return Promise.resolve({enabled:false,configured:false});
    else if(name==='fetchHexzStatus')return Promise.resolve(null);
    else if(name==='fetchAdminHexzCatalogOnce')return Promise.resolve([]);
    else if(name==='loadClientHomeShowcaseCached')return Promise.resolve({items:buildFallbackPublicCatalog().slice(0,6),fromCache:false});
    else if(name==='loadPublicStorefrontCached')return Promise.resolve({catalog:[],platforms:[],depositMethods:[],fromCache:false});
    else if(name==='loadPlatformOffersCached')return Promise.resolve({items:[],hasMore:false,fromCache:true});
    else if(name==='loadPublicPlatformsCached')return Promise.resolve({platforms:[],fromCache:false});
    else if(name==='loadDepositMethodsCached')return Promise.resolve({depositMethods:[],fromCache:false});
    else if(['ensureUserProfile','ensureClientProfileAndWallets'].includes(name))return Promise.resolve();
    else throw Error('Unexpected operation '+name);
    return ()=>{};
  }
`;
const identity=`
  const listeners=new Set();
  window.identity=async (token,uid='demo')=>{
    const user=token?{uid,email:token==='other'?'other@example.test':'demo@example.test',emailVerified:token!=='unverified',displayName:'Démo',getIdToken:async()=>token}:null;
    window.user=user;
    for(const fn of [...listeners])fn(user);
  };
  export const onIdTokenChanged=(_,fn)=>{
    listeners.add(fn);queueMicrotask(()=>{if(listeners.has(fn))fn(window.user??null)});
    return ()=>listeners.delete(fn);
  };
  export const onAuthStateChanged=onIdTokenChanged;
  export class GoogleAuthProvider{}
  export class EmailAuthProvider{}
  export const reauthenticateWithPopup=()=>{throw Error('No external login')};
`;
const fake={
  'firebase/auth':identity,
  'firebase/firestore':`export const collection=()=>[],query=()=>[],where=()=>[],sum=()=>0,Timestamp={fromMillis:x=>x},
    getCountFromServer=async()=>({data:()=>({count:0})}),getAggregateFromServer=async()=>({data:()=>({balance:0})}),
    doc=()=>{},serverTimestamp=()=>{},updateDoc=()=>{throw Error('No writes')};`
};
const bundle=await build({entryPoints:['src/main.tsx'],bundle:true,jsx:'automatic',write:false,outdir:'legacy-test',
  define:{'process.env.NODE_ENV':'"production"','import.meta.env.DEV':'false','import.meta.env.PROD':'true','import.meta.env':'{}'},
  plugins:[{name:'isolated',setup(b){
    b.onResolve({filter:/^firebase\/(auth|firestore)$/},args=>({path:args.path,namespace:'double'}));
    b.onLoad({filter:/.*/,namespace:'double'},args=>({contents:fake[args.path]}));
    b.onLoad({filter:/\/(firebase|clientFirestore|hexzClient)\.ts$/},args=>{
      const names=[...readFileSync(args.path,'utf8').matchAll(/^export (?:async )?function (\w+)/gm)].map(m=>m[1]);
      if(args.path.endsWith('/firebase.ts'))names.push('isFirestoreQuotaError');
      return {contents:services+names.map(name=>'export const '+name+'=(...args)=>invoke("'+name+'",args);').join('\n'),resolveDir:process.cwd()};
    });
    b.onLoad({filter:/\/ordersDemo\.ts$/},()=>({contents:"export const ordersDemo=new URLSearchParams(location.search).has('studio');"}));
    b.onLoad({filter:/\/accessControl\.ts$/},args=>({loader:'ts',
      contents:readFileSync(args.path,'utf8').replace(/^export const AUTHORIZED_ADMIN_EMAILS = .*$/m,
        'export const AUTHORIZED_ADMIN_EMAILS = ["'+email+'"] as const;')}));
    b.onLoad({filter:/\.css$/},()=>({contents:'',loader:'css'}));
  }}]});
const css=readdirSync('dist/assets').filter(name=>name.endsWith('.css')).sort().reverse()
  .map(name=>readFileSync('dist/assets/'+name,'utf8')).join('\n');
const app=express();
mountStudio(app);
mountAdminSession(app,createVerifiedAdmin(async token=>{
  if(token==='expired')throw Error('expired');
  return {uid:'demo',email:token==='other'?'other@example.test':email,email_verified:token!=='unverified'};
},[email]));
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const browser=await chromium.launch({executablePath:process.env.ETOPUP_CHROME_PATH,args:['--disable-background-networking','--no-proxy-server']});
try{
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000}});
  const page=await context.newPage();
  const origin='https://legacy.example.test',errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message.slice(0,130))});
  page.setDefaultTimeout(5000);
  let pending=Promise.withResolvers();
  const respond=async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/admin'||url.pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link href="/app.css" rel="stylesheet"><div id="root"></div><script src="/app.js"></script>'});
    if(url.pathname==='/favicon.ico')return route.fulfill({path:'public/favicon.ico'});
    if(url.pathname==='/app.js')return route.fulfill({contentType:'application/javascript',body:Buffer.from(bundle.outputFiles.find(x=>x.path.endsWith('.js')).contents)});
    if(url.pathname==='/app.css')return route.fulfill({contentType:'text/css',body:css});
    if(/^\/assets\/aistudio\/[\w.-]+\.png$/.test(url.pathname))return route.fulfill({path:'public'+url.pathname});
    if(url.pathname==='/api/admin/studio'){
      const response=await fetch('http://127.0.0.1:'+server.address().port+url.pathname+url.search,
        {method:request.method(),body:request.postData()??undefined,
          headers:{authorization:request.headers().authorization,'content-type':'application/json'}});
      assert.equal(response.headers.get('cache-control'),'no-store');
      return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
    }
    if(url.pathname!=='/api/admin/session')return route.abort();
    const response=await fetch('http://127.0.0.1:'+server.address().port+url.pathname,
      {headers:{authorization:request.headers().authorization}});
    assert.equal(response.headers.get('cache-control'),'no-store');
    if(request.headers().authorization==="Bearer pause")await pending.promise;
    return route.fulfill({status:response.status,headers:{'cache-control':'no-store'}});
  };
  await page.context().route('**/*',respond);
  await checkInstallation(browser,origin,respond);
  const sign=(token,uid)=>page.evaluate(([token,uid])=>window.identity(token,uid),[token,uid]);
  const client=await page.context().newPage();
  client.setDefaultTimeout(5000);
  client.on('pageerror',e=>errors.push(e.message));
  await client.goto(origin+'/');
  await checkStudio(client,origin,token=>client.evaluate(token=>window.identity(token),token));
  await client.close();
  await page.goto(origin+'/admin#order');
  await page.getByRole('button',{name:'Connexion avec Google'}).waitFor();
  await sign('accepted');
  const draft=page.getByPlaceholder('Ex. Jean Marc');
  const nav=id=>page.locator('#admin-navigation a[href="#'+id+'"]').first().click();
  const dialog=page.getByRole('dialog');
  const tool=async id=>{
    await page.keyboard.press('Control+k');
    await dialog.locator('a[href="#'+id+'"]').click();
  };
  const hidden=page.locator('#admin-layout[hidden]');
  const login=page.getByRole('button',{name:'Connexion avec Google'});
  await draft.fill('Brouillon Démo');
  await nav('dashboard');
  await draft.waitFor({state:'hidden'});
  await nav('order');
  assert.equal(await draft.inputValue(),'Brouillon Démo');
  await page.keyboard.press('Control+k');
  await dialog.waitFor();
  await sign('pause');
  await hidden.waitFor({state:'attached'});
  assert.equal(await dialog.isVisible(),false);
  assert.equal(await draft.isVisible(),false);
  pending.resolve();
  await draft.waitFor();
  assert.equal(await draft.inputValue(),'Brouillon Démo');
  pending=Promise.withResolvers();
  await sign('pause');
  await hidden.waitFor({state:'attached'});
  await sign('expired');
  await page.getByRole('alert').waitFor();
  pending.resolve();
  for(const token of ['other','unverified']){
    await sign(null);
    await login.waitFor();
    await sign(token);
    await page.getByText('Accès réservé au compte marchand vérifié.').waitFor();
    assert.equal(await page.locator('#admin-layout').count(),0);
  }
  await sign('accepted');
  await draft.waitFor();
  assert.equal(await draft.inputValue(),'');
  const area=page.locator('.legacy-workspace');
  const screens={
    order:'Informations client',history:'Aucune commande enregistrée',
    catalog:'Catalogue fournisseur',giftcards:'E-Wallet cartes cadeaux',
    settings:'Paramètres',deposits:'Dépôts Clients',clients:'Clients (',marketing:'Codes Promo',storefront:'Catalogue Public ('
  };
  for(const theme of ['light','dark']){
    if(theme==='dark'){
      await page.getByRole('button',{name:'Basculer le thème'}).click();
      await page.reload();
      await login.waitFor();
      await sign('accepted');
      await area.waitFor();
    }
    await page.locator('.admin-center[data-theme="'+theme+'"]').waitFor();
    if(theme==='light'){
      const reads=()=>page.evaluate(()=>window.catalogReads||0);
      const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      assert.equal(await reads(),0);
      for(const count of [1,2]){
        await nav('clients');
        await area.locator('button[aria-pressed=true]').filter({hasText:screens.clients}).waitFor();
        await page.waitForFunction(n=>window.catalogReads>=n,count);
        await settle();
        assert.equal(await reads(),count,'one catalog load on entry');
        await nav('order');
        await draft.waitFor();
        await settle();
        assert.equal(await reads(),count,'no catalog load on exit');
      }
      console.log('OK storefront loads on clients/order/clients/order: 1/1/2/2');
    }
    for(const [id,label] of Object.entries(screens)){
      if(['giftcards','deposits'].includes(id))await tool(id);
      else await nav(id);
      await page.waitForURL('**/admin#'+id);
      if(['clients','marketing','deposits','storefront','settings'].includes(id))
        await area.locator('button[aria-pressed=true]').filter({hasText:label}).waitFor();
      else await area.getByText(label).first().waitFor();
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:900});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,id+' '+theme+' '+width);
        if(process.env.ETOPUP_CAPTURE_DIR&&[390,1440].includes(width))
          await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,theme+'-'+id+'-'+width+'.png')});
      }
    }
  }
  await page.getByRole('button',{name:'Déconnexion',exact:true}).click();
  await login.waitFor();
  assert.equal(await area.count(),0);
  for(const id of ['order','history','catalog','ewallet','storefront']){
    await page.goto(origin+'/?admin=1&admin_view='+id);
    await sign('accepted');
    await page.getByText(screens[id==='ewallet'?'giftcards':id]).first().waitFor();
  }
  const checkWidth=async width=>{
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  };
  await page.setViewportSize({width:320,height:850});
  await page.goto(origin+'/?mode=client&stripe_checkout=success&flow=guest_product&tx_ref=UNTRUSTED&session_id=cs_test_demo');
  const banner=page.getByTestId('stripe-checkout-return-banner');
  await banner.getByText('Statut du paiement indisponible').waitFor();
  assert.doesNotMatch(await banner.innerText(),/UNTRUSTED|TEST|Session Stripe enregistrée/);
  assert.doesNotMatch(page.url(),/tx_ref|session_id/);
  await checkWidth(320);
  await banner.getByRole('button',{name:'Actualiser le statut'}).click();
  await banner.getByText('ETP-INV-DEMO').waitFor();
  await checkWidth(320);
  await banner.getByRole('button',{name:'Fermer'}).click();
  await banner.waitFor({state:'detached'});
  console.log('OK guest return, unavailable, refresh and dismiss at 320 px');
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:850});
    await page.goto(origin+'/?admin=1&admin_view=history');
    await sign('other');
    await page.getByText(/Accès administrateur réservé/).waitFor();
    assert.equal(await draft.count(),0);
    assert.equal(await page.getByText(screens.history).count(),0);
    await page.goto(origin+'/?mode=client');
    const explore=page.getByText('Explorer GIFT CARDS',{exact:true});
    await explore.waitFor();
    await checkWidth(width);
    await explore.click();
    const offers=page.getByText('Voir les offres',{exact:true}).first();
    await offers.waitFor();
    await checkWidth(width);
    await offers.click();
    const product=page.getByText('Acheter maintenant',{exact:true}).first();
    await product.waitFor();
    await checkWidth(width);
    // Opens the product form only. Never submit or redirect to a provider.
    await product.click();
    await page.getByText('Achat rapide invité (sans compte)').waitFor();
    await page.getByText(/Paiement Stripe indisponible/).waitFor();
    await checkWidth(width);
    assert.ok(await page.getByRole('button',{name:/Prix non confirmé/}).isDisabled());
    await page.goto(origin+'/admin#history');
    await login.waitFor();
    await sign('accepted');
    await area.getByText(screens.history).waitFor();
    await checkWidth(width);
    await area.getByRole('button',{name:'Nouvelle commande',exact:true}).click();
    await draft.fill('Exemple');
    await checkWidth(width);
    await page.getByRole('button',{name:'Déconnexion',exact:true}).click();
    await login.waitFor();
    assert.equal(await draft.count(),0);
  }
  console.log('OK client and merchant journeys at 320/390/768/1024/1440 px');
  assert.deepEqual(errors,[]);
  console.log('OK 9 modules × 2 themes × 4 widths, 5 historical links, renewal, denial, logout');
}finally{await browser.close();server.close();}
