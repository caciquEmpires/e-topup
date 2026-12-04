import assert from 'node:assert/strict';
import test from 'node:test';
import { maskGiftCardCode } from './maskCode.ts';

test('short codes reveal nothing', () => {
  assert.equal(maskGiftCardCode('ABC123'), '••••••');
  assert.ok(!maskGiftCardCode('AB12').includes('A'));
});

test('never reveals more than ~25% of the code', () => {
  for (const code of ['ABCD1234', 'ABCDEFGH1234', 'NAA3NEPPGGT3S58W', 'X'.repeat(40)]) {
    const masked = maskGiftCardCode(code);
    const shown = [...masked].filter((c) => c !== '•').length;
    assert.ok(shown / code.length <= 0.25, `${code} -> ${masked}`);
  }
});

test('empty input gives empty string', () => {
  assert.equal(maskGiftCardCode(''), '');
  assert.equal(maskGiftCardCode(null), '');
});
