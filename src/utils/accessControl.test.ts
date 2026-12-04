import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canShowAdminWorkspace,
  isAdminUser,
  resolvePortalBootstrap,
} from './accessControl';

test('isAdminUser grants access only to verified authorized merchant email', () => {
  assert.equal(isAdminUser(null), false);
  assert.equal(
    isAdminUser({ email: 'Harrysthilaire98@gmail.com', emailVerified: false }),
    false
  );
  assert.equal(
    isAdminUser({ email: 'client@gmail.com', emailVerified: true }),
    false
  );
  assert.equal(
    isAdminUser({ email: 'Harrysthilaire98@gmail.com', emailVerified: true }),
    true
  );
  assert.equal(
    isAdminUser({ email: '  harrysthilaire98@gmail.com ', emailVerified: true }),
    true
  );
});

test('resolvePortalBootstrap locks session into client mode on wallet_claim or client routes', () => {
  const qrBoot = resolvePortalBootstrap({
    search: '?wallet_claim=abc123',
    pathname: '/',
    hash: '',
    storedClientLock: false,
  });
  assert.equal(qrBoot.walletClaimRaw, 'abc123');
  assert.equal(qrBoot.clientLocked, true);
  assert.equal(qrBoot.requestedAdminGate, false);

  const clientUrlBoot = resolvePortalBootstrap({
    search: '?mode=client',
    pathname: '/',
    hash: '',
    storedClientLock: false,
  });
  assert.equal(clientUrlBoot.clientLocked, true);

  const persistedLockBoot = resolvePortalBootstrap({
    search: '',
    pathname: '/',
    hash: '',
    storedClientLock: true,
  });
  assert.equal(persistedLockBoot.clientLocked, true);
});

test('canShowAdminWorkspace blocks unauthenticated users, non-admins, and locked QR previews', () => {
  const admin = { email: 'Harrysthilaire98@gmail.com', emailVerified: true };
  const client = { email: 'client@gmail.com', emailVerified: true };

  assert.equal(canShowAdminWorkspace(null, false), false);
  assert.equal(canShowAdminWorkspace(client, false), false);
  assert.equal(canShowAdminWorkspace(admin, true), false);
  assert.equal(canShowAdminWorkspace(admin, false), true);
});

test('resolvePortalBootstrap also detects wallet_claim in the URL fragment', () => {
  const state = resolvePortalBootstrap({
    search: '',
    pathname: '/',
    hash: '#wallet_claim=abc123',
    storedClientLock: false,
  });
  assert.equal(state.walletClaimRaw, 'abc123');
  assert.equal(state.clientLocked, true);
});
