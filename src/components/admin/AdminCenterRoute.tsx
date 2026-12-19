import {PWAInstallButton} from '../PWAInstallButton';
import {IncidentDesk,preferredLanguage} from './IncidentDesk';
import {t} from '../../utils/i18n';
import { onIdTokenChanged, type User } from 'firebase/auth';
import {
  ArrowRight, LayoutDashboard, Landmark, LogOut, Megaphone, Package, Palette, PanelLeft,
  Puzzle, Search, Settings, ShoppingBag, Store, SunMoon, Truck, UserRoundCog, Users, Wallet, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MerchantPanel, panels, isPanel, type Panel } from './MerchantPanel';
import App from '../../App';
import { auth, signInOrdersDemo, signInWithGooglePopup, signOutUser } from '../../firebase';
import { ordersDemo } from '../../ordersDemo';
import { formatGoogleAuthError } from '../../utils/googleAuth';
import {
  canUseGoogleRedirectBridge,
  consumeGoogleRedirectOutcomeBridge,
  signInWithGoogleRedirectBridge,
} from '../../utils/googleAuthBridge';
import { ETOPUP_LOGO_PATH } from '../EtopupLogo';
import type { AdminSubTab } from './AdminOperationsView';
import type { LegacyAdminView } from './adminNavigation';
import { DashboardView, WalletOverview } from './AdminDesignViews';
import OrdersReadView from './OrdersReadView';
import CatalogDraftView from './CatalogDraftView';
import CustomersReadView from './CustomersReadView';
import './adminCenter.css';

type Access = 'checking' | 'guest' | 'denied' | 'unavailable' | { uid: string; refreshing?: boolean };
type Theme = 'light' | 'dark';
const themeKey = 'etopup-admin-center-theme';
const designDashboard = 'dashboard';
const walletOverview = 'ewallet';
const ordersList = 'orders';
const commercialCatalog = 'commercial-catalog';
const customerProfiles = 'customer-profiles';

const modules = {
  settings: {view: 'storefront', subTab: 'settings', title: 'Paramètres'},
  order: { view: 'order', title: 'Nouvelle commande' },
  history: { view: 'history', title: 'Historique marchand' },
  catalog: { view: 'catalog', title: 'Catalogue marchand' },
  clients: { view: 'storefront', subTab: 'clients', title: 'Clients' },
  giftcards: { view: 'ewallet', title: 'Cartes cadeaux' },
  deposits: { view: 'storefront', subTab: 'deposits', title: 'Dépôts' },
  marketing: { view: 'storefront', subTab: 'promos', title: 'Marketing' },
  storefront: { view: 'storefront', title: 'Boutique' },
} satisfies Record<string, {view: LegacyAdminView; subTab?: AdminSubTab; title: string}>;
type ModuleId = keyof typeof modules;
type ViewId = typeof designDashboard | typeof walletOverview | typeof ordersList | typeof commercialCatalog |
  typeof customerProfiles | Panel | ModuleId;

const tools = [
  ...Object.entries(panels).map(([id,title]) => [id,title,'']),
  [designDashboard, 'Tableau de bord', 'indicateurs statistiques'],
  [walletOverview, 'e-Wallet', 'ewallet soldes portefeuilles'],
  ...Object.entries(modules).map(([id, module]) => [id, module.title, id === 'order' ? 'commandes reçu scanner OCR' : '']),
  ...(ordersDemo ? [
    [ordersList, 'Liste des commandes', 'suivi'],
    [commercialCatalog, 'Catalogue commercial', 'offres'],
    [customerProfiles, 'Profils clients', 'assistance'],
  ] : []),
];
const normalized = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const merchantNav: { label: string; icon: LucideIcon; target: ViewId }[] = [
  { label: 'Tableau de bord', icon: LayoutDashboard, target: designDashboard },
  { label: 'Commandes', icon: ShoppingBag, target: ordersDemo ? ordersList : 'order' },
  { label: 'Catalogue', icon: Package, target: ordersDemo ? commercialCatalog : 'catalog' },
  { label: 'Clients', icon: Users, target: ordersDemo ? customerProfiles : 'clients' },
  { label: 'e-Wallet', icon: Wallet, target: walletOverview },
  { label: 'Finances', icon: Landmark, target: 'finance' },
  { label: 'Fournisseurs', icon: Truck, target: 'suppliers' },
  { label: 'Marketing', icon: Megaphone, target: 'marketing' },
  { label: 'Boutique', icon: Store, target: 'storefront' },
  { label: 'Apparence', icon: Palette, target: 'appearance' },
  { label: 'Extensions', icon: Puzzle, target: 'extensions' },
  { label: 'Utilisateurs', icon: UserRoundCog, target: 'users' },
  { label: 'Outils', icon: Wrench, target: 'tools' },
  { label: 'Paramètres', icon: Settings, target: 'settings' },
];

const walletSections = [
  ['Vue d’ensemble', '#ewallet'],
  ['Portefeuilles clients', '#ewallet/soldes'],
  ['Dépôts', '#ewallet/depots'],
  ['Transactions', '#ewallet/transactions'],
  ['Cartes cadeaux', '#ewallet/cartes'],
  ['Portefeuilles fournisseurs', '#ewallet/fournisseurs'],
  ['Paramètres', '#ewallet/parametres'],
];

function isModule(id: string): id is ModuleId {
  return Object.hasOwn(modules, id);
}

function readLocation() {
  const [view = '', section = ''] = window.location.hash.slice(1).split('/');
  const id: ViewId = isPanel(view) || isModule(view) || view === walletOverview ||
    (ordersDemo && (view === ordersList || view === commercialCatalog || view === customerProfiles)) ? view : designDashboard;
  return { id, section: id === walletOverview || (id==='suppliers'&&section==='incidents') ? section : '' };
}

function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // The system preference is available when storage is blocked.
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

async function checkAccess(user: User, signal: AbortSignal): Promise<Access> {
  const token = await user.getIdToken();
  const response = await fetch('/api/admin/session', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (response.status === 204) return { uid: user.uid };
  if (response.status === 401 || response.status === 403) return 'denied';
  return 'unavailable';
}

export default function AdminCenterRoute() {
  const [access, setAccess] = useState<Access>('checking');
  const [theme, setTheme] = useState(getTheme);
  const [position, setPosition] = useState(readLocation);
  const [language,setLanguage]=useState(preferredLanguage);
  const [previousModule, setPreviousModule] = useState<ModuleId | null>(() =>
    isModule(position.id) ? position.id : null
  );
  const [menuOpen, setMenuOpen] = useState(() => matchMedia('(min-width:901px)').matches);
  const [retry, setRetry] = useState(0);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [search, setSearch] = useState('');
  const menu = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchDialog = useRef<HTMLDialogElement>(null);
  const uid = typeof access === 'object' ? access.uid : null;
  const incidents=!!uid&&position.id==='suppliers'&&position.section==='incidents';
  const lang=incidents?language:'fr';
  const spanish=lang==='es';
  const refreshing = typeof access === 'object' && access.refreshing === true;
  const walletActive = position.id === walletOverview || position.id === 'giftcards' || position.id === 'deposits';
  const commandActive = position.id === 'order' || position.id === 'history' || position.id === ordersList;
  const moduleId = isModule(position.id) ? position.id : previousModule;
  const selectedModule: { view: LegacyAdminView; subTab?: AdminSubTab; title: string } | null = moduleId ? modules[moduleId] : null;

  useEffect(() => {
    let pending: AbortController | undefined;
    const unsubscribe = onIdTokenChanged(auth, user => {
      pending?.abort();
      searchDialog.current?.close();
      setSearch('');
      setAccess(current => user && typeof current === 'object' && current.uid === user.uid
        ? { uid: user.uid, refreshing: true } : user ? 'checking' : 'guest');
      if (!user) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = window.setTimeout(() => {
        controller.abort();
        setAccess('unavailable');
      }, 15000);
      controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
      void checkAccess(user, controller.signal)
        .catch((): Access => 'unavailable')
        .then(result => {
          window.clearTimeout(timeout);
          if (!controller.signal.aborted) setAccess(result);
        });
    });
    return () => { unsubscribe(); pending?.abort(); };
  }, [retry]);

  useEffect(() => {
    if (ordersDemo) return;
    let cancelled = false;
    void consumeGoogleRedirectOutcomeBridge().then((outcome) => {
      if (!cancelled && outcome.error) {
        setAuthError(
          formatGoogleAuthError(outcome.error, 'fr', {
            canOfferRedirect: canUseGoogleRedirectBridge(),
          })
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const breakpoint = matchMedia('(min-width:901px)');
    function followLink() {
      const next = readLocation();
      setPosition(next);
      if (isModule(next.id)) setPreviousModule(next.id);
      if (!breakpoint.matches) setMenuOpen(false);
    }
    function followViewport(event: MediaQueryListEvent) { setMenuOpen(event.matches); }
    window.addEventListener('hashchange', followLink);
    breakpoint.addEventListener('change', followViewport);
    return () => {
      window.removeEventListener('hashchange', followLink);
      breakpoint.removeEventListener('change', followViewport);
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    if (position.id===walletOverview && position.section) document.getElementById(position.section)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [position, uid]);

  function openSearch() {
    setSearch('');
    if (searchDialog.current && !searchDialog.current.open) searchDialog.current.showModal();
    searchInput.current?.focus();
  }

  useEffect(() => {
    if (!uid || refreshing) return;
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
      }
      if (event.key === 'Escape' && menuOpen && !searchDialog.current?.open && !matchMedia('(min-width:901px)').matches) {
        setMenuOpen(false);
        menu.current?.focus();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [uid, menuOpen, refreshing]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem(themeKey, next); } catch { /* Keep the current theme. */ }
  }

  const canOfferRedirect = !ordersDemo && canUseGoogleRedirectBridge();

  async function runAuthAction(action: () => Promise<unknown>) {
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try { await action(); }
    catch (err) {
      setAuthError(
        formatGoogleAuthError(err, 'fr', {
          canOfferRedirect,
        })
      );
    }
    finally { setAuthBusy(false); }
  }

  function navigateLegacy(view: LegacyAdminView) {
    window.location.hash = view === 'ewallet' ? 'giftcards' : view;
  }

  const terms = normalized(search.trim()).split(/\s+/);
  const results = tools.filter(([, title, keywords]) => {
    const haystack = normalized(title + ' ' + keywords);
    return terms.every(term => haystack.includes(term));
  });

  return <div className="admin-center" data-theme={theme} data-incidents={incidents||undefined} lang={lang}>
    <a className="skip" href="#admin-content" onClick={event => {
      event.preventDefault();
      document.getElementById('admin-content')?.focus();
    }}>{t(lang,'incident_skip')}</a>
    <header className="top no-print">
      {uid && <button ref={menu} type="button" className="btn icon" aria-label={t(lang,'incident_menu')}
        aria-controls="admin-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)}>
        <PanelLeft size={18} aria-hidden="true" />
      </button>}
      <a className="brand" href="#dashboard"><img src={incidents?'/assets/aistudio/_uiac-symbol.png':ETOPUP_LOGO_PATH} alt="E-TOPUP" /><span>{incidents?t(lang,'incident_center'):'Admin Center'}</span></a>
      <div className="top-actions">
        {incidents&&<button type="button" className="btn" onClick={()=>setLanguage(spanish?'fr':'es')}
          aria-label={spanish?'Français':'Español'}>{spanish?'FR':'ES'}</button>}
        {uid && <a className="btn icon" href="/?mode=client" target="_blank" rel="noopener" aria-label={spanish?'Abrir la tienda en otra pestaña':'Ouvrir la boutique client dans un nouvel onglet'}>
          <Store size={17} aria-hidden="true" /><span className="store-label">{t(lang,'incident_store')}</span></a>}
        <button type="button" className="btn icon" onClick={toggleTheme} aria-label={incidents?t(lang,'incident_theme'):'Basculer le thème'} aria-pressed={theme === 'dark'}>
          <SunMoon size={18} aria-hidden="true" />
        </button>
        {uid && <button type="button" className="btn icon" aria-label={t(lang,'incident_logout')} disabled={authBusy} onClick={() => void runAuthAction(signOutUser)}>
          <LogOut size={17} aria-hidden="true" />
        </button>}
      </div>
    </header>

    {refreshing && <p role="status" className="notice">Vérification de la session…</p>}
    {uid ? <div hidden={refreshing} className="layout" id="admin-layout" data-collapsed={!menuOpen}>
      <aside className="side no-print" id="admin-navigation" data-open={menuOpen}>
        {incidents&&<img className="incident-brand" src="/assets/aistudio/_uiac-wordmark.png" alt="E-TOPUP"/>}
        <nav aria-label={spanish?'Administración':'Administration'}>
          <p className="nav-heading">{t(lang,'incident_merchant')}</p>
          <ul>{merchantNav.map(({ label, icon: Icon, target }) => {
            const name=spanish?({
              dashboard:'Panel',order:'Pedidos',orders:'Pedidos',catalog:'Catálogo','commercial-catalog':'Catálogo',
              clients:'Clientes','customer-profiles':'Clientes',finance:'Finanzas',suppliers:'Proveedores',storefront:'Tienda',
              appearance:'Apariencia',extensions:'Extensiones',users:'Usuarios',tools:'Herramientas',settings:'Configuración'
            } as Record<string,string>)[target]??label:label;
            const icon = <Icon size={17} aria-hidden="true" />;
            if (target === walletOverview && walletActive) return <li key={label}>
              <details open>
                <summary className="nav-item" aria-current="page">{icon}{label}</summary>
                <ul className="sub">{walletSections.map(([text, href]) => <li key={href}><a href={href}>{text}</a></li>)}</ul>
              </details>
            </li>;
            const isOrders = target === 'order' || target === ordersList;
            const active = isOrders ? commandActive : position.id === target;
            return <li key={label}>
              <a className="nav-item" href={'#' + target} aria-current={active ? 'page' : undefined}>{icon}{name}</a>
              {target==='suppliers'&&active&&<ul className="sub"><li><a href="#suppliers/incidents" aria-current={incidents?'page':undefined}>{t(incidents?lang:language,'incident_title')}</a></li></ul>}
              {isOrders && commandActive && <ul className="sub">
                {ordersDemo && <li><a href="#orders">Toutes les commandes</a></li>}
                <li><a href="#order">Nouvelle commande</a></li>
                <li><a href="#history">Historique marchand</a></li>
              </ul>}
              {ordersDemo && target === commercialCatalog &&
                (active || position.id === 'catalog') && <ul className="sub">
                  <li><a href="#commercial-catalog">Catalogue commercial</a></li>
                  <li><a href="#catalog">Catalogue marchand historique</a></li>
                </ul>}
              {ordersDemo && target === customerProfiles &&
                (active || position.id === 'clients') && <ul className="sub">
                  <li><a href="#customer-profiles">Profils clients</a></li>
                  <li><a href="#clients">Clients historiques</a></li>
                </ul>}
            </li>;
          })}</ul>
        <PWAInstallButton lang={language} dark={theme==='dark'}/>
        </nav>
      </aside>
      <main id="admin-content" tabIndex={-1}>
        {authError && <p role="alert" className="notice">{authError}</p>}
        <div hidden={position.id !== designDashboard}><DashboardView uid={uid} visible={position.id === designDashboard} openSearch={openSearch} /></div>
        {ordersDemo && position.id === ordersList && auth.currentUser && (
          <OrdersReadView key={uid} user={auth.currentUser} scope="demo-commerce" />
        )}
        {ordersDemo && position.id === commercialCatalog && auth.currentUser && (
          <CatalogDraftView key={uid} user={auth.currentUser} />
        )}
        {ordersDemo && position.id === customerProfiles && auth.currentUser && (
          <CustomersReadView key={uid} user={auth.currentUser} scope="demo-commerce" />
        )}
        {position.id === walletOverview && <WalletOverview uid={uid} />}
        {incidents&&!refreshing&&auth.currentUser?.uid===uid&&<IncidentDesk key={uid} user={auth.currentUser} lang={lang}/>}
        {!incidents && isPanel(position.id) && !refreshing && auth.currentUser?.uid === uid &&
          <MerchantPanel key={uid + ':' + position.id} panel={position.id} user={auth.currentUser}
            theme={theme} toggleTheme={toggleTheme} language={language} verify={() => setRetry(n => n + 1)} />}
        {selectedModule && <div hidden={!isModule(position.id)}>
          <div className="design-view"><p className="crumb">Administration{walletActive ? ' / e-Wallet' : ''}</p><h1>{selectedModule.title}</h1></div>
          <App key={uid} workspace={{ uid, view: selectedModule.view, subTab: selectedModule.subTab, theme, onNavigate: navigateLegacy }} />
        </div>}
        {position.id===designDashboard&&<PWAInstallButton invite lang={language} dark={theme==='dark'}/>}
        <dialog ref={searchDialog} aria-labelledby="admin-search-title" onKeyDown={event => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.close();
        }}>
          <form method="dialog" className="details-header"><h2 id="admin-search-title">Rechercher un outil</h2>
            <button className="btn icon" aria-label="Fermer la recherche"><X size={16} aria-hidden="true" /></button>
          </form>
          <input ref={searchInput} type="search" value={search} onChange={event => setSearch(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && results.length === 1) {
                event.preventDefault();
                searchDialog.current?.close();
                window.location.hash = results[0][0];
              }
            }}
            aria-label="Rechercher un outil" aria-keyshortcuts="Control+K Meta+K" />
          <div className="search-results">
            {results.map(([id, title]) => <a className="action" key={id} href={'#' + id}
              onClick={() => searchDialog.current?.close()}>{title}<ArrowRight size={15} aria-hidden="true" /></a>)}
            {results.length === 0 && <p role="status">Aucun outil ne correspond à cette recherche.</p>}
          </div>
        </dialog>
      </main>
    </div> : <main className="design-view">
      <section className="panel access-card" aria-labelledby="admin-access-title">
        <h1 id="admin-access-title">Espace administrateur</h1>
        {access === 'checking' && <p role="status">Vérification de la session…</p>}
        {access === 'guest' && <><p>{ordersDemo ? 'Commandes sur données synthétiques.' : 'Connectez-vous avec votre compte marchand E-TOPUP.'}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button className="btn primary" type="button" disabled={authBusy}
              onClick={() => void runAuthAction(ordersDemo ? signInOrdersDemo : signInWithGooglePopup)}>
              {ordersDemo
                ? 'Ouvrir la session locale'
                : authBusy
                ? 'Connexion avec Google…'
                : 'Connexion avec Google'}</button>
            {canOfferRedirect && authError && (
              <button
                className="btn"
                type="button"
                disabled={authBusy}
                onClick={() => void runAuthAction(signInWithGoogleRedirectBridge)}
              >
                Continuer par redirection
              </button>
            )}
          </div></>}
        {access === 'denied' && <><p role="alert">Accès réservé au compte marchand vérifié.</p>
          <button className="btn" type="button" disabled={authBusy} onClick={() => void runAuthAction(signOutUser)}>Se déconnecter</button></>}
        {access === 'unavailable' && <><p role="alert">La vérification serveur est momentanément indisponible.</p>
          <button className="btn" type="button" onClick={() => { setAccess('checking'); setRetry(n => n + 1); }}>Réessayer</button></>}
        {authError && <p role="alert">{authError}</p>}
        <PWAInstallButton lang={language} dark={theme==='dark'}/>
      </section>
      {access==='guest'&&<PWAInstallButton invite lang={language} dark={theme==='dark'}/>}
    </main>}
  </div>;
}
