// Single-user local demonstration. No Firebase, network, keys or accounts.
import { existsSync, readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assets, contentPolicy, demoWorkspace } from './demo-content.ts';
import { demoWallets } from './demo-wallets.ts';
import { renderEdition, change, type Command } from '../../src/server/admin/content.ts';
import { inspectModules } from '../../src/server/admin/extensions.ts';
import { restoreDemo, saveDemo } from './backup-data.ts';

const [, ,operation,input,lang='fr']=process.argv;
const actor={uid:'demo-studio',version:1};
const policy=contentPolicy(actor.uid);
if (!input || (lang!=='fr' && lang!=='es') || !['example','check','preview','release','modules','recovery'].includes(operation))
  throw Error('studio-local.ts example|check|preview|release|modules|recovery fichier.json [fr|es]');
const file=resolve(input);
if (operation==='example') {
  if (file.toLowerCase().startsWith(process.cwd().toLowerCase()+sep) || !file.endsWith('.json') || existsSync(file))
    throw Error('Choisissez un nouveau fichier JSON hors du dépôt');
  writeFileSync(file,JSON.stringify([{action:'save',site:demoWorkspace().draft.site},{action:'publish'}],null,2),
    {flag:'wx',mode:0o600});
} else {
  const source=readFileSync(file);
  if(source.length>500000) throw Error('Scénario trop volumineux');
  const commands=JSON.parse(source.toString('utf8')) as Command[];
  if (!Array.isArray(commands) || commands.length>80) throw Error('Scénario invalide');
  let w=demoWorkspace();
  for (const command of commands) w=change(w,w.generation,command,actor,policy,Date.now(),assets);
  const summary={generation:w.generation,draft:w.draft.revision,releases:w.versions.map(v=>v.revision),published:w.published};
  let result:unknown=summary;
  if (operation==='modules') result=inspectModules(w.modules);
  if (operation==='preview' || operation==='release') result=renderEdition(w,lang,operation==='preview',assets);
  if (operation==='recovery') {
    const dir=mkdtempSync(join(tmpdir(),'et-studio-'));
    const key=randomBytes(32);
    const path=join(dir,'snapshot.bin');
    try {
      const data={workspace:w,wallets:demoWallets()};
      const before=saveDemo(path,data,key);
      const restored=restoreDemo(path,key);
      if (!isDeepStrictEqual(restored,{data,report:before})) throw Error('Écart de restauration');
      result={...summary,restored:true,diagnostics:restored.report};
    } finally {
      key.fill(0);
      if (existsSync(path)) unlinkSync(path);
      rmdirSync(dir);
    }
  }
  console.log(JSON.stringify({mode:'demo',result},null,2));
}
