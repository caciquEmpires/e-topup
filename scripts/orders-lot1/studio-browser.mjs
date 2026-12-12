import assert from 'node:assert/strict';
import {assets,contentPolicy,demoWorkspace} from './demo-content.ts';
import {change} from '../../src/server/admin/content.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';

export function mountStudio(app) {
  const actor={uid:'studio',version:1};
  const policy=contentPolicy(actor.uid);
  const initial=demoWorkspace();
  const release=change(initial,0,{action:'publish'},actor,policy,100,assets);
  const site=structuredClone(initial.draft.site);
  site.theme='dark';
  site.menu.find(item=>item.slug==='offers').rank=0;
  site.pages[1].sections.reverse();
  let draft=change(release,1,{action:'save',site},actor,policy,101,assets);
  const ref={doc:()=>ref,collection:()=>ref};
  const db={collection:()=>ref,runTransaction:fn=>fn({
    set:(_,next)=>{draft=next},create:()=>{},
    getAll:async()=>[{data:()=>policy},{data:()=>draft}]
  })};
  const auth={verifyIdToken:async token=>{
    if(token!=='accepted') throw Error('Invalid session');
    return {uid:actor.uid,email_verified:true};
  }};
  app.use('/api/admin/studio',contentRouter(auth,db,assets));
}

export async function checkStudio(page,origin,sign) {
  const shelf=page.locator('[data-edition]');
  const open=async(view,lang,token='accepted')=>{
    await page.evaluate(lang=>localStorage.setItem('etopup_lang_v1',lang),lang);
    await page.goto(origin+'/?mode=client&studio='+view);
    await sign(token);
  };
  for(const width of [320,390,768,1440]) {
    await page.setViewportSize({width,height:900});
    for(const view of ['release','preview']) {
      const preview=view==='preview',lang=preview?'es':'fr';
      await open(view,lang);
      await shelf.waitFor();
      assert.equal(await shelf.getAttribute('data-edition'),preview?'2':'1');
      assert.deepEqual(await shelf.locator('nav button').allTextContents(),
        preview?['Ofertas','Inicio']:['Accueil','Offres']);
      assert.equal(await shelf.evaluate(el=>getComputedStyle(el).backgroundColor),
        preview?'rgb(23, 23, 23)':'rgb(255, 255, 255)');
      if(process.env.ETOPUP_CAPTURE_DIR)await shelf.screenshot({path:process.env.ETOPUP_CAPTURE_DIR+'/'+view+width+'.png'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      if(preview)await shelf.getByRole('button',{name:'Inicio'}).click();
      const image=shelf.getByRole('img');
      await image.evaluate(img=>img.decode());
      await image.click();
      await shelf.locator('h2:focus').waitFor();
      const first=shelf.locator(':scope > button').first();
      assert.equal(await first.innerText(),preview?'Ver recargas de juegos':'Voir les cartes cadeaux');
      await first.press('Enter');
      await page.getByRole('heading',{name:preview?/TOPUP GAME/i:/GIFT CARDS/i}).first().waitFor();
      await shelf.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('dark')),preview);
    }
  }
  await open('preview','fr','expired');
  await page.getByText('Édition indisponible').waitFor();
  assert.equal(await shelf.count(),0);
  await open('preview','fr');
  await shelf.waitFor();
  await page.setViewportSize({width:320,height:890});
  await shelf.getByText('Bibliothèque de médias').click();
  await shelf.getByLabel('Thème').selectOption('light');
  await shelf.getByLabel('Ajouter le logo en bannière').check();
  await shelf.getByLabel('Texte alternatif (fr)').fill('Retour accueil');
  await shelf.getByLabel('Texte alternatif (es)').fill('Volver al inicio');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  if(process.env.ETOPUP_CAPTURE_DIR)await shelf.screenshot({path:process.env.ETOPUP_CAPTURE_DIR+'/library.png'});
  await shelf.getByText('Enregistrer le brouillon').click();
  await page.locator('[data-edition="3"]').waitFor();
  await page.locator('html:not(.dark)').waitFor();
  assert.equal(await shelf.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  await shelf.getByRole('img',{name:'Retour accueil'}).click();
  await shelf.getByRole('heading',{name:'Accueil'}).waitFor();
  await open('preview','es');
  await shelf.getByRole('img',{name:'Volver al inicio'}).waitFor();
  await open('release','fr');
  await page.locator('[data-edition="1"]').waitFor();
  assert.equal(await shelf.getByText('Bibliothèque de médias').count(),0);
  await sign(null);
  await shelf.waitFor({state:'detached'});
  await page.goto(origin+'/?admin=1&admin_view=order');
  await sign('accepted');
  await page.getByText('Explorer GIFT CARDS',{exact:true}).waitFor();
  assert.equal(await page.getByPlaceholder('Ex. Jean Marc').count(),0);
  console.log('OK CMS draft/release, FR/ES, commercial order, banner, both categories, denial and logout');
}
