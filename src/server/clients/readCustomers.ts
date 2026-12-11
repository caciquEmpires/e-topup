import { Router, json, type Response } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import { type createOrdersStore, ReadError, verifiedOperator } from '../orders/readOrders.ts';
import {
  customerProfiles, validProfileId, supportReasons, type CustomerProfile, type CustomerPreferences, type SupportCase,
} from './customerProfiles.ts';
import { decodePageCursor, encodePageCursor } from '../pageCursor.ts';

type Policy = { read: string[]; deny: string[]; denyProfiles: string[]; writePreferences?: string[]; support?: string[] };
const profilePageSize = 25;

function readablePolicy(data: unknown, scope: string): Policy | null {
  const policy = data as Policy | undefined;
  if (!policy || !Array.isArray(policy.read) || !Array.isArray(policy.deny) ||
      !Array.isArray(policy.denyProfiles) || policy.deny.includes('*') || policy.denyProfiles.includes('*') || policy.deny.includes(scope) || !policy.read.includes(scope)) return null;
  return policy;
}

function publicProfile(id: string, data: FirebaseFirestore.DocumentData): CustomerProfile {
  return {
    id, label: typeof data.label === 'string' ? data.label : 'Profil',
    reference: typeof data.reference === 'string' ? data.reference : 'Référence indisponible',
    status: data.status === 'active' ? 'active' : 'inactive',
  };
}

function publicPreferences(data: unknown): CustomerPreferences | null {
  const value = data as Partial<CustomerPreferences> | undefined;
  if (!value || (value.language !== 'fr' && value.language !== 'es') ||
      (value.theme !== 'light' && value.theme !== 'dark') ||
      typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1) return null;
  return { language: value.language, theme: value.theme, revision: value.revision };
}

const allowed = (list: string[] | undefined, scope: string) => Array.isArray(list) && list.includes(scope);

export function createCustomerRouter(auth: Auth, db: Firestore, orders: ReturnType<typeof createOrdersStore>, cursorKey: Buffer) {
  const router = Router();
  const policyDoc = (uid: string) => db.collection('customerOperatorPolicies').doc(uid);
  const notFound = (res: Response) => res.status(404).json({ error: 'Profil introuvable' });
  const unavailable = (res: Response) => res.status(503).json({ error: 'Lecture des clients indisponible' });
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(verifiedOperator(auth));
  router.use(json({ limit: '4kb' }));

  router.get('/:scope', async (req, res) => {
    const { scope } = req.params;
    const { cursor = '' } = req.query;
    if (!validProfileId(scope) || typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{0,256}$/.test(cursor)) {
      res.status(400).json({ error: 'Périmètre ou curseur invalide' });
      return;
    }
    try {
      const result = await db.runTransaction(async transaction => {
        const policy = readablePolicy((await transaction.get(policyDoc(res.locals.uid))).data(), scope);
        if (!policy) return { status: 403 as const };
        // La clé de reprise peut appartenir à un profil filtré. Elle reste chiffrée dans le curseur.
        const context = JSON.stringify([
          res.locals.uid, scope, [...policy.denyProfiles].sort(), [...policy.read].sort(), [...policy.deny].sort(),
        ]);
        const after = cursor ? decodePageCursor(cursor, context, cursorKey) : null;
        if (cursor && !validProfileId(after)) return { status: 409 as const };
        let query = customerProfiles(db, scope).orderBy(FieldPath.documentId());
        if (after) query = query.startAfter(after);
        const rows = await transaction.get(query.limit(profilePageSize + 1));
        const consumed = rows.docs.slice(0, profilePageSize);
        const last = consumed.at(-1);
        return {
          status: 200 as const,
          profiles: consumed.flatMap(doc => doc.get('scopeId') === scope && !policy.denyProfiles.includes(doc.id)
            ? [publicProfile(doc.id, doc.data())] : []),
          next: last && rows.size > profilePageSize ? encodePageCursor(last.id, context, cursorKey) : null,
        };
      }, { readOnly: true });
      if (result.status === 403) { res.status(403).json({ error: 'Périmètre clients refusé' }); return; }
      if (result.status === 409) {
        res.status(409).json({ error: 'La pagination a expiré. Reprenez depuis la première page.' });
        return;
      }
      res.json({ profiles: result.profiles, next: result.next });
    } catch { unavailable(res); }
  });

  router.get('/:scope/:id', async (req, res) => {
    const { scope, id } = req.params;
    if (!validProfileId(scope) || !validProfileId(id)) { notFound(res); return; }
    const { historyCursor = '' } = req.query;
    if (typeof historyCursor !== 'string' || !/^[A-Za-z0-9_-]{0,256}$/.test(historyCursor)) {
      res.status(400).json({ error: 'Curseur historique invalide' });
      return;
    }
    try {
      const result = await db.runTransaction(async transaction => {
        const [policySnapshot, doc] = await transaction.getAll(
          policyDoc(res.locals.uid), customerProfiles(db, scope).doc(id),
        );
        const policy = readablePolicy(policySnapshot.data(), scope);
        const profile = doc.data();
        if (!policy || !profile || profile.scopeId !== scope || policy.denyProfiles.includes(id)) return null;
        const history = await orders.customerHistory(transaction, res.locals.uid, scope, id, historyCursor, cursorKey);
        const canSupport = allowed(policy.support, scope);
        const support = canSupport
          ? (await transaction.get(doc.ref.collection('fixtureSupport').orderBy('createdAt', 'desc').limit(10)))
            .docs.map(item => ({
              id: item.id, reason: item.get('reason'), stage: item.get('stage'), createdAt: item.get('createdAt'),
            })) as SupportCase[]
          : null;
        return {
          profile: publicProfile(id, profile), history: history?.entries ?? null, historyNext: history?.next ?? null,
          preferences: publicPreferences(profile.preferences),
          canEditPreferences: allowed(policy.writePreferences, scope), support,
        };
      }, { readOnly: true });
      if (!result) { notFound(res); return; }
      res.json(result);
    } catch (error) {
      if (error instanceof ReadError) { res.status(error.status).json({ error: error.message }); return; }
      unavailable(res);
    }
  });

  router.put('/:scope/:id/preferences', async (req, res) => {
    const { scope, id } = req.params;
    if (!validProfileId(scope) || !validProfileId(id)) { notFound(res); return; }
    const { language, theme, revision } = req.body ?? {};
    if ((language !== 'fr' && language !== 'es') || (theme !== 'light' && theme !== 'dark') || !Number.isSafeInteger(revision)) {
      res.status(400).json({ error: 'Préférences invalides' });
      return;
    }
    try {
      const result = await db.runTransaction(async transaction => {
        const [access, doc] = await transaction.getAll(policyDoc(res.locals.uid), customerProfiles(db, scope).doc(id));
        const policy = readablePolicy(access.data(), scope);
        if (!policy || !doc.exists || doc.get('scopeId') !== scope || policy.denyProfiles.includes(id)) {
          return { status: 404 as const };
        }
        if (!allowed(policy.writePreferences, scope)) return { status: 403 as const };
        const previous = publicPreferences(doc.get('preferences'));
        if ((previous?.revision ?? 0) !== revision) return { status: 409 as const };
        const preferences = { language, theme, revision: revision + 1 };
        transaction.update(doc.ref, { preferences });
        return { status: 200 as const, preferences };
      });
      if (result.status === 404) { notFound(res); return; }
      if (result.status === 403) { res.status(403).json({ error: 'Modification des préférences refusée' }); return; }
      if (result.status === 409) {
        res.status(409).json({ error: 'Les préférences ont changé. Rechargez la fiche.' });
        return;
      }
      res.json({ preferences: result.preferences });
    } catch { unavailable(res); }
  });

  router.put('/:scope/:id/support/:ticket', async (req, res) => {
    const { scope, id, ticket } = req.params;
    const { reason, stage } = req.body ?? {};
    if (!validProfileId(scope) || !validProfileId(id) || !validProfileId(ticket)) { notFound(res); return; }
    if ((stage !== 'open' && stage !== 'closed') || (stage === 'open' && !supportReasons.includes(reason))) {
      res.status(400).json({ error: 'Dossier d’assistance invalide' });
      return;
    }
    try {
      const result = await db.runTransaction(async transaction => {
        const [access, profile] = await transaction.getAll(policyDoc(res.locals.uid), customerProfiles(db, scope).doc(id));
        const policy = readablePolicy(access.data(), scope);
        if (!policy || !profile.exists || profile.get('scopeId') !== scope || policy.denyProfiles.includes(id)) {
          return 404;
        }
        if (!allowed(policy.support, scope)) return 403;
        const file = await transaction.get(profile.ref.collection('fixtureSupport').doc(ticket));
        if (stage === 'closed') {
          if (!file.exists) return 404;
          if (file.get('stage') === 'open') transaction.update(file.ref, { stage });
        } else if (file.exists) {
          if (file.get('reason') !== reason || file.get('stage') !== 'open') return 409;
        } else transaction.create(file.ref, { reason, stage, createdAt: new Date().toISOString() });
        return 200;
      });
      if (result === 404) { notFound(res); return; }
      if (result === 403) { res.status(403).json({ error: 'Assistance refusée' }); return; }
      if (result === 409) { res.status(409).json({ error: 'Le dossier existe déjà avec un autre état' }); return; }
      res.json({ id: ticket });
    } catch { unavailable(res); }
  });
  return router;
}
