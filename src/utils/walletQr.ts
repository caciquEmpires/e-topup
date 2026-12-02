import type { GiftCardOrderForm } from '../types/receipt';
import { parseOptionalNumber } from './orderMath';

export interface WalletQrPayload {
  v: 1;
  receiptNumber: string;
  brand: string;
  productName: string;
  faceValue: number | null;
  currency: string;
  region: string;
  giftCardCode: string;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildWalletQrPayload(form: GiftCardOrderForm): WalletQrPayload {
  return {
    v: 1,
    receiptNumber: form.receiptNumber.trim(),
    brand: form.brand.trim(),
    productName: form.productName.trim(),
    faceValue: parseOptionalNumber(form.faceValue),
    currency: form.currency.trim() || 'USD',
    region: form.region.trim() || 'US',
    giftCardCode: form.receiptOptions.showGiftCardCode ? form.giftCardCode.trim() : '',
  };
}

export function encodeWalletQrUrl(
  form: GiftCardOrderForm,
  origin = typeof window !== 'undefined' ? window.location.origin : 'https://etopup.app'
): string {
  const payload = buildWalletQrPayload(form);
  const encoded = toBase64Url(JSON.stringify(payload));
  return `${origin}/?wallet_claim=${encoded}`;
}

export function decodeWalletQrString(rawText: string): WalletQrPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    let jsonCandidate = trimmed;

    // Handle full URL containing ?wallet_claim=...
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes('wallet_claim=')) {
      const urlObj = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(`https://etopup.local/?${trimmed.replace(/^\?/, '')}`);
      const token = urlObj.searchParams.get('wallet_claim');
      if (!token) return null;
      jsonCandidate = fromBase64Url(token);
    }

    const parsed = JSON.parse(jsonCandidate) as Partial<WalletQrPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.brand && !parsed.productName && !parsed.receiptNumber) return null;

    return {
      v: 1,
      receiptNumber: String(parsed.receiptNumber ?? `ETP-WALLET-${Date.now()}`),
      brand: String(parsed.brand ?? 'Carte cadeau'),
      productName: String(parsed.productName ?? 'Produit numérique'),
      faceValue:
        typeof parsed.faceValue === 'number' && Number.isFinite(parsed.faceValue)
          ? parsed.faceValue
          : null,
      currency: String(parsed.currency ?? 'USD'),
      region: String(parsed.region ?? 'US'),
      giftCardCode: String(parsed.giftCardCode ?? ''),
    };
  } catch {
    return null;
  }
}
