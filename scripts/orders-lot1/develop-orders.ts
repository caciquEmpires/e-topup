import {auditRouter} from '../../src/server/admin/auditRouter.ts';
import {observeFixtureDelivery} from '../../src/server/orders/fixtureDelivery.ts';
import {hexzChanges} from '../../src/server/catalog/hexzChanges.ts';
import {hexzDemoBinding,hexzDemoRow} from './demo-hexz.ts';
import { delegationRouter, effective } from '../../src/server/admin/delegation.ts';
import { incidentRouter } from '../../src/server/orders/incidentRouter.ts';
import { createHmac } from 'node:crypto';
import { recordFixtureProof } from '../../src/server/orders/fixtureProof.ts';
import { contentRouter } from '../../src/server/admin/contentRouter.ts';
import { campaignRouter } from '../../src/server/admin/campaignRouter.ts';
import { assets, demoScope, demoWorkspace, contentPolicy, demoAudience, demoCampaign } from './demo-content.ts';
import { fixtureFinance } from '../../src/server/admin/fixtureRouter.ts';
import { demoWallets, financePolicy } from './demo-wallets.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { AddressInfo } from 'node:net';
import { createOrdersRouter, createOrdersStore, type OrderRow } from '../../src/server/orders/readOrders.ts';
import { createCatalogDraftRouter } from '../../src/server/catalog/catalogDraft.ts';
import { createCustomerRouter } from '../../src/server/clients/readCustomers.ts';
import { customerProfiles } from '../../src/server/clients/customerProfiles.ts';

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
const projectId = 'demo-orders-lot1';
const admin = initializeApp({ projectId });
const auth = getAuth(admin);
const db = getFirestore(admin);
const store = createOrdersStore(db);
const scopeId = 'demo-commerce';
const destinationScope = 'demo-commerce-two';
const password = 'synthetic-orders-only';
const testOnly = process.argv.includes('--validate');
const ids = { reader: 'orders-operator', other: 'orders-other', finance: 'orders-finance' };
const scopePolicy = { version: 'v1', read: [scopeId], finance: [], denyFinanceScopes: [], denyScopes: [], denyOrders: [] };
const policy = (uid: string) => db.collection('ordersOperatorPolicies').doc(uid);
const customerPolicy = (uid: string) => db.collection('customerOperatorPolicies').doc(uid);
const customerGrant = { read: [scopeId], deny: [], denyProfiles: [] };

async function seedAccount(uid: string) {
  const email = uid + '@example.test';
  try {
    await auth.getUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
    await auth.createUser({ uid, email, password, emailVerified: true });
  }
  return email;
}

const readerEmail = await seedAccount(ids.reader);
const otherEmail = testOnly ? await seedAccount(ids.other) : '';
const financeEmail = testOnly ? await seedAccount(ids.finance) : '';
await policy(ids.reader).set(scopePolicy);
const studio=db.collection('demoContent').doc('studio');
await db.runTransaction(async tx=>{
  if (!(await tx.get(studio)).exists) tx.create(studio,demoWorkspace());
});
await db.collection('demoContentPolicies').doc(ids.reader).set(contentPolicy(ids.reader));
await db.collection('demoAuditPolicies').doc(ids.reader).set({
  uid:ids.reader,version:1,revoked:false,area:demoScope,
  grants:['audit.read','monitoring.read'].map(action=>({action,effect:'allow',scope:demoScope}))
});
const demoSale=db.collection('demoCampaigns').doc('demo-sale');
await db.runTransaction(async tx=>{
  const yes=db.collection('demoAudience').doc('demo-yes');
  const no=db.collection('demoAudience').doc('demo-no');
  const [sale,accept,decline]=await tx.getAll(demoSale,yes,no);
  if (!sale.exists) tx.create(demoSale,demoCampaign(Date.now()));
  if (!accept.exists) tx.create(yes,demoAudience(true));
  if (!decline.exists) tx.create(no,demoAudience(false));
});
const financeGrants = db.collection('demoFinancePolicies');
if (testOnly) await financeGrants.doc(ids.finance).set(financePolicy(ids.finance));
const customerWriter = { ...customerGrant, writePreferences: [scopeId], support: [scopeId] };
await customerPolicy(ids.reader).set(customerWriter);
await customerProfiles(db, scopeId).doc('demo-alpha').set({
  scopeId, label: 'Compte Alpha', reference: 'CLIENT-DEMO-01', status: 'active', contact: 'privé-synthétique',
});
await customerProfiles(db, scopeId).doc('demo-beta').set({
  scopeId, label: 'Compte Bêta', reference: 'CLIENT-DEMO-02', status: 'active',
});
const profileBatch = db.batch();
for (let i = 1; i <= 27; i++) {
  const serial = String(i).padStart(2, '0');
  profileBatch.set(customerProfiles(db, scopeId).doc('demo-customer-' + serial), {
    scopeId, label: 'Profil démo ' + serial, reference: 'CLIENT-DEMO-LISTE-' + serial, status: 'active',
  });
}
await profileBatch.commit();
await db.collection('catalogOperatorPolicies').doc(ids.reader).set({ read: true, writeDraft: true, publishFixture: true, monitorSuppliers: true, syncFixture: true });
await db.collection('catalogCommercialDrafts').doc(scopeId).set({
  revision: 0, marketId: 'demo-market',
  markets: [
    { id: 'demo-market', name: 'R. dominicaine · démo', currencies: ['USD', 'DOP'] },
    { id: 'demo-market-two', name: 'Haïti · démo', currencies: ['HTG', 'USD'] },
  ],
  suppliers: [{ id: 'fixture-a', name: 'Fournisseur A · démo' }, { id: 'fixture-b', name: 'Fournisseur B · démo' },
    {id:'fixture-hexz',name:'HEXZ · démo'}],
  categories: [{ id: 'games', name: 'Recharges de jeux' }, { id: 'cards', name: 'Cartes cadeaux' }],
  brands: [{ id: 'demo-brand', name: 'Marque de démonstration' }],
  products: testOnly ? [{
    id: 'legacy', name: 'Brouillon antérieur', categoryId: 'games', brandId: 'demo-brand',
    variants: [{ sku: 'LEGACY-1', name: 'Unique', price: '7.25', currency: 'USD' }],
  }] : [],
});
if (testOnly) {
  await policy(ids.other).set(scopePolicy);
  await policy(ids.finance).set({ ...scopePolicy, read: [], finance: [scopeId] });
  await customerPolicy(ids.finance).set(customerGrant);
  await customerProfiles(db, destinationScope).doc('demo-destination').set({
    scopeId: destinationScope, label: 'Compte hors périmètre', reference: 'CLIENT-DEMO-03', status: 'active',
  });
}

for (const [id, reference, available] of [['fixture-a','DEMO-A',false],['fixture-b','DEMO-B',true]] as const) {
  await db.collection('demoSupplyFeeds').doc(id).collection('pages').doc('first').set({
    changes:[{reference,available}],next:null,
  });
}
const published = [];
const fixtureOrders = [];
const checkouts = [];
await db.collection('ordersCheckoutOffers').doc('fixture-offer').set({
  scopeId, entityId: 'demo-entity', marketId: 'demo-market', regionId:'demo-global', active: true,
});
for (let i = 1; i <= 30; i++) {
  const source = i % 2 ? 'merchant' : 'client';
  const code = 'DEMO-' + String(i).padStart(2, '0');
  const order: OrderRow = {
    source, scopeId, reference: code,
    createdAt: i % 5 ? (i <= 12 ? '2026-12-01T23:59:59.999Z' : '2026-12-02T00:00:00.000Z') : null,
    total: { amount: source === 'merchant' ? '450.00' : '12.00', currency: source === 'merchant' ? 'DOP' : 'USD' },
    declaredPayment: i % 7 ? 'paid' : 'pending', delivery: i !== 2 && i % 3 ? 'delivered' : 'pending',
  };
  const path = source === 'merchant' ? 'users/demo-merchant/orders/' + code : 'clientOrders/' + code;
  const customerId = source === 'client' ? (i >= 4 && i <= 26 ? 'demo-alpha' : 'demo-beta') : undefined;
  const context = await store.prepareCheckout('fixture-offer', source, path, customerId);
  published.push(await store.finalizeCheckout(context, path, order));
  checkouts.push({ context, path });
  fixtureOrders.push(order);
}

if (testOnly || process.argv.includes('--receipt-demo')) {
  const key = randomBytes(32);
  const entry = published[1];
  const raw = Buffer.from(JSON.stringify({ mode:'test',provider:'stripe-double',eventId:'fixture-'+entry.version,
    paymentId:'payment-'+entry.version,orderId:entry.id,version:entry.version,checkout:checkouts[1].context,
    scope:scopeId,customer:'demo-beta',currency:'USD',amountMinor:'1200',result:'captured' }));
  const signature = createHmac('sha256',key).update(raw).digest('hex');
  assert.equal(await recordFixtureProof(db,raw,signature,key),'confirmed');
  assert.equal(await recordFixtureProof(db,raw,signature,key),'replay');
  const observation = {orderId:entry.id, version:entry.version, scope:scopeId, attempt:'demo-shipment'};
  await assert.rejects(observeFixtureDelivery(db,{...observation,step:'delivered'}),/incompatible/);
  assert.equal(await observeFixtureDelivery(db,{...observation,step:'in-progress'}),'recorded');
  const outcomes=await Promise.all([1,2].map(()=>observeFixtureDelivery(db,{...observation,step:'delivered'})));
  assert.deepEqual(outcomes.sort(),['recorded','replay']);
  if (testOnly) await db.collection('demoIncidentPolicies').doc(ids.reader).set({
    uid:ids.reader,version:1,revoked:false,grants:[{action:'incidents.manage',effect:'allow',
      scope:{entity:'demo-entity',market:'demo-market',region:'demo-global',currency:'USD'}}],
  });
  const withDocuments = {...scopePolicy,documents:[scopeId],denyDocuments:[]};
  await policy(ids.reader).set(withDocuments);
  const detail = await store.detail(ids.reader,scopeId,entry.id);
  assert.equal(detail?.receipt?.kind,'demo-non-fiscal');
  assert.deepEqual(detail?.history.map(step=>step.kind),['created','published','confirmed','processing','delivered']);
  assert.equal(detail?.deliveryEvidence,'fixture-confirmed');
  if (testOnly) {
    await policy(ids.reader).set(scopePolicy);
    assert.equal((await store.detail(ids.reader,scopeId,entry.id))?.receipt,null);
  }
}
const app = express();
const signingKey = randomBytes(32);
app.disable('x-powered-by');
app.get('/api/admin/session', async (req, res) => {
  try {
    const token = /^Bearer ([^\s]+)$/.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) { res.sendStatus(401); return; }
    const identity = await auth.verifyIdToken(token, true);
    res.sendStatus(identity.email_verified && identity.uid === ids.reader ? 204 : 403);
  } catch { res.sendStatus(401); }
});
app.use('/api/admin/audit',auditRouter(auth,db));
app.use('/api/admin/campaigns',campaignRouter(auth,db));
app.use('/api/admin/studio',contentRouter(auth,db,assets));
app.use('/api/admin/finance', fixtureFinance(auth, uid => db.runTransaction(async tx => {
  const base=(await tx.get(financeGrants.doc(uid))).data() as ReturnType<typeof financePolicy> | undefined;
  const policy=await effective(db,tx,base,Date.now());
  const statements=demoWallets().filter(s=>!policy || !('managed' in (base??{})) ||
    policy.grants.some(g=>g.effect==='allow' && g.scope.currency===s.scope.currency));
  return {policy,statements};
},{readOnly:true})));
app.use('/api/admin/delegations',delegationRouter(auth,db));
app.use('/api/admin/incidents',incidentRouter(auth,db));
app.use('/api/admin/orders', createOrdersRouter(auth, store, signingKey));
app.use('/api/admin/catalog-draft', createCatalogDraftRouter(auth, db, async (id,cursor,limit) => {
  if (id==='fixture-hexz') {
    if (cursor) throw Error('Curseur inattendu');
    return {changes:hexzChanges([hexzDemoRow],[hexzDemoBinding]),next:null};
  }
  const page = await db.collection('demoSupplyFeeds').doc(id).collection('pages').doc(cursor ?? 'first').get();
  if (!page.exists || !Array.isArray(page.get('changes')) || page.get('changes').length > limit) {
    throw Error('Page de démonstration indisponible');
  }
  return {changes:page.get('changes'),next:page.get('next')};
}));
app.use('/api/admin/customers', createCustomerRouter(auth, db, store, randomBytes(32)));
app.use('/api', (_req, res) => { res.sendStatus(404); });
if (!testOnly) {
  process.env.VITE_ETOPUP_ORDERS_DEMO = '1';
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', [
      "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:", "connect-src 'self' http://127.0.0.1:9099 http://127.0.0.1:8080",
      "font-src 'self' data:", "frame-src 'none'", "base-uri 'self'",
    ].join('; '));
    next();
  });
  app.use(vite.middlewares);
}
const server = app.listen(testOnly ? 0 : 4178, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
if (!testOnly) console.log('Admin Center sur fixtures : ' + origin + '/admin#orders');

async function login(email: string) {
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    signal: AbortSignal.timeout(45_000),
  });
  assert.equal(response.status, 200);
  return ((await response.json()) as { idToken: string }).idToken;
}

async function get(path: string, token: string, status: number) {
  const response = await fetch(origin + '/api/admin/orders' + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    signal: AbortSignal.timeout(45_000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result;
}

if (testOnly) {
  try {
    const token = await login(readerEmail);
    const other = await login(otherEmail);
    const financeOnly = await login(financeEmail);
    const path = '?scope=' + scopeId;
    await get(path, '', 401);
    await get(path, financeOnly, 403);
    await get('?scope=other-commerce', token, 403);
    const first = await get(path, token, 200);
    assert.equal(first.orders.length, 25);
    const next = path + '&cursor=' + encodeURIComponent(first.next);
    const second = await get(next, token, 200);
    assert.equal(second.orders.length, 5);
    assert.equal(new Set([...first.orders, ...second.orders].map(row => row.id)).size, 30);
    await get(next, other, 409);
    assert.ok(!Buffer.from(first.next, 'base64url').includes(Buffer.from(first.orders.at(-1).id)));
    await get(next + '&to=2026-12-01', token, 409);
    assert.equal((await get(path + '&unknown=1', token, 200)).orders.length, 6);
    const decFirst = (await get(path + '&from=2026-12-01&to=2026-12-01', token, 200)).orders;
    assert.equal(decFirst.length, 10);
    assert.ok(decFirst.every((row: OrderRow) => row.createdAt === '2026-12-01T23:59:59.999Z'));
    assert.equal((await get(path + '&to=2026-12-01', token, 200)).orders.length, 10);
    assert.equal((await get(path + '&from=2026-12-02', token, 200)).orders.length, 14);
    const filtered = await get(path + '&from=2026-12-02&payment=pending&source=client&delivery=delivered', token, 200);
    assert.deepEqual(filtered.orders.map((row: OrderRow) => row.reference).sort(), ['DEMO-14', 'DEMO-28']);
    for (const suffix of ['&from=2026-02-30', '&from=2026-12-02&to=2026-12-01',
      '&unknown=1&to=2026-12-01', '&payment=invalid', '&delivery=invalid', '&from=2026-12-01&from=2026-12-02']) {
      await get(path + suffix, token, 400);
    }
    const exact = await get(path + '&source=merchant&reference=demo-01', token, 200);
    assert.equal(exact.orders.length, 1);
    assert.equal(exact.orders[0].delivery, 'unknown');
    const id = published[0].id;
    const firstCheckout = checkouts[0];
    assert.deepEqual(await store.finalizeCheckout(firstCheckout.context, firstCheckout.path, fixtureOrders[0]), published[0]);
    await assert.rejects(store.finalizeCheckout(firstCheckout.context, 'clientOrders/OTHER', fixtureOrders[0]),
      /contexte commercial incompatibles/);
    await assert.rejects(store.finalizeCheckout(firstCheckout.context, firstCheckout.path, {
      ...fixtureOrders[0], reference: 'MODIFIED',
    }), /Rejeu de checkout incohérent/);
    assert.deepEqual(exact.orders.map((row: { id: string }) => row.id), [id]);
    const detail = await get('/' + id + path, token, 200);
    assert.equal(Object.hasOwn(detail, 'finance'), false);
    assert.equal(Object.hasOwn(detail, 'giftCardCode'), false);
    assert.equal(Object.hasOwn(detail, 'evidenceId'), false);
    assert.equal(detail.paymentEvidence, 'unverified');
    const tracked = await get('/' + published[1].id + path, token, 200);
    assert.equal(tracked.deliveryEvidence, 'fixture-confirmed');
    assert.equal(tracked.delivery, 'delivered');
    assert.equal(tracked.receipt, null);
    assert.equal(tracked.history.length, 5);
    assert.doesNotMatch(JSON.stringify(tracked), /demo-shipment|receiptHash|proofReceiptHash|customerId/);
    const privateRoot = 'http://127.0.0.1:8080/v1/projects/' + projectId + '/databases/(default)/documents/';
    for (const privatePath of [
      'demoDeliveryEvidence/' + published[1].id + '/steps/in-progress',
      'demoDeliveryEvidence/' + published[1].id + '/steps/delivered',
      'demoReceipts/' + published[1].id,
      'ordersOperatorPolicies/' + ids.reader, 'ordersCommercialRegistry/' + id,
      'ordersReadPartitions/' + scopeId + '/rows/' + id, 'ordersCommercialEvidence/' + firstCheckout.context,
      'ordersCheckoutContexts/' + firstCheckout.context,
      'catalogCommercialDrafts/' + scopeId, 'catalogOperatorPolicies/' + ids.reader,
      'customerReadPartitions/' + scopeId + '/profiles/demo-alpha', 'customerOperatorPolicies/' + ids.reader,
    ]) {
      const direct = await fetch(privateRoot + privatePath, {
        headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(45_000),
      });
      assert.equal(direct.status, 403);
    }
    const missing = await get('/' + '0'.repeat(64) + path, token, 404);
    assert.deepEqual(await get('/' + id + '?scope=other-commerce', token, 404), missing);
    assert.equal(Object.hasOwn(detail, 'customerId'), false);

    const journal=origin+'/api/admin/audit/events';
    const deniedAudit=await fetch(journal,{headers:{Authorization:'Bearer '+other}});
    assert.equal(deniedAudit.status,403);
    const log=await fetch(journal,{headers:{Authorization:'Bearer '+token}});
    assert.equal(log.status,200);
    const events=await log.json();
    assert.equal(events.items.filter((item:{action:string})=>item.action==='receipt.read').length,1);
    assert.doesNotMatch(JSON.stringify(events),/orders-operator|DEMO-02|customerId|demo-shipment/);
    const customers = origin + '/api/admin/customers/';
    const readCustomer = async (path: string, accessToken: string, status: number) => {
      const response = await fetch(customers + path, {
        headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(45_000),
      });
      const json = await response.json();
      assert.equal(response.status, status, JSON.stringify(json));
      return json;
    };
    await readCustomer(scopeId, other, 403);
    const profiles = await readCustomer(scopeId, token, 200);
    assert.equal(profiles.profiles.length, 25);
    const nextProfiles = scopeId + '?cursor=' + encodeURIComponent(profiles.next);
    const remainingProfiles = await readCustomer(nextProfiles, token, 200);
    assert.equal(remainingProfiles.profiles.length, 4);
    assert.equal(remainingProfiles.next, null);
    assert.equal(new Set([...profiles.profiles, ...remainingProfiles.profiles].map(profile => profile.id)).size, 29);
    await readCustomer(nextProfiles, financeOnly, 409);
    const alphaPath = scopeId + '/demo-alpha';
    const alpha = await readCustomer(alphaPath, token, 200);
    assert.equal(Object.hasOwn(alpha.profile, 'contact'), false);
    const historyPath = (cursor: string) => '?historyCursor=' + encodeURIComponent(cursor);
    const alphaSecondPage = await readCustomer(alphaPath + historyPath(alpha.historyNext), token, 200);
    assert.equal(alpha.history.length, 10);
    assert.equal(alphaSecondPage.historyNext, null);
    assert.deepEqual([...alpha.history, ...alphaSecondPage.history].map((row: { reference: string }) => row.reference).sort(),
      ['DEMO-04', 'DEMO-06', 'DEMO-08', 'DEMO-10', 'DEMO-12', 'DEMO-14', 'DEMO-16', 'DEMO-18',
        'DEMO-20', 'DEMO-22', 'DEMO-24', 'DEMO-26']);
    await readCustomer(scopeId + '/demo-beta' + historyPath(alpha.historyNext), token, 409);
    assert.equal(Object.hasOwn(alpha.history[0], 'total'), false);
    assert.equal((await readCustomer(alphaPath, financeOnly, 200)).history, null);
    const missingProfile = await readCustomer(scopeId + '/missing', token, 404);
    assert.deepEqual(await readCustomer(destinationScope + '/demo-destination', token, 404), missingProfile);
    await customerPolicy(ids.reader).set({ ...customerWriter, denyProfiles: ['demo-alpha', 'demo-customer-23'] });
    const filteredProfiles = await readCustomer(scopeId, token, 200);
    assert.equal(filteredProfiles.profiles.length, 23);
    assert.ok(!Buffer.from(filteredProfiles.next, 'base64url').includes(Buffer.from('demo-customer-23')));
    assert.equal((await readCustomer(scopeId + '?cursor=' + encodeURIComponent(filteredProfiles.next), token, 200)).profiles.length, 4);
    await readCustomer(nextProfiles, token, 409);
    assert.deepEqual(await readCustomer(alphaPath, token, 404), missingProfile);
    await customerPolicy(ids.reader).set(customerWriter);
    const changeCustomer = (suffix: string, accessToken: string, body: object) => fetch(customers + alphaPath + suffix, {
      method: 'PUT', headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const preferences = { theme: 'dark', language: 'es', revision: 0 };
    assert.equal((await changeCustomer('/preferences', financeOnly, preferences)).status, 403);
    assert.equal((await changeCustomer('/preferences', token, { ...preferences, language: 'invalid' })).status, 400);
    assert.equal((await changeCustomer('/preferences', token, preferences)).status, 200);
    assert.equal((await changeCustomer('/preferences', token, preferences)).status, 409);
    const support = '/support/fixture-case';
    const open = { stage: 'open', reason: 'order' };
    assert.equal((await changeCustomer(support, financeOnly, open)).status, 403);
    assert.equal((await changeCustomer(support, token, open)).status, 200);
    assert.equal((await changeCustomer(support, token, open)).status, 200);
    assert.equal((await changeCustomer(support, token, { stage: 'closed' })).status, 200);
    assert.equal((await changeCustomer(support, token, open)).status, 409);
    const updatedProfile = await readCustomer(alphaPath, token, 200);
    assert.deepEqual(updatedProfile.preferences, { ...preferences, revision: 1 });
    assert.deepEqual(updatedProfile.support.map((item: { stage: string }) => item.stage), ['closed']);
    assert.equal((await readCustomer(alphaPath, financeOnly, 200)).support, null);
    await assert.rejects(store.prepareCheckout('fixture-offer', 'client', 'clientOrders/OTHER', 'demo-destination'),
      /Rattachement client invalide/);

    await policy(ids.reader).set({ ...scopePolicy, version: 'v2', denyOrders: [id, published[3].id] });
    assert.deepEqual(await get('/' + id + path, token, 404), missing);
    await readCustomer(alphaPath + historyPath(alpha.historyNext), token, 409);
    const filteredHistory = await readCustomer(alphaPath, token, 200);
    const filteredEnd = await readCustomer(alphaPath + historyPath(filteredHistory.historyNext), token, 200);
    assert.equal(filteredHistory.history.length + filteredEnd.history.length, 11);
    assert.ok([...filteredHistory.history, ...filteredEnd.history].every(row => row.reference !== 'DEMO-04'));
    await get(next, token, 409);
    await policy(ids.reader).set({ ...scopePolicy, version: 'v3' });
    const fresh = await get(path, token, 200);

    const changes = await Promise.allSettled([
      store.publish(firstCheckout.context, fixtureOrders[0], published[0].version),
      store.publish(firstCheckout.context, fixtureOrders[0], published[0].version),
    ]);
    assert.equal(changes.filter(result => result.status === 'fulfilled').length, 1);
    const version = changes.find(result => result.status === 'fulfilled')!.value.version;
    const beforeTransfer = await get(path, token, 200);
    await db.collection('ordersCommercialEvidence').doc('verified-scope-transfer').set({
      canonicalPath: firstCheckout.path, source: fixtureOrders[0].source, scopeId: destinationScope,
      entityId: 'demo-entity', marketId: 'demo-market-two', kind: 'approved-historical', verified: true,
    });
    await policy(ids.other).set({ ...scopePolicy, version: 'v2', read: [destinationScope] });
    const destination = '?scope=' + destinationScope;
    assert.deepEqual(await get('/' + id + destination, other, 404), missing);
    const transfer = await store.publish('verified-scope-transfer', { ...fixtureOrders[0], scopeId: destinationScope }, version);
    assert.equal(transfer.id, id);
    await get(path + '&cursor=' + encodeURIComponent(beforeTransfer.next), token, 409);
    assert.deepEqual(await get('/' + id + path, token, 404), missing);
    assert.deepEqual(await get('/' + id + destination, token, 404), missing);
    assert.equal((await get('/' + id + destination, other, 200)).id, id);
    assert.equal((await get(destination, other, 200)).orders.length, 1);
    await assert.rejects(store.publish(firstCheckout.context, fixtureOrders[0], version), /Version de rattachement modifiée/);
    await store.revoke(id, transfer.version);
    assert.deepEqual(await get('/' + id + destination, other, 404), missing);
    await get(path + '&cursor=' + encodeURIComponent(fresh.next), token, 409);
    assert.deepEqual(await get('/' + id + path, token, 404), missing);
    const registry = await db.collection('ordersCommercialRegistry').doc(id).get();
    assert.equal(registry.get('state'), 'revoked');
    await assert.rejects(store.publish(checkouts[1].context, { ...fixtureOrders[1], scopeId: 'wrong' }, null),
      /Preuve commerciale invalide/);
    await db.collection('ordersCommercialEvidence').doc('customer-scope-transfer').set({
      canonicalPath: checkouts[3].path, source: 'client', scopeId: destinationScope,
      entityId: 'demo-entity', marketId: 'demo-market-two', kind: 'approved-historical', verified: true,
    });
    const beforeCustomerTransfer = await readCustomer(alphaPath, token, 200);
    await store.publish('customer-scope-transfer', { ...fixtureOrders[3], scopeId: destinationScope }, published[3].version);
    await readCustomer(alphaPath + historyPath(beforeCustomerTransfer.historyNext), token, 409);
    const afterTransfer = await readCustomer(alphaPath, token, 200);
    const afterTransferEnd = await readCustomer(alphaPath + historyPath(afterTransfer.historyNext), token, 200);
    assert.equal(afterTransfer.history.length + afterTransferEnd.history.length, 11);
    assert.ok([...afterTransfer.history, ...afterTransferEnd.history].every(row => row.reference !== 'DEMO-04'));
    await policy(ids.reader).set({ ...scopePolicy, read: [], version: 'v4' });
    await get(path, token, 403);
    const catalog = origin + '/api/admin/catalog-draft';
    const catalogHeaders = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    const product = {
      name: 'Produit synthétique', categoryId: 'games', brandId: 'demo-brand', variants: [
        { sku: 'DEMO-BASIC', name: 'Simple', offers: [
          { marketId: 'demo-market', price: '12.00', currency: 'USD' },
          { marketId: 'demo-market-two', price: '1600.00', currency: 'HTG' },
        ] },
        { sku: 'DEMO-PLUS', name: 'Plus', offers: [{ marketId: 'demo-market', price: '20.00', currency: 'USD' }] },
      ],
    };
    const save = (id: string, revision: number, payload = product, replace = false) =>
      fetch(catalog + '/products/' + id, {
        method: 'PUT', headers: catalogHeaders, body: JSON.stringify({ revision, product: payload, replace }),
      });
    assert.equal((await fetch(catalog, { headers: { Authorization: 'Bearer ' + other } })).status, 403);
    assert.equal((await save('one', 0, { ...product, brandId: 'unregistered' })).status, 400);
    const wrongOffer = { ...product.variants[0].offers[0], currency: 'HTG' };
    assert.equal((await save('one', 0, { ...product,
      variants: [{ ...product.variants[0], offers: [wrongOffer] }] })).status, 400);
    assert.equal((await save('one', 0, { ...product,
      variants: [{ ...product.variants[0], offers: [product.variants[0].offers[0], product.variants[0].offers[0]] }] }))
      .status, 409);
    assert.equal((await save('one', 0)).status, 200);
    assert.equal((await save('two', 1)).status, 409);
    assert.equal((await save('one', 0, product, true)).status, 409);
    assert.equal((await save('one', 1, { ...product, name: 'Produit édité' }, true)).status, 200);
    const taxonomy = (name: string, method: 'PUT' | 'DELETE', revision: number, body = {}) =>
      fetch(catalog + name, { method, headers: catalogHeaders, body: JSON.stringify({ revision, ...body }) });
    assert.equal((await taxonomy('/categories/sub', 'PUT', 2,
      { replace: false, name: 'Sous-catégorie', parentId: 'games' })).status, 200);
    assert.equal((await taxonomy('/categories/games', 'PUT', 3,
      { replace: true, name: 'Recharges de jeux', parentId: 'sub' })).status, 409);
    assert.equal((await taxonomy('/categories/games', 'DELETE', 3)).status, 409);
    assert.equal((await taxonomy('/brands/demo-brand', 'DELETE', 3)).status, 409);
    assert.equal((await taxonomy('/brands/brand-two', 'PUT', 2, { name: 'Nouvelle marque', replace: false })).status, 409);
    assert.equal((await taxonomy('/brands/brand-two', 'PUT', 3, { name: 'Nouvelle marque', replace: false })).status, 200);
    assert.equal((await taxonomy('/brands/brand-two', 'PUT', 4, { name: 'Marque éditée', replace: true })).status, 200);
    const readBack = await fetch(catalog, { headers: catalogHeaders });
    assert.equal(readBack.status, 200);
    const draftBack = await readBack.json();
    const edited = draftBack.products.find((item: { id: string }) => item.id === 'one');
    assert.equal(edited.name, 'Produit édité');
    assert.deepEqual(edited.variants[0].offers, product.variants[0].offers);
    assert.deepEqual(draftBack.products.find((item: { id: string }) => item.id === 'legacy').variants[0].offers,
      [{ marketId: 'demo-market', price: '7.25', currency: 'USD' }]);
    assert.equal(draftBack.categories.find((item: { id: string }) => item.id === 'sub').parentId, 'games');
    assert.equal(draftBack.brands.find((item: { id: string }) => item.id === 'brand-two').name, 'Marque éditée');
    assert.equal((await taxonomy('/categories/sub', 'DELETE', 5)).status, 200);
    assert.equal((await taxonomy('/brands/brand-two', 'DELETE', 6)).status, 200);
    assert.equal((await taxonomy('/supplier-links/unknown/DEMO-BASIC', 'PUT', 7, { reference: 'REMOTE-A' })).status, 400);
    assert.equal((await taxonomy('/supplier-links/fixture-a/DEMO-BASIC', 'PUT', 7, { reference: 'REMOTE-A' })).status, 200);
    assert.equal((await taxonomy('/supplier-links/fixture-a/DEMO-PLUS', 'PUT', 8, { reference: 'REMOTE-A' })).status, 409);
    assert.equal((await taxonomy('/supplier-links/fixture-b/DEMO-BASIC', 'PUT', 8, { reference: 'REMOTE-B' })).status, 200);
    assert.equal((await save('one', 9, { ...product, variants: [product.variants[1]] }, true)).status, 409);
    await db.collection('catalogOperatorPolicies').doc(ids.other).set({ read: true, writeDraft: true });
    const publish = (revision: number, actor: string) => fetch(catalog + '/publication', {
      method: 'POST', headers: { ...catalogHeaders, Authorization: 'Bearer ' + actor }, body: JSON.stringify({ revision }),
    });
    assert.equal((await publish(9, other)).status, 403);
    assert.equal((await publish(8, token)).status, 409);
    const releases = await Promise.all([publish(9, token), publish(9, token)]);
    assert.deepEqual(releases.map(response => response.status), [200, 200]);
    assert.equal((await db.doc('catalogFixturePublications/' + scopeId).collection('versions').get()).size, 1);
    assert.equal((await save('one', 9, { ...product, name: 'Nouvelle version brouillon' }, true)).status, 200);
    const publishedView = await (await fetch(catalog + '/publication', { headers: catalogHeaders })).json();
    assert.equal(publishedView.publication.revision, 9);
    assert.equal(publishedView.publication.products.find((item: { id: string }) => item.id === 'one').name, 'Produit édité');
    assert.ok(!JSON.stringify(publishedView).includes('REMOTE-A'));
    const directPublication = await fetch(privateRoot + 'catalogFixturePublications/' + scopeId + '/versions/9', {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(45_000),
    });
    assert.equal(directPublication.status, 403);
    assert.equal((await taxonomy('/supplier-links/fixture-b/DEMO-BASIC', 'DELETE', 10)).status, 200);
    console.log('Commandes : période UTC, statuts, transfert privé, révocations et pagination vérifiés.');
    console.log('Catalogue : deux marchés, hiérarchie, associations fournisseurs et publication locale versionnée vérifiés.');
    console.log('Clients : pagination chiffrée, double contrôle des droits, préférences, assistance et masquage vérifiés.');
  } finally {
    server.close();
    await db.terminate();
  }
}
