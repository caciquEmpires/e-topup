import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';

const labels={ready:'Flux complet',partial:'Flux partiel',unavailable:'Flux indisponible',unlinked:'Aucune liaison'};
type Row={id:string;state:keyof typeof labels;pages:number;failures:number;recovered:boolean};
type View={generation:number;context:string;canSync:boolean;stale:boolean;remaining?:number;rows?:Row[]};

export function SupplyMonitor({user}:{user:User}){
  const [view,setView]=useState<View|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const pending=useRef<AbortController|null>(null);
  const expiry=useRef<number|undefined>(undefined);
  useEffect(()=>{
    setView(null);
    return ()=>{clearTimeout(expiry.current);pending.current?.abort();pending.current=null;};
  },[user]);

  async function load(sync:boolean){
    if(pending.current||auth.currentUser!==user||(sync&&(!view?.stale||!view.canSync)))return;
    clearTimeout(expiry.current);
    const controller=new AbortController();
    pending.current=controller;
    const timer=setTimeout(()=>controller.abort(),60000);
    const start=performance.now();
    setBusy(true);setView(null);setMessage(sync?'Synchronisation…':'Lecture…');
    let failure=sync?'Synchronisation non confirmée. Relisez le suivi.':'Suivi indisponible.';
    try{
      const token=await user.getIdToken();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      const response=await fetch('/api/admin/supply',{
        method:sync?'POST':'GET',cache:'no-store',redirect:'error',credentials:'omit',signal:controller.signal,
        headers:{Authorization:'Bearer '+token,...(sync?{'Content-Type':'application/json'}:{})},
        body:sync?JSON.stringify({context:view!.context,generation:view!.generation}):undefined
      });
      if(response.status===409)failure='Le suivi a changé. Relisez le relevé.';
      if(response.status===401||response.status===403)failure='Accès au suivi refusé.';
      if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error();
      const next:View=await response.json();
      if(controller.signal.aborted||auth.currentUser!==user||!Number.isSafeInteger(next.generation)||
        next.generation<0||typeof next.context!=='string'||!/^[0-9a-f]{64}$/.test(next.context)||
        typeof next.canSync!=='boolean'||typeof next.stale!=='boolean')throw Error();
      if(!next.stale){
        const ttl=Number(next.remaining)-(performance.now()-start);
        if(!Number.isSafeInteger(next.remaining)||ttl<=0||ttl>60000||!Array.isArray(next.rows)||
          next.rows.length>12||!next.rows.every(r=>typeof r.id==='string'&&Object.hasOwn(labels,r.state)&&
            Number.isSafeInteger(r.pages)&&Number.isSafeInteger(r.failures)&&typeof r.recovered==='boolean'))throw Error();
        expiry.current=window.setTimeout(()=>{setView(null);setMessage('Relevé expiré. Relisez le suivi.');},ttl);
      }
      setView(next);
      setMessage(next.stale?'Aucun relevé récent.':'Relevé nº '+next.generation+' · '+next.rows!.length+' sources');
    }catch{
      if(pending.current===controller)setMessage(failure);
    }finally{
      clearTimeout(timer);
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }

  return <>
    <h2>Surveillance des fournisseurs</h2>
    <p>La lecture consulte le dernier relevé. La synchronisation interroge les flux liés et actualise les incidents sans modifier le catalogue.</p>
    <button type="button" className="btn" disabled={busy} onClick={()=>load(false)}>Lire le suivi</button>
    <p role="status">{message}</p>
    {view&&auth.currentUser===user&&(view.stale?
      (view.canSync?<button type="button" className="btn" disabled={busy} onClick={()=>load(true)}>Synchroniser les flux</button>:<p>Synchronisation non autorisée.</p>):
      view.rows!.map(row=><p key={row.id}><strong>{row.id}</strong> · {labels[row.state]} · Pages consultées ({row.pages})
        {row.failures>0&&' · Échecs consécutifs ('+row.failures+')'}{row.recovered&&' · Flux rétabli'}</p>))}
  </>;
}
