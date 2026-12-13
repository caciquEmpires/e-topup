import type Stripe from 'stripe';
import type {StripeTransaction} from '../types/client.ts';
import {StripeTopupValidationError} from '../utils/stripeTopup.ts';

import {TargetError, validateTarget} from '../utils/checkoutTarget.ts';

export function checkoutTarget(...args: Parameters<typeof validateTarget>) {
  try {
    return validateTarget(...args);
  } catch (error) {
    if (error instanceof TargetError) throw new StripeTopupValidationError(error.message,400,error.code);
    throw error;
  }
}

export function validStoredTarget(raw?: string) {
  if (!raw) return true;
  if (raw.length > 400) return false;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const targetFields = Object.keys(data);
    if (!targetFields.length) return false;
    const result = checkoutTarget(data, {requiresTarget:true, targetSchema:[], targetFields});
    return result.targetPayloadJson === raw;
  } catch {
    return false;
  }
}

function sameNumber(raw: string | undefined, expected: number | undefined) {
  return typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw) &&
    Number.isFinite(expected) && Number(raw) === expected;
}

// Compare the server-issued checkout details before granting a verified status.
// Missing evidence must never be replaced by a default amount or currency here.
export function matchesCheckoutEvidence(tx: StripeTransaction, session: Stripe.Checkout.Session) {
  const m = session.metadata;
  if (!m || m.etpTxId !== tx.id || m.etpMode !== tx.stripeMode || m.etpFlow !== tx.flow ||
      m.etpRef !== tx.internalRef || session.client_reference_id !== tx.internalRef ||
      !m.etpUid || m.etpUid !== tx.ownerUid || tx.isGuest !== (tx.flow === 'guest_product') ||
      tx.isGuest !== (tx.ownerUid === 'guest') || m.etpCur !== tx.requestedCurrency ||
      m.etpMethod !== tx.paymentMethodChoice || !sameNumber(m.etpReqAmt,tx.requestedAmount) ||
      !sameNumber(m.etpTotUsd,tx.totalChargeUsd) || !sameNumber(m.etpUsdRef,tx.usdReferenceAmount) ||
      !sameNumber(m.etpEstFee,tx.estimatedFeeUsd)) return false;
  if (tx.flow === 'wallet_topup') return true;
  return !!tx.catalogItemId && m.etpCatId === tx.catalogItemId &&
    (m.etpHexzId ?? '') === (tx.hexzProductId ?? '') &&
    Number.isSafeInteger(tx.quantity) && (tx.quantity ?? 0) > 0 && (tx.quantity ?? 0) <= 500 &&
    sameNumber(m.etpQty,tx.quantity) && sameNumber(m.etpUnitP,tx.unitPrice) &&
    (m.etpPromo ?? '') === (tx.promoCode ?? '') && sameNumber(m.etpDisc ?? '0',tx.discountAmount ?? 0) &&
    (m.etpTarget ?? '') === (tx.targetPayloadJson ?? '') && validStoredTarget(m.etpTarget) &&
    (m.etpGiftMsg ?? '') === (tx.giftMessage ?? '') &&
    (!tx.isGuest || m.etpCustEmail === tx.customerEmail);
}
