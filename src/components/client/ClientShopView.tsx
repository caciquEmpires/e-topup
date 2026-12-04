import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Gamepad2,
  Gift,
  Globe2,
  Layers,
  Search,
  Tag,
} from 'lucide-react';
import { derivePlatformsFromCatalogItems } from '../../data/clientDefaults';
import type {
  ActiveCatalogCategory,
  AppLanguage,
  PublicCatalogItem,
  PublicPlatform,
  WalletCurrency,
} from '../../types/client';
import { formatCurrencyAmount, getPublicItemPricing } from '../../utils/clientMath';
import { buildPlatformBucketKey, TOPUP_GAME_SECTIONS } from '../../utils/hexzApi';
import { formatCountWithUnit } from '../../utils/catalogNormalization';
import { t, type TranslationKey } from '../../utils/i18n';
import { PlatformLogoBadge } from './PlatformLogoBadge';

type HexzSection = 'recharge' | 'evo' | 'pass' | 'pin' | 'gift_card';

interface ClientShopViewProps {
  mode: ActiveCatalogCategory;
  lang: AppLanguage;
  currency: WalletCurrency;
  catalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  initialFilter?: 'all' | 'promo' | 'new' | 'popular';
  initialQuery?: string;
  initialPlatformKey?: string;
  onSelectProduct: (item: PublicCatalogItem) => void;
}

const SECTION_LABEL_KEYS: Record<HexzSection, TranslationKey> = {
  recharge: 'section_recharge',
  evo: 'section_evo',
  pass: 'section_pass',
  pin: 'section_pin',
  gift_card: 'section_gift_card',
};

function getPriceInCurrency(priceUsd: number, item: PublicCatalogItem | undefined, currency: WalletCurrency): number {
  if (item) return getPublicItemPricing(item, currency).effectivePrice;
  return priceUsd;
}

export const ClientShopView: React.FC<ClientShopViewProps> = ({
  mode,
  lang,
  currency,
  catalog,
  platforms,
  initialFilter = 'all',
  initialQuery = '',
  initialPlatformKey = '',
  onSelectProduct,
}) => {
  const [selectedPlatformKey, setSelectedPlatformKey] = useState<string>(initialPlatformKey);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<'all' | HexzSection>('all');
  const [faceCurrencyFilter, setFaceCurrencyFilter] = useState<string>('all');
  const [segmentFilter, setSegmentFilter] = useState<'all' | 'promo' | 'new' | 'popular'>(
    initialFilter
  );
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc'>('popular');

  // Strict category isolation: TOPUP GAME and GIFT CARDS must NEVER mix
  const categoryItems = useMemo(
    () => catalog.filter((item) => item.category === mode && item.published && !item.hexzRemoved),
    [catalog, mode]
  );

  // Use published platforms for this category (or derive from active category items as fallback)
  const categoryPlatforms = useMemo(() => {
    const provided = platforms.filter(
      (p) => p.category === mode && p.published && p.productCount > 0
    );
    if (provided.length > 0) return provided;
    return derivePlatformsFromCatalogItems(categoryItems).filter((p) => p.category === mode);
  }, [platforms, mode, categoryItems]);

  // Precompute per-platform item lists for exact min prices & filtering
  const itemsByPlatformKey = useMemo(() => {
    const map = new Map<string, PublicCatalogItem[]>();
    for (const item of categoryItems) {
      const key = buildPlatformBucketKey(mode, item.hexzFamilyId, item.brand);
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return map;
  }, [categoryItems, mode]);

  const getItemsForPlatform = (platform: PublicPlatform): PublicCatalogItem[] => {
    const direct = itemsByPlatformKey.get(platform.id);
    if (direct && direct.length > 0) return direct;
    const brandNorm = platform.brand.trim().toLowerCase();
    return categoryItems.filter(
      (item) =>
        (platform.familyId && item.hexzFamilyId === platform.familyId) ||
        item.brand.trim().toLowerCase() === brandNorm
    );
  };

  const selectedPlatform = useMemo(
    () => categoryPlatforms.find((p) => p.id === selectedPlatformKey) ?? null,
    [categoryPlatforms, selectedPlatformKey]
  );

  const availableRegions = useMemo(() => {
    const source = selectedPlatform ? getItemsForPlatform(selectedPlatform) : categoryItems;
    const set = new Set<string>();
    for (const item of source) {
      if (item.region) set.add(item.region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [selectedPlatform, categoryItems, itemsByPlatformKey]);

  const availableSections = useMemo(() => {
    if (mode !== 'topup_game') return [] as HexzSection[];
    const source = selectedPlatform ? getItemsForPlatform(selectedPlatform) : categoryItems;
    const set = new Set<HexzSection>();
    for (const item of source) {
      if ((TOPUP_GAME_SECTIONS as readonly string[]).includes(item.hexzSection)) {
        set.add(item.hexzSection as HexzSection);
      }
    }
    return TOPUP_GAME_SECTIONS.filter((sec) => set.has(sec));
  }, [mode, selectedPlatform, categoryItems, itemsByPlatformKey]);

  const availableFaceCurrencies = useMemo(() => {
    if (mode !== 'gift_cards') return [] as string[];
    const source = selectedPlatform ? getItemsForPlatform(selectedPlatform) : categoryItems;
    const set = new Set<string>();
    for (const item of source) {
      if (item.faceCurrency) set.add(item.faceCurrency.toUpperCase());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [mode, selectedPlatform, categoryItems, itemsByPlatformKey]);

  // Filtered platforms for Level 1 Grid
  const filteredPlatforms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryPlatforms
      .map((platform) => {
        const pItems = getItemsForPlatform(platform);
        const matchingItems = pItems.filter((item) => {
          if (regionFilter !== 'all' && item.region !== regionFilter) return false;
          if (sectionFilter !== 'all' && item.hexzSection !== sectionFilter) return false;
          if (
            faceCurrencyFilter !== 'all' &&
            (item.faceCurrency || 'USD').toUpperCase() !== faceCurrencyFilter
          ) {
            return false;
          }
          if (segmentFilter === 'promo' && !item.isPromo) return false;
          if (segmentFilter === 'new' && !item.isNew) return false;
          if (segmentFilter === 'popular' && !item.isPopular) return false;
          if (!q) return true;
          return (
            platform.brand.toLowerCase().includes(q) ||
            item.brand.toLowerCase().includes(q) ||
            item.productName.toLowerCase().includes(q) ||
            item.region.toLowerCase().includes(q) ||
            (item.faceCurrency || '').toLowerCase().includes(q)
          );
        });
        return { platform, matchingItems };
      })
      .filter(({ matchingItems }) => matchingItems.length > 0)
      .sort((a, b) => {
        const minA = Math.min(
          ...a.matchingItems.map((i) => getPublicItemPricing(i, currency).effectivePrice)
        );
        const minB = Math.min(
          ...b.matchingItems.map((i) => getPublicItemPricing(i, currency).effectivePrice)
        );
        if (sortBy === 'price_asc') return minA - minB;
        if (sortBy === 'price_desc') return minB - minA;
        return b.matchingItems.length - a.matchingItems.length || a.platform.brand.localeCompare(b.platform.brand);
      });
  }, [
    categoryPlatforms,
    searchQuery,
    regionFilter,
    sectionFilter,
    faceCurrencyFilter,
    segmentFilter,
    sortBy,
    currency,
    itemsByPlatformKey,
  ]);

  // Direct matching offers (useful when searching by SKU/amount or filtering promo/new/popular at Level 1)
  const directMatchingOffers = useMemo(() => {
    const hasNarrowFilter =
      searchQuery.trim().length > 0 ||
      segmentFilter !== 'all' ||
      regionFilter !== 'all' ||
      sectionFilter !== 'all' ||
      faceCurrencyFilter !== 'all';
    if (!hasNarrowFilter || selectedPlatform) return [];

    const q = searchQuery.trim().toLowerCase();
    return categoryItems
      .filter((item) => {
        if (regionFilter !== 'all' && item.region !== regionFilter) return false;
        if (sectionFilter !== 'all' && item.hexzSection !== sectionFilter) return false;
        if (
          faceCurrencyFilter !== 'all' &&
          (item.faceCurrency || 'USD').toUpperCase() !== faceCurrencyFilter
        ) {
          return false;
        }
        if (segmentFilter === 'promo' && !item.isPromo) return false;
        if (segmentFilter === 'new' && !item.isNew) return false;
        if (segmentFilter === 'popular' && !item.isPopular) return false;
        if (!q) return true;
        return (
          item.brand.toLowerCase().includes(q) ||
          item.productName.toLowerCase().includes(q) ||
          item.region.toLowerCase().includes(q) ||
          (item.faceCurrency || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') {
          return getPublicItemPricing(a, currency).effectivePrice - getPublicItemPricing(b, currency).effectivePrice;
        }
        if (sortBy === 'price_desc') {
          return getPublicItemPricing(b, currency).effectivePrice - getPublicItemPricing(a, currency).effectivePrice;
        }
        return Number(b.isPopular) - Number(a.isPopular);
      })
      .slice(0, 24);
  }, [
    categoryItems,
    selectedPlatform,
    searchQuery,
    segmentFilter,
    regionFilter,
    sectionFilter,
    faceCurrencyFilter,
    sortBy,
    currency,
  ]);

  // Level 2: Items inside selectedPlatform
  const platformDetailItems = useMemo(() => {
    if (!selectedPlatform) return [];
    const q = searchQuery.trim().toLowerCase();
    return getItemsForPlatform(selectedPlatform)
      .filter((item) => {
        if (regionFilter !== 'all' && item.region !== regionFilter) return false;
        if (sectionFilter !== 'all' && item.hexzSection !== sectionFilter) return false;
        if (
          faceCurrencyFilter !== 'all' &&
          (item.faceCurrency || 'USD').toUpperCase() !== faceCurrencyFilter
        ) {
          return false;
        }
        if (segmentFilter === 'promo' && !item.isPromo) return false;
        if (segmentFilter === 'new' && !item.isNew) return false;
        if (segmentFilter === 'popular' && !item.isPopular) return false;
        if (!q) return true;
        return (
          item.productName.toLowerCase().includes(q) ||
          item.region.toLowerCase().includes(q) ||
          (item.faceCurrency || '').toLowerCase().includes(q) ||
          item.hexzSection.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') {
          return getPublicItemPricing(a, currency).effectivePrice - getPublicItemPricing(b, currency).effectivePrice;
        }
        if (sortBy === 'price_desc') {
          return getPublicItemPricing(b, currency).effectivePrice - getPublicItemPricing(a, currency).effectivePrice;
        }
        return (
          getPublicItemPricing(a, currency).effectivePrice -
          getPublicItemPricing(b, currency).effectivePrice
        );
      });
  }, [
    selectedPlatform,
    searchQuery,
    regionFilter,
    sectionFilter,
    faceCurrencyFilter,
    segmentFilter,
    sortBy,
    currency,
    itemsByPlatformKey,
  ]);

  // Group Level 2 items strictly without ever merging region/currency/section variants
  const groupedGameRegions = useMemo(() => {
    if (mode !== 'topup_game' || !selectedPlatform) return [];
    const regionMap = new Map<string, Map<HexzSection, PublicCatalogItem[]>>();
    for (const item of platformDetailItems) {
      const reg = item.region || 'GLOBAL';
      const secKey: HexzSection = (TOPUP_GAME_SECTIONS as readonly string[]).includes(
        item.hexzSection
      )
        ? (item.hexzSection as HexzSection)
        : 'recharge';
      const secMap = regionMap.get(reg) ?? new Map<HexzSection, PublicCatalogItem[]>();
      const list = secMap.get(secKey) ?? [];
      list.push(item);
      secMap.set(secKey, list);
      regionMap.set(reg, secMap);
    }
    return Array.from(regionMap.entries()).map(([region, secMap]) => ({
      region,
      sections: Array.from(secMap.entries()).map(([section, items]) => ({
        section,
        items,
      })),
    }));
  }, [mode, selectedPlatform, platformDetailItems]);

  const groupedGiftCardRegions = useMemo(() => {
    if (mode !== 'gift_cards' || !selectedPlatform) return [];
    const groupMap = new Map<string, { region: string; faceCurrency: string; items: PublicCatalogItem[] }>();
    for (const item of platformDetailItems) {
      const reg = item.region || 'GLOBAL';
      const fc = (item.faceCurrency || 'USD').toUpperCase();
      const key = `${reg}__${fc}`;
      const existing = groupMap.get(key) ?? { region: reg, faceCurrency: fc, items: [] };
      existing.items.push(item);
      groupMap.set(key, existing);
    }
    return Array.from(groupMap.values());
  }, [mode, selectedPlatform, platformDetailItems]);

  const totalRegionsCount = useMemo(() => {
    const s = new Set<string>();
    for (const item of categoryItems) {
      if (item.region) s.add(item.region);
    }
    return s.size;
  }, [categoryItems]);

  const renderOfferCard = (item: PublicCatalogItem) => {
    const pricing = getPublicItemPricing(item, currency);
    const secKey = (
      item.hexzSection in SECTION_LABEL_KEYS ? item.hexzSection : 'gift_card'
    ) as HexzSection;
    const secLabel = t(lang, SECTION_LABEL_KEYS[secKey]);
    return (
      <article
        key={item.id}
        className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 hover:border-amber-500/60 rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <PlatformLogoBadge
              logoUrl={item.logoUrl}
              badgeEmoji={item.badgeEmoji || (mode === 'topup_game' ? '🎮' : '🎁')}
              alt={item.brand}
              size="sm"
            />
            <div className="flex flex-wrap items-center gap-1 justify-end">
              {pricing.hasPromo && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 font-mono text-[10px] font-bold">
                  <Tag className="w-2.5 h-2.5" />
                  {t(lang, 'promoTag')}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                  item.inStock
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700'
                }`}
              >
                {item.inStock
                  ? item.availableStock != null && item.availableStock > 0
                    ? `${t(lang, 'inStock')} (${item.availableStock})`
                    : t(lang, 'inStock')
                  : t(lang, 'outOfStock')}
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {item.brand} · {item.region}
              {mode === 'gift_cards' && item.faceCurrency ? ` · ${item.faceCurrency}` : ` · ${secLabel}`}
            </p>
            <h3 className="font-display text-sm font-bold text-zinc-950 dark:text-white mt-0.5 leading-snug">
              {item.productName}
            </h3>
            {(lang === 'es' ? item.descriptionEs : item.descriptionFr) && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">
                {lang === 'es' ? item.descriptionEs : item.descriptionFr}
              </p>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
          <div className="tabular-nums">
            <div className="font-mono text-base font-bold text-zinc-950 dark:text-white">
              {formatCurrencyAmount(pricing.effectivePrice, currency, lang)}
            </div>
            {pricing.hasPromo && (
              <div className="font-mono text-[11px] text-zinc-400 line-through">
                {formatCurrencyAmount(pricing.regularPrice, currency, lang)}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!item.inStock}
            onClick={() => onSelectProduct(item)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
          >
            <span>{item.inStock ? t(lang, 'buyNow') : t(lang, 'unavailable')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Category Identity Banner (Zero Mixing) */}
      <section className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
            {mode === 'topup_game' ? (
              <Gamepad2 className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            ) : (
              <Gift className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            )}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-zinc-950 dark:text-white tracking-tight">
                {mode === 'topup_game' ? t(lang, 'topupGameTitle') : t(lang, 'giftCardsTitle')}
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              {mode === 'topup_game' ? t(lang, 'topupGameSubtitle') : t(lang, 'giftCardsSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0 border-t md:border-t-0 pt-3 md:pt-0 border-zinc-200 dark:border-zinc-800">
          <div>
            <div className="text-zinc-500 uppercase text-[10px]">{t(lang, 'platformsAvailable')}</div>
            <div className="text-base font-bold text-zinc-950 dark:text-white">
              {categoryPlatforms.length}
            </div>
          </div>
          <div className="h-7 w-px bg-zinc-200 dark:bg-zinc-800" />
          <div>
            <div className="text-zinc-500 uppercase text-[10px]">{t(lang, 'offersCountLabel')}</div>
            <div className="text-base font-bold text-amber-600 dark:text-amber-400">
              {categoryItems.length}
            </div>
          </div>
          <div className="h-7 w-px bg-zinc-200 dark:bg-zinc-800" />
          <div>
            <div className="text-zinc-500 uppercase text-[10px]">{t(lang, 'regionsCountLabel')}</div>
            <div className="text-base font-bold text-zinc-950 dark:text-white">
              {totalRegionsCount}
            </div>
          </div>
        </div>
      </section>

      {/* Level 2 Header: Selected Platform */}
      {selectedPlatform && (
        <div className="bg-white dark:bg-[#111216] border border-amber-500/40 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => {
                setSelectedPlatformKey('');
                setRegionFilter('all');
                setSectionFilter('all');
                setFaceCurrencyFilter('all');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t(lang, 'backToPlatforms')}</span>
            </button>

            <PlatformLogoBadge
              logoUrl={selectedPlatform.logoUrl}
              badgeEmoji={selectedPlatform.badgeEmoji}
              alt={selectedPlatform.brand}
              size="md"
            />

            <div>
              <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {mode === 'topup_game' ? 'TOPUP GAME' : 'GIFT CARD'} ·{' '}
                {formatCountWithUnit(availableRegions.length, 'region', lang)}
              </p>
              <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
                {selectedPlatform.brand}
              </h2>
            </div>
          </div>

          <div className="text-xs font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
            {formatCountWithUnit(platformDetailItems.length, 'offer', lang)}
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Type / Face Currency quick filter */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {mode === 'topup_game' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSectionFilter('all')}
                  className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors cursor-pointer ${
                    sectionFilter === 'all'
                      ? 'bg-amber-500 text-zinc-950 border-amber-500'
                      : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
                  }`}
                >
                  {t(lang, 'allTypes')}
                </button>
                {(availableSections.length > 0 ? availableSections : TOPUP_GAME_SECTIONS).map(
                  (sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSectionFilter(sec)}
                      className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors cursor-pointer ${
                        sectionFilter === sec
                          ? 'bg-amber-500 text-zinc-950 border-amber-500'
                          : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
                      }`}
                    >
                      {t(lang, SECTION_LABEL_KEYS[sec])}
                    </button>
                  )
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setFaceCurrencyFilter('all')}
                  className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors cursor-pointer ${
                    faceCurrencyFilter === 'all'
                      ? 'bg-amber-500 text-zinc-950 border-amber-500'
                      : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
                  }`}
                >
                  {t(lang, 'allFaceCurrencies')}
                </button>
                {availableFaceCurrencies.map((fc) => (
                  <button
                    key={fc}
                    type="button"
                    onClick={() => setFaceCurrencyFilter(fc)}
                    className={`px-3 py-1.5 rounded-lg font-mono font-semibold border transition-colors cursor-pointer ${
                      faceCurrencyFilter === fc
                        ? 'bg-amber-500 text-zinc-950 border-amber-500'
                        : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
                    }`}
                  >
                    {fc}
                  </button>
                ))}
              </>
            )}
          </div>

          {/* Highlight Segments */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['all', t(lang, 'viewAll')],
                ['popular', t(lang, 'popularTag')],
                ['promo', t(lang, 'promoTag')],
                ['new', t(lang, 'newTag')],
              ] as const
            ).map(([seg, label]) => (
              <button
                key={seg}
                type="button"
                onClick={() => setSegmentFilter(seg)}
                className={`px-2.5 py-1 rounded-md font-medium border transition-colors cursor-pointer ${
                  segmentFilter === seg
                    ? 'bg-zinc-900 dark:bg-amber-500/15 text-white dark:text-amber-300 border-zinc-900 dark:border-amber-500/40'
                    : 'bg-transparent text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPlaceholder')}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-zinc-400 shrink-0" />
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              aria-label={t(lang, 'allRegions')}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
            >
              <option value="all">{t(lang, 'allRegions')}</option>
              {availableRegions.map((reg) => (
                <option key={reg} value={reg}>
                  {reg}
                </option>
              ))}
            </select>
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label={t(lang, 'filterSort')}
            className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
          >
            <option value="popular">{t(lang, 'sortPopular')}</option>
            <option value="price_asc">{t(lang, 'sortPriceAsc')}</option>
            <option value="price_desc">{t(lang, 'sortPriceDesc')}</option>
          </select>
        </div>
      </div>

      {/* Empty Category State */}
      {categoryItems.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {t(lang, 'noHexzProductsYet')}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {t(lang, 'noHexzProductsHint')}
          </p>
        </div>
      ) : !selectedPlatform ? (
        /* LEVEL 1: Platform Grid + Optional Direct Search Results */
        <div className="space-y-8">
          {filteredPlatforms.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredPlatforms.map(({ platform, matchingItems }) => {
                const cheapestItem = matchingItems.reduce<PublicCatalogItem | undefined>(
                  (best, cur) =>
                    !best ||
                    getPublicItemPricing(cur, currency).effectivePrice <
                      getPublicItemPricing(best, currency).effectivePrice
                      ? cur
                      : best,
                  undefined
                );
                const minDisplayPrice = getPriceInCurrency(
                  platform.minPriceUsd ?? 0,
                  cheapestItem,
                  currency
                );
                const regionsSet = new Set(matchingItems.map((i) => i.region));
                const regionSummary =
                  regionsSet.size === 1
                    ? Array.from(regionsSet)[0]
                    : formatCountWithUnit(regionsSet.size, 'region', lang);
                const secondaryMeta =
                  mode === 'topup_game'
                    ? Array.from(new Set(matchingItems.map((i) => i.hexzSection.toUpperCase()))).join(' · ')
                    : Array.from(new Set(matchingItems.map((i) => i.faceCurrency || 'USD'))).join(' · ');

                return (
                  <button
                    key={platform.id}
                    type="button"
                    onClick={() => setSelectedPlatformKey(platform.id)}
                    className="text-left bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 hover:border-amber-500 rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors cursor-pointer group"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <PlatformLogoBadge
                          logoUrl={platform.logoUrl}
                          badgeEmoji={platform.badgeEmoji}
                          alt={platform.brand}
                          size="md"
                        />
                        <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono text-[10px] font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                          {formatCountWithUnit(matchingItems.length, 'offer', lang)}
                        </span>
                      </div>

                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 truncate">
                          {regionSummary} · {secondaryMeta}
                        </p>
                        <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white mt-0.5 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                          {platform.brand}
                        </h3>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                      <div className="tabular-nums">
                        <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                          {t(lang, 'fromPrice')}
                        </div>
                        <div className="font-mono text-sm font-bold text-zinc-950 dark:text-white">
                          {formatCurrencyAmount(minDisplayPrice, currency, lang)}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 group-hover:bg-amber-500 group-hover:text-zinc-950 transition-colors">
                        <span>{t(lang, 'viewOffersBtn')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {lang === 'es'
                  ? 'Ninguna plataforma coincide con tu búsqueda.'
                  : 'Aucune plateforme ne correspond à votre recherche.'}
              </p>
            </div>
          )}

          {directMatchingOffers.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-500" />
                  <span>{t(lang, 'matchingOffersTitle')}</span>
                </h2>
                <span className="text-xs font-mono text-zinc-500 tabular-nums">
                  {directMatchingOffers.length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {directMatchingOffers.map(renderOfferCard)}
              </div>
            </section>
          )}
        </div>
      ) : platformDetailItems.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {lang === 'es'
              ? 'Ninguna oferta disponible con estos filtros.'
              : 'Aucune offre ne correspond aux filtres sélectionnés.'}
          </p>
        </div>
      ) : mode === 'topup_game' ? (
        /* LEVEL 2A: TOPUP GAME grouped by Region -> Product Type/Section */
        <div className="space-y-8">
          {groupedGameRegions.map((regGroup) => (
            <section key={regGroup.region} className="space-y-4">
              <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
                <Globe2 className="w-4 h-4 text-amber-500" />
                <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                  {regGroup.region}
                </h3>
              </div>

              <div className="space-y-5">
                {regGroup.sections.map((secGroup) => (
                  <div key={secGroup.section} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        {t(lang, SECTION_LABEL_KEYS[secGroup.section])} ({secGroup.items.length})
                      </h4>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {secGroup.items.map(renderOfferCard)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* LEVEL 2B: GIFT CARDS grouped by Region & Face Currency */
        <div className="space-y-8">
          {groupedGiftCardRegions.map((grp) => (
            <section key={`${grp.region}__${grp.faceCurrency}`} className="space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-2">
                <div className="flex items-center gap-2">
                  <Globe2 className="w-4 h-4 text-amber-500" />
                  <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                    {grp.region} · {grp.faceCurrency}
                  </h3>
                </div>
                <span className="text-xs font-mono text-zinc-500 tabular-nums">
                  {formatCountWithUnit(grp.items.length, 'offer', lang)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {grp.items.map(renderOfferCard)}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
