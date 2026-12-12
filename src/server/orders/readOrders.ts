import {appendAudit} from '../admin/demoAudit.ts';
import type {Scope} from '../admin/access.ts';
import { deliveryLog, validAttempt } from './fixtureDelivery.ts';
import {minor,receiptCode} from './fixtureReceipt.ts';
import { createHash, randomUUID } from 'node:crypto';
import { FieldPath, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { Router, type RequestHandler } from 'express';
import { customerProfiles } from '../clients/customerProfiles.ts';
import { decodePageCursor, encodePageCursor } from '../pageCursor.ts';

export const ordersPageSize = 25;
type Source = 'merchant' | 'client';
type Money = { amount: string; currency: string };
export type OrderRow = {
  source: Source;
  scopeId: string;
  reference: string;
  createdAt: string | null;
  declaredPayment: 'paid' | 'pending' | 'cancelled' | 'refunded' | 'unknown';
  delivery: 'pending' | 'in-progress' | 'delivered' | 'failed' | 'unknown';
  total: Money | null;
};

type Evidence = {
  canonicalPath: string;
  source: Source;
  scopeId: string;
  marketId: string;
  regionId?: string;
  entityId: string;
  kind: 'server-checkout' | 'approved-historical';
  verified: boolean;
  customerId?: string;
};
type Binding = Evidence & { version: string; evidenceId: string; state: 'verified' | 'revoked' };
type CheckoutContext = Evidence & {
  state: 'pending' | 'finalized';
  result?: { id: string; version: string };
  fingerprint?: string;
};
type Policy = {
  version: string;
  read: string[];
  finance: string[];
  denyFinanceScopes: string[];
  denyScopes: string[];
  denyOrders: string[];
  documents?: string[];
  denyDocuments?: string[];
};
type Filter = {
  scope: string; source: Source | ''; unknown: boolean; reference: string;
  from: string; to: string; payment: OrderRow['declaredPayment'] | ''; delivery: OrderRow['delivery'] | '';
};
type Position = { date: string | null; id: string };

export class ReadError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const collection = {
  offers: 'ordersCheckoutOffers',
  checkout: 'ordersCheckoutContexts',
  evidence: 'ordersCommercialEvidence',
  registry: 'ordersCommercialRegistry',
  policy: 'ordersOperatorPolicies',
  partitions: 'ordersReadPartitions',
  audit: 'ordersCommercialAudit',
};

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validOrderId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const stableId = (path: string) => createHash('sha256').update(path).digest('hex');
const normalizedReference = (reference: string) => reference.trim().toUpperCase();
const validReference = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z0-9-]{1,64}$/.test(value);

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? value : null;
}

function calendarDay(value: unknown): value is string {
  return value === '' || (typeof value === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
    && isoDate(value + 'T00:00:00.000Z') !== null);
}

function money(value: Money | null | undefined): Money | null {
  if (!value || typeof value.amount !== 'string' || typeof value.currency !== 'string' ||
      !/^\d{1,16}(?:\.\d{1,6})?$/.test(value.amount) || !/^[A-Z]{3}$/.test(value.currency)) return null;
  return { amount: value.amount, currency: value.currency };
}

function publicRow(id: string, row: OrderRow) {
  return {
    id,
    source: row.source,
    reference: row.reference,
    createdAt: isoDate(row.createdAt),
    total: money(row.total),
    declaredPayment: row.declaredPayment,
    paymentEvidence: 'unverified' as const,
    delivery: row.delivery,
  };
}

function canonicalPathMatches(evidence: Evidence) {
  const parts = evidence.canonicalPath.split('/');
  return evidence.source === 'client'
    ? parts.length === 2 && parts[0] === 'clientOrders' && validId(parts[1])
    : evidence.source === 'merchant' && parts.length === 4 && parts[0] === 'users' &&
      validId(parts[1]) && parts[2] === 'orders' && validId(parts[3]);
}

export function createOrdersStore(db: Firestore) {
  const partition = (scope: string) => db.collection(collection.partitions).doc(scope);

  function checkOrder(evidenceId: string, order: OrderRow) {
    if (!validId(evidenceId) || !validId(order.scopeId) || !validReference(normalizedReference(order.reference))) {
      throw new Error('Rattachement ou référence invalide');
    }
  }

  async function publishFromProof(
    transaction: Transaction, proof: Evidence | undefined, evidenceId: string,
    order: OrderRow, expectedVersion: string | null,
  ) {
      if (!proof || proof.verified !== true || !['server-checkout', 'approved-historical'].includes(proof.kind) ||
          !validId(proof.entityId) || !validId(proof.marketId) || proof.scopeId !== order.scopeId ||
          proof.source !== order.source || !canonicalPathMatches(proof)) throw new Error('Preuve commerciale invalide');
      const id = stableId(proof.canonicalPath);
      const registry = db.collection(collection.registry).doc(id);
      const previous = (await transaction.get(registry)).data() as Binding | undefined;
      if ((previous?.version ?? null) !== expectedVersion ||
          (previous && previous.canonicalPath !== proof.canonicalPath)) throw new Error('Version de rattachement modifiée');
      const version = randomUUID();
      const scope = partition(order.scopeId);
      const existingScope = await transaction.get(scope);
      if (existingScope.exists &&
          (existingScope.get('entityId') !== proof.entityId || existingScope.get('marketId') !== proof.marketId)) {
        throw new Error('Entité ou marché incompatible avec le périmètre');
      }
      const customerId = proof.customerId ?? null;
      if (customerId !== null) {
        if (proof.source !== 'client' || !validId(customerId)) throw new Error('Rattachement client invalide');
        const profile = await transaction.get(customerProfiles(db, proof.scopeId).doc(customerId));
        if (profile.get('scopeId') !== proof.scopeId) throw new Error('Rattachement client invalide');
      }
      const createdAt = isoDate(order.createdAt);
      if (previous && previous.scopeId !== order.scopeId) {
        const oldScope = partition(previous.scopeId);
        transaction.delete(oldScope.collection('rows').doc(id));
        transaction.set(oldScope, { version }, { merge: true });
      }
      const publishedAt = new Date();
      transaction.set(registry, { ...proof, evidenceId, version, state: 'verified' });
      transaction.set(scope.collection('rows').doc(id), {
        publishedAt: publishedAt.toISOString(),
        source: order.source, scopeId: order.scopeId, createdAt, dateUnknown: createdAt === null,
        customerId,
        reference: normalizedReference(order.reference), total: money(order.total),
        declaredPayment: order.declaredPayment,
        delivery: order.source === 'merchant' ? 'unknown' : order.delivery,
      });
      transaction.set(scope, { version, entityId: proof.entityId, marketId: proof.marketId }, { merge: true });
      transaction.create(db.collection(collection.audit).doc(version), {
        id, oldVersion: expectedVersion, version, action: 'publish', evidenceId, recordedAt: publishedAt,
      });
      return { id, version };
  }

  // Points d’écriture internes. Aucun endpoint ne permet de les appeler.
  async function publish(evidenceId: string, order: OrderRow, expectedVersion: string | null) {
    checkOrder(evidenceId, order);
    return db.runTransaction(async transaction => {
      const proof = (await transaction.get(db.collection(collection.evidence).doc(evidenceId)))
        .data() as Evidence | undefined;
      return publishFromProof(transaction, proof, evidenceId, order, expectedVersion);
    });
  }

  async function prepareCheckout(offerId: string, source: Source, canonicalPath: string, customerId?: string) {
    if (!validId(offerId)) throw new Error('Offre commerciale invalide');
    const context = db.collection(collection.checkout).doc();
    await db.runTransaction(async transaction => {
      const offer = await transaction.get(db.collection(collection.offers).doc(offerId));
      const { scopeId, entityId, marketId, regionId, active } = offer.data() ?? {};
      if (active !== true || !validId(scopeId) || !validId(entityId) || !validId(marketId)) {
        throw new Error('Offre commerciale indisponible');
      }
      const proof: CheckoutContext = {
        scopeId, entityId, marketId, canonicalPath, source, kind: 'server-checkout',
        verified: true, state: 'pending',
      };
      if (validId(regionId)) proof.regionId = regionId;
      if (!canonicalPathMatches(proof)) throw new Error('Référence de commande invalide');
      if (customerId !== undefined) {
        if (source !== 'client' || !validId(customerId)) throw new Error('Rattachement client invalide');
        const customer = await transaction.get(customerProfiles(db, scopeId).doc(customerId));
        if (customer.get('scopeId') !== scopeId || customer.get('status') !== 'active') {
          throw new Error('Rattachement client invalide');
        }
        proof.customerId = customerId;
      }
      transaction.create(context, { ...proof, offerId });
    });
    return context.id;
  }

  async function finalizeCheckout(contextId: string, finalizedPath: string, order: OrderRow) {
    checkOrder(contextId, order);
    return db.runTransaction(async transaction => {
      const context = db.collection(collection.checkout).doc(contextId);
      const checkout = (await transaction.get(context)).data() as CheckoutContext | undefined;
      if (!checkout || checkout.verified !== true || checkout.kind !== 'server-checkout' ||
          checkout.canonicalPath !== finalizedPath ||
          checkout.scopeId !== order.scopeId || checkout.source !== order.source) {
        throw new Error('Commande et contexte commercial incompatibles');
      }
      const fingerprint = stableId(JSON.stringify([
        order.source, order.scopeId, normalizedReference(order.reference), isoDate(order.createdAt),
        money(order.total), order.declaredPayment, order.delivery,
      ]));
      if (checkout.state === 'finalized') {
        if (checkout.fingerprint !== fingerprint || !checkout.result) throw new Error('Rejeu de checkout incohérent');
        return checkout.result;
      }
      if (checkout.state !== 'pending') throw new Error('État de checkout invalide');
      const { scopeId, entityId, marketId, canonicalPath, source, customerId } = checkout;
      const proof: Evidence = {
        scopeId, entityId, marketId, canonicalPath, source, kind: 'server-checkout', verified: true,
      };
      if (validId(checkout.regionId)) proof.regionId = checkout.regionId;
      if (customerId !== undefined) proof.customerId = customerId;
      const result = await publishFromProof(transaction, proof, contextId, order, null);
      transaction.create(db.collection(collection.evidence).doc(contextId), proof);
      transaction.update(context, { state: 'finalized', fingerprint, result });
      return result;
    });
  }

  async function revoke(id: string, expectedVersion: string) {
    if (!validOrderId(id)) throw new Error('Référence invalide');
    return db.runTransaction(async transaction => {
      const registry = db.collection(collection.registry).doc(id);
      const binding = (await transaction.get(registry)).data() as Binding | undefined;
      if (!binding || binding.state !== 'verified' || binding.version !== expectedVersion) {
        throw new Error('Version de rattachement modifiée');
      }
      const version = randomUUID();
      const scope = partition(binding.scopeId);
      transaction.update(registry, { state: 'revoked', version });
      transaction.delete(scope.collection('rows').doc(id));
      transaction.set(scope, { version }, { merge: true });
      transaction.create(db.collection(collection.audit).doc(version), {
        id, oldVersion: expectedVersion, version, action: 'revoke', recordedAt: new Date(),
      });
    });
  }

  function requirePolicy(data: unknown, scope: string) {
    const policy = data as Policy | undefined;
    if (!policy || !validId(policy.version) ||
        ![policy.read, policy.finance, policy.denyFinanceScopes, policy.denyScopes, policy.denyOrders].every(Array.isArray) ||
        policy.denyScopes.includes('*') || policy.denyScopes.includes(scope) || (!policy.read.includes(scope) && !policy.read.includes('*'))) {
      throw new ReadError(403, 'Périmètre refusé');
    }
    return policy;
  }

  async function list(uid: string, filter: Filter, token: string, signingKey: Buffer) {
    return db.runTransaction(async transaction => {
      const scope = partition(filter.scope);
      const [policyDoc, scopeDoc] = await transaction.getAll(
        db.collection(collection.policy).doc(uid), scope,
      );
      const policy = requirePolicy(policyDoc.data(), filter.scope);
      const generation = scopeDoc.get('version');
      if (!scopeDoc.exists || !validId(generation)) return { orders: [], next: null };
      const context = JSON.stringify([uid, filter, policy.version, generation]);
      const after = token ? decodeCursor(context, token, signingKey) : undefined;
      let query = scope.collection('rows').orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
      if (filter.source) query = query.where('source', '==', filter.source);
      if (filter.unknown) query = query.where('dateUnknown', '==', true);
      if (filter.from || filter.to) query = query.where('createdAt', '>=', (filter.from || '0001-01-01') + 'T00:00:00.000Z');
      if (filter.to) query = query.where('createdAt', '<=', filter.to + 'T23:59:59.999Z');
      if (filter.payment) query = query.where('declaredPayment', '==', filter.payment);
      if (filter.delivery) query = query.where('delivery', '==', filter.delivery);
      if (filter.reference) query = query.where('reference', '==', filter.reference);
      if (after) query = query.startAfter(after.date, after.id);
      const rows = (await transaction.get(query.limit(ordersPageSize + 1))).docs;
      const consumed = rows.slice(0, ordersPageSize);
      const last = consumed.at(-1);
      return {
        orders: consumed.flatMap(doc => {
          const row = doc.data() as OrderRow;
          return row.scopeId === filter.scope && !policy.denyOrders.includes('*') && !policy.denyOrders.includes(doc.id)
            ? [publicRow(doc.id, row)] : [];
        }),
        next: last && rows.length > ordersPageSize
          ? encodePageCursor(JSON.stringify({ date: last.get('createdAt'), id: last.id }), context, signingKey) : null,
      };
    }, { readOnly: true });
  }

  async function detail(uid: string, scopeId: string, id: string) {
    return db.runTransaction(async transaction => {
      const [policyDoc, order] = await transaction.getAll(
        db.collection(collection.policy).doc(uid), partition(scopeId).collection('rows').doc(id),
      );
      const policy = requirePolicy(policyDoc.data(), scopeId);
      const row = order.data() as OrderRow | undefined;
      if (!row || row.scopeId !== scopeId || policy.denyOrders.includes('*') || policy.denyOrders.includes(id)) return null;
      const finance = !policy.denyFinanceScopes.includes('*') && !policy.denyFinanceScopes.includes(scopeId) &&
        (policy.finance.includes(scopeId) || policy.finance.includes('*'));
      const version = order.get('proofVersion');
      const history: { kind: 'created' | 'published' | 'confirmed' | 'processing' | 'delivered'; at: string }[] = [];
      const createdAt = isoDate(row.createdAt);
      const publishedAt = isoDate(order.get('publishedAt'));
      if (createdAt) history.push({ kind: 'created', at: createdAt });
      if (publishedAt) history.push({ kind: 'published', at: publishedAt });
      const confirmedAt = isoDate(order.get('confirmedAt'));
      let verified = false;
      let auditScope:Scope|undefined;
      if (validId(version) && row.declaredPayment === 'paid' && row.source === 'client') {
        const link = await transaction.get(db.collection(collection.registry).doc(id));
        if (link.get('state') !== 'verified' || link.get('verified') !== true ||
            link.get('version') !== version || link.get('scopeId') !== scopeId ||
            link.get('kind') !== 'server-checkout' || link.get('source') !== 'client' ||
            !validId(link.get('customerId')) || link.get('customerId') !== order.get('customerId')) return null;
        const total = money(row.total);
        const amount = minor(total);
        verified = !!confirmedAt && !!total && !!amount && amount !== '0' &&
          order.get('confirmedMinor') === amount && order.get('confirmedCurrency') === total.currency;
        if (verified && total && validId(link.get('regionId'))) auditScope={entity:link.get('entityId'),
          market:link.get('marketId'),region:link.get('regionId'),currency:total.currency as Scope['currency']};
        if (verified && confirmedAt) history.push({ kind: 'confirmed', at: confirmedAt });
      }
      let deliveryEvidence = row.source === 'client' && order.get('deliveryVersion') === undefined ? 'declared' : 'unknown';
      if (verified && confirmedAt && version === order.get('deliveryVersion') &&
          (row.delivery === 'in-progress' || row.delivery === 'delivered')) {
        const log = deliveryLog(db, id);
        const [start, end] = await transaction.getAll(log.doc('in-progress'), log.doc('delivered'));
        const started = isoDate(start.get('at'));
        const finished = isoDate(end.get('at'));
        const attempt = start.get('attempt');
        const matches = (doc: typeof start, step: string) =>
          doc.get('orderId') === id && doc.get('scope') === scopeId && doc.get('version') === version &&
          doc.get('step') === step && doc.get('attempt') === attempt &&
          validOrderId(doc.get('receiptHash')) && doc.get('receiptHash') === order.get('proofReceiptHash');
        const now = new Date().toISOString();
        if (started && started >= confirmedAt && started <= now && validAttempt(attempt) && matches(start, 'in-progress') &&
            (row.delivery === 'delivered' ? finished && finished >= started && finished <= now && matches(end, 'delivered') : !end.exists)) {
          deliveryEvidence = 'fixture-confirmed';
          history.push({kind:'processing', at:started});
          if (finished) history.push({kind:'delivered', at:finished});
        }
      }
      history.sort((a,b) => a.at.localeCompare(b.at));
      let receipt = null;
      if (verified && auditScope && Array.isArray(policy.documents) && Array.isArray(policy.denyDocuments) &&
          policy.documents.includes(scopeId) && !policy.denyDocuments.includes('*') && !policy.denyDocuments.includes(scopeId)) {
        const issue = await transaction.get(db.collection('demoReceipts').doc(id));
        const total = money(row.total);
        const eventKey = issue.get('eventKey');
        const amountMinor = minor(total);
        if (total && amountMinor && amountMinor !== '0' && issue.get('amountMinor') === amountMinor &&
            issue.get('currency') === total.currency && issue.get('at') === confirmedAt &&
            validOrderId(eventKey) && issue.get('code') === receiptCode(eventKey, id, version) &&
            issue.get('scope') === scopeId && issue.get('version') === version &&
            issue.get('kind') === 'demo-non-fiscal' && validOrderId(issue.get('code'))) {
          appendAudit(db,transaction,auditScope,'receipt.read',uid,id,version);
          receipt = { code: issue.get('code'), issuedAt: issue.get('at'), kind: 'demo-non-fiscal', total };
        }
      }
      return { ...publicRow(id, row), history, deliveryEvidence, paymentEvidence: verified ? 'fixture-confirmed' : 'unverified',
        finance: finance ? { cost: null } : undefined, receipt };
    });
  }

  async function customerHistory(
    transaction: Transaction, uid: string, scope: string, customerId: string, cursor: string, key: Buffer,
  ) {
    const parent = partition(scope);
    const [policyDoc, partitionDoc] = await transaction.getAll(db.collection(collection.policy).doc(uid), parent);
    let policy: Policy;
    try {
      policy = requirePolicy(policyDoc.data(), scope);
    } catch (error) {
      if (error instanceof ReadError && error.status === 403) return null;
      throw error;
    }
    const generation = partitionDoc.get('version');
    if (!validId(generation)) {
      if (cursor) throw new ReadError(409, 'L’historique a changé. Reprenez à la première page.');
      return { entries: [], next: null };
    }
    const context = JSON.stringify(['customer-history', uid, scope, customerId, policy.version, generation]);
    const after = cursor ? decodeCursor(context, cursor, key) : null;
    let query = parent.collection('rows')
      .where('customerId', '==', customerId).where('source', '==', 'client')
      .orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
    if (after) query = query.startAfter(after.date, after.id);
    const rows = await transaction.get(query.limit(11));
    const consumed = rows.docs.slice(0, 10);
    const last = consumed.at(-1);
    return {
      entries: consumed.flatMap(doc => {
        const row = doc.data() as OrderRow;
        if (row.scopeId !== scope || policy.denyOrders.includes('*') || policy.denyOrders.includes(doc.id)) return [];
        const { id, reference, createdAt, declaredPayment, delivery } = publicRow(doc.id, row);
        return [{ id, reference, createdAt, declaredPayment, delivery }];
      }),
      next: last && rows.size > 10
        ? encodePageCursor(JSON.stringify({ date: last.get('createdAt'), id: last.id }), context, key) : null,
    };
  }

  return { prepareCheckout, finalizeCheckout, publish, revoke, list, detail, customerHistory };
}

function decodeCursor(context: string, token: string, key: Buffer): Position {
  if (token.length > 256 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new ReadError(400, 'Curseur invalide');
  }
  const payload = decodePageCursor(token, context, key);
  if (!payload) throw new ReadError(409, 'La vue a changé. Reprenez depuis la première page.');
  const cursor = JSON.parse(payload) as Position;
  if (!validOrderId(cursor.id) || (cursor.date !== null && isoDate(cursor.date) === null)) {
    throw new ReadError(400, 'Curseur invalide');
  }
  return cursor;
}

export function verifiedOperator(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    const authHeader = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') ?? '');
    if (!authHeader) { res.status(401).json({ error: 'Session requise' }); return; }
    try {
      const identity = await auth.verifyIdToken(authHeader[1], true);
      if (!identity.email_verified || !validId(identity.uid)) {
        res.status(403).json({ error: 'Session refusée' }); return;
      }
      res.locals.uid = identity.uid;
      res.locals.authTime = typeof identity.auth_time === 'number' ? identity.auth_time * 1000 : NaN;
      res.locals.secondFactor = Boolean(identity.firebase?.sign_in_second_factor);
    } catch { res.status(401).json({ error: 'Session invalide' }); return; }
    next();
  };
}

export function createOrdersRouter(
  auth: Auth, store: ReturnType<typeof createOrdersStore>, signingKey: Buffer,
) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(verifiedOperator(auth));
  const replyError = (error: unknown, res: import('express').Response) => {
    res.status(error instanceof ReadError ? error.status : 503)
      .json({ error: error instanceof ReadError ? error.message : 'Lecture momentanément indisponible' });
  };
  router.get('/', async (req, res) => {
    const { scope, source = '', unknown = '', reference = '', cursor = '',
      from = '', to = '', payment = '', delivery = '' } = req.query;
    if (!validId(scope) || !['', 'merchant', 'client'].includes(String(source)) ||
        typeof source !== 'string' || (unknown !== '' && unknown !== '1') ||
        typeof reference !== 'string' || (reference !== '' && !validReference(normalizedReference(reference))) ||
        typeof cursor !== 'string' || !calendarDay(from) || !calendarDay(to) ||
        (from !== '' && to !== '' && from > to) || (unknown === '1' && (from !== '' || to !== '')) ||
        typeof payment !== 'string' || !['', 'paid', 'pending', 'cancelled', 'refunded', 'unknown'].includes(payment) ||
        typeof delivery !== 'string' || !['', 'pending', 'in-progress', 'delivered', 'failed', 'unknown'].includes(delivery)) {
      res.status(400).json({ error: 'Filtres invalides' }); return;
    }
    try {
      res.json(await store.list(res.locals.uid, {
        scope, source: source as Filter['source'], unknown: unknown === '1',
        reference: normalizedReference(reference), from, to,
        payment: payment as Filter['payment'], delivery: delivery as Filter['delivery'],
      }, cursor, signingKey));
    } catch (error) { replyError(error, res); }
  });
  router.get('/:id', async (req, res) => {
    const { scope } = req.query;
    const notFound = () => res.status(404).json({ error: 'Commande introuvable' });
    if (!validId(scope) || !validOrderId(req.params.id)) { notFound(); return; }
    try {
      const detail = await store.detail(res.locals.uid, scope, req.params.id);
      if (!detail) { notFound(); return; }
      res.json(detail);
    } catch (error) {
      if (error instanceof ReadError && error.status === 403) { notFound(); return; }
      replyError(error, res);
    }
  });
  return router;
}
