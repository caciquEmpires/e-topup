import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

test('A4 pins reviewed rules and checks bound guards, replay and sponsorship',()=>{
  const rules=readFileSync('firestore.a4.rules','utf8');
  assert.equal(createHash('sha256').update(rules).digest('hex'),
    '3dc4bdd9e2849283e7b0b963ce8059bfbe311c3e4646b09263ae121bbc780e82');
  const flat=rules.replace(/\s+/g,' ');
  for(const guard of [
    'allow update: if stripeUpdate(incoming(), existing());',
    'function stripeUpdate(next, prev) { return isValidId(txId) && isAdmin() && next.ownerUid == prev.ownerUid',
    'next.updatedAt == request.time ? isValidStripeTransaction(next) : false;',
    'allow create: if orderCreate(incoming());',
    "isAdmin() && next.paymentMethod == 'STRIPE' && next.paymentStatus == 'PAYE'",
    '!exists(/databases/$(database)/documents/clientOrders/$(next.lastOrderId))',
    '&& cachedcouponUpdate(next, prev)',
    'let row = getAfter(/databases/$(database)/documents/clientOrders/$(next.lastOrderId)).data;',
    '&& row.createdAt == request.time;',
    '&& couponTerms(next)',
    'let promo = get(/databases/$(database)/documents/promoCodes/$(next.promoCode)).data;',
    '(next.unitPrice * next.quantity) + 0.01 >= promo.minOrderAmount',
    '!exists(/databases/$(database)/documents/clientOrders/$(next.lastTxId))',
    '!exists(/databases/$(database)/documents/clientLedger/$(next.lastTxId))',
    '!exists(/databases/$(database)/documents/clientOrders/$(txId))',
    "getAfter(/databases/$(database)/documents/clientWallets/$(request.auth.uid + '_' + next.currency)).data.lastTxId == txId",
    '!exists(/databases/$(database)/documents/clientLedger/$(next.lastLoyaltyTxId))',
    "getAfter(/databases/$(database)/documents/clientWallets/$(uid + '_' + next.lastLoyaltyCurrency)).data.lastTxId == next.lastLoyaltyTxId",
    'get(/databases/$(database)/documents/referralCodes/$(get(/databases/$(database)/documents/clients/$(request.auth.uid)).data.referredByUid)).data.ownerUid == next.ownerUid'
  ])assert.ok(flat.includes(guard),guard);
});
