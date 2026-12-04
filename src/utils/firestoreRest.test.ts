import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestorePatchCommitBody,
  decodeFirestoreFields,
  encodeFirestoreFields,
} from './firestoreRest.ts';

test('decodeFirestoreFields and encodeFirestoreFields round-trip mixed types cleanly', () => {
  const encoded = encodeFirestoreFields({
    ownerUid: 'user_123',
    quantity: 3,
    totalAmount: 16.5,
    inStock: true,
    deliveredCodes: ['CODE-1', 'CODE-2'],
    emptyVal: null,
  });

  const decoded = decodeFirestoreFields(encoded);
  assert.deepEqual(decoded, {
    ownerUid: 'user_123',
    quantity: 3,
    totalAmount: 16.5,
    inStock: true,
    deliveredCodes: ['CODE-1', 'CODE-2'],
    emptyVal: null,
  });
});

test('buildFirestorePatchCommitBody creates valid updateMask and REQUEST_TIME transform', () => {
  const body = buildFirestorePatchCommitBody({
    projectId: 'my-proj',
    databaseId: 'my-db',
    collection: 'clientOrders',
    docId: 'ord-1',
    patchFields: {
      fulfillmentStatus: 'LIVRE',
      hexzOrderId: 'hx_1',
    },
    serverTimestampField: 'updatedAt',
  });

  assert.equal(body.writes.length, 1);
  assert.equal(
    body.writes[0].update.name,
    'projects/my-proj/databases/my-db/documents/clientOrders/ord-1'
  );
  assert.deepEqual(body.writes[0].updateMask.fieldPaths, [
    'fulfillmentStatus',
    'hexzOrderId',
  ]);
  assert.deepEqual(body.writes[0].updateTransforms, [
    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
  ]);
});
