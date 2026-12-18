import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';
import {inspectModules,type State,type ModuleId} from '../../server/admin/extensions';

type Registry=State & {context:string};
export function ExtensionRegistry({user,id}:{user:User;id:ModuleId}){
  const [registry,setRegistry]=useState<Registry|null>(null);
  const [message,setMessage]=useState('Registre privé non consulté.');
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  useEffect(()=>setConfirm(false),[id]);
  const list=registry?inspectModules(registry):[];
  const item=list.find(m=>m.id===id);
  const blockers=item?.enabled?list.filter(m=>m.enabled&&m.requires.some(dep=>dep===id)).map(m=>m.id):item?.missing??[];
  const allowed=!!item&&id!=='core'&&!blockers.length;
  const action=item?.enabled?'Désactiver':'Activer';

  async function request(write:boolean){
    if(pending.current||auth.currentUser!==user||(write&&(!allowed||!confirm||!registry)))return;
    const controller=new AbortController();
    pending.current=controller;
    const timeout=setTimeout(()=>controller.abort(),12000);
    setBusy(true);setMessage(write?'Enregistrement…':'Lecture…');setConfirm(false);
    let failure=write?'Modification non confirmée. Rechargez le registre.':'Registre privé indisponible.';
    try{
      const token=await user.getIdToken();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      const response=await fetch('/api/admin/extensions',{
        method:write?'POST':'GET',cache:'no-store',redirect:'error',signal:controller.signal,
        headers:{Authorization:'Bearer '+token,...(write?{'Content-Type':'application/json'}:{})},
        body:write?JSON.stringify({context:registry!.context,revision:registry!.revision,id,enabled:!item!.enabled}):undefined
      });
      if(response.status===409)failure='Registre modifié ou dépendance bloquante. Rechargez le registre.';
      if(response.status===401||response.status===403)failure='Accès au registre refusé.';
      if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error();
      const next:Registry=await response.json();
      inspectModules(next);
      if(typeof next.context!=='string'||!/^[a-f0-9]{64}$/.test(next.context)||
        (write&&(next.context!==registry!.context||next.revision!==registry!.revision+1||
          next.active.includes(id)===item!.enabled)))throw Error();
      if(controller.signal.aborted||auth.currentUser!==user)throw Error();
      setRegistry(next);
      setMessage((write?'Modification enregistrée. ':'')+'Registre privé · révision '+next.revision);
    }catch{
      setRegistry(null);setMessage(failure);
    }finally{
      clearTimeout(timeout);pending.current=null;setBusy(false);
    }
  }
  return <>
    <button className="btn" disabled={busy} onClick={()=>request(false)}>Lire le registre</button>
    <p role="status">{message}</p>
    {item&&<>
      <p>{id} · {item.enabled?'Actif':'Inactif'}{id==='core'?' · Noyau obligatoire':
        blockers.length?' · '+(item.enabled?'Désactiver d’abord ':'Activer d’abord ')+blockers.join(', '):''}</p>
      {allowed&&!confirm&&<button className="btn" disabled={busy} onClick={()=>setConfirm(true)}>{action} {id}</button>}
      {allowed&&confirm&&<>
        <p>{action} {id} dans le registre privé ? Ce choix s’applique aux services raccordés, dont le CMS privé.</p>
        <button className="btn" disabled={busy} onClick={()=>request(true)}>Confirmer</button>
        <button className="btn" disabled={busy} onClick={()=>setConfirm(false)}>Annuler</button>
      </>}
    </>}
  </>;
}
