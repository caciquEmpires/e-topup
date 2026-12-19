import {t} from '../../utils/i18n';
import {AppearanceEditor} from './AppearanceEditor';
import {RoleManager} from './RoleManager';
import {MerchantHistory} from './MerchantHistory';
import {SupplyMonitor} from './SupplyMonitor';
import {FinanceReport} from './FinanceReport';
import {useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {auth} from '../../firebase';
import {ExtensionRegistry} from './ExtensionRegistry';
import {inspectModules, modules} from '../../server/admin/extensions';
import {currencies, useClientWalletBalance, useMerchantOrderCount, defaultCommercialFilters, type MerchantCurrency} from './adminMetrics';

export const panels = {
  finance:'Finances', suppliers:'Fournisseurs', appearance:'Apparence',
  extensions:'Extensions', users:'Utilisateurs', tools:'Outils'
};
export type Panel = keyof typeof panels;
export const isPanel = (value:string): value is Panel => Object.hasOwn(panels,value);
const unavailable = 'Indisponible';
function display(n:number|null|'loading') {
  return n === null ? unavailable : n === 'loading' ? 'Chargement…' : n.toLocaleString('fr-FR');
}

function Finance({user}:{user:User}) {
  const uid=user.uid;
  const [currency, change] = useState<MerchantCurrency>('DOP');
  const [days, period] = useState<7|30|90>(30);
  const count = useMerchantOrderCount(uid,{...defaultCommercialFilters,currency,days});
  const balance = useClientWalletBalance(uid,currency);
  return <>
    <h2>Synthèse par devise</h2>
    <label>Devise <select value={currency} onChange={e=>{change(e.target.value as MerchantCurrency)}}>
      {currencies.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Période des commandes <select value={days} onChange={e=>{period(Number(e.target.value) as 7|30|90)}}>
      {[7,30,90].map(d=><option key={d} value={d}>{d} jours</option>)}</select></label>
    <div aria-live="polite">
      <p>Commandes du marchand · <strong>{display(count)}</strong></p>
      <p>Solde actuel cumulé des portefeuilles clients · <strong>{display(balance)} {typeof balance==='number' && currency}</strong></p>
    </div>
    <p>Le solde couvre toutes les périodes.</p>
    <a className="btn" href="#deposits">Examiner les dépôts</a>
    <FinanceReport key={uid} user={user}/>
    <a className="btn" href="#history">Historique marchand</a>
  </>;
}

const endpoints = {hexz:'/api/hexz/status',health:'/api/health',stripe:'/api/stripe/config'};
function Probe({kind,user}:{kind:keyof typeof endpoints;user:User}){
  const [result,show]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function run(){
    if(pending.current || auth.currentUser?.uid!==user.uid)return;
    const controller=new AbortController();
    pending.current=controller;
    show('Vérification…');
    const timer=setTimeout(()=>controller.abort(),12000);
    try {
      const headers:Record<string,string>={};
      if(kind==='hexz') headers.Authorization='Bearer '+await user.getIdToken();
      const response=await fetch(endpoints[kind],{headers,cache:'no-store',redirect:'error',signal:controller.signal});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(auth.currentUser?.uid!==user.uid||controller.signal.aborted)return;
      if(kind==='health')show(data.ok===true?'Serveur disponible':unavailable);
      if(kind==='stripe')show(data.active===false?'Stripe désactivé':data.active===true?'Attention, Stripe signalé actif':unavailable);
      if(kind==='hexz'){
        const amount=(v:unknown)=>typeof v==='string' && /^\d+(\.\d+)?$/.test(v) && /^[A-Z]{3}$/.test(data.currency) ? v+' '+data.currency:unavailable;
        show(data.configured===false?'HEXZ non configuré':data.connected!==true?'Connexion non confirmée':
          [data.sandbox?'HEXZ · test':'HEXZ · connecté','Disponible : '+amount(data.availableBalance),'Réservé : '+amount(data.heldBalance)].join(' · '));
      }
    }catch{show('Vérification impossible. Vérifiez la session ou réessayez.')}
    finally{clearTimeout(timer);pending.current=null;}
  }
  return <div><button className="btn" disabled={result==='Vérification…'} onClick={run}>
    {{hexz:'Consulter HEXZ',health:'Tester le serveur',stripe:'Vérifier le statut Stripe'}[kind]}
  </button> <span role="status">{result}</span></div>;
}

const definitions=inspectModules({revision:0,active:[...modules]});
function Extensions({user}:{user:User}){
  const [id,choose]=useState('storefront');
  const affected=new Set<string>([id]);
  for(const item of definitions){
    if(item.requires.some(dep=>affected.has(dep)))affected.add(item.id);
  }
  affected.delete(id);
  const current=definitions.find(m=>m.id===id)!;
  return <>
    <h2>Dépendances des modules</h2>
    <p>Consultez les dépendances puis vérifiez l’état du registre privé.</p>
    <label>Module <select value={id} onChange={e=>choose(e.target.value)}>
      {modules.map(m=><option key={m}>{m}</option>)}</select></label>
    <div aria-live="polite"><p>Requiert · {current.requires.join(', ')||'Aucune dépendance'}</p>
      <p>Utilisé par · {definitions.filter(m=>m.requires.some(d=>d===id)).map(m=>m.id).join(', ')||'Aucun module'}</p></div>
    <p>Impact théorique d’un arrêt, dépendances indirectes comprises · {id==='core'?'Noyau obligatoire':[...affected].join(', ')||'Aucune dépendance aval'}</p>
    <ExtensionRegistry user={user} id={current.id}/>
    <Probe kind="stripe" user={user}/>
  </>;
}

export function MerchantPanel({panel,user,theme,toggleTheme,verify,language='fr'}:{
  language?:'fr'|'es';panel:Panel;user:User;theme:string;toggleTheme:()=>void;verify:()=>void;
}){
  return <div className="design-view">
    <p className="crumb">Administration</p><h1>{panels[panel]}</h1>
    <section className="panel merchant-controls">
      {panel==='finance'&&<Finance user={user}/>}
      {panel==='suppliers'&&<>
        <h2>HEXZ</h2><p>Lecture à la demande de la connexion et des soldes. Aucune commande envoyée.</p>
        <Probe kind="hexz" user={user}/><a className="btn" href="#catalog">Catalogue et synchronisation HEXZ</a>
        <a className="btn" href="#order">Saisie et lecture de reçus</a>
        <a className="btn" href="#suppliers/incidents" lang={language}>{t(language,'incident_title')}</a>
        <SupplyMonitor key={user.uid} user={user}/>
      </>}
      {panel==='appearance'&&<>
        <h2>Thème de cet appareil</h2><p>Ce choix concerne uniquement l’administration.</p>
        <button className="btn" onClick={toggleTheme}>Passer au thème {theme==='dark'?'clair':'sombre'}</button>
        <h2>Boutique publique</h2><p>Les textes français et espagnol du bandeau se règlent dans Paramètres et méthodes.</p>
        <a className="btn" href="#settings">Modifier le bandeau</a>
        <AppearanceEditor key={user.uid} user={user}/>
      </>}
      {panel==='extensions'&&<Extensions user={user}/>}
      {panel==='users'&&<>
        <h2>Compte marchand connecté</h2><p>{user.email||'Adresse non communiquée'}</p>
        <p>Accès marchand vérifié par le serveur.</p>
        <button className="btn" onClick={verify}>Revérifier la session</button>
        <RoleManager key={user.uid} user={user}/>
        <a className="btn" href="#clients">Consulter les clients</a>
      </>}
      {panel==='tools'&&<>
        <h2>Diagnostic et opérations</h2><Probe kind="health" user={user}/>
        <a className="btn" href="#order">Scanner un reçu fournisseur</a>
        <a className="btn" href="#storefront">Index des plateformes</a>
        <a className="btn" href="#finance">Synthèse par devise</a>
        <MerchantHistory key={user.uid} user={user}/>
      </>}
    </section>
  </div>;
}
