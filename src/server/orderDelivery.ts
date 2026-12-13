import type { Express, Request, RequestHandler, Response } from 'express';
import { buildHexzOrderNote, isHexzOrderBoundTo } from '../utils/hexzBinding.ts';
import { normalizeHexzOrder, type HexzOrderDetail } from '../utils/hexzApi.ts';
import { parseTargetSchemaJson } from '../utils/clientMath.ts';
import { validateTarget, matchesStoredTarget } from '../utils/checkoutTarget.ts';
import {
  buildFirestoreUpdateWrite, type FirestoreRestTarget,
  type readFirestoreDocRest, type commitFirestoreWritesRest,
} from '../utils/firestoreRest.ts';

type Fields = Record<string, unknown>;
type Dependencies = {
  target: FirestoreRestTarget;
  read: typeof readFirestoreDocRest;
  commit: typeof commitFirestoreWritesRest;
  lookup: (id: string) => Promise<{ok: boolean; order: HexzOrderDetail | null}>;
  create: (payload: Fields, key: string) => Promise<{ok: boolean; data: Fields | null}>;
};

function destination(order: Fields, item: Fields) {
  const raw = order.targetPayloadJson ?? '';
  if (typeof raw !== 'string' || raw.length > 400) throw Error();
  const input = raw ? JSON.parse(raw) : undefined;
  if (!matchesStoredTarget(input, raw)) throw Error();
  const schema = item.targetSchemaJson || '[]';
  if (typeof schema !== 'string') throw Error();
  const fields = JSON.parse(schema);
  const targetSchema = parseTargetSchemaJson(schema);
  if (!Array.isArray(fields) || fields.length !== targetSchema.length) throw Error();
  const targetFields = item.targetFields ?? [];
  if (!Array.isArray(targetFields) || targetFields.some(key => typeof key !== 'string')) throw Error();
  return validateTarget(input, {targetSchema, targetFields, requiresTarget:item.requiresTarget === true}).targetPayload;
}

export function mountOrderDelivery(app: Express, verify: RequestHandler, deps: Dependencies) {
  const handler = (sync: boolean) => async (
    req: Request & {userUid?: string; userToken?: string}, res: Response
  ) => {
    const id = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
    const {userUid: uid, userToken: bearerToken} = req;
    const {target} = deps;
    const fail = (status: number, error: string) => { res.status(status).json({error}); };
    const conflict = () => fail(409, 'Livraison à vérifier. Actualisez la commande avant de poursuivre.');
    if (!uid || !bearerToken) return fail(403, 'Accès refusé.');
    if (!/^[A-Za-z0-9_-]{3,128}$/.test(id)) return fail(400, 'Identifiant commande invalide.');
    if (!target.projectId) return fail(503, 'Service indisponible.');
    const read = (collection: string, docId: string) => deps.read({target, bearerToken, collection, docId});
    const snapshot = await read('clientOrders', id);
    const order = snapshot.data;
    if (!snapshot.ok || !order || order.ownerUid !== uid) {
      return fail(snapshot.status === 404 ? 404 : 403, 'Commande introuvable ou accès refusé.');
    }
    const version = snapshot.updateTime;
    if (!version || order.paymentStatus !== 'PAYE' || order.refundStatus !== 'AUCUN') return conflict();
    const pending = order.fulfillmentStatus === 'EN_ATTENTE' || order.fulfillmentStatus === 'EN_COURS';
    const patch = async (patchFields: Fields) => {
      const write = buildFirestoreUpdateWrite({
        target, collection:'clientOrders', docId:id, patchFields,
        serverTimestampFields:['updatedAt'], updateTimePrecondition:version,
      });
      return (await deps.commit({target, bearerToken, writes:[write]})).ok;
    };

    // Both endpoints can refresh a previously linked order. A failed lookup
    // must never fall through to creation, even if only a reference survived.
    const existing = [order.hexzOrderId, order.hexzReferenceCode]
      .find((value): value is string => typeof value === 'string' && !!value.trim())?.trim();
    let supplier: HexzOrderDetail | null;
    if (existing) {
      const result = await deps.lookup(existing);
      if (!result.ok || !result.order) return fail(503, 'Vérification de la livraison indisponible.');
      supplier = result.order;
    } else if (sync) {
      res.json({ok:true, fulfillmentStatus:order.fulfillmentStatus, hexzOrder:null});
      return;
    } else {
      if (!pending || order.giftCardCode || (Array.isArray(order.deliveredCodes) && order.deliveredCodes.length)) {
        return conflict();
      }
      const itemId = order.catalogItemId;
      if (typeof itemId !== 'string' || !itemId.trim()) return conflict();
      const catalog = await read('publicCatalog', itemId);
      if (!catalog.ok || !catalog.data) return conflict();
      const item = catalog.data;
      const product = typeof item.hexzProductId === 'string' ? item.hexzProductId.trim() : '';
      const settings = product ? await read('storeSettings', 'public') : null;
      if (!product || !settings?.ok || settings.data?.autoFulfillHexz !== true) {
        if (!await patch({fulfillmentStatus:'EN_ATTENTE', fulfillmentError:''})) return conflict();
        res.json({ok:true, manualFulfillment:true, fulfillmentStatus:'EN_ATTENTE'});
        return;
      }
      const quantity = order.quantity;
      if (product !== order.hexzProductId || typeof quantity !== 'number' ||
          !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) return conflict();
      let payload;
      try { payload = destination(order, item); } catch { return conflict(); }
      const message = typeof order.giftMessage === 'string' ? order.giftMessage.trim().slice(0,120) : '';
      const key = 'etp-cli-' + id;
      if (key.length > 64) return conflict();
      // Recheck after the catalog and settings reads, before contacting the supplier.
      const latest = await read('clientOrders', id);
      if (!latest.ok || !latest.data || latest.updateTime !== version) return conflict();
      const created = await deps.create({
        items:[{catalog_item_id:product, quantity, ...(payload ? {target_payload:payload} : {}),
          ...(message ? {gift_message:message} : {})}],
        on_failure:'refund', note:buildHexzOrderNote(uid, id),
      }, key);
      // Uncertain creation is not a confirmed failure. Keep the original key.
      const initial = created.ok && normalizeHexzOrder(created.data);
      if (!initial) return fail(503, 'Création à vérifier avant toute nouvelle tentative.');
      if (initial.status === 'confirmed' || initial.status === 'processing') {
        await new Promise(resolve => setTimeout(resolve, 450));
      }
      const refreshed = await deps.lookup(initial.id || initial.referenceCode);
      supplier = refreshed.ok && refreshed.order ? refreshed.order : initial;
    }
    if (!isHexzOrderBoundTo(supplier.note, uid, id)) {
      return fail(403, 'Cette commande fournisseur n’est pas associée à votre commande.');
    }
    const codes = supplier.codes.length ? supplier.codes : supplier.items.flatMap(line => line.codes);
    const status = ['completed','partially_completed'].includes(supplier.status) ? 'LIVRE'
      : ['failed','cancelled','refunded'].includes(supplier.status) ? 'ECHEC' : 'EN_COURS';
    if (pending && !await patch({
      fulfillmentStatus:status, hexzOrderId:supplier.id || existing || '',
      hexzReferenceCode:supplier.referenceCode || existing || '',
      giftCardCode:codes.join(' · ').slice(0,400), deliveredCodes:codes.slice(0,50),
      fulfillmentError:(supplier.statusReasonMessage || '').slice(0,290),
    })) return conflict();
    res.json({ok:true, patched:pending, fulfillmentStatus:status, hexzOrder:supplier});
  };
  // Local overlap guard only. The stable supplier key still spans instances.
  const running = new Set<string>();
  const fulfill = handler(false);
  app.post('/api/client/orders/:orderId/fulfill', verify, async (req: Request & {userUid?: string}, res) => {
    const key = JSON.stringify([req.userUid, String(req.params.orderId).trim()]);
    if (running.has(key)) {
      res.status(409).json({error:'Livraison déjà en cours de vérification.'});
      return;
    }
    running.add(key);
    try {
      await fulfill(req, res);
    } finally {
      running.delete(key);
    }
  });
  app.post('/api/client/orders/:orderId/sync', verify, handler(true));
}
