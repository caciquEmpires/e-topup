import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validateSite,type Workspace} from './content.ts';

export type Editions=Pick<Workspace,'draft'|'versions'|'published'|'generation'>;
const magic=Buffer.from('ETOPUP-CMS-1');
const limit=450000;
function check(value:Editions,assets:ReadonlySet<string>){
  if(!Number.isSafeInteger(value.generation)||value.generation<1||
     !Array.isArray(value.versions)||value.versions.length>12||
     value.published!==(value.versions.at(-1)?.revision??null)||
     value.generation!==value.draft.revision+value.versions.length)
    throw Error('Historique invalide');
  let previous=0;
  for(const item of value.versions){
    if(!Number.isSafeInteger(item.revision)||item.revision<=previous||
      item.revision>value.draft.revision)throw Error('Ordre invalide');
    previous=item.revision;
  }
  if(!Number.isSafeInteger(value.draft.revision)||value.draft.revision<1||
    (previous===value.draft.revision&&!isDeepStrictEqual(value.versions.at(-1),value.draft)))
    throw Error('Brouillon invalide');
  for(const item of [...value.versions,value.draft]){
    if(!isDeepStrictEqual(validateSite(item.site,assets),item.site))throw Error('Contenu invalide');
  }
}

export function sealContent(work:Workspace,scopeId:string,assets:ReadonlySet<string>,secret:Buffer){
  const {draft,versions,published,generation}=work;
  const payload={draft,versions,published,generation};
  check(payload,assets);
  const bytes=Buffer.from(JSON.stringify(payload));
  if(bytes.length>limit)throw Error('Archive trop volumineuse');
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',secret,nonce);
  cipher.setAAD(Buffer.concat([magic,Buffer.from(scopeId)]));
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  return Buffer.concat([magic,nonce,cipher.getAuthTag(),encrypted]);
}

export function unsealContent(file:Buffer,scopeId:string,assets:ReadonlySet<string>,secret:Buffer):Editions{
  const start=magic.length;
  if(!Buffer.isBuffer(file)||file.length<=start+28||file.length>start+28+limit||
    !file.subarray(0,start).equals(magic))throw Error('Archive invalide');
  const decipher=createDecipheriv('aes-256-gcm',secret,file.subarray(start,start+12));
  decipher.setAAD(Buffer.concat([magic,Buffer.from(scopeId)]));
  decipher.setAuthTag(file.subarray(start+12,start+28));
  const data=Buffer.concat([decipher.update(file.subarray(start+28)),decipher.final()]);
  const {draft,versions,published,generation}=JSON.parse(data.toString('utf8'));
  const value={draft,versions,published,generation};
  check(value,assets);
  return value;
}
