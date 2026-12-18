// Local TLS and real browser cookie handling. No remote session, account or provider.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { createStripeApiRouter } from '../../src/server/stripeRouter.ts';

const { chromium } = await import(pathToFileURL(resolve(process.env.ETOPUP_PLAYWRIGHT_MODULE)).href);
const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', '-', '-out', '-'],
  {stdio:['ignore','pipe','ignore']});
const app = express();
const server = createServer({key:pem,cert:pem},app);
pem.fill(0);
const sessions = new Map();
let reads = 0;
let origin;
const statusPath = '/api/stripe/return-status';
const wrongPath = [];
app.use((req,res,next)=>{
  if (req.headers.cookie && req.path !== statusPath) wrongPath.push(req.path);
  next();
});
app.get('/',(_req,res)=>res.type('html').send('<!doctype html><title>Retour local</title>'));
app.use(express.json());
const deny = (_req,res)=>res.sendStatus(403);
app.use('/api',createStripeApiRouter({
  requireVerifiedAdmin:deny, requireVerifiedUser:deny,
  getEnv:()=>({stripeMode:'test',secretKey:'sk_test_mock_123456',appUrl:origin}),
  txStore:{
    getPublicCatalogItem:async()=>({id:'demo',category:'gift_cards',productName:'Demo',brand:'Demo',
      region:'Demo',published:true,inStock:true,priceUsd:10,requiresTarget:false,targetFields:[]}),
    getPublicStoreSettings:async()=>({activeCurrencies:['USD']}),
    getPublicStripeConfig:async()=>({active:true,minUsd:1,maxUsd:100}),
  },
  stripeClientFactory:()=>({checkout:{sessions:{
    create:async input=>{
      const id='cs_test_local'+sessions.size;
      const session={id,metadata:input.metadata,livemode:false,payment_status:'paid',status:'complete',
        currency:'usd',amount_total:1000};
      sessions.set(id,{session,success:input.success_url,cancel:input.cancel_url});
      return session;
    },
    retrieve:async id=>{reads++;return sessions.get(id).session;},
  }}}),
}));

let browser;
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin='https://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.ETOPUP_CHROME_PATH,
    args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function openPage(){
    const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin
      ? route.continue() : route.abort());
    const page=await context.newPage();
    await page.goto(origin);
    return page;
  }
  const buyer=await openPage(), stranger=await openPage();
  async function start(key){
    const result=await buyer.evaluate(async idempotencyKey=>{
      const response=await fetch('/api/stripe/guest/checkout-session',{method:'POST',
        headers:{'content-type':'application/json'},body:JSON.stringify({idempotencyKey,
          guestEmail:'demo@example.test',catalogItemId:'demo',quantity:1,saleCurrency:'USD',paymentMethodChoice:'card'})});
      return {status:response.status,body:await response.json()};
    },key);
    assert.equal(result.status,201);
    const id=result.body.sessionId;
    const {success,cancel}=sessions.get(id);
    for(const url of [success,cancel]){
      assert.equal(new URL(url).origin,origin);
      assert.ok(!new URL(url).searchParams.has('tx_id'));
      assert.ok(!url.includes(result.body.txId));
    }
    return success.replace('{CHECKOUT_SESSION_ID}',id);
  }
  const first=await start('fixture001'), second=await start('fixture002');
  const cookies=await buyer.context().cookies(origin+statusPath);
  assert.equal(cookies.length,2);
  assert.ok(cookies.every(c=>c.path===statusPath && c.secure && c.httpOnly && c.sameSite==='Lax'));
  async function status(page,url){
    await page.goto(url);
    assert.equal(await page.evaluate(()=>document.cookie),'');
    return page.evaluate(async path=>{
      const query=new URLSearchParams(location.search);
      const response=await fetch(path+'?'+new URLSearchParams({
        session_id:query.get('session_id'),tx_ref:query.get('tx_ref'),outcome:'success'}));
      return response.json();
    },statusPath);
  }
  for(const url of [first,second]){
    const result=await status(buyer,url);
    assert.equal(result.verificationStatus,'PENDING_ADMIN_VERIFICATION');
    assert.equal(result.internalRef,new URL(url).searchParams.get('tx_ref'));
    assert.equal(result.manualVerificationRequired,true);
    assert.equal(result.walletCredited,false);
    assert.equal(result.hexzTriggered,false);
  }
  const mixed=new URL(first);
  mixed.searchParams.set('tx_ref',new URL(second).searchParams.get('tx_ref'));
  assert.equal((await status(buyer,mixed.href)).verificationStatus,'UNAVAILABLE');
  assert.equal((await status(stranger,first)).verificationStatus,'UNAVAILABLE');
  await buyer.context().clearCookies();
  assert.equal((await status(buyer,first)).verificationStatus,'UNAVAILABLE');
  assert.equal(reads,2);
  assert.deepEqual(wrongPath,[]);
  console.log('PASS HTTPS local, two sessions, isolated contexts, copied and mixed links, cookie removal');
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
