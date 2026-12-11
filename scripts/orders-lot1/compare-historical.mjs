// Expérience isolée. Les trois collections de cette recette sont purement synthétiques.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const project = 'demo-orders-lot1';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
const root = 'projects/' + project + '/databases/(default)/documents';
const api = 'http://127.0.0.1:8080/v1/' + root;
const key = randomBytes(32);
const market = 'fixture-market-a';
const source = 'ordersExperimentSource';
const index = 'ordersExperimentIndex';
const policy = 'ordersExperimentPolicy';
const pageSize = 25;
const scanBudget = 100;
const iso = '2026-12-01T12:00:00.000Z';

async function call(url, body, token = 'owner', status = 200) {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  });
  const json = await response.json();
  assert.equal(response.status, status, JSON.stringify(json.error ?? {}));
  return json;
}

const string = value => ({ stringValue: value });
const idOf = row => row.name.split('/').at(-1);
const field = (path, value) => ({ fieldFilter: {
  field: { fieldPath: path }, op: 'EQUAL', value: string(value),
} });

async function query(collection, filters, limit, after) {
  const structuredQuery = {
    from: [{ collectionId: collection }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit,
  };
  if (filters.length) structuredQuery.where = { compositeFilter: { op: 'AND', filters } };
  if (after) structuredQuery.startAt = {
    before: false, values: [{ referenceValue: root + '/' + collection + '/' + after }],
  };
  const rows = await call(api + ':runQuery', { structuredQuery });
  return rows.flatMap(row => row.document ? [row.document] : []);
}

function bindingIsVerified(reference, binding, evidence) {
  return binding.state === 'verified' && binding.version === 1 &&
    binding.orderRef === reference && evidence.orderRef === reference &&
    evidence.kind === 'trusted-checkout' && evidence.state === 'valid' &&
    binding.market === evidence.market && binding.entity === evidence.entity;
}

const trusted = { orderRef: 'example', kind: 'trusted-checkout', state: 'valid', market, entity: 'fixture-entity' };
const matching = { orderRef: 'example', state: 'verified', version: 1, market, entity: trusted.entity };
assert.ok(bindingIsVerified('example', matching, trusted));
assert.equal(bindingIsVerified('example', { ...matching, entity: 'contradiction' }, trusted), false);
assert.equal(bindingIsVerified('example', matching, { ...trusted, orderRef: 'falsified' }), false);

function dateState(fields) {
  const raw = fields.createdAt;
  if (!raw || 'nullValue' in raw) return 'unknown';
  if (typeof raw.timestampValue === 'string' && Number.isFinite(Date.parse(raw.timestampValue))) {
    return 'dated';
  }
  if (typeof raw.stringValue === 'string') {
    const millis = Date.parse(raw.stringValue);
    if (Number.isFinite(millis) && new Date(millis).toISOString() === raw.stringValue &&
        fields.dateEvidence?.stringValue === 'trusted-import') return 'dated';
  }
  return 'unknown';
}

assert.equal(dateState({}), 'unknown');
assert.equal(dateState({ createdAt: { nullValue: null } }), 'unknown');
assert.equal(dateState({ createdAt: string(iso) }), 'unknown');
assert.equal(dateState({ createdAt: string('invalid') }), 'unknown');
assert.equal(dateState({ createdAt: { timestampValue: iso } }), 'dated');
assert.equal(dateState({ createdAt: string(iso), dateEvidence: string('trusted-import') }), 'dated');

function createRows(scenario, count, noDateEvery, unboundEvery) {
  const writes = [];
  const expected = [];
  let indexed = 0;
  let dated = 0;
  let denied = 0;
  for (let i = 1; i <= count; i++) {
    const id = scenario + '-' + String(i).padStart(6, '0');
    const orderMarket = i % 2 ? market : 'fixture-market-b';
    const proof = { orderRef: id, kind: 'trusted-checkout', state: 'valid', market: orderMarket, entity: 'fixture-entity' };
    const binding = {
      orderRef: id, market: orderMarket, entity: proof.entity, version: 1,
      state: i % unboundEvery === 0 ? 'unknown' : 'verified',
    };
    if (i % 43 === 0) binding.entity = 'contradictory-entity';
    if (i % 47 === 0) proof.orderRef = 'unrelated-order';
    const verified = bindingIsVerified(id, binding, proof);
    if (!verified) denied++;
    const fields = {
      scenario: string(scenario), market: string(verified ? orderMarket : 'unverified'),
      giftCardCode: string('fixture-code'), paymentReference: string('fixture-private-reference'),
      supplierCost: { integerValue: '9' },
    };
    if (i % noDateEvery !== 0) {
      if (i % 11 === 0) {
        fields.createdAt = string(iso);
        fields.dateEvidence = string('trusted-import');
      } else {
        fields.createdAt = { timestampValue: iso };
      }
    } else {
      if (i % 3 === 0) fields.createdAt = string('invalid');
      if (i % 3 === 1) fields.createdAt = { nullValue: null };
      if (i % 3 === 2 && i % 5 === 0) fields.createdAt = string(iso);
    }
    writes.push({ update: { name: root + '/' + source + '/' + id, fields } });
    const unknown = dateState(fields) === 'unknown';
    if (unknown && verified) {
      writes.push({ update: { name: root + '/' + index + '/' + id, fields: {
        scenario: string(scenario), market: string(orderMarket), dateState: string('unknown'),
      } } });
      indexed++;
      if (orderMarket === market) expected.push(id);
    }
    if (!unknown && verified && orderMarket === market) dated++;
  }
  return { writes, expected, indexed, denied, dated };
}

function cursor(context, after) {
  const body = Buffer.from(JSON.stringify({ ...context, after })).toString('base64url');
  return body + '.' + createHmac('sha256', key).update(body).digest('base64url');
}

function position(context, token) {
  if (!token) return undefined;
  const [body, signature, extra] = token.split('.');
  assert.ok(body && signature && extra === undefined, 'curseur invalide');
  const supplied = Buffer.from(signature, 'base64url');
  const expected = createHmac('sha256', key).update(body).digest();
  assert.ok(supplied.length === expected.length && timingSafeEqual(supplied, expected), 'signature invalide');
  const recorded = JSON.parse(Buffer.from(body, 'base64url'));
  for (const [name, value] of Object.entries(context)) assert.equal(recorded[name], value, 'contexte modifié');
  return recorded.after;
}

async function indexedPage(context, token, budget = 30, fail = false) {
  const after = position(context, token);
  // Deux lectures réelles de préparation. Les documents simulent la politique et sa version.
  assert.ok(budget >= 2, 'budget inférieur aux lectures d’autorisation');
  const grants = await call(api + '/' + policy + '/grants');
  const revision = await call(api + '/' + policy + '/revision');
  assert.equal(revision.fields.value.stringValue, context.revision, 'version obsolète');
  assert.equal(grants.fields.market.stringValue, context.market, 'hors périmètre');
  if (fail) return { unavailable: true, token };
  const limit = Math.min(pageSize + 1, budget - 2);
  assert.ok(limit >= 2, 'budget insuffisant pour l’anticipation');
  const rows = await query(index, [field('scenario', context.scenario), field('market', context.market)], limit, after);
  const consumed = rows.slice(0, limit - 1);
  const next = rows.length === limit ? cursor(context, idOf(consumed.at(-1))) : null;
  const orders = consumed.map(row => ({ id: idOf(row), date: null }));
  return { orders, next, returned: rows.length, total: rows.length + 2 };
}

async function fullScan(scenario) {
  const matches = [];
  let examined = 0;
  let requests = 0;
  let emptyBlocks = 0;
  let after;
  do {
    const rows = await query(source, [field('scenario', scenario), field('market', market)], scanBudget, after);
    examined += rows.length;
    requests++;
    const matchesInBlock = rows.filter(row => dateState(row.fields) === 'unknown').map(idOf);
    if (!matchesInBlock.length) emptyBlocks++;
    matches.push(...matchesInBlock);
    after = rows.length === scanBudget ? idOf(rows.at(-1)) : null;
  } while (after);
  return { matches, examined, requests, emptyBlocks };
}

const write = (collection, id, fieldName, value) => ({
  update: { name: root + '/' + collection + '/' + id, fields: { [fieldName]: string(value) } },
});
await call(api + ':commit', { writes: [
  write(policy, 'grants', 'market', market), write(policy, 'revision', 'value', '1'),
] });

const scenarios = [
  ['v250', 250, 5, 7],
  ['v2500', 2_500, 101, 11],
  ['v10000', 10_000, 13, 3],
];
if (process.argv.includes('--extended')) scenarios.push(['v50000', 50_000, 101, 5]);
for (const [name, count, noDateEvery, unboundEvery] of scenarios) {
  const { writes, expected, indexed, denied, dated } = createRows(name, count, noDateEvery, unboundEvery);
  const seedStart = performance.now();
  for (let offset = 0; offset < writes.length; offset += 250) {
    await call(api + ':commit', { writes: writes.slice(offset, offset + 250) });
  }
  const seedMs = performance.now() - seedStart;
  const scanStart = performance.now();
  const scan = await fullScan(name);
  const scanMs = performance.now() - scanStart;
  assert.deepEqual(scan.matches, expected);

  const context = { operator: 'fixture-operator', market, scenario: name, mode: 'unknown-date', revision: '1' };
  const gathered = [];
  let token;
  let pages = 0;
  let returned = 0;
  let reads = 0;
  const pageMs = [];
  do {
    const start = performance.now();
    const page = await indexedPage(context, token);
    pageMs.push(performance.now() - start);
    assert.ok(page.total <= 28);
    for (const order of page.orders) assert.deepEqual(Object.keys(order), ['id', 'date']);
    gathered.push(...page.orders.map(order => order.id));
    ({ next: token } = page);
    returned += page.returned;
    reads += page.total;
    pages++;
  } while (token);
  assert.deepEqual(gathered, expected);
  const small = await indexedPage(context, null, 7);
  assert.ok(small.total <= 7);
  await assert.rejects(indexedPage(context, null, 3), /budget insuffisant/);
  if (small.next) {
    await assert.rejects(indexedPage({ ...context, operator: 'other' }, small.next), /contexte modifié/);
    await assert.rejects(indexedPage({ ...context, scenario: 'other' }, small.next), /contexte modifié/);
    await assert.rejects(indexedPage(context, small.next + 'a'), /signature invalide/);
    assert.deepEqual(await indexedPage(context, small.next, 7, true), { unavailable: true, token: small.next });
    assert.deepEqual(await indexedPage(context, small.next, 7), await indexedPage(context, small.next, 7));
    const changedId = name + '-000000';
    const changedName = root + '/' + index + '/' + changedId;
    await call(api + ':commit', { writes: [
      write(policy, 'revision', 'value', '2'),
      { update: { name: changedName, fields: { scenario: string(name), market: string(market) } } },
    ] });
    await assert.rejects(indexedPage(context, small.next, 7), /version obsolète/);
    await call(api + ':commit', { writes: [write(policy, 'revision', 'value', '1'), { delete: changedName }] });
  }
  console.log(JSON.stringify({
    scenario: name, count, denied, dated, indexed, matching: expected.length,
    writes: writes.length, seedMs: Math.round(seedMs), scanMs: Math.round(scanMs),
    scanReturned: scan.examined, scanRequests: scan.requests, emptyBlocks: scan.emptyBlocks,
    indexedReturned: returned, indexedReadsWithPolicy: reads, pages,
    medianPageMs: Math.round([...pageMs].sort((a, b) => a - b)[Math.floor(pageMs.length / 2)]),
  }));
}
