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

test('capacity blocks new keys without evicting live quotas or extending a refusal',()=>{
  const rl=createRateLimiter({windowMs:5000,max:2,maxKeys:2});
  assert.ok(rl.consume('a',0));
  assert.ok(rl.consume('b',1000));
  assert.ok(rl.consume('a',2000));
  for(let n=0;n<1000;n++)assert.equal(rl.consume('new'+n,2500),false);
  assert.equal(rl.retryAfterSeconds('other',2500),4);
  assert.equal(rl.retryAfterSeconds('a',2500),3);
  assert.equal(rl.consume('a',3000),false);
  assert.equal(rl.consume('other',5999),false);
  assert.equal(rl.retryAfterSeconds('other',6000),0);
  assert.equal(rl.consume('other',6000),true);
  assert.equal(rl.consume('b',6000),false);
  assert.equal(rl.consume('a',6000),true);
  assert.equal(rl.consume('a',6000),false);
});

test('a busy key keeps its remaining quota when capacity is full',()=>{
  const rl=createRateLimiter({windowMs:2000,max:2,maxKeys:1});
  assert.ok(rl.consume('a',100));
  assert.equal(rl.consume('b',200),false);
  assert.ok(rl.consume('a',300));
  assert.equal(rl.retryAfterSeconds('b',2100),1);
  assert.equal(rl.consume('b',2299),false);
  assert.equal(rl.consume('b',2300),true);
  assert.equal(rl.consume('a',2200),false);
  assert.equal(rl.retryAfterSeconds('b',4300),0);
  assert.ok(rl.consume('a',4300));
});

test('invalid quota parameters are rejected',()=>{
  for(const n of [NaN,Infinity,-1,0,1.5]){
    for(const option of ['windowMs','max','maxKeys']){
      assert.throws(()=>createRateLimiter({windowMs:1000,max:3,[option]:n}),RangeError);
    }
  }
});
