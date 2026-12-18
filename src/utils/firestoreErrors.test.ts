import assert from 'node:assert/strict';
import test from 'node:test';
import { handleFirestoreError, isFirestoreQuotaError, OperationType } from './firestoreErrors.ts';

test('Firestore failures never print or expose SDK details, document paths or unknown codes', t => {
  const log = t.mock.method(console, 'error', () => {});
  const detail = 'fixture@example.test /private-demo maximum of 1000 expressions';
  for (const code of ['permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded', detail]) {
    const raw = Object.assign(new Error(detail), { code });
    assert.throws(() => handleFirestoreError(raw, OperationType.WRITE, 'clients/private-demo'), error => {
      assert.ok(error instanceof Error);
      assert.notEqual(error, raw);
      assert.equal('cause' in error, false);
      assert.equal('code' in error && error.code, code === detail ? 'unknown' : code);
      assert.doesNotMatch(error.message + JSON.stringify(error), /private-demo|example\.test|1000/);
      return true;
    });
  }
  assert.equal(log.mock.callCount(), 0);
});

test('quota signals remain detectable without passing the source exception to the UI', () => {
  for (const raw of [new Error('private-demo quota exceeded'), {code:'resource-exhausted', path:'private-demo'}]) {
    assert.throws(() => handleFirestoreError(raw, OperationType.GET, 'clients/private-demo'), error => {
      assert.ok(error instanceof Error);
      assert.ok(isFirestoreQuotaError(error));
      assert.doesNotMatch(error.message + JSON.stringify(error), /private-demo/);
      return true;
    });
  }
});
