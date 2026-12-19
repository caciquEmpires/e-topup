import {PWAInstallButton} from './components/PWAInstallButton';
import { applySupplierScan } from './utils/scanForm.ts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Eye, LogIn, LogOut, Store } from 'lucide-react';
import { readLegacyAdminView, type LegacyAdminView } from './components/admin/adminNavigation';
import type { AdminSubTab } from './components/admin/AdminOperationsView';
import {
  ClientPortal,
  type ClientTab,
  type StripeCheckoutReturnInfo,
} from './components/client/ClientPortal';
import { EtopupLogo } from './components/EtopupLogo';
import {
  DEFAULT_DEPOSIT_METHODS,
  DEFAULT_STORE_SETTINGS,
  buildFallbackPublicCatalog,
  derivePlatformsFromCatalogItems,
} from './data/clientDefaults';
import { INITIAL_SUPPLIER_CATALOG } from './data/initialCatalog';
import {
  addWalletCardInFirestore,
  auth,
  deleteCatalogItemInFirestore,
  deleteOrderFromFirestore,
  deleteWalletCardFromFirestore,
  ensureUserProfile,
  isFirestoreQuotaError,
  saveOrderToFirestore,
  signInWithGooglePopup,
  signOutUser,
  subscribeCatalogItems,
  subscribeOrders,
  subscribeWalletCards,
  upsertCatalogItemInFirestore,
  updateOrderStatusInFirestore,
  updateWalletCardStatusInFirestore,
} from './firebase';
import {
  ensureClientProfileAndWallets,
  fetchAdminHexzCatalogOnce,
  invalidateStorefrontCache,
  loadCatalogOffersPage,
  loadClientHomeShowcaseCached,
  loadDepositMethodsCached,
  loadPlatformOffersCached,
  loadPublicPlatformsCached,
  loadPublicStorefrontCached,
  subscribeAllClientsAdmin,
  subscribeClientDeposits,
  subscribeClientLedger,
  subscribeClientNotifications,
  subscribeClientOrders,
  subscribeClientProfile,
  subscribeClientSessions,
  subscribeClientWallets,
  subscribePromoCodesAdmin,
  subscribeStoreSettings,
  updateClientPreferences,
} from './services/clientFirestore';
import type {
  AdminHexzItem,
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
  PromoCode,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
  WalletCurrency,
} from './types/client';
import type {
  CatalogItem,
  GiftCardOrderForm,
  PaymentStatus,
  SavedOrder,
  ScanExtractionResult,
  WalletCard,
  WalletCardStatus,
} from './types/receipt';
import {
  canShowAdminWorkspace,
  isAdminUser,
  resolvePortalBootstrap,
} from './utils/accessControl';
import { WALLET_CURRENCIES } from './utils/clientMath';
import { reconcilePublicPlatformsFromCatalog } from './utils/catalogNormalization';
import {
  mergeHexzCatalogIntoStore,
  type HexzLikesOrder,
  type HexzOrderDetail,
  type HexzStatusPayload,
} from './utils/hexzApi';
import { fetchHexzCatalog, fetchHexzStatus } from './utils/hexzClient';
import {
  computeOrderTotals,
  computePvuForCurrency,
  generateReceiptNumber,
  parseOptionalNumber,
  validateOrderForm,
} from './utils/orderMath';
import {
  buildSavedOrderFromHexzLikesOrder,
  buildSavedOrderFromHexzOrder,
} from './utils/receiptCategory';
import { decodeWalletQrString, type WalletQrPayload } from './utils/walletQr';
import {
  readDepositMethodsIdbCache,
  readHomeShowcaseIdbCache,
  readPublicPlatformsIdbCache,
  readStorefrontIdbCache,
} from './utils/storefrontCacheDb';
import {
  OFFER_LIST_PAGE_SIZE,
  computeNextListenerLatches,
  createEmptyListenerLatches,
  mergeCatalogItems,
  mergePublicPlatformsProgressive,
  type ListenerLatches,
} from './utils/listenerPlan';
import {
  buildCatalogVersionKey,
  buildDepositMethodsVersionKey,
} from './utils/checkoutSecurity';
import { formatGoogleAuthError } from './utils/googleAuth';
import {
  canUseGoogleRedirectBridge,
  consumeGoogleRedirectOutcomeBridge,
  signInWithGoogleRedirectBridge,
} from './utils/googleAuthBridge';
import { t } from './utils/i18n';

type ActiveView = LegacyAdminView;

const LOCAL_CATALOG_KEY = 'etopup_giftcard_catalog_v2';
const LOCAL_ORDERS_KEY = 'etopup_giftcard_orders_v1';
const LOCAL_WALLET_KEY = 'etopup_giftcard_wallet_v1';
const CLIENT_SESSION_LOCK_KEY = 'etopup_client_only_lock_v1';
const AdminOperationsView = React.lazy(() => import('./components/admin/AdminOperationsView').then(m => ({ default: m.AdminOperationsView })));
const CatalogManagerView = React.lazy(() => import('./components/CatalogManagerView').then(m => ({ default: m.CatalogManagerView })));
const EWalletView = React.lazy(() => import('./components/EWalletView').then(m => ({ default: m.EWalletView })));
const OrderForm = React.lazy(() => import('./components/OrderForm').then(m => ({ default: m.OrderForm })));
const OrdersHistoryView = React.lazy(() => import('./components/OrdersHistoryView').then(m => ({ default: m.OrdersHistoryView })));
const ReceiptPreview = React.lazy(() => import('./components/ReceiptPreview').then(m => ({ default: m.ReceiptPreview })));
const SupplierScanModal = React.lazy(() => import('./components/SupplierScanModal').then(m => ({ default: m.SupplierScanModal })));
const HexzIntegrationModal = React.lazy(() => import('./components/HexzIntegrationModal').then(m => ({ default: m.HexzIntegrationModal })));

const LOCAL_LANG_KEY = 'etopup_lang_v1';
const LOCAL_THEME_KEY = 'etopup_theme_v1';
const LOCAL_CURRENCY_KEY = 'etopup_currency_v1';

function readStoredLang(): AppLanguage {
  try {
    const v = localStorage.getItem(LOCAL_LANG_KEY);
    return v === 'es' ? 'es' : 'fr';
  } catch {
    return 'fr';
  }
}

function readStoredTheme(): AppTheme {
  try {
    const v = localStorage.getItem(LOCAL_THEME_KEY);
    return v === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function readStoredCurrency(): WalletCurrency {
  try {
    const v = localStorage.getItem(LOCAL_CURRENCY_KEY) as WalletCurrency | null;
    return v && WALLET_CURRENCIES.includes(v) ? v : 'USD';
  } catch {
    return 'USD';
  }
}

function createInitialOrderForm(): GiftCardOrderForm {
  return {
    receiptNumber: generateReceiptNumber(),
    customerName: '',
    customerWhatsapp: '',
    customerEmail: '',
    customerOrderId: '',
    catalogItemId: '',
    isManualProduct: false,
    category: undefined,
    brand: '',
    productName: '',
    faceValue: '',
    currency: 'USD',
    region: 'US (Estados Unidos)',
    quantity: 1,
    giftCardCode: '',
    supplierPurchasePrice: '',
    unitSellingPrice: '',
    extraFees: '0',
    saleCurrency: 'USD',
    paymentMethod: 'MonCash',
    paymentStatus: 'PAYÉ',
    paymentReference: '',
    note: '',
    supplierOrderRef: '',
    supplierOrderDate: '',
    receiptOptions: {
      showSupplierRef: false,
      showRegionNotice: true,
      showWhatsappContact: true,
      showUnitBreakdown: true,
      showGiftCardCode: true,
      customFooterNote: 'Merci pour votre confiance — E-TOPUP',
    },
  };
}

function loadLocalCatalog(): CatalogItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CATALOG_KEY);
    if (!raw) return INITIAL_SUPPLIER_CATALOG;
    const parsed = JSON.parse(raw) as CatalogItem[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_SUPPLIER_CATALOG;
  } catch {
    return INITIAL_SUPPLIER_CATALOG;
  }
}

function loadLocalOrders(): SavedOrder[] {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedOrder[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadLocalWallet(): WalletCard[] {
  try {
    const raw = localStorage.getItem(LOCAL_WALLET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as WalletCard[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readInitialPortalBootstrap(embedded = false) {
  if (embedded || typeof window === 'undefined') {
    return {
      clientLocked: false,
      pendingClaimHref: null as string | null,
      requestedAdminGate: false,
      hasWalletClaimParam: false,
      stripeReturnInfo: null as { outcome: 'success' | 'cancel'; topupId: string } | null,
      stripeCheckoutReturn: null as StripeCheckoutReturnInfo | null,
    };
  }

  let storedLock = false;
  try {
    storedLock = sessionStorage.getItem(CLIENT_SESSION_LOCK_KEY) === '1';
  } catch {
    storedLock = false;
  }

  const boot = resolvePortalBootstrap({
    search: window.location.search,
    pathname: window.location.pathname,
    hash: window.location.hash,
    storedClientLock: storedLock,
  });

  const urlParams = new URLSearchParams(window.location.search);
  const rawStripeOutcome = urlParams.get('stripe_topup');
  const rawTopupId = (urlParams.get('topup_id') || '').trim();
  const stripeReturnInfo: { outcome: 'success' | 'cancel'; topupId: string } | null =
    (rawStripeOutcome === 'success' || rawStripeOutcome === 'cancel') &&
    /^[a-zA-Z0-9_-]{3,128}$/.test(rawTopupId)
      ? { outcome: rawStripeOutcome, topupId: rawTopupId }
      : null;

  const rawCheckoutOutcome = urlParams.get('stripe_checkout');
  const rawCheckoutFlow = urlParams.get('flow');
  const rawTxRef = (urlParams.get('tx_ref') || '').trim().slice(0, 64);
  const rawTxId = (urlParams.get('tx_id') || '').trim().slice(0, 128);
  const rawSessionId = (urlParams.get('session_id') || '').trim().slice(0, 160);
  const stripeCheckoutReturn: StripeCheckoutReturnInfo | null =
    rawCheckoutOutcome === 'success' || rawCheckoutOutcome === 'cancel'
      ? {
          outcome: rawCheckoutOutcome,
          flow:
            rawCheckoutFlow === 'wallet_topup' ||
            rawCheckoutFlow === 'client_product' ||
            rawCheckoutFlow === 'guest_product'
              ? rawCheckoutFlow
              : 'client_product',
          txRef: rawTxRef,
          txId: rawTxId,
          sessionId: rawSessionId,
        }
      : null;

  let pendingClaimHref: string | null = null;
  const hasWalletClaimParam = boot.walletClaimRaw !== null;
  if (
    boot.walletClaimRaw !== null ||
    rawStripeOutcome !== null ||
    rawTopupId !== '' ||
    rawCheckoutOutcome !== null ||
    rawCheckoutFlow !== null ||
    rawTxRef !== '' ||
    rawTxId !== '' ||
    rawSessionId !== ''
  ) {
    if (boot.walletClaimRaw !== null) {
      pendingClaimHref = window.location.href;
    }
    urlParams.delete('wallet_claim');
    urlParams.delete('stripe_topup');
    urlParams.delete('topup_id');
    urlParams.delete('stripe_checkout');
    urlParams.delete('flow');
    urlParams.delete('tx_ref');
    urlParams.delete('tx_id');
    urlParams.delete('session_id');
    const cleanQuery = urlParams.toString();
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    hashParams.delete('wallet_claim');
    const cleanHash = hashParams.toString();
    const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${
      cleanHash ? `#${cleanHash}` : ''
    }`;
    window.history.replaceState({}, '', nextUrl);
  }

  if (boot.clientLocked) {
    try {
      sessionStorage.setItem(CLIENT_SESSION_LOCK_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }

  return {
    clientLocked: boot.clientLocked,
    pendingClaimHref,
    requestedAdminGate: boot.requestedAdminGate,
    hasWalletClaimParam,
    stripeReturnInfo,
    stripeCheckoutReturn,
  };
}

interface EmbeddedWorkspace {
  uid: string;
  view: ActiveView;
  theme: AppTheme;
  subTab?: AdminSubTab;
  onNavigate: (view: ActiveView) => void;
}

export default function App({ workspace }: { workspace?: EmbeddedWorkspace }) {
  const [initialBoot] = useState(() => readInitialPortalBootstrap(Boolean(workspace)));
  const [clientPreviewLocked, setClientPreviewLocked] = useState<boolean>(
    initialBoot.clientLocked
  );
  const [adminPortalMode, setAdminPortalMode] = useState<'admin' | 'client'>(
    initialBoot.clientLocked ||
      initialBoot.stripeReturnInfo ||
      initialBoot.stripeCheckoutReturn
      ? 'client'
      : 'admin'
  );
  const [stripeReturnInfo, setStripeReturnInfo] = useState<{
    outcome: 'success' | 'cancel';
    topupId: string;
  } | null>(initialBoot.stripeReturnInfo);
  const [stripeCheckoutReturn, setStripeCheckoutReturn] =
    useState<StripeCheckoutReturnInfo | null>(initialBoot.stripeCheckoutReturn);
  const [pendingClaimHref, setPendingClaimHref] = useState<string | null>(
    initialBoot.pendingClaimHref
  );
  const [clientInitialTab, setClientInitialTab] = useState<ClientTab>(
    initialBoot.hasWalletClaimParam ||
      initialBoot.stripeReturnInfo ||
      initialBoot.stripeCheckoutReturn?.flow === 'wallet_topup'
      ? 'wallet'
      : 'home'
  );
  const [clientInitialWalletSubTab, setClientInitialWalletSubTab] = useState<
    'balances' | 'ledger' | 'qrcards'
  >(initialBoot.hasWalletClaimParam ? 'qrcards' : 'balances');

  const [legacyActiveView, setLegacyActiveView] = useState<ActiveView>(
    initialBoot.clientLocked ? 'ewallet' : readLegacyAdminView(window.location.search)
  );
  const activeView = workspace?.view ?? legacyActiveView;
  const setActiveView = workspace?.onNavigate ?? setLegacyActiveView;
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [walletCloudReady, setWalletCloudReady] = useState(false);
  const migratedLocalWalletUidRef = useRef<string | null>(null);
  const syncedPrefsUidRef = useRef<string | null>(null);

  // Client Language, Theme, Currency Preferences
  const [language, setLanguage] = useState<AppLanguage>(() => readStoredLang());
  const [studioTheme, setStudioTheme] = useState<AppTheme>();
  const [theme, setTheme] = useState<AppTheme>(() => readStoredTheme());
  const [preferredCurrency, setPreferredCurrency] = useState<WalletCurrency>(() =>
    readStoredCurrency()
  );
  const prefsRef = useRef({ language, theme, preferredCurrency });
  prefsRef.current = { language, theme, preferredCurrency };

  // Existing Admin States
  const [catalog, setCatalog] = useState<CatalogItem[]>(() => loadLocalCatalog());
  const [orders, setOrders] = useState<SavedOrder[]>(() => loadLocalOrders());
  const ordersRef = useRef<SavedOrder[]>(orders);
  ordersRef.current = orders;
  const [walletCards, setWalletCards] = useState<WalletCard[]>(() => loadLocalWallet());
  const [form, setForm] = useState<GiftCardOrderForm>(() => createInitialOrderForm());
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOrderDateIso, setEditingOrderDateIso] = useState<string | null>(null);
  const autoSaveInFlightRef = useRef(false);

  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [isHexzModalOpen, setIsHexzModalOpen] = useState(false);
  const [hexzStatus, setHexzStatus] = useState<HexzStatusPayload | null>(null);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [walletFeedback, setWalletFeedback] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [quotaWarning, setQuotaWarning] = useState(false);

  // Storefront & Client Platform States (hydrated asynchronously from IndexedDB for 0-read reloads)
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [storeSettingsReady, setStoreSettingsReady] = useState(false);
  const [depositMethods, setDepositMethods] = useState<DepositMethod[]>(DEFAULT_DEPOSIT_METHODS);
  const [publicCatalog, setPublicCatalog] = useState<PublicCatalogItem[]>(() =>
    buildFallbackPublicCatalog()
  );
  const [publicPlatforms, setPublicPlatforms] = useState<PublicPlatform[]>(() =>
    derivePlatformsFromCatalogItems(buildFallbackPublicCatalog())
  );
  const [clientProfile, setClientProfile] = useState<ClientProfile | null>(null);
  const [clientWallets, setClientWallets] = useState<
    Record<WalletCurrency, ClientWallet> | null
  >(null);
  const [clientDeposits, setClientDeposits] = useState<ClientDeposit[]>([]);
  const [clientOrders, setClientOrders] = useState<ClientOrder[]>([]);
  const [clientLedger, setClientLedger] = useState<ClientLedgerEntry[]>([]);
  const [clientNotifications, setClientNotifications] = useState<ClientNotification[]>([]);
  const [clientSessions, setClientSessions] = useState<ClientSession[]>([]);

  const [adminOpsSubTab, setAdminOpsSubTab] = useState<AdminSubTab>('catalog');
  const [clientActiveTab, setClientActiveTab] = useState<ClientTab>(
    initialBoot.hasWalletClaimParam || initialBoot.stripeReturnInfo ? 'wallet' : 'home'
  );
  const [fullCatalogLoaded, setFullCatalogLoaded] = useState<boolean>(false);
  const [catalogFromCache, setCatalogFromCache] = useState<boolean>(false);
  const [platformHasMore, setPlatformHasMore] = useState<Record<string, boolean>>({});
  const hasCloudCatalogRef = useRef<boolean>(false);
  const [loadingPlatformKey, setLoadingPlatformKey] = useState<string | null>(null);
  const [loadingMoreOffers, setLoadingMoreOffers] = useState<boolean>(false);
  const [hasMoreCatalogOffers, setHasMoreCatalogOffers] = useState<boolean>(false);
  const segmentCursorsRef = useRef<
    Record<'all' | 'promo' | 'new' | 'popular', QueryDocumentSnapshot<DocumentData> | null>
  >({ all: null, promo: null, new: null, popular: null });
  const [listenerLatches, setListenerLatches] = useState<ListenerLatches>(() =>
    createEmptyListenerLatches(null)
  );

  // Admin Storefront Operations States
  const [adminClientDeposits, setAdminClientDeposits] = useState<ClientDeposit[]>([]);
  const [adminClientOrders, setAdminClientOrders] = useState<ClientOrder[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [adminClients, setAdminClients] = useState<ClientProfile[]>([]);
  const [adminHexzCatalog, setAdminHexzCatalog] = useState<AdminHexzItem[]>([]);

  const receiptSectionRef = useRef<HTMLDivElement | null>(null);
  const formSectionRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = isAdminUser(user) && (!workspace || user?.uid === workspace.uid);
  const showAdminWorkspace = workspace
    ? isAdmin
    : canShowAdminWorkspace(user, clientPreviewLocked);
  const renderAdminShell = showAdminWorkspace && adminPortalMode === 'admin';

  // Apply Dark/Light theme class & HTML lang attribute
  useEffect(() => {
    const useDark = workspace ? workspace.theme === 'dark' : renderAdminShell || (studioTheme ?? theme) === 'dark';
    document.documentElement.classList.toggle('dark', useDark);
    document.documentElement.lang = language;
  }, [renderAdminShell, theme, studioTheme, language, workspace?.theme]);

  // Persist local fallback state when unauthenticated
  useEffect(() => {
    if (!user && !workspace) {
      try {
        localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(catalog));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [catalog, user, workspace?.uid]);

  useEffect(() => {
    if (!user && !workspace) {
      try {
        localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(orders));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [orders, user, workspace?.uid]);

  useEffect(() => {
    if (!user && !workspace) {
      try {
        localStorage.setItem(LOCAL_WALLET_KEY, JSON.stringify(walletCards));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [walletCards, user, workspace?.uid]);

  useEffect(() => {
    if (workspace) return;
    let cancelled = false;
    void consumeGoogleRedirectOutcomeBridge().then((outcome) => {
      if (cancelled) return;
      if (outcome.error) {
        setAuthError(
          formatGoogleAuthError(outcome.error, prefsRef.current.language, {
            canOfferRedirect: canUseGoogleRedirectBridge(),
          })
        );
      } else if (outcome.context === 'reauth' && outcome.user) {
        setWalletFeedback(t(prefsRef.current.language, 'redirectReauthSuccess'));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  // Listen to Firebase Auth state
  const verifiedWorkspaceUid = workspace?.uid;
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setWalletCloudReady(false);
      setAuthReady(true);
      if (nextUser) {
        if (verifiedWorkspaceUid && nextUser.uid !== verifiedWorkspaceUid) return;
        try {
          await ensureUserProfile(nextUser);
          await ensureClientProfileAndWallets(nextUser, prefsRef.current);
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            setQuotaWarning(true);
          } else {
            console.error(err);
          }
        }
      } else {
        migratedLocalWalletUidRef.current = null;
        syncedPrefsUidRef.current = null;
        segmentCursorsRef.current = { all: null, promo: null, new: null, popular: null };
        setHasMoreCatalogOffers(false);
        setClientProfile(null);
        setClientWallets(null);
        setClientDeposits([]);
        setClientOrders([]);
        setClientLedger([]);
        setClientNotifications([]);
        setClientSessions([]);
        setAdminClientDeposits([]);
        setAdminClientOrders([]);
        setPromoCodes([]);
        setAdminClients([]);
        setAdminHexzCatalog([]);
      }
    });
    return () => unsub();
  }, [verifiedWorkspaceUid]);

  // Single 1-doc listener for Store Settings (carries version timestamps for catalog cache)
  useEffect(() => {
    const unsubSettings = subscribeStoreSettings(
      (nextSettings, loadedFromCloud) => {
        setStoreSettings(nextSettings);
        if (loadedFromCloud) setStoreSettingsReady(true);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setQuotaWarning(true);
        } else {
          console.error('storeSettings/public error:', err);
        }
        setStoreSettingsReady(true);
      }
    );
    return () => unsubSettings();
  }, []);

  const catalogVersionKey = buildCatalogVersionKey(storeSettings);
  const depositVersionKey = buildDepositMethodsVersionKey(storeSettings);
  const hexzVersionKey = storeSettings.lastHexzSyncAtIso || 'default';
  const currentUid = user?.uid ?? null;

  // Monotonically update active listener latches so Admin <-> Client toggles preserve subscriptions
  useEffect(() => {
    setListenerLatches((prev) => {
      const next = computeNextListenerLatches(prev, {
        authReady,
        uid: currentUid,
        isAdmin,
        renderAdminShell,
        adminActiveView: activeView,
        adminOpsSubTab,
        clientActiveTab,
        hasPendingWalletClaim: Boolean(pendingClaimHref),
      });
      const same =
        prev.uid === next.uid &&
        prev.merchantCatalog === next.merchantCatalog &&
        prev.merchantOrders === next.merchantOrders &&
        prev.walletCards === next.walletCards &&
        prev.adminOpsCatalog === next.adminOpsCatalog &&
        prev.adminOpsDeposits === next.adminOpsDeposits &&
        prev.adminOpsOrders === next.adminOpsOrders &&
        prev.adminOpsPromos === next.adminOpsPromos &&
        prev.adminOpsClients === next.adminOpsClients &&
        prev.clientCore === next.clientCore &&
        prev.clientWalletData === next.clientWalletData &&
        prev.clientOrdersData === next.clientOrdersData &&
        prev.clientAccountData === next.clientAccountData &&
        prev.clientShopPlatforms === next.clientShopPlatforms;
      return same ? prev : next;
    });
  }, [
    authReady,
    currentUid,
    isAdmin,
    renderAdminShell,
    activeView,
    adminOpsSubTab,
    clientActiveTab,
    pendingClaimHref,
  ]);

  const applyCatalogChunk = useCallback(
    (items: PublicCatalogItem[], replaceFallback: boolean) => {
      if (items.length === 0) return;
      if (replaceFallback && !hasCloudCatalogRef.current) {
        hasCloudCatalogRef.current = true;
        setPublicCatalog(items);
      } else {
        hasCloudCatalogRef.current = true;
        setPublicCatalog((prev) => mergeCatalogItems(prev, items));
      }
    },
    []
  );

  // Instant IndexedDB hydration before storeSettings snapshot finishes (0 Firestore reads)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cachedFull = await readStorefrontIdbCache(renderAdminShell);
      if (cancelled) return;
      if (cachedFull) {
        if (cachedFull.catalog.length > 0) {
          hasCloudCatalogRef.current = true;
          setPublicCatalog(cachedFull.catalog);
          setFullCatalogLoaded(true);
          setCatalogFromCache(true);
        }
        if (cachedFull.platforms.length > 0) setPublicPlatforms(cachedFull.platforms);
        if (cachedFull.depositMethods.length > 0) setDepositMethods(cachedFull.depositMethods);
        return;
      }

      if (!renderAdminShell) {
        const [homeCached, platCached, methodsCached] = await Promise.all([
          readHomeShowcaseIdbCache(),
          readPublicPlatformsIdbCache(false),
          readDepositMethodsIdbCache(false),
        ]);
        if (cancelled) return;
        if (homeCached && homeCached.items.length > 0) {
          applyCatalogChunk(homeCached.items, true);
          setCatalogFromCache(true);
        }
        if (platCached && platCached.platforms.length > 0) {
          setPublicPlatforms(platCached.platforms);
        }
        if (methodsCached && methodsCached.depositMethods.length > 0) {
          setDepositMethods(methodsCached.depositMethods);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [renderAdminShell, applyCatalogChunk]);

  const refreshStorefrontAndAdminCatalog = async (forceRefresh = true) => {
    if (forceRefresh) {
      invalidateStorefrontCache();
      segmentCursorsRef.current = { all: null, promo: null, new: null, popular: null };
      setPlatformHasMore({});
    }
    const res = await loadPublicStorefrontCached({
      isAdminMode: renderAdminShell,
      catalogVersionKey,
      settingsVersionKey: depositVersionKey,
      forceRefresh,
      onQuotaError: () => setQuotaWarning(true),
    });
    hasCloudCatalogRef.current = true;
    setPublicCatalog(res.catalog);
    setPublicPlatforms(res.platforms);
    setDepositMethods(res.depositMethods);
    setFullCatalogLoaded(true);
    setCatalogFromCache(res.fromCache);
    if (forceRefresh && !res.fromCache) {
      setQuotaWarning(false);
    }
    if (renderAdminShell && activeView === 'storefront') {
      const hexzList = await fetchAdminHexzCatalogOnce(
        forceRefresh,
        () => setQuotaWarning(true),
        hexzVersionKey
      );
      setAdminHexzCatalog(hexzList);
    }
  };

  // Progressive Client A: Home Showcase (<= 16 products, 0 platforms/depositMethods reads)
  useEffect(() => {
    if (!storeSettingsReady || renderAdminShell || fullCatalogLoaded) return;
    let cancelled = false;
    void loadClientHomeShowcaseCached({
      catalogVersionKey,
      onQuotaError: () => setQuotaWarning(true),
    }).then((res) => {
      if (cancelled) return;
      applyCatalogChunk(res.items, true);
      setCatalogFromCache(res.fromCache);
    });
    return () => {
      cancelled = true;
    };
  }, [storeSettingsReady, renderAdminShell, fullCatalogLoaded, catalogVersionKey, applyCatalogChunk]);

  // Progressive Client B: Lazy-load publicPlatforms ONLY when entering Boutique
  useEffect(() => {
    if (!storeSettingsReady || renderAdminShell) return;
    if (clientActiveTab !== 'shop' && !listenerLatches.clientShopPlatforms) return;
    let cancelled = false;
    void loadPublicPlatformsCached({
      isAdminMode: false,
      catalogVersionKey,
      onQuotaError: () => setQuotaWarning(true),
    }).then((res) => {
      if (!cancelled && res.platforms.length > 0) {
        setPublicPlatforms(res.platforms);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    storeSettingsReady,
    renderAdminShell,
    clientActiveTab,
    listenerLatches.clientShopPlatforms,
    catalogVersionKey,
  ]);

  // Progressive Client C: Lazy-load depositMethods ONLY when opening Wallet
  useEffect(() => {
    if (!storeSettingsReady || renderAdminShell) return;
    if (clientActiveTab !== 'wallet' && !listenerLatches.clientWalletData) return;
    let cancelled = false;
    void loadDepositMethodsCached({
      isAdminMode: false,
      settingsVersionKey: depositVersionKey,
      onQuotaError: () => setQuotaWarning(true),
    }).then((res) => {
      if (!cancelled) {
        setDepositMethods(res.depositMethods);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    storeSettingsReady,
    renderAdminShell,
    clientActiveTab,
    listenerLatches.clientWalletData,
    depositVersionKey,
  ]);

  // Wait for this account's latch before loading. An OR here starts a second
  // paginated request when the latch flips and another on leaving the view.
  useEffect(() => {
    if (!storeSettingsReady || !renderAdminShell || !isAdmin) return;
    if (activeView !== 'storefront' || !currentUid || listenerLatches.uid !== currentUid ||
        !listenerLatches.adminOpsCatalog) return;
    let cancelled = false;
    void loadPublicStorefrontCached({
      isAdminMode: true,
      catalogVersionKey,
      settingsVersionKey: depositVersionKey,
      onQuotaError: () => setQuotaWarning(true),
    }).then((res) => {
      if (cancelled) return;
      hasCloudCatalogRef.current = true;
      setPublicCatalog(res.catalog);
      setPublicPlatforms(res.platforms);
      setDepositMethods(res.depositMethods);
      setFullCatalogLoaded(true);
      setCatalogFromCache(res.fromCache);
    });
    return () => {
      cancelled = true;
    };
  }, [
    storeSettingsReady,
    renderAdminShell,
    isAdmin,
    activeView,
    currentUid,
    listenerLatches.uid,
    listenerLatches.adminOpsCatalog,
    catalogVersionKey,
    depositVersionKey,
  ]);

  // Lazy-load adminHexzCatalog ONLY when admin opens Boutique & Clients view
  useEffect(() => {
    if (!authReady || !user || !renderAdminShell || activeView !== 'storefront') return;
    let cancelled = false;
    void fetchAdminHexzCatalogOnce(false, () => setQuotaWarning(true), hexzVersionKey).then(
      (list) => {
        if (!cancelled) setAdminHexzCatalog(list);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, renderAdminShell, activeView, hexzVersionKey]);

  const handleLoadPlatformOffers = useCallback(
    async (platform: PublicPlatform, loadMore = false) => {
      setLoadingPlatformKey(platform.id);
      try {
        const res = await loadPlatformOffersCached({
          platform,
          catalogVersionKey,
          loadMore,
          onQuotaError: () => setQuotaWarning(true),
        });
        applyCatalogChunk(res.items, false);
        setPlatformHasMore((prev) => ({
          ...prev,
          [platform.id]: res.hasMore,
        }));
        setCatalogFromCache(res.fromCache);
      } finally {
        setLoadingPlatformKey((prev) => (prev === platform.id ? null : prev));
      }
    },
    [catalogVersionKey, applyCatalogChunk]
  );

  const handleVerifiedCatalogItem = useCallback((liveItem: PublicCatalogItem) => {
    hasCloudCatalogRef.current = true;
    setPublicCatalog((prev) => mergeCatalogItems(prev, [liveItem]));
  }, []);

  const handleLoadCatalogSegment = useCallback(
    async (segment: 'all' | 'promo' | 'new' | 'popular', reset = false) => {
      setLoadingMoreOffers(true);
      try {
        const cursor = reset ? null : segmentCursorsRef.current[segment];
        const res = await loadCatalogOffersPage({
          pageSize: OFFER_LIST_PAGE_SIZE,
          cursor,
          segment,
          onQuotaError: () => setQuotaWarning(true),
        });
        segmentCursorsRef.current[segment] = res.lastDoc;
        setHasMoreCatalogOffers(res.hasMore);
        applyCatalogChunk(res.items, false);
      } finally {
        setLoadingMoreOffers(false);
      }
    },
    [applyCatalogChunk]
  );

  // Focused latched listener 1: Admin supplier catalog
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.merchantCatalog) return;
    return subscribeCatalogItems(
      currentUid,
      (cloudItems) => {
        if (cloudItems.length === 0) {
          setCatalog(loadLocalCatalog());
        } else {
          const byId = new Map<string, CatalogItem>();
          for (const base of INITIAL_SUPPLIER_CATALOG) {
            byId.set(base.id, base);
          }
          for (const item of cloudItems) {
            const existing = byId.get(item.id);
            byId.set(item.id, {
              ...existing,
              ...item,
              availableRegions: existing?.availableRegions,
              priceSourceNote: existing?.priceSourceNote,
            });
          }
          setCatalog(Array.from(byId.values()));
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) setQuotaWarning(true);
        else console.error('Catalog subscription error:', err);
      }
    );
  }, [authReady, currentUid, isAdmin, listenerLatches.merchantCatalog]);

  // Focused latched listener 2: Admin manual orders
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.merchantOrders) return;
    return subscribeOrders(
      currentUid,
      (cloudOrders) => setOrders(cloudOrders),
      (err) => {
        if (isFirestoreQuotaError(err)) setQuotaWarning(true);
        else console.error('Orders subscription error:', err);
      }
    );
  }, [authReady, currentUid, isAdmin, listenerLatches.merchantOrders]);

  // Focused latched listener 3: Admin storefront Deposits sub-tab
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.adminOpsDeposits) return;
    return subscribeClientDeposits(null, setAdminClientDeposits, () => setQuotaWarning(true));
  }, [authReady, currentUid, isAdmin, listenerLatches.adminOpsDeposits]);

  // Focused latched listener 4: Admin storefront Orders sub-tab
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.adminOpsOrders) return;
    return subscribeClientOrders(null, setAdminClientOrders, () => setQuotaWarning(true));
  }, [authReady, currentUid, isAdmin, listenerLatches.adminOpsOrders]);

  // Focused latched listener 5: Admin storefront Promos sub-tab
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.adminOpsPromos) return;
    return subscribePromoCodesAdmin(setPromoCodes, () => setQuotaWarning(true));
  }, [authReady, currentUid, isAdmin, listenerLatches.adminOpsPromos]);

  // Focused latched listener 6: Admin storefront Clients sub-tab
  useEffect(() => {
    if (!authReady || !currentUid || !isAdmin || !listenerLatches.adminOpsClients) return;
    return subscribeAllClientsAdmin(setAdminClients, () => setQuotaWarning(true));
  }, [authReady, currentUid, isAdmin, listenerLatches.adminOpsClients]);

  // Focused latched listener 7: Client Core (profile, wallets, notifications)
  useEffect(() => {
    if (!authReady || !currentUid || !listenerLatches.clientCore) return;
    const onQuota = () => setQuotaWarning(true);
    const unsubProfile = subscribeClientProfile(
      currentUid,
      (prof) => {
        setClientProfile(prof);
        if (prof && syncedPrefsUidRef.current !== currentUid) {
          syncedPrefsUidRef.current = currentUid;
          setLanguage(prof.language);
          setTheme(prof.theme);
          setPreferredCurrency(prof.preferredCurrency);
          try {
            localStorage.setItem(LOCAL_LANG_KEY, prof.language);
            localStorage.setItem(LOCAL_THEME_KEY, prof.theme);
            localStorage.setItem(LOCAL_CURRENCY_KEY, prof.preferredCurrency);
          } catch {
            // Ignore storage errors
          }
        }
      },
      onQuota
    );
    const unsubWallets = subscribeClientWallets(currentUid, setClientWallets, onQuota);
    const unsubNotifs = subscribeClientNotifications(currentUid, setClientNotifications, onQuota);
    return () => {
      unsubProfile();
      unsubWallets();
      unsubNotifs();
    };
  }, [authReady, currentUid, listenerLatches.clientCore]);

  // Focused latched listener 8: Client Wallet tab (deposits + ledger)
  useEffect(() => {
    if (!authReady || !currentUid || !listenerLatches.clientWalletData) return;
    const onQuota = () => setQuotaWarning(true);
    const unsubDep = subscribeClientDeposits(currentUid, setClientDeposits, onQuota);
    const unsubLedger = subscribeClientLedger(currentUid, setClientLedger, onQuota);
    return () => {
      unsubDep();
      unsubLedger();
    };
  }, [authReady, currentUid, listenerLatches.clientWalletData]);

  // Focused latched listener 9: Client Orders tab
  useEffect(() => {
    if (!authReady || !currentUid || !listenerLatches.clientOrdersData) return;
    return subscribeClientOrders(currentUid, setClientOrders, () => setQuotaWarning(true));
  }, [authReady, currentUid, listenerLatches.clientOrdersData]);

  // Focused latched listener 10: Client Account tab (sessions)
  useEffect(() => {
    if (!authReady || !currentUid || !listenerLatches.clientAccountData) return;
    return subscribeClientSessions(currentUid, setClientSessions, () => setQuotaWarning(true));
  }, [authReady, currentUid, listenerLatches.clientAccountData]);

  // Focused latched listener 11: Shared E-Wallet cards (never destroyed on Admin <-> Client toggle)
  useEffect(() => {
    if (!authReady || !currentUid || !listenerLatches.walletCards) return;
    return subscribeWalletCards(
      currentUid,
      (cloudCards) => {
        setWalletCards(cloudCards);
        setWalletCloudReady(true);

        if (migratedLocalWalletUidRef.current !== currentUid) {
          migratedLocalWalletUidRef.current = currentUid;
          const guestCards = loadLocalWallet();
          const missingGuestCards = guestCards.filter(
            (localCard) =>
              !cloudCards.some(
                (cloudCard) =>
                  cloudCard.receiptNumber === localCard.receiptNumber &&
                  cloudCard.giftCardCode === localCard.giftCardCode
              )
          );
          if (missingGuestCards.length > 0) {
            void Promise.all(
              missingGuestCards.map((card) => addWalletCardInFirestore(currentUid, card))
            )
              .then(() => {
                try {
                  localStorage.removeItem(LOCAL_WALLET_KEY);
                } catch {
                  // Ignore storage errors
                }
              })
              .catch((err) => {
                if (isFirestoreQuotaError(err)) setQuotaWarning(true);
                else console.error('Guest wallet migration error:', err);
              });
          } else if (guestCards.length > 0) {
            try {
              localStorage.removeItem(LOCAL_WALLET_KEY);
            } catch {
              // Ignore storage errors
            }
          }
        }
      },
      (err) => {
        if (isFirestoreQuotaError(err)) setQuotaWarning(true);
        else console.error('Wallet subscription error:', err);
        setWalletCloudReady(true);
      }
    );
  }, [authReady, currentUid, listenerLatches.walletCards]);

  // If a non-admin explicitly requested ?admin=1 while signed in, inform clearly
  useEffect(() => {
    if (authReady && user && !isAdmin && initialBoot.requestedAdminGate) {
      setAuthError(
        "Accès administrateur réservé au compte marchand autorisé E-TOPUP. Votre session reste en mode Boutique Client."
      );
    }
  }, [authReady, user, isAdmin, initialBoot.requestedAdminGate]);

  // Fetch HEXZ connection & balance ONLY for verified merchant admin sessions
  useEffect(() => {
    if (!authReady || !user || !showAdminWorkspace) {
      setHexzStatus(null);
      return;
    }
    let cancelled = false;
    void fetchHexzStatus(user)
      .then((next) => {
        if (!cancelled) setHexzStatus(next);
      })
      .catch(() => {
        // Leave hexzStatus null; Admin can inspect details in the HEXZ modal
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, showAdminWorkspace]);

  const handleChangeLanguage = (nextLang: AppLanguage) => {
    setLanguage(nextLang);
    try {
      localStorage.setItem(LOCAL_LANG_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
    if (user?.emailVerified) {
      void updateClientPreferences(user.uid, { language: nextLang }).catch(() => {});
    }
  };

  const handleChangeTheme = (nextTheme: AppTheme) => {
    setTheme(nextTheme);
    try {
      localStorage.setItem(LOCAL_THEME_KEY, nextTheme);
    } catch {
      // Ignore storage errors
    }
    if (user?.emailVerified) {
      void updateClientPreferences(user.uid, { theme: nextTheme }).catch(() => {});
    }
  };

  const handleChangeCurrency = (nextCur: WalletCurrency) => {
    setPreferredCurrency(nextCur);
    try {
      localStorage.setItem(LOCAL_CURRENCY_KEY, nextCur);
    } catch {
      // Ignore storage errors
    }
    if (user?.emailVerified) {
      void updateClientPreferences(user.uid, { preferredCurrency: nextCur }).catch(() => {});
    }
  };

  const handleClaimWalletCard = async (payload: WalletQrPayload) => {
    setWalletError(null);
    const duplicate = walletCards.find(
      (c) =>
        c.receiptNumber === payload.receiptNumber &&
        c.giftCardCode === payload.giftCardCode
    );
    if (duplicate) {
      setWalletFeedback(
        `La carte ${duplicate.productName} (${duplicate.receiptNumber}) est déjà enregistrée dans votre E-Wallet.`
      );
      setTimeout(() => setWalletFeedback(null), 4000);
      return;
    }

    const nowIso = new Date().toISOString();
    const newCard: WalletCard = {
      id: `wal-${payload.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`,
      receiptNumber: payload.receiptNumber,
      brand: payload.brand,
      productName: payload.productName,
      faceValue: payload.faceValue,
      currency: payload.currency,
      region: payload.region,
      giftCardCode: payload.giftCardCode,
      status: 'ACTIF',
      notes: '',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    try {
      if (user) {
        await addWalletCardInFirestore(user.uid, newCard);
      } else {
        setWalletCards((prev) => [newCard, ...prev]);
      }
      setWalletFeedback(
        `Carte ${newCard.productName} ajoutée au E-Wallet (${newCard.receiptNumber}).`
      );
      setTimeout(() => setWalletFeedback(null), 4500);
    } catch (err) {
      setWalletError(
        err instanceof Error
          ? `Impossible d'enregistrer la carte dans le E-Wallet : ${err.message}`
          : "Impossible d'enregistrer la carte dans le E-Wallet."
      );
    }
  };

  // Process ?wallet_claim=... deep link AFTER authReady & wallet cloud state settle
  useEffect(() => {
    if (!authReady || !pendingClaimHref) return;
    if (user && !walletCloudReady) return;

    const href = pendingClaimHref;
    setPendingClaimHref(null);
    setActiveView('ewallet');
    setClientInitialTab('wallet');
    setClientInitialWalletSubTab('qrcards');

    const decoded = decodeWalletQrString(href);
    if (decoded) {
      void handleClaimWalletCard(decoded);
    } else {
      setWalletError(
        "Ce QR Code E-TOPUP est invalide ou incomplet. Scannez à nouveau le reçu ou collez le lien complet."
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, walletCloudReady, pendingClaimHref]);

  const canOfferRedirect = canUseGoogleRedirectBridge();

  const handleAuthAction = async (preferRedirect = false) => {
    if (authBusy && !user) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      if (user) {
        await signOutUser();
        setCatalog(loadLocalCatalog());
        setOrders(loadLocalOrders());
        setWalletCards(loadLocalWallet());
        return;
      }

      if (preferRedirect) {
        await signInWithGoogleRedirectBridge();
      } else {
        await signInWithGooglePopup();
      }
    } catch (err) {
      setAuthError(
        formatGoogleAuthError(err, language, {
          canOfferRedirect,
        })
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSelectCatalogItem = (itemId: string) => {
    if (!itemId) {
      setForm((prev) => ({ ...prev, catalogItemId: '', category: undefined }));
      return;
    }

    const found = catalog.find((c) => c.id === itemId);
    if (!found) return;

    const matchedPub = publicCatalog.find(
      (p) =>
        p.brand.toLowerCase() === found.brand.toLowerCase() &&
        p.productName.toLowerCase() === found.productName.toLowerCase()
    );

    setForm((prev) => {
      const pvu =
        found.supplierPurchasePrice !== null
          ? computePvuForCurrency(found.supplierPurchasePrice, prev.saleCurrency)
          : found.sellingPrice;
      const decimals =
        prev.saleCurrency === 'DOP' || prev.saleCurrency === 'HTG' ? 0 : 2;

      return {
        ...prev,
        catalogItemId: found.id,
        isManualProduct: false,
        category: matchedPub?.category,
        brand: found.brand,
        productName: found.productName,
        faceValue: found.faceValue !== null ? String(found.faceValue) : '',
        currency: found.currency,
        region: found.region,
        supplierPurchasePrice:
          found.supplierPurchasePrice !== null
            ? found.supplierPurchasePrice.toFixed(4)
            : '',
        unitSellingPrice: pvu !== null ? pvu.toFixed(decimals) : '',
      };
    });
  };

  const handleApplyScanToForm = (
    scan: ScanExtractionResult,
    focusManual: boolean
  ) => {
    setEditingOrderId(null);
    setEditingOrderDateIso(null);
    setForm(prev => applySupplierScan(prev, scan, focusManual, catalog, publicCatalog));
    setActiveView('order');
    setSaveFeedback(
      'Capture appliquée. Vérifiez le code, le prix et le paiement avant d’enregistrer. Le statut est en attente.'
    );
    setTimeout(() => setSaveFeedback(null), 5000);
  };

  const persistOrderRecord = async (isAutoOnExport: boolean) => {
    const errors = validateOrderForm(form);
    if (errors.length > 0) return;

    if (isAutoOnExport) {
      if (autoSaveInFlightRef.current) return;
      autoSaveInFlightRef.current = true;
    } else {
      setIsSavingOrder(true);
      setSaveFeedback(null);
    }

    try {
      const totals = computeOrderTotals({
        quantity: form.quantity,
        unitSellingPrice: form.unitSellingPrice,
        extraFees: form.extraFees,
        supplierPurchasePrice: form.supplierPurchasePrice,
        saleCurrency: form.saleCurrency,
      });

      const currentExisting = editingOrderId
        ? ordersRef.current.find((o) => o.id === editingOrderId) ?? null
        : null;

      const trimmedReceipt = form.receiptNumber.trim();
      const trimmedBrand = form.brand.trim();
      const trimmedProduct = form.productName.trim();
      const parsedFace = parseOptionalNumber(form.faceValue);
      const trimmedCurrency = form.currency.trim() || 'USD';
      const trimmedRegion = form.region.trim();
      const trimmedSaleCurrency = form.saleCurrency.trim() || 'USD';
      const trimmedSupplierRef = form.supplierOrderRef.trim();
      const trimmedSupplierDate = form.supplierOrderDate.trim();

      const immutableChanged =
        !currentExisting ||
        currentExisting.receiptNumber !== trimmedReceipt ||
        currentExisting.brand !== trimmedBrand ||
        currentExisting.productName !== trimmedProduct ||
        currentExisting.faceValue !== parsedFace ||
        currentExisting.currency !== trimmedCurrency ||
        currentExisting.region !== trimmedRegion ||
        currentExisting.quantity !== totals.quantity ||
        currentExisting.supplierPurchasePrice !== totals.supplierUnitCost ||
        currentExisting.unitSellingPrice !== totals.unitSellingPrice ||
        currentExisting.extraFees !== totals.extraFees ||
        currentExisting.totalAmount !== totals.totalAmount ||
        currentExisting.saleCurrency !== trimmedSaleCurrency ||
        currentExisting.supplierOrderRef !== trimmedSupplierRef ||
        currentExisting.supplierOrderDate !== trimmedSupplierDate;

      const isUpdatingExisting = Boolean(currentExisting && !immutableChanged);
      const nowIso = new Date().toISOString();
      const targetId = isUpdatingExisting
        ? currentExisting!.id
        : `ord-${trimmedReceipt.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`;

      const orderRecord: SavedOrder = {
        id: targetId,
        receiptNumber: trimmedReceipt,
        customerName: form.customerName.trim(),
        customerWhatsapp: form.customerWhatsapp.trim(),
        customerEmail: form.customerEmail.trim(),
        customerOrderId: form.customerOrderId.trim(),
        category: form.category,
        brand: trimmedBrand,
        productName: trimmedProduct,
        faceValue: parsedFace,
        currency: trimmedCurrency,
        region: trimmedRegion,
        quantity: totals.quantity,
        giftCardCode: form.giftCardCode.trim(),
        supplierPurchasePrice: totals.supplierUnitCost,
        unitSellingPrice: totals.unitSellingPrice,
        extraFees: totals.extraFees,
        totalAmount: totals.totalAmount,
        saleCurrency: trimmedSaleCurrency,
        paymentMethod: form.paymentMethod,
        paymentStatus: form.paymentStatus,
        paymentReference: form.paymentReference.trim(),
        note: form.note.trim(),
        supplierOrderRef: trimmedSupplierRef,
        supplierOrderDate: trimmedSupplierDate,
        showSupplierRef: form.receiptOptions.showSupplierRef,
        showRegionNotice: form.receiptOptions.showRegionNotice,
        showWhatsappContact: form.receiptOptions.showWhatsappContact,
        showUnitBreakdown: form.receiptOptions.showUnitBreakdown,
        showGiftCardCode: form.receiptOptions.showGiftCardCode,
        customFooterNote: form.receiptOptions.customFooterNote.trim(),
        createdAtIso: isUpdatingExisting ? currentExisting!.createdAtIso : nowIso,
        updatedAtIso: nowIso,
      };

      const nextOrders = isUpdatingExisting
        ? ordersRef.current.map((o) => (o.id === orderRecord.id ? orderRecord : o))
        : [orderRecord, ...ordersRef.current];
      ordersRef.current = nextOrders;
      setOrders(nextOrders);
      setEditingOrderId(orderRecord.id);
      setEditingOrderDateIso(orderRecord.createdAtIso);

      if (user) {
        await saveOrderToFirestore(
          user.uid,
          orderRecord,
          isUpdatingExisting ? currentExisting : null
        );
        if (!isAutoOnExport) {
          setSaveFeedback(
            isUpdatingExisting
              ? `Reçu ${orderRecord.receiptNumber} mis à jour dans le cloud.`
              : `Commande ${orderRecord.receiptNumber} enregistrée dans le cloud.`
          );
        }
      } else if (!isAutoOnExport) {
        setSaveFeedback(
          isUpdatingExisting
            ? `Reçu ${orderRecord.receiptNumber} mis à jour localement.`
            : `Commande ${orderRecord.receiptNumber} enregistrée localement.`
        );
      }

      if (isAutoOnExport && !isUpdatingExisting) {
        setSaveFeedback(`Reçu ${orderRecord.receiptNumber} enregistré automatiquement.`);
      }
      setTimeout(() => setSaveFeedback(null), 4000);
    } catch (err) {
      if (!isAutoOnExport) {
        setSaveFeedback(
          err instanceof Error
            ? `Erreur d'enregistrement : ${err.message}`
            : "Impossible d'enregistrer la commande."
        );
      }
    } finally {
      if (isAutoOnExport) {
        autoSaveInFlightRef.current = false;
      } else {
        setIsSavingOrder(false);
      }
    }
  };

  const handleSaveOrder = async () => {
    await persistOrderRecord(false);
  };

  const handleAutoSaveOrderOnExport = async () => {
    await persistOrderRecord(true);
  };

  const upsertAutoSavedReceipt = async (
    record: SavedOrder
  ): Promise<SavedOrder> => {
    const existing = ordersRef.current.find((o) => o.id === record.id) ?? null;
    const mergedRecord: SavedOrder = existing
      ? {
          ...record,
          createdAtIso: existing.createdAtIso,
        }
      : record;

    const nextOrders = existing
      ? ordersRef.current.map((o) => (o.id === mergedRecord.id ? mergedRecord : o))
      : [mergedRecord, ...ordersRef.current];
    ordersRef.current = nextOrders;
    setOrders(nextOrders);

    if (user && isAdmin) {
      try {
        await saveOrderToFirestore(user.uid, mergedRecord, existing);
      } catch (err) {
        console.error('Auto-save receipt Firestore error:', err);
      }
    }
    return mergedRecord;
  };

  const handleAutoSaveHexzOrder = async (
    hexzOrder: HexzOrderDetail,
    section?: string | null
  ): Promise<SavedOrder> => {
    const record = buildSavedOrderFromHexzOrder(hexzOrder, {
      catalog,
      publicCatalog,
      settings: storeSettings,
      section,
    });
    return upsertAutoSavedReceipt(record);
  };

  const handleAutoSaveHexzLikesOrder = async (
    likesOrder: HexzLikesOrder
  ): Promise<SavedOrder> => {
    const record = buildSavedOrderFromHexzLikesOrder(likesOrder);
    return upsertAutoSavedReceipt(record);
  };

  const handleUpdateCatalogItem = async (updated: CatalogItem) => {
    setCatalog((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
    if (user) {
      await upsertCatalogItemInFirestore(user.uid, updated);
    }
  };

  const handleAddCatalogItem = async (newItem: CatalogItem) => {
    setCatalog((prev) => [newItem, ...prev]);
    if (user) {
      await upsertCatalogItemInFirestore(user.uid, newItem);
    }
  };

  const handleDeleteCatalogItem = async (itemId: string) => {
    setCatalog((prev) => prev.filter((item) => item.id !== itemId));
    if (user) {
      await deleteCatalogItemInFirestore(user.uid, itemId);
    }
  };

  const handleBulkMergeCatalog = async (nextCatalog: CatalogItem[]) => {
    setCatalog(nextCatalog);
    if (user) {
      for (const item of nextCatalog) {
        if (item.sellingPrice !== null || item.isCustom) {
          await upsertCatalogItemInFirestore(user.uid, item);
        }
      }
    }
  };

  const handleSyncHexzCatalog = async (options: {
    addMissingProducts: boolean;
    section: string;
  }) => {
    if (!user || !isAdmin) {
      throw new Error('Connexion administrateur requise pour synchroniser HEXZ.');
    }
    const { items: hexzItems } = await fetchHexzCatalog(user, {
      section: options.section === 'all' ? undefined : options.section,
      outOfStock: 'show',
    });
    const merged = mergeHexzCatalogIntoStore(catalog, hexzItems, {
      addMissingProducts: options.addMissingProducts,
    });
    setCatalog(merged.nextCatalog);
    for (const changed of merged.changedItems) {
      await upsertCatalogItemInFirestore(user.uid, changed);
    }
    return {
      updatedCount: merged.updatedCount,
      addedCount: merged.addedCount,
      totalFetched: hexzItems.length,
    };
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: PaymentStatus
  ) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, paymentStatus: status, updatedAtIso: new Date().toISOString() }
          : o
      )
    );
    if (user) {
      await updateOrderStatusInFirestore(user.uid, orderId, status);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    if (user) {
      await deleteOrderFromFirestore(user.uid, orderId);
    }
  };

  const handleToggleWalletStatus = async (
    cardId: string,
    nextStatus: WalletCardStatus
  ) => {
    setWalletCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? { ...c, status: nextStatus, updatedAtIso: new Date().toISOString() }
          : c
      )
    );
    if (user) {
      await updateWalletCardStatusInFirestore(user.uid, cardId, nextStatus);
    }
  };

  const handleDeleteWalletCard = async (cardId: string) => {
    setWalletCards((prev) => prev.filter((c) => c.id !== cardId));
    if (user) {
      await deleteWalletCardFromFirestore(user.uid, cardId);
    }
  };

  const handleLoadOrderIntoForm = (order: SavedOrder) => {
    setEditingOrderId(order.id);
    setEditingOrderDateIso(order.createdAtIso);
    setForm({
      receiptNumber: order.receiptNumber,
      customerName: order.customerName,
      customerWhatsapp: order.customerWhatsapp,
      customerEmail: order.customerEmail ?? '',
      customerOrderId: order.customerOrderId,
      catalogItemId: '',
      isManualProduct: true,
      category: order.category,
      brand: order.brand,
      productName: order.productName,
      faceValue: order.faceValue !== null ? String(order.faceValue) : '',
      currency: order.currency,
      region: order.region,
      quantity: order.quantity,
      giftCardCode: order.giftCardCode ?? '',
      supplierPurchasePrice:
        order.supplierPurchasePrice !== null
          ? String(order.supplierPurchasePrice)
          : '',
      unitSellingPrice: String(order.unitSellingPrice),
      extraFees: String(order.extraFees),
      saleCurrency: order.saleCurrency,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      paymentReference: order.paymentReference,
      note: order.note,
      supplierOrderRef: order.supplierOrderRef,
      supplierOrderDate: order.supplierOrderDate,
      receiptOptions: {
        showSupplierRef: order.showSupplierRef,
        showRegionNotice: order.showRegionNotice,
        showWhatsappContact: order.showWhatsappContact,
        showUnitBreakdown: order.showUnitBreakdown,
        showGiftCardCode: order.showGiftCardCode !== false,
        customFooterNote: order.customFooterNote,
      },
    });
    setActiveView('order');
  };

  const validationErrors = validateOrderForm(form);
  const isCurrentReceiptInWallet = walletCards.some(
    (c) =>
      c.receiptNumber === form.receiptNumber.trim() &&
      c.giftCardCode ===
        (form.receiptOptions.showGiftCardCode ? form.giftCardCode.trim() : '')
  );

  const resolvedPublicPlatforms = fullCatalogLoaded
    ? reconcilePublicPlatformsFromCatalog(
        publicCatalog,
        publicPlatforms,
        derivePlatformsFromCatalogItems
      )
    : mergePublicPlatformsProgressive(
        publicCatalog,
        publicPlatforms,
        derivePlatformsFromCatalogItems
      );

  if (workspace && !renderAdminShell) return <p role="status">Vérification de l’espace marchand…</p>;

  // If NOT in Admin Workspace mode, render full Customer Platform (<ClientPortal />)
  if (!renderAdminShell) {
    return (
      <>
        {quotaWarning && (
          <div
            role="status"
            className="no-print bg-amber-950/90 border-b border-amber-500/40 text-amber-100 text-xs px-4 py-2 flex items-center justify-between gap-4"
          >
            <span>
              {language === 'es'
                ? 'Límite diario gratuito de lecturas Firestore alcanzado (se reinicia a medianoche hora del Pacífico). Mostrando catálogo en caché.'
                : 'Quota journalier gratuit de lectures Firestore atteint (réinitialisation à minuit heure du Pacifique). Affichage du catalogue en cache.'}
            </span>
            <button
              type="button"
              onClick={() => setQuotaWarning(false)}
              className="underline text-amber-300 cursor-pointer shrink-0"
            >
              {language === 'es' ? 'Cerrar' : 'Fermer'}
            </button>
          </div>
        )}
        {authError && (
          <div
            role="alert"
            className="no-print bg-rose-950/90 border-b border-rose-500/40 text-rose-100 text-xs px-4 py-2 flex flex-wrap items-center justify-between gap-3"
          >
            <span>{authError}</span>
            <div className="flex items-center gap-3 shrink-0">
              {canOfferRedirect && !user && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleAuthAction(true)}
                  className="px-2.5 py-1 rounded-md bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {t(language, 'retryWithRedirect')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="underline text-rose-300 cursor-pointer shrink-0"
              >
                {language === 'es' ? 'Cerrar' : 'Fermer'}
              </button>
            </div>
          </div>
        )}
        <ClientPortal
          lang={language}
          theme={studioTheme ?? theme}
          onStudioTheme={setStudioTheme}
          currency={preferredCurrency}
          user={user}
          authBusy={authBusy}
          isAdmin={isAdmin}
          clientPreviewLocked={clientPreviewLocked}
          profile={clientProfile}
          settings={storeSettings}
          catalog={publicCatalog}
          platforms={resolvedPublicPlatforms}
          depositMethods={depositMethods}
          wallets={clientWallets}
          deposits={clientDeposits}
          orders={clientOrders}
          ledger={clientLedger}
          notifications={clientNotifications}
          sessions={clientSessions}
          walletCards={walletCards}
          walletFeedback={walletFeedback}
          walletError={walletError}
          initialTab={clientInitialTab}
          initialWalletSubTab={clientInitialWalletSubTab}
          stripeReturnInfo={stripeReturnInfo}
          onDismissStripeReturn={() => setStripeReturnInfo(null)}
          stripeCheckoutReturn={stripeCheckoutReturn}
          onDismissStripeCheckoutReturn={() => setStripeCheckoutReturn(null)}
          catalogFromCache={catalogFromCache}
          forceLiveVerification={quotaWarning}
          platformHasMore={platformHasMore}
          onVerifiedCatalogItem={handleVerifiedCatalogItem}
          onTabChange={setClientActiveTab}
          onLoadPlatformOffers={handleLoadPlatformOffers}
          loadingPlatformKey={loadingPlatformKey}
          onLoadCatalogSegment={handleLoadCatalogSegment}
          hasMoreCatalogOffers={hasMoreCatalogOffers}
          loadingMoreOffers={loadingMoreOffers}
          onChangeLanguage={handleChangeLanguage}
          onChangeTheme={studioTheme ? setStudioTheme : handleChangeTheme}
          onChangeCurrency={handleChangeCurrency}
          onRequireSignIn={() => void handleAuthAction()}
          onSignOut={() => void handleAuthAction()}
          onEnterAdminWorkspace={() => {
            if (isAdmin && !clientPreviewLocked) {
              setAdminPortalMode('admin');
            }
          }}
          onClaimWalletCard={handleClaimWalletCard}
          onToggleWalletCardStatus={handleToggleWalletStatus}
          onDeleteWalletCard={handleDeleteWalletCard}
        />
      </>
    );
  }

  const WorkspaceContent = workspace ? 'div' : 'main';
  return (
    <div className={workspace ? 'legacy-workspace' : 'min-h-screen bg-[#09090B] text-zinc-100 flex flex-col'}>
      {!workspace && <header className="no-print border-b border-zinc-800/90 bg-[#0D0E12]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 md:gap-6">
          {/* Zone 1: Brand wordmark */}
          <a
            href="#order"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('order');
            }}
            className="whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
          >
            <EtopupLogo variant="header" />
          </a>

          {/* Zone 2: Admin Navigation */}
          <nav
            aria-label="Navigation principale"
            className="hidden lg:flex items-center gap-5 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveView('order')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'order'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Nouvelle commande
            </button>
            <button
              type="button"
              onClick={() => setActiveView('catalog')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'catalog'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Catalogue
            </button>
            <button
              type="button"
              onClick={() => setActiveView('history')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'history'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Commandes ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('storefront')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'storefront'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Boutique & Clients
            </button>
            <button
              type="button"
              onClick={() => setActiveView('ewallet')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'ewallet'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              E-Wallet ({walletCards.length})
            </button>
          </nav>

          {/* Zone 3: Switch to Storefront & Account */}
          <div className="shrink-0 flex items-center gap-2.5">
            <a href="/admin" aria-label="Admin Center" className="rounded-lg border border-amber-500/40 px-2 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/15">
              Admin
            </a>
            <button
              type="button"
              onClick={() => {
                setClientInitialTab('home');
                setAdminPortalMode('client');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Store className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Boutique Client</span>
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleAuthAction()}
              className="inline-flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-60 disabled:cursor-wait transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? (
                <>
                  <LogOut className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline max-w-[140px] truncate">
                    {user.displayName || user.email}
                  </span>
                  <span className="sm:hidden">Déconnexion</span>
                </>
              ) : (
                <>
                  <LogIn className="w-3.5 h-3.5 text-amber-400" />
                  <span>{authBusy ? t(language, 'signingInGoogle') : t(language, 'signInGoogle')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile navigation strip (< lg) */}
        <nav
          aria-label="Navigation mobile"
          className="lg:hidden border-t border-zinc-800/80 px-3 py-2 flex items-center gap-1.5 text-xs font-medium overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => setActiveView('order')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'order'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Commande
          </button>
          <button
            type="button"
            onClick={() => setActiveView('catalog')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'catalog'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Catalogue
          </button>
          <button
            type="button"
            onClick={() => setActiveView('history')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'history'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Commandes ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveView('storefront')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'storefront'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Boutique & Clients
          </button>
          <button
            type="button"
            onClick={() => setActiveView('ewallet')}
            className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'ewallet'
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            E-Wallet ({walletCards.length})
          </button>
        </nav>
        <div className="max-w-[1440px] mx-auto px-4 pb-2"><PWAInstallButton lang={language} dark/></div>
      </header>}
      {!workspace&&activeView==='order'&&<PWAInstallButton invite lang={language} dark/>}

      {quotaWarning && (
        <div className="no-print max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="status"
            className="text-xs bg-amber-950/60 border border-amber-500/40 text-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-4"
          >
            <span>
              Quota journalier gratuit de lectures Firestore atteint (réinitialisation à minuit heure du Pacifique). Le mode cache reste actif.{' '}
              <a
                href="https://console.firebase.google.com/project/fabled-harbor-cghtt/firestore/databases/ai-studio-71a1401b-a53b-4b3d-81eb-31d0f845f3d9/data?openUpgradeDialog=true"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-amber-300 hover:text-amber-100"
              >
                Gérer le quota dans Firebase Console
              </a>
            </span>
            <button
              type="button"
              onClick={() => setQuotaWarning(false)}
              className="underline text-amber-300 cursor-pointer shrink-0"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {authError && (
        <div className="no-print max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="alert"
            className="text-xs bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-4"
          >
            <span>{authError}</span>
            <div className="flex items-center gap-3 shrink-0">
              {canOfferRedirect && !user && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleAuthAction(true)}
                  className="px-2.5 py-1 rounded-md bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                >
                  {t(language, 'retryWithRedirect')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="underline text-rose-300 cursor-pointer"
              >
                {language === 'es' ? 'Cerrar' : 'Fermer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Admin Content */}
      <WorkspaceContent className={workspace ? "py-4" : "flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10"}>
        <React.Suspense fallback={<p role="status">{language === 'es' ? 'Cargando…' : 'Chargement…'}</p>}>
        {activeView === 'order' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Order Form */}
            <div ref={formSectionRef} id="order-form-section" className="no-print lg:col-span-7">
              <OrderForm
                form={form}
                catalog={catalog}
                onChange={setForm}
                onSelectCatalogItem={handleSelectCatalogItem}
                onReset={() => {
                  setForm(createInitialOrderForm());
                  setEditingOrderId(null);
                  setEditingOrderDateIso(null);
                  setSaveFeedback(null);
                }}
                onOpenScanner={() => setIsScanModalOpen(true)}
                onOpenHexz={() => setIsHexzModalOpen(true)}
                hexzStatus={hexzStatus}
                validationErrors={validationErrors}
              />
            </div>

            {/* Right Column: Live Receipt Preview */}
            <div
              ref={receiptSectionRef}
              id="receipt-preview-section"
              className="lg:col-span-5 lg:sticky lg:top-6"
            >
              <ReceiptPreview
                form={form}
                catalogRef={publicCatalog}
                dateIso={editingOrderDateIso ?? undefined}
                onSaveOrder={handleSaveOrder}
                onAutoSaveOnExport={handleAutoSaveOrderOnExport}
                isSaving={isSavingOrder}
                saveFeedback={saveFeedback}
                onAddToWallet={async (payload) => {
                  await handleClaimWalletCard(payload);
                  setSaveFeedback(
                    `Carte ${payload.productName} ajoutée à votre E-Wallet.`
                  );
                  setTimeout(() => setSaveFeedback(null), 4000);
                }}
                isInWallet={isCurrentReceiptInWallet}
              />
            </div>
          </div>
        )}

        {activeView === 'catalog' && (
          <CatalogManagerView
            catalog={catalog}
            onUpdateItem={handleUpdateCatalogItem}
            onAddItem={handleAddCatalogItem}
            onDeleteItem={handleDeleteCatalogItem}
            onBulkMerge={handleBulkMergeCatalog}
            onSyncHexz={handleSyncHexzCatalog}
            hexzStatus={hexzStatus}
            onUseProductInOrder={(item) => {
              setEditingOrderId(null);
              setEditingOrderDateIso(null);
              handleSelectCatalogItem(item.id);
              setActiveView('order');
            }}
          />
        )}

        {activeView === 'history' && (
          <OrdersHistoryView
            orders={orders}
            catalogRef={publicCatalog}
            onLoadOrder={handleLoadOrderIntoForm}
            onUpdateStatus={handleUpdateOrderStatus}
            onDeleteOrder={handleDeleteOrder}
            onCreateNew={() => {
              setForm(createInitialOrderForm());
              setEditingOrderId(null);
              setEditingOrderDateIso(null);
              setActiveView('order');
            }}
          />
        )}

        {activeView === 'storefront' && user && (
          <AdminOperationsView
            user={user}
            settings={storeSettings}
            publicCatalog={publicCatalog}
            platforms={resolvedPublicPlatforms}
            adminHexzCatalog={adminHexzCatalog}
            depositMethods={depositMethods}
            clientDeposits={adminClientDeposits}
            clientOrders={adminClientOrders}
            promoCodes={promoCodes}
            clients={adminClients}
            onStorefrontMutated={() => refreshStorefrontAndAdminCatalog(true)}
            onPlatformsIndexed={(next) => setPublicPlatforms(next)}
            defaultSubTab={workspace?.subTab}
            key={workspace?.subTab}
            onSubTabChange={setAdminOpsSubTab}
          />
        )}

        {activeView === 'ewallet' && (
          <EWalletView
            cards={walletCards}
            onClaimCard={handleClaimWalletCard}
            onToggleStatus={handleToggleWalletStatus}
            onDeleteCard={handleDeleteWalletCard}
            walletFeedback={walletFeedback}
            walletError={walletError}
            isRestrictedClientMode={false}
          />
        )}
        </React.Suspense>
      </WorkspaceContent>

      {/* Mobile Receipt Quick-Jump Button ONLY in Admin Order View */}
      {activeView === 'order' && (
        <div className="no-print lg:hidden fixed bottom-4 right-4 z-40">
          <button
            type="button"
            onClick={() =>
              receiptSectionRef.current?.scrollIntoView({ behavior: 'smooth' })
            }
            className="inline-flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 shadow-lg border border-amber-300/40 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            Aperçu du reçu
          </button>
        </div>
      )}

      {/* Admin-only Modals */}
      <React.Suspense fallback={null}>
      <SupplierScanModal
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        onApplyToForm={handleApplyScanToForm}
      />
      <HexzIntegrationModal
        isOpen={isHexzModalOpen}
        user={user}
        status={hexzStatus}
        onStatusChange={setHexzStatus}
        onClose={() => setIsHexzModalOpen(false)}
        onApplyOrderToReceipt={(extraction) => handleApplyScanToForm(extraction, true)}
        onAutoSaveHexzOrder={handleAutoSaveHexzOrder}
        onAutoSaveHexzLikesOrder={handleAutoSaveHexzLikesOrder}
      />
      </React.Suspense>
    </div>
  );
}
