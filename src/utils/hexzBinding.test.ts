import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHexzOrderNote, isHexzOrderBoundTo } from './hexzBinding.ts';

test('note is deterministic, opaque and short', () => {
  const n = buildHexzOrderNote('uid-alice', 'ord-1');
  assert.equal(n, buildHexzOrderNote('uid-alice', 'ord-1'));
  assert.ok(n.startsWith('ETP-CLI:'));
  assert.ok(n.length <= 60);
  assert.ok(!n.includes('uid-alice'));
});

test('binding accepts only the owner/order pair that created the HEXZ order', () => {
  const note = buildHexzOrderNote('uid-alice', 'ord-1');
  assert.equal(isHexzOrderBoundTo(note, 'uid-alice', 'ord-1'), true);
  assert.equal(isHexzOrderBoundTo(note, 'uid-mallory', 'ord-1'), false);
  assert.equal(isHexzOrderBoundTo(note, 'uid-alice', 'ord-2'), false);
  assert.equal(isHexzOrderBoundTo(null, 'uid-alice', 'ord-1'), false);
  assert.equal(isHexzOrderBoundTo('E-TOPUP Client ETP-1', 'uid-alice', 'ord-1'), false);
});
