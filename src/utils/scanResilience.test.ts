import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyScanFailure,
  isRetryableUpstreamError,
  runHedgedModelCall,
} from './scanResilience';

test('runHedgedModelCall returns primary immediately without calling fallback when fast', async () => {
  let fallbackCalled = false;
  const result = await runHedgedModelCall(
    async () => '{"brand":"Netflix"}',
    async () => {
      fallbackCalled = true;
      return '{"brand":"Apple"}';
    },
    { hedgeAfterMs: 100, totalTimeoutMs: 500 }
  );

  assert.equal(result, '{"brand":"Netflix"}');
  assert.equal(fallbackCalled, false);
});

test('runHedgedModelCall triggers fallback immediately when primary fails with 503', async () => {
  const result = await runHedgedModelCall(
    async () => {
      throw new Error('503 UNAVAILABLE: high demand');
    },
    async () => '{"brand":"PlayStation"}',
    { hedgeAfterMs: 5000, totalTimeoutMs: 500 }
  );

  assert.equal(result, '{"brand":"PlayStation"}');
});

test('runHedgedModelCall hedges in parallel when primary is slow and aborts loser', async () => {
  let primaryAborted = false;
  const result = await runHedgedModelCall(
    (signal) =>
      new Promise<string>((resolve, reject) => {
        signal.addEventListener('abort', () => {
          primaryAborted = true;
          reject(new Error('AbortError'));
        });
        setTimeout(() => resolve('{"brand":"Slow"}'), 300);
      }),
    async () => '{"brand":"FastFallback"}',
    { hedgeAfterMs: 25, totalTimeoutMs: 500 }
  );

  assert.equal(result, '{"brand":"FastFallback"}');
  assert.equal(primaryAborted, true);
});

test('runHedgedModelCall rejects cleanly at totalTimeoutMs and aborts both requests', async () => {
  let primaryAborted = false;
  let fallbackAborted = false;

  await assert.rejects(
    () =>
      runHedgedModelCall(
        (signal) =>
          new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              primaryAborted = true;
              reject(new Error('AbortError'));
            });
          }),
        (signal) =>
          new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              fallbackAborted = true;
              reject(new Error('AbortError'));
            });
          }),
        { hedgeAfterMs: 20, totalTimeoutMs: 60 }
      ),
    /UPSTREAM_MODEL_TIMEOUT/
  );

  assert.equal(primaryAborted, true);
  assert.equal(fallbackAborted, true);
});

test('classifyScanFailure distinguishes expected 503/429 upstream errors from 500 bugs', () => {
  assert.equal(isRetryableUpstreamError(new Error('UPSTREAM_MODEL_TIMEOUT')), true);
  const busy = classifyScanFailure(new Error('UPSTREAM_MODEL_TIMEOUT'));
  assert.equal(busy.status, 503);
  assert.equal(busy.isExpectedUpstream, true);

  const quota = classifyScanFailure(new Error('429 RESOURCE_EXHAUSTED'));
  assert.equal(quota.status, 429);
  assert.equal(quota.isExpectedUpstream, true);

  const bug = classifyScanFailure(new SyntaxError('Unexpected JSON'));
  assert.equal(bug.status, 500);
  assert.equal(bug.isExpectedUpstream, false);
});
