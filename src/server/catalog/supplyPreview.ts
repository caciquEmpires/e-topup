import { syncSupplierPage, type SyncState } from './supplierDelta.ts';
import type { CatalogDraft } from './catalogDraft.ts';

type Feed = Parameters<typeof syncSupplierPage>[2];
export async function supplyPreview(draft: CatalogDraft, expectedRevision: number, feed: Feed) {
  if (!Number.isSafeInteger(expectedRevision) || draft.revision !== expectedRevision ||
      draft.supplierLinks.length > 300 || draft.suppliers.length > 12) throw Error('Invalid revision or bounds');
  const products = draft.products.flatMap(product => product.variants);
  const skus = new Set(products.map(v => v.sku));
  const suppliers = new Set(draft.suppliers.map(s => s.id));
  if (skus.size !== products.length || suppliers.size !== draft.suppliers.length ||
      draft.supplierLinks.some(l => !skus.has(l.sku) || !suppliers.has(l.supplierId))) throw Error('Invalid links');
  const status = new Map<string,Map<string,boolean>>();
  const health = [];
  for (const id of suppliers) {
    const links = draft.supplierLinks.filter(l => l.supplierId === id);
    if (!links.length) { health.push({id,state:'unlinked',pages:0}); continue; }
    let state: SyncState = {supplierId:id,revision:expectedRevision,cursor:null,availability:new Map()};
    let pages = 0;
    const seen = new Set<string>();
    const references = new Set<string>();
    try {
      do {
        if (++pages > 12) throw Error('Page limit');
        state = await syncSupplierPage(links,state,async (...args)=>{
          const page = await feed(...args);
          if (!Array.isArray(page.changes) || page.changes.length>25) throw Error('Invalid page');
          for (const item of page.changes) {
            if (references.has(item.reference)) throw Error('Duplicate observation');
            references.add(item.reference);
          }
          return page;
        });
        if (state.cursor) {
          if (seen.has(state.cursor)) throw Error('Repeated cursor');
          seen.add(state.cursor);
        }
      } while (state.cursor);
      status.set(id,state.availability);
      health.push({id,state:state.availability.size === links.length ? 'ready':'partial',pages});
    } catch {
      // An incomplete page chain cannot establish a negative availability.
      health.push({id,state:'unavailable',pages:Math.min(12,pages)});
    }
  }
  const offers = products.flatMap(v => {
    const observations = draft.supplierLinks.filter(l => l.sku === v.sku)
      .map(l => status.get(l.supplierId)?.get(v.sku));
    const availability = observations.includes(true) ? 'available' :
      observations.length && observations.every(x => x === false) ? 'unavailable' : 'unknown';
    return v.offers.map(({marketId,currency,price}) => ({sku:v.sku,marketId,currency,price,availability}));
  });
  return {revision:expectedRevision,health,offers};
}
