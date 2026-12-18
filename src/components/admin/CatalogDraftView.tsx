import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { CatalogDraft, CatalogPublication, DraftProduct, SupplierLink } from '../../server/catalog/catalogDraft';

type Variant = DraftProduct['variants'][number];
type Offer = Variant['offers'][number];
type ChoiceEditor = { section: 'categories' | 'brands'; id: string; name: string; parentId: string; replace: boolean };
const newVariant = (market: CatalogDraft['markets'][number]): Variant => ({
  sku: '', name: '', offers: [{ marketId: market.id, price: '', currency: market.currencies[0] }],
});
const route = '/api/admin/catalog-draft';

async function json<T>(user: User, path: string, options: RequestInit = {}): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch(path, {
    ...options, cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Catalogue indisponible');
  return result as T;
}

export default function CatalogDraftView({ user }: { user: User }) {
  const [draft, setDraft] = useState<CatalogDraft | null>(null);
  const [publication, setPublication] = useState<CatalogPublication | null>(null);
  const [supplierLink, setSupplierLink] = useState<SupplierLink>({ sku: '', supplierId: '', reference: '' });
  const [product, setProduct] = useState<DraftProduct | null>(null);
  const [choice, setChoice] = useState<ChoiceEditor | null>(null);
  const [replace, setReplace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      json<CatalogDraft>(user, route, { signal: controller.signal }),
      json<{ publication: CatalogPublication | null }>(user, route + '/publication', { signal: controller.signal }),
    ])
      .then(([value, release]) => {
        if (!controller.signal.aborted) { setDraft(value); setPublication(release.publication); }
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [user, reload]);

  function setVariant(index: number, patch: Partial<DraftProduct['variants'][number]>) {
    setProduct(current => current && ({
      ...current, variants: current.variants.map((variant, i) => i === index ? { ...variant, ...patch } : variant),
    }));
  }

  async function save(path: string, method: 'PUT' | 'DELETE' | 'POST', payload: object, message: string, close: () => void) {
    if (!draft || saving) return;
    setError(''); setNotice(''); setSaving(true);
    try {
      await json<{ revision: number }>(user, route + path, {
        method, body: JSON.stringify({ revision: draft.revision, ...payload }),
      });
      setNotice(message);
      close();
      const [nextDraft, release] = await Promise.all([
        json<CatalogDraft>(user, route), json<{ publication: CatalogPublication | null }>(user, route + '/publication'),
      ]);
      setDraft(nextDraft);
      setPublication(release.publication);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Écriture indisponible'); }
    finally { setSaving(false); }
  }

  const associationPath = (link: SupplierLink) =>
    '/supplier-links/' + encodeURIComponent(link.supplierId) + '/' + encodeURIComponent(link.sku);

  return <div className="design-view">
    <p className="crumb">Administration / Catalogue</p>
    <div className="orders-heading"><h1>Catalogue commercial</h1>
      <button className="btn primary" disabled={!draft?.markets[0] || saving} onClick={() => {
        if (!draft?.markets[0]) return;
        setProduct({ id: '', name: '', categoryId: '', brandId: '', variants: [newVariant(draft.markets[0])] });
        setReplace(false); setChoice(null); setNotice(''); setError('');
      }}>Nouveau produit</button></div>
    <p>Catalogue synthétique{draft && ' · ' + draft.markets.map(market => market.name).join(' · ')}</p>
    {error && <p role="alert">{error}{' '}<button className="btn" onClick={() => {
      setError(''); setReload(current => current + 1);
    }}>Recharger</button></p>}
    {notice && <p role="status">{notice}</p>}
    {draft && <section className="panel" aria-labelledby="catalog-publication-title">
      <div className="orders-heading"><h2 id="catalog-publication-title">Publication locale</h2>
        <button className="btn primary" disabled={saving || !draft.products.length || publication?.revision === draft.revision}
          onClick={() => void save('/publication', 'POST', {}, 'Version locale publiée.', () => {})}>
          Publier la révision {draft.revision} sur fixtures
        </button>
      </div>
      {publication ? <details>
        <summary>Consulter la révision publiée {publication.revision}</summary>
        <ul>{publication.products.map(item => <li key={item.id}>
          <strong>{item.name}</strong>
          <ul>{item.variants.map(variant => <li key={variant.sku}>
            {variant.name} · {variant.offers.map(offer =>
              (publication.markets.find(market => market.id === offer.marketId)?.name ?? offer.marketId) +
              ' : ' + offer.price + ' ' + offer.currency).join(' · ')}
          </li>)}</ul>
        </li>)}</ul>
      </details> : <p>Aucune version publiée.</p>}
    </section>}
    {draft && <section className="panel" aria-labelledby="catalog-products">
      <h2 id="catalog-products">Brouillons</h2>
      {draft.products.length === 0 && <p>Aucun brouillon.</p>}
      {draft.products.map(item => <div className="orders-row" key={item.id}>
        <div><button className="btn" disabled={saving} onClick={() => {
          setProduct(item); setReplace(true); setChoice(null); setNotice(''); setError('');
        }}>{item.name}</button><p>{item.variants.map(variant => variant.sku).join(', ')}</p></div>
        <p>{draft.categories.find(choice => choice.id === item.categoryId)?.name}</p>
        <p>{draft.brands.find(choice => choice.id === item.brandId)?.name}</p>
      </div>)}
    </section>}
    {draft && product && <form className="panel orders-filters" aria-label="Brouillon de produit" onSubmit={event => {
      event.preventDefault();
      void save('/products/' + encodeURIComponent(product.id), 'PUT', { product, replace },
        'Brouillon enregistré.', () => setProduct(null));
    }}>
      <fieldset disabled={saving} className="orders-filters">
      <legend>{replace ? 'Modifier le produit' : 'Nouveau produit'}</legend>
      <label>Identifiant<input required className="btn" value={product.id} maxLength={48}
        readOnly={replace}
        onChange={event => setProduct({ ...product, id: event.target.value.toLowerCase() })} /></label>
      <label>Nom du produit<input required className="btn" maxLength={80} value={product.name}
        onChange={event => setProduct({ ...product, name: event.target.value })} /></label>
      <label>Catégorie<select required className="btn" value={product.categoryId}
        onChange={event => setProduct({ ...product, categoryId: event.target.value })}>
        <option value="">Choisir</option>{draft.categories.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
      </select></label>
      <label>Marque<select required className="btn" value={product.brandId}
        onChange={event => setProduct({ ...product, brandId: event.target.value })}>
        <option value="">Choisir</option>{draft.brands.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
      </select></label>
      {product.variants.map((variant, index) => {
        const nextOffer = draft.markets.flatMap(market => market.currencies.map(currency => ({
          marketId: market.id, currency, price: '',
        }))).find(candidate => !variant.offers.some(offer =>
          offer.marketId === candidate.marketId && offer.currency === candidate.currency));
        function setOffer(offerIndex: number, patch: Partial<Offer>) {
          setVariant(index, { offers: variant.offers.map((current, i) => i === offerIndex ? { ...current, ...patch } : current) });
        }
        return <fieldset className="panel orders-filters" key={index}>
        <legend>Variante {index + 1}</legend>
        <label>SKU<input required className="btn" maxLength={40} value={variant.sku}
          onChange={event => setVariant(index, { sku: event.target.value.toUpperCase() })} /></label>
        <label>Libellé<input required className="btn" maxLength={80} value={variant.name}
          onChange={event => setVariant(index, { name: event.target.value })} /></label>
        {variant.offers.map((offer, offerIndex) => <fieldset className="orders-filters" key={offerIndex}>
          <legend>Offre {offerIndex + 1}</legend>
          <label>Marché<select className="btn" value={offer.marketId} onChange={event => {
            const market = draft.markets.find(item => item.id === event.target.value);
            if (market) setOffer(offerIndex, { marketId: market.id,
              currency: market.currencies.includes(offer.currency) ? offer.currency : market.currencies[0] });
          }}>{draft.markets.map(market => <option key={market.id} value={market.id}>{market.name}</option>)}</select></label>
          <label>Prix<input required className="btn" inputMode="decimal" value={offer.price}
            onChange={event => setOffer(offerIndex, { price: event.target.value.replace(',', '.') })} /></label>
          <label>Devise<select className="btn" value={offer.currency}
            onChange={event => setOffer(offerIndex, { currency: event.target.value as Offer['currency'] })}>
            {draft.markets.find(market => market.id === offer.marketId)?.currencies.map(currency =>
              <option key={currency}>{currency}</option>)}
          </select></label>
          {variant.offers.length > 1 && <button type="button" className="btn" onClick={() =>
            setVariant(index, { offers: variant.offers.filter((_offer, i) => i !== offerIndex) })}>Retirer cette offre</button>}
        </fieldset>)}
        <button type="button" className="btn" disabled={!nextOffer || variant.offers.length >= 12}
          onClick={() => { if (nextOffer) setVariant(index, { offers: [...variant.offers, nextOffer] }); }}>Ajouter une offre</button>
        {product.variants.length > 1 && <button type="button" className="btn" onClick={() => {
          setProduct(current => current && ({ ...current, variants: current.variants.filter((_item, i) => i !== index) }));
        }}>Retirer cette variante</button>}
      </fieldset>})}
      <button className="btn" type="button" disabled={product.variants.length >= 12} onClick={() => {
        setProduct(current => current && ({ ...current, variants: [...current.variants, newVariant(draft.markets[0])] }));
      }}>Ajouter une variante</button>
      <button className="btn primary" type="submit">Enregistrer le brouillon</button>
      <button className="btn" type="button" onClick={() => setProduct(null)}>Annuler</button>
      </fieldset>
    </form>}
    {draft && <div className="orders-detail">
      {(['categories', 'brands'] as const).map(section => <section className="panel" key={section}>
        <div className="orders-heading"><h2>{section === 'categories' ? 'Catégories' : 'Marques'}</h2>
          <button type="button" className="btn" disabled={saving} onClick={() => {
            setChoice({ section, id: '', name: '', parentId: '', replace: false }); setProduct(null); setError(''); setNotice('');
          }}>{section === 'categories' ? 'Nouvelle catégorie' : 'Nouvelle marque'}</button></div>
        <ul>
          {draft[section].map(item => {
            const parentId = 'parentId' in item ? item.parentId as string | null : null;
            const parent = parentId && draft.categories.find(category => category.id === parentId)?.name;
            return <li key={item.id}>
              <button className="btn" disabled={saving} onClick={() => {
                setChoice({ section, id: item.id, name: item.name, parentId: parentId ?? '', replace: true });
                setProduct(null); setError(''); setNotice('');
              }}>{item.name}</button>{parent && ' · ' + parent}
            </li>;
          })}
        </ul>
      </section>)}
    </div>}
    {draft && choice && <form className="panel" aria-label="Référentiel catalogue" onSubmit={event => {
      event.preventDefault();
      void save('/' + choice.section + '/' + encodeURIComponent(choice.id), 'PUT', {
        name: choice.name, parentId: choice.parentId || null, replace: choice.replace,
      }, 'Référentiel enregistré.', () => setChoice(null));
    }}>
      <fieldset className="orders-filters" disabled={saving}>
        <legend>{choice.section === 'categories' ? 'Catégorie' : 'Marque'}</legend>
        <label>Identifiant du référentiel<input className="btn" required maxLength={48} readOnly={choice.replace}
          value={choice.id} onChange={event => setChoice({ ...choice, id: event.target.value.toLowerCase() })} /></label>
        <label>Nom du référentiel<input className="btn" required maxLength={80} value={choice.name}
          onChange={event => setChoice({ ...choice, name: event.target.value })} /></label>
        {choice.section === 'categories' && <label>Catégorie parente<select className="btn" value={choice.parentId}
          onChange={event => setChoice({ ...choice, parentId: event.target.value })}>
          <option value="">Aucune</option>{draft.categories.filter(item => item.id !== choice.id).map(item =>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        <button className="btn primary" type="submit">Enregistrer le référentiel</button>
        {choice.replace && <button className="btn" type="button" onClick={() => {
          void save('/' + choice.section + '/' + encodeURIComponent(choice.id), 'DELETE', {},
            'Élément retiré du référentiel.', () => setChoice(null));
        }}>Retirer</button>}
        <button className="btn" type="button" onClick={() => setChoice(null)}>Annuler</button>
      </fieldset>
    </form>}
    {draft && draft.suppliers.length > 0 && <section className="panel" aria-labelledby="catalog-suppliers-title">
      <h2 id="catalog-suppliers-title">Associations fournisseurs</h2>
      {draft.supplierLinks.length > 0 && <ul>{draft.supplierLinks.map(link => <li key={associationPath(link)}>
        {link.sku} · {draft.suppliers.find(item => item.id === link.supplierId)?.name} · {link.reference}{' '}
        <button className="btn" disabled={saving} aria-label={'Retirer l’association ' + link.sku + ' ' + link.supplierId}
          onClick={() => void save(associationPath(link), 'DELETE', {}, 'Association retirée.', () => {})}>Retirer</button>
      </li>)}</ul>}
      <form onSubmit={event => {
        event.preventDefault();
        void save(associationPath(supplierLink), 'PUT', { reference: supplierLink.reference },
          'Association enregistrée.', () => setSupplierLink({ sku: '', supplierId: '', reference: '' }));
      }}>
        <fieldset className="orders-filters" disabled={saving || draft.products.length === 0}>
          <legend>Lier une référence fournisseur</legend>
          <label>SKU commercial<select className="btn" required value={supplierLink.sku}
            onChange={event => setSupplierLink({ ...supplierLink, sku: event.target.value })}>
            <option value="">Choisir</option>{draft.products.flatMap(item =>
              item.variants.map(variant => <option key={variant.sku}>{variant.sku}</option>))}
          </select></label>
          <label>Fournisseur<select className="btn" required value={supplierLink.supplierId}
            onChange={event => setSupplierLink({ ...supplierLink, supplierId: event.target.value })}>
            <option value="">Choisir</option>{draft.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Référence fournisseur<input className="btn" required maxLength={80} value={supplierLink.reference}
            onChange={event => setSupplierLink({ ...supplierLink, reference: event.target.value })} /></label>
          <button className="btn" type="submit">Enregistrer l’association</button>
        </fieldset>
      </form>
    </section>}
  </div>;
}
