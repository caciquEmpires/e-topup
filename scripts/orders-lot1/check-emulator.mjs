import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { adaptClientFixture, fixtureAccessFromGrants } from '../../src/utils/orderReadFixture.ts';

const projectId = 'demo-orders-lot1';
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
const auth = getAuth(initializeApp({ projectId }));
const authOrigin = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const documents = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`;
const testId = crypto.randomUUID();

async function request(url, options, expected) {
  const response = await fetch(url, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(45_000),
  }).catch(error => {
    throw new Error(`${options.method ?? 'GET'} ${new URL(url).pathname} a échoué`, { cause: error });
  });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body.error ?? {}));
  return body;
}

async function createIdentity(label, emailVerified) {
  const email = `${label}-${testId}@example.test`;
  const password = crypto.randomUUID();
  const user = await auth.createUser({ email, password, emailVerified });
  const session = await request(`${authOrigin}/accounts:signInWithPassword?key=demo-key`, {
    method: 'POST',
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    headers: { 'Content-Type': 'application/json' },
  }, 200);
  return { uid: user.uid, token: session.idToken };
}

async function put(path, fields, token = 'owner', expected = 200) {
  await request(`${documents}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  }, expected);
}

async function seed(path, field, uid, dated = false) {
  const fields = { [field]: { stringValue: uid } };
  if (dated) fields.createdAt = { timestampValue: '2026-12-01T12:00:00Z' };
  await put(path, fields);
}

async function get(path, token, expected) {
  return request(`${documents}/${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }, expected);
}

async function list(token, uid, dated, expected) {
  const structuredQuery = { from: [{ collectionId: 'clientOrders' }], limit: 10 };
  if (uid) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: 'ownerUid' }, op: 'EQUAL', value: { stringValue: uid },
      },
    };
  }
  if (dated) structuredQuery.orderBy = [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }];
  return request(`${documents}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
  }, expected);
}

const buyer = await createIdentity('buyer', true);
const other = await createIdentity('other', true);
const unverified = await createIdentity('unverified', false);
const globalOperator = await createIdentity('global', true);
const outsideOperator = await createIdentity('outside', true);
const clientPath = `clientOrders/dated-${testId}`;
const undatedPath = `clientOrders/undated-${testId}`;
const unverifiedPath = `clientOrders/unverified-${testId}`;
const merchantPath = `users/${buyer.uid}/orders/merchant-${testId}`;
await seed(clientPath, 'ownerUid', buyer.uid, true);
await seed(undatedPath, 'ownerUid', buyer.uid);
await seed(unverifiedPath, 'ownerUid', unverified.uid);
await seed(merchantPath, 'ownerId', buyer.uid);

await get(clientPath, buyer.token, 200);
await get(clientPath, null, 403);
await get(clientPath, other.token, 403);
await get(unverifiedPath, unverified.token, 403);
await get(merchantPath, buyer.token, 403);
await get(merchantPath, other.token, 403);
await list(buyer.token, undefined, false, 403);
await list(other.token, buyer.uid, false, 403);
await list(unverified.token, unverified.uid, false, 403);

const ids = rows => rows.flatMap(row => row.document ? [row.document.name.split('/').at(-1)] : []);
assert.deepEqual(ids(await list(buyer.token, buyer.uid, true, 200)), [`dated-${testId}`]);
assert.deepEqual(ids(await list(buyer.token, buyer.uid, false, 200)).sort(),
  [`dated-${testId}`, `undated-${testId}`]);
console.log('Règles historiques : 8 refus, 3 lectures positives. La requête par date omet la fixture sans createdAt.');

const scopeBinding = { id: 'fixture-commerce', marketId: 'fixture-market' };
const datedId = clientPath.split('/').at(-1);
const undatedId = undatedPath.split('/').at(-1);
const unknownScopeId = unverifiedPath.split('/').at(-1);
const bindingPath = `ordersFixtureScopeBindings/${datedId}`;
const grantsPath = uid => `ordersFixtureGrants/${uid}`;

// Encodage de test uniquement. Ces collections sont protégées par le refus global des règles de la PR #4.
const payload = value => ({ fixture: { stringValue: JSON.stringify(value) } });
const decode = document => JSON.parse(document.fields.fixture.stringValue);
const marketGrant = {
  subject: other.uid, permission: 'orders.read', effect: 'allow',
  scope: { kind: 'market', id: scopeBinding.marketId },
};
await put(bindingPath, payload(scopeBinding));
await put(`ordersFixtureScopeBindings/${undatedId}`, payload(scopeBinding));
await put(grantsPath(other.uid), payload([marketGrant]));
await put(grantsPath(buyer.uid), payload([{
  subject: buyer.uid, permission: 'orders.finance.read', effect: 'allow', scope: { kind: 'global' },
}]));
await put(grantsPath(globalOperator.uid), payload([{
  subject: globalOperator.uid, permission: 'orders.read', effect: 'allow', scope: { kind: 'global' },
}]));
await put(grantsPath(outsideOperator.uid), payload([{
  subject: outsideOperator.uid, permission: 'orders.read', effect: 'allow',
  scope: { kind: 'market', id: 'different-market' },
}]));
await get(bindingPath, other.token, 403);
await get(grantsPath(other.uid), other.token, 403);
await put(grantsPath(other.uid), payload([]), other.token, 403);
for (const name of ['ordersExperimentSource', 'ordersExperimentIndex', 'ordersExperimentPolicy']) {
  const path = name + '/protected-' + testId;
  await put(path, payload({ fixture: true }));
  await get(path, other.token, 403);
  await put(path, payload({ fixture: false }), other.token, 403);
}

const actor = await auth.verifyIdToken(other.token);
const buyerActor = await auth.verifyIdToken(buyer.token);
const storedScope = decode(await get(bindingPath, 'owner', 200));
const actorGrants = decode(await get(grantsPath(actor.uid), 'owner', 200));
const buyerGrants = decode(await get(grantsPath(buyerActor.uid), 'owner', 200));
const fixture = { ownerUid: buyer.uid, totalAmount: 5, saleCurrency: 'USD', deliveredCodes: ['synthetic-code'] };
const allowed = adaptClientFixture(datedId, fixture, storedScope, fixtureAccessFromGrants(actor.uid, actorGrants));
assert.deepEqual(allowed?.total, { amount: '5', currency: 'USD' });
assert.equal(Object.hasOwn(allowed, 'finance'), false);
assert.equal(Object.hasOwn(allowed, 'deliveredCodes'), false);
assert.equal(adaptClientFixture(datedId, fixture, storedScope,
  fixtureAccessFromGrants(buyerActor.uid, buyerGrants)), null);
const undatedScope = decode(await get(`ordersFixtureScopeBindings/${undatedId}`, 'owner', 200));
const undated = adaptClientFixture(undatedId, fixture, undatedScope,
  fixtureAccessFromGrants(actor.uid, actorGrants));
assert.equal(undated?.createdAtIso, null);
await get(`ordersFixtureScopeBindings/${unknownScopeId}`, 'owner', 404);
assert.equal(adaptClientFixture(unknownScopeId, fixture, null,
  fixtureAccessFromGrants(actor.uid, actorGrants)), null);
assert.equal(adaptClientFixture(datedId, fixture, storedScope,
  fixtureAccessFromGrants(actor.uid, [])), null);
const globalIdentity = await auth.verifyIdToken(globalOperator.token);
const globalGrants = decode(await get(grantsPath(globalIdentity.uid), 'owner', 200));
const globalAccess = fixtureAccessFromGrants(globalIdentity.uid, globalGrants);
assert.ok(adaptClientFixture(datedId, fixture, storedScope, globalAccess));
assert.equal(adaptClientFixture(unknownScopeId, fixture, null, globalAccess), null);
const outsideIdentity = await auth.verifyIdToken(outsideOperator.token);
const outsideGrants = decode(await get(grantsPath(outsideIdentity.uid), 'owner', 200));
assert.equal(adaptClientFixture(datedId, fixture, storedScope,
  fixtureAccessFromGrants(outsideIdentity.uid, outsideGrants)), null);

await put(grantsPath(actor.uid), payload([
  ...actorGrants, {
    subject: actor.uid, permission: 'orders.read', effect: 'deny',
    scope: { kind: 'order', key: ['client', scopeBinding.id, datedId] },
  },
]));
const changedGrants = decode(await get(grantsPath(actor.uid), 'owner', 200));
assert.equal(adaptClientFixture(datedId, fixture, storedScope,
  fixtureAccessFromGrants(actor.uid, changedGrants)), null);
await put(grantsPath(actor.uid), payload([]));
const revoked = decode(await get(grantsPath(actor.uid), 'owner', 200));
assert.equal(adaptClientFixture(datedId, fixture, storedScope,
  fixtureAccessFromGrants(actor.uid, revoked)), null);
console.log('Contrat RBAC+ : marché, hors marché, grant global explicite, aucun grant, finance seule, portée inconnue, refus, révocation et collections privées vérifiés.');
