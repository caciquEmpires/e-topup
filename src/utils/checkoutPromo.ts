import type { PromoCode } from '../types/client.ts';

// Validate before uppercasing. Stripping punctuation or expanding Unicode
// characters could otherwise select a different coupon.
export function checkoutPromoCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  const code = value.trim();
  return /^[a-zA-Z0-9_-]{2,40}$/.test(code) ? code.toUpperCase() : '';
}

// No display defaults or type coercion on a payment path. Eligibility,
// expiration and price are evaluated separately at the time of the quote.
export function readCheckoutPromo(id: string, data?: Record<string, unknown>): PromoCode | null {
  if (!data || !id || checkoutPromoCode(id) !== id || data.code !== id || data.active !== true) return null;
  const { discountType, discountValue, currency, minOrderAmount, usedCount, maxUses, expiresAtIso = '' } = data;
  if ((discountType !== 'fixed' && discountType !== 'percent') ||
      typeof discountValue !== 'number' || !Number.isFinite(discountValue) || discountValue <= 0 ||
      (currency !== 'ALL' && currency !== 'USD' && currency !== 'DOP' && currency !== 'HTG') ||
      typeof minOrderAmount !== 'number' || !Number.isFinite(minOrderAmount) || minOrderAmount < 0 ||
      typeof maxUses !== 'number' || !Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 1000000 ||
      typeof usedCount !== 'number' || !Number.isSafeInteger(usedCount) || usedCount < 0 || usedCount >= maxUses ||
      typeof expiresAtIso !== 'string' || expiresAtIso.length > 64) return null;
  return { id, code: id, active: true, discountType, discountValue, currency, minOrderAmount,
    maxUses, usedCount, expiresAtIso };
}
