import {supplierAlerts} from './supplierAlerts.ts';
import {createHash} from 'node:crypto';
import { supplyPreview } from './supplyPreview.ts';
import { Router, json, type Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { verifiedOperator } from '../orders/readOrders.ts';

type Choice = { id: string; name: string };
export type Category = Choice & { parentId: string | null };
type Currency = 'DOP' | 'HTG' | 'USD';
type Market = Choice & { currencies: Currency[] };
type Offer = { marketId: string; currency: Currency; price: string };
type Variant = { sku: string; name: string; offers: Offer[] };
type Taxonomy = 'categories' | 'brands';
export type SupplierLink = { sku: string; supplierId: string; reference: string };
export type DraftProduct = { id: string; name: string; categoryId: string; brandId: string; variants: Variant[] };
export type CatalogDraft = {
  revision: number; markets: Market[]; categories: Category[]; brands: Choice[]; products: DraftProduct[];
  suppliers: Choice[]; supplierLinks: SupplierLink[];
};
export type CatalogPublication = Pick<CatalogDraft, 'revision' | 'markets' | 'categories' | 'brands' | 'products'> & {
  publishedAt: string;
};

type StoredDraft = Omit<CatalogDraft, 'markets' | 'products' | 'categories' | 'suppliers' | 'supplierLinks'> & {
  marketId?: string;
  markets?: Market[];
  suppliers?: Choice[];
  supplierLinks?: SupplierLink[];
  categories: (Choice & { parentId?: string | null })[];
  products: (Omit<DraftProduct, 'variants'> & {
    variants: (Omit<Variant, 'offers'> & { offers?: Offer[]; price?: string; currency?: Currency })[];
  })[];
};

class CatalogError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function label(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 80;
}

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9-]{1,48}$/.test(value);

function catalogView(draft: StoredDraft): CatalogDraft {
  const defaultMarket = draft.marketId ?? 'demo-market';
  const markets: Market[] = draft.markets ?? [{ id: defaultMarket, name: defaultMarket, currencies: ['USD', 'DOP', 'HTG'] }];
  return {
    revision: draft.revision,
    markets: markets.map(({ id, name, currencies }) => ({ id, name, currencies })),
    categories: draft.categories.map(({ id, name, parentId }) => ({ id, name, parentId: parentId ?? null })),
    brands: draft.brands.map(({ id, name }) => ({ id, name })),
    suppliers: (draft.suppliers ?? []).map(({ id, name }) => ({ id, name })),
    supplierLinks: (draft.supplierLinks ?? []).map(({ sku, supplierId, reference }) => ({ sku, supplierId, reference })),
    products: draft.products.map(({ id, name, categoryId, brandId, variants }) => ({
      id, name, categoryId, brandId,
      variants: variants.map(({ sku, name, offers, price, currency }) => ({
        sku, name, offers: offers?.map(({ marketId, currency, price }) => ({ marketId, currency, price })) ??
          (price !== undefined && currency ? [{ marketId: defaultMarket, price, currency }] : []),
      })),
    })),
  };
}

function validatedProduct(id: string, input: Partial<DraftProduct> | undefined, draft: CatalogDraft): DraftProduct {
  if (!identifier(id) || !input || !label(input.name) ||
      !draft.categories.some(item => item.id === input.categoryId) ||
      !draft.brands.some(item => item.id === input.brandId) ||
      !Array.isArray(input.variants) || input.variants.length < 1 || input.variants.length > 12) {
    throw new CatalogError(400, 'Produit, catégorie, marque ou variantes invalides');
  }
  const unique = new Set<string>();
  const variants = input.variants.map(variant => {
    if (!variant || typeof variant.sku !== 'string' || !/^[A-Z0-9-]{1,40}$/.test(variant.sku) ||
        unique.has(variant.sku) || !label(variant.name) ||
        !Array.isArray(variant.offers) || variant.offers.length < 1 || variant.offers.length > 12) {
      throw new CatalogError(400, 'Variante ou SKU invalide');
    }
    const offerKeys = new Set<string>();
    const offers = variant.offers.map(offer => {
      const market = offer && draft.markets.find(item => item.id === offer.marketId);
      if (!market || !market.currencies.includes(offer.currency) || typeof offer.price !== 'string' ||
          !/^\d{1,10}(?:\.\d{1,2})?$/.test(offer.price)) {
        throw new CatalogError(400, 'Offre, marché, devise ou prix invalide');
      }
      const key = market.id + '/' + offer.currency;
      if (offerKeys.has(key)) throw new CatalogError(409, 'Une offre existe déjà pour cette devise sur ce marché');
      offerKeys.add(key);
      return { marketId: market.id, currency: offer.currency, price: offer.price };
    });
    unique.add(variant.sku);
    return { sku: variant.sku, name: variant.name.trim(), offers };
  });
  if (draft.products.some(product => product.id !== id && product.variants.some(variant => unique.has(variant.sku)))) {
    throw new CatalogError(409, 'SKU déjà utilisé par un autre produit');
  }
  return { id, name: input.name.trim(), categoryId: input.categoryId!, brandId: input.brandId!, variants };
}

function selectTaxonomy(section: string): Taxonomy {
  if (section !== 'categories' && section !== 'brands') throw new CatalogError(404, 'Référentiel inconnu');
  return section;
}

function saveChoice(draft: CatalogDraft, section: Taxonomy, id: string, body: {
  name?: unknown; parentId?: unknown; replace?: unknown;
}) {
  const existing = draft[section].some(item => item.id === id);
  if (!identifier(id) || !label(body.name) || typeof body.replace !== 'boolean') {
    throw new CatalogError(400, 'Identifiant ou nom invalide');
  }
  if (existing !== body.replace) throw new CatalogError(409, 'Cet élément existe déjà ou a changé');
  const name = body.name.trim();
  const choices = draft[section].filter(item => item.id !== id);
  if (choices.length >= 50 || choices.some(item => item.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) {
    throw new CatalogError(409, 'Nom déjà utilisé ou capacité du référentiel atteinte');
  }
  if (section === 'brands') return { brands: [...choices, { id, name }] };
  const parents = new Map(draft.categories.map(category => [category.id, category.parentId]));
  const parentId = body.parentId ?? null;
  if (parentId !== null && (!identifier(parentId) || !parents.has(parentId))) {
    throw new CatalogError(400, 'Catégorie parente inconnue');
  }
  const seen = new Set([id]);
  for (let ancestor = parentId; ancestor !== null; ancestor = parents.get(ancestor) ?? null) {
    if (seen.has(ancestor)) throw new CatalogError(409, 'Le rattachement créerait un cycle');
    seen.add(ancestor);
  }
  return { categories: [...draft.categories.filter(item => item.id !== id), { id, name, parentId }] };
}

function removeChoice(draft: CatalogDraft, section: Taxonomy, id: string) {
  if (!draft[section].some(item => item.id === id)) throw new CatalogError(404, 'Élément introuvable');
  if (section === 'categories') {
    if (draft.products.some(product => product.categoryId === id) ||
        draft.categories.some(item => item.parentId === id)) {
      throw new CatalogError(409, 'Catégorie utilisée par un produit ou une sous-catégorie');
    }
    return { categories: draft.categories.filter(item => item.id !== id) };
  }
  if (draft.products.some(product => product.brandId === id)) throw new CatalogError(409, 'Marque utilisée par un produit');
  return { brands: draft.brands.filter(item => item.id !== id) };
}

export function createCatalogDraftRouter(auth: Auth, db: Firestore, feed?: Parameters<typeof supplyPreview>[2]) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(verifiedOperator(auth));
  router.use(json({ limit: '32kb' }));
  const draftRef = db.collection('catalogCommercialDrafts').doc('demo-commerce');
  const releaseRef = db.collection('catalogFixturePublications').doc(draftRef.id);
  const grant = (uid: string) => db.collection('catalogOperatorPolicies').doc(uid);
  const fail = (error: unknown, res: Response) => {
    res.status(error instanceof CatalogError ? error.status : 503)
      .json({ error: error instanceof CatalogError ? error.message : 'Catalogue indisponible' });
  };
  const requireAccess = (access: FirebaseFirestore.DocumentSnapshot, permission: 'writeDraft' | 'publishFixture' | 'read') => {
    if (access.get('read') !== true || access.get(permission) !== true || access.get('deny') === true) {
      throw new CatalogError(403, 'Action catalogue refusée');
    }
  };
  const requireRevision = (draft: CatalogDraft, expected: unknown) => {
    if (!Number.isSafeInteger(expected) || draft.revision !== expected) {
      throw new CatalogError(409, 'Le catalogue a changé. Rechargez avant de réessayer.');
    }
  };

  router.get('/', async (_req, res) => {
    try {
      const draft = await db.runTransaction(async transaction => {
        const [access, snapshot] = await transaction.getAll(grant(res.locals.uid), draftRef);
        requireAccess(access, 'read');
        if (!snapshot.exists) throw new CatalogError(503, 'Catalogue indisponible');
        return catalogView(snapshot.data() as StoredDraft);
      }, { readOnly: true });
      res.json(draft);
    } catch (error) {
      fail(error, res);
    }
  });

  if (feed) router.get('/supply-preview', async (req,res) => {
    try {
      if (typeof req.query.revision !== 'string' || !/^\d{1,12}$/.test(req.query.revision)) {
        throw new CatalogError(400,'Révision invalide');
      }
      const revision = Number(req.query.revision);
      const snapshot = () => db.runTransaction(async tx => {
        const [access, draft] = await tx.getAll(grant(res.locals.uid),draftRef);
        requireAccess(access,'read');
        if (access.get('monitorSuppliers') !== true) throw new CatalogError(403,'Suivi fournisseur refusé');
        const view = catalogView(draft.data() as StoredDraft);
        requireRevision(view,revision);
        return view;
      },{readOnly:true});
      const draft = await snapshot();
      const preview = await supplyPreview(draft,revision,feed);
      // No provider work in a retried transaction. Recheck permissions after the asynchronous read.
      const current = await snapshot();
      if (JSON.stringify(current) !== JSON.stringify(draft)) throw new CatalogError(409,'Brouillon modifié');
      res.json(preview);
    } catch (error) { fail(error,res); }
  });

  // Demo feed only. Replace one bounded observation per draft, never a live price.
  if (feed) {
    const observation = db.collection('catalogFixtureSupply').doc(draftRef.id);
    const lifetime = 60_000;
    const fingerprint=(draft:CatalogDraft)=>createHash('sha256').update(JSON.stringify(draft)).digest('hex');
    const inspect = async (tx: FirebaseFirestore.Transaction, uid: string, revision: number, write: boolean) => {
      const [access,source,last] = await tx.getAll(grant(uid),draftRef,observation);
      requireAccess(access,'read');
      if (access.get('monitorSuppliers') !== true || (write && access.get('syncFixture') !== true)) {
        throw new CatalogError(403,'Accès fournisseur refusé');
      }
      if (!source.exists) throw new CatalogError(409,'Brouillon absent');
      const draft = catalogView(source.data() as StoredDraft);
      requireRevision(draft,revision);
      return { draft, last };
    };
    router.post('/supply-sync',async (req,res) => {
      try {
        const revision = req.body?.revision;
        if (!Number.isSafeInteger(revision)) throw new CatalogError(400,'Révision invalide');
        const uid = res.locals.uid;
        const initial = await db.runTransaction(tx => inspect(tx,uid,revision,true),{readOnly:true});
        const observedAt = Date.now();
        const preview = await supplyPreview(initial.draft,revision,feed);
        const available = [...new Set(preview.offers.filter(x=>x.availability==='available').map(x=>x.sku))];
        const expiresAt = observedAt + lifetime;
        const generation = initial.last.exists ? initial.last.get('generation') + 1 : 1;
        await db.runTransaction(async tx => {
          const {draft,last} = await inspect(tx,uid,revision,true);
          if (JSON.stringify(draft)!==JSON.stringify(initial.draft) || !Number.isSafeInteger(generation) ||
              generation !== (last.exists ? last.get('generation') + 1 : 1) ||
              Date.now()<observedAt || Date.now()>=expiresAt) throw new CatalogError(409,'Observation obsolète');
          const digest=fingerprint(draft);
          const previous=last.get('fingerprint')===digest?last.get('incidents')?.alerts??[]:[];
          const incidents=supplierAlerts(preview.health,previous,generation);
          tx.set(observation,{fingerprint:digest,revision,generation,observedAt,expiresAt,available,health:preview.health,incidents});
        });
        res.json({revision,generation,expiresAt,health:preview.health});
      } catch (error) { fail(error,res); }
    });
    router.get('/supply-monitor',async (req,res)=>{
      try {
        const revision=req.query.revision;
        if (typeof revision!=='string'||!/^\d{1,12}$/.test(revision)) throw new CatalogError(400,'Révision invalide');
        const {draft,last}=await db.runTransaction(tx=>inspect(tx,res.locals.uid,Number(revision),false),{readOnly:true});
        if (!last.exists || last.get('fingerprint')!==fingerprint(draft)) throw new CatalogError(409,'Synchronisation requise');
        const now=Date.now();
        const observedAt=last.get('observedAt');
        const stale=!Number.isSafeInteger(observedAt)||observedAt>now||observedAt+lifetime<=now||
          last.get('expiresAt')!==observedAt+lifetime;
        const {alerts,recovered}=last.get('incidents');
        res.json({generation:last.get('generation'),stale,alerts,recovered:stale?[]:recovered,
          health:stale?[]:last.get('health')});
      } catch (error) { fail(error,res); }
    });
    router.get('/supply-offer',async (req,res) => {
      try {
        const {revision,sku,marketId,currency} = req.query;
        if (typeof revision!=='string'||!/^\d{1,12}$/.test(revision)||typeof sku!=='string'||
            !/^[A-Z0-9-]{1,40}$/.test(sku)||!identifier(marketId)||typeof currency!=='string'||
            !['HTG','DOP','USD'].includes(currency)) throw new CatalogError(400,'Sélection invalide');
        const {draft,last} = await db.runTransaction(tx=>inspect(tx,res.locals.uid,Number(revision),false),{readOnly:true});
        const now = Date.now();
        const at = last.get('observedAt');
        const available = last.get('available');
        if (!Number.isSafeInteger(at)||at>now||now>=at+lifetime||last.get('expiresAt')!==at+lifetime||
            last.get('revision')!==draft.revision||last.get('fingerprint')!==fingerprint(draft)||!Array.isArray(available)||!available.includes(sku)) {
          throw new CatalogError(409,'Disponibilité à confirmer');
        }
        const markets = draft.markets.filter(m=>m.id===marketId && m.currencies.some(c=>c===currency));
        const variants = draft.products.flatMap(p=>p.variants).filter(v=>v.sku===sku);
        const offers = variants.flatMap(v=>v.offers).filter(o=>o.marketId===marketId&&o.currency===currency);
        if (markets.length!==1||variants.length!==1||offers.length!==1||
            typeof offers[0].price!=='string'||!/^\d{1,10}(?:\.\d{1,2})?$/.test(offers[0].price)) {
          throw new CatalogError(409,'Offre à confirmer');
        }
        res.json({revision:draft.revision,sku,marketId,currency,price:offers[0].price,expiresAt:at+lifetime});
      } catch(error) { fail(error,res); }
    });
  }

  router.get('/publication', async (_req, res) => {
    try {
      const release = await db.runTransaction(async transaction => {
        const [access, pointer] = await transaction.getAll(grant(res.locals.uid), releaseRef);
        requireAccess(access, 'read');
        if (!pointer.exists) return null;
        const version = await transaction.get(releaseRef.collection('versions').doc(String(pointer.get('revision'))));
        if (!version.exists) throw new CatalogError(503, 'Version publiée indisponible');
        return version.data() as CatalogPublication;
      }, { readOnly: true });
      res.json({ publication: release });
    } catch (error) { fail(error, res); }
  });

  router.post('/publication', async (req, res) => {
    try {
      const revision = await db.runTransaction(async transaction => {
        const [access, snapshot, pointer] = await transaction.getAll(grant(res.locals.uid), draftRef, releaseRef);
        requireAccess(access, 'publishFixture');
        if (!snapshot.exists) throw new CatalogError(503, 'Catalogue indisponible');
        const draft = catalogView(snapshot.data() as StoredDraft);
        requireRevision(draft, req.body?.revision);
        if (!draft.products.length) throw new CatalogError(409, 'Le brouillon ne contient aucun produit');
        if (pointer.get('revision') === draft.revision) return draft.revision;
        const { markets, categories, brands, products } = draft;
        const release: CatalogPublication = {
          revision: draft.revision, publishedAt: new Date().toISOString(), markets, categories, brands,
          products: products.map(product => validatedProduct(product.id, product, draft)),
        };
        transaction.create(releaseRef.collection('versions').doc(String(draft.revision)), release);
        transaction.set(releaseRef, { revision: draft.revision });
        return draft.revision;
      });
      res.json({ revision });
    } catch (error) { fail(error, res); }
  });

  async function update(
    res: Response, expectedRevision: unknown,
    change: (draft: CatalogDraft) => Partial<Pick<CatalogDraft, 'products' | 'categories' | 'brands' | 'supplierLinks'>>,
  ) {
    try {
      const revision = await db.runTransaction(async transaction => {
        const [access, snapshot] = await transaction.getAll(grant(res.locals.uid), draftRef);
        requireAccess(access, 'writeDraft');
        const stored = snapshot.data() as StoredDraft | undefined;
        if (!stored) throw new CatalogError(503, 'Catalogue indisponible');
        const draft = catalogView(stored);
        requireRevision(draft, expectedRevision);
        const revision = draft.revision + 1;
        transaction.update(draftRef, { ...change(draft), revision });
        return revision;
      });
      res.json({ revision });
    } catch (error) {
      fail(error, res);
    }
  }

  router.put('/products/:id', (req, res) => update(res, req.body?.revision, draft => {
    if (typeof req.body.replace !== 'boolean') throw new CatalogError(400, 'Mode d’écriture invalide');
    if (draft.products.some(item => item.id === req.params.id) !== req.body.replace) {
      throw new CatalogError(409, 'Le produit existe déjà ou a changé');
    }
    const product = validatedProduct(req.params.id, req.body.product, draft);
    const previous = draft.products.find(item => item.id === product.id);
    if (previous?.variants.some(variant => draft.supplierLinks.some(link => link.sku === variant.sku)
      && !product.variants.some(next => next.sku === variant.sku))) {
      throw new CatalogError(409, 'Retirez les associations fournisseur de la variante avant de modifier son SKU');
    }
    const products = draft.products.filter(item => item.id !== product.id);
    if (products.length >= 25) throw new CatalogError(409, 'Capacité du catalogue de démonstration atteinte');
    return { products: [...products, product] };
  }));
  router.put('/supplier-links/:supplierId/:sku', (req, res) => update(res, req.body?.revision, draft => {
    const { supplierId, sku } = req.params;
    const reference = typeof req.body.reference === 'string' ? req.body.reference.trim() : '';
    if (!draft.suppliers.some(item => item.id === supplierId) ||
        !draft.products.some(product => product.variants.some(variant => variant.sku === sku)) ||
        !/^[A-Za-z0-9._:/-]{1,80}$/.test(reference)) {
      throw new CatalogError(400, 'Fournisseur, SKU ou référence fournisseur invalide');
    }
    const links = draft.supplierLinks.filter(link => link.supplierId !== supplierId || link.sku !== sku);
    if (links.length >= 300 || links.some(link => link.supplierId === supplierId && link.reference === reference)) {
      throw new CatalogError(409, 'Référence déjà associée ou capacité des associations atteinte');
    }
    return { supplierLinks: [...links, { supplierId, sku, reference }] };
  }));
  router.delete('/supplier-links/:supplierId/:sku', (req, res) => update(res, req.body?.revision, draft => {
    const { supplierId, sku } = req.params;
    const links = draft.supplierLinks.filter(link => link.supplierId !== supplierId || link.sku !== sku);
    if (links.length === draft.supplierLinks.length) throw new CatalogError(404, 'Association introuvable');
    return { supplierLinks: links };
  }));
  router.put('/:section/:id', (req, res) => update(res, req.body?.revision, draft =>
    saveChoice(draft, selectTaxonomy(req.params.section), req.params.id, req.body)));
  router.delete('/:section/:id', (req, res) => update(res, req.body?.revision, draft =>
    removeChoice(draft, selectTaxonomy(req.params.section), req.params.id)));
  return router;
}
