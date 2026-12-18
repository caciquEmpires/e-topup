import type Stripe from 'stripe';
import type {Response} from 'express';
import type {StripeCheckoutStore} from './stripeRestStore.ts';
import {issueCheckoutReturn} from './checkoutReturn.ts';

// Return false only when the scoped read confirmed that there is no transaction.
export async function resumeCheckout(params: {
  store: StripeCheckoutStore;
  stripe: Stripe;
  res: Response;
  token: string;
  secret: string;
  mode: 'live' | 'test';
  flow: 'wallet_topup' | 'client_product';
  metadata: Record<string, string>;
  quote: {totalChargeUsdCents:number};
}): Promise<boolean> {
  const {store, stripe, res, token, secret, mode, flow, metadata:m, quote} = params;
  const conflict = () => {
    res.status(409).json({error:'Cette référence est déjà utilisée. Vérifiez le paiement avant de continuer.'});
    return true;
  };
  try {
    const tx = await store.findCheckoutTransaction(m.etpTxId, m.etpUid, token);
    if (!tx) return false;
    if (tx.id !== m.etpTxId || tx.ownerUid !== m.etpUid || tx.internalRef !== m.etpRef ||
        tx.isGuest || tx.flow !== flow || tx.stripeMode !== mode || tx.livemode !== (mode === 'live') ||
        !tx.stripeSessionId || !['EN_ATTENTE_VERIF','EN_ATTENTE_PAIEMENT'].includes(tx.status) ||
        tx.walletCredited || tx.hexzTriggered || tx.stripePaymentStatus === 'paid' ||
        tx.requestedCurrency !== m.etpCur || tx.requestedAmount !== Number(m.etpReqAmt) ||
        tx.paymentMethodChoice !== m.etpMethod || tx.totalChargeUsd !== Number(m.etpTotUsd) ||
        tx.usdReferenceAmount !== Number(m.etpUsdRef) || tx.estimatedFeeUsd !== Number(m.etpEstFee)) {
      return conflict();
    }
    if (flow === 'client_product' && (
        tx.catalogItemId !== m.etpCatId || tx.quantity !== Number(m.etpQty) ||
        tx.unitPrice !== Number(m.etpUnitP) || (tx.hexzProductId ?? '') !== m.etpHexzId ||
        (tx.promoCode ?? '') !== (m.etpPromo ?? '') || (tx.discountAmount ?? 0) !== Number(m.etpDisc ?? 0) ||
        (tx.targetPayloadJson ?? '') !== (m.etpTarget ?? '') || (tx.giftMessage ?? '') !== (m.etpGiftMsg ?? '')
    )) return conflict();

    const session = await stripe.checkout.sessions.retrieve(tx.stripeSessionId);
    const fields = ['etpTxId','etpUid','etpMode','etpFlow','etpRef','etpCur','etpReqAmt','etpTotUsd',
      'etpUsdRef','etpEstFee','etpMethod','etpCatId','etpQty','etpUnitP','etpHexzId','etpPromo',
      'etpDisc','etpTarget','etpGiftMsg'];
    if (session.id !== tx.stripeSessionId || session.livemode !== tx.livemode ||
        session.client_reference_id !== tx.internalRef || session.status !== 'open' ||
        session.payment_status !== 'unpaid' || !session.url || session.currency !== 'usd' ||
        session.amount_total !== quote.totalChargeUsdCents ||
        fields.some(key => (session.metadata?.[key] ?? '') !== (m[key] ?? ''))) return conflict();

    issueCheckoutReturn(res, secret, mode, session.id, tx.internalRef, flow);
    res.json({txId:tx.id, internalRef:tx.internalRef, sessionId:session.id, url:session.url, quote,
      ...(flow === 'wallet_topup' ? {depositId:tx.id} : {})});
    return true;
  } catch {
    res.status(503).json({error:'Impossible de confirmer la session existante. Vérifiez le paiement avant de continuer.'});
    return true;
  }
}
