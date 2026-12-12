import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createVerifiedAdmin, mountAdminSession } from '../../src/server/verifiedAdmin';

test('admin session is private, verified and never cached', async () => {
  for (const configured of [false, true]) {
    const app = express();
    const email = 'admin@example.test';
    mountAdminSession(app, createVerifiedAdmin(configured ? async token => {
      if (token === 'expired') throw Error('invalid');
      return {
        uid: token === 'missing-id' ? '' : 'fixture',
        email: token === 'other' ? 'other@example.test' : email,
        email_verified: token !== 'unverified',
      };
    } : null, [email]));
    let ready!: () => void;
    const listening = new Promise<void>(resolve => { ready = resolve; });
    const server = app.listen(0, '127.0.0.1', ready);
    try {
      await listening;
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      for (const [token, status] of Object.entries({
        '': 401, expired: 401, 'missing-id': 403, other: 403, unverified: 403, accepted: 204,
      })) {
        const response: Response = await fetch('http://127.0.0.1:' + addr.port + '/api/admin/session', {
          headers: token ? { authorization: 'Bearer ' + token } : {},
        });
        assert.equal(response.status, configured ? status : 503);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        if (response.ok) assert.equal(await response.text(), '');
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});
