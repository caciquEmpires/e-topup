import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';
import {validateSite,type Site} from '../../server/admin/content';

type Page=Site['pages'][number];
type Copy=Page['title'];
type Edition={context:string;generation:number;registryRevision:number;
  data:{draft:null|{revision:number;site:Site};assets:string[]}};
const blank=()=>({fr:'',es:''});
const pageFor=(slug:string):Page=>({slug,title:blank(),sections:[{kind:'text',body:blank()}]});
const initial=():Site=>({theme:'light',pages:[pageFor('accueil')],menu:[]});
const safeAsset=(name:string)=>/^\/assets\/aistudio\/[a-zA-Z0-9_-]+\.(png|webp|jpe?g)$/i.test(name);
const field={width:'100%',background:'var(--surface)',color:'inherit',border:'1px solid var(--field)',borderRadius:8,padding:8};
function reorder<T>(items:T[],index:number,delta:number){
  const to=index+delta;
  if(to>=0&&to<items.length)[items[index],items[to]]=[items[to],items[index]];
}

export function AppearanceEditor({user}:{user:User}){
  const [version,setVersion]=useState<Edition|null>(null);
  const [site,setSite]=useState<Site|null>(null);
  const [index,select]=useState(0);
  const [lang,language]=useState<'fr'|'es'>('fr');
  const [slug,setSlug]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,say]=useState('');
  const [dirty,mark]=useState(false);
  const [discard,confirmDiscard]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    setSite(null);setVersion(null);mark(false);setBusy(false);say('');setSlug('');
    return ()=>{pending.current?.abort();pending.current=null;};
  },[user]);

  async function request(save:boolean){
    if(pending.current||auth.currentUser!==user)return;
    if(!save&&dirty&&!discard){confirmDiscard(true);return;}
    let clean:Site|undefined;
    if(save){
      if(!site||!version||!dirty)return;
      try{clean=validateSite(site,new Set(version.data.assets));}
      catch{say('Vérifiez les textes FR et ES, les liens, les médias et la limite de 32 000 octets.');return;}
    }
    const controller=new AbortController();
    pending.current=controller;
    const timer=setTimeout(()=>controller.abort(),15000);
    setBusy(true);confirmDiscard(false);say('Traitement…');
    let error=save?'Enregistrement non confirmé. Vérifiez le brouillon avant de réessayer.':'Éditeur privé indisponible.';
    try{
      const token=await user.getIdToken();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      const res=await fetch('/api/admin/studio'+(save?'':'?view=draft'),{
        method:save?'POST':'GET',headers:{Authorization:'Bearer '+token,...(save?{'Content-Type':'application/json'}:{})},
        credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
        body:save?JSON.stringify({context:version!.context,generation:version!.generation,
          registryRevision:version!.registryRevision,command:{action:'save',site:clean}}):undefined
      });
      if(res.status===401||res.status===403){
        if(pending.current===controller){setVersion(null);setSite(null);mark(false);setSlug('');}
        error='Accès au brouillon refusé.';
      }
      if(res.status===409)error='Conflit de version, de module ou de contenu. Copiez vos modifications avant de recharger.';
      if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error();
      const data=await res.json();
      if(controller.signal.aborted||auth.currentUser!==user||!Number.isSafeInteger(data.generation)||
        !Number.isSafeInteger(data.registryRevision))throw Error();
      if(save&&version&&clean){
        if(data.generation!==version.generation+1||data.registryRevision!==version.registryRevision||
          data.revision!==(version.data.draft?.revision??0)+1)throw Error();
        setSite(clean);
        setVersion({...version,generation:data.generation,data:{...version.data,draft:{revision:data.revision,site:clean}}});
        say('Brouillon enregistré. La boutique publique reste inchangée.');
      }else{
        if(typeof data.context!=='string'||!/^[a-f0-9]{64}$/.test(data.context)||
          !Array.isArray(data.data.assets)||!data.data.assets.every((x:unknown)=>typeof x==='string'))throw Error();
        const draft=data.data.draft;
        if(draft!==null&&!Number.isSafeInteger(draft.revision))throw Error();
        const restored=draft===null?initial():validateSite(draft.site,new Set(data.data.assets));
        setVersion(data);setSite(restored);select(0);setSlug('');say(draft?'Brouillon chargé.':'Créez votre première page privée.');
      }
      mark(false);
    }catch{
      if(pending.current===controller)say(error);
    }finally{
      clearTimeout(timer);
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }

  function edit(apply:(next:Site,p:Page)=>void){
    if(!site||busy)return;
    const next=structuredClone(site);
    apply(next,next.pages[index]);
    setSite(next);mark(true);confirmDiscard(false);say('');
  }
  const page=site?.pages[index];
  const menuIndex=site?.menu.findIndex(m=>m.slug===page?.slug)??-1;
  const assets=version?.data.assets.filter(safeAsset)??[];
  const go=(id:string)=>{const i=site?.pages.findIndex(p=>p.slug===id);if(i!==undefined&&i>=0)select(i);};
  function button(label:string,click:()=>void,disabled=false){
    return <button className="btn" type="button" disabled={busy||disabled} onClick={click}>{label}</button>;
  }
  function copy(label:string,value:Copy,max:number,update:(p:Page,s:Site)=>Copy){
    return <div>{(['fr','es'] as const).map(code=><label key={code}>{label} {code.toUpperCase()}
      <textarea aria-label={label+" "+code.toUpperCase()} rows={max>160?3:1} style={field} lang={code} maxLength={max} value={value[code]}
        onChange={e=>edit((s,p)=>{update(p,s)[code]=e.target.value;})}/>
    </label>)}</div>;
  }
  return <>
    <h2>Éditeur de la boutique privée</h2>
    <p>Les changements restent locaux jusqu’à l’enregistrement. Quitter ce panneau efface les modifications non enregistrées.</p>
    {button(discard?'Abandonner et recharger':'Charger le brouillon',()=>request(false))}
    {discard&&button('Continuer la saisie',()=>confirmDiscard(false))}
    <p role="status">{message}</p>
    {site&&page&&version&&auth.currentUser===user&&<>
      <p>Révision {version.data.draft?.revision??0} · {dirty?'Modifications locales':'Version chargée'}</p>
      <fieldset disabled={busy} style={{width:'100%',minWidth:0}}>
        <legend>Pages et navigation</legend>
        {site.pages.map((p,i)=><button type="button" className="btn" key={p.slug} aria-pressed={index===i}
          onClick={()=>select(i)}>{p.slug}</button>)}
        <div><label>Adresse de la nouvelle page<input style={field} value={slug} maxLength={60}
          onChange={e=>setSlug(e.target.value)}/></label>
          {button('Ajouter la page',()=>{
            edit(s=>s.pages.push(pageFor(slug)));select(site.pages.length);setSlug('');
          },site.pages.length>=30||!/^[a-z0-9-]{1,60}$/.test(slug)||['admin','api','checkout','wallet'].includes(slug)||site.pages.some(p=>p.slug===slug))}
        </div>
        <h3>Page · {page.slug}</h3>
        {copy('Titre',page.title,100,p=>p.title)}
        {menuIndex<0?button('Ajouter au menu',()=>edit((s,p)=>s.menu.push({slug:p.slug,
          rank:s.menu.length?Math.max(...s.menu.map(m=>m.rank))+1:0,label:{fr:p.title.fr.slice(0,60),es:p.title.es.slice(0,60)}})),site.menu.length>=15):
          <>
            {copy('Menu',site.menu[menuIndex].label,60,(_,s)=>s.menu[menuIndex].label)}
            {[-1,1].map(delta=><span key={delta}>{button(delta<0?'Avancer dans le menu':'Reculer dans le menu',
              ()=>edit(s=>{reorder(s.menu,menuIndex,delta);s.menu.forEach((m,i)=>m.rank=i);}),
              menuIndex+delta<0||menuIndex+delta>=site.menu.length)}</span>)}
            {button('Retirer du menu',()=>edit(s=>s.menu.splice(menuIndex,1)))}
          </>}
        {page.sections.map((section,i)=><div key={i} style={{marginBlock:16}}>
          <h3>Section {i+1}</h3>
          {section.kind==='text'?copy('Texte',section.body,2000,p=>{const b=p.sections[i];if(b.kind==='text')return b.body;throw Error();}):
           section.kind==='shop'?<>
             {copy('Libellé',section.label,60,p=>{const b=p.sections[i];if(b.kind==='shop')return b.label;throw Error();})}
             <label>Catégorie<select value={section.category} onChange={e=>edit((_,p)=>{
               const b=p.sections[i];if(b.kind==='shop')b.category=e.target.value==='gift_cards'?'gift_cards':'topup_game';
             })}><option value="gift_cards">Cartes cadeaux</option><option value="topup_game">Recharges de jeux</option></select></label>
           </>:<>
             {copy('Texte alternatif',section.alt,160,p=>{const b=p.sections[i];if(b.kind==='banner')return b.alt;throw Error();})}
             <label>Média autorisé<select value={section.asset} onChange={e=>edit((_,p)=>{
               const b=p.sections[i];if(b.kind==='banner')b.asset=e.target.value;
             })}>{assets.map(a=><option value={a} key={a}>{a.split('/').pop()}</option>)}</select></label>
             <label>Page cible<select value={section.target} onChange={e=>edit((_,p)=>{
               const b=p.sections[i];if(b.kind==='banner')b.target=e.target.value;
             })}>{site.pages.map(p=><option key={p.slug}>{p.slug}</option>)}</select></label>
           </>}
          {button('Monter',()=>edit((_,p)=>reorder(p.sections,i,-1)),i===0)}
          {button('Descendre',()=>edit((_,p)=>reorder(p.sections,i,1)),i===page.sections.length-1)}
          {button('Retirer la section',()=>edit((_,p)=>p.sections.splice(i,1)),page.sections.length===1)}
        </div>)}
        {button('Ajouter un texte',()=>edit((_,p)=>p.sections.push({kind:'text',body:blank()})),page.sections.length>=12)}
        {button('Ajouter une bannière',()=>edit((_,p)=>p.sections.push({kind:'banner',asset:assets[0],target:p.slug,alt:blank()})),!assets.length||page.sections.length>=12)}
        {button('Ajouter une catégorie',()=>edit((_,p)=>p.sections.push({kind:'shop',category:'gift_cards',label:blank()})),page.sections.length>=12)}
        <p>{assets.length} médias locaux compatibles</p>
        {button(site.theme==='dark'?'Choisir le thème clair':'Choisir le thème sombre',()=>edit(s=>{s.theme=s.theme==='dark'?'light':'dark';}))}
      </fieldset>
      <h2>Aperçu local · {lang.toUpperCase()}</h2>
      {button('Français',()=>language('fr'))}{button('Español',()=>language('es'))}
      <div lang={lang} style={{...field,background:site.theme==='dark'?'#171717':'#FFFFFF',color:site.theme==='dark'?'#FFFFFF':'#171717'}}>
        {site.menu.map(m=><button key={m.slug} type="button" className="btn" style={{background:"transparent",color:"inherit"}} onClick={()=>go(m.slug)}>{m.label[lang]||m.slug}</button>)}
        <h3>{page.title[lang]}</h3>
        {page.sections.map((b,i)=>b.kind==='text'?<p key={i} style={{whiteSpace:'pre-wrap'}}>{b.body[lang]}</p>:
          b.kind==='shop'?<p key={i}>{b.label[lang]} · {b.category==='gift_cards'?'Cartes cadeaux':'Recharges de jeux'}</p>:
          <button key={i} type="button" aria-label={b.alt[lang]||b.target} onClick={()=>go(b.target)}>
            {assets.includes(b.asset)?<img style={{maxWidth:'100%',maxHeight:180}} src={b.asset} alt={b.alt[lang]}/>:b.alt[lang]}
          </button>)}
      </div>
      {button('Enregistrer le brouillon',()=>request(true),!dirty)}
    </>}
  </>;
}
