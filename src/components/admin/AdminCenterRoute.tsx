import { collection, getCountFromServer, query as firestoreQuery, where } from 'firebase/firestore';
import { onIdTokenChanged, type User } from 'firebase/auth';
import { ArrowUpRight, LayoutDashboard, LogOut, Menu, Moon, PanelLeft, Search, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { auth, db, signInWithGooglePopup, signOutUser } from '../../firebase';
import { EtopupLogo } from '../EtopupLogo';
import { adminGroups, legacyAdminHref, type LegacyAdminView } from './adminNavigation';
import './adminCenter.css';

type Access = 'checking' | 'guest' | 'denied' | 'unavailable' | 'allowed';
type Theme = 'light' | 'dark';
const themeKey = 'etopup-admin-center-theme';

function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // The system setting is still available when storage is blocked.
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
  if (response.status === 204) return 'allowed';
  if (response.status === 401 || response.status === 403) return 'denied';
  return 'unavailable';
}

export default function AdminCenterRoute() {
  const [theme, setTheme] = useState(getTheme);
  const [access, setAccess] = useState<Access>('checking');
  const [retry, setRetry] = useState(0);
  const [authAction, setAuthAction] = useState(false);
  const [actionError, setActionError] = useState('');
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [orderCount, setOrderCount] = useState<number | 'unavailable' | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let pending: AbortController | undefined;
    const unsubscribe = onIdTokenChanged(auth, (user) => {
      pending?.abort();
      setOrderCount(null);
      setAccess(user ? 'checking' : 'guest');
      if (!user) return;

      const controller = new AbortController();
      pending = controller;
      void checkAccess(user, controller.signal)
        .catch((): Access => 'unavailable')
        .then((result) => {
          if (!controller.signal.aborted) setAccess(result);
        });
    });
    return () => {
      unsubscribe();
      pending?.abort();
    };
  }, [retry]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (access !== 'allowed' || !uid) return;

    let current = true;
    const orders = firestoreQuery(
      collection(db, 'users', uid, 'orders'),
      where('ownerId', '==', uid)
    );
    void getCountFromServer(orders).then(
      (snapshot) => { if (current) setOrderCount(snapshot.data().count); },
      () => { if (current) setOrderCount('unavailable'); }
    );
    return () => { current = false; };
  }, [access]);

  useEffect(() => {
    if (access !== 'allowed') return;
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [access, menuOpen]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      // The current view retains the selected theme.
    }
  }

  async function runAuthAction(action: () => Promise<unknown>) {
    setAuthAction(true);
    setActionError('');
    try {
      await action();
    } catch {
      setActionError('L’opération de connexion a échoué. Réessayez.');
    } finally {
      setAuthAction(false);
    }
  }

  const destinations = adminGroups.flatMap(({ destinations }) => destinations);
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const query = normalize(search.trim());
  const results = destinations.filter(({ label, description }) =>
    normalize(`${label} ${description}`).includes(query)
  );

  function destinationLink(view: LegacyAdminView) {
    // A fresh tab preserves the existing client-only lock in the current tab.
    return { href: legacyAdminHref(view), target: '_blank', rel: 'noopener' };
  }

  const accountError = actionError && <p role="alert">{actionError}</p>;

  return (
    <div className="admin-center" data-theme={theme} lang="fr">
      <header className="admin-topbar">
        {access === 'allowed' && (
          <button
            type="button" className="admin-mobile-menu" aria-expanded={menuOpen}
            aria-controls="admin-navigation" ref={menuButtonRef}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Menu size={18} /> Menu
          </button>
        )}
        {access === 'allowed' && (
          <button
            type="button" className="admin-desktop-menu" aria-expanded={!sidebarCollapsed}
            aria-controls="admin-navigation"
            aria-label={sidebarCollapsed ? 'Afficher la navigation' : 'Replier la navigation'}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            <PanelLeft size={18} />
          </button>
        )}
        <div className="admin-brand"><EtopupLogo /><span>Admin Center</span></div>
        <div className="admin-topbar-actions">
          <a href="/?mode=client" target="_blank" rel="noopener">Boutique <ArrowUpRight size={15} /></a>
          <button
            type="button" onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Activer le mode clair' : 'Activer le mode sombre'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {access === 'allowed' && (
            <button type="button" aria-label="Déconnexion" disabled={authAction}
              onClick={() => void runAuthAction(signOutUser)}>
              <LogOut size={18} />
            </button>
          )}
        </div>
      </header>

      {access === 'allowed' ? (
        <div className="admin-layout" data-collapsed={sidebarCollapsed}>
          <nav id="admin-navigation" className="admin-navigation" data-open={menuOpen} aria-label="Administration">
            <a className="admin-current" href="/admin" aria-current="page"><LayoutDashboard size={18} /> Tableau de bord</a>
            {adminGroups.map(({ label, destinations: links }) => (
              <details key={label} open>
                <summary>{label}</summary>
                <ul>
                  {links.map(({ view, label }) => (
                    <li key={view}><a {...destinationLink(view)}>{label} <ArrowUpRight size={14} /></a></li>
                  ))}
                </ul>
              </details>
            ))}
          </nav>

          <main className="admin-main">
            <div className="admin-dashboard-heading">
              <div><h1>Tableau de bord</h1><p>Accédez aux outils de votre espace marchand.</p></div>
              <div className="admin-search">
                <Search size={18} />
                <input ref={searchRef} type="search" aria-label="Rechercher un outil"
                  aria-keyshortcuts="Control+K Meta+K" placeholder="Rechercher un outil"
                  value={search} onChange={(event) => setSearch(event.target.value)} />
                <kbd>Ctrl / ⌘ K</kbd>
              </div>
            </div>
            {accountError}
            <section className="admin-activity" aria-labelledby="admin-activity-title">
              <h2 id="admin-activity-title">Activité commerciale</h2>
              <dl>
                <dt>Commandes dans l’historique marchand</dt>
                <dd aria-live="polite">
                  {typeof orderCount === 'number'
                    ? new Intl.NumberFormat('fr').format(orderCount)
                    : orderCount === 'unavailable' ? 'Indisponible' : 'Chargement…'}
                </dd>
              </dl>
            </section>
            <section aria-labelledby="admin-tools-title">
              <h2 id="admin-tools-title">{query ? 'Résultats de recherche' : 'Accès rapides'}</h2>
              <p className="admin-tools-hint">Les outils s’ouvrent dans un nouvel onglet.</p>
              {results.length > 0 ? (
                <ul className="admin-cards">
                  {results.map(({ view, label, description }) => (
                    <li key={view}>
                      <a {...destinationLink(view)}>
                        <span className="admin-card-title">{label} <ArrowUpRight size={17} /></span>
                        <span>{description}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : <p role="status">Aucun outil ne correspond à cette recherche.</p>}
            </section>
          </main>
        </div>
      ) : (
        <main className="admin-access">
          <h1>Espace administrateur</h1>
          {access === 'checking' && <p role="status">Vérification de la session…</p>}
          {access === 'guest' && <>
            <p>Connectez-vous avec votre compte marchand E-TOPUP.</p>
            <button type="button" disabled={authAction} onClick={() => void runAuthAction(signInWithGooglePopup)}>
              Connexion avec Google
            </button>
          </>}
          {access === 'denied' && <>
            <p role="alert">Accès réservé au compte marchand vérifié. Reconnectez-vous avec le compte autorisé.</p>
            <button type="button" disabled={authAction} onClick={() => void runAuthAction(signOutUser)}>
              Se déconnecter
            </button>
          </>}
          {access === 'unavailable' && <>
            <p role="alert">La vérification serveur est momentanément indisponible.</p>
            <button type="button" onClick={() => { setAccess('checking'); setRetry(retry + 1); }}>Réessayer</button>
          </>}
          {accountError}
        </main>
      )}
    </div>
  );
}
