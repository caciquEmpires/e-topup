import {classifyHexzSection,normalizeHexzCatalogItems} from '../../utils/hexzApi.ts';

export type HexzBinding={
  reference:string; sku:string; region:string; section:string; providerSku:string;
  currency:string; cost:string;
};

// Isolated adapter for one supplier page. The operator's binding is independent of the feed.
export function hexzChanges(raw:unknown,bindings:readonly HexzBinding[]) {
  const reject=():never=>{throw Error('Observation HEXZ non confirmée');};
  if (!Array.isArray(raw)||raw.length>25||bindings.length>300) return reject();
  const expected=new Map(bindings.map(b=>[b.reference,b]));
  if (expected.size!==bindings.length) return reject();
  const seen=new Set<string>();
  return raw.map(value=>{
    if (!value||typeof value!=='object'||Array.isArray(value)) return reject();
    const b=expected.get(value.product_id);
    // The legacy parser supplies display defaults. Check raw fields before accepting availability.
    if (!b||seen.has(b.reference)||!b.sku||!b.region||!b.providerSku||!b.currency||
        value.region!==b.region||value.sku!==b.providerSku||value.section!==b.section||
        !classifyHexzSection(b.section).isKnown||value.status!=='active'||value.currency!==b.currency||
        typeof value.price!=='string'||value.price!==b.cost||!/^\d{1,9}(\.\d{1,4})?$/.test(b.cost)||
        !(Number(b.cost)>0)||typeof value.in_stock!=='boolean'||value.min_quantity!==1||
        !Number.isSafeInteger(value.available_stock)||value.available_stock<0||
        value.in_stock!==(value.available_stock>0)) return reject();
    seen.add(b.reference);
    if (value.stock_by_region!=null) {
      const regions=value.stock_by_region;
      if(typeof regions!=='object'||Array.isArray(regions)||!Object.hasOwn(regions,b.region)) return reject();
      const region=regions[b.region];
      if(region?.product_id!==b.reference||region.available_stock!==value.available_stock||
          region.in_stock!==value.in_stock) return reject();
    }
    const [item]=normalizeHexzCatalogItems([value]);
    if (!item||item.productId!==b.reference||item.region!==b.region||item.sku!==b.providerSku||
        item.priceNumber!==Number(b.cost)||item.currency!==b.currency||item.section!==b.section) return reject();
    return {reference:b.reference,expectedSku:b.sku,available:item.inStock};
  });
}
