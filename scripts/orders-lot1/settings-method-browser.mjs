import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {chromium}=await import(pathToFileURL(resolve(process.env.ETOPUP_PLAYWRIGHT_MODULE)).href);
import assert from 'node:assert/strict';
const b=await build({bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'},stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {AdminOperationsView} from './src/components/admin/AdminOperationsView';
import {DEFAULT_STORE_SETTINGS,DEFAULT_DEPOSIT_METHODS} from './src/data/clientDefaults';
const root=createRoot(document.getElementById('root'));
window.renderMethod=(v)=>root.render(<AdminOperationsView user={{}} defaultSubTab="settings" settings={DEFAULT_STORE_SETTINGS} publicCatalog={[]} platforms={[]} adminHexzCatalog={[]} depositMethods={[{...DEFAULT_DEPOSIT_METHODS[0],accountValue:v}]} clientDeposits={[]} clientOrders={[]} promoCodes={[]} clients={[]} onStorefrontMutated={()=>window.renderMethod('remote')}/>);
window.renderMethod('original');
`},plugins:[{name:'fake',setup(b){
b.onResolve({filter:/clientFirestore$|\/firebase$/},()=>({path:'service',namespace:'fake'}));
b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:`
class MethodConflict extends Error{}
module.exports={MethodConflict,saveDepositMethodAdmin:async(base,cmd)=>{window.saved=[base.accountValue,cmd];throw new MethodConflict('conflit test')}}
`}));
}}]});
const browser=await chromium.launch({executablePath:process.env.ETOPUP_CHROME_PATH,args:['--no-sandbox','--disable-gpu']});
try{
const p=await browser.newPage();p.setDefaultTimeout(3000);
await p.route('**/*',r=>r.abort());const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.route('http://localhost/',r=>r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}));await p.goto('http://localhost/');await p.addScriptTag({content:b.outputFiles[0].text});
const input=p.locator('input[aria-label^="Compte MonCash"]');
await input.fill('local');
const toggle=p.getByRole('button',{name:'ACTIF',exact:true}).first();
assert.equal(await toggle.isDisabled(),true);
await p.evaluate(()=>window.renderMethod('remote'));
await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
assert.equal(await input.inputValue(),'local');
await input.locator('..').getByRole('button',{name:'Sauver'}).click();
await p.waitForFunction(()=>window.saved);
assert.deepEqual(await p.evaluate(()=>window.saved),['original',{accountValue:'local'}]);
await p.waitForFunction(()=>document.querySelector('input[aria-label^="Compte MonCash"]').value==='remote');
assert.deepEqual(errors,[]);assert.equal(await toggle.isEnabled(),true);console.log('PASS draft pinned, toggle disabled, remote reload after conflict');
}finally{await browser.close()}
