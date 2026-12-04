import type {
  AppLanguage,
  ClientLedgerEntry,
  ClientOrder,
  DepositMethod,
  PricingRegionRule,
  PricingRoundingMode,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  TargetSchemaField,
  WalletCurrency,
} from '../types/client';
import { roundMoney } from './orderMath.ts';

export const WALLET_CURRENCIES: readonly WalletCurrency[] = ['HTG', 'DOP', 'USD'] as const;

export function roundForCurrency(amount: number, currency: WalletCurrency): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'USD') {
    return Math.round(amount * 100) / 100;
  }
  return Math.round(amount * 100) / 100;
}

export function formatCurrencyAmount(
  amount: number | null | undefined,
  currency: WalletCurrency,
  lang: AppLanguage = 'fr'
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  const decimals = currency === 'USD' ? 2 : Number.isInteger(amount) ? 0 : 2;
  const locale = lang === 'es' ? 'es-ES' : 'fr-FR';
  return `${amount.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${currency}`;
}

export function computeDepositBreakdown(
  grossAmount: number,
  method: Pick<DepositMethod, 'feePercent' | 'feeFixed' | 'currency'>
): {
  grossAmount: number;
  feeAmount: number;
  netCreditAmount: number;
} {
  const safeGross = Math.max(0, roundMoney(grossAmount));
  const percentFee = safeGross * (Math.max(0, method.feePercent) / 100);
  const feeAmount = roundMoney(percentFee + Math.max(0, method.feeFixed));
  const netCreditAmount = Math.max(0, roundMoney(safeGross - feeAmount));
  return {
    grossAmount: safeGross,
    feeAmount,
    netCreditAmount,
  };
}

export function getPublicItemPricing(
  item: PublicCatalogItem,
  currency: WalletCurrency
): {
  regularPrice: number;
  effectivePrice: number;
  hasPromo: boolean;
} {
  if (currency === 'USD') {
    const hasPromo =
      item.isPromo &&
      item.promoPriceUsd !== null &&
      item.promoPriceUsd >= 0 &&
      item.promoPriceUsd < item.priceUsd;
    return {
      regularPrice: item.priceUsd,
      effectivePrice: hasPromo ? (item.promoPriceUsd as number) : item.priceUsd,
      hasPromo,
    };
  }
  if (currency === 'DOP') {
    const hasPromo =
      item.isPromo &&
      item.promoPriceDop !== null &&
      item.promoPriceDop >= 0 &&
      item.promoPriceDop < item.priceDop;
    return {
      regularPrice: item.priceDop,
      effectivePrice: hasPromo ? (item.promoPriceDop as number) : item.priceDop,
      hasPromo,
    };
  }
  const hasPromo =
    item.isPromo &&
    item.promoPriceHtg !== null &&
    item.promoPriceHtg >= 0 &&
    item.promoPriceHtg < item.priceHtg;
  return {
    regularPrice: item.priceHtg,
    effectivePrice: hasPromo ? (item.promoPriceHtg as number) : item.priceHtg,
    hasPromo,
  };
}

export type RetailPricingConfig = Partial<
  Pick<
    StoreSettings,
    | 'dopPerUsd'
    | 'htgPerUsd'
    | 'pricingPercentMargin'
    | 'pricingFixedMarginUsd'
    | 'pricingRoundingMode'
    | 'pricingRegionRules'
  >
>;

export function roundUsdByMode(rawUsd: number, mode: PricingRoundingMode): number {
  const safe = Math.max(0.01, rawUsd);
  if (mode === 'integer') {
    return Math.ceil(safe);
  }
  if (mode === 'point_99') {
    const rounded = Math.ceil(safe + 0.01) - 0.01;
    return Math.round(Math.max(0.99, rounded) * 100) / 100;
  }
  if (mode === 'none') {
    return Math.round(safe * 100) / 100;
  }
  // default 'half_dollar' matches existing PVU half-dollar ceiling
  return Math.ceil(safe * 2) / 2;
}

export function resolveMarginForRegion(
  region: string | undefined,
  settings?: RetailPricingConfig
): { percentMargin: number; fixedMarginUsd: number } {
  const basePercent =
    typeof settings?.pricingPercentMargin === 'number' &&
    Number.isFinite(settings.pricingPercentMargin) &&
    settings.pricingPercentMargin >= 0
      ? settings.pricingPercentMargin
      : 11;
  const baseFixed =
    typeof settings?.pricingFixedMarginUsd === 'number' &&
    Number.isFinite(settings.pricingFixedMarginUsd) &&
    settings.pricingFixedMarginUsd >= 0
      ? settings.pricingFixedMarginUsd
      : 0;

  if (!region || !Array.isArray(settings?.pricingRegionRules) || settings.pricingRegionRules.length === 0) {
    return { percentMargin: basePercent, fixedMarginUsd: baseFixed };
  }

  const normalizedRegion = region.trim().toUpperCase();
  const matched = settings.pricingRegionRules.find((rule) => {
    const ruleRegion = rule.region.trim().toUpperCase();
    return (
      ruleRegion.length > 0 &&
      (normalizedRegion === ruleRegion ||
        normalizedRegion.startsWith(`${ruleRegion} `) ||
        normalizedRegion.startsWith(`${ruleRegion}(`))
    );
  });

  if (!matched) {
    return { percentMargin: basePercent, fixedMarginUsd: baseFixed };
  }

  return {
    percentMargin:
      Number.isFinite(matched.percentMargin) && matched.percentMargin >= 0
        ? matched.percentMargin
        : basePercent,
    fixedMarginUsd:
      Number.isFinite(matched.fixedMarginUsd) && matched.fixedMarginUsd >= 0
        ? matched.fixedMarginUsd
        : baseFixed,
  };
}

export function computeRetailPricesFromUsdCost(
  supplierUsd: number | null,
  fallbackSellingUsd?: number | null,
  settings?: RetailPricingConfig,
  region?: string
): {
  priceUsd: number;
  priceDop: number;
  priceHtg: number;
} {
  const dopRate = settings?.dopPerUsd && settings.dopPerUsd > 0 ? settings.dopPerUsd : 68;
  const htgRate = settings?.htgPerUsd && settings.htgPerUsd > 0 ? settings.htgPerUsd : 148.99;
  const roundingMode: PricingRoundingMode = settings?.pricingRoundingMode ?? 'half_dollar';

  if (supplierUsd !== null && Number.isFinite(supplierUsd) && supplierUsd > 0) {
    const { percentMargin, fixedMarginUsd } = resolveMarginForRegion(region, settings);
    const rawUsd = supplierUsd * (1 + percentMargin / 100) + fixedMarginUsd;
    const priceUsd = roundUsdByMode(rawUsd, roundingMode);
    return {
      priceUsd,
      priceDop: Math.round(priceUsd * dopRate),
      priceHtg: Math.ceil((priceUsd * htgRate) / 10) * 10,
    };
  }

  const baseUsd =
    fallbackSellingUsd && Number.isFinite(fallbackSellingUsd) && fallbackSellingUsd > 0
      ? roundMoney(fallbackSellingUsd)
      : 5;

  return {
    priceUsd: baseUsd,
    priceDop: Math.round(baseUsd * dopRate),
    priceHtg: Math.ceil((baseUsd * htgRate) / 10) * 10,
  };
}

export function parsePricingRegionRulesJson(raw: unknown): PricingRegionRule[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const rules: PricingRegionRule[] = [];
    for (const item of parsed.slice(0, 30)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const region = typeof obj.region === 'string' ? obj.region.trim().slice(0, 40) : '';
      const percentMargin = Number(obj.percentMargin);
      const fixedMarginUsd = Number(obj.fixedMarginUsd ?? 0);
      if (!region || !Number.isFinite(percentMargin) || percentMargin < 0) continue;
      rules.push({
        region,
        percentMargin: Math.min(300, Math.round(percentMargin * 100) / 100),
        fixedMarginUsd:
          Number.isFinite(fixedMarginUsd) && fixedMarginUsd >= 0
            ? Math.min(500, Math.round(fixedMarginUsd * 100) / 100)
            : 0,
      });
    }
    return rules;
  } catch {
    return [];
  }
}

export function serializePricingRegionRules(rules: PricingRegionRule[]): string {
  const clean = rules
    .filter((r) => r.region.trim().length > 0 && Number.isFinite(r.percentMargin) && r.percentMargin >= 0)
    .slice(0, 30)
    .map((r) => ({
      region: r.region.trim().slice(0, 40),
      percentMargin: Math.min(300, Math.round(r.percentMargin * 100) / 100),
      fixedMarginUsd: Math.max(0, Math.min(500, Math.round((r.fixedMarginUsd || 0) * 100) / 100)),
    }));
  const json = JSON.stringify(clean);
  return json.length <= 4000 ? json : '[]';
}

export function parseTargetSchemaJson(raw: unknown): TargetSchemaField[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const fields: TargetSchemaField[] = [];
    for (const entry of parsed.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const f = entry as Record<string, unknown>;
      const key = typeof f.key === 'string' ? f.key.trim() : '';
      if (!key) continue;
      const options = Array.isArray(f.options)
        ? f.options
            .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
            .map((o) => ({
              value: String(o.value ?? '').trim(),
              label: String(o.label ?? o.value ?? '').trim(),
            }))
            .filter((o) => o.value.length > 0)
        : undefined;
      fields.push({
        key,
        label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : key,
        type: f.type === 'select' ? 'select' : 'text',
        format: typeof f.format === 'string' ? f.format : undefined,
        minLength: typeof f.minLength === 'number' ? f.minLength : undefined,
        maxLength: typeof f.maxLength === 'number' ? f.maxLength : undefined,
        options,
      });
    }
    return fields;
  } catch {
    return [];
  }
}

export function serializeTargetSchema(schema: TargetSchemaField[]): string {
  if (!Array.isArray(schema) || schema.length === 0) return '';
  const compact = schema.slice(0, 8).map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    ...(f.format ? { format: f.format } : {}),
    ...(typeof f.minLength === 'number' ? { minLength: f.minLength } : {}),
    ...(typeof f.maxLength === 'number' ? { maxLength: f.maxLength } : {}),
    ...(Array.isArray(f.options) && f.options.length > 0 ? { options: f.options.slice(0, 40) } : {}),
  }));
  const json = JSON.stringify(compact);
  return json.length <= 2500 ? json : JSON.stringify(compact.map(({ options, ...rest }) => rest)).slice(0, 2500);
}

export function validateAndComputePromo(
  subtotal: number,
  promo: PromoCode | null,
  currency: WalletCurrency,
  now = new Date()
): {
  valid: boolean;
  reason?: 'inactive' | 'expired' | 'exhausted' | 'currency' | 'min_amount';
  discountAmount: number;
} {
  if (!promo || !promo.active) {
    return { valid: false, reason: 'inactive', discountAmount: 0 };
  }
  if (promo.expiresAtIso) {
    const exp = Date.parse(promo.expiresAtIso);
    if (Number.isFinite(exp) && exp < now.getTime()) {
      return { valid: false, reason: 'expired', discountAmount: 0 };
    }
  }
  if (promo.usedCount >= promo.maxUses) {
    return { valid: false, reason: 'exhausted', discountAmount: 0 };
  }
  if (promo.currency !== 'ALL' && promo.currency !== currency) {
    return { valid: false, reason: 'currency', discountAmount: 0 };
  }
  if (subtotal < promo.minOrderAmount) {
    return { valid: false, reason: 'min_amount', discountAmount: 0 };
  }

  const rawDiscount =
    promo.discountType === 'percent'
      ? subtotal * (Math.min(80, Math.max(0, promo.discountValue)) / 100)
      : Math.max(0, promo.discountValue);

  // Un code promo ne peut jamais rendre la commande gratuite : le portefeuille doit être débité
  // d'au moins 0,01 USD (ou 1 DOP/HTG), sinon les règles Firestore refusent l'achat et une carte
  // cadeau serait livrée à perte.
  const minPayable = currency === 'USD' ? 0.01 : 1;
  const maxDiscount = Math.max(0, roundMoney(subtotal - minPayable));
  const discountAmount = Math.min(maxDiscount, roundMoney(rawDiscount));
  return { valid: true, discountAmount };
}

export function computeLoyaltyPointsEarned(
  totalAmount: number,
  currency: WalletCurrency,
  settings: Pick<StoreSettings, 'dopPerUsd' | 'htgPerUsd' | 'loyaltyEarnPerUsd'>
): number {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || settings.loyaltyEarnPerUsd <= 0) {
    return 0;
  }
  const usdEquivalent =
    currency === 'USD'
      ? totalAmount
      : currency === 'DOP'
      ? totalAmount / Math.max(1, settings.dopPerUsd)
      : totalAmount / Math.max(1, settings.htgPerUsd);

  return Math.min(5000, Math.max(0, Math.floor(usdEquivalent * settings.loyaltyEarnPerUsd)));
}

export function computeLoyaltyConversionCredit(
  pointsToRedeem: number,
  currency: WalletCurrency,
  settings: Pick<
    StoreSettings,
    'loyaltyRedeemPtsPerUsd' | 'loyaltyRedeemPtsPerDop' | 'loyaltyRedeemPtsPerHtg'
  >
): number {
  if (!Number.isInteger(pointsToRedeem) || pointsToRedeem < 100) return 0;
  const ptsPerUnit =
    currency === 'USD'
      ? settings.loyaltyRedeemPtsPerUsd
      : currency === 'DOP'
      ? settings.loyaltyRedeemPtsPerDop
      : settings.loyaltyRedeemPtsPerHtg;

  if (!Number.isFinite(ptsPerUnit) || ptsPerUnit <= 0) return 0;
  return roundMoney(pointsToRedeem / ptsPerUnit);
}

export function generateReferralCode(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const prefix = clean.slice(0, 4) || 'ETP0';
  const suffix = clean.slice(-4) || '2026';
  return `ETP-${prefix}${suffix}`.slice(0, 16);
}

export async function hashSecurityPin(pin: string, uid: string): Promise<string> {
  const normalized = pin.trim();
  const input = new TextEncoder().encode(`etopup-pin-v1:${uid}:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const bytes = Array.from(new Uint8Array(digest));
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildClientSupportWhatsappUrl(
  whatsappNumber: string,
  order: Pick<
    ClientOrder,
    'receiptNumber' | 'productName' | 'totalAmount' | 'saleCurrency' | 'fulfillmentStatus'
  > | null,
  lang: AppLanguage
): string | null {
  const digits = whatsappNumber.replace(/[^0-9]/g, '');
  if (!digits) return null;

  let text = '';
  if (order) {
    text =
      lang === 'es'
        ? `Hola soporte E-TOPUP, necesito ayuda con mi pedido ${order.receiptNumber} (${order.productName} - ${order.totalAmount} ${order.saleCurrency}, estado: ${order.fulfillmentStatus}).`
        : `Bonjour support E-TOPUP, j'ai besoin d'aide pour ma commande ${order.receiptNumber} (${order.productName} - ${order.totalAmount} ${order.saleCurrency}, statut : ${order.fulfillmentStatus}).`;
  } else {
    text =
      lang === 'es'
        ? 'Hola soporte E-TOPUP, necesito asistencia con mi cuenta.'
        : "Bonjour support E-TOPUP, j'ai besoin d'assistance avec mon compte.";
  }

  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function ledgerEntriesToCsv(
  entries: ClientLedgerEntry[],
  lang: AppLanguage
): string {
  const headers =
    lang === 'es'
      ? ['Fecha', 'Tipo', 'Dirección', 'Moneda', 'Monto', 'Saldo Antes', 'Saldo Después', 'Referencia', 'Descripción']
      : ['Date', 'Type', 'Sens', 'Devise', 'Montant', 'Solde Avant', 'Solde Après', 'Référence', 'Description'];

  const escapeCsv = (v: unknown): string => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = entries.map((e) => [
    e.createdAtIso,
    e.type,
    e.direction,
    e.currency,
    e.amount,
    e.balanceBefore,
    e.balanceAfter,
    e.reference,
    lang === 'es' ? e.descriptionEs : e.descriptionFr,
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join(
    '\n'
  );
}

export function getDeviceSessionMetadata(): {
  sessionId: string;
  deviceLabel: string;
  browserLabel: string;
  platformLabel: string;
  isPwa: boolean;
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      sessionId: 'sess-default',
      deviceLabel: 'Serveur / Navigateur',
      browserLabel: 'Web',
      platformLabel: 'Linux',
      isPwa: false,
    };
  }

  let sessionId = '';
  try {
    sessionId = localStorage.getItem('etopup_device_session_id') || '';
    if (!sessionId) {
      sessionId = `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('etopup_device_session_id', sessionId);
    }
  } catch {
    sessionId = `sess-${Date.now().toString(36)}`;
  }

  const ua = navigator.userAgent || '';
  const platformLabel = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/i.test(ua)
    ? 'iOS'
    : /mac os/i.test(ua)
    ? 'macOS'
    : /windows/i.test(ua)
    ? 'Windows'
    : 'Web OS';

  const browserLabel = /edg/i.test(ua)
    ? 'Edge'
    : /chrome|crios/i.test(ua)
    ? 'Chrome'
    : /safari/i.test(ua)
    ? 'Safari'
    : /firefox|fxios/i.test(ua)
    ? 'Firefox'
    : 'Navigateur';

  const isMobile = /android|iphone|ipad|ipod/i.test(ua);
  const deviceLabel = `${platformLabel} · ${isMobile ? 'Mobile/Tablette' : 'Ordinateur'}`;
  const isPwa =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;

  return {
    sessionId: sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    deviceLabel,
    browserLabel,
    platformLabel,
    isPwa,
  };
}
