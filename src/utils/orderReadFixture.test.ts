import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adaptClientFixture, adaptMerchantFixture, compareOrderFixtures,
  fixtureAccessFromGrants, fixturePageSize, mergeOrderFixtureBatches,
  type FixtureAccess, type FixtureGrant,
} from './orderReadFixture';

const timestamp = '2026-12-01T12:00:00.000Z';
const merchant = {
  ownerId: 'fixture-merchant',
  createdAtIso: timestamp,
  paymentStatus: 'PAYÉ',
  saleCurrency: 'HTG',
  totalAmount: 250,
  supplierPurchasePrice: 123,
  giftCardCode: 'synthetic-code',
  paymentReference: 'synthetic-reference',
} as const;
const client = {
  ownerUid: 'fixture-buyer',
  createdAtIso: timestamp,
  paymentStatus: 'PAYE',
  fulfillmentStatus: 'ECHEC',
  saleCurrency: 'USD',
  totalAmount: 5.25,
  deliveredCodes: ['synthetic-code'],
  targetPayloadJson: 'synthetic-private-target',
} as const;

const clientScope = { id: 'fixture-commercial-scope', marketId: 'fixture-market' };
const access: FixtureAccess = {
  subject: 'fixture-reader',
  allows: (permission, [source, scope]) => permission === 'orders.read' &&
    scope === (source === 'merchant' ? merchant.ownerId : clientScope.id),
};

test('projects independent states and amounts without exposing the source documents', () => {
  assert.deepEqual(adaptMerchantFixture(merchant.ownerId, 'same', merchant, access), {
    key: ['merchant', merchant.ownerId, 'same'],
    createdAtIso: timestamp,
    total: { amount: '250', currency: 'HTG' },
    declaredPayment: 'paid',
    serverPaymentEvidence: 'unverified',
    delivery: 'unknown',
  });
  assert.deepEqual(adaptClientFixture('same', { ...client, deliveredCodes: [...client.deliveredCodes] }, clientScope, access), {
    key: ['client', clientScope.id, 'same'],
    createdAtIso: timestamp,
    total: { amount: '5.25', currency: 'USD' },
    declaredPayment: 'paid',
    serverPaymentEvidence: 'unverified',
    delivery: 'failed',
  });
});

test('default denial, ownership mismatch and out-of-scope key return the same result', () => {
  assert.equal(adaptMerchantFixture(merchant.ownerId, 'same', merchant), null);
  assert.equal(adaptMerchantFixture('different-owner', 'same', merchant, access), null);
  assert.equal(adaptClientFixture('same', { ownerUid: 'outside' }, { id: 'outside' }, access), null);
  assert.equal(adaptClientFixture('same', { ownerUid: client.ownerUid }, clientScope, {
    subject: '', allows: () => true,
  }), null);
});

test('finance permission is independent and an ambiguous cost stays unavailable', () => {
  const finance: FixtureAccess = {
    ...access,
    allows: (permission, key, scope) => permission === 'orders.finance.read'
      ? key[0] === 'merchant' && key[1] === merchant.ownerId
      : access.allows(permission, key, scope),
  };
  assert.equal(adaptMerchantFixture(merchant.ownerId, 'same', merchant, access)?.finance, undefined);
  assert.deepEqual(adaptMerchantFixture(merchant.ownerId, 'same', merchant, finance)?.finance, {
    supplierUnitCost: null,
  });
});

test('missing and invalid dates survive the fixture sort with stable intersource ties', () => {
  const orders = [
    adaptMerchantFixture(merchant.ownerId, 'undated', { ownerId: merchant.ownerId }, access),
    adaptMerchantFixture(merchant.ownerId, 'same', merchant, access),
    adaptClientFixture('same', { ...client, deliveredCodes: [] }, clientScope, access),
    adaptClientFixture('invalid-date', { ownerUid: client.ownerUid, createdAtIso: 'invalid' }, clientScope, access),
  ];
  const sorted = orders.filter(order => order !== null).sort(compareOrderFixtures);
  assert.deepEqual(sorted.map(order => [order.key[0], order.key[2], order.createdAtIso]), [
    ['client', 'same', timestamp],
    ['merchant', 'same', timestamp],
    ['client', 'invalid-date', null],
    ['merchant', 'undated', null],
  ]);
});

test('measures a bounded document-ID scan for sparsely distributed undated fixtures', t => {
  const batchSize = 25;
  for (const size of [25, 250, 2_500]) {
    // Tableau déjà ordonné par ID, comme un lot de documents rendu par le stockage.
    const rows = Array.from({ length: size }, (_, index) => ({
      id: String(index).padStart(4, '0'),
      row: { ...merchant, createdAtIso: (index + 1) % 100 === 0 ? undefined : timestamp },
    }));
    let examined = 0;
    const undatedIds: string[] = [];
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      const batch = rows.slice(offset, offset + batchSize);
      assert.ok(batch.length <= batchSize);
      examined += batch.length;
      for (const { id, row } of batch) {
        const projection = adaptMerchantFixture(merchant.ownerId, id, row, access);
        if (projection?.createdAtIso === null) undatedIds.push(id);
      }
    }
    assert.equal(examined, size);
    assert.equal(undatedIds.length, Math.floor(size / 100));
    assert.equal(new Set(undatedIds).size, undatedIds.length);
    t.diagnostic(`${examined} examined, ${undatedIds.length} undated, ${Math.ceil(size / batchSize)} batches`);
  }
});

test('first page examines at most 52 rows and advances only the consumed source', () => {
  const merchants = Array.from({ length: fixturePageSize + 1 }, (_, index) =>
    adaptMerchantFixture(merchant.ownerId, String(index).padStart(2, '0'), merchant, access));
  const clients = merchants.map((_, index) =>
    adaptClientFixture(String(index).padStart(2, '0'), { ...client, deliveredCodes: [] }, clientScope, access));
  const merchantBatch = merchants.filter(order => order !== null);
  const clientBatch = clients.filter(order => order !== null);
  const first = mergeOrderFixtureBatches(merchantBatch, clientBatch);
  assert.equal(first.examined, 52);
  assert.equal(first.orders.length, 25);
  assert.equal(first.hasMore, true);
  assert.deepEqual(first.unavailable, []);
  assert.equal(first.consumed.merchant, undefined);
  assert.equal(first.consumed.client?.key[2], '24');
  const second = mergeOrderFixtureBatches(merchantBatch, clientBatch.slice(25));
  assert.equal(second.orders[0].key[2], '25');
  assert.equal(second.orders[0].key[0], 'client');
  assert.equal(second.orders[1].key[2], '00');
  assert.equal(second.orders[1].key[0], 'merchant');

  const partial = mergeOrderFixtureBatches(merchantBatch, null);
  assert.deepEqual(partial.unavailable, ['client']);
  assert.equal(partial.consumed.client, undefined);
  assert.deepEqual(mergeOrderFixtureBatches(merchantBatch, clientBatch), first);
  assert.throws(() => mergeOrderFixtureBatches([...merchantBatch, merchantBatch[0]], clientBatch),
    RangeError);
});

test('a verified commercial scope is required and a scoped deny overrides global access', () => {
  const subject = 'fixture-operator';
  const grants: FixtureGrant[] = [
    { subject, permission: 'orders.read', effect: 'allow', scope: { kind: 'global' } },
    {
      subject, permission: 'orders.read', effect: 'deny',
      scope: { kind: 'order', key: ['client', clientScope.id, 'blocked'] },
    },
  ];
  const resolved = fixtureAccessFromGrants(subject, grants);
  assert.ok(adaptClientFixture('allowed', { ownerUid: client.ownerUid }, clientScope, resolved));
  assert.equal(adaptClientFixture('blocked', { ownerUid: client.ownerUid }, clientScope, resolved), null);
  assert.equal(adaptClientFixture('unknown', { ownerUid: subject }, null, resolved), null);
  const financeOnly = fixtureAccessFromGrants(subject, [{
    subject, permission: 'orders.finance.read', effect: 'allow',
    scope: { kind: 'market', id: clientScope.marketId },
  }]);
  assert.equal(adaptClientFixture('allowed', { ownerUid: subject }, clientScope, financeOnly), null);
});
