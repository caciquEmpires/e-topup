import {StudioMedia} from './StudioMedia';
import {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import type {renderEdition} from '../../server/admin/content';
import type {AppLanguage} from '../../types/client';
import {ETOPUP_LOGO_PATH} from '../EtopupLogo';

type Edition = NonNullable<ReturnType<typeof renderEdition>>;
type Props = {onTheme:(theme?:Edition['theme'])=>void;user:User; lang:AppLanguage; openShop:(category:'gift_cards'|'topup_game')=>void};

export function StudioShelf({user,lang,openShop,onTheme}:Props) {
  const view=new URLSearchParams(location.search).get('studio');
  const [edition,setEdition]=useState<Edition|null>();
  const [reload,refresh]=useState(0);
  const [selected,select]=useState('');
  const heading=useRef<HTMLHeadingElement>(null);
  const es=lang==='es';
  useEffect(()=>{
    if(view!=='preview' && view!=='release') return;
    const controller=new AbortController();
    const {signal}=controller;
    setEdition(undefined);
    const timeout=setTimeout(()=>{controller.abort();setEdition(null)},10000);
    async function load() {
      const token=await user.getIdToken();
      const response=await fetch('/api/admin/studio?view='+view+'&lang='+lang,{
        signal,cache:'no-store',redirect:'error',headers:{Authorization:'Bearer '+token}
      });
      if(!response.ok) throw Error();
      const {data}=await response.json();
      if(!signal.aborted) setEdition(data);
    }
    void load().catch(()=>{if(!signal.aborted)setEdition(null)}).finally(()=>clearTimeout(timeout));
    return ()=>{clearTimeout(timeout);controller.abort()};
  },[user,view,lang,reload]);
  useEffect(()=>{
    if(!edition)return;
    onTheme(edition.theme);
    return ()=>onTheme();
  },[edition,onTheme]);
  useEffect(()=>{if(selected)heading.current?.focus()},[selected]);
  if(view!=='preview' && view!=='release')return null;
  if(edition===undefined)return <p role="status">{es?'Cargando…':'Chargement…'}</p>;
  if(!edition)return <p role="status">{es?'Edición no disponible':'Édition indisponible'}</p>;
  const slug=selected || edition.menu[0]?.slug || edition.pages[0].slug;
  const page=edition.pages.find(p=>p.slug===slug);
  if(!page)return null;
  const dark=edition.theme==='dark';
  return <section aria-label={es?'Selección de la tienda':'Sélection boutique'} data-edition={edition.revision}
    className={'mb-5 rounded-xl border p-4 space-y-3 wrap-anywhere '+(dark?
      'bg-[#171717] text-white border-zinc-700':'bg-white text-[#171717] border-zinc-300')}>
    <p className="text-xs">{view==='preview'?(es?'Vista previa':'Aperçu'):(es?'Edición local':'Édition locale')} · {edition.revision}</p>
    <nav aria-label={es?'Páginas':'Pages'} className="flex flex-wrap gap-2">
      {edition.menu.map(item=><button key={item.slug} type="button" onClick={()=>select(item.slug)}
        aria-current={slug===item.slug?'page':undefined}
        className="max-w-full rounded-lg border px-3 py-2 aria-[current=page]:bg-[#C99B32] aria-[current=page]:text-[#171717]">
        {item.label}
      </button>)}
    </nav>
    <h2 tabIndex={-1} ref={heading} className="text-xl font-bold">{page.title}</h2>
    {page.sections.map((s,i)=>s.kind==='text'?<p key={i}>{s.body}</p>:s.kind==='shop'?
      <button key={i} type="button" onClick={()=>openShop(s.category)}
        className="block max-w-full rounded-lg bg-[#C99B32] px-4 py-2 text-[#171717] font-semibold">{s.label}</button>:
      s.asset===ETOPUP_LOGO_PATH && <button key={i} type="button" onClick={()=>select(s.target)}
        className="block w-full border rounded-lg bg-white text-[#171717] p-3">
        <img className="w-full h-24 object-contain" src={s.asset} alt={s.alt}/>
        <span aria-hidden="true">{s.alt} →</span>
      </button>)}
    {view==='preview' && <StudioMedia key={slug} user={user} es={es} slug={slug} revision={edition.revision}
      onSaved={()=>refresh(n=>n+1)}/>}
  </section>;
}
