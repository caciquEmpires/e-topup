import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceRules} from '../../scripts/orders-lot1/reference-rules.ts';
import { FirestoreAdminStripeStore } from '../server/firestoreAdminStripeStore.ts';

const rulesText = referenceRules();

function extractMatchBlock(source: string, headerPrefix: string): string {
  const start = source.indexOf(headerPrefix);
  assert.notEqual(start, -1, `Bloc introuvable dans firestore.rules: ${headerPrefix}`);
  const lineEnd = source.indexOf('\n', start);
  const blockOpen = source.lastIndexOf('{', lineEnd === -1 ? source.length : lineEnd);
  assert.notEqual(blockOpen, -1, `Accolade ouvrante introuvable pour ${headerPrefix}`);
  let depth = 0;
  for (let i = blockOpen; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Accolades non équilibrées pour ${headerPrefix}`);
}

for(const [label,rulesText] of [['reference',referenceRules()],['candidate',readFileSync('firestore.a4.rules','utf8')]]){
test(label+' · firestore.rules enforces global deny-by-default and verified email admin/owner helpers', () => {
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(
    rulesText,
    /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/
  );
  assert.match(
    rulesText,
    /function isVerifiedUser\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/
  );
  assert.match(
    rulesText,
    /function isAdmin\(\)\s*\{\s*return isVerifiedUser\(\)/
  );
});

}

test('paymentConfig, publicIndexes/stripe_config, stripeTransactions, and stripeEvents enforce strict access controls', () => {
  const paymentConfigBlock = extractMatchBlock(rulesText, 'match /paymentConfig/{configId}');
  assert.match(paymentConfigBlock, /allow get: if isValidId\(configId\) && isAdmin\(\);/);
  assert.doesNotMatch(paymentConfigBlock, /configId == 'stripe'/);
  assert.match(paymentConfigBlock, /allow list: if false;/);
  assert.match(
    paymentConfigBlock,
    /allow create, update: if isValidId\(configId\)\s*&& isAdmin\(\)\s*&& isValidStripePaymentConfig\(incoming\(\)\)/
  );
  assert.match(paymentConfigBlock, /allow delete: if false;/);

  const publicIndexesBlock = extractMatchBlock(rulesText, 'match /publicIndexes/{indexId}');
  assert.match(publicIndexesBlock, /indexId in \['platforms', 'stripe_config'\] \|\| isAdmin\(\)/);
  assert.match(publicIndexesBlock, /indexId == 'stripe_config'\s*&& isValidStripePaymentConfig\(incoming\(\)\)/);

  const stripeTxBlock = extractMatchBlock(rulesText, 'match /stripeTransactions/{txId}');
  assert.match(stripeTxBlock, /allow get: if isValidId\(txId\)\s*&& isVerifiedUser\(\)\s*&& \(existing\(\)\.ownerUid == request\.auth\.uid \|\| isAdmin\(\)\);/);
  assert.match(stripeTxBlock, /allow update: if isValidId\(txId\)\s*&& isAdmin\(\)/);
  assert.match(stripeTxBlock, /allow delete: if false;/);

  const ordersBlock = extractMatchBlock(rulesText, 'match /clientOrders/{orderId}');
  assert.match(ordersBlock, /isAdmin\(\)\s*&& incoming\(\)\.paymentMethod == 'STRIPE'\s*&& incoming\(\)\.paymentStatus == 'PAYE'/);

  const stripeEventsBlock = extractMatchBlock(rulesText, 'match /stripeEvents/{eventId}');
  assert.match(stripeEventsBlock, /allow get: if isValidId\(eventId\) && isAdmin\(\);/);
  assert.match(stripeEventsBlock, /allow list: if isAdmin\(\);/);
  assert.match(stripeEventsBlock, /allow write: if false;/);
});

for(const [label,rulesText] of [['reference',referenceRules()],['candidate',readFileSync('firestore.a4.rules','utf8')]]){
test(label+' · all financial and private collections block public access and cross-user queries', () => {
  const privateCollections = [
    'match /users/{userId}',
    'match /clients/{uid}',
    'match /clientWallets/{walletId}',
    'match /clientDeposits/{depositId}',
    'match /clientOrders/{orderId}',
    'match /clientLedger/{txId}',
    'match /clientNotifications/{notifId}',
    'match /adminHexzCatalog/{productId}',
  ];

  for (const header of privateCollections) {
    const block = extractMatchBlock(rulesText, header);
    assert.doesNotMatch(block, /allow (read|get|list|write|create|update): if true;/, header);
    assert.match(
      block,
      /(isVerifiedUser\(\)|isVerifiedOwner\(|isAdmin\(\))/,
      `${header} doit exiger un utilisateur vérifié ou administrateur`
    );
  }

  for (const ownerScoped of [
    'match /clientWallets/{walletId}',
    'match /clientDeposits/{depositId}',
    'match /clientOrders/{orderId}',
    'match /clientLedger/{txId}',
    'match /clientNotifications/{notifId}',
  ]) {
    const block = extractMatchBlock(rulesText, ownerScoped);
    assert.match(
      block,
      /allow list: if isVerifiedUser\(\)\s*&& \(resource\.data\.ownerUid == request\.auth\.uid \|\| isAdmin\(\)\);/,
      `${ownerScoped} doit restreindre allow list au propriétaire vérifié ou admin`
    );
  }
});

}

test('promoCodes, clientOrders, clientWallets, clientLedger, and clients enforce anti-replay and minOrderAmount', () => {
  const promoBlock = extractMatchBlock(rulesText, 'match /promoCodes/{codeId}');
  assert.match(
    promoBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/clientOrders\/\$\(incoming\(\)\.lastOrderId\)\)/
  );
  assert.match(
    promoBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/clientOrders\/\$\(incoming\(\)\.lastOrderId\)\)\.data\.createdAt == request\.time/
  );

  const ordersBlock = extractMatchBlock(rulesText, 'match /clientOrders/{orderId}');
  assert.match(
    ordersBlock,
    /\(incoming\(\)\.unitPrice \* incoming\(\)\.quantity\) \+ 0\.01 >= get\(\/databases\/\$\(database\)\/documents\/promoCodes\/\$\(incoming\(\)\.promoCode\)\)\.data\.minOrderAmount/
  );

  const walletsBlock = extractMatchBlock(rulesText, 'match /clientWallets/{walletId}');
  assert.match(
    walletsBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/clientOrders\/\$\(incoming\(\)\.lastTxId\)\)/
  );
  assert.match(
    walletsBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/clientLedger\/\$\(incoming\(\)\.lastTxId\)\)/
  );

  const ledgerBlock = extractMatchBlock(rulesText, 'match /clientLedger/{txId}');
  assert.match(
    ledgerBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/clientOrders\/\$\(txId\)\)/
  );
  assert.match(
    ledgerBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/clientWallets\/\$\(request\.auth\.uid \+ '_' \+ incoming\(\)\.currency\)\)\.data\.lastTxId == txId/
  );

  const clientsBlock = extractMatchBlock(rulesText, 'match /clients/{uid}');
  assert.match(
    clientsBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/clientLedger\/\$\(incoming\(\)\.lastLoyaltyTxId\)\)/
  );
  assert.match(
    clientsBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/clientWallets\/\$\(uid \+ '_' \+ incoming\(\)\.lastLoyaltyCurrency\)\)\.data\.lastTxId == incoming\(\)\.lastLoyaltyTxId/
  );
});

test('referral bonus notification verifies sponsor UID matches referralCodes ownerUid', () => {
  const notifBlock = extractMatchBlock(rulesText, 'match /clientNotifications/{notifId}');
  assert.match(
    notifBlock,
    /get\(\/databases\/\$\(database\)\/documents\/referralCodes\/\$\(get\(\/databases\/\$\(database\)\/documents\/clients\/\$\(request\.auth\.uid\)\)\.data\.referredByUid\)\)\.data\.ownerUid == incoming\(\)\.ownerUid/
  );
});

test('FirestoreAdminStripeStore caches 7 PERMISSION_DENIED probes without repeated IAM gRPC calls', async () => {
  let getCalls = 0;
  const fakeDb = {
    collection: () => ({
      doc: () => ({
        get: async () => {
          getCalls += 1;
          const err = new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.');
          (err as Error & { code: number }).code = 7;
          throw err;
        },
      }),
    }),
  };

  const store = Object.create(FirestoreAdminStripeStore.prototype) as unknown as {
    db: unknown;
    permDeniedCachedUntilMs: number;
    probeHealth: () => Promise<{ ok: boolean; permissionDenied: boolean; error: string | null }>;
  };
  store.db = fakeDb;
  store.permDeniedCachedUntilMs = 0;

  const first = await store.probeHealth();
  assert.equal(first.ok, false);
  assert.equal(first.permissionDenied, true);
  assert.equal(getCalls, 1);

  const second = await store.probeHealth();
  assert.equal(second.ok, false);
  assert.equal(second.permissionDenied, true);
  assert.equal(getCalls, 1);
});
