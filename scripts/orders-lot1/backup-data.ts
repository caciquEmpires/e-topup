import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { inspectModules } from '../../src/server/admin/extensions.ts';
import { validateSite, type Workspace } from '../../src/server/admin/content.ts';
import { assets, demoScope } from './demo-content.ts';
import { reconcile, type Statement } from '../../src/server/admin/walletReport.ts';
import { isDeepStrictEqual } from 'node:util';

type DemoData={workspace:Workspace;wallets:Statement[]};
const header=Buffer.from('ETOPUP-DEMO-1');
function diagnose(data:DemoData) {
  const {workspace:w,wallets}=data;
  if (!isDeepStrictEqual(w.scope,demoScope) || !Number.isSafeInteger(w.generation) || w.generation<0 ||
      !Number.isSafeInteger(w.draft.revision) || w.draft.revision<1 || !Array.isArray(w.versions) ||
      w.versions.length>12 || w.published!==(w.versions.at(-1)?.revision??null) ||
      !Array.isArray(wallets) || wallets.length!==3 || new Set(wallets.map(s=>s.scope.currency)).size!==3)
    throw Error('Archive de démonstration invalide');
  inspectModules(w.modules);
  let previous=0;
  for (const v of w.versions) {
    if (!Number.isSafeInteger(v.revision) || v.revision<=previous || v.revision>w.draft.revision)
      throw Error('Chronologie invalide');
    previous=v.revision;
  }
  for (const v of [...w.versions,w.draft]) {
    if (!isDeepStrictEqual(validateSite(v.site,assets),v.site)) throw Error('Site non canonique');
  }
  return wallets.map(s=>{
    if(s.wallet.ownerUid!=='synthetic-only' || s.scope.entity!=='demo-entity' ||
        !['USD','HTG','DOP'].includes(s.scope.currency)) throw Error('Hors démonstration');
    return reconcile(s);
  });
}
export function saveDemo(path:string,data:DemoData,key:Buffer) {
  const report=diagnose(data);
  const plain=Buffer.from(JSON.stringify(data));
  if(plain.length>600000) throw Error('Archive trop grande');
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(header);
  const body=Buffer.concat([cipher.update(plain),cipher.final()]);
  writeFileSync(path,Buffer.concat([header,iv,cipher.getAuthTag(),body]),{flag:'wx',mode:0o600});
  return report;
}
export function restoreDemo(path:string,key:Buffer) {
  const stat=statSync(path);
  if(!stat.isFile() || stat.size>600000+header.length+28) throw Error('Format invalide');
  const file=readFileSync(path);
  const offset=header.length;
  if(file.length<=offset+28 || !file.subarray(0,offset).equals(header)) throw Error('En-tête invalide');
  const decipher=createDecipheriv('aes-256-gcm',key,file.subarray(offset,offset+12));
  decipher.setAAD(header);
  decipher.setAuthTag(file.subarray(offset+12,offset+28));
  const parsed=JSON.parse(Buffer.concat([decipher.update(file.subarray(offset+28)),decipher.final()]).toString('utf8')) as DemoData;
  return {data:parsed,report:diagnose(parsed)};
}
