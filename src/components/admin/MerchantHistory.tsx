import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';
import {eventKind,eventLabels,type AuditPage} from '../../server/admin/merchantEvents';

export function MerchantHistory({user}:{user:User}){
  const [filter,setFilter]=useState('');
  const selection=eventKind(filter)?eventLabels[filter]:'Toutes les actions';
  const [page,setPage]=useState<AuditPage|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    setPage(null);setBusy(false);setMessage('');
    return ()=>{pending.current?.abort();pending.current=null;};
  },[user]);

  async function read(cursor?:string){
    if(pending.current||auth.currentUser!==user)return;
    const controller=new AbortController();
    pending.current=controller;
    const timer=setTimeout(()=>controller.abort(),15000);
    const query=new URLSearchParams();
    if(filter)query.set('action',filter);
    if(cursor)query.set('cursor',cursor);
    setBusy(true);setPage(null);setMessage('Lecture du journal…');
    let error='Journal indisponible.';
    try{
      const token=await user.getIdToken();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      const res=await fetch('/api/admin/history'+(query.size?'?'+query:''),{
        headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',
        credentials:'omit',signal:controller.signal
      });
      if(res.status===401||res.status===403)error='Accès au journal refusé.';
      if(res.status===409)error='Page expirée ou périmètre modifié. Relisez le journal.';
      if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error();
      const result:AuditPage=await res.json();
      if(controller.signal.aborted||auth.currentUser!==user||!Array.isArray(result.events)||
        result.events.length>10||!result.events.every(row=>Number.isSafeInteger(row.at)&&row.at>0&&
          row.at<=8640000000000000&&(eventKind(row.action)||row.action==='other')&&(!filter||filter===row.action))||
        (result.next!==null&&(result.events.length!==10||typeof result.next!=='string'||
          !/^[A-Za-z0-9_-]{1,200}$/.test(result.next))))throw Error();
      setPage(result);
      setMessage(result.events.length?'Événements du plus récent au plus ancien · UTC':'Aucun événement pour cette sélection.');
    }catch{
      if(pending.current===controller)setMessage(error);
    }finally{
      clearTimeout(timer);
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }

  return <>
    <h2>Journal des opérations privées</h2>
    <p>Actions enregistrées dans votre périmètre marchand. Chaque page contient au plus dix événements.</p>
    <div>
      <details>
        <summary>Filtrer par type d’action · {selection}</summary>
        <fieldset disabled={busy}>
          <legend>Choisir un type d’action</legend>
          {Object.entries({'':'Toutes les actions',...eventLabels}).map(([key,label])=>
            <div key={key}><label>
              <input type="radio" name="audit-filter" value={key} checked={filter===key}
                onChange={e=>{
                  setFilter(key);setPage(null);setMessage('');
                  const details=e.target.closest('details');
                  if(details){details.open=false;details.querySelector('summary')?.focus();}
                }}/> {label}
            </label></div>)}
        </fieldset>
      </details>
    </div>
    <button type="button" className="btn" disabled={busy} onClick={()=>read()}>Lire le journal</button>
    <p role="status">{message}</p>
    {page&&auth.currentUser===user&&<>
      <div>{page.events.map(({at,action},i)=><p key={i} style={{paddingBlock:4}}>
        <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString('fr-FR',{timeZone:'UTC'})}</time>
        {' · '}{action==='other'?'Autre opération':eventLabels[action]}
      </p>)}</div>
      {page.next&&<button type="button" className="btn" disabled={busy}
        onClick={()=>read(page.next!)}>Événements précédents</button>}
    </>}
  </>;
}
