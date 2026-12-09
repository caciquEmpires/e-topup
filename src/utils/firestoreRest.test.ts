import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreDocName,
  buildFirestorePatchCommitBody,
  buildFirestoreSetWrite,
  buildFirestoreUpdateWrite,
  buildStripeTransactionCreateFields,
  decodeFirestoreFields,
  decodeFirestoreValue,
  encodeFirestoreFields,
  encodeFirestoreValue,
  extractDocIdFromFirestoreName,
  mapFirestoreDocToStripeTransaction,
} from './firestoreRest.ts';

test('encodeFirestoreValue and decodeFirestoreValue round-trip primitives, arrays, maps, and nulls', () => {
  const sample = {
    str: 'ETP-WAL-1234',
    intVal: 42,
    doubleVal: 12.75,
    boolVal: true,
    nullVal: null,
    listVal: ['USD', 20, false],
    nested: { mode: 'test', fee: 1.5 },
  };

  const encoded = encodeFirestoreFields(sample);
  assert.deepEqual(encoded.str, { stringValue: 'ETP-WAL-1234' });
  assert.deepEqual(encoded.intVal, { integerValue: '42' });
  assert.deepEqual(encoded.doubleVal, { doubleValue: 12.75 });
  assert.deepEqual(encoded.boolVal, { booleanValue: true });
  assert.deepEqual(encoded.nullVal, { nullValue: null });

  const decoded = decodeFirestoreFields(encoded);
  assert.deepEqual(decoded, sample);

  assert.equal(decodeFirestoreValue({ timestampValue: '2026-12-08T12:00:00Z' }), '2026-12-08T12:00:00Z');
  assert.deepEqual(encodeFirestoreValue(undefined), { nullValue: null });
});

test('buildFirestoreSetWrite, buildFirestoreUpdateWrite, and buildFirestorePatchCommitBody construct valid REST writes', () => {
  const target = {
    projectId: 'fabled-harbor-cghtt',
    databaseId: 'ai-studio-db',
  };

  assert.equal(
    buildFirestoreDocName(target, 'stripeTransactions', 'sttx-1'),
    'projects/fabled-harbor-cghtt/databases/ai-studio-db/documents/stripeTransactions/sttx-1'
  );
  assert.equal(
    extractDocIdFromFirestoreName('projects/p/databases/d/documents/stripeTransactions/sttx-99'),
    'sttx-99'
  );

  const setWrite = buildFirestoreSetWrite({
    target,
    collection: 'stripeTransactions',
    docId: 'sttx-1',
    fields: { status: 'EN_ATTENTE_VERIF', totalChargeUsd: 10.5 },
    serverTimestampFields: ['createdAt', 'updatedAt'],
    existsPrecondition: false,
  });
  assert.equal(setWrite.currentDocument?.exists, false);
  assert.equal(setWrite.updateTransforms?.length, 2);
  assert.equal(setWrite.updateMask, undefined);

  const updWrite = buildFirestoreUpdateWrite({
    target,
    collection: 'stripeTransactions',
    docId: 'sttx-1',
    patchFields: { status: 'VERIFIE_STRIPE', realStripeFeeUsd: 0.59 },
    serverTimestampFields: ['updatedAt'],
    existsPrecondition: true,
  });
  assert.deepEqual(updWrite.updateMask?.fieldPaths, ['status', 'realStripeFeeUsd']);
  assert.equal(updWrite.currentDocument?.exists, true);

  const patchCommit = buildFirestorePatchCommitBody({
    projectId: target.projectId,
    databaseId: target.databaseId,
    collection: 'paymentConfig',
    docId: 'stripe',
    patchFields: { active: true, cryptoFeePercent: 1.5 },
    serverTimestampField: 'updatedAt',
  });
  assert.equal(patchCommit.writes.length, 1);
  assert.deepEqual(patchCommit.writes[0].updateMask?.fieldPaths, ['active', 'cryptoFeePercent']);
});

test('buildStripeTransactionCreateFields and mapFirestoreDocToStripeTransaction preserve guest and product metadata', () => {
  const input = {
    internalRef: 'ETP-INV-ABCDEF',
    flow: 'guest_product' as const,
    stripeMode: 'test' as const,
    livemode: false,
    ownerUid: 'guest',
    isGuest: true,
    customerEmail: 'guest@example.com',
    customerName: 'Alex Guest',
    catalogItemId: 'ff-100',
    brand: 'Free Fire',
    productName: '100 Diamonds',
    region: 'Global',
    hexzProductId: 'hx-100',
    quantity: 2,
    unitPrice: 1.5,
    requestedCurrency: 'USD' as const,
    requestedAmount: 3,
    usdReferenceAmount: 3,
    appliedDopPerUsd: 68,
    appliedHtgPerUsd: 148.99,
    paymentMethodChoice: 'crypto' as const,
    estimatedFeeUsd: 0.05,
    totalChargeUsd: 3.05,
    stripeSessionId: 'cs_test_guest_1',
    stripePaymentIntentId: '',
    stripeChargeId: '',
    stripePaymentStatus: 'unpaid',
    stripeSessionStatus: 'open',
    paymentMethodUsed: '',
    paidCurrency: '',
    paidAmount: null,
    presentmentCurrency: '',
    presentmentAmount: null,
    settlementCurrency: 'USD',
    realStripeFeeUsd: null,
    conversionFeeUsd: null,
    netMerchantUsd: null,
    exchangeRate: null,
    status: 'EN_ATTENTE_VERIF' as const,
    verificationMessage: 'En attente de vérification admin.',
    adminNote: '',
    testModeSimulated: false,
    walletCredited: false,
    hexzTriggered: false,
  };

  const fields = buildStripeTransactionCreateFields(input);
  assert.equal(fields.isGuest, true);
  assert.equal(fields.flow, 'guest_product');
  assert.equal(fields.paymentMethodChoice, 'crypto');
  assert.equal(fields.catalogItemId, 'ff-100');

  const mapped = mapFirestoreDocToStripeTransaction('sttx-guest-1', {
    ...fields,
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:01:00.000Z',
  });
  assert.equal(mapped.id, 'sttx-guest-1');
  assert.equal(mapped.internalRef, 'ETP-INV-ABCDEF');
  assert.equal(mapped.isGuest, true);
  assert.equal(mapped.paymentMethodChoice, 'crypto');
  assert.equal(mapped.quantity, 2);
  assert.equal(mapped.realStripeFeeUsd, null);
  assert.equal(mapped.testModeSimulated, false);
});
