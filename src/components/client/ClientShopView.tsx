import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Gamepad2,
  Gift,
  Globe2,
  Layers,
  Loader2,
  Search,
  Store,
  Tag,
} from 'lucide-react';
import {
  derivePlatformsFromCatalogItems,
  SERVICE_CATEGORIES,
} from '../../data/clientDefaults';
import type {
  ActiveCatalogCategory,
  AppLanguage,
  PublicCatalogItem,
  PublicPlatform,
  ServiceCategoryId,
  WalletCurrency,
} from '../../types/client';
import { formatCurrencyAmount, getPublicItemPricing } from '../../utils/clientMath';
import { buildPlatformBucketKey, TOPUP_GAME_SECTIONS } from '../../utils/hexzApi';
import { formatCountWithUnit } from '../../utils/catalogNormalization';
import { t, type TranslationKey } from '../../utils/i18n';
import {
  OFFER_LIST_PAGE_SIZE,
  PLATFORM_GRID_PAGE_SIZE,
} from '../../utils/listenerPlan';
import { PlatformLogoBadge } from './PlatformLogoBadge';

type HexzSection = 'recharge' | 'evo' | 'pass' | 'pin' | 'gift_card';

interface ClientShopViewProps {
  category: ServiceCategoryId;
  onChangeCategory: (category: ServiceCategoryId) => void;
  lang: AppLanguage;
  currency: WalletCurrency;
  catalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  initialFilter?: 'all' | 'promo' | 'new' | 'popular';
  initialQuery?: string;
  initialPlatformKey?: string;
  isCatalogCached?: boolean;
  platformHasMore?: Record<string, boolean>;
  onSelectProduct: (item: PublicCatalogItem) => void;
  onLoadPlatformOffers?: (platform: PublicPlatform, loadMore?: boolean) => Promise<void> | void;
  loadingPlatformKey?: string | null;
  onLoadCatalogSegment?: (
    segment: 'all' | 'promo' | 'new' | 'popular',
    reset?: boolean
  ) => Promise<void> | void;
  hasMoreCatalogOffers?: boolean;
  loadingMoreOffers?: boolean;
}

const SECTION_LABEL_KEYS: Record<HexzSection, TranslationKey> = {
  recharge: 'section_recharge',
  evo: 'section_evo',
  pass: 'section_pass',
  pin: 'section_pin',
  gift_card: 'section_gift_card',
};

function getPlatformMinDisplayPrice(
  platform: PublicPlatform,
  cheapestItem: PublicCatalogItem | undefined,
  currency: WalletCurrency
): number {
  if (cheapestItem) return getPublicItemPricing(cheapestItem, currency).effectivePrice;
  if (currency === 'DOP') return platform.minPriceDop ?? platform.minPriceUsd ?? 0;
  if (currency === 'HTG') return platform.minPriceHtg ?? platform.minPriceUsd ?? 0;
  return platform.minPriceUsd ?? 0;
}

export const ClientShopView: React.FC<ClientShopViewProps> = ({
  category,
  onChangeCategory,
  lang,
  currency,
  catalog,
  platforms,
  initialFilter = 'all',
  initialQuery = '',
  initialPlatformKey = '',
  isCatalogCached = false,
  platformHasMore,
  onSelectProduct,
  onLoadPlatformOffers,
  loadingPlatformKey = null,
  onLoadCatalogSegment,
  hasMoreCatalogOffers = false,
  loadingMoreOffers = false,
}) => {
  const isActiveCatalogCategory = category === 'topup_game' || category === 'gift_cards';
  const mode: ActiveCatalogCategory = category === 'gift_cards' ? 'gift_cards' : 'topup_game';
  const selectedCategoryDescriptor =
    SERVICE_CATEGORIES.find((c) => c.id === category) ?? SERVICE_CATEGORIES[0];
  const [selectedPlatformKey, setSelectedPlatformKey] = useState<string>(initialPlatformKey);
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<'all' | HexzSection>('all');
  const [faceCurrencyFilter, setFaceCurrencyFilter] = useState<string>('all');
  const [segmentFilter, setSegmentFilter] = useState<'all' | 'promo' | 'new' | 'popular'>(
    initialFilter
  );
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc'>('popular');
  const [visiblePlatformsLimit, setVisiblePlatformsLimit] = useState<number>(
    PLATFORM_GRID_PAGE_SIZE
  );
  const [visibleOffersLimit, setVisibleOffersLimit] = useState<number>(OFFER_LIST_PAGE_SIZE);
  const requestedPlatformLoadsRef = useRef<Set<string>>(new Set());
  const requestedSegmentsRef = useRef<Set<string>>(new Set());

  // Reset pagination when filters change
  useEffect(() => {
    setVisiblePlatformsLimit(PLATFORM_GRID_PAGE_SIZE);
    setVisibleOffersLimit(OFFER_LIST_PAGE_SIZE);
  }, [category, searchQuery, regionFilter, sectionFilter, faceCurrencyFilter, segmentFilter, sortBy]);

  useEffect(() => {
    setVisibleOffersLimit(OFFER_LIST_PAGE_SIZE);
  }, [selectedPlatformKey]);

  // Trigger progressive segment fetch when user picks promo/new/popular at Level 1
  useEffect(() => {
    if (!onLoadCatalogSegment || segmentFilter === 'all' || selectedPlatformKey) return;
    if (requestedSegmentsRef.current.has(segmentFilter)) return;
    requestedSegmentsRef.current.add(segmentFilter);
    void onLoadCatalogSegment(segmentFilter, true);
  }, [segmentFilter, selectedPlatformKey, onLoadCatalogSegment]);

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

  // Automatically lazy-load selected platform's offers when entering Level 2
  useEffect(() => {
    if (!selectedPlatform || !onLoadPlatformOffers) return;
    if (requestedPlatformLoadsRef.current.has(selectedPlatform.id)) return;
    const loadedCount = getItemsForPlatform(selectedPlatform).length;
    if (loadedCount >= Math.max(1, selectedPlatform.productCount)) return;
    requestedPlatformLoadsRef.current.add(selectedPlatform.id);
    void onLoadPlatformOffers(selectedPlatform);
  }, [selectedPlatform, onLoadPlatformOffers, itemsByPlatformKey]);

  const handleOpenPlatform = (platform: PublicPlatform) => {
    setSelectedPlatformKey(platform.id);
    setVisibleOffersLimit(OFFER_LIST_PAGE_SIZE);
    if (onLoadPlatformOffers && !requestedPlatformLoadsRef.current.has(platform.id)) {
      const loadedCount = getItemsForPlatform(platform).length;
      if (loadedCount < Math.max(1, platform.productCount)) {
        requestedPlatformLoadsRef.current.add(platform.id);
        void onLoadPlatformOffers(platform);
      }
    }
  };

  const availableRegions = useMemo(() => {
    const set = new Set<string>();
    if (selectedPlatform) {
      for (const r of selectedPlatform.regions) if (r) set.add(r);
      for (const item of getItemsForPlatform(selectedPlatform)) {
        if (item.region) set.add(item.region);
      }
    } else {
      for (const p of categoryPlatforms) {
        for (const r of p.regions) if (r) set.add(r);
      }
      for (const item of categoryItems) {
        if (item.region) set.add(item.region);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [selectedPlatform, categoryPlatforms, categoryItems, itemsByPlatformKey]);

  const availableSections = useMemo(() => {
    if (mode !== 'topup_game') return [] as HexzSection[];
    const set = new Set<HexzSection>();
    const addSec = (sec: string) => {
      if ((TOPUP_GAME_SECTIONS as readonly string[]).includes(sec)) {
        set.add(sec as HexzSection);
      }
    };
    if (selectedPlatform) {
      for (const s of selectedPlatform.sections) addSec(s);
      for (const item of getItemsForPlatform(selectedPlatform)) addSec(item.hexzSection);
    } else {
      for (const p of categoryPlatforms) {
        for (const s of p.sections) addSec(s);
      }
      for (const item of categoryItems) addSec(item.hexzSection);
    }
    return TOPUP_GAME_SECTIONS.filter((sec) => set.has(sec));
  }, [mode, selectedPlatform, categoryPlatforms, categoryItems, itemsByPlatformKey]);

  const availableFaceCurrencies = useMemo(() => {
    if (mode !== 'gift_cards') return [] as string[];
    const set = new Set<string>();
    if (selectedPlatform) {
      for (const fc of selectedPlatform.faceCurrencies) if (fc) set.add(fc.toUpperCase());
      for (const item of getItemsForPlatform(selectedPlatform)) {
        if (item.faceCurrency) set.add(item.faceCurrency.toUpperCase());
      }
    } else {
      for (const p of categoryPlatforms) {
        for (const fc of p.faceCurrencies) if (fc) set.add(fc.toUpperCase());
      }
      for (const item of categoryItems) {
        if (item.faceCurrency) set.add(item.faceCurrency.toUpperCase());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [mode, selectedPlatform, categoryPlatforms, categoryItems, itemsByPlatformKey]);

  // Filtered platforms for Level 1 Grid (supports both full catalog and progressive platform summaries)
  const filteredPlatforms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryPlatforms
      .map((platform) => {
        const pItems = getItemsForPlatform(platform);
        const isFullyLoaded =
          pItems.length > 0 && pItems.length >= Math.max(1, platform.productCount);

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

        let keep = matchingItems.length > 0;
        if (!isFullyLoaded) {
          if (segmentFilter !== 'all') {
            keep = matchingItems.length > 0;
          } else {
            const regionMatch =
              regionFilter === 'all' ||
              platform.regions.includes(regionFilter) ||
              matchingItems.length > 0;
            const sectionMatch =
              sectionFilter === 'all' ||
              platform.sections.includes(sectionFilter) ||
              matchingItems.length > 0;
            const fcMatch =
              faceCurrencyFilter === 'all' ||
              platform.faceCurrencies.some((fc) => fc.toUpperCase() === faceCurrencyFilter) ||
              matchingItems.length > 0;
            const queryMatch =
              !q ||
              platform.brand.toLowerCase().includes(q) ||
              platform.regions.some((r) => r.toLowerCase().includes(q)) ||
              platform.faceCurrencies.some((fc) => fc.toLowerCase().includes(q)) ||
              matchingItems.length > 0;
            keep = regionMatch && sectionMatch && fcMatch && queryMatch;
          }
        }

        const displayOfferCount =
          isFullyLoaded || segmentFilter !== 'all'
            ? matchingItems.length
            : platform.productCount || matchingItems.length;

        const cheapestItem =
          matchingItems.length > 0
            ? matchingItems.reduce<PublicCatalogItem | undefined>(
                (best, cur) =>
                  !best ||
                  getPublicItemPricing(cur, currency).effectivePrice <
                    getPublicItemPricing(best, currency).effectivePrice
                    ? cur
                    : best,
                undefined
              )
            : undefined;

        const minDisplayPrice = getPlatformMinDisplayPrice(platform, cheapestItem, currency);

        return {
          platform,
          matchingItems,
          isFullyLoaded,
          keep,
          displayOfferCount,
          minDisplayPrice,
        };
      })
      .filter((entry) => entry.keep)
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.minDisplayPrice - b.minDisplayPrice;
        if (sortBy === 'price_desc') return b.minDisplayPrice - a.minDisplayPrice;
        return (
          b.displayOfferCount - a.displayOfferCount ||
          a.platform.brand.localeCompare(b.platform.brand)
        );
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

  const visiblePlatformDetailItems = useMemo(
    () => platformDetailItems.slice(0, visibleOffersLimit),
    [platformDetailItems, visibleOffersLimit]
  );

  // Group Level 2 items strictly without ever merging region/currency/section variants
  const groupedGameRegions = useMemo(() => {
    if (mode !== 'topup_game' || !selectedPlatform) return [];
    const regionMap = new Map<string, Map<HexzSection, PublicCatalogItem[]>>();
    for (const item of visiblePlatformDetailItems) {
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
  }, [mode, selectedPlatform, visiblePlatformDetailItems]);

  const groupedGiftCardRegions = useMemo(() => {
    if (mode !== 'gift_cards' || !selectedPlatform) return [];
    const groupMap = new Map<string, { region: string; faceCurrency: string; items: PublicCatalogItem[] }>();
    for (const item of visiblePlatformDetailItems) {
      const reg = item.region || 'GLOBAL';
      const fc = (item.faceCurrency || 'USD').toUpperCase();
      const key = `${reg}__${fc}`;
      const existing = groupMap.get(key) ?? { region: reg, faceCurrency: fc, items: [] };
      existing.items.push(item);
      groupMap.set(key, existing);
    }
    return Array.from(groupMap.values());
  }, [mode, selectedPlatform, visiblePlatformDetailItems]);

  const loadedPlatformItemsCount = selectedPlatform
    ? getItemsForPlatform(selectedPlatform).length
    : 0;
  const hasMoreServerPlatformOffers = selectedPlatform
    ? platformHasMore?.[selectedPlatform.id] ??
      selectedPlatform.productCount > loadedPlatformItemsCount
    : false;

  const totalRegionsCount = useMemo(() => {
    const s = new Set<string>();
    for (const p of categoryPlatforms) {
      for (const r of p.regions) if (r) s.add(r);
    }
    for (const item of categoryItems) {
      if (item.region) s.add(item.region);
    }
    return s.size;
  }, [categoryPlatforms, categoryItems]);

  const totalCategoryOffersCount = useMemo(() => {
    const fromPlatforms = categoryPlatforms.reduce((sum, p) => sum + (p.productCount || 0), 0);
    return Math.max(categoryItems.length, fromPlatforms);
  }, [categoryPlatforms, categoryItems]);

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

  const selectedCategoryTitle =
    lang === 'es' ? selectedCategoryDescriptor.labelEs : selectedCategoryDescriptor.labelFr;
  const selectedCategorySubtitle =
    lang === 'es' ? selectedCategoryDescriptor.subtitleEs : selectedCategoryDescriptor.subtitleFr;
  const selectedCategoryStatus = selectedCategoryDescriptor.active
    ? t(lang, 'catActive')
    : lang === 'es'
    ? selectedCategoryDescriptor.statusTagEs || t(lang, 'catSoon')
    : selectedCategoryDescriptor.statusTagFr || t(lang, 'catSoon');

  return (
    <div className="space-y-6">
      {/* Unified Boutique Category Hub (All 6 Categories, Strict Separation) */}
      <section className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
              <Store className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h1 className="font-display text-base sm:text-lg font-extrabold text-zinc-950 dark:text-white tracking-tight">
                {t(lang, 'shopCategoriesTitle')}
              </h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {t(lang, 'shopCategoriesSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {SERVICE_CATEGORIES.map((cat) => {
            const isSelected = cat.id === category;
            const catTitle = lang === 'es' ? cat.labelEs : cat.labelFr;
            const catStatus = cat.active
              ? t(lang, 'catActive')
              : lang === 'es'
              ? cat.statusTagEs || t(lang, 'catSoon')
              : cat.statusTagFr || t(lang, 'catSoon');

            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onChangeCategory(cat.id)}
                className={`text-left rounded-xl p-2.5 sm:p-3 border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/12 border-amber-500 ring-1 ring-amber-500/40'
                    : cat.active
                    ? 'bg-zinc-50 dark:bg-[#0D0E12] border-zinc-200 dark:border-zinc-800 hover:border-amber-500/60'
                    : 'bg-zinc-100/70 dark:bg-[#09090B] border-zinc-200/80 dark:border-zinc-800/70 opacity-85 hover:opacity-100 hover:border-zinc-400 dark:hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-base sm:text-lg leading-none shrink-0 ${cat.active ? '' : 'grayscale'}`} aria-hidden="true">
                    {cat.emoji}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[8.5px] sm:text-[9px] font-semibold border whitespace-nowrap shrink-0 ${
                      cat.active
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700'
                    }`}
                  >
                    {catStatus}
                  </span>
                </div>
                <span
                  className={`font-display text-xs font-bold tracking-wide truncate ${
                    isSelected
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-zinc-900 dark:text-white'
                  }`}
                >
                  {catTitle}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Category Identity Banner (Zero Mixing) */}
      <section className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
              isActiveCatalogCategory
                ? 'bg-amber-500/15 border-amber-500/35'
                : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
            }`}
          >
            {category === 'topup_game' ? (
              <Gamepad2 className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            ) : category === 'gift_cards' ? (
              <Gift className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            ) : (
              <span className="text-2xl" aria-hidden="true">
                {selectedCategoryDescriptor.emoji}
              </span>
            )}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-zinc-950 dark:text-white tracking-tight">
                {category === 'topup_game'
                  ? t(lang, 'topupGameTitle')
                  : category === 'gift_cards'
                  ? t(lang, 'giftCardsTitle')
                  : selectedCategoryTitle}
              </h2>
              {!isActiveCatalogCategory && (
                <span className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-300 dark:border-zinc-700">
                  {selectedCategoryStatus}
                </span>
              )}
              {isActiveCatalogCategory && isCatalogCached && (
                <span
                  data-testid="shop-price-unconfirmed"
                  className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300"
                >
                  {t(lang, 'priceUnconfirmedBadge')}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              {category === 'topup_game'
                ? t(lang, 'topupGameSubtitle')
                : category === 'gift_cards'
                ? t(lang, 'giftCardsSubtitle')
                : selectedCategorySubtitle}
            </p>
          </div>
        </div>

        {isActiveCatalogCategory ? (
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
                {totalCategoryOffersCount}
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
        ) : (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold shrink-0">
            <Clock className="w-3.5 h-3.5" />
            <span>{selectedCategoryStatus}</span>
          </div>
        )}
      </section>

      {!isActiveCatalogCategory ? (
        <section className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-3xl">
            <span aria-hidden="true">{selectedCategoryDescriptor.emoji}</span>
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
              {selectedCategoryTitle} · {t(lang, 'comingSoonTitle')}
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {t(lang, 'comingSoonDesc')}
            </p>
            <p className="text-xs font-mono text-amber-600 dark:text-amber-400 pt-1">
              {selectedCategorySubtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onChangeCategory('topup_game')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>{t(lang, 'exploreTopupGameBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeCategory('gift_cards')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-700 transition-colors cursor-pointer"
            >
              <Gift className="w-4 h-4 text-amber-400" />
              <span>{t(lang, 'exploreGiftCardsBtn')}</span>
            </button>
          </div>
        </section>
      ) : (
        <>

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

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
            {isCatalogCached && (
              <span className="px-2 py-0.5 rounded bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                {t(lang, 'priceUnconfirmedBadge')}
              </span>
            )}
            <span>
              {loadedPlatformItemsCount > 0 && selectedPlatform.productCount > loadedPlatformItemsCount
                ? `${loadedPlatformItemsCount} / ${selectedPlatform.productCount} ${t(lang, 'offersCountLabel')}`
                : formatCountWithUnit(
                    platformDetailItems.length > 0
                      ? platformDetailItems.length
                      : selectedPlatform.productCount,
                    'offer',
                    lang
                  )}
            </span>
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
      {categoryPlatforms.length === 0 && categoryItems.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {t(lang, 'noHexzProductsYet')}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {t(lang, 'noHexzProductsHint')}
          </p>
        </div>
      ) : !selectedPlatform ? (
        /* LEVEL 1: Paginated Platform Grid + Optional Direct Search Results */
        <div className="space-y-8">
          {filteredPlatforms.length > 0 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredPlatforms
                  .slice(0, visiblePlatformsLimit)
                  .map(({ platform, matchingItems, isFullyLoaded, displayOfferCount, minDisplayPrice }) => {
                    const regionsSet = isFullyLoaded
                      ? new Set(matchingItems.map((i) => i.region))
                      : new Set(
                          platform.regions.length > 0
                            ? platform.regions
                            : matchingItems.map((i) => i.region)
                        );
                    const regionSummary =
                      regionsSet.size === 1
                        ? Array.from(regionsSet)[0]
                        : formatCountWithUnit(regionsSet.size, 'region', lang);
                    const secondaryMeta = isFullyLoaded
                      ? mode === 'topup_game'
                        ? Array.from(new Set(matchingItems.map((i) => i.hexzSection.toUpperCase()))).join(' · ')
                        : Array.from(new Set(matchingItems.map((i) => i.faceCurrency || 'USD'))).join(' · ')
                      : mode === 'topup_game'
                      ? (platform.sections.length > 0
                          ? platform.sections
                          : Array.from(new Set(matchingItems.map((i) => i.hexzSection)))
                        )
                          .map((s) => s.toUpperCase())
                          .join(' · ')
                      : (platform.faceCurrencies.length > 0
                          ? platform.faceCurrencies
                          : Array.from(new Set(matchingItems.map((i) => i.faceCurrency || 'USD')))
                        ).join(' · ');

                    return (
                      <button
                        key={platform.id}
                        type="button"
                        onClick={() => handleOpenPlatform(platform)}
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
                              {formatCountWithUnit(displayOfferCount, 'offer', lang)}
                            </span>
                          </div>

                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 truncate">
                              {regionSummary}
                              {secondaryMeta ? ` · ${secondaryMeta}` : ''}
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

              {filteredPlatforms.length > visiblePlatformsLimit && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setVisiblePlatformsLimit((prev) => prev + PLATFORM_GRID_PAGE_SIZE)
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-amber-500 cursor-pointer"
                  >
                    <span>
                      {t(lang, 'loadMorePlatforms')} ({visiblePlatformsLimit} / {filteredPlatforms.length})
                    </span>
                  </button>
                </div>
              )}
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
              {onLoadCatalogSegment && hasMoreCatalogOffers && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMoreOffers}
                    onClick={() => void onLoadCatalogSegment(segmentFilter, false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-amber-500 disabled:opacity-50 cursor-pointer"
                  >
                    {loadingMoreOffers && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />}
                    <span>{t(lang, 'loadMoreOffers')}</span>
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      ) : loadingPlatformKey === selectedPlatform.id && platformDetailItems.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-amber-500 mx-auto" />
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {t(lang, 'loadingOffers')}
          </p>
        </div>
      ) : platformDetailItems.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {lang === 'es'
              ? 'Ninguna oferta disponible con estos filtros.'
              : 'Aucune offre ne correspond aux filtres sélectionnés.'}
          </p>
          {hasMoreServerPlatformOffers && onLoadPlatformOffers && (
            <button
              type="button"
              disabled={loadingPlatformKey === selectedPlatform.id}
              onClick={() => void onLoadPlatformOffers(selectedPlatform, true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {loadingPlatformKey === selectedPlatform.id && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>
                {t(lang, 'loadMoreServerOffers')} ({loadedPlatformItemsCount} / {selectedPlatform.productCount})
              </span>
            </button>
          )}
        </div>
      ) : mode === 'topup_game' ? (
        /* LEVEL 2A: TOPUP GAME grouped by Region -> Product Type/Section */
        <div className="space-y-8">
          {loadingPlatformKey === selectedPlatform.id && (
            <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t(lang, 'loadingOffers')}</span>
            </div>
          )}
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

          {(platformDetailItems.length > visibleOffersLimit ||
            (hasMoreServerPlatformOffers && onLoadPlatformOffers)) && (
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {platformDetailItems.length > visibleOffersLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleOffersLimit((prev) => prev + OFFER_LIST_PAGE_SIZE)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-amber-500 cursor-pointer"
                >
                  <span>
                    {t(lang, 'loadMoreOffers')} ({Math.min(visibleOffersLimit, platformDetailItems.length)} / {platformDetailItems.length})
                  </span>
                </button>
              )}
              {hasMoreServerPlatformOffers && onLoadPlatformOffers && (
                <button
                  type="button"
                  disabled={loadingPlatformKey === selectedPlatform.id}
                  onClick={() => {
                    setVisibleOffersLimit((prev) => prev + 150);
                    void onLoadPlatformOffers(selectedPlatform, true);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {loadingPlatformKey === selectedPlatform.id && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {t(lang, 'loadMoreServerOffers')} ({loadedPlatformItemsCount} / {selectedPlatform.productCount})
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        /* LEVEL 2B: GIFT CARDS grouped by Region & Face Currency */
        <div className="space-y-8">
          {loadingPlatformKey === selectedPlatform.id && (
            <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t(lang, 'loadingOffers')}</span>
            </div>
          )}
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

          {(platformDetailItems.length > visibleOffersLimit ||
            (hasMoreServerPlatformOffers && onLoadPlatformOffers)) && (
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {platformDetailItems.length > visibleOffersLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleOffersLimit((prev) => prev + OFFER_LIST_PAGE_SIZE)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-amber-500 cursor-pointer"
                >
                  <span>
                    {t(lang, 'loadMoreOffers')} ({Math.min(visibleOffersLimit, platformDetailItems.length)} / {platformDetailItems.length})
                  </span>
                </button>
              )}
              {hasMoreServerPlatformOffers && onLoadPlatformOffers && (
                <button
                  type="button"
                  disabled={loadingPlatformKey === selectedPlatform.id}
                  onClick={() => {
                    setVisibleOffersLimit((prev) => prev + 150);
                    void onLoadPlatformOffers(selectedPlatform, true);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {loadingPlatformKey === selectedPlatform.id && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {t(lang, 'loadMoreServerOffers')} ({loadedPlatformItemsCount} / {selectedPlatform.productCount})
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};
