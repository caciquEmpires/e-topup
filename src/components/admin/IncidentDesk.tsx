import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import type {AppLanguage} from '../../types/client';
import {t,type TranslationKey} from '../../utils/i18n';
import {auth} from '../../firebase';
import './incidentDesk.css';

export function preferredLanguage():AppLanguage{
  try{return localStorage.getItem('etopup_lang_v1')==='es'?'es':'fr';}catch{return 'fr';}
}
type Action='claim'|'investigate'|'release';
type Row={id:string;version:number;status:'open'|'assigned'|'investigating';mine:boolean;canRelease:boolean};
type View={items:Row[];context:string;generation:number;remaining:number;observedAt:number};
type Label=Extract<TranslationKey,`incident_${string}`> extends `incident_${infer K}`?K:never;
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
function valid(v:View){
  return positive(v.generation)&&positive(v.observedAt)&&v.observedAt<8640000000000000&&
    positive(v.remaining)&&v.remaining<=60000&&typeof v.context==='string'&&/^[a-f0-9]{64}$/.test(v.context)&&
    Array.isArray(v.items)&&v.items.length<=12&&new Set(v.items.map(r=>r.id)).size===v.items.length&&
    v.items.every(r=>typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(r.id)&&
      Number.isSafeInteger(r.version)&&r.version>=0&&typeof r.mine==='boolean'&&typeof r.canRelease==='boolean'&&
      (r.status==='open'?!r.mine&&!r.canRelease:['assigned','investigating'].includes(r.status)));
}
function allowed(r:Row,action:Action){
  if(action==='claim')return r.status==='open';
  if(action==='investigate')return r.mine&&r.status==='assigned';
  return r.status!=='open'&&r.canRelease;
}
export function IncidentDesk({user,lang}:{user:User;lang:AppLanguage}){
  const tr=(key:Label)=>t(lang,`incident_${key}`);
  const [view,show]=useState<View|null>(null);
  const [selected,choose]=useState('');
  const [state,set]=useState<Label>('loading');
  const [confirm,ask]=useState<Action|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef<AbortController|null>(null);
  const expiry=useRef<number|undefined>(undefined);
  const deadline=useRef(0);
  const detail=useRef<HTMLElement>(null);
  const row=view?.items.find(r=>r.id===selected)??view?.items[0];
  const waiting=view?.items.filter(r=>r.status==='open').length??0;
  const busy=state==='loading'||state==='saving';
  const status=(r:Row)=>tr(r.status==='open'?'waiting':r.status);
  function clear(reason:Label){
    clearTimeout(expiry.current);
    deadline.current=0;
    dialog.current?.close();ask(null);show(null);set(reason);
  }
  async function load(action?:Action){
    if(pending.current)return;
    if(auth.currentUser!==user)return clear('denied');
    if(action&&(!row||!view||!allowed(row,action)||performance.now()>=deadline.current))return clear('expired');
    const req=new AbortController();
    pending.current=req;
    clear(action?'saving':'loading');
    const timer=setTimeout(()=>req.abort(),15000);
    const start=performance.now();
    try{
      const token=await user.getIdToken();
      if(req.signal.aborted||auth.currentUser!==user)throw Error();
      const response=await fetch('/api/admin/supply-incidents',{
        signal:req.signal,cache:'no-store',credentials:'omit',redirect:'error',method:action?'POST':'GET',
        headers:{Authorization:'Bearer '+token,...(action?{'Content-Type':'application/json'}:{})},
        body:action?JSON.stringify({id:row!.id,action,context:view!.context,generation:view!.generation,version:row!.version}):undefined
      });
      if(pending.current!==req)return;
      if(auth.currentUser!==user||[401,403].includes(response.status))return clear('denied');
      if(response.status===409)return clear('conflict');
      if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error();
      const data=await response.json();
      if(pending.current!==req)return;
      if(auth.currentUser!==user)return clear('denied');
      if(data.stale===true)return clear('expired');
      if(req.signal.aborted||data.stale!==false||!valid(data))throw Error();
      // The server clock is authoritative. Subtract the entire request duration conservatively.
      deadline.current=start+data.remaining;
      const ttl=deadline.current-performance.now();
      if(ttl<=0)return clear('expired');
      expiry.current=window.setTimeout(()=>clear('expired'),ttl);
      show(data);set(action?'saved':'valid');
    }catch{
      if(pending.current===req)clear(auth.currentUser!==user?'denied':action?'uncertain':'error');
    }finally{
      clearTimeout(timer);
      if(pending.current===req)pending.current=null;
    }
  }
  useEffect(()=>{
    void load();
    function hide(){
      if(document.hidden){
        pending.current?.abort();pending.current=null;
        clear('expired');
      }
    }
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      pending.current?.abort();pending.current=null;clearTimeout(expiry.current);
    };
  },[user]);
  useEffect(()=>{if(confirm)dialog.current?.showModal();},[confirm]);
  return <div className="incident-desk">
    <div className="ic-kicker"><a href="#suppliers">{tr('crumb')}</a></div>
    <h1>{tr('title')}</h1><p className="ic-muted">{tr('intro')}</p>
    {view&&auth.currentUser===user?<div>
      <div className="ic-counts">{([['total',view.items.length],['waiting',waiting],['working',view.items.length-waiting]] as const)
        .map(([name,n])=><div className="panel" key={name}><span className="ic-muted">{tr(name)}</span><strong>{n}</strong></div>)}</div>
      <p className="ic-muted">● {tr('valid')} · {new Date(view.observedAt).toLocaleTimeString(lang,{timeZone:'UTC'})} UTC</p>
      <div className="ic-layout">
        <section className="panel"><h2>{tr('list')}</h2>
          {!row&&<p>{tr('empty')}</p>}
          {view.items.map(item=><button type="button" className="ic-item" key={item.id} aria-pressed={row===item}
            onClick={()=>{choose(item.id);set('valid');if(matchMedia('(max-width:850px)').matches)detail.current?.focus();}}>
            <span className="ic-line"><strong>{item.id}</strong><span className="ic-pill">{status(item)}</span></span>
            <span className="ic-muted">{tr(item.mine?'mine':item.status==='open'?'free':'taken')}</span>
          </button>)}
        </section>
        <section className="panel" ref={detail} tabIndex={-1} aria-label={tr('detail')}>{row?<>
          <div className="ic-kicker">{tr('detail')}</div><h2>{row.id}</h2><span className="ic-pill">{status(row)}</span>
          <hr/><p><strong>{tr('assignment')}</strong></p><p className="ic-muted">{tr(row.mine?'you':row.status==='open'?'available':'other')}</p>
          <div className="ic-actions">{(['claim','investigate','release'] as const).filter(a=>allowed(row,a)).map(a=>
            <button key={a} type="button" className={a==='release'?'btn':'btn primary'} onClick={()=>ask(a)}>{tr(a)}</button>)}</div>
          {!row.mine&&row.status!=='open'&&!row.canRelease&&<p className="ic-muted">{tr('locked')}</p>}
          <div className="ic-note">{tr('note')}</div>
        </>:<h2>{tr('none')}</h2>}</section>
      </div>
    </div>:<p className="ic-note" role={busy?'status':'alert'}>{tr(state)}</p>}
    <div className="ic-actions">
      {!busy&&state!=='denied'&&<button type="button" className="btn" onClick={()=>load()}>{tr('refresh')}</button>}
      <span role="status">{state==='saved'&&tr('saved')}</span>
    </div>
    {confirm&&row&&<dialog ref={dialog} aria-labelledby="ic-question" onCancel={()=>ask(null)}>
      <h2 id="ic-question">{tr('confirm')}</h2><strong>{row.id}</strong>
      <div className="ic-actions"><button type="button" className="btn" onClick={()=>{dialog.current?.close();ask(null);}}>{lang==='es'?'Cancelar':'Annuler'}</button>
        <button type="button" className="btn primary" onClick={()=>load(confirm)}>{tr(confirm)}</button></div>
    </dialog>}
  </div>;
}
