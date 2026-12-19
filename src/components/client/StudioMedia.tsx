import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import type {Site} from '../../server/admin/content';
import {ETOPUP_LOGO_PATH} from '../EtopupLogo';

type Draft = {context?:string;registryRevision?:number;generation:number;data:{draft:{revision:number;site:Site};assets:string[]}};
type Props = {user:User;slug:string;revision:number;es:boolean;onSaved:()=>void};

export function StudioMedia({user,slug,revision,es,onSaved}:Props) {
  const [snapshot,setSnapshot]=useState<Draft>();
  const [insert,setInsert]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const lang=es?'es':'fr';
  const site=snapshot?.data.draft.site;
  const page=site?.pages.find(p=>p.slug===slug);
  const allowed=snapshot?.data.assets.includes(ETOPUP_LOGO_PATH);
  const uses=site?.pages.filter(p=>p.sections.some(s=>s.kind==='banner' && s.asset===ETOPUP_LOGO_PATH));
  const action='border rounded-lg px-3 py-2 disabled:opacity-60';
  const field='block w-full p-2 border rounded-lg bg-white text-black';
  async function request(next?:Site) {
    if(pending.current)return;
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setError('');
    const timeout=setTimeout(()=>controller.abort(),12000);
    try {
      const token=await user.getIdToken();
      const response=await fetch('/api/admin/studio'+(next?'':'?view=draft'),{
        method:next?'POST':'GET',signal:controller.signal,redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:next?JSON.stringify({context:snapshot?.context,registryRevision:snapshot?.registryRevision,generation:snapshot?.generation,command:{action:'save',site:next}}):undefined
      });
      if(!response.ok)throw Error();
      if(next){onSaved();return}
      const result:Draft=await response.json();
      if(result.data.draft.revision!==revision)throw Error();
      setSnapshot(result);
    } catch {
      setInsert(false);
      setSnapshot(undefined);
      setError(es?'Cambio no confirmado. Actualice la página.':'Modification non confirmée. Actualisez la page.');
    } finally {
      clearTimeout(timeout);
      pending.current=null;
      setBusy(false);
    }
  }
  return <aside className="border-t pt-3 space-y-3">
    {!snapshot && <button type="button" disabled={busy} className={action} onClick={()=>void request()}>
      {es?'Biblioteca de medios':'Bibliothèque de médias'}
    </button>}
    {error && <p role="alert">{error}</p>}
    {site && page && <form onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget);
      const next=structuredClone(site);
      next.theme=fields.get('theme')==='dark'?'dark':'light';
      const current=next.pages.find(p=>p.slug===slug)!;
      if(allowed && fields.has('insert')){
        current.sections.push({kind:'banner',asset:ETOPUP_LOGO_PATH,target:String(fields.get('target')),
          alt:{fr:String(fields.get('fr')),es:String(fields.get('es'))}});
      }
      void request(next);
    }}>
      <fieldset disabled={busy} className="space-y-3 min-w-0">
        <legend className="font-semibold">{es?'Borrador':'Brouillon'} · {page.title[lang]}</legend>
        <label className="block">{es?'Tema':'Thème'}
          <select className={field} name="theme" defaultValue={site.theme}>
            <option value="light">{es?'Claro':'Clair'}</option><option value="dark">{es?'Oscuro':'Sombre'}</option>
          </select>
        </label>
        {allowed && <>
          <img className="bg-white rounded-lg p-2 h-16 max-w-full object-contain" src={ETOPUP_LOGO_PATH} alt="E-TOPUP"/>
          <p>{es?'Páginas que usan el logo':'Pages utilisant le logo'} · {uses?.map(p=>p.title[lang]).join(', ') || '—'}</p>
          <label className="block"><input name="insert" type="checkbox" checked={insert} onChange={e=>setInsert(e.target.checked)} disabled={page.sections.length>=12 || site.pages.length<2}/>{' '}
            {es?'Añadir el logo como banner':'Ajouter le logo en bannière'}</label>
          <label className="block">{es?'Destino':'Destination'}
            <select className={field} disabled={!insert} name="target">{site.pages.filter(p=>p.slug!==slug).map(p=>
              <option key={p.slug} value={p.slug}>{p.title[lang]}</option>)}</select>
          </label>
          {(['fr','es'] as const).map(code=><label key={code} className="block">
            {es?'Texto alternativo':'Texte alternatif'} ({code})
            <input className={field} disabled={!insert} required={insert} name={code} maxLength={160}/>
          </label>)}
        </>}
        <button className={action} type="submit">{es?'Guardar borrador':'Enregistrer le brouillon'}</button>
      </fieldset>
    </form>}
  </aside>;
}
