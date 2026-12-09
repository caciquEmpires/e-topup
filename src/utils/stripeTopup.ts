import type {
  ClientDepositStatus,
  StoreSettings,
  StripePaymentConfig,
  WalletCurrency,
} from '../types/client';
import { DEFAULT_FX_RATES, roundForCurrency, WALLET_CURRENCIES } from './clientMath.ts';

export const STRIPE_GATEWAY_METHOD_ID = 'stripe-gateway';

export const DEFAULT_STRIPE_PAYMENT_CONFIG: StripePaymentConfig = {
  active: false,
  feePercent: 0,
  feeFixedUsd: 0,
  minUsd: 5,
  maxUsd: 1000,
  minFeeUsd: 0,
  maxFeeUsd: 250,
  adaptivePricingEnabled: true,
};

export const DISALLOWED_CLIENT_TOPUP_OVERRIDE_FIELDS = [
  'feePercent',
  'feeFixed',
  'feeFixedUsd',
  'feeAmount',
  'clientFeeUsd',
  'dopPerUsd',
  'htgPerUsd',
  'appliedDopPerUsd',
  'appliedHtgPerUsd',
  'usdReferenceAmount',
  'usdAmount',
  'totalChargeUsd',
  'totalAmount',
  'grossAmount',
  'netCreditAmount',
  'status',
  'ownerUid',
] as const;

const ZERO_DECIMAL_CURRENCIES = new Set([
  'bif',
  'clp',
  'djf',
  'gnf',
  'jpy',
  'kmf',
  'krw',
  'mga',
  'pyg',
  'rwf',
  'ugx',
  'vnd',
  'vuv',
  'xaf',
  'xof',
  'xpf',
]);

export class StripeTopupValidationError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'invalid_request') {
    super(message);
    this.name = 'StripeTopupValidationError';
    this.status = status;
    this.code = code;
  }
}

export function resolveFxRatesFromSettings(
  settings?: Partial<Pick<StoreSettings, 'dopPerUsd' | 'htgPerUsd'>> | null
): { dopPerUsd: number; htgPerUsd: number } {
  const dopPerUsd =
    typeof settings?.dopPerUsd === 'number' &&
    Number.isFinite(settings.dopPerUsd) &&
    settings.dopPerUsd > 0
      ? settings.dopPerUsd
      : DEFAULT_FX_RATES.dopPerUsd;
  const htgPerUsd =
    typeof settings?.htgPerUsd === 'number' &&
    Number.isFinite(settings.htgPerUsd) &&
    settings.htgPerUsd > 0
      ? settings.htgPerUsd
      : DEFAULT_FX_RATES.htgPerUsd;
  return { dopPerUsd, htgPerUsd };
}

export function sanitizeStripePaymentConfig(
  raw?: Partial<StripePaymentConfig> | Record<string, unknown> | null
): StripePaymentConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STRIPE_PAYMENT_CONFIG };
  }
  const r = raw as Record<string, unknown>;
  const num = (key: string, fallback: number): number => {
    const v = Number(r[key]);
    return Number.isFinite(v) ? v : fallback;
  };
  const minUsd = Math.max(1, Math.min(10000, Math.round(num('minUsd', DEFAULT_STRIPE_PAYMENT_CONFIG.minUsd) * 100) / 100));
  const maxUsd = Math.max(
    minUsd,
    Math.min(50000, Math.round(num('maxUsd', DEFAULT_STRIPE_PAYMENT_CONFIG.maxUsd) * 100) / 100)
  );
  const minFeeUsd = Math.max(
    0,
    Math.min(500, Math.round(num('minFeeUsd', DEFAULT_STRIPE_PAYMENT_CONFIG.minFeeUsd) * 100) / 100)
  );
  const maxFeeUsd = Math.max(
    minFeeUsd,
    Math.min(5000, Math.round(num('maxFeeUsd', DEFAULT_STRIPE_PAYMENT_CONFIG.maxFeeUsd) * 100) / 100)
  );

  return {
    active: r.active === true,
    feePercent: Math.max(0, Math.min(25, Math.round(num('feePercent', 0) * 100) / 100)),
    feeFixedUsd: Math.max(0, Math.min(50, Math.round(num('feeFixedUsd', 0) * 100) / 100)),
    minUsd,
    maxUsd,
    minFeeUsd,
    maxFeeUsd,
    adaptivePricingEnabled: r.adaptivePricingEnabled !== false,
    updatedAtIso: typeof r.updatedAtIso === 'string' ? r.updatedAtIso : undefined,
  };
}

export function validateAdminStripeConfigUpdate(
  raw: unknown
): { ok: true; config: StripePaymentConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Charge utile de configuration Stripe invalide.' };
  }
  const r = raw as Record<string, unknown>;
  const fields: Array<[string, number, number]> = [
    ['feePercent', 0, 25],
    ['feeFixedUsd', 0, 50],
    ['minUsd', 1, 10000],
    ['maxUsd', 1, 50000],
    ['minFeeUsd', 0, 500],
    ['maxFeeUsd', 0, 5000],
  ];

  for (const [key, min, max] of fields) {
    if (r[key] !== undefined) {
      const val = Number(r[key]);
      if (!Number.isFinite(val) || val < min || val > max) {
        return {
          ok: false,
          error: `Le paramètre ${key} doit être compris entre ${min} et ${max}.`,
        };
      }
    }
  }

  const normalized = sanitizeStripePaymentConfig(r);
  if (Number(r.maxUsd ?? normalized.maxUsd) < normalized.minUsd) {
    return { ok: false, error: 'Le montant maximum USD doit être supérieur ou égal au minimum.' };
  }
  if (Number(r.maxFeeUsd ?? normalized.maxFeeUsd) < normalized.minFeeUsd) {
    return { ok: false, error: 'Les frais maximum USD doivent être supérieurs ou égaux au minimum.' };
  }
  return { ok: true, config: normalized };
}

export function validateStripeRuntimeMode(params: {
  stripeModeEnv?: string;
  secretKey?: string;
  webhookSecret?: string;
}): {
  mode: 'test' | 'live';
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  modeValid: boolean;
  error: string | null;
} {
  const rawMode = (params.stripeModeEnv || 'test').trim().toLowerCase();
  const mode: 'test' | 'live' = rawMode === 'live' ? 'live' : 'test';
  const secretKey = (params.secretKey || '').trim();
  const webhookSecret = (params.webhookSecret || '').trim();
  const secretConfigured = secretKey.length > 0;
  const webhookSecretConfigured = webhookSecret.length > 0;

  if (rawMode !== '' && rawMode !== 'test' && rawMode !== 'live') {
    return {
      mode,
      secretConfigured,
      webhookSecretConfigured,
      modeValid: false,
      error: 'STRIPE_MODE invalide côté serveur (valeurs autorisées : test ou live).',
    };
  }

  if (secretConfigured) {
    if (mode === 'test' && !secretKey.startsWith('sk_test_')) {
      return {
        mode,
        secretConfigured,
        webhookSecretConfigured,
        modeValid: false,
        error:
          'STRIPE_MODE=test exige une clé secrète commençant par sk_test_. Clé incompatible détectée.',
      };
    }
    if (mode === 'live' && !secretKey.startsWith('sk_live_')) {
      return {
        mode,
        secretConfigured,
        webhookSecretConfigured,
        modeValid: false,
        error:
          'STRIPE_MODE=live exige une clé secrète commençant par sk_live_. Clé incompatible détectée.',
      };
    }
  }

  if (!secretConfigured || !webhookSecretConfigured) {
    return {
      mode,
      secretConfigured,
      webhookSecretConfigured,
      modeValid: true,
      error: !secretConfigured
        ? 'Clé secrète Stripe (STRIPE_SECRET_KEY) non configurée.'
        : 'Secret webhook Stripe (STRIPE_WEBHOOK_SECRET) non configuré.',
    };
  }

  return {
    mode,
    secretConfigured,
    webhookSecretConfigured,
    modeValid: true,
    error: null,
  };
}

export function detectClientTopupTampering(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Corps de requête invalide.';
  }
  const record = body as Record<string, unknown>;
  for (const forbidden of DISALLOWED_CLIENT_TOPUP_OVERRIDE_FIELDS) {
    if (record[forbidden] !== undefined) {
      return `Champ non autorisé dans la requête client : ${forbidden}. Les taux et frais sont calculés uniquement par le serveur.`;
    }
  }
  return null;
}

export interface StripeTopupQuote {
  requestedCurrency: WalletCurrency;
  requestedCreditAmount: number;
  appliedDopPerUsd: number;
  appliedHtgPerUsd: number;
  usdReferenceCents: number;
  usdReferenceAmount: number;
  clientFeeCents: number;
  clientFeeUsd: number;
  totalChargeUsdCents: number;
  totalChargeUsd: number;
}

export function computeStripeTopupQuote(params: {
  requestedCurrency: WalletCurrency;
  requestedCreditAmount: number;
  settings?: Partial<Pick<StoreSettings, 'dopPerUsd' | 'htgPerUsd' | 'activeCurrencies'>> | null;
  config?: Partial<StripePaymentConfig> | null;
}): StripeTopupQuote {
  if (!WALLET_CURRENCIES.includes(params.requestedCurrency)) {
    throw new StripeTopupValidationError('Devise de portefeuille invalide.', 400, 'invalid_currency');
  }

  if (
    Array.isArray(params.settings?.activeCurrencies) &&
    params.settings.activeCurrencies.length > 0 &&
    !params.settings.activeCurrencies.includes(params.requestedCurrency)
  ) {
    throw new StripeTopupValidationError(
      `La devise ${params.requestedCurrency} est actuellement désactivée.`,
      400,
      'currency_disabled'
    );
  }

  if (
    typeof params.requestedCreditAmount !== 'number' ||
    !Number.isFinite(params.requestedCreditAmount) ||
    params.requestedCreditAmount <= 0
  ) {
    throw new StripeTopupValidationError(
      'Le montant à créditer doit être strictement positif.',
      400,
      'invalid_amount'
    );
  }

  const requestedCreditAmount = roundForCurrency(
    params.requestedCreditAmount,
    params.requestedCurrency
  );
  if (requestedCreditAmount <= 0) {
    throw new StripeTopupValidationError('Montant invalide après arrondi.', 400, 'invalid_amount');
  }

  const { dopPerUsd, htgPerUsd } = resolveFxRatesFromSettings(params.settings);
  const cfg = sanitizeStripePaymentConfig(params.config);

  const usdReferenceCents =
    params.requestedCurrency === 'USD'
      ? Math.round(requestedCreditAmount * 100)
      : params.requestedCurrency === 'DOP'
      ? Math.round((requestedCreditAmount / dopPerUsd) * 100)
      : Math.round((requestedCreditAmount / htgPerUsd) * 100);

  const minAllowedCents = Math.max(50, Math.round(cfg.minUsd * 100));
  const maxAllowedCents = Math.max(minAllowedCents, Math.round(cfg.maxUsd * 100));

  if (usdReferenceCents < minAllowedCents) {
    throw new StripeTopupValidationError(
      `Le montant minimum équivalent pour un paiement Stripe est de ${(minAllowedCents / 100).toFixed(2)} USD.`,
      400,
      'below_min_usd'
    );
  }
  if (usdReferenceCents > maxAllowedCents) {
    throw new StripeTopupValidationError(
      `Le montant maximum équivalent pour un paiement Stripe est de ${(maxAllowedCents / 100).toFixed(2)} USD.`,
      400,
      'above_max_usd'
    );
  }

  let clientFeeCents = 0;
  if (cfg.feePercent > 0 || cfg.feeFixedUsd > 0) {
    const rawFeeCents =
      Math.round(usdReferenceCents * (cfg.feePercent / 100)) + Math.round(cfg.feeFixedUsd * 100);
    const minFeeCents = Math.round(cfg.minFeeUsd * 100);
    const maxFeeCents = Math.round(cfg.maxFeeUsd * 100);
    clientFeeCents = Math.max(minFeeCents, rawFeeCents);
    if (maxFeeCents > 0) {
      clientFeeCents = Math.min(maxFeeCents, clientFeeCents);
    }
  }

  const totalChargeUsdCents = usdReferenceCents + clientFeeCents;
  return {
    requestedCurrency: params.requestedCurrency,
    requestedCreditAmount,
    appliedDopPerUsd: dopPerUsd,
    appliedHtgPerUsd: htgPerUsd,
    usdReferenceCents,
    usdReferenceAmount: usdReferenceCents / 100,
    clientFeeCents,
    clientFeeUsd: clientFeeCents / 100,
    totalChargeUsdCents,
    totalChargeUsd: totalChargeUsdCents / 100,
  };
}

export function fromStripeMinorUnits(amountMinor: number | null | undefined, currency: string | null | undefined): number | null {
  if (typeof amountMinor !== 'number' || !Number.isFinite(amountMinor)) return null;
  const cur = (currency || 'usd').trim().toLowerCase();
  if (ZERO_DECIMAL_CURRENCIES.has(cur)) {
    return Math.round(amountMinor);
  }
  return Math.round(amountMinor) / 100;
}

export interface StripeSettlementSnapshot {
  presentmentCurrency: string;
  presentmentAmount: number | null;
  capturedCurrency: string;
  capturedAmount: number | null;
  settlementCurrency: string;
  stripeFeeUsd: number | null;
  conversionFeeUsd: number | null;
  merchantNetUsd: number | null;
  exchangeRate: number | null;
  stripePaymentIntentId: string;
  stripeChargeId: string;
}

export function extractStripeSettlementSnapshot(params: {
  session?: {
    id?: string;
    currency?: string | null;
    amount_total?: number | null;
    payment_intent?: unknown;
    presentment_details?: {
      presentment_amount?: number | null;
      presentment_currency?: string | null;
    } | null;
  } | null;
  charge?: {
    id?: string;
    currency?: string | null;
    amount?: number | null;
    payment_intent?: string | { id?: string } | null;
    balance_transaction?: unknown;
  } | null;
  balanceTransaction?: {
    currency?: string | null;
    amount?: number | null;
    fee?: number | null;
    net?: number | null;
    exchange_rate?: number | null;
    fee_details?: Array<{
      amount?: number;
      currency?: string;
      type?: string;
      description?: string | null;
    }>;
  } | null;
}): StripeSettlementSnapshot {
  const session = params.session ?? null;
  const chargeObj =
    params.charge ??
    (session?.payment_intent &&
    typeof session.payment_intent === 'object' &&
    'latest_charge' in session.payment_intent &&
    (session.payment_intent as Record<string, unknown>).latest_charge &&
    typeof (session.payment_intent as Record<string, unknown>).latest_charge === 'object'
      ? ((session.payment_intent as Record<string, unknown>).latest_charge as {
          id?: string;
          currency?: string | null;
          amount?: number | null;
          payment_intent?: string | { id?: string } | null;
          balance_transaction?: unknown;
        })
      : null);

  const btObj =
    params.balanceTransaction ??
    (chargeObj &&
    chargeObj.balance_transaction &&
    typeof chargeObj.balance_transaction === 'object'
      ? (chargeObj.balance_transaction as NonNullable<typeof params.balanceTransaction>)
      : null);

  const paymentIntentId =
    typeof session?.payment_intent === 'string'
      ? session.payment_intent
      : session?.payment_intent &&
        typeof session.payment_intent === 'object' &&
        typeof (session.payment_intent as { id?: unknown }).id === 'string'
      ? ((session.payment_intent as { id: string }).id)
      : typeof chargeObj?.payment_intent === 'string'
      ? chargeObj.payment_intent
      : chargeObj?.payment_intent &&
        typeof chargeObj.payment_intent === 'object' &&
        typeof chargeObj.payment_intent.id === 'string'
      ? chargeObj.payment_intent.id
      : '';

  const presentmentCurrency = (
    session?.presentment_details?.presentment_currency ||
    session?.currency ||
    chargeObj?.currency ||
    'usd'
  )
    .trim()
    .toUpperCase();
  const presentmentRaw =
    session?.presentment_details?.presentment_amount ??
    session?.amount_total ??
    chargeObj?.amount ??
    null;
  const presentmentAmount = fromStripeMinorUnits(presentmentRaw, presentmentCurrency);

  const capturedCurrency = (chargeObj?.currency || session?.currency || 'usd').trim().toUpperCase();
  const capturedRaw = chargeObj?.amount ?? session?.amount_total ?? null;
  const capturedAmount = fromStripeMinorUnits(capturedRaw, capturedCurrency);

  const settlementCurrency = (btObj?.currency || capturedCurrency || 'USD').trim().toUpperCase();
  const stripeFeeUsd =
    btObj && typeof btObj.fee === 'number'
      ? fromStripeMinorUnits(btObj.fee, settlementCurrency)
      : null;
  const merchantNetUsd =
    btObj && typeof btObj.net === 'number'
      ? fromStripeMinorUnits(btObj.net, settlementCurrency)
      : null;

  let conversionFeeUsd: number | null = null;
  if (btObj && Array.isArray(btObj.fee_details)) {
    const convMinor = btObj.fee_details
      .filter(
        (d) =>
          d?.type === 'currency_conversion_fee' ||
          (typeof d?.description === 'string' && /conversion/i.test(d.description))
      )
      .reduce((acc, d) => acc + (typeof d.amount === 'number' ? d.amount : 0), 0);
    if (convMinor > 0 || btObj.fee_details.length > 0) {
      conversionFeeUsd = fromStripeMinorUnits(convMinor, settlementCurrency);
    }
  }

  return {
    presentmentCurrency,
    presentmentAmount,
    capturedCurrency,
    capturedAmount,
    settlementCurrency,
    stripeFeeUsd,
    conversionFeeUsd,
    merchantNetUsd,
    exchangeRate:
      btObj && typeof btObj.exchange_rate === 'number' && Number.isFinite(btObj.exchange_rate)
        ? btObj.exchange_rate
        : null,
    stripePaymentIntentId: paymentIntentId,
    stripeChargeId: typeof chargeObj?.id === 'string' ? chargeObj.id : '',
  };
}

export function buildDeterministicStripeDepositId(uid: string, idempotencyKey?: string): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'client';
  if (idempotencyKey && /^[a-zA-Z0-9_-]{6,64}$/.test(idempotencyKey.trim())) {
    return `depst-${cleanUid}-${idempotencyKey.trim()}`.slice(0, 120);
  }
  const rand = Math.random().toString(36).slice(2, 8);
  return `depst-${cleanUid}-${Date.now().toString(36)}-${rand}`.slice(0, 120);
}

export function assertManualDepositPendingForTransition(
  currentStatus: ClientDepositStatus | string,
  action: 'approve' | 'reject'
): void {
  if (currentStatus !== 'EN_ATTENTE') {
    throw new Error(
      action === 'approve'
        ? `Ce dépôt ne peut plus être approuvé (statut actuel : ${currentStatus}). Aucun second crédit effectué.`
        : `Ce dépôt ne peut plus être rejeté (statut actuel : ${currentStatus}).`
    );
  }
}
