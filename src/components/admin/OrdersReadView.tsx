import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { dateLabel, deliveries, payments } from './orderLabels';

type Order = {
  id: string;
  source: 'merchant' | 'client';
  reference: string;
  createdAt: string | null;
  total: { amount: string; currency: string } | null;
  declaredPayment: keyof typeof payments;
  paymentEvidence: 'unverified';
  delivery: keyof typeof deliveries;
};
type Page = { orders: Order[]; next: string | null };
const milestones = { created: 'Création', published: 'Rattachement commercial', confirmed: 'Paiement confirmé en simulation',
  processing: 'Traitement simulé', delivered: 'Livraison simulée' };
const deliverySources = {
  unknown: 'Source indisponible', declared: 'Statut déclaré par la boutique',
  'fixture-confirmed': 'Suivi vérifié en simulation',
};
type Detail = Omit<Order, 'paymentEvidence'> & {
  paymentEvidence: 'unverified' | 'fixture-confirmed';
  deliveryEvidence: keyof typeof deliverySources;
  finance?: { cost: null };
  history: { kind: keyof typeof milestones; at: string }[];
  receipt: { kind: 'demo-non-fiscal'; code: string; issuedAt: string; total: NonNullable<Order['total']> } | null;
};
const timestamp = new Intl.DateTimeFormat('fr', {dateStyle:'medium', timeStyle:'medium', timeZone:'UTC'});
const instant = (iso:string) => <time dateTime={iso}>{timestamp.format(new Date(iso))} UTC</time>;
const emptyFilters = { reference: '', from: '', to: '', payment: '', delivery: '' };

const moneyLabel = (total: Order['total']) => total ? total.amount + ' ' + total.currency : 'Montant indisponible';
const sourceLabel = (source: Order['source']) => source === 'merchant' ? 'Marchand' : 'Boutique';

async function read<T>(user: User, path: string, signal: AbortSignal): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch(path, {
    signal, cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) {
    const result = await response.json() as { error?: string };
    throw new Error(result.error ?? 'Lecture indisponible');
  }
  return response.json() as Promise<T>;
}

export default function OrdersReadView({ user, scope }: { user: User; scope: string }) {
  const [source, setSource] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [draft, setDraft] = useState(emptyFilters);
  const [submitted, setSubmitted] = useState(emptyFilters);
  const [positions, setPositions] = useState<string[]>(['']);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [selectedRetry, setSelectedRetry] = useState(0);
  const [retry, setRetry] = useState(0);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const cursor = positions.at(-1) ?? '';

  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    setError('');
    const params = new URLSearchParams({ ...submitted, scope, cursor, source, unknown: unknown ? '1' : '' });
    void read<Page>(user, '/api/admin/orders?' + params, controller.signal)
      .then(result => { if (!controller.signal.aborted) setPage(result); })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [user, scope, cursor, source, submitted, unknown, retry]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setDetail(null);
    setError('');
    const query = new URLSearchParams({ scope });
    void read<Detail>(user, '/api/admin/orders/' + selected + '?' + query, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.id !== selected) throw new Error('Fiche incohérente');
        setDetail(result);
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [user, scope, selected, retry, selectedRetry]);

  useEffect(() => {
    if (selected && (detail || error)) detailHeading.current?.focus();
  }, [selected, detail, error]);

  function closeDetail() {
    const id = selected;
    if (error) {
      setPage(null);
      setPositions(['']);
      setRetry(n => n + 1);
    }
    setSelected(null);
    setDetail(null);
    setError('');
    requestAnimationFrame(() => { if (id) rowButtons.current.get(id)?.focus(); });
  }

  const status = error ? <p role="alert" className="notice">{error}{' '}
    <button className="btn" onClick={() => { setPositions(['']); setRetry(value => value + 1); }}>Réessayer</button>
  </p> : null;

  if (selected) return <div className="design-view orders-read" onKeyDown={event => {
    if (event.key === 'Escape') closeDetail();
  }}>
    <p className="crumb">Administration / Commandes</p>
    <h1 ref={detailHeading} tabIndex={-1}>Fiche commande</h1>
    <div className="orders-heading">
      <button className="btn" onClick={closeDetail}>Retour aux commandes</button>
      {detail && <button className="btn" onClick={() => { setDetail(null); setSelectedRetry(n => n + 1); }}>Actualiser la fiche</button>}
    </div>
    {status}
    {!detail && !error && <p role="status">Chargement de la fiche…</p>}
    {detail && <div className="orders-detail">
      <section className="panel orders-summary"><h2>Résumé · {detail.reference}</h2>
        <p>{sourceLabel(detail.source)} · {dateLabel(detail.createdAt)}</p></section>
      <section className="panel"><h2>Paiement</h2><p>{payments[detail.declaredPayment]}</p>
        <p>{moneyLabel(detail.total)} · {detail.paymentEvidence === 'fixture-confirmed'
          ? 'Preuve vérifiée en simulation' : 'Preuve serveur non vérifiable'}</p></section>
      <section className="panel"><h2>Livraison</h2><p>{deliveries[detail.delivery]}</p>
        <p>{deliverySources[detail.deliveryEvidence]}</p>
        <p>{detail.finance ? 'Coût indisponible' : 'Coût masqué'}</p></section>
      <section className="panel"><h2>Historique</h2>
        {!detail.createdAt && <p>Création · Date inconnue</p>}
        {detail.history.map(step => <p key={step.kind}>{milestones[step.kind]} · {instant(step.at)}</p>)}
      </section>
      <section className="panel"><h2>Reçu</h2>
        {detail.paymentEvidence === 'fixture-confirmed' && detail.receipt?.kind === 'demo-non-fiscal' ? <>
          <p>Simulation · Reçu non fiscal</p>
          <p>{moneyLabel(detail.receipt.total)} · {instant(detail.receipt.issuedAt)}</p>
          <p>Référence · <code style={{overflowWrap:'anywhere'}}>{detail.receipt.code}</code></p>
        </> : <p>Reçu indisponible dans cette vue.</p>}
      </section>
    </div>}
  </div>;

  return <div className="design-view orders-read">
    <p className="crumb">Administration / Commandes</p>
    <div className="orders-heading"><h1>Commandes</h1><a className="btn primary" href="#order">Nouvelle commande</a></div>
    <form className="panel orders-filters" onSubmit={event => {
      event.preventDefault(); setSubmitted({ ...draft, reference: draft.reference.trim().toUpperCase() }); setPositions(['']);
    }}>
      <label>Référence exacte<input className="btn" value={draft.reference} maxLength={64}
        onChange={event => setDraft(current => ({ ...current, reference: event.target.value }))} /></label>
      <label>Origine<select className="btn" value={source} onChange={event => {
        setSource(event.target.value); setPositions(['']);
      }}><option value="">Toutes</option><option value="merchant">Marchand</option><option value="client">Boutique</option></select></label>
      <label className="orders-checkbox"><input type="checkbox" checked={unknown} onChange={event => {
        setUnknown(event.target.checked);
        if (event.target.checked) {
          setDraft(current => ({ ...current, from: '', to: '' }));
          setSubmitted(current => ({ ...current, from: '', to: '' }));
        }
        setPositions(['']);
      }} /> Dates inconnues</label>
      <label>Du (UTC)<input className="btn" type="date" value={draft.from} max={draft.to || undefined}
        disabled={unknown} onChange={event => setDraft(current => ({ ...current, from: event.target.value }))} /></label>
      <label>Au (UTC)<input className="btn" type="date" value={draft.to} min={draft.from || undefined}
        disabled={unknown} onChange={event => setDraft(current => ({ ...current, to: event.target.value }))} /></label>
      <label>Paiement<select className="btn" value={draft.payment} onChange={event => {
        setDraft(current => ({ ...current, payment: event.target.value }));
      }}><option value="">Tous</option>
        {Object.entries(payments).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label>Livraison<select className="btn" value={draft.delivery} onChange={event => {
        setDraft(current => ({ ...current, delivery: event.target.value }));
      }}><option value="">Toutes</option>
        {Object.entries(deliveries).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <button className="btn" type="submit">Rechercher</button>
      <button className="btn" type="button" onClick={() => {
        setDraft(emptyFilters); setSubmitted(emptyFilters); setSource(''); setUnknown(false); setPositions(['']);
      }}>Réinitialiser</button>
    </form>
    {status}
    {!page && !error && <p role="status">Chargement des commandes…</p>}
    {page && <section className="panel" aria-labelledby="orders-list-title">
      <h2 id="orders-list-title">Liste des commandes</h2>
      {page.orders.length === 0 && <p role="status">Aucune commande sur cette page.</p>}
      {page.orders.map(order => <div key={order.id} className="orders-row">
        <div><button type="button" className="btn orders-reference" ref={element => {
          if (element) rowButtons.current.set(order.id, element);
          else rowButtons.current.delete(order.id);
        }} onClick={() => setSelected(order.id)}>{order.reference}</button>
          <p>{sourceLabel(order.source)} · {dateLabel(order.createdAt)} · {moneyLabel(order.total)}</p></div>
        <p><strong>Paiement</strong><br />{payments[order.declaredPayment]}</p>
        <p><strong>Livraison</strong><br />{deliveries[order.delivery]}</p>
      </div>)}
      <nav className="orders-pages" aria-label="Pagination des commandes">
        <button className="btn" disabled={positions.length <= 1} onClick={() => setPositions(current => current.slice(0, -1))}>Précédent</button>
        <button className="btn" disabled={!page.next} onClick={() => {
          const next = page.next;
          if (next) setPositions(current => [...current, next]);
        }}>Suivant</button>
      </nav>
    </section>}
  </div>;
}
