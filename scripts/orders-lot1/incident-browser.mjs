import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {extensionFixture} from './extensionFixture.ts';

export async function checkIncidents(browser,resources,origin){
  const f=await extensionFixture(),admin=f.open(),db=new DatabaseSync(f.file);
  const contexts=[],errors=[];
  async function visit(uid){
    const ctx=await browser.newContext({hasTouch:true,serviceWorkers:'block',colorScheme:'light'});
    contexts.push(ctx);
    const page=await ctx.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    let ready;
    const gate=new Promise(resolve=>{ready=resolve;});
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(url.origin!==origin){errors.push(url.origin);return route.abort();}
      if(path==='/api/admin/session')return route.fulfill({status:204,headers:{'cache-control':'no-store'}});
      if(['/api/admin/supply-incidents','/api/admin/roles/review','/api/admin/roles/confirm'].includes(path)){
        await gate;
        const res=await fetch(f.origin+path,{method:req.method(),headers:{authorization:req.headers().authorization,
          'content-type':'application/json'},body:req.postData()});
        assert.match(res.headers.get('cache-control'),/no-store/);
        return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
      }
      if(/^\/assets\/aistudio\/_uiac-(symbol|wordmark)\.png$/.test(path))return route.fulfill({path:'public'+path});
      const item=resources.get(path);
      if(!item){errors.push(path);return route.abort();}
      return route.fulfill({contentType:item[0],body:Buffer.from(item[1])});
    });
    await page.goto(origin+'/admin#suppliers/incidents');
    await page.getByRole('button',{name:'Connexion avec Google'}).waitFor();
    await page.evaluate(id=>window.identity(id),uid);
    await page.getByText('Lecture des incidents…').waitFor();
    assert.equal(await page.locator('.incident-desk button').count(),0);
    ready();
    await page.locator('.ic-item').first().waitFor();
    return page;
  }
  const refresh=async p=>{
    await p.getByText('Relire le relevé',{exact:true}).tap();
    await p.locator('.incident-desk [role=status]').filter({hasText:/Lecture/}).waitFor({state:'hidden'});
  };
  async function act(p,label,expect=/Intervention enregistrée/){
    await p.getByRole('button',{name:label,exact:true}).tap();
    await p.getByRole('dialog').getByRole('button',{name:label,exact:true}).press('Enter');
    await p.getByText(expect).waitFor();
  }
  try{
    const uid=f.member.policy.uid;
    admin.changeRole(uid,'reviewer',0,Date.now()+3600000);
    for(const id of ['flux-c','flux-d']){
      f.provider.outages.push(id);
      f.provider.draft.suppliers.push({id,name:id});
      f.provider.draft.supplierLinks.push({supplierId:id,sku:'item',reference:'private-ref'});
    }
    await admin.syncSupply(f.scope,0);
    const p=await visit(uid),m=await visit(f.policy.uid);
    const claim='Prendre en charge',release='Remettre en attente';
    await p.getByText(claim).press('Space');
    await p.getByRole('dialog').waitFor();
    await p.keyboard.press('Escape');
    await act(p,claim);
    await act(m,claim,/Conflit de version/);
    assert.equal(await m.locator('.ic-item').count(),0);
    await refresh(m);
    assert.equal(await m.getByText(release).count(),0);
    await m.locator('.ic-item').nth(1).tap();
    await act(m,claim);
    await act(p,'Lancer l’investigation');
    assert.deepEqual(await p.locator('.ic-counts strong').allTextContents(),['3','1','2']);
    for(const lang of ['fr','es']){
      if(lang==='es')await p.getByLabel('Español',{exact:true}).tap();
      for(const theme of ['light','dark']){
        if(!await p.locator('[data-theme='+theme+']').count())await p.locator('.top button[aria-pressed]').tap();
        await p.locator('[lang='+lang+'][data-theme='+theme+'] .ic-layout').waitFor();
        for(const width of [320,390,768,1024,1440,1920])for(const ratio of [1.3,.65]){
          await p.setViewportSize({width,height:Math.round(width*ratio)});
          const result=await p.evaluate(()=>({
            heading:document.querySelector('.incident-desk h1').innerText,
            overflow:[document.documentElement,...document.querySelectorAll('.incident-desk *, .top')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.className),
            columns:getComputedStyle(document.querySelector('.ic-layout')).gridTemplateColumns.split(' ').length
          }));
          assert.deepEqual(result,{heading:lang==='fr'?'Incidents fournisseurs':'Incidentes de proveedores',overflow:[],columns:width<=850?1:2},JSON.stringify({width,lang,theme,result}));
          if(width===320){
            await p.locator('.ic-layout .ic-actions button').tap();
            const dialog=p.getByRole('dialog');
            assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth&&e.offsetHeight<=innerHeight));
            await dialog.getByRole('button').first().tap();
            await dialog.waitFor({state:'detached'});
          }
          if(process.env.ETOPUP_CAPTURE_DIR&&ratio>1&&[320,768,1440].includes(width))
            await p.screenshot({path:process.env.ETOPUP_CAPTURE_DIR+'/inc-'+lang+theme+width+'.png',fullPage:true});
        }
      }
    }
    await p.getByLabel('Français',{exact:true}).tap();
    await act(p,release);
    db.exec("CREATE TRIGGER fail BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit'); END");
    await act(p,claim,/Intervention non confirmée/);
    db.exec('DROP TRIGGER fail');
    await refresh(p);
    await act(p,claim);
    db.exec("UPDATE delegated SET expires=1 WHERE role='reviewer'");
    await act(p,release,/Accès refusé/);
    assert.equal(await p.locator('.incident-desk button,.ic-item').count(),0);
    await refresh(m);
    await m.locator('.ic-item').first().tap();
    assert.equal(await m.getByText(release).count(),0);
    await m.evaluate(()=>{location.hash='users';});
    await m.getByLabel('Identifiant du collaborateur').fill(uid);
    await m.getByLabel(/Réviseur · gérer les incidents/).click();
    await m.getByLabel('Révoquer ce rôle').click();
    await m.getByText('Vérifier le rôle',{exact:true}).click();
    await m.getByText(/Ce rôle a expiré/).waitFor();
    await m.getByText('Confirmer la révocation',{exact:true}).click();
    await m.getByText('Délégation révoquée.').waitFor();
    await m.evaluate(()=>{location.hash='suppliers/incidents';});
    await act(m,release);
    assert.equal(f.provider.calls,4);
    db.prepare("UPDATE supply SET observation=json_set(observation,'$.observedAt',?)").run(Date.now()-58500);
    await refresh(m);
    await m.getByText(claim).tap();
    await m.getByRole('dialog').waitFor();
    await m.getByText(/Relevé expiré/).waitFor();
    assert.equal(await m.locator('.incident-desk dialog,.ic-item').count(),0);
    f.provider.offline=false;
    await admin.syncSupply(f.scope,1);
    await refresh(m);
    await m.getByText('Aucun incident observé.').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS UI-AC-01 48 layouts, touch, keyboard, expiry, conflict, rollback, revocation and recovery');
  }finally{
    for(const ctx of contexts)await ctx.close();
    db.close();admin.close();f.close();
  }
}
