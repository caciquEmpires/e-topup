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

interface CompactQrPayloadV2 {
  v: 2;
  r: string;
  b: string;
  p: string;
  f: number | null;
  c: string;
  g: string;
  k: string;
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
  const cleaned = b64url.trim().replace(/\s+/g, '');
  const b64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function resolvePublicQrOrigin(rawOrigin?: string): string {
  const candidate =
    rawOrigin ??
    (typeof window !== 'undefined' ? window.location.origin : 'https://etopup.app');
  // Map AI Studio private dev-preview origin (ais-dev-*) to public shared preview origin (ais-pre-*)
  // so customers scanning QR codes from external phones do not hit dev-sandbox auth rejections.
  return candidate.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-');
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
  origin?: string
): string {
  const payload = buildWalletQrPayload(form);
  const compact: CompactQrPayloadV2 = {
    v: 2,
    r: payload.receiptNumber,
    b: payload.brand,
    p: payload.productName,
    f: payload.faceValue,
    c: payload.currency,
    g: payload.region,
    k: payload.giftCardCode,
  };
  const encoded = toBase64Url(JSON.stringify(compact));
  // Le jeton est placé dans le fragment (#) : il n'est jamais envoyé au serveur, aux journaux
  // d'accès ni dans l'en-tête Referer. Les anciens QR (?wallet_claim=) restent lisibles.
  return `${resolvePublicQrOrigin(origin)}/#wallet_claim=${encoded}`;
}

export function decodeWalletQrString(rawText: string): WalletQrPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    let jsonCandidate = trimmed;

    // Handle full URL containing ?wallet_claim=... or raw token
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes('wallet_claim=')) {
      const urlObj = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(`https://etopup.local/?${trimmed.replace(/^[?#]/, '')}`);
      const token =
        urlObj.searchParams.get('wallet_claim') ??
        new URLSearchParams(urlObj.hash.replace(/^#/, '')).get('wallet_claim');
      if (!token) return null;
      jsonCandidate = fromBase64Url(token);
    } else if (!trimmed.startsWith('{')) {
      jsonCandidate = fromBase64Url(trimmed);
    }

    const parsed = JSON.parse(jsonCandidate) as Partial<WalletQrPayload> &
      Partial<CompactQrPayloadV2>;
    if (!parsed || typeof parsed !== 'object') return null;

    if (parsed.v === 2 || typeof parsed.p === 'string' || typeof parsed.b === 'string') {
      const brand = typeof parsed.b === 'string' ? parsed.b : parsed.brand;
      const productName = typeof parsed.p === 'string' ? parsed.p : parsed.productName;
      const receiptNumber =
        typeof parsed.r === 'string' ? parsed.r : parsed.receiptNumber;
      if (!brand && !productName && !receiptNumber) return null;

      const faceRaw = parsed.f !== undefined ? parsed.f : parsed.faceValue;
      return {
        v: 1,
        receiptNumber: String(receiptNumber ?? `ETP-WALLET-${Date.now()}`),
        brand: String(brand ?? 'Carte cadeau'),
        productName: String(productName ?? 'Produit numérique'),
        faceValue:
          typeof faceRaw === 'number' && Number.isFinite(faceRaw) ? faceRaw : null,
        currency: String(parsed.c ?? parsed.currency ?? 'USD'),
        region: String(parsed.g ?? parsed.region ?? 'US'),
        giftCardCode: String(parsed.k ?? parsed.giftCardCode ?? ''),
      };
    }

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
