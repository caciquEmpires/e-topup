import assert from 'node:assert/strict';

export async function checkInstallation(browser,origin,respond){
  const ctx=await browser.newContext({hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  await ctx.route('**/*',respond);
  const page=await ctx.newPage();
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  const card=page.locator('.pi-card'),nav=page.locator('.pi-nav');
  const key='etopup_install_after_v1';
  const offer=outcome=>page.evaluate(value=>{
    window.prompts=0;
    const e=Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{
      prompt:async()=>{window.prompts++},userChoice:Promise.resolve({outcome:value})
    });
    return !window.dispatchEvent(e);
  },outcome);
  try{
    await page.goto(origin+'/');
    await card.waitFor();
    for(const lang of ['fr','es'])for(const theme of ['light','dark']){
      await page.evaluate(([l,t])=>{
        localStorage.setItem('etopup_lang_v1',l);
        localStorage.setItem('etopup_theme_v1',t);
      },[lang,theme]);
      await page.reload();
      await page.locator('.pi-root[lang='+lang+'][data-dark='+String(theme==='dark')+'] .pi-card').waitFor();
      assert.equal(await nav.innerText(),lang==='fr'?'Installer E-TOPUP':'Instalar E-TOPUP');
      await page.waitForFunction(()=>document.querySelector('.pi-card img')?.naturalWidth===1758);
      for(const width of [320,390,768,1024,1440,1920])for(const ratio of [1.3,.65]){
        await page.setViewportSize({width,height:Math.round(width*ratio)});
        const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.pi-root,.pi-card,.pi-actions,.pi-root button')]
          .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.className));
        assert.deepEqual(overflow,[],lang+theme+width+JSON.stringify(overflow));
        if(process.env.ETOPUP_CAPTURE_DIR&&ratio>1&&[320,768,1440].includes(width))
          await page.screenshot({fullPage:true,path:process.env.ETOPUP_CAPTURE_DIR+'/install-'+lang+theme+width+'.png'});
      }
    }
    await page.setViewportSize({width:320,height:490});
    await nav.press('Enter');
    const guide=page.getByRole('dialog');
    await guide.getByText(/Dock/).waitFor();
    await page.keyboard.press('Escape');
    await card.waitFor({state:'detached'});
    const delay=await page.evaluate(k=>Number(localStorage.getItem(k))-Date.now(),key);
    assert.ok(delay>604790000&&delay<=604800000);
    await page.reload();
    await nav.waitFor();
    assert.equal(await card.count(),0);
    for(const account of ['member-a','member-b',null]){
      await page.evaluate(uid=>window.identity(uid?'other':null,uid),account);
      await nav.waitFor();
      assert.equal(await card.count(),0);
    }
    await page.evaluate(k=>localStorage.setItem(k,String(Date.now()-1)),key);
    await page.reload();
    await card.waitFor();
    assert.ok(await offer('dismissed'));
    assert.equal(await page.evaluate(()=>window.prompts),0);
    await card.locator('.pi-primary').tap();
    await card.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>window.prompts),1);
    assert.ok(await page.evaluate(k=>Number(localStorage.getItem(k))>Date.now(),key));
    await page.evaluate(()=>Object.defineProperties(navigator,{platform:{value:'MacIntel'},maxTouchPoints:{value:5}}));
    await nav.tap();
    await guide.getByText(/Safari/).waitFor();
    await guide.locator('button').tap();
    await guide.waitFor({state:'detached'});
    await offer('accepted');
    await nav.tap();
    await nav.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>window.prompts),1);
    await page.evaluate(k=>localStorage.removeItem(k),key);
    await page.addInitScript(()=>{
      const set=Storage.prototype.setItem,get=Storage.prototype.getItem;
      Storage.prototype.setItem=function(k,v){if(k.startsWith('etopup_install'))throw Error();return set.call(this,k,v)};
      Storage.prototype.getItem=function(k){if(k.startsWith('etopup_install'))throw Error();return get.call(this,k)};
    });
    await page.reload();
    await card.getByText('Más tarde').tap();
    await card.waitFor({state:'detached'});
    await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
    await nav.waitFor({state:'detached'});
    await page.addInitScript(()=>{
      const match=window.matchMedia.bind(window);
      window.matchMedia=q=>q.includes('display-mode: standalone')?{matches:true}:match(q);
    });
    await page.reload();
    await page.locator('header').first().waitFor();
    assert.equal(await page.locator('.pi-root').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS installation 48 layouts, simulated prompts, standalone, J+7, unavailable storage, sessions and guides');
  }finally{await ctx.close();}
}
