import {computeLoyaltyConversionCredit,MIN_LOYALTY_REDEEM_POINTS} from '../../src/utils/clientMath.ts';
import {assertRefundReview,creditBalance,refundBalance,sameManualDeposit} from '../../src/utils/financialReview.ts';
import {assertManualDepositPendingForTransition, STRIPE_GATEWAY_METHOD_ID} from '../../src/utils/stripeTopup.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// Exercise the actual transaction callbacks without loading the browser Firebase app.
const source = readFileSync(new URL('../../src/services/clientFirestore.ts', import.meta.url), 'utf8');
export function fixture() {
  const writes=[];
  const reviewed='2026-12-01T12:00:00.000Z';
  const order = { updatedAtIso:reviewed, fulfillmentStatus:'ECHEC', refundReason:'demo', id: 'order1', paymentStatus: 'PAYE', refundStatus: 'DEMANDE', paymentMethod: 'WALLET',
    ownerUid: 'demo', saleCurrency: 'USD', totalAmount: 7, receiptNumber: 'R1' };
  const rows = new Map([
    ['clientLedger/order1',{type:'PURCHASE',direction:'DEBIT',amount:7,currency:'USD',ownerUid:'demo',
      reference:'R1',balanceBefore:17,balanceAfter:10}],
    ['clientOrders/order1', { ...order, updatedAt:reviewed }], ['clients/demo', { uid:'demo', accountStatus:'ACTIF', loyaltyPointsUsd: 100 }],
    ['clientWallets/demo_USD', { ownerUid: 'demo', currency: 'USD', balance: 10 }]
  ]);
  let version = 0;
  async function runTransaction(_, callback) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const start = version;
      const draft = structuredClone(rows);
      const staged=[];
      await callback({
        get: async key => ({ exists: () => draft.has(key), data: () => draft.get(key) }),
        update(key, values) { staged.push({key,values,merge:true}); assert.ok(draft.has(key)); Object.assign(draft.get(key), values); },
        set(key, values) {
          if (key.startsWith('clientLedger/') && draft.has(key)) throw Error('Immutable ledger');
          staged.push({key,values,merge:false});
          draft.set(key, values);
        }
      });
      if (version !== start) continue;
      writes.push(...staged);
      version++;
      for (const [k, v] of draft) rows.set(k, v);
      return;
    }
    throw Error('Conflict');
  }
  const deps = { assertRefundReview,creditBalance,refundBalance,sameManualDeposit,tsToIso:x=>x, assertManualDepositPendingForTransition, STRIPE_GATEWAY_METHOD_ID, clamp:x=>x, db: {}, doc: (_, collection, id) => collection + '/' + id, runTransaction,
    sanitizeId: x => x, roundForCurrency: x => x, serverTimestamp: () => 1, WALLET_CURRENCIES: ['USD','HTG','DOP'],
    handleFirestoreError: e => { throw e; }, OperationType: { WRITE: 1 },
    computeLoyaltyConversionCredit, MIN_LOYALTY_REDEEM_POINTS };
  function load(name) {
    const start = source.indexOf('export async function ' + name + '(');
    assert.ok(start >= 0);
    const fn = source.slice(start + 7, source.indexOf('\n}\n', start) + 2);
    return Function(...Object.keys(deps), 'return (' + stripTypeScriptTypes(fn) + ')')(...Object.values(deps));
  }
  return { writes, rows, order, decline:load('rejectClientDepositAdmin'), reject:load('rejectClientRefundAtomic'), approve:load('approveClientDepositAtomic'), refund: load('approveClientRefundAtomic'), convert: load('convertLoyaltyPointsAtomic') };
}
