import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Eye, LogIn, LogOut, Store } from 'lucide-react';
import { AdminOperationsView } from './components/admin/AdminOperationsView';
import { CatalogManagerView } from './components/CatalogManagerView';
import { ClientPortal, type ClientTab } from './components/client/ClientPortal';
import { EtopupLogo } from './components/EtopupLogo';
import { EWalletView } from './components/EWalletView';
import { HexzIntegrationModal } from './components/HexzIntegrationModal';
import { OrderForm } from './components/OrderForm';
import { OrdersHistoryView } from './components/OrdersHistoryView';
import { ReceiptPreview } from './components/ReceiptPreview';
import { SupplierScanModal } from './components/SupplierScanModal';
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
  seedStorefrontDataAdmin,
  subscribeAdminHexzCatalog,
  subscribeAllClientsAdmin,
  subscribeClientDeposits,
  subscribeClientLedger,
  subscribeClientNotifications,
  subscribeClientOrders,
  subscribeClientProfile,
  subscribeClientSessions,
  subscribeClientWallets,
  subscribeDepositMethods,
  subscribePromoCodesAdmin,
  subscribePublicCatalog,
  subscribePublicPlatforms,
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
import { decodeWalletQrString, type WalletQrPayload } from './utils/walletQr';

type ActiveView = 'order' | 'catalog' | 'history' | 'ewallet' | 'storefront';

const LOCAL_CATALOG_KEY = 'etopup_giftcard_catalog_v2';
const LOCAL_ORDERS_KEY = 'etopup_giftcard_orders_v1';
const LOCAL_WALLET_KEY = 'etopup_giftcard_wallet_v1';
const CLIENT_SESSION_LOCK_KEY = 'etopup_client_only_lock_v1';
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

function readInitialPortalBootstrap() {
  if (typeof window === 'undefined') {
    return {
      clientLocked: false,
      pendingClaimHref: null as string | null,
      requestedAdminGate: false,
      hasWalletClaimParam: false,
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

  let pendingClaimHref: string | null = null;
  const hasWalletClaimParam = boot.walletClaimRaw !== null;
  if (boot.walletClaimRaw !== null) {
    pendingClaimHref = window.location.href;
    const params = new URLSearchParams(window.location.search);
    params.delete('wallet_claim');
    const cleanQuery = params.toString();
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
  };
}

export default function App() {
  const [initialBoot] = useState(() => readInitialPortalBootstrap());
  const [clientPreviewLocked, setClientPreviewLocked] = useState<boolean>(
    initialBoot.clientLocked
  );
  const [adminPortalMode, setAdminPortalMode] = useState<'admin' | 'client'>(
    initialBoot.clientLocked ? 'client' : 'admin'
  );
  const [pendingClaimHref, setPendingClaimHref] = useState<string | null>(
    initialBoot.pendingClaimHref
  );
  const [clientInitialTab, setClientInitialTab] = useState<ClientTab>(
    initialBoot.hasWalletClaimParam ? 'wallet' : 'home'
  );
  const [clientInitialWalletSubTab, setClientInitialWalletSubTab] = useState<
    'balances' | 'ledger' | 'qrcards'
  >(initialBoot.hasWalletClaimParam ? 'qrcards' : 'balances');

  const [activeView, setActiveView] = useState<ActiveView>(
    initialBoot.clientLocked ? 'ewallet' : 'order'
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [walletCloudReady, setWalletCloudReady] = useState(false);
  const migratedLocalWalletUidRef = useRef<string | null>(null);
  const syncedPrefsUidRef = useRef<string | null>(null);
  const seededAdminUidRef = useRef<string | null>(null);

  // Client Language, Theme, Currency Preferences
  const [language, setLanguage] = useState<AppLanguage>(() => readStoredLang());
  const [theme, setTheme] = useState<AppTheme>(() => readStoredTheme());
  const [preferredCurrency, setPreferredCurrency] = useState<WalletCurrency>(() =>
    readStoredCurrency()
  );
  const prefsRef = useRef({ language, theme, preferredCurrency });
  prefsRef.current = { language, theme, preferredCurrency };

  // Existing Admin States
  const [catalog, setCatalog] = useState<CatalogItem[]>(() => loadLocalCatalog());
  const [orders, setOrders] = useState<SavedOrder[]>(() => loadLocalOrders());
  const [walletCards, setWalletCards] = useState<WalletCard[]>(() => loadLocalWallet());
  const [form, setForm] = useState<GiftCardOrderForm>(() => createInitialOrderForm());

  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [isHexzModalOpen, setIsHexzModalOpen] = useState(false);
  const [hexzStatus, setHexzStatus] = useState<HexzStatusPayload | null>(null);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [walletFeedback, setWalletFeedback] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Storefront & Client Platform States
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [depositMethods, setDepositMethods] = useState<DepositMethod[]>(
    DEFAULT_DEPOSIT_METHODS
  );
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

  // Admin Storefront Operations States
  const [adminClientDeposits, setAdminClientDeposits] = useState<ClientDeposit[]>([]);
  const [adminClientOrders, setAdminClientOrders] = useState<ClientOrder[]>([]);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([]);
  const [adminClients, setAdminClients] = useState<ClientProfile[]>([]);
  const [adminHexzCatalog, setAdminHexzCatalog] = useState<AdminHexzItem[]>([]);

  const receiptSectionRef = useRef<HTMLDivElement | null>(null);
  const formSectionRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = isAdminUser(user);
  const showAdminWorkspace = canShowAdminWorkspace(user, clientPreviewLocked);
  const renderAdminShell = showAdminWorkspace && adminPortalMode === 'admin';

  // Apply Dark/Light theme class & HTML lang attribute
  useEffect(() => {
    const useDark = renderAdminShell ? true : theme === 'dark';
    document.documentElement.classList.toggle('dark', useDark);
    document.documentElement.lang = language;
  }, [renderAdminShell, theme, language]);

  // Persist local fallback state when unauthenticated
  useEffect(() => {
    if (!user) {
      try {
        localStorage.setItem(LOCAL_CATALOG_KEY, JSON.stringify(catalog));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [catalog, user]);

  useEffect(() => {
    if (!user) {
      try {
        localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(orders));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [orders, user]);

  useEffect(() => {
    if (!user) {
      try {
        localStorage.setItem(LOCAL_WALLET_KEY, JSON.stringify(walletCards));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [walletCards, user]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setWalletCloudReady(false);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
          await ensureClientProfileAndWallets(nextUser, prefsRef.current);
        } catch (err) {
          console.error(err);
        }
      } else {
        migratedLocalWalletUidRef.current = null;
        syncedPrefsUidRef.current = null;
        seededAdminUidRef.current = null;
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
  }, []);

  // Public Storefront Subscriptions (Settings, Deposit Methods, Public Catalog & Platforms)
  useEffect(() => {
    const unsubSettings = subscribeStoreSettings(setStoreSettings);
    const unsubMethods = subscribeDepositMethods(renderAdminShell, setDepositMethods);
    const unsubPubCatalog = subscribePublicCatalog(renderAdminShell, setPublicCatalog);
    const unsubPubPlatforms = subscribePublicPlatforms(renderAdminShell, setPublicPlatforms);
    return () => {
      unsubSettings();
      unsubMethods();
      unsubPubCatalog();
      unsubPubPlatforms();
    };
  }, [renderAdminShell]);

  // Subscribe to Authenticated User & Admin Firestore Collections
  useEffect(() => {
    if (!authReady || !user) return;

    let unsubCatalog = () => {};
    let unsubOrders = () => {};
    let unsubAdminDeposits = () => {};
    let unsubAdminOrders = () => {};
    let unsubPromos = () => {};
    let unsubAllClients = () => {};
    let unsubAdminHexz = () => {};

    if (isAdmin) {
      unsubCatalog = subscribeCatalogItems(
        user.uid,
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
        (err) => console.error('Catalog subscription error:', err)
      );

      unsubOrders = subscribeOrders(
        user.uid,
        (cloudOrders) => setOrders(cloudOrders),
        (err) => console.error('Orders subscription error:', err)
      );

      unsubAdminDeposits = subscribeClientDeposits(null, setAdminClientDeposits);
      unsubAdminOrders = subscribeClientOrders(null, setAdminClientOrders);
      unsubPromos = subscribePromoCodesAdmin(setPromoCodes);
      unsubAllClients = subscribeAllClientsAdmin(setAdminClients);
      unsubAdminHexz = subscribeAdminHexzCatalog(setAdminHexzCatalog);

      if (seededAdminUidRef.current !== user.uid) {
        seededAdminUidRef.current = user.uid;
        void seedStorefrontDataAdmin().catch((err) =>
          console.error('Storefront initial seed error:', err)
        );
      }
    }

    // Client Profile, Wallets, Deposits, Orders, Ledger, Notifications, Sessions
    const unsubProfile = subscribeClientProfile(user.uid, (prof) => {
      setClientProfile(prof);
      if (prof && syncedPrefsUidRef.current !== user.uid) {
        syncedPrefsUidRef.current = user.uid;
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
    });
    const unsubClientWallets = subscribeClientWallets(user.uid, setClientWallets);
    const unsubClientDeposits = subscribeClientDeposits(user.uid, setClientDeposits);
    const unsubClientOrders = subscribeClientOrders(user.uid, setClientOrders);
    const unsubClientLedger = subscribeClientLedger(user.uid, setClientLedger);
    const unsubClientNotifs = subscribeClientNotifications(user.uid, setClientNotifications);
    const unsubClientSessions = subscribeClientSessions(user.uid, setClientSessions);

    const unsubWallet = subscribeWalletCards(
      user.uid,
      (cloudCards) => {
        setWalletCards(cloudCards);
        setWalletCloudReady(true);

        if (migratedLocalWalletUidRef.current !== user.uid) {
          migratedLocalWalletUidRef.current = user.uid;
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
              missingGuestCards.map((card) => addWalletCardInFirestore(user.uid, card))
            )
              .then(() => {
                try {
                  localStorage.removeItem(LOCAL_WALLET_KEY);
                } catch {
                  // Ignore storage errors
                }
              })
              .catch((err) => {
                console.error('Guest wallet migration error:', err);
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
        console.error('Wallet subscription error:', err);
        setWalletCloudReady(true);
      }
    );

    return () => {
      unsubCatalog();
      unsubOrders();
      unsubAdminDeposits();
      unsubAdminOrders();
      unsubPromos();
      unsubAllClients();
      unsubAdminHexz();
      unsubProfile();
      unsubClientWallets();
      unsubClientDeposits();
      unsubClientOrders();
      unsubClientLedger();
      unsubClientNotifs();
      unsubClientSessions();
      unsubWallet();
    };
  }, [authReady, user, isAdmin]);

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

  const handleAuthAction = async () => {
    setAuthError(null);
    if (user) {
      await signOutUser();
      setCatalog(loadLocalCatalog());
      setOrders(loadLocalOrders());
      setWalletCards(loadLocalWallet());
      return;
    }

    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Connexion Google impossible pour le moment.'
      );
    }
  };

  const handleSelectCatalogItem = (itemId: string) => {
    if (!itemId) {
      setForm((prev) => ({ ...prev, catalogItemId: '' }));
      return;
    }

    const found = catalog.find((c) => c.id === itemId);
    if (!found) return;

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
    setForm((prev) => {
      const matchedCatalog = catalog.find(
        (item) =>
          scan.brand &&
          scan.productName &&
          item.brand.toLowerCase() === scan.brand.toLowerCase() &&
          item.productName.toLowerCase() === scan.productName.toLowerCase()
      );

      const supplierUsd =
        scan.supplierPurchasePrice ?? matchedCatalog?.supplierPurchasePrice ?? null;
      const computedPvu =
        supplierUsd !== null
          ? computePvuForCurrency(supplierUsd, prev.saleCurrency)
          : matchedCatalog?.sellingPrice ?? null;
      const decimals =
        prev.saleCurrency === 'DOP' || prev.saleCurrency === 'HTG' ? 0 : 2;

      const extractedNotice = scan.supplierNotice?.trim() || '';
      const existingNote = prev.note.trim();
      let nextNote = existingNote;
      if (extractedNotice) {
        if (!existingNote) {
          nextNote = extractedNotice;
        } else if (!existingNote.includes(extractedNotice)) {
          nextNote = `${existingNote}\n${extractedNotice}`;
        }
      }

      return {
        ...prev,
        catalogItemId: matchedCatalog?.id ?? '',
        isManualProduct: focusManual || !matchedCatalog,
        brand: scan.brand ?? '',
        productName: scan.productName ?? '',
        faceValue: scan.faceValue !== null ? String(scan.faceValue) : '',
        currency: scan.currency ?? prev.currency,
        region: scan.region ?? '',
        quantity: scan.quantity ?? 1,
        giftCardCode: scan.giftCardCode ?? prev.giftCardCode,
        supplierPurchasePrice:
          supplierUsd !== null ? String(supplierUsd) : '',
        unitSellingPrice:
          computedPvu !== null ? computedPvu.toFixed(decimals) : '',
        note: nextNote,
        supplierOrderRef: scan.supplierOrderRef ?? '',
        supplierOrderDate: scan.supplierOrderDate ?? '',
        receiptOptions: {
          ...prev.receiptOptions,
          showSupplierRef: Boolean(scan.supplierOrderRef),
          showGiftCardCode:
            Boolean(scan.giftCardCode) || prev.receiptOptions.showGiftCardCode,
        },
      };
    });
    setActiveView('order');
    setSaveFeedback(
      'Données extraites appliquées au formulaire. Vérifiez le prix de vente puis enregistrez si tout est exact.'
    );
    setTimeout(() => setSaveFeedback(null), 5000);
  };

  const handleSaveOrder = async () => {
    const errors = validateOrderForm(form);
    if (errors.length > 0) return;

    setIsSavingOrder(true);
    setSaveFeedback(null);

    const totals = computeOrderTotals({
      quantity: form.quantity,
      unitSellingPrice: form.unitSellingPrice,
      extraFees: form.extraFees,
      supplierPurchasePrice: form.supplierPurchasePrice,
      saleCurrency: form.saleCurrency,
    });

    const nowIso = new Date().toISOString();
    const orderRecord: SavedOrder = {
      id: `ord-${form.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now()}`,
      receiptNumber: form.receiptNumber.trim(),
      customerName: form.customerName.trim(),
      customerWhatsapp: form.customerWhatsapp.trim(),
      customerEmail: form.customerEmail.trim(),
      customerOrderId: form.customerOrderId.trim(),
      brand: form.brand.trim(),
      productName: form.productName.trim(),
      faceValue: parseOptionalNumber(form.faceValue),
      currency: form.currency.trim() || 'USD',
      region: form.region.trim(),
      quantity: totals.quantity,
      giftCardCode: form.giftCardCode.trim(),
      supplierPurchasePrice: totals.supplierUnitCost,
      unitSellingPrice: totals.unitSellingPrice,
      extraFees: totals.extraFees,
      totalAmount: totals.totalAmount,
      saleCurrency: form.saleCurrency.trim() || 'USD',
      paymentMethod: form.paymentMethod,
      paymentStatus: form.paymentStatus,
      paymentReference: form.paymentReference.trim(),
      note: form.note.trim(),
      supplierOrderRef: form.supplierOrderRef.trim(),
      supplierOrderDate: form.supplierOrderDate.trim(),
      showSupplierRef: form.receiptOptions.showSupplierRef,
      showRegionNotice: form.receiptOptions.showRegionNotice,
      showWhatsappContact: form.receiptOptions.showWhatsappContact,
      showUnitBreakdown: form.receiptOptions.showUnitBreakdown,
      showGiftCardCode: form.receiptOptions.showGiftCardCode,
      customFooterNote: form.receiptOptions.customFooterNote.trim(),
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    try {
      if (user) {
        await saveOrderToFirestore(user.uid, orderRecord);
        setSaveFeedback(`Commande ${orderRecord.receiptNumber} enregistrée dans le cloud.`);
      } else {
        setOrders((prev) => [orderRecord, ...prev]);
        setSaveFeedback(
          `Commande ${orderRecord.receiptNumber} enregistrée localement.`
        );
      }
      setTimeout(() => setSaveFeedback(null), 4000);
    } catch (err) {
      setSaveFeedback(
        err instanceof Error
          ? `Erreur d'enregistrement : ${err.message}`
          : "Impossible d'enregistrer la commande."
      );
    } finally {
      setIsSavingOrder(false);
    }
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
    setForm({
      receiptNumber: order.receiptNumber,
      customerName: order.customerName,
      customerWhatsapp: order.customerWhatsapp,
      customerEmail: order.customerEmail ?? '',
      customerOrderId: order.customerOrderId,
      catalogItemId: '',
      isManualProduct: true,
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

  const resolvedPublicPlatforms = reconcilePublicPlatformsFromCatalog(
    publicCatalog,
    publicPlatforms,
    derivePlatformsFromCatalogItems
  );

  // If NOT in Admin Workspace mode, render full Customer Platform (<ClientPortal />)
  if (!renderAdminShell) {
    return (
      <>
        {authError && (
          <div className="no-print bg-rose-950/90 border-b border-rose-500/40 text-rose-100 text-xs px-4 py-2 flex items-center justify-between gap-4">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="underline text-rose-300 cursor-pointer shrink-0"
            >
              Fermer
            </button>
          </div>
        )}
        <ClientPortal
          lang={language}
          theme={theme}
          currency={preferredCurrency}
          user={user}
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
          onChangeLanguage={handleChangeLanguage}
          onChangeTheme={handleChangeTheme}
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

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
      {/* Admin Top Bar Contract: 3 zones separated cleanly */}
      <header className="no-print border-b border-zinc-800/90 bg-[#0D0E12]">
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
              onClick={() => void handleAuthAction()}
              className="inline-flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/60 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                  <span>Connexion Google</span>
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
      </header>

      {authError && (
        <div className="no-print max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="alert"
            className="text-xs bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-4"
          >
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="underline text-rose-300 cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Main Admin Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10">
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
                onSaveOrder={handleSaveOrder}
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
              handleSelectCatalogItem(item.id);
              setActiveView('order');
            }}
          />
        )}

        {activeView === 'history' && (
          <OrdersHistoryView
            orders={orders}
            onLoadOrder={handleLoadOrderIntoForm}
            onUpdateStatus={handleUpdateOrderStatus}
            onDeleteOrder={handleDeleteOrder}
            onCreateNew={() => {
              setForm(createInitialOrderForm());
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
      </main>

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
      />
    </div>
  );
}
