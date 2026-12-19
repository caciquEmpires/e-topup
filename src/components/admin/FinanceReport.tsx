import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';
import type {reconcile} from '../../server/admin/walletReport';

type Row=ReturnType<typeof reconcile>;
const fields=['opening','credits','debits','expected','actual','difference'] as const;
type Report={asOf:string;currency:string;rows:Row[];
  totals:Pick<Row,typeof fields[number]|'status'>&{count:number;review:number;matched:number}};
const labels:Record<string,string>={before:'solde initial incohérent',after:'solde final incohérent',
  overdraft:'solde négatif','last-entry':'dernière écriture incohérente',balance:'écart de solde'};

function consistent({rows,totals:t,currency,asOf}:Report){
  if(typeof asOf!=='string'||new Date(asOf).toISOString()!==asOf||!['USD','HTG','DOP'].includes(currency)||
    !Array.isArray(rows)||!rows.length||rows.length>30||t.count!==rows.length)return false;
  const valid=(x:string)=>typeof x==='string'&&/^-?\d{1,22}\.\d{2}$/.test(x);
  const cents=(x:string)=>BigInt(x.replace('.',''));
  if(!rows.every(r=>r.currency===currency&&Array.isArray(r.anomalies)&&
    r.anomalies.every(a=>typeof a==='string'&&Object.hasOwn(labels,a))&&
    r.status===(r.anomalies.length?'review':'matched')&&fields.every(k=>valid(r[k]))&&
    cents(r.expected)===cents(r.opening)+cents(r.credits)-cents(r.debits)&&
    cents(r.difference)===cents(r.actual)-cents(r.expected)&&
    (cents(r.difference)!==0n)===r.anomalies.includes('balance')))return false;
  const review=rows.filter(r=>r.status==='review').length;
  return t.review===review&&t.matched===rows.length-review&&t.status===(review?'review':'matched')&&
    fields.every(k=>valid(t[k])&&cents(t[k])===rows.reduce((n,r)=>n+cents(r[k]),0n));
}

// Only accept the exact audited rows shown in the preview, in the same order.
function matches(csv:string,report:Report){
  const lines=csv.split('\r\n');
  return lines.length===report.rows.length+2&&lines.at(-1)===''&&
    lines[0]==='currency,opening,credits,debits,expected,actual,difference,status,anomalies'&&
    report.rows.every((r,i)=>lines[i+1]===
      [r.currency,...fields.map(k=>r[k]),r.status,r.anomalies.join('|')].join(','));
}

export function FinanceReport({user}:{user:User}){
  const [report,setReport]=useState<Report|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{setReport(null);return ()=>{pending.current?.abort();pending.current=null;};},[user]);

  async function request(preview:Report|null){
    if(pending.current)return;
    const controller=new AbortController();
    pending.current=controller;
    const active=()=>pending.current===controller&&!controller.signal.aborted&&auth.currentUser===user;
    const timer=setTimeout(()=>controller.abort(),15000);
    setBusy(true);
    setMessage(preview?'Vérification de l’export…':'Vérification du relevé…');
    if(!preview)setReport(null);
    let failure='Service de rapprochement indisponible.';
    try{
      if(!active())throw Error();
      const token=await user.getIdToken();
      if(!active())throw Error();
      const res=await fetch('/api/admin/finance/wallets'+(preview?'/export':''),{
        method:preview?'POST':'GET',headers:{Authorization:'Bearer '+token},
        cache:'no-store',redirect:'error',credentials:'omit',signal:controller.signal});
      if(!res.ok){
        if(res.status===401)failure='Session expirée. Reconnectez-vous.';
        if(res.status===403)failure=preview?'Export refusé. Vérifiez vos droits et votre authentification renforcée.':'Accès au relevé refusé.';
        if(res.status===409)failure='Inventaire incomplet. Rapprochement bloqué.';
        throw Error();
      }
      const type=res.headers.get('content-type')?.split(';')[0];
      if(!preview){
        if(type!=='application/json')throw Error();
        const data:Report=await res.json();
        if(!active()||!consistent(data))throw Error();
        setReport(data);
        setMessage('');
      }else{
        failure='Export incompatible avec le relevé. Rechargez le rapprochement.';
        const csv=await res.text();
        if(!active()||type!=='text/csv'||res.headers.get('x-report-as-of')!==preview.asOf||
          !matches(csv,preview))throw Error();
        const link=document.createElement('a');
        link.download='rapprochement-'+preview.currency+'.csv';
        link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
        try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(link.href),1000);}
        setMessage('Téléchargement demandé.');
      }
    }catch{
      if(pending.current===controller){setReport(null);setMessage(failure);}
    }finally{
      clearTimeout(timer);
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }

  const t=report?.totals;
  return <>
    <h2>Rapprochement des portefeuilles</h2>
    <p>Le périmètre et la devise sont fixés par vos droits. Les filtres de la synthèse ne s’appliquent pas ici.</p>
    <button type="button" className="btn" disabled={busy} onClick={()=>request(null)}>Charger le rapprochement</button>
    <p role="status">{message}</p>
    {report&&t&&auth.currentUser===user&&<>
      <h3>{report.currency} · Clôture du {new Date(report.asOf).toLocaleString('fr-FR',{timeZone:'UTC'})} UTC</h3>
      <p>{t.count} portefeuilles · {t.matched} concordants · <strong>{t.review} à examiner</strong></p>
      <p>Ouverture {t.opening} · Crédits {t.credits} · Débits {t.debits}</p>
      <p>Attendu {t.expected} · Observé {t.actual} · Écart net {t.difference} {report.currency}</p>
      {report.rows.map((r,i)=>r.status==='review'&&<p key={i}>Ligne {i+1} · {r.anomalies.map(a=>labels[a]).join(', ')} · {r.difference} {r.currency}</p>)}
      <p>L’export sans identifiants exige une autorisation distincte et une authentification renforcée récente.</p>
      <button type="button" className="btn" disabled={busy} onClick={()=>request(report)}>Exporter le CSV</button>
    </>}
  </>;
}
