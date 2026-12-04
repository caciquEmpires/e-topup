import assert from 'node:assert/strict';
import test from 'node:test';
import { detectImageMime, estimateBase64Bytes } from './imageGuard.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString('base64');

test('detects PNG and JPEG by magic bytes, with or without data URL prefix', () => {
  assert.equal(detectImageMime(PNG), 'image/png');
  assert.equal(detectImageMime(`data:image/png;base64,${PNG}`), 'image/png');
  assert.equal(detectImageMime(JPG), 'image/jpeg');
});

test('rejects non-images and garbage', () => {
  assert.equal(detectImageMime(Buffer.from('<?php echo 1; ?>').toString('base64')), null);
  assert.equal(detectImageMime(Buffer.from('GIF89a......').toString('base64')), null);
  assert.equal(detectImageMime('not base64 !!!'), null);
  assert.equal(detectImageMime(''), null);
});

test('estimates decoded size', () => {
  assert.equal(estimateBase64Bytes(Buffer.alloc(300).toString('base64')), 300);
});
