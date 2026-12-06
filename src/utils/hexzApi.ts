import type { CatalogItem, ScanExtractionResult } from '../types/receipt';
import type {
  ActiveCatalogCategory,
  AdminHexzItem,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
} from '../types/client';
import { computeRetailPricesFromUsdCost } from './clientMath.ts';
import { computePvuForCurrency, parseOptionalNumber } from './orderMath.ts';

export type HexzSection = 'gift_card' | 'pin' | 'pass' | 'recharge' | 'evo';
export type HexzFailurePolicy = 'retry' | 'refund';

export const TOPUP_GAME_SECTIONS = ['recharge', 'evo', 'pass', 'pin'] as const;

export function classifyHexzSection(rawSection: string | null | undefined): {
  category: ActiveCatalogCategory;
  sectionNormalized: string;
  isKnown: boolean;
} {
  const sec = (rawSection ?? '').trim().toLowerCase();
  if (sec === 'gift_card') {
    return { category: 'gift_cards', sectionNormalized: 'gift_card', isKnown: true };
  }
  if ((TOPUP_GAME_SECTIONS as readonly string[]).includes(sec)) {
    return { category: 'topup_game', sectionNormalized: sec, isKnown: true };
  }
  return {
    category: 'gift_cards',
    sectionNormalized: sec || 'gift_card',
    isKnown: false,
  };
}

export interface HexzTargetFieldSchema {
  key: string;
  label: string;
  type: 'text' | 'select';
  format?: string;
  minLength?: number;
  maxLength?: number;
  options?: Array<{ value: string; label: string }>;
}

export interface HexzRegionStockInfo {
  productId: string;
  availableStock: number | null;
  inStock: boolean;
}

export interface HexzCatalogProduct {
  productId: string;
  sku: string;
  name: string;
  familyId: string;
  familyName: string;
  region: string;
  section: string;
  type: string;
  priceString: string;
  priceNumber: number | null;
  currency: string;
  requiresTarget: boolean;
  targetFields: string[];
  targetSchema: HexzTargetFieldSchema[];
  acceptsGiftMessage: boolean;
  minQuantity: number;
  maxQuantity: number;
  inStock: boolean;
  availableStock: number | null;
  stockByRegion: Record<string, HexzRegionStockInfo> | null;
  status: string;
  logoUrl: string | null;
  updatedAt: string | null;
  priceUpdatedAt: string | null;
}

export interface HexzPlatformSummary {
  familyId: string;
  familyName: string;
  logoUrl: string | null;
  regions: string[];
  sections: string[];
  optionCount: number;
  minPriceNumber: number | null;
  minPriceString: string | null;
  currency: string;
}

export interface HexzStatusPayload {
  configured: boolean;
  connected: boolean;
  sandbox: boolean;
  availableBalance: string | null;
  heldBalance: string | null;
  totalBalance: string | null;
  currency: string;
  error?: string;
}

export interface HexzOrderActionRequired {
  reason: string;
  message: string | null;
  deliveredQuantity: number;
  requestedQuantity: number;
  remainingQuantity: number;
  retryPending: boolean;
}

export interface HexzOrderLine {
  id: string;
  productId: string;
  productName: string;
  region: string;
  stockRegion: string | null;
  quantity: number;
  deliveredQuantity: number;
  remainingQuantity: number;
  deliveredCount: number;
  unitPrice: number | null;
  totalPrice: number | null;
  status: string;
  playerName: string | null;
  giftMessage: string | null;
  waitingForStock: boolean;
  queued: boolean;
  queuePosition: number | null;
  codes: string[];
  failureMessage: string | null;
}

export interface HexzOrderDetail {
  id: string;
  referenceCode: string;
  status: string;
  sandbox: boolean;
  totalAmount: number | null;
  currency: string;
  createdAt: string | null;
  completedAt: string | null;
  origin: string | null;
  note: string | null;
  onFailure: HexzFailurePolicy | null;
  delayed: boolean;
  waitingForStock: boolean;
  queued: boolean;
  statusReasonMessage: string | null;
  actionRequired: HexzOrderActionRequired | null;
  items: HexzOrderLine[];
  codes: string[];
  codesPermissionMissing?: boolean;
}

export interface HexzCreateOrderRequest {
  catalogItemId: string;
  quantity: number;
  idempotencyKey: string;
  targetPayload?: Record<string, string>;
  giftMessage?: string;
  onFailure?: HexzFailurePolicy;
  note?: string;
}

export interface HexzPlayerValidationResult {
  success: boolean;
  status: 'valid' | 'invalid' | 'unverified';
  reason: string | null;
  productId: string;
  playerName: string | null;
  playerRegion: string | null;
  expectedRegions: string[];
  retryAfter: number | null;
  regionProductId: string | null;
  regionProductRegion: string | null;
  regionInStock: boolean | null;
  regionAvailableStock: number | null;
}

export interface HexzLikesOptions {
  available: boolean;
  pricePer100: string;
  pricePer100Number: number | null;
  currency: string;
  minQuantity: number;
  maxQuantity: number;
  step: number;
  dailyEstimate: { min: number; max: number } | null;
  regions: Array<{ code: string; name: string }>;
}

export interface HexzLikesOrder {
  id: string;
  referenceCode: string;
  status: string;
  sandbox: boolean;
  playerId: string;
  region: string;
  quantity: number;
  deliveredQuantity: number;
  remainingQuantity: number;
  progressPercent: number;
  pricePer100: string | null;
  totalAmount: number | null;
  chargedAmount: number | null;
  refundedAmount: number | null;
  currency: string;
  waiting: string | null;
  nextAttemptAt: string | null;
  createdAt: string | null;
  failureCode: string | null;
}

const REGION_DISPLAY_MAP: Record<string, string> = {
  US: 'US (Estados Unidos)',
  USA: 'US (Estados Unidos)',
  BR: 'Brasil',
  MX: 'México',
  TR: 'Turquía',
  GB: 'Reino Unido',
  UK: 'Reino Unido',
  EU: 'Europa',
  GLOBAL: 'Global',
  SUR: 'SUR (LATAM)',
};

export function formatHexzRegionLabel(rawRegion: string | null | undefined): string {
  const cleaned = (rawRegion ?? '').trim();
  if (!cleaned) return 'US (Estados Unidos)';
  const upper = cleaned.toUpperCase();
  return REGION_DISPLAY_MAP[upper] ?? cleaned;
}

export function inferBrandFromHexzProduct(
  familyName: string | null | undefined,
  productName: string | null | undefined
): string {
  const combined = `${familyName ?? ''} ${productName ?? ''}`.trim();
  if (/disney/i.test(combined)) return 'Disney+';
  if (/netflix/i.test(combined)) return 'Netflix';
  if (/amazon/i.test(combined)) return 'Amazon';
  if (/itunes|apple/i.test(combined)) return 'Apple';
  if (/google\s*play/i.test(combined)) return 'Google Play';
  if (/xbox/i.test(combined)) return 'Xbox';
  if (/playstation|psn/i.test(combined)) return 'PlayStation';
  if (/steam/i.test(combined)) return 'Steam';
  if (/free\s*fire/i.test(combined)) return 'Free Fire';
  if (/blood\s*strike/i.test(combined)) return 'Blood Strike';
  if (/mobile\s*legends/i.test(combined)) return 'Mobile Legends';
  if (/genshin/i.test(combined)) return 'Genshin Impact';
  if (/pubg/i.test(combined)) return 'PUBG Mobile';
  if (/roblox/i.test(combined)) return 'Roblox';
  if (/minecraft/i.test(combined)) return 'Minecraft';
  if (/spotify/i.test(combined)) return 'Spotify';
  if (/riot|valorant|league\s*of\s*legends/i.test(combined)) return 'Riot Games';
  if (/razer/i.test(combined)) return 'Razer Gold';

  const fam = (familyName ?? '').trim();
  if (fam) return fam;

  const firstWord = (productName ?? '').trim().split(/\s+/)[0];
  return firstWord || 'Autre';
}

export interface HexzProductBadge {
  emoji: string;
  accentClass: string;
}

export function getHexzProductBadge(input: {
  familyId?: string | null;
  familyName?: string | null;
  productName?: string | null;
  section?: string | null;
}): HexzProductBadge {
  const fam = `${input.familyId ?? ''} ${input.familyName ?? ''}`.toLowerCase();
  const prod = `${input.productName ?? ''}`.toLowerCase();
  const combined = `${fam} ${prod}`.trim();
  const sec = (input.section ?? '').toLowerCase();

  // Specific product overrides (e.g. Free Fire Booyah Pass, EVO, Likes, Diamonds)
  if (/like/.test(prod)) {
    return {
      emoji: '❤️',
      accentClass: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
    };
  }
  if (/booyah|pase|passe|membership|vip|mensual|semanal/.test(prod)) {
    return {
      emoji: '🎫',
      accentClass: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
    };
  }
  if (/\bevo\b|caja|box|token/.test(prod) || sec === 'evo') {
    return {
      emoji: '🎁',
      accentClass: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    };
  }
  if (/diamant|diamond|uc\b|cp\b|vp\b|robux|coin|gem|crystal|genesis/.test(prod)) {
    return {
      emoji: '💎',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }

  // Brand & Game family matches
  if (/free\s*fire/.test(combined)) {
    return {
      emoji: '🔥',
      accentClass: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    };
  }
  if (/blood\s*strike|arena\s*breakout|delta\s*force|pubg|call\s*of\s*duty|\bcod\b|farlight|strikers|warzone/.test(combined)) {
    return {
      emoji: '🎯',
      accentClass: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
    };
  }
  if (/valorant|riot|league\s*of\s*legends|wild\s*rift|apex/.test(combined)) {
    return {
      emoji: '⚡',
      accentClass: 'bg-red-500/15 border-red-500/35 text-red-300',
    };
  }
  if (/mobile\s*legends|honor\s*of\s*kings|brawl\s*stars|clash|lords\s*mobile/.test(combined)) {
    return {
      emoji: '⚔️',
      accentClass: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
    };
  }
  if (/genshin|honkai|zenless|wuthering|star\s*rail/.test(combined)) {
    return {
      emoji: '✨',
      accentClass: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
    };
  }
  if (/roblox/.test(combined)) {
    return {
      emoji: '🧱',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }
  if (/minecraft/.test(combined)) {
    return {
      emoji: '⛏️',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/fortnite/.test(combined)) {
    return {
      emoji: '🪂',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }
  if (/fifa|ea\s*sports|fc\s*2|efootball|pes/.test(combined)) {
    return {
      emoji: '⚽',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/8\s*ball|pool|billiard/.test(combined)) {
    return {
      emoji: '🎱',
      accentClass: 'bg-zinc-500/15 border-zinc-500/35 text-zinc-200',
    };
  }
  if (/netflix|disney|hbo|\bmax\b|prime\s*video|paramount|crunchyroll|star\+/.test(combined)) {
    return {
      emoji: '🎬',
      accentClass: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
    };
  }
  if (/youtube/.test(combined)) {
    return {
      emoji: '▶️',
      accentClass: 'bg-red-500/15 border-red-500/35 text-red-300',
    };
  }
  if (/spotify|apple\s*music|deezer|tidal/.test(combined)) {
    return {
      emoji: '🎵',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/apple|itunes|app\s*store/.test(combined)) {
    return {
      emoji: '🍎',
      accentClass: 'bg-zinc-500/15 border-zinc-500/35 text-zinc-200',
    };
  }
  if (/google\s*play/.test(combined)) {
    return {
      emoji: '▶️',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/playstation|\bpsn\b|xbox|nintendo|steam|epic\s*games|ea\s*play|battle\.net/.test(combined)) {
    return {
      emoji: '🎮',
      accentClass: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
    };
  }
  if (/discord/.test(combined)) {
    return {
      emoji: '💬',
      accentClass: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300',
    };
  }
  if (/telegram/.test(combined)) {
    return {
      emoji: '✈️',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }
  if (/tiktok|bigo|tango|likee|imo/.test(combined)) {
    return {
      emoji: '🎶',
      accentClass: 'bg-pink-500/15 border-pink-500/35 text-pink-300',
    };
  }
  if (/amazon|ebay|walmart|shein|uber|airbnb|target|nike/.test(combined)) {
    return {
      emoji: '🛍️',
      accentClass: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    };
  }
  if (/visa|mastercard|paypal|razer|binance|usdt|paysafe|neosurf|skrill|cash\s*app|gcash/.test(combined)) {
    return {
      emoji: '💳',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/vpn|nord|surfshark|antivirus|kaspersky|mcafee/.test(combined)) {
    return {
      emoji: '🛡️',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }
  if (/chatgpt|openai|claude|midjourney|copilot/.test(combined)) {
    return {
      emoji: '🤖',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }
  if (/claro|orange|altice|digicel|natcom|tigo|movistar|telcel|at&t|t-mobile|verizon/.test(combined)) {
    return {
      emoji: '📱',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }

  // Section fallbacks
  if (sec === 'recharge') {
    return {
      emoji: '💎',
      accentClass: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
    };
  }
  if (sec === 'pass') {
    return {
      emoji: '🎫',
      accentClass: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
    };
  }
  if (sec === 'pin') {
    return {
      emoji: '🔑',
      accentClass: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
    };
  }
  if (sec === 'gift_card') {
    return {
      emoji: '💳',
      accentClass: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
    };
  }

  return {
    emoji: '🎮',
    accentClass: 'bg-zinc-800/80 border-zinc-700 text-zinc-200',
  };
}

export function extractFaceValueFromName(productName: string): number | null {
  const name = productName.trim();
  if (!name) return null;

  const prefixMatch = name.match(/(?:US\$|\$|€|£)\s*(\d+(?:[.,]\d+)?)/i);
  if (prefixMatch) {
    return parseOptionalNumber(prefixMatch[1]);
  }

  const suffixMatch = name.match(
    /(\d+(?:[.,]\d+)?)\s*(?:USD|EUR|GBP|CAD|BRL|MXN|TRY|ARS|COP|CLP|PEN|AUD|JPY|INR)\b/i
  );
  if (suffixMatch) {
    return parseOptionalNumber(suffixMatch[1]);
  }

  return null;
}

export function extractFaceCurrencyFromName(
  productName: string,
  fallbackCurrency?: string | null
): string {
  const name = productName.trim();
  const explicitCode = name.match(
    /\b(USD|EUR|GBP|CAD|BRL|MXN|TRY|ARS|COP|CLP|PEN|AUD|JPY|INR|MYR|IDR|PHP|SGD|THB|VND|ZAR|AED|SAR|PLN|CHF|SEK|NOK|DKK)\b/i
  );
  if (explicitCode) {
    return explicitCode[1].toUpperCase();
  }
  if (/€/.test(name)) return 'EUR';
  if (/£/.test(name)) return 'GBP';
  if (/R\$/.test(name)) return 'BRL';
  if (/US\$|\$/.test(name)) return 'USD';
  const cleanFallback = (fallbackCurrency ?? '').trim().toUpperCase();
  return cleanFallback || 'USD';
}

export function normalizeHexzCatalogItems(rawItems: unknown): HexzCatalogProduct[] {
  if (!Array.isArray(rawItems)) return [];
  const normalized: HexzCatalogProduct[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const productId = typeof obj.product_id === 'string' ? obj.product_id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!productId || !name) continue;

    const priceString =
      typeof obj.price === 'string'
        ? obj.price.trim()
        : typeof obj.price === 'number' && Number.isFinite(obj.price)
        ? obj.price.toFixed(4)
        : '';
    const priceNumber = parseOptionalNumber(priceString);

    const targetSchemaRaw = Array.isArray(obj.target_schema) ? obj.target_schema : [];
    const targetSchema: HexzTargetFieldSchema[] = [];
    for (const field of targetSchemaRaw) {
      if (!field || typeof field !== 'object') continue;
      const f = field as Record<string, unknown>;
      const key = typeof f.key === 'string' ? f.key.trim() : '';
      if (!key) continue;
      const options = Array.isArray(f.options)
        ? f.options
            .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
            .map((o) => ({
              value: String(o.value ?? ''),
              label: String(o.label ?? o.value ?? ''),
            }))
            .filter((o) => o.value.length > 0)
        : undefined;

      targetSchema.push({
        key,
        label: typeof f.label === 'string' && f.label.trim() ? f.label.trim() : key,
        type: f.type === 'select' ? 'select' : 'text',
        format: typeof f.format === 'string' ? f.format : undefined,
        minLength: typeof f.min_length === 'number' ? f.min_length : undefined,
        maxLength: typeof f.max_length === 'number' ? f.max_length : undefined,
        options,
      });
    }

    let stockByRegion: Record<string, HexzRegionStockInfo> | null = null;
    if (obj.stock_by_region && typeof obj.stock_by_region === 'object' && !Array.isArray(obj.stock_by_region)) {
      const entries: Record<string, HexzRegionStockInfo> = {};
      for (const [regKey, regVal] of Object.entries(obj.stock_by_region as Record<string, unknown>)) {
        if (!regVal || typeof regVal !== 'object') continue;
        const rv = regVal as Record<string, unknown>;
        entries[regKey] = {
          productId: typeof rv.product_id === 'string' ? rv.product_id : '',
          availableStock:
            typeof rv.available_stock === 'number' && Number.isFinite(rv.available_stock)
              ? rv.available_stock
              : null,
          inStock: rv.in_stock !== false,
        };
      }
      if (Object.keys(entries).length > 0) {
        stockByRegion = entries;
      }
    }

    normalized.push({
      productId,
      sku: typeof obj.sku === 'string' ? obj.sku.trim() : '',
      name,
      familyId: typeof obj.family_id === 'string' ? obj.family_id.trim() : '',
      familyName: typeof obj.family_name === 'string' ? obj.family_name.trim() : '',
      region:
        typeof obj.region === 'string' && obj.region.trim()
          ? obj.region.trim()
          : 'GLOBAL',
      section:
        typeof obj.section === 'string' && obj.section.trim()
          ? obj.section.trim().toLowerCase()
          : 'gift_card',
      type: typeof obj.type === 'string' ? obj.type.trim() : '',
      priceString,
      priceNumber,
      currency:
        typeof obj.currency === 'string' && obj.currency.trim()
          ? obj.currency.trim().toUpperCase()
          : 'USD',
      requiresTarget: Boolean(obj.requires_target),
      targetFields: Array.isArray(obj.target_fields)
        ? obj.target_fields.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : [],
      targetSchema,
      acceptsGiftMessage: Boolean(obj.accepts_gift_message),
      minQuantity:
        typeof obj.min_quantity === 'number' && obj.min_quantity >= 1
          ? Math.round(obj.min_quantity)
          : 1,
      maxQuantity:
        typeof obj.max_quantity === 'number' && obj.max_quantity >= 1
          ? Math.round(obj.max_quantity)
          : 1,
      inStock: obj.in_stock !== false,
      availableStock:
        typeof obj.available_stock === 'number' && Number.isFinite(obj.available_stock)
          ? obj.available_stock
          : null,
      stockByRegion,
      status: typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : 'active',
      logoUrl:
        typeof obj.logo_url === 'string' && obj.logo_url.startsWith('https://')
          ? obj.logo_url
          : null,
      updatedAt: typeof obj.updated_at === 'string' ? obj.updated_at : null,
      priceUpdatedAt: typeof obj.price_updated_at === 'string' ? obj.price_updated_at : null,
    });
  }

  return normalized;
}

export function groupHexzCatalogByPlatform(
  items: HexzCatalogProduct[]
): HexzPlatformSummary[] {
  const map = new Map<
    string,
    {
      familyId: string;
      familyName: string;
      logoUrl: string | null;
      regions: Set<string>;
      sections: Set<string>;
      optionCount: number;
      minPriceNumber: number | null;
      minPriceString: string | null;
      currency: string;
    }
  >();

  for (const item of items) {
    const famId =
      item.familyId ||
      item.familyName.toLowerCase().replace(/[^a-z0-9]+/g, '-') ||
      'other';
    const famName = item.familyName || inferBrandFromHexzProduct(null, item.name);

    let bucket = map.get(famId);
    if (!bucket) {
      bucket = {
        familyId: famId,
        familyName: famName,
        logoUrl: item.logoUrl,
        regions: new Set<string>(),
        sections: new Set<string>(),
        optionCount: 0,
        minPriceNumber: null,
        minPriceString: null,
        currency: item.currency || 'USD',
      };
      map.set(famId, bucket);
    }

    if (!bucket.logoUrl && item.logoUrl) {
      bucket.logoUrl = item.logoUrl;
    }
    if (item.region) bucket.regions.add(item.region);
    if (item.section) bucket.sections.add(item.section);
    bucket.optionCount += 1;

    if (
      item.priceNumber !== null &&
      (bucket.minPriceNumber === null || item.priceNumber < bucket.minPriceNumber)
    ) {
      bucket.minPriceNumber = item.priceNumber;
      bucket.minPriceString = item.priceString || item.priceNumber.toFixed(4);
      bucket.currency = item.currency || bucket.currency;
    }
  }

  return Array.from(map.values()).map((entry) => ({
    familyId: entry.familyId,
    familyName: entry.familyName,
    logoUrl: entry.logoUrl,
    regions: Array.from(entry.regions),
    sections: Array.from(entry.sections),
    optionCount: entry.optionCount,
    minPriceNumber: entry.minPriceNumber,
    minPriceString: entry.minPriceString,
    currency: entry.currency,
  }));
}

export function sanitizeHexzDocId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 110);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

export function buildPlatformBucketKey(
  category: ActiveCatalogCategory,
  hexzFamilyId: string | null | undefined,
  brand: string | null | undefined
): string {
  const famSlug =
    (hexzFamilyId || brand || 'other')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 64) || 'other';
  return sanitizeHexzDocId(`${category}--${famSlug}`, 'plat');
}

export function buildHexzPublicDocId(productId: string): string {
  return `hx-${sanitizeHexzDocId(productId, 'item')}`.slice(0, 120);
}

function areArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function hasPublicCatalogItemChanged(a: PublicCatalogItem, b: PublicCatalogItem): boolean {
  return (
    a.category !== b.category ||
    a.brand !== b.brand ||
    a.productName !== b.productName ||
    a.badgeEmoji !== b.badgeEmoji ||
    a.logoUrl !== b.logoUrl ||
    a.faceValue !== b.faceValue ||
    a.currency !== b.currency ||
    a.faceCurrency !== b.faceCurrency ||
    a.region !== b.region ||
    a.hexzProductId !== b.hexzProductId ||
    a.hexzFamilyId !== b.hexzFamilyId ||
    a.hexzSection !== b.hexzSection ||
    a.hexzType !== b.hexzType ||
    a.priceUsd !== b.priceUsd ||
    a.priceDop !== b.priceDop ||
    a.priceHtg !== b.priceHtg ||
    a.inStock !== b.inStock ||
    a.availableStock !== b.availableStock ||
    a.published !== b.published ||
    a.customPriceOverride !== b.customPriceOverride ||
    a.hexzRemoved !== b.hexzRemoved ||
    a.requiresTarget !== b.requiresTarget ||
    !areArraysEqual(a.targetFields, b.targetFields) ||
    JSON.stringify(a.targetSchema) !== JSON.stringify(b.targetSchema) ||
    a.acceptsGiftMessage !== b.acceptsGiftMessage ||
    a.minQuantity !== b.minQuantity ||
    a.maxQuantity !== b.maxQuantity
  );
}

export interface HexzSyncDiffPlan {
  allPublicItems: PublicCatalogItem[];
  publicUpserts: PublicCatalogItem[];
  publicDeactivations: PublicCatalogItem[];
  adminUpserts: AdminHexzItem[];
  platformUpserts: PublicPlatform[];
  platformDeactivations: PublicPlatform[];
  stats: {
    totalFetched: number;
    topupCount: number;
    giftCardCount: number;
    addedCount: number;
    updatedCount: number;
    deactivatedCount: number;
    skippedCount: number;
    platformCount: number;
    topupPlatformCount: number;
    giftCardPlatformCount: number;
  };
}

export function buildHexzCatalogDiffPlan(params: {
  hexzProducts: HexzCatalogProduct[];
  existingPublicItems: PublicCatalogItem[];
  existingAdminItems: AdminHexzItem[];
  existingPlatforms: PublicPlatform[];
  settings: StoreSettings;
  nowIso?: string;
}): HexzSyncDiffPlan {
  const nowIso = params.nowIso || new Date().toISOString();
  const existingPublicMap = new Map<string, PublicCatalogItem>();
  for (const item of params.existingPublicItems) {
    existingPublicMap.set(item.id, item);
  }
  const existingAdminMap = new Map<string, AdminHexzItem>();
  for (const adm of params.existingAdminItems) {
    existingAdminMap.set(adm.id, adm);
  }

  const seenDocIds = new Set<string>();
  const publicUpserts: PublicCatalogItem[] = [];
  const publicDeactivations: PublicCatalogItem[] = [];
  const adminUpserts: AdminHexzItem[] = [];

  let addedCount = 0;
  let updatedCount = 0;
  let deactivatedCount = 0;
  let skippedCount = 0;

  // Deduplicate incoming HEXZ list by product_id while preserving order
  const dedupedHexz: HexzCatalogProduct[] = [];
  const seenHexzProductIds = new Set<string>();
  for (const hx of params.hexzProducts) {
    if (!hx.productId || seenHexzProductIds.has(hx.productId)) continue;
    seenHexzProductIds.add(hx.productId);
    dedupedHexz.push(hx);
  }

  const nextPublicMap = new Map<string, PublicCatalogItem>(existingPublicMap);

  for (const hx of dedupedHexz) {
    const docId = buildHexzPublicDocId(hx.productId);
    seenDocIds.add(docId);

    const existing = existingPublicMap.get(docId);
    const { category, sectionNormalized } = classifyHexzSection(hx.section);
    const brand =
      (hx.familyName && hx.familyName.trim()) ||
      inferBrandFromHexzProduct(hx.familyName, hx.name);
    const region = formatHexzRegionLabel(hx.region);
    const faceValue = extractFaceValueFromName(hx.name);
    const faceCurrency = extractFaceCurrencyFromName(hx.name, hx.currency);
    const badge = getHexzProductBadge({
      familyId: hx.familyId,
      familyName: brand,
      productName: hx.name,
      section: sectionNormalized,
    });

    const isActiveInHexz = hx.status === 'active' || hx.status === '';
    const hasPrice = hx.priceNumber !== null && Number.isFinite(hx.priceNumber) && hx.priceNumber > 0;

    if (!isActiveInHexz || !hasPrice) {
      if (existing && (existing.published || existing.inStock || !existing.hexzRemoved)) {
        const deactivated: PublicCatalogItem = {
          ...existing,
          inStock: false,
          published: false,
          hexzRemoved: true,
          availableStock: 0,
        };
        publicDeactivations.push(deactivated);
        nextPublicMap.set(docId, deactivated);
        deactivatedCount += 1;
      } else {
        skippedCount += 1;
      }

      adminUpserts.push({
        id: docId,
        publicItemId: docId,
        hexzProductId: hx.productId,
        sku: hx.sku,
        category,
        familyId: hx.familyId || brand.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        familyName: brand,
        productName: hx.name,
        region,
        section: sectionNormalized,
        hexzType: hx.type || sectionNormalized,
        supplierPriceUsd: hx.priceNumber,
        supplierCurrency: hx.currency || 'USD',
        availableStock: hx.availableStock,
        inStock: false,
        hexzStatus: hx.status || 'inactive',
        hexzRemoved: true,
        hexzUpdatedAt: hx.updatedAt || '',
        priceUpdatedAt: hx.priceUpdatedAt || '',
        lastSyncedAtIso: nowIso,
      });
      continue;
    }

    const computed = computeRetailPricesFromUsdCost(
      hx.priceNumber,
      existing?.priceUsd ?? null,
      params.settings,
      region
    );

    const preserveCustom = Boolean(existing?.customPriceOverride);
    const targetFields =
      hx.targetFields.length > 0
        ? hx.targetFields.slice(0, 6)
        : hx.targetSchema.map((f) => f.key).slice(0, 6);

    const minQty = Math.max(1, Math.min(100, hx.minQuantity || 1));
    const maxQty = Math.max(minQty, Math.min(500, hx.maxQuantity || minQty));

    const firstLabel =
      hx.targetSchema[0]?.label ||
      (targetFields[0] === 'player_id' ? 'ID Joueur / UID' : targetFields[0] || '');

    const nextItem: PublicCatalogItem = {
      id: docId,
      category,
      brand: brand.slice(0, 80),
      productName: hx.name.slice(0, 140),
      badgeEmoji: badge.emoji,
      logoUrl: (hx.logoUrl ?? existing?.logoUrl ?? '').slice(0, 400),
      faceValue,
      currency: hx.currency || 'USD',
      faceCurrency,
      region: region.slice(0, 80),
      hexzProductId: hx.productId,
      hexzFamilyId: (hx.familyId || brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 80),
      hexzSection: sectionNormalized.slice(0, 40),
      hexzType: (hx.type || sectionNormalized).slice(0, 40),
      priceUsd: preserveCustom && existing ? existing.priceUsd : computed.priceUsd,
      priceDop: preserveCustom && existing ? existing.priceDop : computed.priceDop,
      priceHtg: preserveCustom && existing ? existing.priceHtg : computed.priceHtg,
      promoPriceUsd: existing?.promoPriceUsd ?? null,
      promoPriceDop: existing?.promoPriceDop ?? null,
      promoPriceHtg: existing?.promoPriceHtg ?? null,
      isPromo: existing?.isPromo ?? false,
      isPopular: existing?.isPopular ?? false,
      isNew: existing ? existing.isNew : true,
      inStock: hx.inStock && (hx.availableStock === null || hx.availableStock > 0),
      availableStock: hx.availableStock,
      published: existing ? (existing.hexzRemoved ? true : existing.published) : true,
      customPriceOverride: preserveCustom,
      hexzRemoved: false,
      requiresTarget: hx.requiresTarget || targetFields.length > 0,
      targetFields,
      targetSchema: hx.targetSchema.slice(0, 8),
      targetFieldLabelFr: (existing?.targetFieldLabelFr || firstLabel).slice(0, 100),
      targetFieldLabelEs: (existing?.targetFieldLabelEs || firstLabel).slice(0, 100),
      acceptsGiftMessage: hx.acceptsGiftMessage,
      descriptionFr:
        existing?.descriptionFr ||
        `${brand} — ${hx.name} (${region})`.slice(0, 400),
      descriptionEs:
        existing?.descriptionEs ||
        `${brand} — ${hx.name} (${region})`.slice(0, 400),
      instructionsFr:
        existing?.instructionsFr ||
        (category === 'topup_game'
          ? `Vérifiez attentivement vos identifiants avant validation (${region}).`
          : `Code officiel utilisable uniquement dans la région : ${region}.`).slice(0, 400),
      instructionsEs:
        existing?.instructionsEs ||
        (category === 'topup_game'
          ? `Verifica cuidadosamente tus datos antes de confirmar (${region}).`
          : `Código oficial válido únicamente en la región: ${region}.`).slice(0, 400),
      minQuantity: minQty,
      maxQuantity: maxQty,
    };

    nextPublicMap.set(docId, nextItem);
    if (!existing) {
      publicUpserts.push(nextItem);
      addedCount += 1;
    } else if (hasPublicCatalogItemChanged(existing, nextItem)) {
      publicUpserts.push(nextItem);
      updatedCount += 1;
    }

    const prevAdmin = existingAdminMap.get(docId);
    const nextAdmin: AdminHexzItem = {
      id: docId,
      publicItemId: docId,
      hexzProductId: hx.productId,
      sku: hx.sku,
      category,
      familyId: nextItem.hexzFamilyId,
      familyName: brand,
      productName: nextItem.productName,
      region: nextItem.region,
      section: nextItem.hexzSection,
      hexzType: nextItem.hexzType,
      supplierPriceUsd: hx.priceNumber,
      supplierCurrency: hx.currency || 'USD',
      availableStock: hx.availableStock,
      inStock: nextItem.inStock,
      hexzStatus: hx.status || 'active',
      hexzRemoved: false,
      hexzUpdatedAt: hx.updatedAt || '',
      priceUpdatedAt: hx.priceUpdatedAt || '',
      lastSyncedAtIso: nowIso,
    };
    if (
      !prevAdmin ||
      prevAdmin.supplierPriceUsd !== nextAdmin.supplierPriceUsd ||
      prevAdmin.availableStock !== nextAdmin.availableStock ||
      prevAdmin.inStock !== nextAdmin.inStock ||
      prevAdmin.hexzRemoved !== nextAdmin.hexzRemoved ||
      prevAdmin.hexzStatus !== nextAdmin.hexzStatus ||
      prevAdmin.sku !== nextAdmin.sku
    ) {
      adminUpserts.push(nextAdmin);
    }
  }

  // Soft-deactivate previously synced HEXZ products absent from the complete HEXZ feed
  for (const existing of params.existingPublicItems) {
    const isHexzManaged = Boolean(existing.hexzProductId) || existing.id.startsWith('hx-');
    if (isHexzManaged && !seenDocIds.has(existing.id)) {
      if (existing.published || existing.inStock || !existing.hexzRemoved) {
        const deactivated: PublicCatalogItem = {
          ...existing,
          inStock: false,
          published: false,
          hexzRemoved: true,
        };
        publicDeactivations.push(deactivated);
        nextPublicMap.set(existing.id, deactivated);
        deactivatedCount += 1;
      }
      const prevAdmin = existingAdminMap.get(existing.id);
      if (prevAdmin && !prevAdmin.hexzRemoved) {
        adminUpserts.push({
          ...prevAdmin,
          inStock: false,
          hexzStatus: 'removed',
          hexzRemoved: true,
          lastSyncedAtIso: nowIso,
        });
      }
    }
  }

  const allPublicItems = Array.from(nextPublicMap.values());

  // Build clean separated platform summaries from active non-removed items
  const platformBuckets = new Map<
    string,
    {
      id: string;
      category: ActiveCatalogCategory;
      familyId: string;
      brand: string;
      logoUrl: string;
      badgeEmoji: string;
      regions: Set<string>;
      sections: Set<string>;
      faceCurrencies: Set<string>;
      productCount: number;
      inStockCount: number;
      minPriceUsd: number | null;
      minPriceDop: number | null;
      minPriceHtg: number | null;
    }
  >();

  let topupCount = 0;
  let giftCardCount = 0;

  for (const item of allPublicItems) {
    if (item.hexzRemoved || !item.published) continue;
    if (item.category === 'topup_game') topupCount += 1;
    else giftCardCount += 1;

    const platKey = buildPlatformBucketKey(item.category, item.hexzFamilyId, item.brand);
    const famSlug = platKey.slice(`${item.category}--`.length) || 'other';

    let bucket = platformBuckets.get(platKey);
    if (!bucket) {
      bucket = {
        id: platKey,
        category: item.category,
        familyId: item.hexzFamilyId || famSlug,
        brand: item.brand,
        logoUrl: item.logoUrl || '',
        badgeEmoji: item.badgeEmoji,
        regions: new Set<string>(),
        sections: new Set<string>(),
        faceCurrencies: new Set<string>(),
        productCount: 0,
        inStockCount: 0,
        minPriceUsd: null,
        minPriceDop: null,
        minPriceHtg: null,
      };
      platformBuckets.set(platKey, bucket);
    }

    if (!bucket.logoUrl && item.logoUrl) bucket.logoUrl = item.logoUrl;
    if (item.region) bucket.regions.add(item.region);
    if (item.hexzSection) bucket.sections.add(item.hexzSection);
    if (item.faceCurrency || item.currency) {
      bucket.faceCurrencies.add((item.faceCurrency || item.currency).toUpperCase());
    }
    bucket.productCount += 1;
    if (item.inStock) bucket.inStockCount += 1;

    const effUsd =
      item.isPromo && item.promoPriceUsd !== null && item.promoPriceUsd < item.priceUsd
        ? item.promoPriceUsd
        : item.priceUsd;
    const effDop =
      item.isPromo && item.promoPriceDop !== null && item.promoPriceDop < item.priceDop
        ? item.promoPriceDop
        : item.priceDop;
    const effHtg =
      item.isPromo && item.promoPriceHtg !== null && item.promoPriceHtg < item.priceHtg
        ? item.promoPriceHtg
        : item.priceHtg;

    if (bucket.minPriceUsd === null || effUsd < bucket.minPriceUsd) bucket.minPriceUsd = effUsd;
    if (bucket.minPriceDop === null || effDop < bucket.minPriceDop) bucket.minPriceDop = effDop;
    if (bucket.minPriceHtg === null || effHtg < bucket.minPriceHtg) bucket.minPriceHtg = effHtg;
  }

  const existingPlatformMap = new Map<string, PublicPlatform>();
  for (const p of params.existingPlatforms) {
    existingPlatformMap.set(p.id, p);
  }

  const platformUpserts: PublicPlatform[] = [];
  const platformDeactivations: PublicPlatform[] = [];
  let topupPlatformCount = 0;
  let giftCardPlatformCount = 0;

  for (const b of platformBuckets.values()) {
    if (b.category === 'topup_game') topupPlatformCount += 1;
    else giftCardPlatformCount += 1;

    const nextPlat: PublicPlatform = {
      id: b.id,
      category: b.category,
      familyId: b.familyId,
      brand: b.brand,
      logoUrl: b.logoUrl,
      badgeEmoji: b.badgeEmoji,
      regions: Array.from(b.regions).slice(0, 80),
      sections: Array.from(b.sections).slice(0, 10),
      faceCurrencies: Array.from(b.faceCurrencies).slice(0, 20),
      productCount: b.productCount,
      inStockCount: b.inStockCount,
      minPriceUsd: b.minPriceUsd,
      minPriceDop: b.minPriceDop,
      minPriceHtg: b.minPriceHtg,
      published: true,
    };

    const prev = existingPlatformMap.get(b.id);
    if (
      !prev ||
      prev.productCount !== nextPlat.productCount ||
      prev.inStockCount !== nextPlat.inStockCount ||
      prev.minPriceUsd !== nextPlat.minPriceUsd ||
      prev.logoUrl !== nextPlat.logoUrl ||
      prev.published !== nextPlat.published ||
      !areArraysEqual(prev.regions, nextPlat.regions) ||
      !areArraysEqual(prev.sections, nextPlat.sections) ||
      !areArraysEqual(prev.faceCurrencies, nextPlat.faceCurrencies)
    ) {
      platformUpserts.push(nextPlat);
    }
  }

  for (const prev of params.existingPlatforms) {
    if (!platformBuckets.has(prev.id) && (prev.published || prev.productCount > 0)) {
      platformDeactivations.push({
        ...prev,
        productCount: 0,
        inStockCount: 0,
        published: false,
      });
    }
  }

  return {
    allPublicItems,
    publicUpserts,
    publicDeactivations,
    adminUpserts,
    platformUpserts,
    platformDeactivations,
    stats: {
      totalFetched: dedupedHexz.length,
      topupCount,
      giftCardCount,
      addedCount,
      updatedCount,
      deactivatedCount,
      skippedCount,
      platformCount: platformBuckets.size,
      topupPlatformCount,
      giftCardPlatformCount,
    },
  };
}

export function mergeHexzCatalogIntoStore(
  existingCatalog: CatalogItem[],
  hexzProducts: HexzCatalogProduct[],
  options: { addMissingProducts?: boolean } = {}
): {
  nextCatalog: CatalogItem[];
  changedItems: CatalogItem[];
  updatedCount: number;
  addedCount: number;
} {
  const nextCatalog = [...existingCatalog];
  const changedItems: CatalogItem[] = [];
  let updatedCount = 0;
  let addedCount = 0;

  for (const hx of hexzProducts) {
    if (hx.priceNumber === null) continue;
    const brand = inferBrandFromHexzProduct(hx.familyName, hx.name);
    const region = formatHexzRegionLabel(hx.region);
    const faceValue = extractFaceValueFromName(hx.name);

    const matchIdx = nextCatalog.findIndex((item) => {
      if (item.brand.toLowerCase() !== brand.toLowerCase()) return false;
      if (item.region.toLowerCase() !== region.toLowerCase()) return false;
      if (item.productName.toLowerCase() === hx.name.toLowerCase()) return true;
      if (faceValue !== null && item.faceValue !== null && item.faceValue === faceValue) {
        return true;
      }
      return false;
    });

    const computedSelling = computePvuForCurrency(hx.priceNumber, 'USD');

    if (matchIdx >= 0) {
      const current = nextCatalog[matchIdx];
      const priceChanged = current.supplierPurchasePrice !== hx.priceNumber;
      const needsSelling = current.sellingPrice === null || priceChanged;
      const nextSelling = needsSelling ? computedSelling : current.sellingPrice;

      if (
        priceChanged ||
        nextSelling !== current.sellingPrice ||
        current.currency !== hx.currency
      ) {
        const updated: CatalogItem = {
          ...current,
          currency: hx.currency,
          supplierPurchasePrice: hx.priceNumber,
          sellingPrice: nextSelling,
          priceSourceNote: `Sync HEXZ (${hx.sku || hx.productId.slice(0, 8)})`,
        };
        nextCatalog[matchIdx] = updated;
        changedItems.push(updated);
        updatedCount++;
      }
    } else if (options.addMissingProducts) {
      const slug = `${brand}-${hx.name}-${hx.region}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80);

      const created: CatalogItem = {
        id: `hexz-${slug || hx.productId.slice(0, 12)}`,
        brand,
        productName: hx.name,
        faceValue,
        currency: hx.currency,
        region,
        supplierPurchasePrice: hx.priceNumber,
        sellingPrice: computedSelling,
        isCustom: true,
        priceSourceNote: `Importé via HEXZ API (${hx.sku || hx.productId.slice(0, 8)})`,
      };
      nextCatalog.push(created);
      changedItems.push(created);
      addedCount++;
    }
  }

  return { nextCatalog, changedItems, updatedCount, addedCount };
}

export function normalizeHexzOrder(
  rawOrderPayload: unknown,
  rawCodesPayload?: unknown,
  codesPermissionMissing = false
): HexzOrderDetail | null {
  if (!rawOrderPayload || typeof rawOrderPayload !== 'object') return null;
  const envelope = rawOrderPayload as Record<string, unknown>;
  const orderObj =
    envelope.order && typeof envelope.order === 'object'
      ? (envelope.order as Record<string, unknown>)
      : envelope;

  const id = typeof orderObj.id === 'string' ? orderObj.id : '';
  const referenceCode =
    typeof orderObj.reference_code === 'string' ? orderObj.reference_code : id;
  if (!id && !referenceCode) return null;

  const codesByItemId = new Map<string, string[]>();
  const flatCodes: string[] = [];

  if (rawCodesPayload && typeof rawCodesPayload === 'object') {
    const codesEnv = rawCodesPayload as Record<string, unknown>;
    const codesOrder =
      codesEnv.order && typeof codesEnv.order === 'object'
        ? (codesEnv.order as Record<string, unknown>)
        : codesEnv;
    const codeItems = Array.isArray(codesOrder.items) ? codesOrder.items : [];
    for (const cItem of codeItems) {
      if (!cItem || typeof cItem !== 'object') continue;
      const ci = cItem as Record<string, unknown>;
      const lineId = typeof ci.id === 'string' ? ci.id : '';
      const codes = Array.isArray(ci.codes)
        ? ci.codes
            .map((code) => {
              if (typeof code === 'string') return code.trim();
              if (code && typeof code === 'object') {
                const codeObj = code as Record<string, unknown>;
                const pin =
                  typeof codeObj.code === 'string'
                    ? codeObj.code.trim()
                    : typeof codeObj.pin === 'string'
                    ? codeObj.pin.trim()
                    : '';
                return pin;
              }
              return '';
            })
            .filter((c) => c.length > 0)
        : [];
      if (lineId && codes.length > 0) {
        codesByItemId.set(lineId, codes);
      }
      flatCodes.push(...codes);
    }
  }

  const rawItems = Array.isArray(orderObj.items)
    ? orderObj.items
    : Array.isArray(orderObj.lines)
    ? orderObj.lines
    : [];

  const totalAmount = parseOptionalNumber(
    orderObj.total_amount as string | number | undefined
  );

  const items: HexzOrderLine[] = [];
  for (const rawLine of rawItems) {
    if (!rawLine || typeof rawLine !== 'object') continue;
    const line = rawLine as Record<string, unknown>;
    const lineId = typeof line.id === 'string' ? line.id : '';
    const quantity =
      typeof line.quantity === 'number' && line.quantity >= 1
        ? Math.round(line.quantity)
        : 1;
    const unitPrice = parseOptionalNumber(
      (line.unit_price ?? line.price) as string | number | undefined
    );
    const totalPrice =
      parseOptionalNumber(
        (line.total_price ?? line.subtotal) as string | number | undefined
      ) ?? (unitPrice !== null ? Math.round(unitPrice * quantity * 10000) / 10000 : null);

    const failureObj =
      line.failure && typeof line.failure === 'object'
        ? (line.failure as Record<string, unknown>)
        : null;
    const failureMessage =
      failureObj && typeof failureObj.message_es === 'string'
        ? failureObj.message_es
        : failureObj && typeof failureObj.message === 'string'
        ? failureObj.message
        : failureObj && typeof failureObj.code === 'string'
        ? failureObj.code
        : null;

    const lineCodes = (lineId ? codesByItemId.get(lineId) : undefined) ?? [];

    items.push({
      id: lineId,
      productId: typeof line.product_id === 'string' ? line.product_id : '',
      productName: typeof line.product_name === 'string' ? line.product_name : 'Produit HEXZ',
      region: typeof line.region === 'string' ? line.region : '',
      stockRegion: typeof line.stock_region === 'string' ? line.stock_region : null,
      quantity,
      deliveredQuantity:
        typeof line.delivered_quantity === 'number' ? line.delivered_quantity : 0,
      remainingQuantity:
        typeof line.remaining_quantity === 'number' ? line.remaining_quantity : 0,
      deliveredCount:
        typeof line.delivered_count === 'number' ? line.delivered_count : lineCodes.length,
      unitPrice,
      totalPrice,
      status: typeof line.status === 'string' ? line.status : 'unknown',
      playerName: typeof line.player_name === 'string' ? line.player_name : null,
      giftMessage: typeof line.gift_message === 'string' ? line.gift_message : null,
      waitingForStock: Boolean(line.waiting_for_stock),
      queued: Boolean(line.queued),
      queuePosition:
        typeof line.queue_position === 'number' ? line.queue_position : null,
      codes: lineCodes,
      failureMessage,
    });
  }

  const statusReasonObj =
    orderObj.status_reason && typeof orderObj.status_reason === 'object'
      ? (orderObj.status_reason as Record<string, unknown>)
      : null;
  const statusReasonMessage =
    statusReasonObj && typeof statusReasonObj.message_es === 'string'
      ? statusReasonObj.message_es
      : statusReasonObj && typeof statusReasonObj.message === 'string'
      ? statusReasonObj.message
      : null;

  const actionObj =
    orderObj.action_required && typeof orderObj.action_required === 'object'
      ? (orderObj.action_required as Record<string, unknown>)
      : null;
  const actionRequired: HexzOrderActionRequired | null = actionObj
    ? {
        reason: typeof actionObj.reason === 'string' ? actionObj.reason : 'unknown',
        message:
          typeof actionObj.message_es === 'string'
            ? actionObj.message_es
            : typeof actionObj.message === 'string'
            ? actionObj.message
            : null,
        deliveredQuantity:
          typeof actionObj.delivered_quantity === 'number'
            ? actionObj.delivered_quantity
            : 0,
        requestedQuantity:
          typeof actionObj.requested_quantity === 'number'
            ? actionObj.requested_quantity
            : 0,
        remainingQuantity:
          typeof actionObj.remaining_quantity === 'number'
            ? actionObj.remaining_quantity
            : 0,
        retryPending: Boolean(actionObj.retry_pending),
      }
    : null;

  return {
    id,
    referenceCode,
    status: typeof orderObj.status === 'string' ? orderObj.status : 'unknown',
    sandbox: Boolean(orderObj.sandbox ?? envelope.sandbox),
    totalAmount,
    currency:
      typeof orderObj.currency === 'string' && orderObj.currency.trim()
        ? orderObj.currency.trim().toUpperCase()
        : 'USD',
    createdAt: typeof orderObj.created_at === 'string' ? orderObj.created_at : null,
    completedAt: typeof orderObj.completed_at === 'string' ? orderObj.completed_at : null,
    origin: typeof orderObj.origin === 'string' ? orderObj.origin : null,
    note: typeof orderObj.note === 'string' ? orderObj.note : null,
    onFailure:
      orderObj.on_failure === 'retry' || orderObj.on_failure === 'refund'
        ? orderObj.on_failure
        : null,
    delayed: Boolean(orderObj.delayed),
    waitingForStock: Boolean(orderObj.waiting_for_stock),
    queued: Boolean(orderObj.queued),
    statusReasonMessage,
    actionRequired,
    items,
    codes: flatCodes,
    codesPermissionMissing,
  };
}

export function normalizeHexzPlayerValidation(
  raw: unknown
): HexzPlayerValidationResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const status =
    obj.status === 'valid' || obj.status === 'invalid' || obj.status === 'unverified'
      ? obj.status
      : null;
  if (!status) return null;

  const player =
    obj.player && typeof obj.player === 'object'
      ? (obj.player as Record<string, unknown>)
      : null;

  return {
    success: obj.success !== false,
    status,
    reason: typeof obj.reason === 'string' ? obj.reason : null,
    productId: typeof obj.product_id === 'string' ? obj.product_id : '',
    playerName: player && typeof player.name === 'string' ? player.name : null,
    playerRegion: player && typeof player.region === 'string' ? player.region : null,
    expectedRegions: Array.isArray(obj.expected_regions)
      ? obj.expected_regions.filter((r): r is string => typeof r === 'string')
      : [],
    retryAfter:
      typeof obj.retry_after === 'number' && Number.isFinite(obj.retry_after)
        ? obj.retry_after
        : null,
    regionProductId:
      typeof obj.region_product_id === 'string' ? obj.region_product_id : null,
    regionProductRegion:
      typeof obj.region_product_region === 'string' ? obj.region_product_region : null,
    regionInStock:
      typeof obj.region_in_stock === 'boolean' ? obj.region_in_stock : null,
    regionAvailableStock:
      typeof obj.region_available_stock === 'number' ? obj.region_available_stock : null,
  };
}

export function normalizeHexzLikesOptions(raw: unknown): HexzLikesOptions | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const pricePer100 =
    typeof obj.price_per_100 === 'string'
      ? obj.price_per_100
      : typeof obj.price_per_100 === 'number'
      ? obj.price_per_100.toFixed(4)
      : '0.0000';
  const daily =
    obj.daily_estimate && typeof obj.daily_estimate === 'object'
      ? (obj.daily_estimate as Record<string, unknown>)
      : null;

  const regions = Array.isArray(obj.regions)
    ? obj.regions
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          code: String(r.code ?? '').trim(),
          name: String(r.name ?? r.code ?? '').trim(),
        }))
        .filter((r) => r.code.length > 0)
    : [];

  return {
    available: Boolean(obj.available),
    pricePer100,
    pricePer100Number: parseOptionalNumber(pricePer100),
    currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : 'USD',
    minQuantity: typeof obj.min_quantity === 'number' ? obj.min_quantity : 200,
    maxQuantity: typeof obj.max_quantity === 'number' ? obj.max_quantity : 50000,
    step: typeof obj.step === 'number' && obj.step > 0 ? obj.step : 100,
    dailyEstimate:
      daily && typeof daily.min === 'number' && typeof daily.max === 'number'
        ? { min: daily.min, max: daily.max }
        : null,
    regions,
  };
}

export function normalizeHexzLikesOrder(raw: unknown): HexzLikesOrder | null {
  if (!raw || typeof raw !== 'object') return null;
  const envelope = raw as Record<string, unknown>;
  const obj =
    envelope.likes_order && typeof envelope.likes_order === 'object'
      ? (envelope.likes_order as Record<string, unknown>)
      : envelope;
  const id = typeof obj.id === 'string' ? obj.id : '';
  const referenceCode =
    typeof obj.reference_code === 'string' ? obj.reference_code : id;
  if (!id && !referenceCode) return null;

  const failureObj =
    obj.failure && typeof obj.failure === 'object'
      ? (obj.failure as Record<string, unknown>)
      : null;

  return {
    id,
    referenceCode,
    status: typeof obj.status === 'string' ? obj.status : 'in_progress',
    sandbox: Boolean(obj.sandbox ?? envelope.sandbox),
    playerId: typeof obj.player_id === 'string' ? obj.player_id : '',
    region: typeof obj.region === 'string' ? obj.region : '',
    quantity: typeof obj.quantity === 'number' ? obj.quantity : 0,
    deliveredQuantity:
      typeof obj.delivered_quantity === 'number' ? obj.delivered_quantity : 0,
    remainingQuantity:
      typeof obj.remaining_quantity === 'number' ? obj.remaining_quantity : 0,
    progressPercent:
      typeof obj.progress_percent === 'number' ? obj.progress_percent : 0,
    pricePer100:
      typeof obj.price_per_100 === 'string' ? obj.price_per_100 : null,
    totalAmount: parseOptionalNumber(obj.total_amount as string | number | undefined),
    chargedAmount: parseOptionalNumber(obj.charged_amount as string | number | undefined),
    refundedAmount: parseOptionalNumber(obj.refunded_amount as string | number | undefined),
    currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : 'USD',
    waiting: typeof obj.waiting === 'string' ? obj.waiting : null,
    nextAttemptAt:
      typeof obj.next_attempt_at === 'string' ? obj.next_attempt_at : null,
    createdAt: typeof obj.created_at === 'string' ? obj.created_at : null,
    failureCode:
      failureObj && typeof failureObj.code === 'string' ? failureObj.code : null,
  };
}

export function formatHexzDateForReceipt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}`;
}

export function mapHexzOrderToScanExtraction(
  order: HexzOrderDetail,
  section?: string | null
): ScanExtractionResult {
  const firstLine = order.items[0];
  const productName = firstLine?.productName ?? null;
  const brand = productName ? inferBrandFromHexzProduct(null, productName) : null;
  const faceValue = productName ? extractFaceValueFromName(productName) : null;
  const region = firstLine?.region ? formatHexzRegionLabel(firstLine.region) : null;
  const quantity = firstLine?.quantity ?? 1;

  let supplierPurchasePrice: number | null = firstLine?.unitPrice ?? null;
  if (supplierPurchasePrice === null && order.totalAmount !== null && quantity > 0) {
    supplierPurchasePrice =
      Math.round((order.totalAmount / quantity) * 10000) / 10000;
  }

  const allCodes =
    order.codes.length > 0
      ? order.codes
      : order.items.flatMap((line) => line.codes);
  const giftCardCode = allCodes.length > 0 ? allCodes.join(' · ') : null;

  const playerNote = firstLine?.playerName
    ? `Joueur : ${firstLine.playerName}`
    : null;

  const secNorm = (section || '').trim().toLowerCase();
  const category =
    secNorm === 'gift_card'
      ? 'gift_cards'
      : secNorm === 'recharge' || secNorm === 'evo' || secNorm === 'pass' || secNorm === 'pin'
      ? 'topup_game'
      : null;

  return {
    category,
    brand,
    productName,
    faceValue,
    currency: order.currency || 'USD',
    region,
    quantity,
    giftCardCode,
    supplierPurchasePrice,
    supplierOrderRef: order.referenceCode || order.id,
    supplierOrderDate: formatHexzDateForReceipt(order.completedAt ?? order.createdAt),
    supplierOrderStatus: order.status,
    supplierNotice: playerNote,
    uncertainFields: [],
    missingFields: [],
    confidenceNotes: order.sandbox
      ? 'Importé depuis HEXZ Distribution (Mode Test / Sandbox).'
      : 'Importé directement depuis l’API HEXZ Distribution.',
  };
}

export function mapHexzLikesOrderToScanExtraction(
  likesOrder: HexzLikesOrder
): ScanExtractionResult {
  return {
    category: 'topup_game',
    brand: 'Free Fire',
    productName: `Free Fire ${likesOrder.quantity} Likes`,
    faceValue: null,
    currency: likesOrder.currency || 'USD',
    region: formatHexzRegionLabel(likesOrder.region),
    quantity: 1,
    giftCardCode: null,
    supplierPurchasePrice: likesOrder.totalAmount,
    supplierOrderRef: likesOrder.referenceCode || likesOrder.id,
    supplierOrderDate: formatHexzDateForReceipt(likesOrder.createdAt),
    supplierOrderStatus: likesOrder.status,
    supplierNotice: likesOrder.playerId
      ? `ID Joueur : ${likesOrder.playerId} (${likesOrder.deliveredQuantity}/${likesOrder.quantity} likes)`
      : null,
    uncertainFields: [],
    missingFields: [],
    confidenceNotes: likesOrder.sandbox
      ? 'Likes Free Fire HEXZ (Mode Test / Sandbox).'
      : 'Likes Free Fire importé depuis l’API HEXZ Distribution.',
  };
}

export function isValidIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,255}$/.test(value);
}

export function generateIdempotencyKey(prefix = 'etp-ord'): string {
  const safePrefix = prefix.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'etp';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `${safePrefix}-${rand}`.slice(0, 64);
}

function sanitizeTargetPayload(
  rawTarget: unknown
): { ok: true; value?: Record<string, string> } | { ok: false; error: string } {
  if (rawTarget === undefined || rawTarget === null) {
    return { ok: true, value: undefined };
  }
  if (typeof rawTarget !== 'object' || Array.isArray(rawTarget)) {
    return { ok: false, error: 'Format targetPayload invalide.' };
  }
  const entries = Object.entries(rawTarget as Record<string, unknown>);
  if (entries.length > 10) {
    return { ok: false, error: 'Trop de champs dans targetPayload.' };
  }
  const cleanTarget: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (typeof k !== 'string' || !/^[A-Za-z0-9_]{1,64}$/.test(k)) {
      return { ok: false, error: `Nom de champ cible invalide : ${k}` };
    }
    if (typeof v !== 'string') {
      return { ok: false, error: `Valeur invalide pour ${k}` };
    }
    const trimmed = v.trim();
    if (trimmed.length > 0) {
      if (trimmed.length > 160) {
        return { ok: false, error: `Valeur trop longue pour ${k}` };
      }
      cleanTarget[k] = trimmed;
    }
  }
  return {
    ok: true,
    value: Object.keys(cleanTarget).length > 0 ? cleanTarget : undefined,
  };
}

export function validateHexzPlayerInput(body: unknown):
  | { ok: true; data: { productId: string; targetPayload: Record<string, string> } }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const productId = typeof obj.productId === 'string' ? obj.productId.trim() : '';
  if (!productId || productId.length > 128) {
    return { ok: false, error: 'Identifiant produit HEXZ requis.' };
  }
  const target = sanitizeTargetPayload(obj.targetPayload);
  if (!target.ok) return target;
  if (!target.value || Object.keys(target.value).length === 0) {
    return { ok: false, error: 'Saisissez au moins l’ID du joueur à vérifier.' };
  }
  return {
    ok: true,
    data: { productId, targetPayload: target.value },
  };
}

export function validateHexzCreateOrderInput(body: unknown):
  | { ok: true; data: HexzCreateOrderRequest }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const catalogItemId =
    typeof obj.catalogItemId === 'string' ? obj.catalogItemId.trim() : '';
  if (!catalogItemId || catalogItemId.length > 128) {
    return { ok: false, error: 'Identifiant produit HEXZ (catalogItemId) requis.' };
  }

  const qtyRaw = obj.quantity;
  if (
    typeof qtyRaw !== 'number' ||
    !Number.isInteger(qtyRaw) ||
    qtyRaw < 1 ||
    qtyRaw > 500
  ) {
    return { ok: false, error: 'La quantité doit être un entier entre 1 et 500.' };
  }

  if (!isValidIdempotencyKey(obj.idempotencyKey)) {
    return {
      ok: false,
      error:
        'Clé idempotente invalide (8 à 255 caractères alphanumériques, _ ou -).',
    };
  }

  const target = sanitizeTargetPayload(obj.targetPayload);
  if (!target.ok) return target;

  let giftMessage: string | undefined;
  if (typeof obj.giftMessage === 'string' && obj.giftMessage.trim().length > 0) {
    const cleanGift = obj.giftMessage.trim();
    if (cleanGift.length > 120) {
      return {
        ok: false,
        error: 'Le message cadeau ne doit pas dépasser 120 caractères.',
      };
    }
    giftMessage = cleanGift;
  }

  let onFailure: HexzFailurePolicy | undefined;
  if (obj.onFailure !== undefined && obj.onFailure !== null) {
    if (obj.onFailure !== 'retry' && obj.onFailure !== 'refund') {
      return { ok: false, error: 'Politique onFailure invalide (retry ou refund).' };
    }
    onFailure = obj.onFailure;
  }

  const note =
    typeof obj.note === 'string' && obj.note.trim().length > 0
      ? obj.note.trim().slice(0, 200)
      : undefined;

  return {
    ok: true,
    data: {
      catalogItemId,
      quantity: qtyRaw,
      idempotencyKey: obj.idempotencyKey,
      targetPayload: target.value,
      giftMessage,
      onFailure,
      note,
    },
  };
}

export function validateHexzCreateLikesInput(body: unknown):
  | {
      ok: true;
      data: {
        playerId: string;
        region: string;
        quantity: number;
        idempotencyKey: string;
        note?: string;
      };
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Corps de requête invalide.' };
  }
  const obj = body as Record<string, unknown>;
  const playerId = typeof obj.playerId === 'string' ? obj.playerId.trim() : '';
  if (!/^\d{6,13}$/.test(playerId)) {
    return {
      ok: false,
      error: 'L’ID joueur Free Fire doit contenir entre 6 et 13 chiffres.',
    };
  }
  const region = typeof obj.region === 'string' ? obj.region.trim().toUpperCase() : '';
  if (!/^[A-Z]{2,6}$/.test(region)) {
    return { ok: false, error: 'Région Free Fire invalide.' };
  }
  const quantity = obj.quantity;
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 100 ||
    quantity > 50000 ||
    quantity % 100 !== 0
  ) {
    return {
      ok: false,
      error: 'La quantité de likes doit être un multiple de 100 (entre 100 et 50 000).',
    };
  }
  if (!isValidIdempotencyKey(obj.idempotencyKey)) {
    return { ok: false, error: 'Clé idempotente invalide.' };
  }
  const note =
    typeof obj.note === 'string' && obj.note.trim().length > 0
      ? obj.note.trim().slice(0, 200)
      : undefined;

  return {
    ok: true,
    data: {
      playerId,
      region,
      quantity,
      idempotencyKey: obj.idempotencyKey,
      note,
    },
  };
}
