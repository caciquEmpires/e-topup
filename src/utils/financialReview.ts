import type { ClientOrder, ClientDeposit } from '../types/client';

type RecordData = Record<string, unknown>;

export function assertRefundReview(order: ClientOrder, current: RecordData | undefined, updatedAt: string) {
  if (!current || order.paymentStatus !== 'PAYE' || order.refundStatus !== 'DEMANDE' ||
      !order.ownerUid || !order.receiptNumber?.trim() || !order.updatedAtIso || updatedAt !== order.updatedAtIso ||
      current.paymentStatus !== order.paymentStatus || current.refundStatus !== order.refundStatus ||
      current.paymentMethod !== order.paymentMethod || current.ownerUid !== order.ownerUid ||
      current.saleCurrency !== order.saleCurrency || current.totalAmount !== order.totalAmount ||
      current.receiptNumber !== order.receiptNumber || current.fulfillmentStatus !== order.fulfillmentStatus ||
      (current.refundReason ?? '') !== order.refundReason) {
    throw Error('Remboursement bloqué. Actualisez la commande et vérifiez la demande.');
  }
}

function cents(value: unknown): number {
  if (typeof value !== 'number' || value < 0) throw Error('Montant invalide.');
  const result = Math.round(value * 100);
  if (!Number.isSafeInteger(result) || result / 100 !== value) throw Error('Montant invalide.');
  return result;
}

// The historical checkout stores the original PURCHASE at clientLedger/{orderId}.
export function refundBalance(order: ClientOrder, debit: RecordData | undefined, balance: unknown): number {
  if (!debit || debit.ownerUid !== order.ownerUid || debit.currency !== order.saleCurrency ||
      debit.type !== 'PURCHASE' || debit.direction !== 'DEBIT' || debit.reference !== order.receiptNumber ||
      debit.amount !== order.totalAmount || !(order.totalAmount > 0) ||
      cents(debit.balanceBefore) - cents(debit.balanceAfter) !== cents(order.totalAmount)) {
    throw Error('Remboursement bloqué. Vérifiez le débit d’origine.');
  }
  return creditBalance(balance, order.totalAmount);
}

export function creditBalance(balance: unknown, credit: number): number {
  if (!(credit > 0)) throw Error('Montant invalide.');
  const total = cents(balance) + cents(credit);
  const next = total / 100;
  if (cents(next) !== total) throw Error('Montant invalide.');
  return next;
}

export function sameManualDeposit(deposit: ClientDeposit, current: RecordData, updatedAt: string): boolean {
  return !!updatedAt && updatedAt === deposit.updatedAtIso &&
    deposit.status === 'EN_ATTENTE' && (deposit.kind ?? 'manual') === 'manual' &&
    (current.kind === undefined || current.kind === 'manual') &&
    (current.note ?? '') === (deposit.note ?? '') &&
    (['ownerUid', 'currency', 'methodId', 'methodName', 'paymentRef', 'senderName',
      'grossAmount', 'feeAmount', 'netCreditAmount'] as const).every(key => current[key] === deposit[key]);
}

// Compare the operator's open order with the transaction snapshot, including
// delivery evidence that may have arrived while the form was open.
export function assertManualFulfillmentReview(order: ClientOrder, current: RecordData | undefined, updatedAt: string) {
  const codes = current?.deliveredCodes ?? [];
  const reviewed = order.deliveredCodes ?? [];
  if (!current || !updatedAt || updatedAt !== order.updatedAtIso ||
      !order.ownerUid || !order.receiptNumber || order.paymentStatus !== 'PAYE' ||
      !['AUCUN', 'REJETE'].includes(order.refundStatus) ||
      !(['ownerUid', 'receiptNumber', 'catalogItemId', 'quantity', 'paymentStatus', 'paymentMethod',
        'saleCurrency', 'totalAmount', 'refundStatus', 'fulfillmentStatus'] as const)
        .every(key => current[key] === order[key]) ||
      !(['hexzProductId', 'hexzOrderId', 'hexzReferenceCode', 'targetPayloadJson', 'giftCardCode',
        'fulfillmentError', 'refundReason'] as const).every(key => (current[key] ?? '') === (order[key] ?? '')) ||
      !Array.isArray(codes) || codes.length !== reviewed.length ||
      codes.some((code, index) => typeof code !== 'string' || code !== reviewed[index])) {
    throw Error('Livraison bloquée. Actualisez la commande et vérifiez le paiement et le remboursement.');
  }
}
