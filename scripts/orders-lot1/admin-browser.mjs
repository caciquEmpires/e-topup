import {checkIncidents} from './incident-browser.mjs';
import {extensionFixture} from './extensionFixture.ts';
import {observeFixtureDelivery} from '../../src/server/orders/fixtureDelivery.ts';
import {fixture,event,grant} from './proof-fixture.ts';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const {chromium}=await import(pathToFileURL(resolve(process.env.ETOPUP_PLAYWRIGHT_MODULE)).href);
const doubles={
  'firebase/auth':`export const onIdTokenChanged=(_,fn)=>{
    window.identity=async uid=>{window.user=uid?{uid,getIdToken:async()=>uid}:null;fn(window.user)};
    queueMicrotask(()=>fn(window.user||null));return ()=>{};
  };`,
  '../../firebase':`export const auth={get currentUser(){return window.user}},db={},signInOrdersDemo=()=>{},signInWithGooglePopup=()=>{},
    signOutUser=async()=>window.identity(null);`,
  'firebase/firestore':`export const collection=(_, path)=>path.split('/'),query=(...args)=>args,
    where=(...args)=>args,sum=x=>x,Timestamp={fromMillis:x=>x};
    export async function getCountFromServer(q){window.calls.push(q);
      if(q.some(x=>x.includes('Retard'))) return new Promise(resolve=>{window.finishSlow=()=>resolve({data:()=>({count:777})})});
      if(q.some(x=>x.includes('Refus'))) throw Error('permission-denied');
      return {data:()=>({count:q[0].at(-1)==='walletCards'?9:q.some(x=>x.includes('HTG'))?12345:0})}}
    export async function getAggregateFromServer(q){window.calls.push(q);if(q[1][2]==='USD')throw Error('permission-denied');return {data:()=>({balance:q[1][2]==='HTG'?765.25:0})}}`,
  '../../App':`export default function Workspace({workspace}) {
    return <div id="legacy">{workspace.view+':'+(workspace.subTab??'')}</div>;
  }`,
  '../../ordersDemo':"export const ordersDemo=location.hash==='#orders';",
  './CatalogDraftView':'export default function Disabled(){throw Error()}',
  './CustomersReadView':'export default function Disabled(){throw Error()}',
};
const result=await build({
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import Admin from './src/components/admin/AdminCenterRoute';
    window.calls=[];createRoot(document.getElementById('root')).render(<Admin/>);`},
  jsx:'automatic',bundle:true,write:false,outdir:'dist-admin-test',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'fixture-services',setup(b){
    b.onResolve({filter:/.*/},args=>Object.hasOwn(doubles,args.path)?{path:args.path,namespace:'fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'fixture'},args=>({loader:'tsx',contents:doubles[args.path],resolveDir:process.cwd()}));
  }}]
});
const origin='https://admin.example.test';
const base=readdirSync('dist/assets').find(f=>/^index-.*\.css$/.test(f));
const resources=new Map([
  ['/favicon.ico',['image/png',readFileSync('public/favicon.ico')]],
  ['/admin',['text/html','<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script>']],
  ['/app.js',['application/javascript',result.outputFiles.find(x=>x.path.endsWith('.js')).contents]],
  ['/app.css',['text/css',result.outputFiles.find(x=>x.path.endsWith('.css')).contents]],
  ['/base.css',['text/css',readFileSync('dist/assets/'+base)]],
  ['/assets/aistudio/-topup_e251e601.png',['image/png',readFileSync('public/assets/aistudio/-topup_e251e601.png')]],
]);
for(const f of ['dashboard.html','ewallet.html','styles.css'])
  resources.set('/'+f,[f.endsWith('css')?'text/css':'text/html',readFileSync('docs/design/references/'+f)]);
const registry=await extensionFixture();
const browser=await chromium.launch({executablePath:process.env.ETOPUP_CHROME_PATH,args:['--disable-background-networking']});
try {
  await checkIncidents(browser,resources,origin);
  const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block',colorScheme:'light'});
  const errors=[],sessions=[];
  const sample=fixture('demo-commerce');
  const initial=await sample.detail();
  assert.equal(await sample.send(),'confirmed');
  for(const step of ['in-progress','delivered'])
    await observeFixtureDelivery(sample.db,{orderId:event.orderId,version:event.version,scope:'demo-commerce',attempt:'demo-browser',step});
  let status=403;
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin) {errors.push(url.origin);return route.abort();}
    if(url.pathname==='/api/admin/studio'||url.pathname.startsWith('/api/admin/roles/')||url.pathname==='/api/admin/history'||url.pathname==='/api/admin/supply'||url.pathname==='/api/admin/extensions'||url.pathname.startsWith('/api/admin/finance/')){
      if(url.pathname!=="/api/admin/history")assert.equal(url.search,url.pathname==="/api/admin/studio"&&req.method()==="GET"?"?view=draft":"");
      const response=await fetch(registry.origin+url.pathname+url.search,{method:req.method(),
        headers:{authorization:req.headers().authorization,'content-type':'application/json'},body:req.postData()});
      if(url.pathname.startsWith("/api/admin/finance/"))assert.match(response.headers.get("cache-control"),/no-store/);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
    }
    if(url.pathname==='/api/hexz/status'){
      assert.equal(req.headers().authorization,'Bearer demo-operator');
      return route.fulfill({json:{configured:true,connected:true,sandbox:true,currency:'USD',availableBalance:'12.00'}});
    }
    if(url.pathname==='/api/health')return route.fulfill({json:{ok:true}});
    if(url.pathname==='/api/stripe/config')return route.fulfill({json:{active:false}});
    if(url.pathname==='/api/admin/session'){
      sessions.push(req.headers().authorization);
      return route.fulfill({status,headers:{'cache-control':'no-store'}});
    }
    if(url.pathname.startsWith('/api/admin/orders')){
      assert.equal(req.headers().authorization,'Bearer reader');
      assert.equal(url.searchParams.get('scope'),'demo-commerce');
      if(url.pathname==='/api/admin/orders')
        return route.fulfill({json:{orders:sample.rows.get(grant).denyOrders.includes('*')?[]:[initial],next:null}});
      assert.equal(url.pathname,'/api/admin/orders/'+event.orderId);
      const detail=await sample.detail();
      return detail?route.fulfill({json:detail}):route.fulfill({status:404,json:{error:'Commande indisponible'}});
    }
    const item=resources.get(url.pathname);
    return item?route.fulfill({contentType:item[0],body:Buffer.from(item[1])}):route.abort();
  });
  const page=await ctx.newPage(),ref=await ctx.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(7000);
  const btn=name=>page.getByRole('button',{name,exact:true});
  const sign=uid=>page.evaluate(uid=>window.identity(uid),uid);
  await page.goto(origin+'/admin#history');
  await btn('Connexion avec Google').waitFor();
  assert.equal(sessions.length,0);
  assert.equal(await page.getByRole('dialog').count(),0);
  await sign('demo-disabled');
  await btn('Se déconnecter').waitFor();
  assert.equal(await page.locator('#legacy').count(),0);
  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('dialog').count(),0);
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  status=503;
  await sign('demo-operator');
  await btn('Réessayer').waitFor();
  status=204;
  await btn('Réessayer').click();
  await page.locator('#legacy').waitFor();
  assert.equal(await page.locator('#legacy').innerText(),'history:');
  assert.deepEqual(sessions,['Bearer demo-disabled','Bearer demo-operator','Bearer demo-operator']);
  console.log('PASS session, denial, outage, retry and direct navigation');
  const select=async id=>page.evaluate(x=>location.hash=x,id);
  for(const [id,view] of Object.entries({order:'order:',catalog:'catalog:',clients:'storefront:clients',giftcards:'ewallet:',deposits:'storefront:deposits',marketing:'storefront:promos',settings:'storefront:settings',storefront:'storefront:'})){
    await select(id);
    await page.waitForFunction(v=>document.querySelector('#legacy')?.textContent===v,view);
  }
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:1000});
    for(const id of ['finance','suppliers','appearance','extensions','users','tools']){
      await select(id);
      await page.locator('nav a[href="#'+id+'"][aria-current="page"]').waitFor({state:'attached'});
      const panel=page.locator('.merchant-controls');
      await panel.waitFor();
      if(id==='finance'){
        await panel.locator('select').first().selectOption('USD');
        await panel.getByText('Indisponible').first().waitFor({state:"attached"});
        await panel.locator('select').first().selectOption('HTG');
        await panel.getByText(/765,25/).first().waitFor({state:"attached"});
      }
      if(id==='appearance'){
        await btn('Passer au thème sombre').click();
        await btn('Passer au thème clair').click();
      }
      if(id==='users')await panel.getByText(/délégation/).waitFor();
      if(id==='extensions')await panel.getByText(/pages, navigation, media, catalog/).waitFor();
      const probe={tools:['Tester le serveur','Serveur disponible'],extensions:['Vérifier le statut Stripe','Stripe désactivé'],suppliers:['Consulter HEXZ','12.00 USD']}[id];
      if(probe){
        await btn(probe[0]).click();
        await panel.getByText(probe[1],{exact:false}).waitFor({state:"attached"});
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,id);
    }
  }
  console.log('PASS seven merchant destinations');
  await select('appearance');
  await btn('Charger le brouillon').click();
  const input=label=>page.getByLabel(label,{exact:true});
  await input('Titre FR').fill('Accueil');
  await btn('Enregistrer le brouillon').click();
  await page.getByText(/Vérifiez les textes/).waitFor();
  await input('Titre ES').fill('Inicio');
  await input('Texte FR').fill('Bienvenue');
  await input('Texte ES').fill('Bienvenidos');
  await btn('Ajouter au menu').click();
  await btn('Ajouter une bannière').click();
  await input('Texte alternatif FR').fill('Notre boutique');
  await input('Texte alternatif ES').fill('Nuestra tienda');
  await btn('Choisir le thème sombre').click();
  await btn('Español').click();
  await page.getByText('Bienvenidos',{exact:true}).filter({hasNot:page.locator('textarea')}).last().waitFor();
  await btn('Enregistrer le brouillon').click();
  await page.getByText(/Brouillon enregistré/).waitFor();
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Enregistrer le brouillon').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'appearance-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await input('Adresse de la nouvelle page').fill('offres');
  await btn('Ajouter la page').click();
  await input('Titre FR').fill('Offres');
  await input('Titre ES').fill('Ofertas');
  await input('Texte FR').fill('Nos offres');
  await input('Texte ES').fill('Nuestras ofertas');
  await btn('Ajouter au menu').click();
  await btn('Avancer dans le menu').click();
  await btn('Enregistrer le brouillon').click();
  await page.getByText(/Révision 2 · Version chargée/).waitFor();
  const cms=registry.open();
  try{
    const stored=cms.contentView(registry.scope,'draft').data;
    assert.equal(stored.draft.site.menu[0].slug,'offres');
    assert.equal(stored.draft.site.pages[0].sections[1].alt.es,'Nuestra tienda');
    assert.equal(stored.published,null);
    cms.changeContent(registry.scope,2,0,{action:'save',site:stored.draft.site});
  }finally{cms.close();}
  await input('Titre FR').fill('Édition concurrente');
  await btn('Enregistrer le brouillon').click();
  await page.getByText(/Conflit de version/).waitFor();
  assert.equal(await input('Titre FR').inputValue(),'Édition concurrente');
  await btn('Charger le brouillon').click();
  await btn('Abandonner et recharger').click();
  await page.getByText(/Révision 3 · Version chargée/).waitFor();
  assert.equal(await input('Titre FR').inputValue(),'Accueil');
  const previousGrants=registry.policy.grants;
  registry.policy.grants=previousGrants.filter(g=>g.action!=='cms.edit');
  await btn('Charger le brouillon').click();
  await page.getByText('Accès au brouillon refusé.').waitFor();
  assert.equal(await input('Titre FR').count(),0);
  registry.policy.grants=previousGrants;
  console.log('PASS private draft, bilingual preview, media, menu, concurrent edit, denial and 8 layouts');
  await select('finance');
  assert.equal(registry.stats.reads,0);
  const loadReport=()=>btn('Charger le rapprochement').click();
  const downloadReport=()=>btn('Exporter le CSV').click();
  await loadReport();
  await page.locator("p").filter({hasText:"2 à examiner"}).waitFor();
  await page.getByText(/Écart net 0.00 USD/).waitFor();
  await page.getByText(/Ligne 2 .* -0.01 USD/).waitFor();
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Exporter le CSV').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'finance-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  assert.equal(registry.stats.reads,1);
  let downloads=0;
  page.on('download',()=>downloads++);
  const [file]=await Promise.all([page.waitForEvent('download'),downloadReport()]);
  assert.equal(file.suggestedFilename(),'rapprochement-USD.csv');
  assert.match(readFileSync(await file.path(),'utf8'),/0\.29,-0\.01,review,balance/);
  registry.snapshot.asOf--;
  await downloadReport();
  await page.getByText(/Export incompatible/).waitFor();
  assert.equal(await btn('Exporter le CSV').count(),0);
  await loadReport();
  await btn('Exporter le CSV').waitFor();
  registry.policy.grants=registry.policy.grants.filter(g=>g.action!=='finance.export');
  await downloadReport();
  await page.getByText(/Export refusé/).waitFor();
  assert.equal(registry.stats.reads,4);
  assert.equal(await page.locator("p").filter({hasText:"2 à examiner"}).count(),0);
  registry.snapshot.complete=false;
  await loadReport();
  await page.getByText(/Inventaire incomplet/).waitFor();
  assert.equal(downloads,1);
  assert.equal(registry.stats.reads,5);
  console.log('PASS finance, offsetting differences, CSV, changed snapshot, revocation, incomplete inventory, 8 layouts');
  await select('suppliers');
  assert.equal(registry.provider.calls,0);
  await btn('Lire le suivi').click();
  await btn('Synchroniser les flux').click();
  await page.getByText(/Flux indisponible/).waitFor();
  await page.getByText(/Flux complet/).waitFor();
  assert.equal(registry.provider.calls,2);
  await btn('Lire le suivi').click();
  await page.getByText(/Échecs consécutifs/).waitFor();
  assert.equal(registry.provider.calls,2);
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Lire le suivi').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'suppliers-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  assert.equal(registry.provider.calls,2);
  registry.policy.grants=registry.policy.grants.filter(g=>g.action!=='suppliers.monitor');
  await btn('Lire le suivi').click();
  await page.getByText('Accès au suivi refusé.').waitFor();
  assert.equal(await page.getByText(/Flux indisponible/).count(),0);
  console.log('PASS suppliers, incidents, reuse, revoked permission, 8 layouts');
  await select('extensions');
  const registryPanel=page.locator('.merchant-controls');
  await btn('Lire le registre').click();
  await registryPanel.getByText(/révision 0/).waitFor();
  await registryPanel.locator('select').selectOption('catalog');
  await registryPanel.getByText(/Désactiver d’abord/).waitFor();
  await registryPanel.locator('select').selectOption('storefront');
  await btn('Désactiver storefront').click();
  await btn('Annuler').click();
  await btn('Désactiver storefront').click();
  await btn('Confirmer').click();
  await registryPanel.getByText(/révision 1/).waitFor();
  await btn('Activer storefront').click();
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Confirmer').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'extensions-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await btn('Confirmer').click();
  await registryPanel.getByText(/révision 2/).waitFor();
  await select('users');
  await page.getByLabel('Identifiant du collaborateur').fill('demo-member');
  await btn('Vérifier le rôle').click();
  await btn('Annuler').click();
  await btn('Vérifier le rôle').click();
  await btn('Confirmer l’attribution').waitFor();
  await page.getByLabel('30 min').click();
  assert.equal(await btn('Confirmer l’attribution').count(),0);
  await btn('Vérifier le rôle').click();
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Confirmer l’attribution').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'roles-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await btn('Confirmer l’attribution').click();
  await page.getByText(/Délégation enregistrée/).waitFor();
  await page.getByLabel('Révoquer ce rôle').click();
  await btn('Vérifier le rôle').click();
  await btn('Confirmer la révocation').click();
  await page.getByText('Délégation révoquée.').waitFor();
  registry.manager.secondFactor=false;
  await btn('Vérifier le rôle').click();
  await page.getByText(/Accès refusé. Vérifiez les droits/).waitFor();
  registry.manager.secondFactor=true;
  console.log('PASS role review, cancellation, grant, revocation, MFA denial, 8 layouts');
  const journalStore=registry.open();
  try{for(let i=2;i<8;i++)journalStore.change(registry.scope,i,'storefront',i%2===1);}
  finally{journalStore.close();}
  await select('tools');
  await btn('Lire le journal').click();
  await btn('Événements précédents').waitFor();
  assert.equal(await registryPanel.locator('time').count(),10);
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await btn('Événements précédents').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'history-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await btn('Événements précédents').click();
  await registryPanel.locator('time').first().waitFor({state:'attached'});
  await registryPanel.locator('summary').click();
  await registryPanel.getByRole('radio',{name:'Synchronisation des flux'}).click();
  await btn('Lire le journal').click();
  await registryPanel.locator('p').filter({hasText:'Synchronisation des flux'}).waitFor();
  assert.equal(await registryPanel.locator('time').count(),1);
  registry.policy.grants=registry.policy.grants.filter(g=>g.action!=='audit.read');
  await btn('Lire le journal').click();
  await page.getByText('Accès au journal refusé.').waitFor();
  assert.equal(await registryPanel.locator('time').count(),0);
  console.log('PASS audit history, pagination, filter, denial and 8 layouts');
  await select('extensions');
  await btn('Lire le registre').click();
  await registryPanel.getByText(/révision 8/).waitFor();
  registry.policy.revoked=true;
  await btn('Lire le registre').click();
  await registryPanel.getByText('Accès au registre refusé.').waitFor();
  assert.equal(await btn('Désactiver storefront').count(),0);
  await page.setViewportSize({width:1440,height:1000});
  console.log('PASS private registry, dependencies, confirmation, persistence, denial, 8 layouts');
  await select('dashboard');
  await page.getByRole('heading',{name:'Tableau de bord',exact:true}).waitFor();
  await page.getByText('0',{exact:true}).first().waitFor();
  assert.equal(await page.locator('nav > ul > li').count(),14);
  const measure=p=>p.evaluate(()=>{
    const box=selector=>{
      const el=[...document.querySelectorAll(selector)].find(e=>e.getClientRects().length);
      if(!el) return null;
      const r=el.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width)];
    };
    return {heading:box('main h1'),filters:box('.filters'),cards:box('.metrics'),overflow:document.documentElement.scrollWidth-innerWidth};
  });
  async function compare(view,width){
    await ref.setViewportSize({width,height:1000});
    await page.setViewportSize({width,height:1000});
    await ref.goto(origin+'/'+view+'.html');
    await page.evaluate(()=>new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f))));
    const actual=await measure(page),reference=await measure(ref);
    console.log(view,width,actual,reference);
    assert.ok(actual.overflow<=0);
    assert.equal(actual.heading[0],reference.heading[0]);
    assert.equal(actual.cards[2],reference.cards[2]);
    assert.ok(await page.locator('.topbar img, .brand img').first().evaluate(el=>el.naturalWidth>0));
  }
  for(const width of [1440,768,390,320]) await compare('dashboard',width);
  await btn('Afficher ou replier le menu').click();
  await page.keyboard.press('Escape');
  await page.locator('nav').waitFor({state:'hidden'});
  await compare('dashboard',1440);
  await btn('Basculer le thème').click();
  assert.equal(await page.locator('.admin-center').getAttribute('data-theme'),'dark');
  await page.keyboard.press('Control+k');
  const dialog=page.getByRole('dialog');
  const field=dialog.getByRole('searchbox');
  assert.equal(await dialog.getByRole('link').count(),17);
  await field.fill('PORTEFEUILLES');
  assert.equal(await dialog.getByRole('link',{name:'e-Wallet'}).count(),1);
  await field.fill('ocr');
  await dialog.getByRole('link',{name:'Nouvelle commande'}).waitFor();
  await field.fill('depots');
  await dialog.getByRole('link',{name:'Dépôts'}).waitFor();
  await field.fill('outil-absent');
  assert.equal(await dialog.getByRole('link').count(),0);
  await field.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await btn('Rechercher un outil').click();
  await field.fill('marchand');
  await field.press('Enter');
  assert.ok(await dialog.isVisible());
  await field.press('Escape');
  assert.ok(await btn('Rechercher un outil').evaluate(el=>el===document.activeElement));
  await btn('Rechercher un outil').click();
  await field.fill('  MARCHAND  historique  ');
  await field.press('Enter');
  await page.waitForFunction(()=>location.hash==='#history');
  await page.keyboard.press('Control+k');
  await field.fill('indicateurs');
  await field.press('Enter');
  await page.waitForFunction(()=>location.hash==='#dashboard');
  const choose=(name,value)=>page.locator('select[name='+name+']:visible').selectOption(value);
  await choose('currency','HTG');
  await btn('Appliquer').click();
  await page.waitForFunction(()=>window.calls.some(q=>JSON.stringify(q).includes('HTG')));
  const metric=async(label,expected)=>{
    const value=page.locator('.metric:visible').filter({hasText:label}).locator('dd').first();
    await value.filter({hasText:expected}).waitFor();
  };
  await metric('Nombre de commandes',/^12\s345$/);
  await metric('Soldes des portefeuilles',/^765,25\sHTG$/);
  assert.ok(await page.evaluate(()=>window.calls.some(q=>q[0].join('/')==='users/demo-operator/orders'
    && q.some(c=>c.join('|')==='ownerId|==|demo-operator')&&q.some(c=>c.join('|')==='saleCurrency|==|HTG')
    &&q.some(c=>c[0]==='createdAt'&&c[1]==='>='&&Math.abs(Date.now()-c[2]-30*86400000)<10000))));
  for(const theme of ['dark','light']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme) await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await compare('dashboard',width);
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,'dashboard-'+theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await compare('dashboard',1440);
  await btn('Basculer le thème').click();
  const product=page.locator('input[name=product]');
  await choose('days','7');
  await product.fill('Retard');
  await btn('Appliquer').click();
  await metric('Nombre de commandes','Chargement');
  await product.fill('Refus');
  await btn('Appliquer').click();
  await metric('Nombre de commandes','Indisponible');
  await page.evaluate(()=>window.finishSlow());
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await metric('Nombre de commandes','Indisponible');
  await product.fill(' Alpha ');
  await btn('Appliquer').click();
  await metric('Nombre de commandes',/^12\s345$/);
  assert.ok(await page.evaluate(()=>window.calls.some(q=>q.some(x=>x.join('|')==='productName|==|Alpha')&&
    q.find(x=>x[1]==='<=')[2]-q.find(x=>x[1]==='>=')[2]===7*86400000)));
  const before=await page.evaluate(()=>window.calls.length);
  await btn('Appliquer').click();
  assert.equal(await page.evaluate(()=>window.calls.length),before);
  await choose('market','Haïti');
  await btn('Appliquer').click();
  await page.getByText('La source ne permet pas le filtrage',{exact:false}).first().waitFor();
  assert.equal(await page.evaluate(()=>window.calls.length),before);
  await btn('Réinitialiser').click();
  await page.getByRole('link',{name:'Ouvrir e-Wallet'}).first().click();
  await page.getByRole('heading',{name:'e-Wallet',exact:true}).waitFor();
  await compare('ewallet',1440);
  await btn('Basculer le thème').click();
  await metric('Cartes cadeaux','9 cartes');
  await metric('Soldes monétaires',/^0,00\sDOP$/);
  await choose('currency','HTG');
  await metric('Soldes monétaires',/^765,25\sHTG$/);
  await choose('currency','USD');
  await metric('Soldes monétaires','Indisponible');
  await metric('Cartes cadeaux','9 cartes');
  assert.equal(await page.evaluate(()=>window.calls.filter(q=>q[0].at(-1)==='walletCards').length),1);
  await compare('ewallet',390);
  await btn('Déconnexion').click();
  await btn('Connexion avec Google').waitFor();
  assert.equal(await page.locator('#admin-layout').count(),0);
  await page.goto(origin+'/admin?demo=1#orders');
  await btn('Ouvrir la session locale').waitFor();
  await sign('reader');
  await btn('DEMO-02').waitFor();
  await page.keyboard.press('Control+k');
  assert.equal(await dialog.getByRole('link').count(),20);
  await field.fill('commercial catalogue');
  await dialog.getByRole('link',{name:'Catalogue commercial'}).waitFor();
  await field.press('Escape');
  console.log('PASS recherche, périmètre de démonstration, période, refus et réponse tardive');
  const row=btn('DEMO-02');
  await row.click();
  const receipt=page.locator('.orders-detail code');
  await receipt.waitFor();
  assert.equal(await receipt.innerText(),(await sample.detail()).receipt.code);
  assert.equal(await page.locator('.orders-detail section').count(),5);
  assert.equal(await page.locator('.orders-detail time').count(),6);
  await page.getByText('Suivi vérifié en simulation').waitFor();
  assert.match(await page.locator('.orders-detail').innerText(),/Preuve vérifiée en simulation/);
  assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H1');
  for(const theme of ['light','dark']){
    if(await page.locator('.admin-center').getAttribute('data-theme')!==theme)
      await btn('Basculer le thème').click();
    for(const width of [1440,768,390,320]){
      await page.setViewportSize({width,height:1000});
      await ref.setViewportSize({width,height:1000});
      await ref.goto(origin+'/dashboard.html');
      const actual=await measure(page),reference=await measure(ref);
      assert.ok(actual.overflow<=0,JSON.stringify({width,theme,actual}));
      assert.equal(actual.heading[0],reference.heading[0]);
      assert.ok(await receipt.evaluate(el=>el.closest('section').scrollWidth<=el.closest('section').clientWidth));
      if(process.env.ETOPUP_CAPTURE_DIR)
        await page.screenshot({path:resolve(process.env.ETOPUP_CAPTURE_DIR,theme+'-'+width+'.png'),fullPage:true});
    }
  }
  await btn('Retour aux commandes').focus();
  await page.keyboard.press('Escape');
  await row.waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='DEMO-02');
  await page.keyboard.press('Enter');
  await receipt.waitFor();
  const rights=sample.rows.get(grant);
  sample.rows.set(grant,{...rights,denyDocuments:['*']});
  await btn('Actualiser la fiche').click();
  await page.getByText('Reçu indisponible dans cette vue.').waitFor();
  assert.equal(await receipt.count(),0);
  sample.rows.set(grant,{...rights,denyOrders:['*']});
  await btn('Actualiser la fiche').click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('.orders-detail').count(),0);
  await page.keyboard.press('Escape');
  await page.getByText('Aucune commande sur cette page.').waitFor();
  assert.equal(await row.count(),0);
  console.log('PASS order, receipt, history, permission changes, focus and 8 layouts');
  assert.deepEqual(errors,[]);
  console.log('PASS layouts, filters, keyboard, wallet and logout');
} finally {registry.close();await browser.close();}
