import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Eye, LogIn, LogOut } from 'lucide-react';
import { CatalogManagerView } from './components/CatalogManagerView';
import { EtopupLogo } from './components/EtopupLogo';
import { EWalletView } from './components/EWalletView';
import { OrderForm } from './components/OrderForm';
import { OrdersHistoryView } from './components/OrdersHistoryView';
import { ReceiptPreview } from './components/ReceiptPreview';
import { SupplierScanModal } from './components/SupplierScanModal';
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
  computeOrderTotals,
  computePvuForCurrency,
  generateReceiptNumber,
  parseOptionalNumber,
  validateOrderForm,
} from './utils/orderMath';
import { decodeWalletQrString, type WalletQrPayload } from './utils/walletQr';

type ActiveView = 'order' | 'catalog' | 'history' | 'ewallet';

const LOCAL_CATALOG_KEY = 'etopup_giftcard_catalog_v2';
const LOCAL_ORDERS_KEY = 'etopup_giftcard_orders_v1';
const LOCAL_WALLET_KEY = 'etopup_giftcard_wallet_v1';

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

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('order');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [catalog, setCatalog] = useState<CatalogItem[]>(() => loadLocalCatalog());
  const [orders, setOrders] = useState<SavedOrder[]>(() => loadLocalOrders());
  const [walletCards, setWalletCards] = useState<WalletCard[]>(() => loadLocalWallet());
  const [form, setForm] = useState<GiftCardOrderForm>(() => createInitialOrderForm());

  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [walletFeedback, setWalletFeedback] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const receiptSectionRef = useRef<HTMLDivElement | null>(null);
  const formSectionRef = useRef<HTMLDivElement | null>(null);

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
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
        } catch (err) {
          console.error(err);
        }
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to Firestore collections when authenticated
  useEffect(() => {
    if (!authReady || !user) return;

    const unsubCatalog = subscribeCatalogItems(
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
      (err) => {
        console.error('Catalog subscription error:', err);
      }
    );

    const unsubOrders = subscribeOrders(
      user.uid,
      (cloudOrders) => {
        setOrders(cloudOrders);
      },
      (err) => {
        console.error('Orders subscription error:', err);
      }
    );

    const unsubWallet = subscribeWalletCards(
      user.uid,
      (cloudCards) => {
        setWalletCards(cloudCards);
      },
      (err) => {
        console.error('Wallet subscription error:', err);
      }
    );

    return () => {
      unsubCatalog();
      unsubOrders();
      unsubWallet();
    };
  }, [authReady, user]);

  const handleClaimWalletCard = async (payload: WalletQrPayload) => {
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

    if (user) {
      await addWalletCardInFirestore(user.uid, newCard);
    } else {
      setWalletCards((prev) => [newCard, ...prev]);
    }
    setWalletFeedback(
      `Carte ${newCard.productName} ajoutée au E-Wallet (${newCard.receiptNumber}).`
    );
    setTimeout(() => setWalletFeedback(null), 4500);
  };

  // Handle ?wallet_claim=... deep link from scanned QR code
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('wallet_claim');
    if (!token) return;

    const decoded = decodeWalletQrString(window.location.href);
    params.delete('wallet_claim');
    const cleanQuery = params.toString();
    const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`;
    window.history.replaceState({}, '', nextUrl);

    if (decoded) {
      void handleClaimWalletCard(decoded);
      setActiveView('ewallet');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

      const supplierUsd = scan.supplierPurchasePrice ?? matchedCatalog?.supplierPurchasePrice ?? null;
      const computedPvu =
        supplierUsd !== null
          ? computePvuForCurrency(supplierUsd, prev.saleCurrency)
          : matchedCatalog?.sellingPrice ?? null;
      const decimals =
        prev.saleCurrency === 'DOP' || prev.saleCurrency === 'HTG' ? 0 : 2;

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
        supplierOrderRef: scan.supplierOrderRef ?? '',
        supplierOrderDate: scan.supplierOrderDate ?? '',
        receiptOptions: {
          ...prev.receiptOptions,
          showSupplierRef: Boolean(scan.supplierOrderRef),
          showGiftCardCode: Boolean(scan.giftCardCode) || prev.receiptOptions.showGiftCardCode,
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
      c.giftCardCode === (form.receiptOptions.showGiftCardCode ? form.giftCardCode.trim() : '')
  );

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 on desktop */}
      <header className="no-print border-b border-zinc-800/90 bg-[#0D0E12]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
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

          {/* Zone 2: Clean single-line nav links (desktop) */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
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

          {/* Zone 3: Primary Account / Cloud Sync Action */}
          <div className="shrink-0">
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

        {/* Mobile navigation strip (< md) */}
        <nav
          aria-label="Navigation mobile"
          className="md:hidden border-t border-zinc-800/80 px-3 py-2 flex items-center justify-between gap-1 text-xs font-medium overflow-x-auto"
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

      {/* Main Content */}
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

        {activeView === 'ewallet' && (
          <EWalletView
            cards={walletCards}
            onClaimCard={handleClaimWalletCard}
            onToggleStatus={handleToggleWalletStatus}
            onDeleteCard={handleDeleteWalletCard}
            walletFeedback={walletFeedback}
          />
        )}
      </main>

      {/* Mobile Receipt Quick-Jump Button (strictly compact, < 15% viewport height) */}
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

      {/* Supplier Screenshot OCR Modal */}
      <SupplierScanModal
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        onApplyToForm={handleApplyScanToForm}
      />
    </div>
  );
}
