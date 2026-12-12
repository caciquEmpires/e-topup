import { ordersDemo } from '../../ordersDemo';
import { StudioShelf } from './StudioShelf';
import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Clock,
  Globe,
  Loader2,
  LogIn,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import {
  fetchStripeReturnStatus,
  markClientNotificationRead,
  type StripeReturnStatusResponse,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  AppTheme,
  ClientDeposit,
  ClientLedgerEntry,
  ClientNotification,
  ClientOrder,
  ClientProfile,
  ClientSession,
  ClientWallet,
  DepositMethod,
  PublicCatalogItem,
  PublicPlatform,
  ServiceCategoryId,
  StoreSettings,
  WalletCurrency,
} from '../../types/client';
import type { WalletCard, WalletCardStatus } from '../../types/receipt';
import { WALLET_CURRENCIES } from '../../utils/clientMath';
import { pickSmartShopCategory } from '../../utils/catalogNormalization';
import { t } from '../../utils/i18n';
import type { WalletQrPayload } from '../../utils/walletQr';
import { EtopupLogo } from '../EtopupLogo';
import { OfflineIndicator } from '../OfflineIndicator';
import { PWAInstallButton } from '../PWAInstallButton';
import { ClientHomeView } from './ClientHomeView';

const ClientAccountView = React.lazy(() => import('./ClientAccountView').then(m => ({ default: m.ClientAccountView })));
const ClientOrdersView = React.lazy(() => import('./ClientOrdersView').then(m => ({ default: m.ClientOrdersView })));
const ClientRewardsView = React.lazy(() => import('./ClientRewardsView').then(m => ({ default: m.ClientRewardsView })));
const ClientShopView = React.lazy(() => import('./ClientShopView').then(m => ({ default: m.ClientShopView })));
const ClientWalletView = React.lazy(() => import('./ClientWalletView').then(m => ({ default: m.ClientWalletView })));
const ProductCheckoutModal = React.lazy(() => import('./ProductCheckoutModal').then(m => ({ default: m.ProductCheckoutModal })));

export type ClientTab =
  | 'home'
  | 'shop'
  | 'wallet'
  | 'orders'
  | 'rewards'
  | 'account';

export interface StripeCheckoutReturnInfo {
  outcome: 'success' | 'cancel';
  flow: 'wallet_topup' | 'client_product' | 'guest_product';
  txRef: string;
  txId: string;
  sessionId: string;
}

interface ClientPortalProps {
  lang: AppLanguage;
  theme: AppTheme;
  onStudioTheme: (theme?: AppTheme) => void;
  currency: WalletCurrency;
  user: User | null;
  isAdmin: boolean;
  clientPreviewLocked: boolean;
  profile: ClientProfile | null;
  settings: StoreSettings;
  catalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  depositMethods: DepositMethod[];
  wallets: Record<WalletCurrency, ClientWallet> | null;
  deposits: ClientDeposit[];
  orders: ClientOrder[];
  ledger: ClientLedgerEntry[];
  notifications: ClientNotification[];
  sessions: ClientSession[];
  walletCards: WalletCard[];
  walletFeedback: string | null;
  walletError: string | null;
  initialTab?: ClientTab;
  initialWalletSubTab?: 'balances' | 'ledger' | 'qrcards';
  stripeReturnInfo?: { outcome: 'success' | 'cancel'; topupId: string } | null;
  onDismissStripeReturn?: () => void;
  stripeCheckoutReturn?: StripeCheckoutReturnInfo | null;
  onDismissStripeCheckoutReturn?: () => void;
  catalogFromCache?: boolean;
  forceLiveVerification?: boolean;
  platformHasMore?: Record<string, boolean>;
  onVerifiedCatalogItem?: (liveItem: PublicCatalogItem) => void;
  onTabChange?: (tab: ClientTab) => void;
  onLoadPlatformOffers?: (platform: PublicPlatform, loadMore?: boolean) => Promise<void> | void;
  loadingPlatformKey?: string | null;
  onLoadCatalogSegment?: (
    segment: 'all' | 'promo' | 'new' | 'popular',
    reset?: boolean
  ) => Promise<void> | void;
  hasMoreCatalogOffers?: boolean;
  loadingMoreOffers?: boolean;
  onChangeLanguage: (lang: AppLanguage) => void;
  onChangeTheme: (theme: AppTheme) => void;
  onChangeCurrency: (cur: WalletCurrency) => void;
  onRequireSignIn: () => void;
  onSignOut: () => void;
  onEnterAdminWorkspace?: () => void;
  onClaimWalletCard: (payload: WalletQrPayload) => Promise<void> | void;
  onToggleWalletCardStatus: (cardId: string, next: WalletCardStatus) => Promise<void> | void;
  onDeleteWalletCard: (cardId: string) => Promise<void> | void;
}

export const ClientPortal: React.FC<ClientPortalProps> = ({
  lang,
  theme,
  currency,
  user,
  isAdmin,
  clientPreviewLocked,
  profile,
  settings,
  catalog,
  platforms,
  depositMethods,
  wallets,
  deposits,
  orders,
  ledger,
  notifications,
  sessions,
  walletCards,
  walletFeedback,
  walletError,
  initialTab = 'home',
  initialWalletSubTab = 'balances',
  stripeReturnInfo = null,
  onDismissStripeReturn,
  stripeCheckoutReturn = null,
  onDismissStripeCheckoutReturn,
  catalogFromCache = false,
  forceLiveVerification = false,
  platformHasMore,
  onVerifiedCatalogItem,
  onTabChange,
  onLoadPlatformOffers,
  loadingPlatformKey,
  onLoadCatalogSegment,
  hasMoreCatalogOffers,
  loadingMoreOffers,
  onChangeLanguage,
  onChangeTheme,
  onStudioTheme,
  onChangeCurrency,
  onRequireSignIn,
  onSignOut,
  onEnterAdminWorkspace,
  onClaimWalletCard,
  onToggleWalletCardStatus,
  onDeleteWalletCard,
}) => {
  const [activeTab, setActiveTab] = useState<ClientTab>(initialTab);
  const [walletSubTab, setWalletSubTab] = useState<'balances' | 'ledger' | 'qrcards'>(
    initialWalletSubTab
  );
  const [shopParams, setShopParams] = useState<{
    category: ServiceCategoryId;
    filter: 'all' | 'promo' | 'new' | 'popular';
    query: string;
    key: number;
  }>({ category: 'topup_game', filter: 'all', query: '', key: 0 });

  const [selectedProduct, setSelectedProduct] = useState<PublicCatalogItem | null>(null);
  const [initialReceiptOrderId, setInitialReceiptOrderId] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [stripeCheckoutStatus, setStripeCheckoutStatus] =
    useState<StripeReturnStatusResponse | null>(null);
  const [stripeCheckoutLoading, setStripeCheckoutLoading] = useState(false);

  useEffect(() => {
    if (!stripeCheckoutReturn) {
      setStripeCheckoutStatus(null);
      return;
    }
    let cancelled = false;
    setStripeCheckoutLoading(true);
    void fetchStripeReturnStatus({
      sessionId: stripeCheckoutReturn.sessionId || undefined,
      txRef: stripeCheckoutReturn.txRef || undefined,
      outcome: stripeCheckoutReturn.outcome,
    })
      .then((res) => {
        if (!cancelled) setStripeCheckoutStatus(res);
      })
      .catch(() => {
        if (!cancelled) {
          setStripeCheckoutStatus({
            verificationStatus:
              stripeCheckoutReturn.outcome === 'cancel'
                ? 'CANCELLED'
                : 'PENDING_ADMIN_VERIFICATION',
            internalRef: stripeCheckoutReturn.txRef || null,
            flow: stripeCheckoutReturn.flow,
            sessionId: stripeCheckoutReturn.sessionId || null,
            manualVerificationRequired: true,
            walletCredited: false,
            hexzTriggered: false,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setStripeCheckoutLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stripeCheckoutReturn]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    onTabChange?.(activeTab);
  }, [activeTab, onTabChange]);

  useEffect(() => {
    setWalletSubTab(initialWalletSubTab);
  }, [initialWalletSubTab]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleNavigateShop = (opts?: {
    category?: ServiceCategoryId;
    filter?: 'all' | 'promo' | 'new' | 'popular';
    query?: string;
  }) => {
    const isUpcomingCategory =
      opts?.category != null &&
      opts.category !== 'topup_game' &&
      opts.category !== 'gift_cards';
    let targetCategory: ServiceCategoryId;
    if (isUpcomingCategory) {
      targetCategory = opts!.category!;
    } else if (opts?.category === 'gift_cards' || opts?.category === 'topup_game') {
      targetCategory = opts.category;
    } else {
      targetCategory = pickSmartShopCategory(catalog, opts);
      const q = (opts?.query || '').trim().toLowerCase();
      if (q && targetCategory === 'topup_game') {
        const hasCatalogGame = catalog.some(
          (i) =>
            i.published &&
            i.category === 'topup_game' &&
            (i.brand.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q))
        );
        if (!hasCatalogGame) {
          const platGame = platforms.some(
            (p) => p.published && p.category === 'topup_game' && p.brand.toLowerCase().includes(q)
          );
          const platGift = platforms.some(
            (p) => p.published && p.category === 'gift_cards' && p.brand.toLowerCase().includes(q)
          );
          if (!platGame && platGift) targetCategory = 'gift_cards';
        }
      }
    }
    setShopParams((prev) => ({
      category: targetCategory,
      filter: opts?.filter ?? 'all',
      query: opts?.query ?? '',
      key: prev.key + 1,
    }));
    setActiveTab('shop');
  };

  const navItems: Array<{ id: ClientTab; label: string }> = [
    { id: 'home', label: t(lang, 'navHome') },
    { id: 'shop', label: t(lang, 'navShop') },
    { id: 'wallet', label: t(lang, 'navWallet') },
    { id: 'orders', label: t(lang, 'navOrders') },
    { id: 'rewards', label: t(lang, 'navRewards') },
    { id: 'account', label: t(lang, 'navAccount') },
  ];

  const handleHeaderTabClick = (tabId: ClientTab) => {
    if (tabId === 'shop' && shopParams.key === 0) {
      handleNavigateShop();
      return;
    }
    setActiveTab(tabId);
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markClientNotificationRead(n.id)));
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 flex flex-col transition-colors">
      <OfflineIndicator lang={lang} />

      {/* Top Navigation Bar */}
      <header className="no-print sticky top-0 z-40 border-b border-zinc-200 dark:border-zinc-800/90 bg-white/95 dark:bg-[#0D0E12]/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('home');
            }}
            className="whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            <EtopupLogo variant="header" />
          </a>

          {/* Zone 2: Desktop Navigation Links */}
          <nav
            aria-label="Navigation boutique client"
            className="hidden lg:flex items-center gap-5 text-sm font-medium"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleHeaderTabClick(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 font-semibold'
                    : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Compact Functional Controls + Primary Auth/Admin Action */}
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <select
              value={currency}
              onChange={(e) => onChangeCurrency(e.target.value as WalletCurrency)}
              aria-label={t(lang, 'currencySelectLabel')}
              className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-zinc-900 dark:text-amber-300 focus:outline-none focus:border-amber-500 cursor-pointer"
            >
              {WALLET_CURRENCIES.map((cur) => (
                <option key={cur} value={cur}>
                  {cur}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => onChangeLanguage(lang === 'fr' ? 'es' : 'fr')}
              aria-label="Changer de langue"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-amber-500 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5 text-amber-500" />
              <span>{lang.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? t(lang, 'themeLight') : t(lang, 'themeDark')}
              className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-amber-500 cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-zinc-700" />
              )}
            </button>

            <PWAInstallButton lang={lang} />

            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  aria-label={t(lang, 'notificationsTitle')}
                  className="relative p-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-amber-500 cursor-pointer shrink-0"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-2xl p-3 space-y-2 z-50">
                    <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-2">
                      <span className="text-xs font-bold text-zinc-950 dark:text-white">
                        {t(lang, 'notificationsTitle')}
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          <CheckCheck className="w-3 h-3" />
                          <span>{t(lang, 'markAllRead')}</span>
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <p className="text-xs text-zinc-500 py-4 text-center">
                        {t(lang, 'noNotifications')}
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto space-y-1.5">
                        {notifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (!n.read) void markClientNotificationRead(n.id);
                              if (n.linkView === 'wallet') setActiveTab('wallet');
                              else if (n.linkView === 'orders') setActiveTab('orders');
                              else if (n.linkView === 'rewards') setActiveTab('rewards');
                              setNotifOpen(false);
                            }}
                            className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                              n.read
                                ? 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 opacity-75'
                                : 'bg-amber-500/8 border-amber-500/35'
                            }`}
                          >
                            <div className="font-bold text-zinc-900 dark:text-white">
                              {lang === 'es' ? n.titleEs : n.titleFr}
                            </div>
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                              {lang === 'es' ? n.bodyEs : n.bodyFr}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {isAdmin && !clientPreviewLocked && onEnterAdminWorkspace && (
              <button
                type="button"
                onClick={onEnterAdminWorkspace}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{t(lang, 'adminSpaceBtn')}</span>
              </button>
            )}

            {!user ? (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t(lang, 'signInGoogle')}</span>
                <span className="sm:hidden">Google</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserIcon className="w-3.5 h-3.5 text-amber-500" />
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {profile?.displayName || user.displayName || 'Compte'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile/Tablet Navigation Strip (< lg) */}
        <nav
          aria-label="Navigation mobile"
          className="lg:hidden border-t border-zinc-200 dark:border-zinc-800/80 px-3 py-1.5 flex items-center gap-1.5 text-xs font-medium overflow-x-auto"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleHeaderTabClick(item.id)}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
          {isAdmin && !clientPreviewLocked && onEnterAdminWorkspace && (
            <button
              type="button"
              onClick={onEnterAdminWorkspace}
              className="px-3 py-1.5 rounded-md bg-zinc-900 text-amber-400 border border-amber-500/40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t(lang, 'adminSpaceBtn')}
            </button>
          )}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {stripeCheckoutReturn && (
          <div
            role="status"
            data-testid="stripe-checkout-return-banner"
            className={`rounded-xl border p-4 text-xs flex flex-wrap items-start justify-between gap-4 ${
              stripeCheckoutReturn.outcome === 'cancel' ||
              stripeCheckoutStatus?.verificationStatus === 'CANCELLED' ||
              stripeCheckoutStatus?.verificationStatus === 'EXPIRED'
                ? 'bg-rose-500/10 border-rose-500/35 text-rose-900 dark:text-rose-200'
                : 'bg-amber-500/10 border-amber-500/40 text-amber-950 dark:text-amber-100'
            }`}
          >
            <div className="space-y-1.5 max-w-3xl">
              <div className="font-bold text-sm flex items-center gap-2">
                {stripeCheckoutLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : stripeCheckoutReturn.outcome === 'cancel' ||
                  stripeCheckoutStatus?.verificationStatus === 'CANCELLED' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {stripeCheckoutReturn.outcome === 'cancel' ||
                  stripeCheckoutStatus?.verificationStatus === 'CANCELLED'
                    ? t(lang, 'stripeReturnCancelBannerTitle')
                    : t(lang, 'stripeReturnSuccessBannerTitle')}
                </span>
              </div>
              <p className="leading-relaxed opacity-95">
                {stripeCheckoutReturn.outcome === 'cancel' ||
                stripeCheckoutStatus?.verificationStatus === 'CANCELLED'
                  ? t(lang, 'stripeReturnCancelled')
                  : t(lang, 'stripeReturnPendingManual')}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] opacity-90">
                {(stripeCheckoutStatus?.internalRef || stripeCheckoutReturn.txRef) && (
                  <span>
                    Réf: <strong>{stripeCheckoutStatus?.internalRef || stripeCheckoutReturn.txRef}</strong>
                  </span>
                )}
                {(stripeCheckoutStatus?.stripeMode || stripeCheckoutReturn.sessionId.startsWith('cs_test_')) && (
                  <span>
                    Mode:{' '}
                    <strong>
                      {(stripeCheckoutStatus?.stripeMode ||
                        (stripeCheckoutReturn.sessionId.startsWith('cs_live_') ? 'live' : 'test')
                      ).toUpperCase()}
                    </strong>
                  </span>
                )}
                {stripeCheckoutStatus?.paymentStatus && (
                  <span>
                    Stripe: <strong>{stripeCheckoutStatus.paymentStatus}</strong>
                  </span>
                )}
                {typeof stripeCheckoutStatus?.amountUsd === 'number' &&
                  stripeCheckoutStatus.amountUsd > 0 && (
                    <span>
                      Total: <strong>${stripeCheckoutStatus.amountUsd.toFixed(2)} USD</strong>
                    </span>
                  )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {stripeCheckoutReturn.outcome !== 'cancel' && (
                <button
                  type="button"
                  disabled={stripeCheckoutLoading}
                  onClick={async () => {
                    setStripeCheckoutLoading(true);
                    try {
                      const next = await fetchStripeReturnStatus({
                        sessionId: stripeCheckoutReturn.sessionId || undefined,
                        txRef: stripeCheckoutReturn.txRef || undefined,
                        outcome: stripeCheckoutReturn.outcome,
                      });
                      setStripeCheckoutStatus(next);
                    } catch {
                      // Keep existing state safely
                    } finally {
                      setStripeCheckoutLoading(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/80 dark:bg-zinc-900 border border-current/25 font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${stripeCheckoutLoading ? 'animate-spin' : ''}`}
                  />
                  <span>{t(lang, 'stripeRefreshStatusBtn')}</span>
                </button>
              )}
              {onDismissStripeCheckoutReturn && (
                <button
                  type="button"
                  onClick={onDismissStripeCheckoutReturn}
                  className="px-2.5 py-1.5 rounded-lg underline cursor-pointer font-semibold"
                >
                  {lang === 'es' ? 'Cerrar' : 'Fermer'}
                </button>
              )}
            </div>
          </div>
        )}

        {ordersDemo && user && (
          <div hidden={activeTab !== 'home'}>
            <StudioShelf key={JSON.stringify([user.uid,lang])} user={user} lang={lang}
              onTheme={onStudioTheme} openShop={category => handleNavigateShop({category})} />
          </div>
        )}
        {activeTab === 'home' && (
          <ClientHomeView
            lang={lang}
            currency={currency}
            settings={settings}
            catalog={catalog}
            wallets={wallets}
            isSignedIn={Boolean(user)}
            isCatalogCached={catalogFromCache}
            onNavigateShop={handleNavigateShop}
            onNavigateWallet={() => setActiveTab('wallet')}
            onSelectProduct={(item) => setSelectedProduct(item)}
          />
        )}

        <React.Suspense fallback={<p role="status">{lang === 'es' ? 'Cargando…' : 'Chargement…'}</p>}>
        {activeTab === 'shop' && (
          <ClientShopView
            key={`shop_${shopParams.category}_${shopParams.key}`}
            category={shopParams.category}
            onChangeCategory={(cat) =>
              setShopParams((prev) => ({
                category: cat,
                filter: 'all',
                query: '',
                key: prev.key + 1,
              }))
            }
            lang={lang}
            currency={currency}
            catalog={catalog}
            platforms={platforms}
            initialFilter={shopParams.filter}
            initialQuery={shopParams.query}
            isCatalogCached={catalogFromCache}
            platformHasMore={platformHasMore}
            onSelectProduct={(item) => setSelectedProduct(item)}
            onLoadPlatformOffers={onLoadPlatformOffers}
            loadingPlatformKey={loadingPlatformKey}
            onLoadCatalogSegment={onLoadCatalogSegment}
            hasMoreCatalogOffers={hasMoreCatalogOffers}
            loadingMoreOffers={loadingMoreOffers}
          />
        )}

        {activeTab === 'wallet' && (
          <ClientWalletView
            lang={lang}
            user={user}
            profile={profile}
            settings={settings}
            activeCurrency={currency}
            onChangeCurrency={onChangeCurrency}
            wallets={wallets}
            depositMethods={depositMethods}
            deposits={deposits}
            ledger={ledger}
            walletCards={walletCards}
            walletFeedback={walletFeedback}
            walletError={walletError}
            onClaimWalletCard={onClaimWalletCard}
            onToggleWalletCardStatus={onToggleWalletCardStatus}
            onDeleteWalletCard={onDeleteWalletCard}
            onRequireSignIn={onRequireSignIn}
            initialSubTab={walletSubTab}
            stripeReturnInfo={stripeReturnInfo}
            onDismissStripeReturn={onDismissStripeReturn}
          />
        )}

        {activeTab === 'orders' && (
          <ClientOrdersView
            lang={lang}
            user={user}
            orders={orders}
            settings={settings}
            catalog={catalog}
            initialReceiptOrderId={initialReceiptOrderId}
            onRequireSignIn={onRequireSignIn}
          />
        )}

        {activeTab === 'rewards' && (
          <ClientRewardsView
            lang={lang}
            user={user}
            profile={profile}
            wallets={wallets}
            settings={settings}
            onRequireSignIn={onRequireSignIn}
          />
        )}

        {activeTab === 'account' && (
          <ClientAccountView
            lang={lang}
            theme={theme}
            user={user}
            profile={profile}
            sessions={sessions}
            onChangeLanguage={onChangeLanguage}
            onChangeTheme={onChangeTheme}
            onChangeCurrency={onChangeCurrency}
            onRequireSignIn={onRequireSignIn}
            onSignOut={onSignOut}
          />
        )}
        </React.Suspense>
      </main>

      {/* Clean Footer */}
      <footer className="no-print border-t border-zinc-200 dark:border-zinc-800/80 py-6 px-4 sm:px-6 text-xs text-zinc-500">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <span>E-TOPUP · {t(lang, 'brandTagline')}</span>
          <span>
            {settings.supportEmail ? settings.supportEmail : 'E-TOPUP Digital Store'}
          </span>
        </div>
      </footer>

      {selectedProduct && (
      <React.Suspense fallback={<p role="status">{lang === 'es' ? 'Cargando…' : 'Chargement…'}</p>}>
      <ProductCheckoutModal
        item={selectedProduct}
        lang={lang}
        user={user}
        profile={profile}
        wallets={wallets}
        settings={settings}
        defaultCurrency={currency}
        isCatalogCached={catalogFromCache}
        forceLiveVerification={forceLiveVerification}
        onVerifiedCatalogItem={onVerifiedCatalogItem}
        onClose={() => setSelectedProduct(null)}
        onRequireSignIn={onRequireSignIn}
        onGoToWalletDeposit={(depCur) => {
          onChangeCurrency(depCur);
          setWalletSubTab('balances');
          setActiveTab('wallet');
        }}
        onOrderCompleted={(orderId) => {
          setInitialReceiptOrderId(orderId);
          setActiveTab('orders');
        }}
      />
      </React.Suspense>
      )}
    </div>
  );
};
