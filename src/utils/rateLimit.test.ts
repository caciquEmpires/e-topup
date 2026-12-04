import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimiter } from './rateLimit.ts';

test('rate limiter blocks after max hits within the window', () => {
  const rl = createRateLimiter({ windowMs: 1000, max: 3 });
  assert.equal(rl.consume('u1', 0), true);
  assert.equal(rl.consume('u1', 100), true);
  assert.equal(rl.consume('u1', 200), true);
  assert.equal(rl.consume('u1', 300), false);
  assert.ok(rl.retryAfterSeconds('u1', 300) >= 1);
});

test('rate limiter frees slots after the window and isolates keys', () => {
  const rl = createRateLimiter({ windowMs: 1000, max: 1 });
  assert.equal(rl.consume('a', 0), true);
  assert.equal(rl.consume('a', 500), false);
  assert.equal(rl.consume('b', 500), true);
  assert.equal(rl.consume('a', 1001), true);
  assert.equal(rl.retryAfterSeconds('zzz', 0), 0);
});
