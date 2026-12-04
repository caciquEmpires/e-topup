import { INITIAL_SUPPLIER_CATALOG } from '../data/initialCatalog';
import type {
  ActiveCatalogCategory,
  AppLanguage,
  PublicCatalogItem,
  PublicPlatform,
} from '../types/client';
import {
  TOPUP_GAME_SECTIONS,
  buildPlatformBucketKey,
  classifyHexzSection,
  getHexzProductBadge,
} from './hexzApi';

const LEGACY_INITIAL_SEED_IDS = new Set<string>(
  INITIAL_SUPPLIER_CATALOG.map((item) => item.id)
);

const LEGACY_GIFT_CARD_BRANDS = new Set<string>([
  'netflix',
  'disney+',
  'amazon',
  'apple',
  'google play',
  'xbox',
  'playstation',
  'steam',
  'nintendo',
  'nintendo eshop',
  'razer gold',
  'spotify',
  'binance gift card',
  'mastercard',
]);

/**
 * Normalizes a PublicCatalogItem to enforce strict separation between TOPUP GAME and GIFT CARDS:
 * - Legacy non-HEXZ seed items (PlayStation, Xbox, Steam, Netflix, Disney+, Amazon, Apple, Google Play)
 *   must ALWAYS reside in `gift_cards` with `hexzSection: 'gift_card'`.
 * - HEXZ items whose official `hexzSection` is `'gift_card'` must ALWAYS reside in `gift_cards`.
 * - HEXZ items whose official `hexzSection` is in TOPUP_GAME_SECTIONS (`recharge`, `evo`, `pass`, `pin`)
 *   must ALWAYS reside in `topup_game`.
 */
export function normalizePublicCatalogItem(item: PublicCatalogItem): PublicCatalogItem {
  const sec = (item.hexzSection || '').trim().toLowerCase();
  const brandNorm = (item.brand || '').trim().toLowerCase();
  const isLegacyNonHexz =
    !item.hexzProductId &&
    (LEGACY_INITIAL_SEED_IDS.has(item.id) || LEGACY_GIFT_CARD_BRANDS.has(brandNorm));

  if (isLegacyNonHexz) {
    const badge = getHexzProductBadge({
      familyId: item.hexzFamilyId,
      familyName: item.brand,
      productName: item.productName,
      section: 'gift_card',
    });
    const nextFamilyId =
      item.hexzFamilyId ||
      brandNorm.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'other';
    if (
      item.category === 'gift_cards' &&
      sec === 'gift_card' &&
      item.hexzType === 'gift_card' &&
      item.badgeEmoji === badge.emoji &&
      item.hexzFamilyId === nextFamilyId
    ) {
      return item;
    }
    return {
      ...item,
      category: 'gift_cards',
      hexzFamilyId: nextFamilyId,
      hexzSection: 'gift_card',
      hexzType: 'gift_card',
      badgeEmoji: badge.emoji,
    };
  }

  // Enforce official HEXZ technical section when present
  if (sec === 'gift_card' && item.category !== 'gift_cards') {
    return {
      ...item,
      category: 'gift_cards',
      hexzSection: 'gift_card',
    };
  }

  if (
    item.hexzProductId &&
    (TOPUP_GAME_SECTIONS as readonly string[]).includes(sec) &&
    item.category !== 'topup_game'
  ) {
    const { category } = classifyHexzSection(sec);
    return {
      ...item,
      category,
      hexzSection: sec,
    };
  }

  return item;
}

export function normalizePublicCatalogList(items: PublicCatalogItem[]): PublicCatalogItem[] {
  return items.map(normalizePublicCatalogItem);
}

/**
 * Reconciles platform summary cards directly from the normalized catalog items
 * while preserving any platform logo URLs stored in Firestore `publicPlatforms`.
 */
export function reconcilePublicPlatformsFromCatalog(
  items: PublicCatalogItem[],
  firestorePlatforms: PublicPlatform[],
  deriveFn: (catalogItems: PublicCatalogItem[]) => PublicPlatform[]
): PublicPlatform[] {
  if (items.length === 0) {
    return firestorePlatforms.map((p) => {
      const expectedId = buildPlatformBucketKey(p.category, p.familyId, p.brand);
      return p.id === expectedId ? p : { ...p, id: expectedId };
    });
  }

  const logoByKey = new Map<string, string>();
  for (const p of firestorePlatforms) {
    if (!p.logoUrl) continue;
    logoByKey.set(buildPlatformBucketKey(p.category, p.familyId, p.brand), p.logoUrl);
  }

  return deriveFn(items).map((derived) => {
    if (derived.logoUrl) return derived;
    const savedLogo = logoByKey.get(derived.id);
    return savedLogo ? { ...derived, logoUrl: savedLogo } : derived;
  });
}

export function pickSmartShopCategory(
  catalog: PublicCatalogItem[],
  opts?: {
    category?: string;
    filter?: 'all' | 'promo' | 'new' | 'popular';
    query?: string;
  }
): ActiveCatalogCategory {
  if (opts?.category === 'gift_cards') return 'gift_cards';
  if (opts?.category === 'topup_game') return 'topup_game';

  const q = (opts?.query || '').trim().toLowerCase();
  const filter = opts?.filter || 'all';

  const matches = (item: PublicCatalogItem) => {
    if (!item.published || item.hexzRemoved) return false;
    if (filter === 'promo' && !item.isPromo) return false;
    if (filter === 'new' && !item.isNew) return false;
    if (filter === 'popular' && !item.isPopular) return false;
    if (!q) return true;
    return (
      item.brand.toLowerCase().includes(q) ||
      item.productName.toLowerCase().includes(q) ||
      item.region.toLowerCase().includes(q)
    );
  };

  const gameCount = catalog.filter((i) => i.category === 'topup_game' && matches(i)).length;
  const giftCount = catalog.filter((i) => i.category === 'gift_cards' && matches(i)).length;

  if (gameCount === 0 && giftCount > 0) return 'gift_cards';
  if (giftCount > gameCount && q.length > 0) return 'gift_cards';
  return 'topup_game';
}

export function formatCountWithUnit(
  count: number,
  unit: 'offer' | 'region' | 'platform',
  lang: AppLanguage
): string {
  const isSingular = count === 1;
  const labels = {
    fr: {
      offer: isSingular ? 'offre' : 'offres',
      region: isSingular ? 'région' : 'régions',
      platform: isSingular ? 'plateforme' : 'plateformes',
    },
    es: {
      offer: isSingular ? 'oferta' : 'ofertas',
      region: isSingular ? 'región' : 'regiones',
      platform: isSingular ? 'plataforma' : 'plataformas',
    },
  } as const;
  return `${count} ${labels[lang][unit]}`;
}

/**
 * Serializes targetPayload into valid JSON guaranteed to be <= maxLen characters,
 * avoiding mid-JSON truncation that breaks server-side JSON.parse().
 */
export function serializeTargetPayloadSafe(
  rawTarget: Record<string, string> | undefined | null,
  maxLen = 400
): string {
  if (!rawTarget || typeof rawTarget !== 'object') return '';
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawTarget)) {
    const key = typeof k === 'string' ? k.trim().slice(0, 64) : '';
    const val = typeof v === 'string' ? v.trim().slice(0, 160) : '';
    if (key && val) {
      clean[key] = val;
    }
  }
  const keys = Object.keys(clean);
  if (keys.length === 0) return '';

  let serialized = JSON.stringify(clean);
  if (serialized.length <= maxLen) return serialized;

  // Iteratively trim longest values until JSON fits strictly inside maxLen
  const working = { ...clean };
  for (let pass = 0; pass < 10 && serialized.length > maxLen; pass++) {
    let longestKey = '';
    for (const k of Object.keys(working)) {
      if (!longestKey || working[k].length > working[longestKey].length) {
        longestKey = k;
      }
    }
    if (!longestKey) break;
    const curLen = working[longestKey].length;
    if (curLen <= 8) {
      delete working[longestKey];
    } else {
      const excess = serialized.length - maxLen;
      const nextLen = Math.max(4, curLen - Math.max(8, excess));
      working[longestKey] = working[longestKey].slice(0, nextLen);
    }
    if (Object.keys(working).length === 0) return '';
    serialized = JSON.stringify(working);
  }

  return serialized.length <= maxLen ? serialized : '';
}
