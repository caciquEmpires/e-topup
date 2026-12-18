import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUseRedirectAuth,
  createSingleFlightAuthRunner,
  detectGoogleAuthEnvironment,
  extractFirebaseAuthCode,
  formatGoogleAuthError,
  shouldFallbackToRedirectOnError,
  shouldPreferRedirectAuth,
} from './googleAuth.ts';

test('extractFirebaseAuthCode parses FirebaseError objects and raw error messages', () => {
  assert.equal(
    extractFirebaseAuthCode({ code: 'auth/cancelled-popup-request' }),
    'auth/cancelled-popup-request'
  );
  assert.equal(
    extractFirebaseAuthCode(new Error('Firebase: Error (auth/cancelled-popup-request).')),
    'auth/cancelled-popup-request'
  );
  assert.equal(
    extractFirebaseAuthCode({ code: 'popup-blocked' }),
    'auth/popup-blocked'
  );
  assert.equal(extractFirebaseAuthCode(new Error('Something unexpected')), null);
});

test('formatGoogleAuthError returns clear French and Spanish messages without leaking raw Firebase error strings', () => {
  const rawErr = new Error('Firebase: Error (auth/cancelled-popup-request).');
  const fr = formatGoogleAuthError(rawErr, 'fr', { canOfferRedirect: true });
  const es = formatGoogleAuthError(rawErr, 'es', { canOfferRedirect: true });

  assert.doesNotMatch(fr, /Firebase: Error|auth\//i);
  assert.doesNotMatch(es, /Firebase: Error|auth\//i);
  assert.match(fr, /connexion Google/i);
  assert.match(fr, /redirection/i);
  assert.match(es, /Google/i);
  assert.match(es, /redirección/i);

  const domainErr = { code: 'auth/unauthorized-domain' };
  assert.match(formatGoogleAuthError(domainErr, 'fr'), /Authorized domains/i);
  assert.match(formatGoogleAuthError(domainErr, 'es'), /Authorized domains/i);
});

test('environment detection distinguishes iframe preview vs top-level window vs standalone PWA', () => {
  const iframeWin = {
    self: { id: 1 },
    top: { id: 2 },
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 Chrome/130.0' },
  };
  const iframeEnv = detectGoogleAuthEnvironment(iframeWin);
  assert.equal(iframeEnv.isInIframe, true);
  assert.equal(canUseRedirectAuth(iframeEnv), false);
  assert.equal(shouldPreferRedirectAuth(iframeEnv), false);

  const topObj = { id: 1 };
  const pwaMobileWin = {
    self: topObj,
    top: topObj,
    matchMedia: () => ({ matches: true }),
    navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' },
  };
  const pwaEnv = detectGoogleAuthEnvironment(pwaMobileWin);
  assert.equal(pwaEnv.isInIframe, false);
  assert.equal(pwaEnv.isStandalonePwa, true);
  assert.equal(pwaEnv.isMobileBrowser, true);
  assert.equal(canUseRedirectAuth(pwaEnv), true);
  assert.equal(shouldPreferRedirectAuth(pwaEnv), true);
});

test('single-flight runner coalesces concurrent double-clicks so popup is only invoked once', async () => {
  let popupCalls = 0;
  let resolvePopup: ((user: { uid: string }) => void) | null = null;

  const runner = createSingleFlightAuthRunner<{ uid: string }>({
    getEnvironment: () => ({
      isInIframe: false,
      isStandalonePwa: false,
      isMobileBrowser: false,
    }),
    signInWithPopup: () => {
      popupCalls += 1;
      return new Promise((resolve) => {
        resolvePopup = resolve;
      });
    },
    signInWithRedirect: async () => {},
    consumeRedirectResult: async () => ({ user: null }),
  });

  const firstAttempt = runner.signIn();
  const secondAttempt = runner.signIn();
  assert.equal(runner.isBusy(), true);
  assert.equal(popupCalls, 1);

  resolvePopup!({ uid: 'merchant-1' });
  const [u1, u2] = await Promise.all([firstAttempt, secondAttempt]);
  assert.deepEqual(u1, { uid: 'merchant-1' });
  assert.deepEqual(u2, { uid: 'merchant-1' });
  assert.equal(runner.isBusy(), false);

  // Subsequent attempt after completion triggers a fresh call cleanly
  const thirdAttempt = runner.signIn();
  assert.equal(popupCalls, 2);
  resolvePopup!({ uid: 'merchant-2' });
  assert.deepEqual(await thirdAttempt, { uid: 'merchant-2' });
});

test('single-flight runner falls back to redirect when popup is blocked on top-level, never inside iframe', async () => {
  let redirectCalls = 0;

  const topLevelRunner = createSingleFlightAuthRunner<{ uid: string }>({
    getEnvironment: () => ({
      isInIframe: false,
      isStandalonePwa: false,
      isMobileBrowser: true,
    }),
    signInWithPopup: async () => {
      throw Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), {
        code: 'auth/popup-blocked',
      });
    },
    signInWithRedirect: async () => {
      redirectCalls += 1;
    },
    consumeRedirectResult: async () => ({ user: null }),
  });

  const resTop = await topLevelRunner.signIn();
  assert.equal(resTop, null);
  assert.equal(redirectCalls, 1);

  let iframeRedirectCalls = 0;
  const iframeRunner = createSingleFlightAuthRunner<{ uid: string }>({
    getEnvironment: () => ({
      isInIframe: true,
      isStandalonePwa: false,
      isMobileBrowser: false,
    }),
    signInWithPopup: async () => {
      throw Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), {
        code: 'auth/popup-blocked',
      });
    },
    signInWithRedirect: async () => {
      iframeRedirectCalls += 1;
    },
    consumeRedirectResult: async () => ({ user: null }),
  });

  await assert.rejects(() => iframeRunner.signIn(), /popup-blocked/);
  assert.equal(iframeRedirectCalls, 0);
  assert.equal(shouldFallbackToRedirectOnError({ code: 'auth/cancelled-popup-request' }, true), false);
  assert.equal(shouldFallbackToRedirectOnError({ code: 'auth/popup-blocked' }, true), true);
});

test('consumeRedirectOutcome memoizes a single getRedirectResult call', async () => {
  let consumeCalls = 0;
  const runner = createSingleFlightAuthRunner<{ uid: string }>({
    getEnvironment: () => ({
      isInIframe: false,
      isStandalonePwa: false,
      isMobileBrowser: false,
    }),
    signInWithPopup: async () => ({ uid: 'u1' }),
    signInWithRedirect: async () => {},
    consumeRedirectResult: async () => {
      consumeCalls += 1;
      return { user: { uid: 'redirect-user' } };
    },
  });

  const [a, b] = await Promise.all([
    runner.consumeRedirectOutcome(),
    runner.consumeRedirectOutcome(),
  ]);
  assert.equal(consumeCalls, 1);
  assert.deepEqual(a, { user: { uid: 'redirect-user' }, error: null });
  assert.deepEqual(b, { user: { uid: 'redirect-user' }, error: null });
});
