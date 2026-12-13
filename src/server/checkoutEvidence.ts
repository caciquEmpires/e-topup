import type Stripe from 'stripe';
import type {PublicCatalogItem, StripeTransaction, TargetSchemaField} from '../types/client.ts';
import {StripeTopupValidationError} from '../utils/stripeTopup.ts';

type TargetSpec = Pick<PublicCatalogItem, 'targetSchema' | 'targetFields' | 'requiresTarget'>;

function invalidTarget(): never {
  throw new StripeTopupValidationError('Informations du destinataire invalides ou trop longues.',400,'invalid_target_payload');
}

// Match the form's required fields and the 400-character order document limit.
export function checkoutTarget(raw: unknown, item: TargetSpec) {
  const fields: Pick<TargetSchemaField,'key'|'minLength'|'maxLength'|'type'|'options'>[] =
    item.targetSchema?.length ? item.targetSchema :
    item.requiresTarget ? (item.targetFields?.length ? item.targetFields : ['player_id'])
      .map(key => ({key, type:'text' as const})) : [];
  const input = raw ?? {};
  if (typeof input !== 'object' || Array.isArray(input)) invalidTarget();
  const targetPayload: Record<string,string> = {};
  for (const field of fields) {
    const key = field.key;
    if (!key || key.length > 48 || key.trim() !== key || key in targetPayload) invalidTarget();
    const value = Object.hasOwn(input,key) ? (input as Record<string,unknown>)[key] : undefined;
    if (typeof value !== 'string' || !value.trim()) {
      throw new StripeTopupValidationError('Veuillez renseigner le destinataire du produit.',400,'missing_target_payload');
    }
    const clean = value.trim();
    if (clean.length > 160 || clean.length < (field.minLength ?? 0) ||
        clean.length > (field.maxLength ?? 160) ||
        (field.type === 'select' && field.options?.length && !field.options.some(o=>o.value===clean))) {
      invalidTarget();
    }
    targetPayload[key] = clean;
  }
  if (Object.keys(input).length !== fields.length) invalidTarget();
  const targetPayloadJson = fields.length ? JSON.stringify(targetPayload) : '';
  if (targetPayloadJson.length > 400) invalidTarget();
  return {targetPayload:fields.length ? targetPayload : undefined, targetPayloadJson};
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
