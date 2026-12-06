import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Gift,
  Heart,
  LayoutGrid,
  List,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { SavedOrder, ScanExtractionResult } from '../types/receipt';
import {
  generateIdempotencyKey,
  getHexzProductBadge,
  groupHexzCatalogByPlatform,
  mapHexzLikesOrderToScanExtraction,
  mapHexzOrderToScanExtraction,
  type HexzCatalogProduct,
  type HexzFailurePolicy,
  type HexzLikesOptions,
  type HexzLikesOrder,
  type HexzOrderDetail,
  type HexzPlayerValidationResult,
  type HexzStatusPayload,
} from '../utils/hexzApi';
import {
  cancelHexzLikesOrder,
  createHexzLikesOrder,
  createHexzOrder,
  fetchHexzCatalog,
  fetchHexzLikesDetail,
  fetchHexzLikesOptions,
  fetchHexzLikesOrders,
  fetchHexzOrderDetail,
  fetchHexzOrders,
  fetchHexzStatus,
  retryHexzOrder,
  validateHexzPlayer,
} from '../utils/hexzClient';
import { computePvuForCurrency } from '../utils/orderMath';

interface HexzIntegrationModalProps {
  isOpen: boolean;
  user: User | null;
  status: HexzStatusPayload | null;
  onStatusChange: (next: HexzStatusPayload) => void;
  onClose: () => void;
  onApplyOrderToReceipt: (extraction: ScanExtractionResult) => void;
  onAutoSaveHexzOrder?: (
    order: HexzOrderDetail,
    section?: string | null
  ) => Promise<SavedOrder | void> | void;
  onAutoSaveHexzLikesOrder?: (
    likesOrder: HexzLikesOrder
  ) => Promise<SavedOrder | void> | void;
}

type ModalTab = 'import' | 'order' | 'status';
type CatalogBrowseMode = 'platforms' | 'all';
type OrderRightMode = 'product' | 'likes';

const SECTION_LABELS: Record<string, string> = {
  all: 'Tout',
  recharge: 'Recharges directes',
  evo: 'EVO',
  pass: 'Pass & cartes',
  pin: 'PIN',
  gift_card: 'Cartes cadeaux',
};

const LIKES_PRESETS = [200, 500, 1000, 2000, 5000];

export const HexzIntegrationModal: React.FC<HexzIntegrationModalProps> = ({
  isOpen,
  user,
  status,
  onStatusChange,
  onClose,
  onApplyOrderToReceipt,
  onAutoSaveHexzOrder,
  onAutoSaveHexzLikesOrder,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('import');
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  // Import existing order state
  const [orderLookupRef, setOrderLookupRef] = useState('');
  const [recentOrders, setRecentOrders] = useState<HexzOrderDetail[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isRetryingImportOrder, setIsRetryingImportOrder] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<HexzOrderDetail | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Catalog Explorer state
  const [catalogItems, setCatalogItems] = useState<HexzCatalogProduct[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [browseMode, setBrowseMode] = useState<CatalogBrowseMode>('platforms');
  const [selectedPlatformId, setSelectedPlatformId] = useState<string | null>(null);
  const [platformRegion, setPlatformRegion] = useState<string>('all');
  const [catalogSection, setCatalogSection] = useState<string>('all');
  const [hideOutOfStock, setHideOutOfStock] = useState(false);

  // Direct HEXZ Product Order state
  const [rightMode, setRightMode] = useState<OrderRightMode>('product');
  const [selectedProduct, setSelectedProduct] = useState<HexzCatalogProduct | null>(null);
  const [orderQty, setOrderQty] = useState(1);
  const [targetValues, setTargetValues] = useState<Record<string, string>>({});
  const [giftMessage, setGiftMessage] = useState('');
  const [onFailure, setOnFailure] = useState<HexzFailurePolicy>('retry');
  const [orderNote, setOrderNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [confirmStep, setConfirmStep] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [isRefreshingPlacedOrder, setIsRefreshingPlacedOrder] = useState(false);
  const [isRetryingPlacedOrder, setIsRetryingPlacedOrder] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<HexzOrderDetail | null>(null);
  const [autoSavedReceiptNumber, setAutoSavedReceiptNumber] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Player ID Validation state
  const [isValidatingPlayer, setIsValidatingPlayer] = useState(false);
  const [playerValidation, setPlayerValidation] =
    useState<HexzPlayerValidationResult | null>(null);
  const [playerValidationError, setPlayerValidationError] = useState<string | null>(null);

  // Free Fire Likes state
  const [likesOptions, setLikesOptions] = useState<HexzLikesOptions | null>(null);
  const [isLoadingLikesOptions, setIsLoadingLikesOptions] = useState(false);
  const [likesOrders, setLikesOrders] = useState<HexzLikesOrder[]>([]);
  const [isLoadingLikesOrders, setIsLoadingLikesOrders] = useState(false);
  const [likesPlayerId, setLikesPlayerId] = useState('');
  const [likesRegion, setLikesRegion] = useState('SAC');
  const [likesQuantity, setLikesQuantity] = useState(200);
  const [likesNote, setLikesNote] = useState('');
  const [likesIdempotencyKey, setLikesIdempotencyKey] = useState(() =>
    generateIdempotencyKey('etp-lks')
  );
  const [likesConfirmStep, setLikesConfirmStep] = useState(false);
  const [isSubmittingLikes, setIsSubmittingLikes] = useState(false);
  const [placedLikesOrder, setPlacedLikesOrder] = useState<HexzLikesOrder | null>(null);
  const [autoSavedLikesReceiptNumber, setAutoSavedLikesReceiptNumber] = useState<string | null>(
    null
  );
  const [isUpdatingLikesId, setIsUpdatingLikesId] = useState<string | null>(null);
  const [likesError, setLikesError] = useState<string | null>(null);

  const refreshStatus = async () => {
    if (!user) return;
    setIsCheckingStatus(true);
    try {
      const next = await fetchHexzStatus(user);
      onStatusChange(next);
    } catch (err) {
      onStatusChange({
        configured: true,
        connected: false,
        sandbox: status?.sandbox ?? false,
        availableBalance: null,
        heldBalance: null,
        totalBalance: null,
        currency: 'USD',
        error: err instanceof Error ? err.message : 'Erreur de statut HEXZ.',
      });
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const loadRecentOrders = async () => {
    if (!user) return;
    setIsLoadingOrders(true);
    setImportError(null);
    try {
      const res = await fetchHexzOrders(user, 20);
      setRecentOrders(res.orders);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Impossible de lister les commandes HEXZ.'
      );
    } finally {
      setIsLoadingOrders(false);
    }
  };

  const loadCatalog = async (forceRefresh = false) => {
    if (!user) return;
    setIsLoadingCatalog(true);
    setOrderError(null);
    try {
      const res = await fetchHexzCatalog(user, {
        outOfStock: 'show',
        refresh: forceRefresh,
      });
      setCatalogItems(res.items);
    } catch (err) {
      setOrderError(
        err instanceof Error ? err.message : 'Impossible de charger le catalogue HEXZ.'
      );
    } finally {
      setIsLoadingCatalog(false);
    }
  };

  const loadLikesData = async () => {
    if (!user) return;
    setIsLoadingLikesOptions(true);
    setIsLoadingLikesOrders(true);
    setLikesError(null);
    try {
      const [optRes, ordRes] = await Promise.all([
        fetchHexzLikesOptions(user),
        fetchHexzLikesOrders(user, 15),
      ]);
      setLikesOptions(optRes.options);
      setLikesOrders(ordRes.orders);
      if (optRes.options.regions.length > 0) {
        const hasCurrent = optRes.options.regions.some((r) => r.code === likesRegion);
        if (!hasCurrent) {
          setLikesRegion(optRes.options.regions[0].code);
        }
      }
      setLikesQuantity((prev) =>
        Math.max(optRes.options.minQuantity, Math.min(optRes.options.maxQuantity, prev))
      );
    } catch (err) {
      setLikesError(
        err instanceof Error ? err.message : 'Impossible de charger Free Fire Likes.'
      );
    } finally {
      setIsLoadingLikesOptions(false);
      setIsLoadingLikesOrders(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !user) return;
    void refreshStatus();
    void loadRecentOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user]);

  useEffect(() => {
    if (isOpen && activeTab === 'order' && catalogItems.length === 0 && !isLoadingCatalog) {
      void loadCatalog(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (isOpen && activeTab === 'order' && rightMode === 'likes' && !likesOptions) {
      void loadLikesData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab, rightMode]);

  const platforms = useMemo(
    () => groupHexzCatalogByPlatform(catalogItems),
    [catalogItems]
  );

  const selectedPlatform = useMemo(
    () => platforms.find((p) => p.familyId === selectedPlatformId) ?? null,
    [platforms, selectedPlatformId]
  );

  const filteredPlatforms = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return platforms.filter((platform) => {
      if (catalogSection !== 'all' && !platform.sections.includes(catalogSection)) {
        return false;
      }
      if (!q) return true;
      if (platform.familyName.toLowerCase().includes(q)) return true;
      return catalogItems.some(
        (item) =>
          (item.familyId === platform.familyId ||
            item.familyName === platform.familyName) &&
          (item.name.toLowerCase().includes(q) ||
            item.sku.toLowerCase().includes(q) ||
            item.region.toLowerCase().includes(q))
      );
    });
  }, [platforms, catalogSearch, catalogSection, catalogItems]);

  const platformAvailableSections = useMemo(() => {
    if (!selectedPlatformId) {
      return ['all', 'recharge', 'evo', 'pass', 'pin', 'gift_card'];
    }
    const itemsInPlat = catalogItems.filter((item) => {
      const famId =
        item.familyId ||
        item.familyName.toLowerCase().replace(/[^a-z0-9]+/g, '-') ||
        'other';
      if (famId !== selectedPlatformId) return false;
      if (platformRegion !== 'all' && item.region !== platformRegion) return false;
      return true;
    });
    const present = new Set(itemsInPlat.map((i) => i.section));
    const ordered = ['recharge', 'evo', 'pass', 'pin', 'gift_card'].filter((s) =>
      present.has(s)
    );
    return ['all', ...ordered];
  }, [catalogItems, selectedPlatformId, platformRegion]);

  const filteredCatalogResult = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const matched = catalogItems.filter((item) => {
      if (hideOutOfStock && !item.inStock) return false;

      if (selectedPlatformId && browseMode === 'platforms') {
        const famId =
          item.familyId ||
          item.familyName.toLowerCase().replace(/[^a-z0-9]+/g, '-') ||
          'other';
        if (famId !== selectedPlatformId) return false;
        if (platformRegion !== 'all' && item.region !== platformRegion) return false;
      }

      if (catalogSection !== 'all' && item.section !== catalogSection) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.familyName.toLowerCase().includes(q) ||
        item.region.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q)
      );
    });

    return {
      totalMatched: matched.length,
      visible: matched.slice(0, 250),
    };
  }, [
    catalogItems,
    catalogSearch,
    catalogSection,
    hideOutOfStock,
    selectedPlatformId,
    browseMode,
    platformRegion,
  ]);

  if (!isOpen) return null;

  const isFreeFirePlatform =
    selectedPlatformId === 'free-fire' ||
    (selectedPlatform ? /free\s*fire/i.test(selectedPlatform.familyName) : false);

  const handleOpenPlatform = (familyId: string) => {
    setSelectedPlatformId(familyId);
    setBrowseMode('platforms');
    setRightMode('product');
    setPlatformRegion('all');
    setCatalogSection('all');
  };

  const handleOpenLikesMode = () => {
    setRightMode('likes');
    setConfirmStep(false);
    setLikesConfirmStep(false);
    setLikesError(null);
  };

  const handleFetchOrder = async (refOrId: string) => {
    const cleaned = refOrId.trim();
    if (!cleaned || !user) return;
    setIsLoadingDetail(true);
    setImportError(null);
    try {
      const detail = await fetchHexzOrderDetail(user, cleaned);
      setSelectedOrder(detail);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Commande HEXZ introuvable.'
      );
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleRetryOrderFromImport = async (orderId: string) => {
    if (!user) return;
    setIsRetryingImportOrder(true);
    setImportError(null);
    try {
      const res = await retryHexzOrder(user, orderId);
      if (res.order) {
        setSelectedOrder(res.order);
        if (onAutoSaveHexzOrder) {
          void Promise.resolve(onAutoSaveHexzOrder(res.order, null)).catch(() => {});
        }
      }
      void loadRecentOrders();
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Échec de relance de la commande.'
      );
    } finally {
      setIsRetryingImportOrder(false);
    }
  };

  const handleSelectProduct = (item: HexzCatalogProduct) => {
    setRightMode('product');
    setSelectedProduct(item);
    setOrderQty(Math.max(1, item.minQuantity));
    setTargetValues({});
    setGiftMessage('');
    setConfirmStep(false);
    setPlacedOrder(null);
    setAutoSavedReceiptNumber(null);
    setOrderError(null);
    setPlayerValidation(null);
    setPlayerValidationError(null);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const handleValidatePlayer = async () => {
    if (!user || !selectedProduct) return;
    const cleanTarget: Record<string, string> = {};
    for (const field of selectedProduct.targetFields) {
      const val = (targetValues[field] ?? '').trim();
      if (val) cleanTarget[field] = val;
    }
    if (Object.keys(cleanTarget).length === 0) {
      setPlayerValidationError('Veuillez saisir l’identifiant du joueur avant de vérifier.');
      return;
    }

    setIsValidatingPlayer(true);
    setPlayerValidationError(null);
    try {
      const res = await validateHexzPlayer(user, {
        productId: selectedProduct.productId,
        targetPayload: cleanTarget,
      });
      setPlayerValidation(res.validation);
    } catch (err) {
      setPlayerValidationError(
        err instanceof Error ? err.message : 'Impossible de vérifier l’ID joueur.'
      );
    } finally {
      setIsValidatingPlayer(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!user || !selectedProduct) return;
    setIsSubmittingOrder(true);
    setOrderError(null);

    try {
      const cleanTarget: Record<string, string> = {};
      for (const field of selectedProduct.targetFields) {
        const val = (targetValues[field] ?? '').trim();
        if (val) cleanTarget[field] = val;
      }

      const created = await createHexzOrder(user, {
        catalogItemId: selectedProduct.productId,
        quantity: orderQty,
        idempotencyKey,
        targetPayload: Object.keys(cleanTarget).length > 0 ? cleanTarget : undefined,
        giftMessage:
          selectedProduct.acceptsGiftMessage && giftMessage.trim()
            ? giftMessage.trim()
            : undefined,
        onFailure,
        note: orderNote.trim() || undefined,
      });

      setPlacedOrder(created);
      setConfirmStep(false);
      setIdempotencyKey(generateIdempotencyKey());
      if (onAutoSaveHexzOrder) {
        try {
          const saved = await onAutoSaveHexzOrder(created, selectedProduct.section);
          if (saved && typeof saved === 'object' && 'receiptNumber' in saved) {
            setAutoSavedReceiptNumber(saved.receiptNumber);
          }
        } catch {
          // Non-fatal: order succeeded on HEXZ
        }
      }
      void refreshStatus();
      void loadRecentOrders();
    } catch (err) {
      setOrderError(
        err instanceof Error ? err.message : 'Échec de création de commande HEXZ.'
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleRefreshPlacedOrder = async () => {
    if (!user || !placedOrder) return;
    setIsRefreshingPlacedOrder(true);
    setOrderError(null);
    try {
      const refreshed = await fetchHexzOrderDetail(
        user,
        placedOrder.referenceCode || placedOrder.id
      );
      setPlacedOrder(refreshed);
      if (onAutoSaveHexzOrder) {
        void Promise.resolve(onAutoSaveHexzOrder(refreshed, selectedProduct?.section ?? null))
          .then((saved) => {
            if (saved && typeof saved === 'object' && 'receiptNumber' in saved) {
              setAutoSavedReceiptNumber(saved.receiptNumber);
            }
          })
          .catch(() => {});
      }
      void refreshStatus();
      void loadRecentOrders();
    } catch (err) {
      setOrderError(
        err instanceof Error ? err.message : 'Impossible d’actualiser la commande.'
      );
    } finally {
      setIsRefreshingPlacedOrder(false);
    }
  };

  const handleRetryPlacedOrder = async () => {
    if (!user || !placedOrder) return;
    setIsRetryingPlacedOrder(true);
    setOrderError(null);
    try {
      const retried = await retryHexzOrder(
        user,
        placedOrder.referenceCode || placedOrder.id
      );
      if (retried.order) {
        setPlacedOrder(retried.order);
        if (onAutoSaveHexzOrder) {
          void Promise.resolve(
            onAutoSaveHexzOrder(retried.order, selectedProduct?.section ?? null)
          )
            .then((saved) => {
              if (saved && typeof saved === 'object' && 'receiptNumber' in saved) {
                setAutoSavedReceiptNumber(saved.receiptNumber);
              }
            })
            .catch(() => {});
        }
      }
      void loadRecentOrders();
    } catch (err) {
      setOrderError(
        err instanceof Error ? err.message : 'Impossible de relancer la livraison.'
      );
    } finally {
      setIsRetryingPlacedOrder(false);
    }
  };

  const handleSubmitLikesOrder = async () => {
    if (!user) return;
    setIsSubmittingLikes(true);
    setLikesError(null);
    try {
      const res = await createHexzLikesOrder(user, {
        playerId: likesPlayerId.trim(),
        region: likesRegion,
        quantity: likesQuantity,
        idempotencyKey: likesIdempotencyKey,
        note: likesNote.trim() || undefined,
      });
      setPlacedLikesOrder(res.likesOrder);
      setLikesConfirmStep(false);
      setLikesIdempotencyKey(generateIdempotencyKey('etp-lks'));
      if (onAutoSaveHexzLikesOrder) {
        try {
          const saved = await onAutoSaveHexzLikesOrder(res.likesOrder);
          if (saved && typeof saved === 'object' && 'receiptNumber' in saved) {
            setAutoSavedLikesReceiptNumber(saved.receiptNumber);
          }
        } catch {
          // Non-fatal
        }
      }
      void refreshStatus();
      void loadLikesData();
    } catch (err) {
      setLikesError(
        err instanceof Error ? err.message : 'Échec de création de commande Likes.'
      );
    } finally {
      setIsSubmittingLikes(false);
    }
  };

  const handleRefreshLikesOrder = async (likesId: string) => {
    if (!user) return;
    setIsUpdatingLikesId(likesId);
    setLikesError(null);
    try {
      const res = await fetchHexzLikesDetail(user, likesId);
      setLikesOrders((prev) =>
        prev.map((o) => (o.id === res.likesOrder.id ? res.likesOrder : o))
      );
      if (placedLikesOrder?.id === res.likesOrder.id) {
        setPlacedLikesOrder(res.likesOrder);
      }
      if (onAutoSaveHexzLikesOrder) {
        void Promise.resolve(onAutoSaveHexzLikesOrder(res.likesOrder))
          .then((saved) => {
            if (saved && typeof saved === 'object' && 'receiptNumber' in saved) {
              setAutoSavedLikesReceiptNumber(saved.receiptNumber);
            }
          })
          .catch(() => {});
      }
      void refreshStatus();
    } catch (err) {
      setLikesError(
        err instanceof Error ? err.message : 'Impossible d’actualiser le suivi Likes.'
      );
    } finally {
      setIsUpdatingLikesId(null);
    }
  };

  const handleCancelLikesOrder = async (likesId: string) => {
    if (!user) return;
    setIsUpdatingLikesId(likesId);
    setLikesError(null);
    try {
      const res = await cancelHexzLikesOrder(user, likesId);
      setLikesOrders((prev) =>
        prev.map((o) => (o.id === res.likesOrder.id ? res.likesOrder : o))
      );
      if (placedLikesOrder?.id === res.likesOrder.id) {
        setPlacedLikesOrder(res.likesOrder);
      }
      if (onAutoSaveHexzLikesOrder) {
        void Promise.resolve(onAutoSaveHexzLikesOrder(res.likesOrder)).catch(() => {});
      }
      void refreshStatus();
    } catch (err) {
      setLikesError(
        err instanceof Error ? err.message : 'Impossible d’annuler la commande Likes.'
      );
    } finally {
      setIsUpdatingLikesId(null);
    }
  };

  const handleApplyToReceipt = (order: HexzOrderDetail) => {
    const extraction = mapHexzOrderToScanExtraction(order, selectedProduct?.section ?? null);
    onApplyOrderToReceipt(extraction);
    onClose();
  };

  const handleApplyLikesToReceipt = (likesOrder: HexzLikesOrder) => {
    const extraction = mapHexzLikesOrderToScanExtraction(likesOrder);
    onApplyOrderToReceipt(extraction);
    onClose();
  };

  const selectedEstimatedTotal =
    selectedProduct?.priceNumber !== null && selectedProduct?.priceNumber !== undefined
      ? (selectedProduct.priceNumber * orderQty).toFixed(4)
      : null;

  const estimatedLikesTotal =
    likesOptions?.pricePer100Number !== null &&
    likesOptions?.pricePer100Number !== undefined
      ? ((likesQuantity / 100) * likesOptions.pricePer100Number).toFixed(4)
      : null;

  const isSandbox = status?.sandbox ?? true;
  const showPlatformGrid =
    browseMode === 'platforms' && !selectedPlatformId && !catalogSearch.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hexz-modal-title"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-[#111216] border border-zinc-800 rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <Server className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="hexz-modal-title"
                  className="font-display text-base font-bold text-white"
                >
                  Connecteur HEXZ Distribution API
                </h2>
                {status?.connected && (
                  <span
                    className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                      isSandbox
                        ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
                        : 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                    }`}
                  >
                    {isSandbox ? 'Mode Test (Sandbox)' : 'Production (Réel)'}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400">
                {status?.connected
                  ? `Solde disponible : ${status.availableBalance ?? '—'} ${status.currency}${
                      status.heldBalance && status.heldBalance !== '0.0000'
                        ? ` · Retenu : ${status.heldBalance} ${status.currency}`
                        : ''
                    }`
                  : status?.error || 'Vérification de la connexion HEXZ...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshStatus()}
              disabled={isCheckingStatus}
              aria-label="Actualiser le statut HEXZ"
              className="p-2 rounded-lg text-zinc-400 hover:text-amber-300 hover:bg-zinc-900 border border-zinc-800 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isCheckingStatus ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le connecteur HEXZ"
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-zinc-800 flex items-center gap-2 bg-[#0D0E12]">
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'import'
                ? 'border-amber-500 text-amber-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Importer commande
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('order')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'order'
                ? 'border-amber-500 text-amber-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Commander sur HEXZ
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('status')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'status'
                ? 'border-amber-500 text-amber-400'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Statut & Solde
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5">
          {/* TAB 1: IMPORT ORDER */}
          {activeTab === 'import' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleFetchOrder(orderLookupRef);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={orderLookupRef}
                  onChange={(e) => setOrderLookupRef(e.target.value)}
                  placeholder="Référence ou ID commande HEXZ (ex. HXD-20261202-...)"
                  aria-label="Référence commande HEXZ"
                  className="flex-1 bg-[#09090B] border border-zinc-700 rounded-lg px-3.5 py-2 text-sm font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  disabled={isLoadingDetail || !orderLookupRef.trim()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isLoadingDetail ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Charger commande & code
                </button>
              </form>

              {importError && (
                <div
                  role="alert"
                  className="text-xs bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded-lg p-3"
                >
                  {importError}
                </div>
              )}

              {selectedOrder && (
                <div className="bg-zinc-950/90 border border-amber-500/35 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-mono text-amber-400">
                        {selectedOrder.referenceCode}
                      </span>
                      <h3 className="text-sm font-bold text-white">
                        {selectedOrder.items[0]?.productName || 'Commande HEXZ'}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedOrder.waitingForStock && (
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300">
                          Attente stock
                        </span>
                      )}
                      {selectedOrder.queued && (
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-sky-300">
                          En file
                        </span>
                      )}
                      <span className="text-[11px] font-mono uppercase px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                        {selectedOrder.status}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-zinc-500 block">Région</span>
                      <span className="text-zinc-200">
                        {selectedOrder.items[0]?.stockRegion
                          ? `${selectedOrder.items[0]?.region || '—'} (Stock: ${selectedOrder.items[0].stockRegion})`
                          : selectedOrder.items[0]?.region || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">Quantité</span>
                      <span className="font-mono text-zinc-200">
                        {selectedOrder.items[0]?.deliveredQuantity
                          ? `${selectedOrder.items[0].deliveredQuantity}/${selectedOrder.items[0]?.quantity ?? 1}`
                          : selectedOrder.items[0]?.quantity ?? 1}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">Total HEXZ</span>
                      <span className="font-mono text-zinc-200">
                        {selectedOrder.totalAmount !== null
                          ? `${selectedOrder.totalAmount.toFixed(4)} ${selectedOrder.currency}`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-500 block">Codes livrés</span>
                      <span className="font-mono text-amber-300">
                        {selectedOrder.codes.length > 0
                          ? selectedOrder.codes.join(', ')
                          : selectedOrder.items[0]?.playerName
                          ? `Joueur : ${selectedOrder.items[0].playerName}`
                          : 'Aucun code'}
                      </span>
                    </div>
                  </div>

                  {selectedOrder.statusReasonMessage && (
                    <p className="text-[11px] text-zinc-300 bg-zinc-900/80 border border-zinc-800 rounded-lg px-3 py-2">
                      {selectedOrder.statusReasonMessage}
                    </p>
                  )}

                  {selectedOrder.actionRequired?.reason === 'mailbox_full' && (
                    <div className="bg-amber-950/35 border border-amber-500/40 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                      <span>
                        Boîte mail du joueur pleine ({selectedOrder.actionRequired.deliveredQuantity}/
                        {selectedOrder.actionRequired.requestedQuantity} livrés). Demandez au client de libérer sa messagerie puis relancez.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRetryOrderFromImport(
                            selectedOrder.referenceCode || selectedOrder.id
                          )
                        }
                        disabled={isRetryingImportOrder}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw
                          className={`w-3.5 h-3.5 ${isRetryingImportOrder ? 'animate-spin' : ''}`}
                        />
                        Réessayer livraison
                      </button>
                    </div>
                  )}

                  {selectedOrder.codesPermissionMissing && (
                    <p className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2">
                      Permission <code>codes:read</code> absente sur cette clé API HEXZ : activez « Códigos - lectura » dans votre portail HEXZ pour récupérer les PIN automatiquement.
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleFetchOrder(selectedOrder.referenceCode || selectedOrder.id)
                      }
                      disabled={isLoadingDetail}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-zinc-500 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingDetail ? 'animate-spin' : ''}`}
                      />
                      Actualiser statut
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplyToReceipt(selectedOrder)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                    >
                      <PackageCheck className="w-4 h-4" />
                      Appliquer au reçu E-TOPUP
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                    Commandes récentes HEXZ
                  </h3>
                  <button
                    type="button"
                    onClick={() => void loadRecentOrders()}
                    disabled={isLoadingOrders}
                    className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingOrders ? 'animate-spin' : ''}`}
                    />
                    Actualiser
                  </button>
                </div>

                {isLoadingOrders && recentOrders.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-500">
                    Chargement de l’historique HEXZ...
                  </div>
                ) : recentOrders.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800 rounded-xl">
                    Aucune commande trouvée sur cet environnement HEXZ.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl bg-zinc-950/60 max-h-64 overflow-y-auto">
                    {recentOrders.map((ord) => (
                      <div
                        key={ord.id || ord.referenceCode}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-zinc-900/50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-amber-300">
                              {ord.referenceCode}
                            </span>
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                              {ord.status}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-300 truncate mt-0.5">
                            {ord.items[0]?.productName || 'Produit'} · Qté{' '}
                            {ord.items[0]?.quantity ?? 1} ·{' '}
                            {ord.totalAmount !== null
                              ? `${ord.totalAmount.toFixed(4)} ${ord.currency}`
                              : '—'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setOrderLookupRef(ord.referenceCode);
                            void handleFetchOrder(ord.referenceCode || ord.id);
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-amber-400 border border-zinc-700 hover:border-amber-500/60 cursor-pointer shrink-0"
                        >
                          Ouvrir & lire code
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: PLACE ORDER ON HEXZ */}
          {activeTab === 'order' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Platform / Region / Section Explorer OR Likes History */}
              <div className="lg:col-span-7 space-y-3">
                {/* Search & View Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={catalogSearch}
                      onChange={(e) => {
                        setCatalogSearch(e.target.value);
                        if (rightMode === 'likes' && e.target.value.trim()) {
                          setRightMode('product');
                        }
                      }}
                      placeholder="Rechercher plateforme ou produit (Free Fire, Netflix, Roblox...)"
                      aria-label="Rechercher dans le catalogue HEXZ"
                      className="w-full bg-[#09090B] border border-zinc-700 rounded-lg pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="inline-flex rounded-lg border border-zinc-700 bg-[#09090B] p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBrowseMode('platforms');
                        setRightMode('product');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                        browseMode === 'platforms' && rightMode !== 'likes'
                          ? 'bg-amber-500 text-zinc-950'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Plateformes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBrowseMode('all');
                        setSelectedPlatformId(null);
                        setRightMode('product');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium cursor-pointer ${
                        browseMode === 'all' && rightMode !== 'likes'
                          ? 'bg-amber-500 text-zinc-950'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      Tous les produits
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenLikesMode}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      rightMode === 'likes'
                        ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:border-rose-500/60 hover:text-rose-300'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5" />
                    Likes Free Fire
                  </button>

                  <button
                    type="button"
                    onClick={() => void loadCatalog(true)}
                    disabled={isLoadingCatalog}
                    title="Recharger tout le catalogue depuis HEXZ"
                    aria-label="Recharger le catalogue HEXZ"
                    className="p-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-amber-300 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingCatalog ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>

                {/* Filter summary bar */}
                {rightMode !== 'likes' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>
                      {platforms.length} plateformes · {catalogItems.length.toLocaleString('fr-FR')}{' '}
                      produits
                    </span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hideOutOfStock}
                        onChange={(e) => setHideOutOfStock(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-0"
                      />
                      Masquer ruptures de stock
                    </label>
                  </div>
                )}

                {/* LIKES LEFT COLUMN: Info + Likes Orders History */}
                {rightMode === 'likes' ? (
                  <div className="space-y-3">
                    <div className="bg-zinc-950/90 border border-rose-500/30 rounded-xl p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Heart className="w-4 h-4 text-rose-400" />
                          <h3 className="text-sm font-bold text-white">
                            Likes Free Fire automatisés
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRightMode('product')}
                          className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                        >
                          ← Retour catalogue
                        </button>
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        Livraison quotidienne de{' '}
                        <span className="text-zinc-200 font-semibold">
                          {likesOptions?.dailyEstimate
                            ? `${likesOptions.dailyEstimate.min} à ${likesOptions.dailyEstimate.max}`
                            : '50 à 200'}{' '}
                          likes / jour
                        </span>{' '}
                        jusqu’à atteindre le total demandé. Vous pouvez annuler un envoi en cours pour rembourser automatiquement les likes restants.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                          Suivi des commandes Likes
                        </h4>
                        <button
                          type="button"
                          onClick={() => void loadLikesData()}
                          disabled={isLoadingLikesOrders}
                          className="inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isLoadingLikesOrders ? 'animate-spin' : ''}`}
                          />
                          Actualiser
                        </button>
                      </div>

                      {isLoadingLikesOrders && likesOrders.length === 0 ? (
                        <div className="py-10 text-center text-xs text-zinc-500">
                          Chargement des commandes Likes...
                        </div>
                      ) : likesOrders.length === 0 ? (
                        <div className="py-10 text-center text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800 rounded-xl">
                          Aucune commande de Likes pour le moment.
                        </div>
                      ) : (
                        <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl bg-zinc-950/60 max-h-[360px] overflow-y-auto">
                          {likesOrders.map((lo) => (
                            <div key={lo.id} className="p-3.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-amber-300">
                                    {lo.referenceCode}
                                  </span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                                    {lo.region}
                                  </span>
                                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200">
                                    {lo.status}
                                  </span>
                                </div>
                                <span className="font-mono text-xs text-zinc-300">
                                  ID {lo.playerId}
                                </span>
                              </div>

                              <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-rose-500 transition-all"
                                  style={{
                                    width: `${Math.max(0, Math.min(100, lo.progressPercent))}%`,
                                  }}
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                                <span>
                                  {lo.deliveredQuantity} / {lo.quantity} likes ({lo.progressPercent}%)
                                  {lo.waiting ? ` · ${lo.waiting}` : ''}
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleRefreshLikesOrder(lo.id)}
                                    disabled={isUpdatingLikesId === lo.id}
                                    className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
                                  >
                                    Actualiser
                                  </button>
                                  {lo.status === 'in_progress' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleCancelLikesOrder(lo.id)}
                                      disabled={isUpdatingLikesId === lo.id}
                                      className="px-2 py-1 rounded bg-rose-950/60 border border-rose-500/40 text-rose-200 hover:bg-rose-900/60 cursor-pointer"
                                    >
                                      Annuler
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleApplyLikesToReceipt(lo)}
                                    className="px-2 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 cursor-pointer"
                                  >
                                    Reçu
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : isLoadingCatalog ? (
                  <div className="py-12 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                    Chargement du catalogue complet HEXZ (226 plateformes)...
                  </div>
                ) : showPlatformGrid ? (
                  /* PLATFORM GRID VIEW */
                  filteredPlatforms.length === 0 ? (
                    <div className="py-10 text-center text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800 rounded-xl">
                      Aucune plateforme trouvée.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[460px] overflow-y-auto pr-1.5">
                      {filteredPlatforms.map((plat) => {
                        const badge = getHexzProductBadge({
                          familyId: plat.familyId,
                          familyName: plat.familyName,
                          section: plat.sections[0],
                        });
                        return (
                          <button
                            key={plat.familyId}
                            type="button"
                            onClick={() => handleOpenPlatform(plat.familyId)}
                            className="text-left p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-amber-500/60 hover:bg-zinc-900/70 transition-colors flex items-center gap-3 cursor-pointer"
                          >
                            <div
                              aria-hidden="true"
                              className={`w-11 h-11 rounded-xl border flex items-center justify-center text-xl shrink-0 shadow-inner ${badge.accentClass}`}
                            >
                              {badge.emoji}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-white truncate">
                                {plat.familyName}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                                  {plat.regions.length > 1
                                    ? `${plat.regions.length} régions`
                                    : plat.regions[0] || 'Global'}
                                </span>
                                <span className="text-[10px] text-zinc-500">
                                  {plat.optionCount} options
                                </span>
                              </div>
                              {plat.minPriceString && (
                                <div className="text-[11px] font-mono font-semibold text-amber-300 mt-1">
                                  dès {plat.minPriceString} {plat.currency}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* PLATFORM DRILLDOWN OR FLAT PRODUCT LIST */
                  <div className="space-y-3">
                    {selectedPlatform && browseMode === 'platforms' && (
                      <div className="bg-zinc-950/90 border border-zinc-800 rounded-xl p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPlatformId(null);
                                setPlatformRegion('all');
                                setCatalogSection('all');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 border border-zinc-700 text-zinc-200 hover:border-amber-500/50 cursor-pointer shrink-0"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              Plateformes
                            </button>
                            {(() => {
                              const platBadge = getHexzProductBadge({
                                familyId: selectedPlatform.familyId,
                                familyName: selectedPlatform.familyName,
                                section: selectedPlatform.sections[0],
                              });
                              return (
                                <div
                                  aria-hidden="true"
                                  className={`w-9 h-9 rounded-xl border flex items-center justify-center text-lg shrink-0 ${platBadge.accentClass}`}
                                >
                                  {platBadge.emoji}
                                </div>
                              );
                            })()}
                            <div className="min-w-0">
                              <h3 className="text-sm font-bold text-white truncate">
                                {selectedPlatform.familyName}
                              </h3>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {selectedPlatform.optionCount} options ·{' '}
                                {selectedPlatform.regions.join(', ')}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Region pills */}
                        {selectedPlatform.regions.length > 1 && (
                          <div className="space-y-1">
                            <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">
                              Choisir la région
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPlatformRegion('all')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                                  platformRegion === 'all'
                                    ? 'bg-sky-500 text-zinc-950 border-sky-400 font-semibold'
                                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                                }`}
                              >
                                Toutes
                              </button>
                              {selectedPlatform.regions.map((reg) => (
                                <button
                                  key={reg}
                                  type="button"
                                  onClick={() => setPlatformRegion(reg)}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                                    platformRegion === reg
                                      ? 'bg-sky-500 text-zinc-950 border-sky-400 font-semibold'
                                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                                  }`}
                                >
                                  {reg}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Section pills */}
                        <div className="space-y-1">
                          <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">
                            Section
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {platformAvailableSections.map((sec) => (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => setCatalogSection(sec)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                                  catalogSection === sec
                                    ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                                }`}
                              >
                                {SECTION_LABELS[sec] ?? sec}
                              </button>
                            ))}
                            {isFreeFirePlatform && (
                              <button
                                type="button"
                                onClick={handleOpenLikesMode}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                              >
                                <Heart className="w-3 h-3" />
                                Likes
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Global section filter when in All Products or Search mode */}
                    {(!selectedPlatform || browseMode === 'all' || catalogSearch.trim()) && (
                      <div className="flex flex-wrap gap-1.5">
                        {['all', 'recharge', 'evo', 'pass', 'pin', 'gift_card'].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setCatalogSection(sec)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                              catalogSection === sec
                                ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                                : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-600'
                            }`}
                          >
                            {SECTION_LABELS[sec] ?? sec}
                          </button>
                        ))}
                      </div>
                    )}

                    {filteredCatalogResult.totalMatched === 0 ? (
                      <div className="py-10 text-center text-xs text-zinc-500 bg-zinc-950/60 border border-zinc-800 rounded-xl">
                        Aucun produit HEXZ trouvé pour ces critères.
                      </div>
                    ) : (
                      <>
                        {filteredCatalogResult.totalMatched >
                          filteredCatalogResult.visible.length && (
                          <p className="text-[11px] text-amber-300/90">
                            Affichage de {filteredCatalogResult.visible.length} produits sur{' '}
                            {filteredCatalogResult.totalMatched} correspondants. Affinez par recherche, plateforme ou région pour voir plus précisément.
                          </p>
                        )}
                        <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl bg-zinc-950/60 max-h-[380px] overflow-y-auto">
                          {filteredCatalogResult.visible.map((item) => {
                            const isSelected = selectedProduct?.productId === item.productId;
                            const prodBadge = getHexzProductBadge({
                              familyId: item.familyId,
                              familyName: item.familyName,
                              productName: item.name,
                              section: item.section,
                            });
                            return (
                              <button
                                key={item.productId}
                                type="button"
                                onClick={() => handleSelectProduct(item)}
                                className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-amber-500/15 border-l-2 border-l-amber-500'
                                    : 'hover:bg-zinc-900/60'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    aria-hidden="true"
                                    className={`w-8 h-8 rounded-lg border flex items-center justify-center text-sm shrink-0 ${prodBadge.accentClass}`}
                                  >
                                    {prodBadge.emoji}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-white truncate">
                                      {item.name}
                                    </div>
                                    <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-1.5 mt-0.5">
                                      <span>{item.familyName || item.section}</span>
                                      <span>·</span>
                                      <span className="px-1.5 py-0.2 rounded bg-zinc-900 border border-zinc-800 text-zinc-300 font-mono text-[10px]">
                                        {item.region}
                                      </span>
                                      <span>·</span>
                                      <span
                                        className={
                                          item.inStock ? 'text-emerald-400' : 'text-rose-400'
                                        }
                                      >
                                        {item.inStock
                                          ? item.availableStock !== null
                                            ? `Stock: ${item.availableStock}`
                                            : 'En stock'
                                          : item.section === 'evo'
                                          ? 'Attente stock'
                                          : 'Rupture'}
                                      </span>
                                      {item.stockByRegion && (
                                        <span className="text-[10px] font-mono text-sky-300">
                                          (
                                          {Object.entries(item.stockByRegion)
                                            .map(
                                              ([rk, rv]) =>
                                                `${rk}: ${rv.availableStock ?? (rv.inStock ? 'OK' : 0)}`
                                            )
                                            .join(' · ')}
                                          )
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
                                    {item.priceString} {item.currency}
                                  </div>
                                  {item.priceNumber !== null && (
                                    <div className="font-mono text-[10px] text-zinc-400 tabular-nums">
                                      PVU ≈{' '}
                                      {computePvuForCurrency(item.priceNumber, 'USD')?.toFixed(
                                        2
                                      )}{' '}
                                      USD
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Right Column: Order Configurator OR Likes Configurator */}
              <div className="lg:col-span-5 bg-zinc-950/80 border border-zinc-800 rounded-xl p-4 space-y-4">
                {rightMode === 'likes' ? (
                  /* LIKES ORDER CONFIGURATOR */
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase text-rose-400">
                          Free Fire · Likes automatiques
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          Commander des Likes Free Fire
                        </h3>
                        <p className="text-xs font-mono text-zinc-300 mt-1">
                          {likesOptions
                            ? `${likesOptions.pricePer100} ${likesOptions.currency} / 100 likes`
                            : isLoadingLikesOptions
                            ? 'Chargement du tarif...'
                            : 'Tarif indisponible'}
                        </p>
                      </div>
                      <Heart className="w-5 h-5 text-rose-400 shrink-0" />
                    </div>

                    {likesOptions && !likesOptions.available && (
                      <div className="text-xs bg-amber-950/40 border border-amber-500/40 text-amber-200 rounded-lg p-2.5">
                        Le service Likes Free Fire est temporairement en pause chez HEXZ.
                      </div>
                    )}

                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="hexzLikesRegion"
                          className="block text-[11px] text-zinc-300 mb-1"
                        >
                          Région du compte Free Fire *
                        </label>
                        <select
                          id="hexzLikesRegion"
                          value={likesRegion}
                          onChange={(e) => {
                            setLikesRegion(e.target.value);
                            setLikesConfirmStep(false);
                          }}
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        >
                          {(likesOptions?.regions.length
                            ? likesOptions.regions
                            : [
                                { code: 'SAC', name: 'Latin America (SAC)' },
                                { code: 'US', name: 'United States (US)' },
                                { code: 'NA', name: 'North America (NA)' },
                                { code: 'BR', name: 'Brazil (BR)' },
                              ]
                          ).map((reg) => (
                            <option key={reg.code} value={reg.code}>
                              {reg.code} — {reg.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="hexzLikesPlayerId"
                          className="block text-[11px] text-zinc-300 mb-1"
                        >
                          ID joueur Free Fire (6 à 13 chiffres) *
                        </label>
                        <input
                          id="hexzLikesPlayerId"
                          type="text"
                          inputMode="numeric"
                          value={likesPlayerId}
                          onChange={(e) => {
                            setLikesPlayerId(e.target.value.replace(/\D/g, '').slice(0, 13));
                            setLikesConfirmStep(false);
                          }}
                          placeholder="Ex. 123456789"
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="hexzLikesQty"
                            className="block text-[11px] text-zinc-400 mb-1"
                          >
                            Quantité (par {likesOptions?.step ?? 100})
                          </label>
                          <input
                            id="hexzLikesQty"
                            type="number"
                            min={likesOptions?.minQuantity ?? 200}
                            max={likesOptions?.maxQuantity ?? 50000}
                            step={likesOptions?.step ?? 100}
                            value={likesQuantity}
                            onChange={(e) => {
                              const raw = parseInt(e.target.value || '200', 10) || 200;
                              const step = likesOptions?.step ?? 100;
                              const snapped = Math.round(raw / step) * step;
                              setLikesQuantity(
                                Math.max(
                                  likesOptions?.minQuantity ?? 200,
                                  Math.min(likesOptions?.maxQuantity ?? 50000, snapped)
                                )
                              );
                              setLikesConfirmStep(false);
                            }}
                            className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                          />
                        </div>
                        <div>
                          <span className="block text-[11px] text-zinc-400 mb-1">
                            Coût total estimé
                          </span>
                          <div className="bg-[#09090B] border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-amber-300">
                            {estimatedLikesTotal ?? '—'} {likesOptions?.currency ?? 'USD'}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {LIKES_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setLikesQuantity(preset);
                              setLikesConfirmStep(false);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                              likesQuantity === preset
                                ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                            }`}
                          >
                            +{preset}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label
                          htmlFor="hexzLikesNote"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          Note interne (optionnel)
                        </label>
                        <input
                          id="hexzLikesNote"
                          type="text"
                          maxLength={200}
                          value={likesNote}
                          onChange={(e) => setLikesNote(e.target.value)}
                          placeholder="Ex. Client FF Likes"
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    </div>

                    {likesError && (
                      <div
                        role="alert"
                        className="text-xs bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded-lg p-2.5"
                      >
                        {likesError}
                      </div>
                    )}

                    {placedLikesOrder && (
                      <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            {placedLikesOrder.referenceCode} ({placedLikesOrder.status})
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleRefreshLikesOrder(placedLikesOrder.id)}
                            className="text-[11px] text-amber-300 hover:underline cursor-pointer"
                          >
                            Actualiser
                          </button>
                        </div>
                        <p className="text-[11px] text-zinc-300">
                          {placedLikesOrder.deliveredQuantity} / {placedLikesOrder.quantity} likes ·
                          ID {placedLikesOrder.playerId} ({placedLikesOrder.region})
                        </p>
                        {autoSavedLikesReceiptNumber && (
                          <p className="text-[11px] text-emerald-300 font-mono">
                            Reçu automatique enregistré : {autoSavedLikesReceiptNumber}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => handleApplyLikesToReceipt(placedLikesOrder)}
                          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                        >
                          <PackageCheck className="w-4 h-4" />
                          Remplir le reçu E-TOPUP
                        </button>
                      </div>
                    )}

                    {!likesConfirmStep ? (
                      <button
                        type="button"
                        disabled={
                          (likesOptions !== null && !likesOptions.available) ||
                          !/^\d{6,13}$/.test(likesPlayerId.trim())
                        }
                        onClick={() => setLikesConfirmStep(true)}
                        className="w-full px-4 py-2 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-40 cursor-pointer"
                      >
                        Vérifier et confirmer les Likes
                      </button>
                    ) : (
                      <div
                        className={`rounded-lg p-3 border space-y-2.5 ${
                          isSandbox
                            ? 'bg-amber-950/25 border-amber-500/40'
                            : 'bg-rose-950/30 border-rose-500/40'
                        }`}
                      >
                        <div className="flex items-start gap-2 text-xs">
                          <AlertTriangle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isSandbox ? 'text-amber-400' : 'text-rose-400'
                            }`}
                          />
                          <div className="space-y-1">
                            <p className="font-semibold text-white">
                              {isSandbox
                                ? 'Confirmation Likes Sandbox (aucun débit réel)'
                                : 'Confirmation Likes Réel (retient le montant sur HEXZ)'}
                            </p>
                            <p className="text-zinc-300">
                              {likesQuantity} Likes → ID {likesPlayerId} ({likesRegion}) —{' '}
                              <span className="font-mono font-semibold">
                                {estimatedLikesTotal ?? '—'} {likesOptions?.currency ?? 'USD'}
                              </span>
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setLikesConfirmStep(false)}
                            disabled={isSubmittingLikes}
                            className="flex-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSubmitLikesOrder()}
                            disabled={isSubmittingLikes}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-50 cursor-pointer"
                          >
                            {isSubmittingLikes && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            Envoyer à HEXZ
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : !selectedProduct ? (
                  <div className="py-12 text-center space-y-2">
                    <ShoppingBag className="w-7 h-7 text-zinc-600 mx-auto" />
                    <p className="text-xs text-zinc-400">
                      Choisissez une plateforme puis un produit à gauche pour préparer une commande fournisseur.
                    </p>
                  </div>
                ) : (
                  /* CATALOG PRODUCT ORDER CONFIGURATOR */
                  <>
                    <div className="flex items-start gap-3">
                      {(() => {
                        const selBadge = getHexzProductBadge({
                          familyId: selectedProduct.familyId,
                          familyName: selectedProduct.familyName,
                          productName: selectedProduct.name,
                          section: selectedProduct.section,
                        });
                        return (
                          <div
                            aria-hidden="true"
                            className={`w-10 h-10 rounded-xl border flex items-center justify-center text-xl shrink-0 mt-0.5 ${selBadge.accentClass}`}
                          >
                            {selBadge.emoji}
                          </div>
                        );
                      })()}
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] font-mono uppercase text-amber-400">
                          {SECTION_LABELS[selectedProduct.section] ?? selectedProduct.section} ·{' '}
                          {selectedProduct.region}
                        </span>
                        <h3 className="text-sm font-bold text-white mt-0.5">
                          {selectedProduct.name}
                        </h3>
                        <p className="text-xs font-mono text-zinc-300 mt-1">
                          Coût unitaire : {selectedProduct.priceString} {selectedProduct.currency}
                          {selectedProduct.priceNumber !== null && (
                            <span className="text-zinc-400">
                              {' '}
                              · PVU ≈{' '}
                              {computePvuForCurrency(
                                selectedProduct.priceNumber,
                                'USD'
                              )?.toFixed(2)}{' '}
                              USD
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {selectedProduct.stockByRegion && (
                      <div className="bg-[#09090B] border border-zinc-800 rounded-lg p-2.5 text-[11px] space-y-1">
                        <span className="text-zinc-400 block">
                          Stock par région (routé automatiquement selon le joueur) :
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {Object.entries(selectedProduct.stockByRegion).map(([rk, rv]) => (
                            <span
                              key={rk}
                              className={`font-mono px-2 py-0.5 rounded border ${
                                rv.inStock
                                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                                  : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                              }`}
                            >
                              {rk} : {rv.availableStock ?? (rv.inStock ? 'OK' : 0)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="hexzOrderQty"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          Quantité ({selectedProduct.minQuantity}–
                          {selectedProduct.maxQuantity})
                        </label>
                        <input
                          id="hexzOrderQty"
                          type="number"
                          min={selectedProduct.minQuantity}
                          max={selectedProduct.maxQuantity}
                          value={orderQty}
                          onChange={(e) => {
                            const n = parseInt(e.target.value || '1', 10) || 1;
                            setOrderQty(
                              Math.max(
                                selectedProduct.minQuantity,
                                Math.min(selectedProduct.maxQuantity, n)
                              )
                            );
                            setConfirmStep(false);
                          }}
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                        />
                      </div>

                      <div>
                        <span className="block text-[11px] text-zinc-400 mb-1">
                          Coût total estimé
                        </span>
                        <div className="bg-[#09090B] border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-amber-300">
                          {selectedEstimatedTotal ?? '—'} {selectedProduct.currency}
                        </div>
                      </div>
                    </div>

                    {selectedProduct.requiresTarget &&
                      selectedProduct.targetFields.length > 0 && (
                        <div className="space-y-2.5">
                          {selectedProduct.targetFields.map((fieldKey) => {
                            const schema = selectedProduct.targetSchema.find(
                              (s) => s.key === fieldKey
                            );
                            const label = schema?.label || fieldKey;
                            return (
                              <div key={fieldKey}>
                                <label
                                  htmlFor={`hexz-target-${fieldKey}`}
                                  className="block text-[11px] text-zinc-300 mb-1"
                                >
                                  {label} *
                                </label>
                                {schema?.type === 'select' && schema.options ? (
                                  <select
                                    id={`hexz-target-${fieldKey}`}
                                    value={targetValues[fieldKey] ?? ''}
                                    onChange={(e) => {
                                      setTargetValues((prev) => ({
                                        ...prev,
                                        [fieldKey]: e.target.value,
                                      }));
                                      setPlayerValidation(null);
                                      setPlayerValidationError(null);
                                    }}
                                    className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
                                  >
                                    <option value="">Sélectionner...</option>
                                    {schema.options.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    id={`hexz-target-${fieldKey}`}
                                    type="text"
                                    value={targetValues[fieldKey] ?? ''}
                                    onChange={(e) => {
                                      setTargetValues((prev) => ({
                                        ...prev,
                                        [fieldKey]: e.target.value,
                                      }));
                                      setPlayerValidation(null);
                                      setPlayerValidationError(null);
                                    }}
                                    placeholder={`Saisir ${label}`}
                                    className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white"
                                  />
                                )}
                              </div>
                            );
                          })}

                          {/* Player Validation Button & Result */}
                          <div className="space-y-2">
                            <button
                              type="button"
                              onClick={() => void handleValidatePlayer()}
                              disabled={isValidatingPlayer}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 cursor-pointer disabled:opacity-50"
                            >
                              {isValidatingPlayer ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                              Vérifier ID joueur
                            </button>

                            {playerValidationError && (
                              <div className="text-[11px] bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded-lg p-2">
                                {playerValidationError}
                              </div>
                            )}

                            {playerValidation && (
                              <div
                                className={`text-xs rounded-lg p-2.5 border ${
                                  playerValidation.status === 'valid'
                                    ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                                    : playerValidation.status === 'invalid'
                                    ? 'bg-rose-950/45 border-rose-500/40 text-rose-200'
                                    : 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                                }`}
                              >
                                {playerValidation.status === 'valid' ? (
                                  <div className="space-y-0.5">
                                    <div className="font-semibold flex items-center gap-1.5">
                                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                                      Compte valide
                                      {playerValidation.playerName
                                        ? ` : ${playerValidation.playerName}`
                                        : ''}
                                      {playerValidation.playerRegion
                                        ? ` (${playerValidation.playerRegion})`
                                        : ''}
                                    </div>
                                    {playerValidation.regionProductRegion && (
                                      <div className="text-[11px] text-emerald-300/90">
                                        Stock région {playerValidation.regionProductRegion} :{' '}
                                        {playerValidation.regionInStock
                                          ? playerValidation.regionAvailableStock ?? 'Disponible'
                                          : 'En attente de stock'}
                                      </div>
                                    )}
                                  </div>
                                ) : playerValidation.status === 'invalid' ? (
                                  <div className="space-y-0.5">
                                    <div className="font-semibold">
                                      Compte invalide ({playerValidation.reason ?? 'invalid'})
                                    </div>
                                    {playerValidation.playerName && (
                                      <div className="text-[11px]">
                                        Joueur : {playerValidation.playerName} (
                                        {playerValidation.playerRegion ?? '—'})
                                      </div>
                                    )}
                                    {playerValidation.expectedRegions.length > 0 && (
                                      <div className="text-[11px]">
                                        Régions attendues :{' '}
                                        {playerValidation.expectedRegions.join(', ')}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span>
                                      Statut : {playerValidation.reason ?? 'unverified'}
                                      {playerValidation.retryAfter
                                        ? ` (réessayez dans ${playerValidation.retryAfter}s)`
                                        : ''}
                                    </span>
                                    {playerValidation.reason === 'checking' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleValidatePlayer()}
                                        className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px] cursor-pointer"
                                      >
                                        Revérifier
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                    {selectedProduct.acceptsGiftMessage && (
                      <div>
                        <label
                          htmlFor="hexzGiftMessage"
                          className="flex items-center gap-1.5 text-[11px] text-zinc-300 mb-1"
                        >
                          <Gift className="w-3.5 h-3.5 text-amber-400" />
                          Message cadeau joueur (optionnel, max 120 car.)
                        </label>
                        <input
                          id="hexzGiftMessage"
                          type="text"
                          maxLength={120}
                          value={giftMessage}
                          onChange={(e) => setGiftMessage(e.target.value)}
                          placeholder="Ex. Merci pour votre achat sur E-TOPUP"
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="hexzOnFailure"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          Si échec fournisseur
                        </label>
                        <select
                          id="hexzOnFailure"
                          value={onFailure}
                          onChange={(e) =>
                            setOnFailure(e.target.value === 'refund' ? 'refund' : 'retry')
                          }
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="retry">Réessayer auto (retry)</option>
                          <option value="refund">Rembourser vite (refund)</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="hexzOrderNote"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          Note interne (optionnel)
                        </label>
                        <input
                          id="hexzOrderNote"
                          type="text"
                          maxLength={200}
                          value={orderNote}
                          onChange={(e) => setOrderNote(e.target.value)}
                          placeholder="Ex. Client Jean Marc"
                          className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    </div>

                    {orderError && (
                      <div
                        role="alert"
                        className="text-xs bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded-lg p-2.5"
                      >
                        {orderError}
                      </div>
                    )}

                    {placedOrder ? (
                      <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-emerald-300">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4" />
                            {placedOrder.referenceCode} ({placedOrder.status})
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleRefreshPlacedOrder()}
                            disabled={isRefreshingPlacedOrder}
                            className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3 h-3 ${isRefreshingPlacedOrder ? 'animate-spin' : ''}`}
                            />
                            Actualiser statut
                          </button>
                        </div>

                        {(placedOrder.waitingForStock ||
                          placedOrder.queued ||
                          placedOrder.delayed ||
                          placedOrder.statusReasonMessage) && (
                          <div className="text-[11px] text-amber-200 bg-black/35 border border-amber-500/30 rounded px-2.5 py-1.5 space-y-0.5">
                            {placedOrder.waitingForStock && (
                              <div>En attente de stock régional (ne pas recréer).</div>
                            )}
                            {placedOrder.queued && (
                              <div>
                                En file pour cet ID joueur
                                {placedOrder.items[0]?.queuePosition
                                  ? ` (position #${placedOrder.items[0].queuePosition})`
                                  : ''}
                                .
                              </div>
                            )}
                            {placedOrder.statusReasonMessage && (
                              <div>{placedOrder.statusReasonMessage}</div>
                            )}
                          </div>
                        )}

                        {placedOrder.actionRequired?.reason === 'mailbox_full' && (
                          <div className="text-[11px] text-amber-200 bg-amber-950/40 border border-amber-500/40 rounded p-2 space-y-2">
                            <div>
                              Boîte mail Free Fire pleine ({placedOrder.actionRequired.deliveredQuantity}/
                              {placedOrder.actionRequired.requestedQuantity} livrés).
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRetryPlacedOrder()}
                              disabled={isRetryingPlacedOrder}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
                            >
                              <RotateCcw
                                className={`w-3 h-3 ${isRetryingPlacedOrder ? 'animate-spin' : ''}`}
                              />
                              Réessayer la livraison
                            </button>
                          </div>
                        )}

                        {placedOrder.codes.length > 0 && (
                          <div className="text-xs font-mono text-amber-300 bg-black/40 border border-zinc-800 rounded px-2.5 py-1.5 break-all">
                            Code : {placedOrder.codes.join(' · ')}
                          </div>
                        )}

                        {autoSavedReceiptNumber && (
                          <p className="text-[11px] text-emerald-300 font-mono">
                            Reçu automatique enregistré : {autoSavedReceiptNumber}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => handleApplyToReceipt(placedOrder)}
                          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                        >
                          <PackageCheck className="w-4 h-4" />
                          Remplir le reçu E-TOPUP
                        </button>
                      </div>
                    ) : !confirmStep ? (
                      <button
                        type="button"
                        disabled={
                          !selectedProduct.inStock && selectedProduct.section !== 'evo'
                        }
                        onClick={() => setConfirmStep(true)}
                        className="w-full px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                      >
                        {selectedProduct.inStock
                          ? 'Vérifier et confirmer la commande'
                          : selectedProduct.section === 'evo'
                          ? 'Commander (mise en file stock)'
                          : 'Produit en rupture sur HEXZ'}
                      </button>
                    ) : (
                      <div
                        className={`rounded-lg p-3 border space-y-2.5 ${
                          isSandbox
                            ? 'bg-amber-950/25 border-amber-500/40'
                            : 'bg-rose-950/30 border-rose-500/40'
                        }`}
                      >
                        <div className="flex items-start gap-2 text-xs">
                          <AlertTriangle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              isSandbox ? 'text-amber-400' : 'text-rose-400'
                            }`}
                          />
                          <div className="space-y-1">
                            <p className="font-semibold text-white">
                              {isSandbox
                                ? 'Confirmation Sandbox (aucun débit réel)'
                                : 'Confirmation Achat Réel (débite votre solde HEXZ)'}
                            </p>
                            <p className="text-zinc-300">
                              {orderQty}× {selectedProduct.name} —{' '}
                              <span className="font-mono font-semibold">
                                {selectedEstimatedTotal} {selectedProduct.currency}
                              </span>
                            </p>
                            <p className="text-[10px] font-mono text-zinc-400">
                              Politique échec : {onFailure} · Clé : {idempotencyKey}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmStep(false)}
                            disabled={isSubmittingOrder}
                            className="flex-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSubmitOrder()}
                            disabled={isSubmittingOrder}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                          >
                            {isSubmittingOrder && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            )}
                            Envoyer à HEXZ
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: STATUS & BALANCE */}
          {activeTab === 'status' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <span className="text-xs text-zinc-400 block">Environnement</span>
                  <span className="text-sm font-bold text-white mt-1 block">
                    {!status?.configured
                      ? 'Non configuré'
                      : status.sandbox
                      ? 'Sandbox (Pruebas)'
                      : 'Production (Real)'}
                  </span>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <span className="text-xs text-zinc-400 flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-amber-400" />
                    Solde disponible
                  </span>
                  <span className="text-lg font-mono font-bold text-amber-300 mt-1 block tabular-nums">
                    {status?.availableBalance
                      ? `${status.availableBalance} ${status.currency}`
                      : '—'}
                  </span>
                </div>
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <span className="text-xs text-zinc-400 block">Solde retenu / Total</span>
                  <span className="text-sm font-mono text-zinc-200 mt-1 block tabular-nums">
                    {status?.heldBalance ?? '—'} / {status?.totalBalance ?? '—'}{' '}
                    {status?.currency ?? 'USD'}
                  </span>
                </div>
              </div>

              <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-4 text-xs text-zinc-300 space-y-2 leading-relaxed">
                <p className="font-semibold text-white">
                  Sécurité & Passage en mode Réel (Production)
                </p>
                <p>
                  Votre clé API HEXZ est stockée uniquement dans les secrets serveur (
                  <code>HEXZ_API_KEY</code>) et signée en HMAC-SHA256 à chaque requête. Elle n’est jamais transmise au navigateur client.
                </p>
                <p className="text-zinc-400">
                  Pour passer du mode Sandbox (<code>hxd_test_...</code>) au mode Réel (
                  <code>hxd_live_...</code>), créez votre clé Real sur HEXZ Distribution puis remplacez{' '}
                  <code>HEXZ_API_KEY</code> dans <strong>Settings &gt; Secrets</strong>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
