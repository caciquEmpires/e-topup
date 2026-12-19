import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {Download} from 'lucide-react';
import type {AppLanguage} from '../types/client';
import './pwaInstall.css';

interface InstallPrompt extends Event {
  prompt():Promise<void>;
  userChoice:Promise<{outcome:'accepted'|'dismissed'}>;
}
const copy={
  fr:{
    install:'Installer E-TOPUP',title:'E-TOPUP, toujours à portée de main',
    desc:'Ajoutez E-TOPUP à votre écran d’accueil ou à vos applications. Retrouvez vos services en un geste.',
    later:'Plus tard',close:'Fermer',guide:'Comment installer E-TOPUP',
    ios:['Ouvrez E-TOPUP dans Safari et touchez Partager.','Choisissez « Sur l’écran d’accueil », puis « Ajouter ».'],
    android:['Ouvrez le menu du navigateur.','Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil » si disponible.'],
    desktop:['Cherchez l’icône d’installation dans la barre d’adresse ou le menu du navigateur.','Si disponible, choisissez « Installer » ou « Ajouter au Dock », puis confirmez. Le raccourci sur le bureau dépend du système.'],
    fallback:'Si cette option est absente, continuez dans le navigateur ou ajoutez un favori.'
  },
  es:{
    install:'Instalar E-TOPUP',title:'E-TOPUP, siempre a mano',
    desc:'Agrega E-TOPUP a tu pantalla de inicio o a tus aplicaciones. Accede a tus servicios con un toque.',
    later:'Más tarde',close:'Cerrar',guide:'Cómo instalar E-TOPUP',
    ios:['Abre E-TOPUP en Safari y toca Compartir.','Elige «Agregar a inicio» y luego «Agregar».'],
    android:['Abre el menú del navegador.','Elige «Instalar aplicación» o «Agregar a la pantalla de inicio» si está disponible.'],
    desktop:['Busca el icono de instalación en la barra de direcciones o en el menú del navegador.','Si está disponible, elige «Instalar» o «Añadir al Dock» y confirma. El acceso directo en el escritorio depende del sistema.'],
    fallback:'Si no aparece la opción, sigue en el navegador o agrega un marcador.'
  }
};
const key='etopup_install_after_v1',week=7*86400000;
const listeners=new Set<()=>void>();
let version=0,until=0,installed=false,busy=false,accepted=false;
let promptEvent:InstallPrompt|undefined,timer:number|undefined;
const display=typeof window!=='undefined'&&window.matchMedia?.('(display-mode: standalone), (display-mode: window-controls-overlay)');
function changed(){version++;listeners.forEach(fn=>fn());}
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};}
function schedule(){
  clearTimeout(timer);
  const delay=until-Date.now();
  if(delay>0)timer=window.setTimeout(schedule,Math.min(week,delay));
  else until=0;
  changed();
}
function restore(){
  try{
    const value=Number(localStorage.getItem(key));
    if(Number.isSafeInteger(value)&&value<=Date.now()+week)until=Math.max(until,value);
  }catch{/* Keep the in-memory deadline in restricted contexts. */}
  schedule();
}
function later(){
  until=Date.now()+week;
  try{localStorage.setItem(key,String(until));}catch{/* Tab-local only. */}
  schedule();
}
if(typeof window!=='undefined'){
  restore();
  window.addEventListener('storage',e=>{if(e.key===key)restore();});
  window.addEventListener('pageshow',restore);
  display && display.addEventListener?.('change',changed);
  window.addEventListener('beforeinstallprompt',e=>{
    if(typeof (e as InstallPrompt).prompt!=='function')return;
    e.preventDefault();
    promptEvent=e as InstallPrompt;
    installed=accepted=false;
    changed();
  });
  window.addEventListener('appinstalled',()=>{installed=true;promptEvent=undefined;changed();});
}

type Props={lang:AppLanguage;invite?:boolean;dark?:boolean};
export function PWAInstallButton({lang,invite=false,dark=false}:Props){
  useSyncExternalStore(subscribe,()=>version,()=>0);
  const modal=useRef<HTMLDialogElement>(null);
  const [guide,open]=useState(false);
  const text=copy[lang];
  const hidden=installed||accepted||(display&&display.matches)||(navigator as Navigator&{standalone?:boolean}).standalone;
  useEffect(()=>{if(hidden)open(false);else if(guide)modal.current?.showModal();},[guide,hidden]);
  if(hidden||(invite&&until>Date.now()))return null;
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const steps=ios?text.ios:/Android/i.test(navigator.userAgent)?text.android:text.desktop;
  async function install(){
    if(busy||installed||accepted)return;
    const event=promptEvent;
    if(!event)return open(true);
    promptEvent=undefined;
    busy=true;changed();
    try{
      await event.prompt();
      const choice=await event.userChoice;
      if(choice.outcome==='accepted')accepted=true;
      else if(!installed)later();
    }catch{if(!installed)open(true);}
    finally{busy=false;changed();}
  }
  const button=<button type="button" className={invite?'pi-primary':'pi-nav'} disabled={busy} onClick={install}>
    {!invite&&<Download size={16} aria-hidden="true"/>}{text.install}</button>;
  const logo=<img src="/favicon.ico" onError={e=>{
    if(e.currentTarget.getAttribute('src')==='/favicon.ico')e.currentTarget.src='/assets/aistudio/_uiac-symbol.png';
  }} alt="" width="64" height="64"/>;
  return <div className="pi-root no-print" lang={lang} data-dark={dark}>
    {invite?<section className="pi-card">{logo}
      <div><h2>{text.title}</h2><p>{text.desc}</p>
        <div className="pi-actions">{button}<button type="button" onClick={later}>{text.later}</button></div>
      </div>
      <button type="button" className="pi-close" aria-label={text.close} onClick={later}>×</button>
    </section>:button}
    {guide&&createPortal(<dialog className="pi-root pi-guide" lang={lang} data-dark={dark} ref={modal}
      aria-label={text.guide} onClose={()=>{open(false);later();}}>
      {logo}<h2>{text.guide}</h2><ol>{steps.map(step=><li key={step}>{step}</li>)}</ol>
      <p>{text.fallback}</p><button type="button" onClick={()=>modal.current?.close()}>{text.close}</button>
    </dialog>,document.body)}
  </div>;
}
