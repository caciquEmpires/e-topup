import type { SupplierLink } from './catalogDraft.ts';

type Change = { expectedSku?:string; reference: string; available: boolean };
type Feed = { changes: Change[]; next: string | null };
type ReadPage = (supplierId: string, after: string | null, limit: number) => Promise<Feed>;

// Private draft only. A cursor belongs to one supplier and one revision.
export type SyncState = {
  revision: number; supplierId: string; cursor: string | null;
  availability: Map<string, boolean>;
};

export async function syncSupplierPage(links: readonly SupplierLink[], state: SyncState, read: ReadPage) {
  const refs = new Map<string, string>();
  const skus = new Set<string>();
  for (const link of links) {
    if (link.supplierId !== state.supplierId) continue;
    if (!link.reference || !link.sku || refs.has(link.reference) || skus.has(link.sku)) {
      throw new Error('Ambiguous supplier mapping');
    }
    refs.set(link.reference, link.sku);
    skus.add(link.sku);
  }
  if (!refs.size || refs.size > 300) throw new Error('Invalid supplier scope');
  const page = await read(state.supplierId, state.cursor, 25);
  if (!Array.isArray(page.changes) || page.changes.length > 25 ||
      (page.next !== null && (typeof page.next !== 'string' || !page.next || page.next.length > 512 ||
        page.next === state.cursor))) throw new Error('Invalid supplier page');
  const availability = new Map([...state.availability].filter(([sku]) => skus.has(sku)));
  const seen = new Set<string>();
  for (const change of page.changes) {
    const sku = refs.get(change.reference);
    if (!sku || (change.expectedSku!==undefined && change.expectedSku!==sku) || seen.has(sku) || typeof change.available !== 'boolean') throw new Error('Invalid supplier delta');
    seen.add(sku);
    availability.set(sku, change.available);
  }
  return { ...state, cursor: page.next, availability };
}
