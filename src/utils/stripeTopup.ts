import type {
  ClientDepositStatus,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  StripeAdminTxStatus,
  StripeCheckoutMethodChoice,
  StripePaymentConfig,
  StripeTransaction,
  StripeTransactionFlow,
  WalletCurrency,
} from '../types/client';
import {
  DEFAULT_FX_RATES,
  getPublicItemPricing,
  roundForCurrency,
  validateAndComputePromo,
  WALLET_CURRENCIES,
} from './clientMath.ts';

export const STRIPE_GATEWAY_METHOD_ID = 'stripe-gateway';

export const DEFAULT_PROVISIONAL_USDC_FEE_PERCENT = 1.5;

export const DEFAULT_STRIPE_PAYMENT_CONFIG: StripePaymentConfig = {
  active: false,
  feePercent: 0,
  feeFixedUsd: 0,
  cryptoFeePercent: DEFAULT_PROVISIONAL_USDC_FEE_PERCENT,
  cryptoFeeFixedUsd: 0,
  enableCryptoUsdc: true,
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
  'cryptoFeePercent',
  'cryptoFeeFixedUsd',
  'feeAmount',
  'clientFeeUsd',
  'estimatedFeeUsd',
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
  'unitPrice',
  'discountAmount',
  'status',
  'ownerUid',
  'livemode',
  'stripeMode',
  'walletCredited',
  'hexzTriggered',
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

export interface StripeResolvedEnvKeys {
  mode: 'test' | 'live';
  rawMode: string;
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  appUrl?: string;
}

export function resolveStripeKeysFromEnv(
  env: Record<string, string | undefined>
): StripeResolvedEnvKeys {
  const rawMode = (env.STRIPE_MODE || 'test').trim().toLowerCase();
  const mode: 'test' | 'live' = rawMode === 'live' ? 'live' : 'test';
  const legacySecret = (env.STRIPE_SECRET_KEY || '').trim();
  const webhookSecret = (env.STRIPE_WEBHOOK_SECRET || '').trim();

  if (mode === 'live') {
    const liveSecret = (env.STRIPE_SECRET_KEY_LIVE || '').trim();
    const secretKey = liveSecret || legacySecret;
    const publishableKey = (env.STRIPE_PUBLISHABLE_KEY_LIVE || '').trim();
    return {
      mode,
      rawMode,
      secretKey,
      publishableKey,
      webhookSecret,
      appUrl: env.APP_URL,
    };
  }

  const testSecret = (env.STRIPE_SECRET_KEY_TEST || '').trim();
  const secretKey = testSecret || legacySecret;
  const publishableKey = (env.STRIPE_PUBLISHABLE_KEY_TEST || '').trim();
  return {
    mode,
    rawMode,
    secretKey,
    publishableKey,
    webhookSecret,
    appUrl: env.APP_URL,
  };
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
  const minUsd = Math.max(
    1,
    Math.min(10000, Math.round(num('minUsd', DEFAULT_STRIPE_PAYMENT_CONFIG.minUsd) * 100) / 100)
  );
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
    cryptoFeePercent: Math.max(
      0,
      Math.min(25, Math.round(num('cryptoFeePercent', DEFAULT_PROVISIONAL_USDC_FEE_PERCENT) * 100) / 100)
    ),
    cryptoFeeFixedUsd: Math.max(
      0,
      Math.min(50, Math.round(num('cryptoFeeFixedUsd', 0) * 100) / 100)
    ),
    enableCryptoUsdc: r.enableCryptoUsdc !== false,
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
    ['cryptoFeePercent', 0, 25],
    ['cryptoFeeFixedUsd', 0, 50],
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
  publishableKey?: string;
  webhookSecret?: string;
}): {
  mode: 'test' | 'live';
  secretConfigured: boolean;
  publishableKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  modeValid: boolean;
  error: string | null;
} {
  const rawMode = (params.stripeModeEnv || 'test').trim().toLowerCase();
  const mode: 'test' | 'live' = rawMode === 'live' ? 'live' : 'test';
  const secretKey = (params.secretKey || '').trim();
  const publishableKey = (params.publishableKey || '').trim();
  const webhookSecret = (params.webhookSecret || '').trim();
  const secretConfigured = secretKey.length > 0;
  const publishableKeyConfigured = publishableKey.length > 0;
  const webhookSecretConfigured = webhookSecret.length > 0;

  if (rawMode !== '' && rawMode !== 'test' && rawMode !== 'live') {
    return {
      mode,
      secretConfigured,
      publishableKeyConfigured,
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
        publishableKeyConfigured,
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
        publishableKeyConfigured,
        webhookSecretConfigured,
        modeValid: false,
        error:
          'STRIPE_MODE=live exige une clé secrète commençant par sk_live_. Clé incompatible détectée.',
      };
    }
  }

  if (publishableKeyConfigured) {
    if (mode === 'test' && !publishableKey.startsWith('pk_test_')) {
      return {
        mode,
        secretConfigured,
        publishableKeyConfigured,
        webhookSecretConfigured,
        modeValid: false,
        error:
          'STRIPE_MODE=test exige une clé publique commençant par pk_test_. Clé incompatible détectée.',
      };
    }
    if (mode === 'live' && !publishableKey.startsWith('pk_live_')) {
      return {
        mode,
        secretConfigured,
        publishableKeyConfigured,
        webhookSecretConfigured,
        modeValid: false,
        error:
          'STRIPE_MODE=live exige une clé publique commençant par pk_live_. Clé incompatible détectée.',
      };
    }
  }

  if (!secretConfigured) {
    return {
      mode,
      secretConfigured,
      publishableKeyConfigured,
      webhookSecretConfigured,
      modeValid: true,
      error:
        mode === 'live'
          ? 'Clé secrète Stripe Live (STRIPE_SECRET_KEY_LIVE) non configurée.'
          : 'Clé secrète Stripe Test (STRIPE_SECRET_KEY_TEST) non configurée.',
    };
  }

  return {
    mode,
    secretConfigured,
    publishableKeyConfigured,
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
      return `Champ non autorisé dans la requête client : ${forbidden}. Les montants, taux et frais sont calculés uniquement par le serveur.`;
    }
  }
  return null;
}

export function convertCurrencyToUsdCents(params: {
  amount: number;
  currency: WalletCurrency;
  dopPerUsd: number;
  htgPerUsd: number;
}): number {
  if (params.currency === 'USD') {
    return Math.round(params.amount * 100);
  }
  if (params.currency === 'DOP') {
    return Math.round((params.amount / params.dopPerUsd) * 100);
  }
  return Math.round((params.amount / params.htgPerUsd) * 100);
}

export function estimateStripeMethodFees(params: {
  usdReferenceCents: number;
  paymentMethodChoice?: StripeCheckoutMethodChoice;
  config?: Partial<StripePaymentConfig> | null;
}): {
  paymentMethodChoice: StripeCheckoutMethodChoice;
  feePercentApplied: number;
  feeFixedUsdApplied: number;
  estimatedFeeCents: number;
  estimatedFeeUsd: number;
  totalChargeUsdCents: number;
  totalChargeUsd: number;
} {
  const cfg = sanitizeStripePaymentConfig(params.config);
  const methodChoice: StripeCheckoutMethodChoice =
    params.paymentMethodChoice === 'crypto' && cfg.enableCryptoUsdc ? 'crypto' : 'card';

  const feePercentApplied = methodChoice === 'crypto' ? cfg.cryptoFeePercent : cfg.feePercent;
  const feeFixedUsdApplied = methodChoice === 'crypto' ? cfg.cryptoFeeFixedUsd : cfg.feeFixedUsd;

  let estimatedFeeCents = 0;
  if (feePercentApplied > 0 || feeFixedUsdApplied > 0) {
    const rawFeeCents =
      Math.round(params.usdReferenceCents * (feePercentApplied / 100)) +
      Math.round(feeFixedUsdApplied * 100);
    const minFeeCents = Math.round(cfg.minFeeUsd * 100);
    const maxFeeCents = Math.round(cfg.maxFeeUsd * 100);
    estimatedFeeCents = Math.max(minFeeCents, rawFeeCents);
    if (maxFeeCents > 0) {
      estimatedFeeCents = Math.min(maxFeeCents, estimatedFeeCents);
    }
  }

  const totalChargeUsdCents = params.usdReferenceCents + estimatedFeeCents;
  return {
    paymentMethodChoice: methodChoice,
    feePercentApplied,
    feeFixedUsdApplied,
    estimatedFeeCents,
    estimatedFeeUsd: estimatedFeeCents / 100,
    totalChargeUsdCents,
    totalChargeUsd: totalChargeUsdCents / 100,
  };
}

export interface StripeTopupQuote {
  requestedCurrency: WalletCurrency;
  requestedCreditAmount: number;
  appliedDopPerUsd: number;
  appliedHtgPerUsd: number;
  usdReferenceCents: number;
  usdReferenceAmount: number;
  paymentMethodChoice: StripeCheckoutMethodChoice;
  clientFeeCents: number;
  clientFeeUsd: number;
  totalChargeUsdCents: number;
  totalChargeUsd: number;
}

export function computeStripeTopupQuote(params: {
  requestedCurrency: WalletCurrency;
  requestedCreditAmount: number;
  paymentMethodChoice?: StripeCheckoutMethodChoice;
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

  const usdReferenceCents = convertCurrencyToUsdCents({
    amount: requestedCreditAmount,
    currency: params.requestedCurrency,
    dopPerUsd,
    htgPerUsd,
  });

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

  const fees = estimateStripeMethodFees({
    usdReferenceCents,
    paymentMethodChoice: params.paymentMethodChoice,
    config: cfg,
  });

  return {
    requestedCurrency: params.requestedCurrency,
    requestedCreditAmount,
    appliedDopPerUsd: dopPerUsd,
    appliedHtgPerUsd: htgPerUsd,
    usdReferenceCents,
    usdReferenceAmount: usdReferenceCents / 100,
    paymentMethodChoice: fees.paymentMethodChoice,
    clientFeeCents: fees.estimatedFeeCents,
    clientFeeUsd: fees.estimatedFeeUsd,
    totalChargeUsdCents: fees.totalChargeUsdCents,
    totalChargeUsd: fees.totalChargeUsd,
  };
}

export interface StripeProductQuote {
  catalogItemId: string;
  brand: string;
  productName: string;
  region: string;
  hexzProductId: string;
  saleCurrency: WalletCurrency;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  promoCode: string;
  discountAmount: number;
  netProductAmount: number;
  appliedDopPerUsd: number;
  appliedHtgPerUsd: number;
  usdReferenceCents: number;
  usdReferenceAmount: number;
  paymentMethodChoice: StripeCheckoutMethodChoice;
  estimatedFeeCents: number;
  estimatedFeeUsd: number;
  totalChargeUsdCents: number;
  totalChargeUsd: number;
}

export function computeStripeProductQuote(params: {
  item: PublicCatalogItem;
  quantity: number;
  saleCurrency: WalletCurrency;
  promo?: PromoCode | null;
  paymentMethodChoice?: StripeCheckoutMethodChoice;
  settings?: Partial<Pick<StoreSettings, 'dopPerUsd' | 'htgPerUsd' | 'activeCurrencies'>> | null;
  config?: Partial<StripePaymentConfig> | null;
}): StripeProductQuote {
  const { item, saleCurrency } = params;
  if (!item || !item.published || item.hexzRemoved || !item.inStock) {
    throw new StripeTopupValidationError(
      'Ce produit n’est plus disponible ou est en rupture de stock.',
      400,
      'product_unavailable'
    );
  }
  if (!WALLET_CURRENCIES.includes(saleCurrency)) {
    throw new StripeTopupValidationError('Devise de vente invalide.', 400, 'invalid_currency');
  }
  if (
    Array.isArray(params.settings?.activeCurrencies) &&
    params.settings.activeCurrencies.length > 0 &&
    !params.settings.activeCurrencies.includes(saleCurrency)
  ) {
    throw new StripeTopupValidationError(
      `La devise ${saleCurrency} est actuellement désactivée.`,
      400,
      'currency_disabled'
    );
  }

  const quantity = params.quantity;
  const minQty = Math.max(1, item.minQuantity || 1);
  const maxQty = Math.min(500, Math.max(minQty, item.maxQuantity || 100));
  if (!Number.isSafeInteger(quantity) || quantity < minQty || quantity > maxQty) {
    throw new StripeTopupValidationError(
      `La quantité doit être comprise entre ${minQty} et ${maxQty}.`,
      400,
      'invalid_quantity'
    );
  }

  const pricing = getPublicItemPricing(item, saleCurrency);
  if (!Number.isFinite(pricing.effectivePrice) || pricing.effectivePrice <= 0) {
    throw new StripeTopupValidationError(
      'Tarif produit invalide pour cette devise.',
      400,
      'invalid_price'
    );
  }

  const subtotal = roundForCurrency(pricing.effectivePrice * quantity, saleCurrency);
  let promoCode = '';
  let discountAmount = 0;
  if (params.promo) {
    const check = validateAndComputePromo(subtotal, params.promo, saleCurrency);
    if (!check.valid || !Number.isFinite(check.discountAmount) || check.discountAmount <= 0) {
      throw new StripeTopupValidationError(
        'Ce code promo n’est pas applicable à cette commande.',
        400,
        'invalid_promo'
      );
    }
    promoCode = params.promo.code;
    discountAmount = check.discountAmount;
  }

  const netProductAmount = Math.max(0, roundForCurrency(subtotal - discountAmount, saleCurrency));
  const { dopPerUsd, htgPerUsd } = resolveFxRatesFromSettings(params.settings);
  const cfg = sanitizeStripePaymentConfig(params.config);

  const usdReferenceCents = convertCurrencyToUsdCents({
    amount: netProductAmount,
    currency: saleCurrency,
    dopPerUsd,
    htgPerUsd,
  });

  // Stripe Checkout requires a minimum charge (typically >= 0.50 USD)
  const minCheckoutCents = Math.max(50, Math.round(Math.min(cfg.minUsd, 0.5) * 100));
  const maxAllowedCents = Math.max(minCheckoutCents, Math.round(cfg.maxUsd * 100));

  if (usdReferenceCents < 50) {
    throw new StripeTopupValidationError(
      'Le montant total minimum pour un paiement Stripe est de 0.50 USD.',
      400,
      'below_stripe_min'
    );
  }
  if (usdReferenceCents > maxAllowedCents) {
    throw new StripeTopupValidationError(
      `Le montant maximum autorisé pour Stripe Checkout est de ${(maxAllowedCents / 100).toFixed(2)} USD.`,
      400,
      'above_max_usd'
    );
  }

  const fees = estimateStripeMethodFees({
    usdReferenceCents,
    paymentMethodChoice: params.paymentMethodChoice,
    config: cfg,
  });

  return {
    catalogItemId: item.id,
    brand: item.brand,
    productName: item.productName,
    region: item.region,
    hexzProductId: item.hexzProductId || '',
    saleCurrency,
    quantity,
    unitPrice: pricing.effectivePrice,
    subtotal,
    promoCode,
    discountAmount,
    netProductAmount,
    appliedDopPerUsd: dopPerUsd,
    appliedHtgPerUsd: htgPerUsd,
    usdReferenceCents,
    usdReferenceAmount: usdReferenceCents / 100,
    paymentMethodChoice: fees.paymentMethodChoice,
    estimatedFeeCents: fees.estimatedFeeCents,
    estimatedFeeUsd: fees.estimatedFeeUsd,
    totalChargeUsdCents: fees.totalChargeUsdCents,
    totalChargeUsd: fees.totalChargeUsd,
  };
}

export function fromStripeMinorUnits(
  amountMinor: number | null | undefined,
  currency: string | null | undefined
): number | null {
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
  paymentMethodUsed: string;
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
    payment_method_details?: {
      type?: string | null;
      card?: { brand?: string | null; last4?: string | null } | null;
      crypto?: { network?: string | null; currency?: string | null } | null;
    } | null;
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
  const piObj =
    session?.payment_intent && typeof session.payment_intent === 'object'
      ? (session.payment_intent as Record<string, unknown>)
      : null;

  const chargeObj =
    params.charge ??
    (piObj && 'latest_charge' in piObj && piObj.latest_charge && typeof piObj.latest_charge === 'object'
      ? (piObj.latest_charge as NonNullable<typeof params.charge>)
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
      : piObj && typeof piObj.id === 'string'
      ? piObj.id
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

  let paymentMethodUsed = '';
  const pmObj =
    piObj && 'payment_method' in piObj && piObj.payment_method && typeof piObj.payment_method === 'object'
      ? (piObj.payment_method as {
          type?: string | null;
          card?: { brand?: string | null; last4?: string | null } | null;
          crypto?: unknown;
        })
      : null;
  const pmDetails = chargeObj?.payment_method_details;
  const rawMethodType = pmDetails?.type || pmObj?.type || '';
  if (rawMethodType === 'card') {
    const brand = pmDetails?.card?.brand || pmObj?.card?.brand;
    const last4 = pmDetails?.card?.last4 || pmObj?.card?.last4;
    paymentMethodUsed = brand && last4 ? `card (${brand.toUpperCase()} •••• ${last4})` : 'card';
  } else if (rawMethodType) {
    paymentMethodUsed = rawMethodType;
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
    paymentMethodUsed,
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

export function buildDeterministicStripeTxId(
  flow: StripeTransactionFlow,
  ownerOrGuestKey: string,
  idempotencyKey?: string
): string {
  const prefix =
    flow === 'wallet_topup' ? 'sttop' : flow === 'client_product' ? 'stprd' : 'stgst';
  const cleanKey = ownerOrGuestKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'usr';
  if (idempotencyKey && /^[a-zA-Z0-9_-]{6,64}$/.test(idempotencyKey.trim())) {
    return `${prefix}-${cleanKey}-${idempotencyKey.trim()}`.slice(0, 120);
  }
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${cleanKey}-${Date.now().toString(36)}-${rand}`.slice(0, 120);
}

export function buildInternalStripeRef(flow: StripeTransactionFlow, txId: string): string {
  const tag = flow === 'wallet_topup' ? 'TOP' : flow === 'client_product' ? 'CMD' : 'INV';
  const tail = txId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase() || '00000000';
  return `ETP-${tag}-${tail}`;
}

export function canCreditRealWalletFromStripeTx(
  tx: Pick<
    StripeTransaction,
    'flow' | 'stripeMode' | 'livemode' | 'stripePaymentStatus' | 'status' | 'walletCredited' | 'ownerUid' | 'isGuest'
  >,
  runtimeMode: 'test' | 'live'
): { allowed: boolean; reason: string | null } {
  if (tx.flow !== 'wallet_topup') {
    return { allowed: false, reason: 'Transaction non destinée au crédit portefeuille.' };
  }
  if (tx.isGuest || !tx.ownerUid || tx.ownerUid === 'guest') {
    return { allowed: false, reason: 'Compte client vérifié requis pour créditer un portefeuille.' };
  }
  if (tx.walletCredited) {
    return { allowed: false, reason: 'Portefeuille déjà crédité pour cette transaction.' };
  }
  if (tx.stripePaymentStatus !== 'paid') {
    return { allowed: false, reason: 'Paiement Stripe non confirmé (payment_status != paid).' };
  }
  if (runtimeMode !== 'live' || tx.stripeMode !== 'live' || tx.livemode !== true) {
    return {
      allowed: false,
      reason:
        'Isolation Test/Live : une transaction Stripe en mode TEST ne peut jamais créditer un solde réel de portefeuille.',
    };
  }
  if (tx.status !== 'VERIFIE_STRIPE') {
    return {
      allowed: false,
      reason: 'La session doit d’abord être vérifiée auprès de l’API Stripe.',
    };
  }
  return { allowed: true, reason: null };
}

export function canTriggerRealHexzOrderFromStripeTx(
  tx: Pick<
    StripeTransaction,
    'flow' | 'stripeMode' | 'livemode' | 'stripePaymentStatus' | 'status' | 'hexzTriggered' | 'hexzProductId'
  >,
  runtimeMode: 'test' | 'live'
): { allowed: boolean; reason: string | null } {
  if (tx.flow !== 'client_product' && tx.flow !== 'guest_product') {
    return { allowed: false, reason: 'Transaction non liée à un achat produit.' };
  }
  if (!tx.hexzProductId) {
    return { allowed: false, reason: 'Aucun produit HEXZ lié à cette commande.' };
  }
  if (tx.hexzTriggered) {
    return { allowed: false, reason: 'Commande HEXZ déjà déclenchée pour cette transaction.' };
  }
  if (tx.stripePaymentStatus !== 'paid') {
    return { allowed: false, reason: 'Paiement Stripe non confirmé (payment_status != paid).' };
  }
  if (runtimeMode !== 'live' || tx.stripeMode !== 'live' || tx.livemode !== true) {
    return {
      allowed: false,
      reason:
        'Isolation Test/Live : une transaction Stripe en mode TEST ne doit jamais déclencher une commande réelle chez HEXZ.',
    };
  }
  if (tx.status !== 'VERIFIE_STRIPE') {
    return {
      allowed: false,
      reason: 'La session doit d’abord être vérifiée auprès de l’API Stripe.',
    };
  }
  return { allowed: true, reason: null };
}

export function evaluateStripeSessionForAdmin(params: {
  session: {
    id: string;
    livemode?: boolean;
    status?: string | null;
    payment_status?: string | null;
    currency?: string | null;
    amount_total?: number | null;
    payment_intent?: unknown;
    presentment_details?: {
      presentment_amount?: number | null;
      presentment_currency?: string | null;
    } | null;
  };
  expectedTotalChargeUsd?: number;
  expectedMode: 'test' | 'live';
}): {
  ok: boolean;
  nextStatus: StripeAdminTxStatus;
  message: string;
  snapshot: StripeSettlementSnapshot;
  stripePaymentStatus: string;
  stripeSessionStatus: string;
  sessionLivemode: boolean;
} {
  const { session, expectedMode } = params;
  const snapshot = extractStripeSettlementSnapshot({ session });
  const stripePaymentStatus = String(session.payment_status || 'unpaid');
  const stripeSessionStatus = String(session.status || 'open');
  const sessionLivemode = Boolean(session.livemode);

  if (sessionLivemode !== (expectedMode === 'live')) {
    return {
      ok: false,
      nextStatus: 'EN_ATTENTE_VERIF',
      message: `Incohérence de mode : session ${sessionLivemode ? 'LIVE' : 'TEST'} alors que le serveur est en mode ${expectedMode.toUpperCase()}.`,
      snapshot,
      stripePaymentStatus,
      stripeSessionStatus,
      sessionLivemode,
    };
  }

  if (stripeSessionStatus === 'expired') {
    return {
      ok: false,
      nextStatus: 'EXPIRE',
      message: 'Session Stripe Checkout expirée.',
      snapshot,
      stripePaymentStatus,
      stripeSessionStatus,
      sessionLivemode,
    };
  }

  if (stripePaymentStatus !== 'paid') {
    return {
      ok: false,
      nextStatus: 'EN_ATTENTE_PAIEMENT',
      message: `Paiement non finalisé sur Stripe (statut : ${stripePaymentStatus}).`,
      snapshot,
      stripePaymentStatus,
      stripeSessionStatus,
      sessionLivemode,
    };
  }

  if (typeof params.expectedTotalChargeUsd === 'number' && params.expectedTotalChargeUsd > 0) {
    const expectedCents = Math.round(params.expectedTotalChargeUsd * 100);
    const actualCents = typeof session.amount_total === 'number' ? session.amount_total : 0;
    const sessionCur = (session.currency || '').trim().toLowerCase();
    if (sessionCur !== 'usd' || Math.abs(actualCents - expectedCents) > 1) {
      return {
        ok: false,
        nextStatus: 'EN_ATTENTE_VERIF',
        message: `Écart montant/devise détecté : attendu ${(expectedCents / 100).toFixed(2)} USD, capturé ${(actualCents / 100).toFixed(2)} ${sessionCur.toUpperCase()}.`,
        snapshot,
        stripePaymentStatus,
        stripeSessionStatus,
        sessionLivemode,
      };
    }
  }

  return {
    ok: true,
    nextStatus: 'VERIFIE_STRIPE',
    message: sessionLivemode
      ? 'Paiement confirmé sur Stripe (LIVE). Prêt pour validation administrative.'
      : 'Paiement confirmé sur Stripe (TEST). Prêt pour validation simulée (aucun crédit réel).',
    snapshot,
    stripePaymentStatus,
    stripeSessionStatus,
    sessionLivemode,
  };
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
