import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Flame,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
  Zap,
} from 'lucide-react';
import { SERVICE_CATEGORIES } from '../../data/clientDefaults';
import type {
  AppLanguage,
  ClientWallet,
  PublicCatalogItem,
  ServiceCategoryId,
  StoreSettings,
  WalletCurrency,
} from '../../types/client';
import { formatCurrencyAmount, getPublicItemPricing } from '../../utils/clientMath';
import { t } from '../../utils/i18n';
import { PlatformLogoBadge } from './PlatformLogoBadge';

interface ClientHomeViewProps {
  lang: AppLanguage;
  currency: WalletCurrency;
  settings: StoreSettings;
  catalog: PublicCatalogItem[];
  wallets: Record<WalletCurrency, ClientWallet> | null;
  isSignedIn: boolean;
  isCatalogCached?: boolean;
  onNavigateShop: (opts?: { category?: ServiceCategoryId; filter?: 'all' | 'promo' | 'new' | 'popular'; query?: string }) => void;
  onNavigateWallet: () => void;
  onSelectProduct: (item: PublicCatalogItem) => void;
}

export const ClientHomeView: React.FC<ClientHomeViewProps> = ({
  lang,
  currency,
  settings,
  catalog,
  wallets,
  isSignedIn,
  isCatalogCached = false,
  onNavigateShop,
  onNavigateWallet,
  onSelectProduct,
}) => {
  const [searchInput, setSearchInput] = useState('');

  const popularItems = useMemo(
    () => catalog.filter((i) => i.published && i.isPopular).slice(0, 4),
    [catalog]
  );
  const promoItems = useMemo(
    () => catalog.filter((i) => i.published && i.isPromo).slice(0, 4),
    [catalog]
  );
  const newItems = useMemo(
    () => catalog.filter((i) => i.published && i.isNew).slice(0, 4),
    [catalog]
  );

  const fallbackShowcase = useMemo(() => catalog.filter((i) => i.published).slice(0, 8), [catalog]);

  const activeBalance = wallets ? wallets[currency]?.balance ?? 0 : 0;

  const handleCategoryClick = (catId: ServiceCategoryId) => {
    onNavigateShop({ category: catId });
  };

  const renderProductCard = (item: PublicCatalogItem) => {
    const pricing = getPublicItemPricing(item, currency);
    return (
      <article
        key={item.id}
        className="group bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 hover:border-amber-500/60 rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors shadow-xs dark:shadow-none"
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <PlatformLogoBadge
              logoUrl={item.logoUrl}
              badgeEmoji={item.badgeEmoji || (item.category === 'topup_game' ? '🎮' : '🎁')}
              alt={item.brand}
              size="sm"
            />
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              {pricing.hasPromo && (
                <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 font-mono text-[10px] font-bold">
                  {t(lang, 'promoTag')}
                </span>
              )}
              {item.isNew && (
                <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 font-mono text-[10px] font-bold">
                  {t(lang, 'newTag')}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                  item.inStock
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700'
                }`}
              >
                {item.inStock ? t(lang, 'inStock') : t(lang, 'outOfStock')}
              </span>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {item.category === 'topup_game' ? 'TOPUP GAME' : 'GIFT CARD'} · {item.brand} · {item.region}
            </p>
            <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-white line-clamp-2 mt-0.5">
              {item.productName}
            </h3>
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
          <div className="tabular-nums">
            <div className="font-mono text-base font-bold text-zinc-900 dark:text-white">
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>{item.inStock ? t(lang, 'buyNow') : t(lang, 'unavailable')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-8">
      {/* Optional Admin Promo Banner */}
      {settings.promoBannerActive && (settings.promoBannerFr || settings.promoBannerEs) && (
        <div className="bg-amber-500/12 dark:bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2.5 font-medium">
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{lang === 'es' ? settings.promoBannerEs : settings.promoBannerFr}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateShop({ filter: 'all' })}
            className="font-semibold underline hover:text-amber-600 dark:hover:text-amber-100 shrink-0 cursor-pointer"
          >
            {t(lang, 'viewAll')}
          </button>
        </div>
      )}

      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-gradient-to-br from-white via-zinc-50 to-amber-50/40 dark:from-[#121318] dark:via-[#0D0E12] dark:to-[#18140C] p-6 sm:p-8 lg:p-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold">
              <Zap className="w-3.5 h-3.5" />
              <span>{t(lang, 'heroBadge')}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-zinc-950 dark:text-white leading-tight">
              {t(lang, 'heroTitle')}
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 max-w-2xl leading-relaxed">
              {t(lang, 'heroSubtitle')}
            </p>

            {/* Quick Search Bar + Separated Storefront Actions */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = searchInput.trim();
                const ql = q.toLowerCase();
                if (!ql) {
                  onNavigateShop({ category: 'topup_game' });
                  return;
                }
                const gameMatches = catalog.filter(
                  (c) =>
                    c.published &&
                    c.category === 'topup_game' &&
                    (c.brand.toLowerCase().includes(ql) || c.productName.toLowerCase().includes(ql))
                ).length;
                const giftMatches = catalog.filter(
                  (c) =>
                    c.published &&
                    c.category === 'gift_cards' &&
                    (c.brand.toLowerCase().includes(ql) || c.productName.toLowerCase().includes(ql))
                ).length;
                const matchedCategory =
                  giftMatches === 0 && gameMatches === 0
                    ? undefined
                    : giftMatches > gameMatches
                    ? 'gift_cards'
                    : 'topup_game';
                onNavigateShop({
                  category: matchedCategory,
                  query: q,
                });
              }}
              className="space-y-3 pt-2 max-w-2xl"
            >
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t(lang, 'searchPlaceholder')}
                  className="w-full bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 rounded-xl pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  <span>{t(lang, 'heroCtaBrowse')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateShop({ category: 'gift_cards', query: searchInput.trim() })
                  }
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-700 transition-colors cursor-pointer"
                >
                  <span>{t(lang, 'heroCtaGiftCards')}</span>
                  <ArrowRight className="w-4 h-4 text-amber-400" />
                </button>
              </div>
            </form>
          </div>

          {/* Right Summary Card: Multi-currency Wallet Snapshot */}
          <div className="lg:col-span-4 bg-white/90 dark:bg-[#0D0E12]/90 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 shadow-sm dark:shadow-none">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <Wallet className="w-4 h-4 text-amber-500" />
                <span>{t(lang, 'walletBalanceLabel')}</span>
              </div>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                {currency}
              </span>
            </div>

            <div className="font-mono text-2xl sm:text-3xl font-bold text-zinc-950 dark:text-white tabular-nums">
              {isSignedIn ? formatCurrencyAmount(activeBalance, currency, lang) : `0 ${currency}`}
            </div>

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-start gap-1.5 leading-snug">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>{t(lang, 'noCrossConvertNote')}</span>
            </p>

            <button
              type="button"
              onClick={onNavigateWallet}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-700 transition-colors cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-amber-400" />
              <span>{t(lang, 'heroCtaWallet')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 6 Structured Service Categories */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white">
              {t(lang, 'categoriesTitle')}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t(lang, 'categoriesSubtitle')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SERVICE_CATEGORIES.map((cat) => {
            const title = lang === 'es' ? cat.labelEs : cat.labelFr;
            const subtitle = lang === 'es' ? cat.subtitleEs : cat.subtitleFr;
            const statusLabel = cat.active
              ? t(lang, 'catActive')
              : lang === 'es'
              ? cat.statusTagEs || t(lang, 'catSoon')
              : cat.statusTagFr || t(lang, 'catSoon');

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryClick(cat.id)}
                className={`text-left rounded-xl p-4 border transition-all flex items-start gap-3.5 cursor-pointer ${
                  cat.active
                    ? 'bg-white dark:bg-[#111216] border-zinc-200 dark:border-zinc-800 hover:border-amber-500 shadow-xs dark:shadow-none'
                    : 'bg-zinc-100/70 dark:bg-[#0D0E12] border-zinc-200/80 dark:border-zinc-800/70 opacity-85 hover:border-amber-500/50 hover:opacity-100'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center text-2xl shrink-0 border ${
                    cat.active
                      ? 'bg-amber-500/12 border-amber-500/35'
                      : 'bg-zinc-200/70 dark:bg-zinc-900 border-zinc-300 dark:border-zinc-800 grayscale'
                  }`}
                >
                  <span aria-hidden="true">{cat.emoji}</span>
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-zinc-950 dark:text-white tracking-wide">
                      {title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border shrink-0 ${
                        cat.active
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">
                    {subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Popular Section */}
      {(popularItems.length > 0 || fallbackShowcase.length > 0) && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                <Flame className="w-5 h-5 text-amber-500" />
                <span>{t(lang, 'popularTitle')}</span>
              </h2>
              {isCatalogCached && (
                <span
                  data-testid="home-price-unconfirmed"
                  className="px-2 py-0.5 rounded bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-semibold"
                >
                  {t(lang, 'priceUnconfirmedBadge')}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onNavigateShop({ filter: 'popular' })}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {t(lang, 'viewAll')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(popularItems.length > 0 ? popularItems : fallbackShowcase.slice(0, 4)).map(
              renderProductCard
            )}
          </div>
        </section>
      )}

      {/* Promos Section */}
      {promoItems.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2">
              <Tag className="w-5 h-5 text-rose-500" />
              <span>{t(lang, 'promosTitle')}</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigateShop({ filter: 'promo' })}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {t(lang, 'viewAll')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {promoItems.map(renderProductCard)}
          </div>
        </section>
      )}

      {/* New Arrivals Section */}
      {newItems.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-sky-500" />
              <span>{t(lang, 'newTitle')}</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigateShop({ filter: 'new' })}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {t(lang, 'viewAll')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {newItems.map(renderProductCard)}
          </div>
        </section>
      )}
    </div>
  );
};
