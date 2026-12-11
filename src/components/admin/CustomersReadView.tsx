import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { CustomerProfile, CustomerPreferences, SupportCase, SupportReason } from '../../server/clients/customerProfiles';
import type { OrderRow } from '../../server/orders/readOrders';
import { dateLabel, payments } from './orderLabels';

type HistoryRow = Pick<OrderRow, 'reference' | 'createdAt' | 'declaredPayment' | 'delivery'> & { id: string };
type Detail = {
  profile: CustomerProfile; history: HistoryRow[] | null; historyNext: string | null; preferences: CustomerPreferences | null;
  canEditPreferences: boolean; support: SupportCase[] | null;
};
type Page = { profiles: CustomerProfile[]; next: string | null };

async function read<T>(user: User, path: string, signal: AbortSignal): Promise<T> {
  const token = await user.getIdToken();
  const result = await fetch(path, {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error', signal,
  });
  if (result.status === 409) throw new Error('La pagination a expiré. Reprenez depuis la première page.');
  if (!result.ok) throw new Error(result.status === 404 ? 'Profil introuvable' : 'Consultation des clients indisponible');
  return result.json() as Promise<T>;
}

const statusLabel = (status: CustomerProfile['status']) => status === 'active' ? 'Actif' : 'Inactif';
const reasons = { account: 'Compte', order: 'Commande', other: 'Autre' };
const languages = { fr: 'Français', es: 'Espagnol' };
const themes = { light: 'Clair', dark: 'Sombre' };

export default function CustomersReadView({ user, scope }: { user: User; scope: string }) {
  const path = '/api/admin/customers/' + encodeURIComponent(scope);
  const [page, setPage] = useState<Page | null>(null);
  const [positions, setPositions] = useState(['']);
  const [historyPositions, setHistoryPositions] = useState(['']);
  const cursor = positions.at(-1) ?? '';
  const historyCursor = historyPositions.at(-1) ?? '';
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [preferences, setPreferences] = useState<CustomerPreferences>({ language: 'fr', theme: 'light', revision: 0 });
  const [reason, setReason] = useState<SupportReason>('account');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const pendingTicket = useRef<{ profile: string; reason: SupportReason; id: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    function failed(failure: Error) {
      if (!controller.signal.aborted) setError(failure.message);
    }
    if (selected) {
      setDetail(null);
      void read<Detail>(user, path + '/' + encodeURIComponent(selected) + '?' +
        new URLSearchParams({ historyCursor }), controller.signal).then(value => {
        if (!controller.signal.aborted) {
          setDetail(value);
          setPreferences(value.preferences ?? { language: 'fr', theme: 'light', revision: 0 });
        }
      }, failed);
    } else {
      void read<Page>(user, path + '?' + new URLSearchParams({ cursor }), controller.signal).then(value => {
        if (!controller.signal.aborted) setPage(value);
      }, failed);
    }
    return () => controller.abort();
  }, [path, user, selected, retry, cursor, historyCursor]);

  useEffect(() => { if (detail) heading.current?.focus(); }, [detail]);

  function back() {
    if (saving) return;
    setSelected(null);
    setDetail(null);
    setHistoryPositions(['']);
    setError('');
    setNotice('');
    if (selected) requestAnimationFrame(() => triggers.current.get(selected)?.focus());
  }

  function goTo(next: string[]) {
    setPage(null);
    setPositions(next);
  }

  async function change(action: string, payload: object, message: string, after?: () => void) {
    if (!selected || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const token = await user.getIdToken();
      const response = await fetch(path + '/' + encodeURIComponent(selected) + action, {
        method: 'PUT', cache: 'no-store', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const failure = await response.json() as { error?: string };
        throw new Error(failure.error ?? 'Enregistrement indisponible');
      }
      after?.();
      setNotice(message);
      setRetry(value => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Enregistrement indisponible');
    } finally { setSaving(false); }
  }

  return <div className="design-view" onKeyDown={event => { if (selected && event.key === 'Escape') back(); }}>
    <p className="crumb">Administration / Clients</p>
    <h1 ref={heading} tabIndex={-1}>{selected ? 'Fiche client' : 'Clients'}</h1>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}{' '}<button className="btn" onClick={() => {
      if (selected) setHistoryPositions(['']);
      else goTo(['']);
      setRetry(value => value + 1);
    }}>{selected ? 'Réessayer' : 'Reprendre à la première page'}</button></p>}
    {selected ? <>
      <button className="btn" disabled={saving} onClick={back}>Retour aux clients</button>
      {!detail && !error && <p role="status">Chargement du profil…</p>}
      {detail && <div className="orders-detail">
        <section className="panel"><h2>{detail.profile.label}</h2>
          <p>{detail.profile.reference} · {statusLabel(detail.profile.status)}</p>
        </section>
        <section className="panel"><h2>Historique des commandes</h2>
          {detail.history === null ? <p>Accès à l’historique non autorisé.</p>
            : detail.history.length === 0 ? <p>Aucune commande dans le périmètre consulté.</p>
            : <ul>{detail.history.map(row => <li key={row.id}>
              {row.reference} · {dateLabel(row.createdAt)} · {payments[row.declaredPayment]}
            </li>)}</ul>}
          {detail.history !== null && <nav className="orders-pages" aria-label="Pagination de l’historique">
            <button className="btn" disabled={saving || historyPositions.length < 2}
              onClick={() => setHistoryPositions(historyPositions.slice(0, -1))}>Précédent</button>
            <span role="status">Page {historyPositions.length}</span>
            <button className="btn" disabled={saving || !detail.historyNext} onClick={() => {
              if (detail.historyNext) setHistoryPositions([...historyPositions, detail.historyNext]);
            }}>Suivant</button>
          </nav>}
        </section>
        <section className="panel"><h2>Préférences</h2>
          {!detail.preferences && <p>Aucune préférence renseignée.</p>}
          {detail.canEditPreferences ? <form onSubmit={event => {
            event.preventDefault();
            void change('/preferences', preferences, 'Préférences enregistrées.');
          }}>
            <fieldset className="orders-filters" disabled={saving}>
              <legend>Langue et thème du profil</legend>
              <label>Langue du client<select className="btn" value={preferences.language}
                onChange={event => setPreferences({ ...preferences, language: event.target.value as CustomerPreferences['language'] })}>
                {Object.entries(languages).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></label>
              <label>Thème du client<select className="btn" value={preferences.theme}
                onChange={event => setPreferences({ ...preferences, theme: event.target.value as CustomerPreferences['theme'] })}>
                {Object.entries(themes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></label>
              <button className="btn" type="submit">Enregistrer les préférences</button>
            </fieldset>
          </form> : detail.preferences && <p>{languages[detail.preferences.language]} · {themes[detail.preferences.theme]}</p>}
        </section>
        {detail.support && <section className="panel"><h2>Assistance locale</h2>
          <form onSubmit={event => {
            event.preventDefault();
            if (pendingTicket.current?.profile !== selected || pendingTicket.current.reason !== reason) {
              pendingTicket.current = { profile: selected, reason, id: crypto.randomUUID() };
            }
            void change('/support/' + pendingTicket.current.id, { reason, stage: 'open' }, 'Dossier ouvert.',
              () => { pendingTicket.current = null; });
          }}>
            <fieldset className="orders-filters" disabled={saving}>
              <legend>Ouvrir un dossier</legend>
              <label>Motif<select className="btn" value={reason} onChange={event => setReason(event.target.value as SupportReason)}>
                {Object.entries(reasons).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></label>
              <button className="btn" type="submit">Ouvrir le dossier</button>
            </fieldset>
          </form>
          <ul>{detail.support.map(ticket => <li key={ticket.id}>
            {reasons[ticket.reason]} · {ticket.stage === 'open' ? 'Ouvert' : 'Clos'}{' '}
            {ticket.stage === 'open' && <button className="btn" disabled={saving} onClick={() =>
              void change('/support/' + ticket.id, { stage: 'closed' }, 'Dossier clôturé.')}>Clore le dossier</button>}
          </li>)}</ul>
        </section>}
      </div>}
    </> : <>
      {!page && !error && <p role="status">Chargement des profils…</p>}
      {page && !error && <section className="panel" aria-labelledby="customer-profiles">
        <h2 id="customer-profiles">Profils du périmètre</h2>
        {!page.profiles.length && <p>Aucun profil accessible sur cette page.</p>}
        {page.profiles.map(profile => <div className="orders-row" key={profile.id}>
          <button className="btn" ref={element => {
            if (element) triggers.current.set(profile.id, element);
            else triggers.current.delete(profile.id);
          }} onClick={() => setSelected(profile.id)}>{profile.label}</button>
          <p>{profile.reference}</p><p>{statusLabel(profile.status)}</p>
        </div>)}
        <nav className="orders-pages" aria-label="Pagination des clients">
          <button className="btn" disabled={positions.length < 2} onClick={() => goTo(positions.slice(0, -1))}>Précédent</button>
          <span role="status">Page {positions.length}</span>
          <button className="btn" disabled={!page.next}
            onClick={() => { if (page.next) goTo([...positions, page.next]); }}>Suivant</button>
        </nav>
      </section>}
    </>}
  </div>;
}
