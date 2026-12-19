import './loopback-only.cjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const { chromium } = await import(pathToFileURL(resolve(process.env.ETOPUP_PLAYWRIGHT_MODULE)).href);
const read = path => readFileSync('dist' + path);
const html = read('/index.html').toString();
const eager = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map(m => m[1]);
assert.ok(eager.some(path => path.startsWith('/assets/index-')));
assert.ok(!eager.some(path => /ClientShopView|ProductCheckoutModal|AdminOperationsView/.test(path)));
const sizes = eager.map(read);
console.log('JS entrée et préchargements (octets, gzip)', sizes.reduce((s,b) => s+b.length,0),
  sizes.reduce((s,b) => s+gzipSync(b).length,0));
const assets = readdirSync('dist/assets').filter(f => /^[\w.-]+\.(css|js)$/.test(f)).map(f => '/assets/'+f);
for (const file of assets.filter(f => f.endsWith('.js'))) assert.ok(read(file).length <= 500000, file);
const files = [...assets, '/assets/aistudio/-topup_e251e601.png', '/index.html',
  '/registerSW.js', '/manifest.webmanifest', '/favicon.ico'];
const allowed = new Set([...files, '/sw.js', ...readdirSync('dist')
  .filter(f => /^workbox-[\w-]+\.js$/.test(f)).map(f => '/'+f)]);
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.webmanifest':'application/manifest+json', '.png':'image/png', '.ico':'image/x-icon' };

async function checkStartup(origin) {
  const prototype=readFileSync('docs/design/E-TOPUP-UI-PWA-01-v1.1.html');
  assert.equal(createHash('sha256').update(prototype).digest('hex'),
    'ea3b78a71b23c0e832bf8a3bc34bfa33a522af81d0f1bd6227f3552932b9dad9');
  assert.ok(!read('/sw.js').includes('UI-PWA-01'));
  for(const mode of ['disabled','blocked','delayed']){
    const context=await browser.newContext({javaScriptEnabled:mode!=='disabled',serviceWorkers:'block'});
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    try{
      if(mode==='disabled'){
        await page.setViewportSize({width:390,height:844});
        await page.setContent(prototype.toString());
        await page.locator('.invite h2').waitFor();
        assert.ok(await page.locator('.invite').isVisible());
      }
      await context.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==='/admin')return route.fulfill({contentType:'text/html',body:html,
          headers:{'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'"}});
        if(mode==='blocked')return route.abort();
        if(mode==='delayed'&&url.pathname.endsWith('.js'))await gate;
        return route.continue();
      });
      await page.goto(origin+'/admin#dashboard',{waitUntil:'commit'});
      console.log('Checking',mode);
      const start=page.locator('#etopup-start');
      await start.waitFor();
      for(const theme of ['light','dark']){
        await page.emulateMedia({colorScheme:theme});
        for(const width of [320,390,768,1024,1440,1920])for(const ratio of [.65,1.3]){
          await page.setViewportSize({width,height:Math.round(width*ratio)});
          assert.ok(await start.getByText(/Chargement en cours/).isVisible());
          assert.ok(await start.getByText(/Cargando/).isVisible());
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
      }
      if(mode==='disabled')assert.match(await start.innerText(),/Activez JavaScript/);
      release();
      if(mode==='delayed'){
        await page.getByRole('button',{name:'Connexion avec Google'}).waitFor();
        assert.equal(await start.count(),0);
      }else{
        await page.waitForLoadState('load');
        assert.ok(await start.isVisible());
      }
    }finally{release();await context.close();}
  }
  console.log('PASS HTML v1.1 without JS, bilingual startup disabled/blocked/delayed, React handover');
}

// Install the generated worker on an empty page. Only boot the application after shutdown.
const server = createServer((req,res) => {
  const path = new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; object-src 'none'");
  if (path === '/probe') {
    res.setHeader('Content-Type','text/html');
    return res.end('<!doctype html><script defer src="/registerSW.js"></script>');
  }
  if (!allowed.has(path)) return res.writeHead(404).end();
  res.setHeader('Content-Type',types[extname(path)]);
  res.end(read(path));
});
const browser = await chromium.launch({ executablePath:process.env.ETOPUP_CHROME_PATH,
  args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
try {
  await new Promise(done => server.listen(0,'127.0.0.1',done));
  const origin = 'http://127.0.0.1:'+server.address().port;
  await checkStartup(origin);
  const context = await browser.newContext({locale:'fr-FR'});
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  await page.goto(origin+'/probe');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  server.close();
  server.closeAllConnections();
  const hashes = await page.evaluate(async paths => {
    const result = {};
    for (const path of paths) {
      const response = await fetch(path, {cache:'no-store'});
      if (!response.ok) throw Error(path);
      const hash = await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
      result[path] = Array.from(new Uint8Array(hash),v => v.toString(16).padStart(2,'0')).join('');
    }
    const manifest = await (await fetch('/manifest.webmanifest')).json();
    if (!manifest.icons.length) throw Error('icons');
    for (const icon of manifest.icons) {
      const img = new Image();
      img.src = icon.src;
      await img.decode();
      if (icon.sizes !== img.naturalWidth+'x'+img.naturalHeight) throw Error(icon.src);
    }
    return result;
  },files);
  for (const path of files) assert.equal(hashes[path],createHash('sha256').update(read(path)).digest('hex'),path);
  console.log(files.length,'ressources vérifiées hors ligne');
  const response = await page.goto(origin+'/?mode=client');
  assert.ok(response.fromServiceWorker());
  await page.locator('.pi-card img').evaluate(i=>i.decode());
  await page.locator('.pi-nav').click();
  await page.getByRole('dialog').getByText(/Dock/).waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('Explorer GIFT CARDS',{exact:true}).click();
  await page.getByText('Voir les offres',{exact:true}).first().waitFor();
  await page.getByText('Mode hors ligne actif', {exact:false}).first().waitFor();
  assert.ok((await page.goto(origin+'/admin#history')).fromServiceWorker());
  await page.getByRole('button',{name:'Connexion avec Google'}).waitFor();
  assert.deepEqual(errors,[]);
  await assert.rejects(page.goto(origin+'/api/offline-probe'),/net::ERR_(INTERNET_DISCONNECTED|CONNECTION_REFUSED|FAILED)/);
  console.log('Accueil, boutique et connexion admin hors ligne, API exclue');
} finally {
  server.close();
  await browser.close();
}
