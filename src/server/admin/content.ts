import type { AppLanguage, AppTheme } from '../../types/client.ts';
import { authorize, type Policy, type Operator, type Scope } from './access.ts';
import { inspectModules, modules, setModule, type ModuleId, type State } from './extensions.ts';

type Copy = Record<AppLanguage,string>;
type Section = {kind:'shop';category:'gift_cards'|'topup_game';label:Copy} | {kind:'text';body:Copy} | {kind:'banner';asset:string;alt:Copy;target:string};
type Page = {slug:string;title:Copy;sections:Section[]};
export type Site = {theme:AppTheme;pages:Page[];menu:{slug:string;rank:number;label:Copy}[]};
type Edition = {revision:number;site:Site};
export type Workspace = {
  scope:Scope; modules:State; draft:Edition; versions:Edition[]; published:number|null; generation:number;
};
export type Command = {action:'save';site:Site} | {action:'publish'} |
  {action:'restore';revision:number} | {action:'toggle';id:ModuleId;enabled:boolean};

const clean = (s:string,max:number) => {
  if (typeof s !== 'string' || !s.trim() || s.length > max || /[<>\u0000-\u0008]/.test(s)) throw Error('Texte invalide');
  return s.trim();
};
const copy = (input:Copy,max:number) => ({fr:clean(input.fr,max),es:clean(input.es,max)});
export function validateSite(site:Site, assets:ReadonlySet<string>): Site {
  if (!site || !['light','dark'].includes(site.theme) || !Array.isArray(site.pages) || !site.pages.length ||
      site.pages.length>30 || !Array.isArray(site.menu) || site.menu.length>15) throw Error('Site invalide');
  const slugs = new Set(site.pages.map(p=>p.slug));
  if (slugs.size!==site.pages.length || [...slugs].some(s=>typeof s!=='string'|| !/^[a-z0-9-]{1,60}$/.test(s) ||
      ['admin','api','checkout','wallet'].includes(s))) throw Error('Chemin réservé ou répété');
  const pages = site.pages.map(p=>{
    if (!Array.isArray(p.sections) || p.sections.length>12 || !p.sections.length) throw Error('Sections invalides');
    const sections = p.sections.map((s):Section=>{
      if (s.kind==='shop') {
        if (s.category!=='gift_cards' && s.category!=='topup_game') throw Error('Catégorie indisponible');
        return {kind:s.kind,category:s.category,label:copy(s.label,60)};
      }
      if (s.kind==='text') return {kind:s.kind,body:copy(s.body,2000)};
      if (s.kind!=='banner' || !assets.has(s.asset) || !slugs.has(s.target)) throw Error('Bannière invalide');
      return {kind:s.kind,asset:s.asset,target:s.target,alt:copy(s.alt,160)};
    });
    return {slug:p.slug,title:copy(p.title,100),sections};
  });
  const ranks = new Set<number>(), seen = new Set<string>();
  const menu = site.menu.map(m=>{
    if (!slugs.has(m.slug) || seen.has(m.slug) || !Number.isSafeInteger(m.rank) || m.rank<0 ||
        ranks.has(m.rank)) throw Error('Navigation ambiguë');
    ranks.add(m.rank); seen.add(m.slug);
    return {slug:m.slug,rank:m.rank,label:copy(m.label,60)};
  }).sort((a,b)=>a.rank-b.rank);
  const value = {theme:site.theme,menu,pages};
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength>32000) throw Error('Contenu trop volumineux');
  return value;
}

export function change(current:Workspace, expected:number, cmd:Command, actor:Operator,
  policy:Policy|undefined, now:number, assets:ReadonlySet<string>): Workspace {
  if (!Number.isSafeInteger(expected) || expected!==current.generation) throw Error('Version périmée');
  const next = structuredClone(current);
  const {scope}=current;
  if (cmd.action==='toggle') {
    next.modules=setModule(current.modules,current.modules.revision,cmd.id,cmd.enabled,actor,policy,scope,now);
    if(next.modules===current.modules) return current;
  } else {
    authorize(policy,actor,cmd.action==='publish'?'cms.publish':'cms.edit',scope,now);
    inspectModules(current.modules);
    if (!current.modules.active.includes('pages')) throw Error('Pages désactivées');
    if (cmd.action==='publish') {
      if (!current.modules.active.includes('storefront')) throw Error('Boutique désactivée');
      if (current.published===current.draft.revision) return current;
      if (current.versions.length>=12) throw Error('Capacité des versions atteinte');
      next.versions.push({revision:current.draft.revision,site:validateSite(current.draft.site,assets)});
      next.published=current.draft.revision;
    } else {
      const site=cmd.action==='save'?cmd.site:cmd.action==='restore'?
        current.versions.find(v=>v.revision===cmd.revision)?.site:null;
      if (!site || !current.modules.active.includes('navigation') || !current.modules.active.includes('media'))
        throw Error('Contenu ou dépendance indisponible');
      next.draft={revision:current.draft.revision+1,site:validateSite(site,assets)};
    }
  }
  next.generation++;
  return next;
}

export function renderEdition(work:Workspace, lang:AppLanguage, preview:boolean, assets:ReadonlySet<string>) {
  inspectModules(work.modules);
  if (!['fr','es'].includes(lang) || !work.modules.active.includes('storefront')) return null;
  const edition=preview ? work.draft : work.versions.find(x=>x.revision===work.published);
  if(!edition) return null;
  const {theme,menu,pages}=validateSite(edition.site,assets);
  return {revision:edition.revision,theme,menu:menu.map(m=>({slug:m.slug,label:m.label[lang]})),
    pages:pages.map(p=>({slug:p.slug,title:p.title[lang],sections:p.sections.map(s=>s.kind==='shop'?
      {kind:s.kind,category:s.category,label:s.label[lang]}:s.kind==='text'?
      {kind:s.kind,body:s.body[lang]}:{kind:s.kind,asset:s.asset,target:s.target,alt:s.alt[lang]})}))};
}

export function startWorkspace(scope:Scope,site:Site,assets:ReadonlySet<string>):Workspace {
  return {scope:structuredClone(scope),modules:{active:[...modules],revision:0},draft:{revision:1,site:validateSite(site,assets)},
    versions:[],published:null,generation:0};
}
