import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';

const roles={editor:'Éditeur · modifier les brouillons',reviewer:'Réviseur · gérer les incidents',
  analyst:'Analyste · rapprocher les portefeuilles'};
type Preview={expiredReviewer?:boolean;revision:number;expires:number;until:number|null;confirmation:string|null};
const date=(n:number)=>new Date(n).toLocaleString('fr-FR',{timeZone:'UTC'})+' UTC';
const validTime=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;

export function RoleManager({user}:{user:User}){
  const [uid,setUid]=useState('');
  const [role,setRole]=useState<keyof typeof roles>('editor');
  const [minutes,setMinutes]=useState(15);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    setBusy(false);setPreview(null);setUid('');setMessage('');
    return ()=>{pending.current?.abort();pending.current=null;};
  },[user]);
  useEffect(()=>{
    if(!preview)return;
    const timer=setTimeout(()=>{setPreview(null);setMessage('Vérification expirée. Recommencez.');},120000);
    return ()=>clearTimeout(timer);
  },[preview]);
  const valid=/^[a-zA-Z0-9_-]{1,128}$/.test(uid)&&uid!==user.uid;
  function clear(){setPreview(null);setMessage('');}
  async function request(write:boolean){
    if(!valid||pending.current||auth.currentUser!==user||(write&&!preview?.confirmation))return;
    const controller=new AbortController();
    pending.current=controller;
    const timer=setTimeout(()=>controller.abort(),15000);
    setBusy(true);setPreview(null);setMessage(write?'Enregistrement…':'Vérification…');
    let failure=write?'Modification non confirmée. Vérifiez de nouveau le rôle.':'Vérification indisponible.';
    try{
      const token=await user.getIdToken();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      const res=await fetch('/api/admin/roles/'+(write?'confirm':'review'),{
        method:'POST',cache:'no-store',redirect:'error',credentials:'omit',signal:controller.signal,
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({uid,role,minutes,...(write?{confirmation:preview!.confirmation}:{})})
      });
      if(res.status===401||res.status===403)failure='Accès refusé. Vérifiez les droits et le second facteur récent.';
      if(res.status===409)failure='Confirmation périmée. Vérifiez de nouveau le rôle.';
      if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error();
      const data:Preview=await res.json();
      if(auth.currentUser!==user||controller.signal.aborted||!Number.isSafeInteger(data.revision)||
        data.revision<0||!validTime(data.expires))throw Error();
      if(write){
        if(data.revision!==preview!.revision+1||data.expires!==(preview!.until??0))throw Error();
        setMessage(minutes?'Délégation enregistrée jusqu’au '+date(data.expires):'Délégation révoquée.');
      }else{
        if((minutes?typeof data.until!=='number'||!validTime(data.until):data.until!==null)||
          (data.confirmation!==null&&typeof data.confirmation!=='string'))throw Error();
        setPreview(data);setMessage('');
      }
    }catch{
      if(pending.current===controller)setMessage(failure);
    }finally{
      clearTimeout(timer);
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }
  return <>
    <h2>Gestion des rôles temporaires</h2>
    <p>Chaque délégation exige un second facteur validé depuis moins de cinq minutes. Aucun rôle proposé ne permet de publier, de payer ou d’exporter.</p>
    <fieldset disabled={busy} style={{minWidth:0,width:'100%'}} onChange={clear}>
      <legend>Destinataire et autorisation</legend>
      <label>Identifiant du collaborateur
        <input type="search" autoComplete="off" maxLength={128} value={uid} onChange={e=>setUid(e.target.value)}/>
      </label>
      {Object.entries(roles).map(([key,label])=><div key={key}><label>
        <input type="radio" name="temporary-role" checked={role===key}
          onChange={()=>setRole(key as keyof typeof roles)}/> {label}
      </label></div>)}
      <p>Durée à compter de la vérification</p>
      {[15,30,60,0].map(n=><div key={n}><label>
        <input type="radio" name="role-duration" checked={minutes===n}
          onChange={()=>setMinutes(n)}/> {n?n+' min':'Révoquer ce rôle'}
      </label></div>)}
    </fieldset>
    <button type="button" className="btn" disabled={busy||!valid} onClick={()=>request(false)}>Vérifier le rôle</button>
    <p role="status">{message}</p>
    {preview&&auth.currentUser===user&&<>
      <p>{uid} · {roles[role]} · Révision {preview.revision}</p>
      <p>{preview.expires?'Échéance enregistrée le '+date(preview.expires)+' · Accès effectif à revérifier.':'Aucune échéance enregistrée.'}</p>
      {preview.confirmation?<><p>{preview.until?'Remplacer cette échéance par le '+date(preview.until)+' ?':preview.expiredReviewer
          ?'Ce rôle a expiré. Confirmer sa révocation sans rétablir l’accès ? Les dossiers resteront attribués jusqu’à leur remise en attente.'
          :'Retirer cette délégation ?'}</p>
        <button type="button" className="btn" onClick={()=>request(true)}>{minutes?'Confirmer l’attribution':'Confirmer la révocation'}</button></>:
        <p>Aucune délégation à révoquer.</p>}
      <button type="button" className="btn" onClick={clear}>Annuler</button>
    </>}
  </>;
}
