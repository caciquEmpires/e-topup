// No HTTP listener. The local test transport links the Express parsers in memory.
import './loopback-only.cjs';
import './http-memory.cjs';
import assert from 'node:assert/strict';
import {fixture} from './campaign-fixture.ts';
import {couponCheckout} from './coupon-checkout.mjs';

const f=await fixture();
try {
  const quote=await (await f.send()).json();
  assert.equal(quote.stage,'simulated');
  const {rows,buy}=await couponCheckout(f.store.get(f.sale).promo,quote);
  const {orderId}=await buy('demo');
  const replay=await buy('demo');
  const order=rows.get('clientOrders/'+orderId);
  const ledger=rows.get('clientLedger/'+orderId);
  assert.equal(replay.alreadyExists,true);
  assert.equal(order.totalAmount,quote.totalMinor/100);
  assert.equal(ledger.amount,order.totalAmount);
  assert.equal(rows.get('promoCodes/'+quote.coupon).usedCount,1);
  console.log(JSON.stringify({mode:'fixture',coupon:order.promoCode,currency:order.saleCurrency,
    discount:order.discountAmount,total:order.totalAmount,balance:ledger.balanceAfter,
    fulfillment:order.fulfillmentStatus,uses:1,replay:replay.alreadyExists}));
} finally {f.close();}
