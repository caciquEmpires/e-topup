import {
  ArrowLeft, ArrowRight, CircleDollarSign, Gift, List, RotateCcw, Search,
  ShoppingBag, TrendingUp, Truck, Users, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import {
  currencies, defaultCommercialFilters, useMerchantCardCount, useMerchantOrderCount, useClientWalletBalance,
  type CommercialFilters, type Measurement, type MerchantCurrency,
} from './adminMetrics';

export function Panel({ id, title, description, wide, children }: {
  id: string; title: string; description?: string; wide?: boolean; children: ReactNode;
}) {
  return <section className={wide ? 'panel wide' : 'panel'} id={id} aria-labelledby={id + '-title'}>
    <div className="panel-head">
      <div><h2 id={id + '-title'}>{title}</h2>{description && <p className="note">{description}</p>}</div>
    </div>
    {children}
  </section>;
}

function Statistic({ label, icon: Icon, value = null, note, unit, currency }: {
  label: string; icon: LucideIcon; value?: Measurement; note: string; unit?: string; currency?: MerchantCurrency;
}) {
  const text = typeof value === 'number'
    ? currency ? formatMoney(value, currency) : new Intl.NumberFormat('fr').format(value) + (unit ? ' ' + unit : '')
    : value === 'loading' ? 'Chargement…' : 'Indisponible';
  return <div className="metric">
    <dt className="metric-head">{label}<span className="metric-icon"><Icon size={17} aria-hidden="true" /></span></dt>
    <dd aria-live="polite">{text}</dd>
    <dd className="note metric-note">{note}</dd>
  </div>;
}

function formatMoney(amount: number, currency: MerchantCurrency) {
  return new Intl.NumberFormat('fr', { style: 'currency', currency, currencyDisplay: 'code' }).format(amount);
}

function Unavailable({ chart }: { chart?: boolean }) {
  return <p className={chart ? 'empty stat-empty' : 'empty'}>Indisponible</p>;
}

function CurrencyField({ currency, onChange }: {
  currency: MerchantCurrency; onChange?: (currency: MerchantCurrency) => void;
}) {
  return <label>Devise<select name="currency" defaultValue={onChange ? undefined : currency}
    value={onChange ? currency : undefined}
    onChange={onChange ? event => onChange(event.target.value as MerchantCurrency) : undefined}>
    {currencies.map(code => <option key={code}>{code}</option>)}
  </select></label>;
}

export function DashboardView({ uid, visible, openSearch }: { uid: string; visible: boolean; openSearch: () => void }) {
  const [filters, setFilters] = useState(defaultCommercialFilters);
  const count = useMerchantOrderCount(visible ? uid : null, filters);
  const balance = useClientWalletBalance(visible ? uid : null, filters.currency);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: CommercialFilters = {
      days: Number(data.get('days')) as CommercialFilters['days'],
      currency: data.get('currency') as MerchantCurrency,
      market: String(data.get('market')),
      product: String(data.get('product')).trim(),
      supplier: String(data.get('supplier')).trim(),
    };
    setFilters(next);
  }

  return <div className="design-view">
    <p className="crumb">Administration</p>
    <div className="title-row">
      <div><h1>Tableau de bord</h1><p className="subtext">Suivez l’activité commerciale par devise, marché et période.</p></div>
      <a href="#ewallet" className="btn primary"><Wallet size={17} aria-hidden="true" />Ouvrir e-Wallet</a>
    </div>
    <form className="filters" aria-label="Filtres commerciaux" onSubmit={applyFilters}
      onReset={() => setFilters(defaultCommercialFilters)}>
      <label>Période<select name="days" defaultValue="30"><option value="30">30 jours</option><option value="7">7 jours</option><option value="90">90 jours</option></select></label>
      <CurrencyField currency={defaultCommercialFilters.currency} />
      <label>Marché<select name="market"><option value="">Tous les marchés</option><option>République dominicaine</option><option>Haïti</option></select></label>
      <label>Produit<input name="product" type="search" placeholder="Tous les produits" /></label>
      <label>Fournisseur<input name="supplier" type="search" placeholder="Tous les fournisseurs" /></label>
      <div className="toolbar">
        <button className="btn" type="reset" title="Réinitialiser les filtres"><RotateCcw size={16} aria-hidden="true" />Réinitialiser</button>
        <button className="btn" type="submit">Appliquer</button>
      </div>
    </form>
    <p className="note" role="status">
      {filters.days} jours · {filters.currency}. Le nombre de commandes couvre l’historique marchand.
      {filters.market || filters.supplier ? ' La source ne permet pas le filtrage par marché ou fournisseur.' : ''}
    </p>
    <h2 className="section-title">Indicateurs commerciaux</h2>
    <dl className="metrics">
      <Statistic label="Chiffre d’affaires" icon={CircleDollarSign} note="Source consolidée à raccorder" />
      <Statistic label="Bénéfice net" icon={TrendingUp} note="Coûts et résultats à consolider" />
      <Statistic label="Nombre de commandes" icon={ShoppingBag} value={count} note="Historique marchand · tous statuts" />
      <Statistic label="Clients actifs" icon={Users} note="Source d’activité à raccorder" />
      <Statistic label="Soldes des portefeuilles clients" icon={Wallet} value={balance} currency={filters.currency} note="Instantané par devise" />
      <Statistic label="Soldes des fournisseurs" icon={Truck} note="Instantané séparé par devise" />
    </dl>
    <div className="grid">
      <Panel id="sales" title="Évolution des ventes"><Unavailable chart /></Panel>
      <Panel id="markets" title="Ventes par marché"><Unavailable /></Panel>
      <Panel id="statuses" title="Commandes par statut"><Unavailable /></Panel>
      <Panel id="products" title="Produits les plus vendus"><Unavailable /></Panel>
      <Panel id="transactions" title="Transactions récentes"><Unavailable /></Panel>
      <Panel id="quick" title="Actions rapides">
        <a className="action" href="#ewallet"><Wallet size={17} aria-hidden="true" />Ouvrir e-Wallet<ArrowRight size={15} aria-hidden="true" /></a>
        <a className="action" href="#history"><List size={17} aria-hidden="true" />Ouvrir l’historique marchand<ArrowRight size={15} aria-hidden="true" /></a>
        <button type="button" className="action search-trigger" onClick={openSearch}><Search size={17} aria-hidden="true" />Rechercher un outil</button>
      </Panel>
    </div>
  </div>;
}

export function WalletOverview({ uid }: { uid: string }) {
  const [currency, setCurrency] = useState<MerchantCurrency>('DOP');
  const cardCount = useMerchantCardCount(uid);
  const balance = useClientWalletBalance(uid, currency);
  return <div className="design-view">
    <p className="crumb">Administration</p>
    <div className="title-row">
      <div><h1>e-Wallet</h1><p className="subtext">Consultez les soldes clients, les mouvements et les stocks.</p></div>
      <a href="#dashboard" className="btn"><ArrowLeft size={17} aria-hidden="true" />Tableau de bord</a>
    </div>
    <form className="filters" aria-label="Filtres e-Wallet" onSubmit={event => event.preventDefault()}
      onReset={() => setCurrency('DOP')}>
      <CurrencyField currency={currency} onChange={setCurrency} />
      <button className="btn" type="reset"><RotateCcw size={15} aria-hidden="true" />Réinitialiser</button>
    </form>
    <p className="note" role="status">Devise {currency} · Le stock de cartes reste exprimé en unités.</p>
    <p className="notice">Les soldes clients, les stocks de cartes et les soldes fournisseurs sont affichés séparément.</p>
    <h2 className="section-title">Vue d’ensemble</h2>
    <dl className="metrics">
      <Statistic label="Soldes monétaires clients" icon={Wallet} value={balance} currency={currency} note="Instantané par devise" />
      <Statistic label="Cartes cadeaux" icon={Gift} value={cardCount} unit="cartes" note="Cartes actives · toutes devises" />
      <Statistic label="Soldes fournisseurs" icon={Truck} note="Instantané par devise" />
    </dl>
    <div className="grid wallet-sections">
      <Panel id="soldes" title="Portefeuilles clients" description="Soldes disponibles par devise."><ul className="breakdown"><li><span>Total des soldes clients</span><strong>{typeof balance === 'number' ? formatMoney(balance, currency) : balance === 'loading' ? 'Chargement…' : 'Indisponible'}</strong></li></ul></Panel>
      <Panel id="depots" title="Dépôts" description="Dépôts par état et par devise.">
        <Unavailable /><p className="wallet-list"><a className="btn" href="#deposits">Ouvrir la gestion des dépôts</a></p>
      </Panel>
      <Panel id="transactions" title="Transactions" wide description="Mouvements du portefeuille client dans la devise sélectionnée."><Unavailable chart /></Panel>
      <Panel id="cartes" title="Cartes cadeaux" description="Inventaire indépendant des soldes.">
        <ul className="breakdown"><li><span>Stock actif</span><strong>{typeof cardCount === 'number' ? cardCount + ' cartes' : cardCount === 'loading' ? 'Chargement…' : 'Indisponible'}</strong></li></ul>
        <p className="wallet-list"><a className="btn" href="#giftcards">Ouvrir la gestion des cartes cadeaux</a></p>
      </Panel>
      <Panel id="fournisseurs" title="Portefeuilles fournisseurs" description="Soldes indépendants des comptes clients."><Unavailable /></Panel>
      <Panel id="parametres" title="Paramètres" wide><p className="empty">Configuration des portefeuilles prévue.</p></Panel>
    </div>
  </div>;
}
