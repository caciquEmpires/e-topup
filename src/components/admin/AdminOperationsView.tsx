import {SettingsConflict} from '../../services/settingsMutation';
import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudDownload,
  CreditCard,
  DollarSign,
  FileText,
  Gamepad2,
  Gift,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  approveAdminStripeTransaction,
  approveClientDepositAtomic,
  approveClientRefundAtomic,
  rejectClientRefundAtomic,
  deletePublicCatalogItemAdmin,
  fetchAdminStripeOverview,
  rebuildPublicPlatformsAdmin,
  rebuildPublicPlatformsIndexOnlyAdmin,
  rejectAdminStripeTransaction,
  recalculateNonCustomPricesAdmin,
  rejectClientDepositAdmin,
  sanitizeId,
  saveAdminStripeConfig,
  saveDepositMethodAdmin, MethodConflict,
  savePromoCodeAdmin,
  saveStoreSettingsAdmin,
  seedStorefrontDataAdmin,
  syncFullHexzCatalogAdmin,
  updateClientAccountStatusAdmin,
  updateClientOrderManualFulfillAdmin,
  upsertPublicCatalogItemAdmin,
  verifyAdminStripeTransaction,
} from '../../services/clientFirestore';
import type {
  ActiveCatalogCategory,
  AdminHexzItem,
  ClientDeposit,
  ClientDepositStatus,
  ClientOrder,
  ClientProfile,
  DepositMethod,
  PricingRoundingMode,
  PromoCode,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
  StripeAdminOverview,
  StripePaymentConfig,
  StripeTransaction,
  WalletCurrency,
} from '../../types/client';
import {
  computeRetailPricesFromUsdCost,
  formatCurrencyAmount,
} from '../../utils/clientMath';
import {
  TOPUP_GAME_SECTIONS,
  buildHexzPublicDocId,
  buildPlatformBucketKey,
  classifyHexzSection,
  extractFaceCurrencyFromName,
  formatHexzRegionLabel,
  getHexzProductBadge,
  type HexzCatalogProduct,
} from '../../utils/hexzApi';
import { fetchHexzCatalog } from '../../utils/hexzClient';
import {
  buildClientOrderReceiptData,
  resolveReceiptCategoryLabel,
} from '../../utils/receiptCategory';
import { ADMIN_TABLE_PAGE_SIZE } from '../../utils/listenerPlan';
import {
  evaluateDailyCatalogMaintenanceGuard,
  findStaleUndeliveredPaidOrders,
  getFirestoreQuotaHealth,
  getPacificDateKey,
  type CatalogMaintenanceKind,
  type DailyCatalogMaintenanceRecord,
} from '../../utils/checkoutSecurity';
import {
  resetFirestoreMetrics,
  subscribeFirestoreMetrics,
  type FirestoreMetricsSnapshot,
} from '../../utils/firestoreMetrics';
import {
  DEFAULT_STRIPE_PAYMENT_CONFIG,
  STRIPE_GATEWAY_METHOD_ID,
} from '../../utils/stripeTopup';
import { PlatformLogoBadge } from '../client/PlatformLogoBadge';
import { ReceiptPreview } from '../ReceiptPreview';

const DAILY_MAINTENANCE_STORAGE_KEY = 'etopup_daily_catalog_maintenance_v1';

function readDailyMaintenanceRecord(todayKey: string): DailyCatalogMaintenanceRecord {
  const empty: DailyCatalogMaintenanceRecord = {
    dateKey: todayKey,
    fullHexzSyncCount: 0,
    globalRepriceCount: 0,
    estimatedWritesToday: 0,
  };
  try {
    const raw = localStorage.getItem(DAILY_MAINTENANCE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyCatalogMaintenanceRecord>;
    if (parsed.dateKey !== todayKey) return empty;
    return {
      dateKey: todayKey,
      fullHexzSyncCount: Number(parsed.fullHexzSyncCount ?? 0) || 0,
      globalRepriceCount: Number(parsed.globalRepriceCount ?? 0) || 0,
      estimatedWritesToday: Number(parsed.estimatedWritesToday ?? 0) || 0,
      lastFullSyncIso: typeof parsed.lastFullSyncIso === 'string' ? parsed.lastFullSyncIso : undefined,
      lastGlobalRepriceIso:
        typeof parsed.lastGlobalRepriceIso === 'string' ? parsed.lastGlobalRepriceIso : undefined,
    };
  } catch {
    return empty;
  }
}

function saveDailyMaintenanceRecord(next: DailyCatalogMaintenanceRecord): void {
  try {
    localStorage.setItem(DAILY_MAINTENANCE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore localStorage unavailable
  }
}

export type AdminSubTab =
  | 'catalog'
  | 'deposits'
  | 'orders'
  | 'promos'
  | 'clients'
  | 'settings';

interface AdminOperationsViewProps {
  user: User;
  settings: StoreSettings;
  publicCatalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  adminHexzCatalog: AdminHexzItem[];
  depositMethods: DepositMethod[];
  clientDeposits: ClientDeposit[];
  clientOrders: ClientOrder[];
  promoCodes: PromoCode[];
  clients: ClientProfile[];
  onStorefrontMutated?: () => Promise<void> | void;
  onPlatformsIndexed?: (nextPlatforms: PublicPlatform[]) => void;
  defaultSubTab?: AdminSubTab;
  onSubTabChange?: (tab: AdminSubTab) => void;
}

export const AdminOperationsView: React.FC<AdminOperationsViewProps> = ({
  user,
  settings,
  publicCatalog,
  platforms,
  adminHexzCatalog,
  depositMethods,
  clientDeposits,
  clientOrders,
  promoCodes,
  clients,
  onStorefrontMutated,
  onPlatformsIndexed,
  defaultSubTab = 'catalog',
  onSubTabChange,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>(defaultSubTab);
  const [catalogPage, setCatalogPage] = useState<number>(1);
  const [depositsLimit, setDepositsLimit] = useState<number>(ADMIN_TABLE_PAGE_SIZE);
  const [ordersLimit, setOrdersLimit] = useState<number>(ADMIN_TABLE_PAGE_SIZE);
  const [clientsLimit, setClientsLimit] = useState<number>(ADMIN_TABLE_PAGE_SIZE);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fsMetrics, setFsMetrics] = useState<FirestoreMetricsSnapshot | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const todayKey = getPacificDateKey(nowMs);
  const [dailyMaintenance, setDailyMaintenance] = useState<DailyCatalogMaintenanceRecord>(() =>
    readDailyMaintenanceRecord(getPacificDateKey())
  );
  const [pendingConfirmKind, setPendingConfirmKind] = useState<CatalogMaintenanceKind | null>(null);

  useEffect(() => {
    return subscribeFirestoreMetrics(setFsMetrics);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const nextNow = Date.now();
      setNowMs(nextNow);
      const nextKey = getPacificDateKey(nextNow);
      setDailyMaintenance((prev) =>
        prev.dateKey === nextKey ? prev : readDailyMaintenanceRecord(nextKey)
      );
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const quotaHealth = useMemo(
    () => (fsMetrics ? getFirestoreQuotaHealth(fsMetrics) : null),
    [fsMetrics]
  );

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);

  // Full HEXZ Sync & Pricing Rules State
  const [seeding, setSeeding] = useState(false);
  const [indexingPlatforms, setIndexingPlatforms] = useState(false);
  const [fullSyncing, setFullSyncing] = useState(false);
  const [repricing, setRepricing] = useState(false);
  const [pricingPanelOpen, setPricingPanelOpen] = useState(false);
  const [newRuleRegion, setNewRuleRegion] = useState('');
  const [newRulePercent, setNewRulePercent] = useState('11');
  const [newRuleFixed, setNewRuleFixed] = useState('0');

  // Separated Dual Catalog Management State
  const [adminCatalogTab, setAdminCatalogTab] = useState<ActiveCatalogCategory>('topup_game');
  const [selectedAdminPlatformId, setSelectedAdminPlatformId] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogRegionFilter, setCatalogRegionFilter] = useState('all');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<
    'all' | 'active' | 'hidden' | 'out_of_stock' | 'removed'
  >('all');
  const [catalogSectionFilter, setCatalogSectionFilter] = useState<string>('all');
  const [inlinePriceItemId, setInlinePriceItemId] = useState<string | null>(null);
  const [inlineUsd, setInlineUsd] = useState('');
  const [inlineDop, setInlineDop] = useState('');
  const [inlineHtg, setInlineHtg] = useState('');

  // Optional single-search HEXZ inspector
  const [hexzQuery, setHexzQuery] = useState('');
  const [hexzLoading, setHexzLoading] = useState(false);
  const [hexzResults, setHexzResults] = useState<HexzCatalogProduct[]>([]);
  const [editingItem, setEditingItem] = useState<PublicCatalogItem | null>(null);

  // Deposit note map
  const [depositNotes, setDepositNotes] = useState<Record<string, string>>({});
  const [processingDepId, setProcessingDepId] = useState<string | null>(null);

  // Order Manual Fulfill & Receipt Viewer Modals
  const [fulfillOrderTarget, setFulfillOrderTarget] = useState<ClientOrder | null>(null);
  const [manualFulfillStatus, setManualFulfillStatus] =
    useState<ClientOrder['fulfillmentStatus']>('LIVRE');
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [selectedClientOrderReceipt, setSelectedClientOrderReceipt] =
    useState<ClientOrder | null>(null);

  // Promo Form
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'fixed'>('percent');
  const [promoValue, setPromoValue] = useState('10');
  const [promoCurrency, setPromoCurrency] = useState<'ALL' | WalletCurrency>('ALL');
  const [promoMinOrder, setPromoMinOrder] = useState('0');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [promoExpires, setPromoExpires] = useState('');

  // Settings & Deposit Methods draft
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(settings);
  const settingsBase = React.useRef(settings);
  const draftSequence = React.useRef(0);
  const pendingSave = React.useRef(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [methodAccountDrafts, setMethodAccountDrafts] = useState<Record<string, {base:DepositMethod;value:string}>>({});
  const clearMethodDraft = (id:string) => setMethodAccountDrafts(prev=>{
    const next={...prev};
    delete next[id];
    return next;
  });
  const [savingMethodId, setSavingMethodId] = useState<string | null>(null);

  // Stripe Admin Overview, Transactions & Configuration
  const [stripeOverview, setStripeOverview] = useState<StripeAdminOverview | null>(null);
  const [stripeLoading, setStripeLoading] = useState(false);
  const [stripeLoadError, setStripeLoadError] = useState<string | null>(null);
  const [stripeConfigDraft, setStripeConfigDraft] = useState<StripePaymentConfig>({
    ...DEFAULT_STRIPE_PAYMENT_CONFIG,
  });
  const [stripeConfigDirty, setStripeConfigDirty] = useState(false);
  const [savingStripeConfig, setSavingStripeConfig] = useState(false);
  const [stripeTxFilter, setStripeTxFilter] = useState<
    'all' | 'pending' | 'verified' | 'approved' | 'rejected' | 'test' | 'live'
  >('all');
  const [stripeTxNotes, setStripeTxNotes] = useState<Record<string, string>>({});
  const [stripeActionTxId, setStripeActionTxId] = useState<string | null>(null);
  const [manualVerifySessionId, setManualVerifySessionId] = useState('');
  const [verifyingManualSession, setVerifyingManualSession] = useState(false);

  const loadStripeOverview = async (force = false) => {
    if (stripeLoading && !force) return;
    setStripeLoading(true);
    setStripeLoadError(null);
    try {
      const overview = await fetchAdminStripeOverview(user);
      setStripeOverview(overview);
      if (!stripeConfigDirty || force) {
        setStripeConfigDraft(overview.config);
        setStripeConfigDirty(false);
      }
    } catch (err) {
      setStripeLoadError(err instanceof Error ? err.message : 'Erreur chargement Stripe Admin.');
    } finally {
      setStripeLoading(false);
    }
  };

  const applyUpdatedStripeTx = (updatedTx: StripeTransaction) => {
    setStripeOverview((prev) => {
      if (!prev) return prev;
      const existing = prev.transactions ?? [];
      const found = existing.some((t) => t.id === updatedTx.id);
      const nextTxs = found
        ? existing.map((t) => (t.id === updatedTx.id ? updatedTx : t))
        : [updatedTx, ...existing];
      return { ...prev, transactions: nextTxs };
    });
  };

  useEffect(() => {
    if ((subTab === 'settings' || subTab === 'deposits') && stripeOverview === null && !stripeLoading) {
      void loadStripeOverview();
    }
  }, [subTab]);

  const updateSettingsDraft = (updater: (prev: StoreSettings) => StoreSettings) => {
    draftSequence.current++;
    setSettingsDirty(true);
    setSettingsDraft(updater);
  };

  useEffect(() => {
    if (!settingsDirty) {
      settingsBase.current = settings;
      setSettingsDraft(settings);
    }
  }, [settings, settingsDirty]);



  const pendingDepositsCount = useMemo(
    () => clientDeposits.filter((d) => d.status === 'EN_ATTENTE').length,
    [clientDeposits]
  );
  const pendingOrdersOrRefundsCount = useMemo(
    () =>
      clientOrders.filter(
        (o) =>
          o.fulfillmentStatus === 'EN_ATTENTE' ||
          o.fulfillmentStatus === 'ECHEC' ||
          o.refundStatus === 'DEMANDE'
      ).length,
    [clientOrders]
  );
  const deletionRequestsCount = useMemo(
    () => clients.filter((c) => c.accountStatus === 'SUPPRESSION_DEMANDEE').length,
    [clients]
  );

  const staleUndeliveredAlerts = useMemo(
    () => findStaleUndeliveredPaidOrders(clientOrders, nowMs),
    [clientOrders, nowMs]
  );

  const staleOrderAgeById = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of staleUndeliveredAlerts) {
      map.set(a.order.id, a.ageMinutes);
    }
    return map;
  }, [staleUndeliveredAlerts]);

  const nonCustomCatalogCount = useMemo(
    () => publicCatalog.filter((c) => !c.customPriceOverride && !c.hexzRemoved).length,
    [publicCatalog]
  );

  const fullSyncGuard = useMemo(
    () =>
      evaluateDailyCatalogMaintenanceGuard({
        kind: 'full_hexz_sync',
        todayKey,
        record: dailyMaintenance,
        lastHexzSyncAtIso: settings.lastHexzSyncAtIso,
        catalogCount: publicCatalog.length,
        platformCount: platforms.length,
      }),
    [todayKey, dailyMaintenance, settings.lastHexzSyncAtIso, publicCatalog.length, platforms.length]
  );

  const repriceGuard = useMemo(
    () =>
      evaluateDailyCatalogMaintenanceGuard({
        kind: 'global_reprice',
        todayKey,
        record: dailyMaintenance,
        lastHexzSyncAtIso: settings.lastHexzSyncAtIso,
        catalogCount: publicCatalog.length,
        platformCount: platforms.length,
        nonCustomCatalogCount,
      }),
    [
      todayKey,
      dailyMaintenance,
      settings.lastHexzSyncAtIso,
      publicCatalog.length,
      platforms.length,
      nonCustomCatalogCount,
    ]
  );

  const notifyOk = (msg: string) => {
    setErrorMsg(null);
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 5000);
  };

  const notifyErr = (err: unknown) => {
    setFeedback(null);
    setErrorMsg(err instanceof Error ? err.message : 'Erreur opération.');
  };

  const handleSeedStorefront = async () => {
    setSeeding(true);
    try {
      const res = await seedStorefrontDataAdmin();
      await onStorefrontMutated?.();
      notifyOk(
        `Boutique initialisée : ${res.seededCatalog} produit(s), ${res.seededMethods} méthode(s) de dépôt.`
      );
    } catch (err) {
      notifyErr(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleRebuildPlatformsIndexOnly = async () => {
    setIndexingPlatforms(true);
    try {
      const res = await rebuildPublicPlatformsIndexOnlyAdmin(publicCatalog, platforms);
      if (res.platforms.length > 0) {
        onPlatformsIndexed?.(res.platforms);
      }
      notifyOk(
        `Index publicIndexes/platforms mis à jour : ${res.writtenCount} plateformes écrites (${
          res.fromFirestore ? 'Firestore publicPlatforms' : 'catalogue local'
        }, 1 écriture).`
      );
    } catch (err) {
      notifyErr(err);
    } finally {
      setIndexingPlatforms(false);
    }
  };

  const adminHexzMap = useMemo(() => {
    const byId = new Map<string, AdminHexzItem>();
    for (const a of adminHexzCatalog) {
      byId.set(a.id, a);
      if (a.publicItemId) byId.set(a.publicItemId, a);
      if (a.hexzProductId) byId.set(`hxprod:${a.hexzProductId}`, a);
    }
    return byId;
  }, [adminHexzCatalog]);

  const topupCatalogCount = useMemo(
    () => publicCatalog.filter((c) => c.category === 'topup_game').length,
    [publicCatalog]
  );
  const giftCardCatalogCount = useMemo(
    () => publicCatalog.filter((c) => c.category === 'gift_cards').length,
    [publicCatalog]
  );

  const activeTabItems = useMemo(
    () => publicCatalog.filter((c) => c.category === adminCatalogTab),
    [publicCatalog, adminCatalogTab]
  );

  const activeTabPlatforms = useMemo(() => {
    const counts = new Map<string, { id: string; brand: string; logoUrl: string; emoji: string; count: number }>();
    for (const item of activeTabItems) {
      const key = buildPlatformBucketKey(adminCatalogTab, item.hexzFamilyId, item.brand);
      const existing = counts.get(key) ?? {
        id: key,
        brand: item.brand || 'Autre',
        logoUrl: item.logoUrl || '',
        emoji: item.badgeEmoji || (adminCatalogTab === 'topup_game' ? '🎮' : '🎁'),
        count: 0,
      };
      if (!existing.logoUrl && item.logoUrl) existing.logoUrl = item.logoUrl;
      existing.count += 1;
      counts.set(key, existing);
    }
    return Array.from(counts.values()).sort((a, b) => a.brand.localeCompare(b.brand));
  }, [activeTabItems, adminCatalogTab]);

  const activeTabRegions = useMemo(() => {
    const set = new Set<string>();
    for (const item of activeTabItems) {
      if (item.region) set.add(item.region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeTabItems]);

  const filteredAdminItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return activeTabItems
      .filter((item) => {
        if (selectedAdminPlatformId !== 'all') {
          if (
            buildPlatformBucketKey(adminCatalogTab, item.hexzFamilyId, item.brand) !==
            selectedAdminPlatformId
          ) {
            return false;
          }
        }
        if (catalogRegionFilter !== 'all' && item.region !== catalogRegionFilter) return false;
        if (
          adminCatalogTab === 'topup_game' &&
          catalogSectionFilter !== 'all' &&
          item.hexzSection !== catalogSectionFilter
        ) {
          return false;
        }
        if (catalogStatusFilter === 'active' && (!item.published || !item.inStock || item.hexzRemoved)) {
          return false;
        }
        if (catalogStatusFilter === 'hidden' && item.published) return false;
        if (catalogStatusFilter === 'out_of_stock' && item.inStock) return false;
        if (catalogStatusFilter === 'removed' && !item.hexzRemoved) return false;
        if (!q) return true;
        return (
          item.brand.toLowerCase().includes(q) ||
          item.productName.toLowerCase().includes(q) ||
          item.region.toLowerCase().includes(q) ||
          item.hexzProductId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.brand.localeCompare(b.brand) || a.priceUsd - b.priceUsd);
  }, [
    activeTabItems,
    adminCatalogTab,
    selectedAdminPlatformId,
    catalogRegionFilter,
    catalogSectionFilter,
    catalogStatusFilter,
    catalogSearch,
  ]);

  useEffect(() => {
    setCatalogPage(1);
  }, [
    adminCatalogTab,
    selectedAdminPlatformId,
    catalogRegionFilter,
    catalogSectionFilter,
    catalogStatusFilter,
    catalogSearch,
  ]);

  const totalCatalogPages = Math.max(
    1,
    Math.ceil(filteredAdminItems.length / ADMIN_TABLE_PAGE_SIZE)
  );
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const paginatedAdminItems = useMemo(() => {
    const start = (safeCatalogPage - 1) * ADMIN_TABLE_PAGE_SIZE;
    return filteredAdminItems.slice(start, start + ADMIN_TABLE_PAGE_SIZE);
  }, [filteredAdminItems, safeCatalogPage]);

  const handleFullHexzSync = async (confirmed = false) => {
    if (!fullSyncGuard.allowed) {
      notifyErr(fullSyncGuard.reason || 'Garde-fou quotidien actif.');
      return;
    }
    if (!confirmed) {
      setPendingConfirmKind('full_hexz_sync');
      return;
    }
    setPendingConfirmKind(null);
    setFullSyncing(true);
    setErrorMsg(null);
    try {
      const res = await fetchHexzCatalog(user, {
        outOfStock: 'show',
        refresh: true,
      });
      const stats = await syncFullHexzCatalogAdmin({
        hexzProducts: res.items,
        existingPublicItems: publicCatalog,
        existingAdminItems: adminHexzCatalog,
        existingPlatforms: platforms,
        settings,
      });
      const current = readDailyMaintenanceRecord(todayKey);
      const nextRec: DailyCatalogMaintenanceRecord = {
        ...current,
        fullHexzSyncCount: current.fullHexzSyncCount + 1,
        estimatedWritesToday: current.estimatedWritesToday + fullSyncGuard.estimatedWrites,
        lastFullSyncIso: new Date().toISOString(),
      };
      saveDailyMaintenanceRecord(nextRec);
      setDailyMaintenance(nextRec);
      await onStorefrontMutated?.();
      notifyOk(
        `Synchronisation HEXZ complète (${res.pagesFetched} page(s)) : ${stats.totalFetched} produits (${stats.topupCount} TOPUP GAME · ${stats.giftCardCount} GIFT CARD) · +${stats.addedCount} ajoutés · ~${stats.updatedCount} mis à jour · ${stats.deactivatedCount} désactivés.`
      );
    } catch (err) {
      notifyErr(err);
    } finally {
      setFullSyncing(false);
    }
  };

  const persistSettings = async (checkPrices = false) => {
    if (pendingSave.current) throw new Error('Enregistrement déjà en cours.');
    pendingSave.current = true;
    const sequence = draftSequence.current;
    try {
      await saveStoreSettingsAdmin(settingsDraft, settingsBase.current, checkPrices);
      settingsBase.current = settingsDraft;
      if (sequence === draftSequence.current) setSettingsDirty(false);
      else throw new Error('Version enregistrée. Vos modifications plus récentes restent à enregistrer.');
    } catch (error) {
      if (error instanceof SettingsConflict && sequence === draftSequence.current &&
          window.confirm('Réglages modifiés ailleurs. Abandonner votre brouillon et reprendre les paramètres synchronisés ? Annuler conserve votre saisie.')) {
        setSettingsDirty(false);
        throw new Error('Brouillon abandonné. Vérifiez les réglages avant de reprendre.');
      }
      throw error;
    } finally {
      pendingSave.current = false;
    }
  };

  const handleSavePricingRules = async () => {
    setSavingSettings(true);
    try {
      await persistSettings();
      notifyOk('Règles de tarification et marges enregistrées.');
    } catch (err) {
      notifyErr(err);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRecalculatePrices = async (confirmed = false) => {
    if (!repriceGuard.allowed) {
      notifyErr(repriceGuard.reason || 'Garde-fou quotidien actif.');
      return;
    }
    if (!confirmed) {
      setPendingConfirmKind('global_reprice');
      return;
    }
    setPendingConfirmKind(null);
    setRepricing(true);
    try {
      await persistSettings(true);
      const res = await recalculateNonCustomPricesAdmin({
        existingPublicItems: publicCatalog,
        existingAdminItems: adminHexzCatalog,
        existingPlatforms: platforms,
        settings: settingsDraft,
      });
      const current = readDailyMaintenanceRecord(todayKey);
      const nextRec: DailyCatalogMaintenanceRecord = {
        ...current,
        globalRepriceCount: current.globalRepriceCount + 1,
        estimatedWritesToday: current.estimatedWritesToday + repriceGuard.estimatedWrites,
        lastGlobalRepriceIso: new Date().toISOString(),
      };
      saveDailyMaintenanceRecord(nextRec);
      setDailyMaintenance(nextRec);
      await onStorefrontMutated?.();
      notifyOk(
        `Recalcul terminé : ${res.updatedCount} produit(s) non-personnalisés mis à jour selon vos marges.`
      );
    } catch (err) {
      notifyErr(err);
    } finally {
      setRepricing(false);
    }
  };

  const handleFetchHexzForStorefront = async () => {
    setHexzLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchHexzCatalog(user, {
        q: hexzQuery.trim() || undefined,
        outOfStock: 'show',
      });
      setHexzResults(res.items.slice(0, 30));
    } catch (err) {
      notifyErr(err);
    } finally {
      setHexzLoading(false);
    }
  };

  const handleImportHexzProduct = async (hx: HexzCatalogProduct) => {
    try {
      const formattedRegion = formatHexzRegionLabel(hx.region);
      const prices = computeRetailPricesFromUsdCost(
        hx.priceNumber,
        null,
        settingsDraft,
        formattedRegion
      );
      const classification = classifyHexzSection(hx.section);
      const category: ActiveCatalogCategory = classification.category;
      const faceCurrency =
        extractFaceCurrencyFromName(hx.name, hx.currency || 'USD') || 'USD';
      const badge = getHexzProductBadge({
        familyId: hx.familyId,
        familyName: hx.familyName,
        productName: hx.name,
        section: classification.sectionNormalized,
      });

      const newItem: PublicCatalogItem = {
        id: buildHexzPublicDocId(hx.productId),
        category,
        brand: hx.familyName || 'HEXZ',
        productName: hx.name,
        badgeEmoji: badge.emoji,
        logoUrl: hx.logoUrl || '',
        faceValue: null,
        currency: hx.currency || 'USD',
        faceCurrency,
        region: formattedRegion,
        hexzProductId: hx.productId,
        hexzFamilyId: hx.familyId || '',
        hexzSection: classification.sectionNormalized,
        hexzType: hx.type || classification.sectionNormalized,
        priceUsd: prices.priceUsd,
        priceDop: prices.priceDop,
        priceHtg: prices.priceHtg,
        promoPriceUsd: null,
        promoPriceDop: null,
        promoPriceHtg: null,
        isPromo: false,
        isPopular: false,
        isNew: true,
        inStock: hx.inStock,
        availableStock: hx.availableStock,
        published: true,
        customPriceOverride: false,
        hexzRemoved: false,
        requiresTarget: hx.requiresTarget,
        targetFields:
          hx.targetFields.length > 0
            ? hx.targetFields
            : hx.requiresTarget
            ? ['player_id']
            : [],
        targetSchema: hx.targetSchema || [],
        targetFieldLabelFr: hx.targetSchema[0]?.label || 'Identifiant compte / joueur',
        targetFieldLabelEs: hx.targetSchema[0]?.label || 'ID de cuenta / jugador',
        acceptsGiftMessage: hx.acceptsGiftMessage,
        descriptionFr: `${hx.familyName} (${hx.region}) · Livraison automatique HEXZ`,
        descriptionEs: `${hx.familyName} (${hx.region}) · Entrega automática HEXZ`,
        instructionsFr: 'Livraison automatique sur votre commande E-TOPUP.',
        instructionsEs: 'Entrega automática en tu pedido E-TOPUP.',
        minQuantity: Math.max(1, hx.minQuantity || 1),
        maxQuantity: Math.min(500, Math.max(1, hx.maxQuantity || 10)),
      };
      await upsertPublicCatalogItemAdmin(newItem);
      const nextList = [...publicCatalog.filter((p) => p.id !== newItem.id), newItem];
      await rebuildPublicPlatformsAdmin(nextList, platforms);
      await onStorefrontMutated?.();
      notifyOk(
        `${hx.name} publié dans ${category === 'topup_game' ? 'TOPUP GAME' : 'GIFT CARDS'} (${prices.priceUsd} USD).`
      );
    } catch (err) {
      notifyErr(err);
    }
  };

  const handleToggleItemField = async (
    item: PublicCatalogItem,
    patch: Partial<PublicCatalogItem>
  ) => {
    try {
      const updated: PublicCatalogItem = { ...item, ...patch };
      await upsertPublicCatalogItemAdmin(updated);
      const nextList = publicCatalog.map((c) => (c.id === updated.id ? updated : c));
      await rebuildPublicPlatformsAdmin(nextList, platforms);
      await onStorefrontMutated?.();
    } catch (err) {
      notifyErr(err);
    }
  };

  const handleSaveInlinePrice = async (item: PublicCatalogItem) => {
    const nextUsd = Math.max(0.01, Number(inlineUsd) || item.priceUsd);
    const nextDop = Math.max(1, Math.round(Number(inlineDop) || nextUsd * settingsDraft.dopPerUsd));
    const nextHtg = Math.max(1, Math.round(Number(inlineHtg) || nextUsd * settingsDraft.htgPerUsd));
    await handleToggleItemField(item, {
      priceUsd: nextUsd,
      priceDop: nextDop,
      priceHtg: nextHtg,
      customPriceOverride: true,
    });
    setInlinePriceItemId(null);
    notifyOk(`Prix personnalisé enregistré pour ${item.productName}.`);
  };

  const handleSaveCatalogEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    try {
      await upsertPublicCatalogItemAdmin(editingItem);
      const exists = publicCatalog.some((p) => p.id === editingItem.id);
      const nextList = exists
        ? publicCatalog.map((p) => (p.id === editingItem.id ? editingItem : p))
        : [editingItem, ...publicCatalog];
      await rebuildPublicPlatformsAdmin(nextList, platforms);
      await onStorefrontMutated?.();
      setEditingItem(null);
      notifyOk('Produit boutique mis à jour.');
    } catch (err) {
      notifyErr(err);
    }
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await savePromoCodeAdmin({
        id: promoCodeInput.trim().toUpperCase(),
        code: promoCodeInput.trim().toUpperCase(),
        discountType: promoType,
        discountValue: Number(promoValue) || 0,
        currency: promoCurrency,
        minOrderAmount: Number(promoMinOrder) || 0,
        maxUses: Number(promoMaxUses) || 100,
        usedCount: 0,
        active: true,
        expiresAtIso: promoExpires ? new Date(promoExpires).toISOString() : '',
      });
      setPromoCodeInput('');
      notifyOk('Code promo enregistré.');
    } catch (err) {
      notifyErr(err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tabs */}
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-amber-500" />
              <span>Gestion Boutique Client, Portefeuilles & Opérations</span>
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Administrez le catalogue public (sans exposer vos prix d'achat fournisseur), validez les dépôts et gérez les clients.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {quotaHealth && (
              <button
                type="button"
                onClick={() => setSubTab('settings')}
                data-testid="admin-quota-indicator"
                title="Voir le détail de consommation Firestore"
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-mono font-semibold border cursor-pointer transition-colors ${
                  quotaHealth.level === 'exceeded' || quotaHealth.level === 'critical'
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/35'
                    : quotaHealth.level === 'warning'
                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/35'
                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {quotaHealth.dailyReads.toLocaleString('fr-FR')} / {quotaHealth.dailyLimit.toLocaleString('fr-FR')} lect.
                </span>
                <span className="opacity-75">
                  ({quotaHealth.cacheEfficiencyPercent}% cache)
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={indexingPlatforms}
              onClick={() => void handleRebuildPlatformsIndexOnly()}
              data-testid="admin-rebuild-platforms-index-btn"
              title="Créer ou actualiser publicIndexes/platforms en 1 écriture sans synchro HEXZ"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer shrink-0 disabled:opacity-50"
            >
              {indexingPlatforms ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>Index plateformes</span>
            </button>

            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedStorefront()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer shrink-0"
            >
              {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudDownload className="w-3.5 h-3.5" />}
              <span>Initialiser boutique & catalogue</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs">
          {(
            [
              ['catalog', `Catalogue Public (${publicCatalog.length})`, Package],
              ['deposits', `Dépôts Clients (${pendingDepositsCount} att.)`, Wallet],
              ['orders', `Commandes Clients (${pendingOrdersOrRefundsCount} att.)`, RotateCcw],
              ['promos', `Codes Promo (${promoCodes.length})`, Tag],
              ['clients', `Clients (${clients.length}${deletionRequestsCount ? ` · ${deletionRequestsCount} supp.` : ''})`, Users],
              ['settings', 'Paramètres & Méthodes', Settings],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              aria-pressed={subTab === id}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold border transition-colors cursor-pointer ${
                subTab === id
                  ? 'bg-amber-500 text-zinc-950 border-amber-500'
                  : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div role="status" className="text-xs px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="text-xs px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {staleUndeliveredAlerts.length > 0 && (
        <div
          role="alert"
          data-testid="admin-stale-orders-alert"
          className="text-xs px-4 py-3 rounded-xl bg-rose-500/12 border border-rose-500/40 text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold">
                Alerte livraison : {staleUndeliveredAlerts.length} commande(s) payée(s) non livrée(s) depuis plus de 5 minutes
              </div>
              <div className="text-[11px] font-mono opacity-90">
                {staleUndeliveredAlerts
                  .slice(0, 3)
                  .map(
                    (a) =>
                      `${a.order.receiptNumber} (${a.order.fulfillmentStatus}, ${a.ageMinutes} min)`
                  )
                  .join(' · ')}
                {staleUndeliveredAlerts.length > 3
                  ? ` · +${staleUndeliveredAlerts.length - 3} autre(s)`
                  : ''}
              </div>
            </div>
          </div>
          {subTab !== 'orders' && (
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-500 cursor-pointer shrink-0"
            >
              Voir les commandes
            </button>
          )}
        </div>
      )}

      {/* SUB-TAB: PUBLIC CATALOG */}
      {subTab === 'catalog' && (
        <div className="space-y-6">
          {/* 1. Full HEXZ Sync Header & Live Counters */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-amber-500" />
                  <span>Synchronisation Complète API HEXZ Distribution</span>
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Paginée automatiquement sur l’ensemble du catalogue fournisseur. Séparation stricte : recharge/evo/pass/pin → TOPUP GAME ; gift_card → GIFT CARD. Coûts fournisseur isolés côté Admin uniquement.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPricingPanelOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500" />
                  <span>Règles & Marges</span>
                  {pricingPanelOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  disabled={fullSyncing || !fullSyncGuard.allowed}
                  onClick={() => void handleFullHexzSync(false)}
                  data-testid="admin-full-hexz-sync-btn"
                  title={fullSyncGuard.reason || undefined}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {fullSyncing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudDownload className="w-4 h-4" />
                  )}
                  <span>
                    {fullSyncing
                      ? 'Synchronisation HEXZ en cours...'
                      : fullSyncGuard.alreadyRanToday
                      ? 'Synchro HEXZ déjà effectuée aujourd’hui'
                      : 'Synchroniser tout le catalogue HEXZ'}
                  </span>
                </button>
              </div>
            </div>

            {pendingConfirmKind === 'full_hexz_sync' && fullSyncGuard.allowed && (
              <div
                role="alert"
                data-testid="confirm-full-sync-warning"
                className="p-3.5 rounded-lg bg-amber-500/12 border border-amber-500/40 text-xs text-amber-900 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="font-bold">
                    Confirmation requise : ~{fullSyncGuard.estimatedWrites.toLocaleString('fr-FR')} écritures Firestore estimées
                  </p>
                  <p className="text-[11px] opacity-90">
                    Limite Spark : {fullSyncGuard.dailyWriteLimit.toLocaleString('fr-FR')} écritures/jour. Autorisé 1 seule fois par jour Pacifique ({todayKey} · réinitialisation à minuit PT).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingConfirmKind(null)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFullHexzSync(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 cursor-pointer"
                  >
                    Confirmer la synchro (~{fullSyncGuard.estimatedWrites.toLocaleString('fr-FR')} écr.)
                  </button>
                </div>
              </div>
            )}

            {fullSyncGuard.alreadyRanToday && fullSyncGuard.reason && (
              <div className="px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-[#09090B] border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{fullSyncGuard.reason}</span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 text-xs tabular-nums">
              <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] uppercase text-zinc-500">Dernière synchro HEXZ</div>
                <div className="font-mono font-bold text-zinc-950 dark:text-white mt-0.5 truncate">
                  {settings.lastHexzSyncAtIso
                    ? new Date(settings.lastHexzSyncAtIso).toLocaleString('fr-FR')
                    : 'Non synchronisé'}
                </div>
              </div>
              <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] uppercase text-zinc-500">Total catalogue public</div>
                <div className="font-mono text-sm font-bold text-zinc-950 dark:text-white mt-0.5">
                  {publicCatalog.length} produits
                </div>
              </div>
              <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] uppercase text-zinc-500">TOPUP GAME</div>
                <div className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                  {topupCatalogCount} produits
                </div>
              </div>
              <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3">
                <div className="text-[10px] uppercase text-zinc-500">GIFT CARD</div>
                <div className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {giftCardCatalogCount} produits
                </div>
              </div>
            </div>

            {/* Collapsible Pricing & Margins Engine */}
            {pricingPanelOpen && (
              <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Marge (%)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={settingsDraft.pricingPercentMargin}
                      onChange={(e) =>
                        updateSettingsDraft((s) => ({
                          ...s,
                          pricingPercentMargin: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Marge fixe (USD)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={settingsDraft.pricingFixedMarginUsd}
                      onChange={(e) =>
                        updateSettingsDraft((s) => ({
                          ...s,
                          pricingFixedMarginUsd: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Mode d’arrondi USD
                    </label>
                    <select
                      value={settingsDraft.pricingRoundingMode}
                      onChange={(e) =>
                        updateSettingsDraft((s) => ({
                          ...s,
                          pricingRoundingMode: e.target.value as PricingRoundingMode,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
                    >
                      <option value="half_dollar">Palier $0.50 (ex: 16.50)</option>
                      <option value="integer">Entier supérieur (ex: 17.00)</option>
                      <option value="point_99">Terminaison .99 (ex: 16.99)</option>
                      <option value="none">Exact (centimes)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Taux DOP / 1 USD
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={settingsDraft.dopPerUsd}
                      onChange={(e) =>
                        updateSettingsDraft((s) => ({
                          ...s,
                          dopPerUsd: Number(e.target.value) || 68,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                      Taux HTG / 1 USD
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={settingsDraft.htgPerUsd}
                      onChange={(e) =>
                        updateSettingsDraft((s) => ({
                          ...s,
                          htgPerUsd: Number(e.target.value) || 148.99,
                        }))
                      }
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                    />
                  </div>
                </div>

                {/* Regional Margin Overrides */}
                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-2.5">
                  <div className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Règles spécifiques par région ({settingsDraft.pricingRegionRules.length})
                  </div>
                  {settingsDraft.pricingRegionRules.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {settingsDraft.pricingRegionRules.map((rule) => (
                        <div
                          key={rule.region}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 font-mono"
                        >
                          <span>
                            {rule.region}: {rule.percentMargin}% + ${rule.fixedMarginUsd}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSettingsDraft((s) => ({
                                ...s,
                                pricingRegionRules: s.pricingRegionRules.filter(
                                  (r) => r.region !== rule.region
                                ),
                              }))
                            }
                            className="text-rose-500 hover:text-rose-400 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Région (ex: US, BR, GLOBAL)"
                      value={newRuleRegion}
                      onChange={(e) => setNewRuleRegion(e.target.value)}
                      className="flex-1 min-w-[160px] bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="%"
                      value={newRulePercent}
                      onChange={(e) => setNewRulePercent(e.target.value)}
                      className="w-20 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="$ fixe"
                      value={newRuleFixed}
                      onChange={(e) => setNewRuleFixed(e.target.value)}
                      className="w-24 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const reg = newRuleRegion.trim();
                        if (!reg) return;
                        updateSettingsDraft((s) => ({
                          ...s,
                          pricingRegionRules: [
                            ...s.pricingRegionRules.filter(
                              (r) => r.region.toLowerCase() !== reg.toLowerCase()
                            ),
                            {
                              region: reg,
                              percentMargin: Number(newRulePercent) || 0,
                              fixedMarginUsd: Number(newRuleFixed) || 0,
                            },
                          ],
                        }));
                        setNewRuleRegion('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 font-semibold cursor-pointer"
                    >
                      + Ajouter règle
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSavePricingRules()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white border border-zinc-700 font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5 text-amber-400" />
                    <span>Enregistrer règles</span>
                  </button>
                  <button
                    type="button"
                    disabled={repricing || !repriceGuard.allowed}
                    onClick={() => void handleRecalculatePrices(false)}
                    data-testid="admin-global-reprice-btn"
                    title={repriceGuard.reason || undefined}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {repricing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <DollarSign className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {repriceGuard.alreadyRanToday
                        ? 'Recalcul global déjà exécuté aujourd’hui'
                        : 'Recalculer prix non-personnalisés'}
                    </span>
                  </button>
                </div>

                {pendingConfirmKind === 'global_reprice' && repriceGuard.allowed && (
                  <div
                    role="alert"
                    data-testid="confirm-reprice-warning"
                    className="p-3.5 rounded-lg bg-amber-500/12 border border-amber-500/40 text-xs text-amber-900 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold">
                        Confirmation requise : ~{repriceGuard.estimatedWrites.toLocaleString('fr-FR')} écritures Firestore estimées
                      </p>
                      <p className="text-[11px] opacity-90">
                        {repriceGuard.exceedsDailyWriteBudget && repriceGuard.reason
                          ? repriceGuard.reason
                          : `Limite Spark : ${repriceGuard.dailyWriteLimit.toLocaleString('fr-FR')} écritures/jour. Autorisé 1 seule fois par jour Pacifique (${todayKey} · réinitialisation à minuit PT).`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingConfirmKind(null)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-semibold cursor-pointer"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRecalculatePrices(true)}
                        className="px-3.5 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 cursor-pointer"
                      >
                        Confirmer recalcul (~{repriceGuard.estimatedWrites.toLocaleString('fr-FR')} écr.)
                      </button>
                    </div>
                  </div>
                )}

                {repriceGuard.alreadyRanToday && repriceGuard.reason && (
                  <div className="px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-[#09090B] border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{repriceGuard.reason}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Quick Unit Search on HEXZ + Manual Product Creation */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                value={hexzQuery}
                onChange={(e) => setHexzQuery(e.target.value)}
                placeholder="Recherche unitaire sur API HEXZ (ex: Free Fire, PSN, Xbox...)"
                className="flex-1 min-w-[220px] bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
              <button
                type="button"
                disabled={hexzLoading}
                onClick={() => void handleFetchHexzForStorefront()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white border border-zinc-700 cursor-pointer"
              >
                {hexzLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>Importer unitaire HEXZ</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setEditingItem({
                    id: `pub-custom-${Date.now()}`,
                    category: adminCatalogTab,
                    brand: '',
                    productName: '',
                    badgeEmoji: adminCatalogTab === 'topup_game' ? '🎮' : '🎁',
                    logoUrl: '',
                    faceValue: 10,
                    currency: 'USD',
                    faceCurrency: 'USD',
                    region: 'GLOBAL',
                    hexzProductId: '',
                    hexzFamilyId: '',
                    hexzSection: adminCatalogTab === 'topup_game' ? 'recharge' : 'gift_card',
                    hexzType: adminCatalogTab === 'topup_game' ? 'recharge' : 'gift_card',
                    priceUsd: 12,
                    priceDop: 820,
                    priceHtg: 1800,
                    promoPriceUsd: null,
                    promoPriceDop: null,
                    promoPriceHtg: null,
                    isPromo: false,
                    isPopular: false,
                    isNew: true,
                    inStock: true,
                    availableStock: null,
                    published: true,
                    customPriceOverride: true,
                    hexzRemoved: false,
                    requiresTarget: adminCatalogTab === 'topup_game',
                    targetFields: adminCatalogTab === 'topup_game' ? ['player_id'] : [],
                    targetSchema: [],
                    targetFieldLabelFr: adminCatalogTab === 'topup_game' ? 'ID Joueur' : '',
                    targetFieldLabelEs: adminCatalogTab === 'topup_game' ? 'ID Jugador' : '',
                    acceptsGiftMessage: false,
                    descriptionFr: '',
                    descriptionEs: '',
                    instructionsFr: '',
                    instructionsEs: '',
                    minQuantity: 1,
                    maxQuantity: 10,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nouveau produit</span>
              </button>
            </div>

            {hexzResults.length > 0 && (
              <div className="max-h-60 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg">
                {hexzResults.map((hx) => (
                  <div key={hx.productId} className="p-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-zinc-950 dark:text-white">{hx.name}</span>
                      <p className="text-[11px] text-zinc-500 font-mono">
                        {hx.familyName} · {hx.region} · section: {hx.section} · Coût HEXZ: {hx.priceString}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleImportHexzProduct(hx)}
                      className="px-3 py-1 rounded bg-amber-500 text-zinc-950 font-semibold cursor-pointer shrink-0"
                    >
                      Publier
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Separated Dual Admin Catalog Sections: TOPUP GAME vs GIFT CARD */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdminCatalogTab('topup_game');
                    setSelectedAdminPlatformId('all');
                    setCatalogRegionFilter('all');
                    setCatalogSectionFilter('all');
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    adminCatalogTab === 'topup_game'
                      ? 'bg-amber-500 text-zinc-950 border-amber-500'
                      : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <Gamepad2 className="w-4 h-4" />
                  <span>A. Gestion TOPUP GAME ({topupCatalogCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAdminCatalogTab('gift_cards');
                    setSelectedAdminPlatformId('all');
                    setCatalogRegionFilter('all');
                    setCatalogSectionFilter('all');
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    adminCatalogTab === 'gift_cards'
                      ? 'bg-amber-500 text-zinc-950 border-amber-500'
                      : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <Gift className="w-4 h-4" />
                  <span>B. Gestion GIFT CARD ({giftCardCatalogCount})</span>
                </button>
              </div>

              <span className="text-xs font-mono text-zinc-500 tabular-nums">
                {filteredAdminItems.length} affiché(s) / {activeTabItems.length}
              </span>
            </div>

            {/* Platform Filter Pills & Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Platform Selector Sidebar */}
              <div className="lg:col-span-3 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-2.5 max-h-[460px] overflow-y-auto space-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedAdminPlatformId('all')}
                  className={`w-full text-left px-3 py-2 rounded-lg font-semibold flex items-center justify-between cursor-pointer ${
                    selectedAdminPlatformId === 'all'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span>Toutes plateformes ({activeTabPlatforms.length})</span>
                  <span className="font-mono">{activeTabItems.length}</span>
                </button>

                {activeTabPlatforms.map((plat) => (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={() => setSelectedAdminPlatformId(plat.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 cursor-pointer ${
                      selectedAdminPlatformId === plat.id
                        ? 'bg-amber-500 text-zinc-950 font-semibold'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span className="truncate">{plat.brand}</span>
                    <span className="font-mono text-[11px] shrink-0">{plat.count}</span>
                  </button>
                ))}
              </div>

              {/* Right Column: Filters + Table */}
              <div className="lg:col-span-9 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Filtrer produit, ID..."
                      className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg pl-8 pr-3 py-2"
                    />
                  </div>

                  <select
                    value={catalogRegionFilter}
                    onChange={(e) => setCatalogRegionFilter(e.target.value)}
                    className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2"
                  >
                    <option value="all">Toutes régions</option>
                    {activeTabRegions.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>

                  {adminCatalogTab === 'topup_game' && (
                    <select
                      value={catalogSectionFilter}
                      onChange={(e) => setCatalogSectionFilter(e.target.value)}
                      className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2 font-mono"
                    >
                      <option value="all">Toutes sections HEXZ</option>
                      {TOPUP_GAME_SECTIONS.map((sec) => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={catalogStatusFilter}
                    onChange={(e) =>
                      setCatalogStatusFilter(e.target.value as typeof catalogStatusFilter)
                    }
                    className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2"
                  >
                    <option value="all">Tous états</option>
                    <option value="active">Publiés & En stock</option>
                    <option value="hidden">Masqués</option>
                    <option value="out_of_stock">Rupture</option>
                    <option value="removed">Retirés HEXZ</option>
                  </select>
                </div>

                <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-50 dark:bg-[#09090B] border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                        <th className="py-2.5 px-3">Produit & Plateforme</th>
                        <th className="py-2.5 px-3">Coût HEXZ (Admin)</th>
                        <th className="py-2.5 px-3">Prix Public (USD / DOP / HTG)</th>
                        <th className="py-2.5 px-3">Visibilité & Stock</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 tabular-nums">
                      {paginatedAdminItems.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-zinc-500">
                            Aucun produit dans cette sélection.
                          </td>
                        </tr>
                      ) : (
                        paginatedAdminItems.map((item) => {
                          const adminCost =
                            adminHexzMap.get(item.id) ||
                            (item.hexzProductId
                              ? adminHexzMap.get(`hxprod:${item.hexzProductId}`)
                              : undefined);
                          const isEditingInline = inlinePriceItemId === item.id;

                          return (
                            <tr key={item.id} className={item.hexzRemoved ? 'opacity-60' : ''}>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2.5">
                                  <PlatformLogoBadge
                                    logoUrl={item.logoUrl}
                                    badgeEmoji={item.badgeEmoji}
                                    alt={item.brand}
                                    size="sm"
                                  />
                                  <div>
                                    <div className="font-bold text-zinc-950 dark:text-white">
                                      {item.productName}
                                    </div>
                                    <div className="text-[11px] text-zinc-500 font-mono">
                                      {item.brand} · {item.region} · {item.hexzSection}
                                      {item.faceCurrency ? ` · ${item.faceCurrency}` : ''}
                                      {item.hexzRemoved && (
                                        <span className="ml-1.5 text-rose-500 font-bold">
                                          · RETIRÉ HEXZ
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 font-mono text-[11px]">
                                {adminCost && adminCost.supplierPriceUsd !== null ? (
                                  <div>
                                    <span className="font-bold text-zinc-900 dark:text-zinc-200">
                                      ${adminCost.supplierPriceUsd.toFixed(4)}
                                    </span>
                                    {adminCost.sku && (
                                      <div className="text-[10px] text-zinc-500">{adminCost.sku}</div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-zinc-400">—</span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 font-mono">
                                {isEditingInline ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <input
                                      type="number"
                                      step="any"
                                      value={inlineUsd}
                                      onChange={(e) => setInlineUsd(e.target.value)}
                                      className="w-16 bg-zinc-50 dark:bg-[#09090B] border border-amber-500 rounded px-1.5 py-1 text-[11px]"
                                      aria-label="Prix USD"
                                    />
                                    <input
                                      type="number"
                                      step="any"
                                      value={inlineDop}
                                      onChange={(e) => setInlineDop(e.target.value)}
                                      className="w-16 bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 rounded px-1.5 py-1 text-[11px]"
                                      aria-label="Prix DOP"
                                    />
                                    <input
                                      type="number"
                                      step="any"
                                      value={inlineHtg}
                                      onChange={(e) => setInlineHtg(e.target.value)}
                                      className="w-16 bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 rounded px-1.5 py-1 text-[11px]"
                                      aria-label="Prix HTG"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveInlinePrice(item)}
                                      className="px-2 py-1 rounded bg-amber-500 text-zinc-950 font-bold text-[10px] cursor-pointer"
                                    >
                                      OK
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setInlinePriceItemId(null)}
                                      className="px-1.5 py-1 text-zinc-500 text-[10px] cursor-pointer"
                                    >
                                      ×
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <div>
                                      <div className="font-bold text-zinc-950 dark:text-white">
                                        ${item.priceUsd} · {item.priceDop} DOP · {item.priceHtg} HTG
                                      </div>
                                      <span
                                        className={`text-[10px] font-bold ${
                                          item.customPriceOverride
                                            ? 'text-amber-600 dark:text-amber-400'
                                            : 'text-zinc-500'
                                        }`}
                                      >
                                        {item.customPriceOverride ? 'MANUEL' : 'AUTO MARGE'}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInlinePriceItemId(item.id);
                                        setInlineUsd(String(item.priceUsd));
                                        setInlineDop(String(item.priceDop));
                                        setInlineHtg(String(item.priceHtg));
                                      }}
                                      title="Éditer prix rapide"
                                      className="p-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-amber-500 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </td>

                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleItemField(item, { published: !item.published })
                                    }
                                    className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                                      item.published
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                        : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 border-zinc-300 dark:border-zinc-700'
                                    }`}
                                  >
                                    {item.published ? 'PUBLIÉ' : 'MASQUÉ'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleItemField(item, { inStock: !item.inStock })
                                    }
                                    className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                                      item.inStock
                                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/30'
                                    }`}
                                  >
                                    {item.inStock ? 'STOCK' : 'RUPTURE'}
                                  </button>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setEditingItem(item)}
                                  className="px-2.5 py-1 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                                >
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deletePublicCatalogItemAdmin(item.id);
                                      await rebuildPublicPlatformsAdmin(
                                        publicCatalog.filter((x) => x.id !== item.id),
                                        platforms
                                      );
                                      await onStorefrontMutated?.();
                                      notifyOk(`${item.productName} retiré du catalogue public.`);
                                    } catch (err) {
                                      notifyErr(err);
                                    }
                                  }}
                                  className="p-1 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4 inline" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredAdminItems.length > ADMIN_TABLE_PAGE_SIZE && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs font-mono">
                    <span className="text-zinc-500 tabular-nums">
                      Page {safeCatalogPage} / {totalCatalogPages} ({filteredAdminItems.length} produits)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeCatalogPage <= 1}
                        onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 disabled:opacity-40 cursor-pointer"
                      >
                        Précédent
                      </button>
                      <button
                        type="button"
                        disabled={safeCatalogPage >= totalCatalogPages}
                        onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 disabled:opacity-40 cursor-pointer"
                      >
                        Suivant
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB: CLIENT DEPOSITS & STRIPE VERIFICATION QUEUE */}
      {subTab === 'deposits' && (
        <div className="space-y-6">
          {/* Stripe Checkout Manual Verification & Approval Queue */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                    Transactions Stripe Checkout — Vérification API & Validation manuelle
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    Vérifiez d’abord la session sur Stripe, puis approuvez explicitement. En mode{' '}
                    <strong>TEST</strong>, toute approbation reste simulée sans crédit réel ni appel HEXZ.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {stripeOverview && (
                  <span
                    className={`px-2.5 py-1 rounded border font-mono text-[11px] font-bold ${
                      stripeOverview.status.mode === 'live'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    MODE {stripeOverview.status.mode.toUpperCase()}
                  </span>
                )}
                <button
                  type="button"
                  disabled={stripeLoading}
                  onClick={() => void loadStripeOverview(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:border-amber-500 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${stripeLoading ? 'animate-spin' : ''}`} />
                  <span>Actualiser Stripe</span>
                </button>
              </div>
            </div>

            {stripeLoadError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {stripeLoadError}
              </div>
            )}

            {/* Quick import / verify by Checkout Session ID */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const sid = manualVerifySessionId.trim();
                if (!sid) return;
                setVerifyingManualSession(true);
                try {
                  const res = await verifyAdminStripeTransaction(user, { sessionId: sid });
                  applyUpdatedStripeTx(res.tx);
                  setManualVerifySessionId('');
                  notifyOk(res.message);
                } catch (err) {
                  notifyErr(err);
                } finally {
                  setVerifyingManualSession(false);
                }
              }}
              className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800"
            >
              <input
                type="text"
                placeholder="Importer / vérifier par Session ID Stripe (ex: cs_test_...)"
                value={manualVerifySessionId}
                onChange={(e) => setManualVerifySessionId(e.target.value)}
                className="flex-1 min-w-[240px] bg-white dark:bg-[#111216] border border-zinc-300 dark:border-zinc-700 rounded-lg px-3 py-1.5 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={verifyingManualSession || !manualVerifySessionId.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
              >
                {verifyingManualSession ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Vérifier session Stripe</span>
              </button>
            </form>

            {/* Filter tabs */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: 'pending', label: 'À vérifier' },
                  { id: 'verified', label: 'Vérifiées Stripe' },
                  { id: 'approved', label: 'Approuvées' },
                  { id: 'rejected', label: 'Rejetées / Échec' },
                  { id: 'test', label: 'Mode TEST' },
                  { id: 'live', label: 'Mode LIVE' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStripeTxFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer transition-colors ${
                    stripeTxFilter === f.id
                      ? 'bg-amber-500 text-zinc-950 border-amber-500'
                      : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-amber-500/50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {(() => {
              const allTxs = stripeOverview?.transactions ?? [];
              const filteredTxs = allTxs.filter((tx) => {
                if (stripeTxFilter === 'pending') {
                  return tx.status === 'EN_ATTENTE_VERIF' || tx.status === 'EN_ATTENTE_PAIEMENT';
                }
                if (stripeTxFilter === 'verified') return tx.status === 'VERIFIE_STRIPE';
                if (stripeTxFilter === 'approved') return tx.status === 'APPROUVE';
                if (stripeTxFilter === 'rejected') {
                  return (
                    tx.status === 'REJETE' ||
                    tx.status === 'ANNULE' ||
                    tx.status === 'EXPIRE' ||
                    tx.status === 'ECHEC'
                  );
                }
                if (stripeTxFilter === 'test') return tx.stripeMode === 'test';
                if (stripeTxFilter === 'live') return tx.stripeMode === 'live';
                return true;
              });

              if (stripeLoading && allTxs.length === 0) {
                return (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Synchronisation des sessions Stripe Checkout...</span>
                  </div>
                );
              }

              if (filteredTxs.length === 0) {
                return (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    Aucune transaction Stripe Checkout pour ce filtre.
                  </p>
                );
              }

              return (
                <div className="space-y-3">
                  {filteredTxs.map((tx) => {
                    const isBusy = stripeActionTxId === tx.id;
                    const isFinal = tx.status === 'APPROUVE' || tx.status === 'REJETE';
                    const canApprove =
                      tx.status === 'VERIFIE_STRIPE' && tx.stripePaymentStatus === 'paid';
                    const flowLabel =
                      tx.flow === 'wallet_topup'
                        ? 'Recharge Portefeuille'
                        : tx.flow === 'guest_product'
                        ? 'Achat Invité (sans compte)'
                        : 'Achat Produit Client';
                    const badgeClass =
                      tx.status === 'APPROUVE'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : tx.status === 'VERIFIE_STRIPE'
                        ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                        : tx.status === 'EN_ATTENTE_VERIF' || tx.status === 'EN_ATTENTE_PAIEMENT'
                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';

                    return (
                      <div
                        key={tx.id}
                        className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-zinc-950 dark:text-white">
                                {tx.internalRef}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
                                  tx.stripeMode === 'live'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                }`}
                              >
                                {tx.stripeMode === 'live' ? 'LIVE (Réel)' : 'TEST (Simulé)'}
                              </span>
                              <span className="px-2 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-mono text-[10px]">
                                {flowLabel}
                              </span>
                              <span className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${badgeClass}`}>
                                {tx.status}
                              </span>
                            </div>
                            <p className="text-zinc-700 dark:text-zinc-300">
                              <strong>{tx.customerName || (tx.isGuest ? 'Invité' : 'Client')}</strong>{' '}
                              <span className="font-mono text-zinc-500">({tx.customerEmail})</span>
                            </p>
                            {tx.productName && (
                              <p className="text-zinc-800 dark:text-zinc-200 font-medium">
                                Produit : {tx.brand ? `${tx.brand} — ` : ''}
                                {tx.productName} × {tx.quantity || 1}
                                {tx.region ? ` · ${tx.region}` : ''}
                              </p>
                            )}
                          </div>

                          <div className="text-right font-mono space-y-0.5">
                            <div className="font-bold text-amber-600 dark:text-amber-400">
                              {formatCurrencyAmount(tx.requestedAmount, tx.requestedCurrency)} (Réf:{' '}
                              ${tx.usdReferenceAmount.toFixed(2)} USD)
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              Total Checkout : ${tx.totalChargeUsd.toFixed(2)} USD · Méthode:{' '}
                              {tx.paymentMethodUsed || tx.paymentMethodChoice.toUpperCase()}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 pt-1 border-t border-zinc-200 dark:border-zinc-800/80">
                          <span>Frais est.: ${tx.estimatedFeeUsd.toFixed(2)} USD</span>
                          {tx.realStripeFeeUsd !== null && (
                            <span className="text-zinc-900 dark:text-zinc-200">
                              Frais réels Stripe: <strong>${tx.realStripeFeeUsd.toFixed(2)} USD</strong>
                            </span>
                          )}
                          {tx.netMerchantUsd !== null && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Net marchand: ${tx.netMerchantUsd.toFixed(2)} USD
                            </span>
                          )}
                          {tx.presentmentAmount !== null && tx.presentmentCurrency && (
                            <span>
                              Payé client: {tx.presentmentAmount} {tx.presentmentCurrency}
                            </span>
                          )}
                          {tx.stripeSessionId && <span>Session: {tx.stripeSessionId}</span>}
                          {tx.stripePaymentIntentId && <span>PI: {tx.stripePaymentIntentId}</span>}
                          <span>Stripe payment_status: {tx.stripePaymentStatus || 'unpaid'}</span>
                        </div>

                        {tx.verificationMessage && (
                          <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                            {tx.verificationMessage}
                          </p>
                        )}
                        {tx.adminNote && (
                          <p className="text-[11px] text-zinc-500 italic">Note admin : {tx.adminNote}</p>
                        )}

                        {tx.status === 'APPROUVE' && (
                          <div className="flex flex-wrap gap-2 font-mono text-[10px]">
                            {tx.testModeSimulated && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                Simulation TEST — Aucun crédit réel / Aucune commande HEXZ réelle
                              </span>
                            )}
                            {tx.walletCredited && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                Portefeuille crédité ({tx.creditedLedgerId || 'OK'})
                              </span>
                            )}
                            {tx.hexzTriggered && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                Commande HEXZ exécutée ({tx.createdOrderId || 'OK'})
                              </span>
                            )}
                          </div>
                        )}

                        {!isFinal && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              type="text"
                              placeholder="Note admin (optionnel)"
                              value={stripeTxNotes[tx.id] || ''}
                              onChange={(e) =>
                                setStripeTxNotes((p) => ({ ...p, [tx.id]: e.target.value }))
                              }
                              className="flex-1 min-w-[180px] bg-white dark:bg-[#111216] border border-zinc-300 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setStripeActionTxId(tx.id);
                                try {
                                  const res = await verifyAdminStripeTransaction(user, {
                                    txId: tx.id,
                                    sessionId: tx.stripeSessionId,
                                  });
                                  applyUpdatedStripeTx(res.tx);
                                  notifyOk(res.message);
                                } catch (err) {
                                  notifyErr(err);
                                } finally {
                                  setStripeActionTxId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 font-semibold hover:bg-sky-500/20 cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              <span>Vérifier sur Stripe</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !canApprove}
                              onClick={async () => {
                                setStripeActionTxId(tx.id);
                                try {
                                  const res = await approveAdminStripeTransaction(user, {
                                    txId: tx.id,
                                    adminNote: stripeTxNotes[tx.id] || undefined,
                                  });
                                  applyUpdatedStripeTx(res.tx);
                                  notifyOk(res.message);
                                } catch (err) {
                                  notifyErr(err);
                                } finally {
                                  setStripeActionTxId(null);
                                }
                              }}
                              title={
                                canApprove
                                  ? 'Valider cette transaction'
                                  : 'Cliquez d’abord sur Vérifier sur Stripe (statut payé requis)'
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {tx.stripeMode === 'live'
                                  ? 'Approuver & Exécuter (LIVE)'
                                  : 'Approuver (Simulation TEST)'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setStripeActionTxId(tx.id);
                                try {
                                  const res = await rejectAdminStripeTransaction(user, {
                                    txId: tx.id,
                                    adminNote: stripeTxNotes[tx.id] || undefined,
                                  });
                                  applyUpdatedStripeTx(res.tx);
                                  notifyOk(res.message);
                                } catch (err) {
                                  notifyErr(err);
                                } finally {
                                  setStripeActionTxId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-500 disabled:opacity-40 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Rejeter</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {/* Manual Client Deposits Queue */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Dépôts manuels (MonCash / Natcash / Virement)
            </h2>

          {clientDeposits.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">Aucune demande de dépôt client.</p>
          ) : (
            <>
            {clientDeposits.slice(0, depositsLimit).map((dep) => {
              const isGatewayDeposit =
                dep.kind === 'gateway' || dep.methodId === STRIPE_GATEWAY_METHOD_ID;
              const statusTone =
                dep.status === 'APPROUVE'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : dep.status === 'EN_ATTENTE'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : dep.status === 'CREE'
                  ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : dep.status === 'REMBOURSE'
                  ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30'
                  : dep.status === 'ANNULE' || dep.status === 'EXPIRE'
                  ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30';

              return (
              <div
                key={dep.id}
                className="p-4 rounded-xl bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1 flex-1 min-w-[260px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-zinc-950 dark:text-white">{dep.clientName}</span>
                    <span className="text-zinc-500 font-mono">({dep.clientEmail})</span>
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
                        isGatewayDeposit
                          ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                          : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700'
                      }`}
                    >
                      {isGatewayDeposit ? 'Carte Stripe (Auto)' : 'Dépôt manuel'}
                    </span>
                  </div>
                  <p className="font-mono text-zinc-600 dark:text-zinc-300">
                    {dep.methodName} · Réf: <strong>{dep.paymentRef}</strong>
                    {dep.senderName ? ` · Exp: ${dep.senderName}` : ''}
                  </p>
                  <p className="font-mono text-amber-600 dark:text-amber-400 font-bold">
                    Brut: {formatCurrencyAmount(dep.grossAmount, dep.currency)} → Net crédité:{' '}
                    {formatCurrencyAmount(dep.netCreditAmount, dep.currency)}
                  </p>
                  {isGatewayDeposit && (
                    <div className="pt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {typeof dep.usdReferenceAmount === 'number' && (
                        <span>
                          Réf USD: <strong className="text-zinc-800 dark:text-zinc-200">{dep.usdReferenceAmount.toFixed(2)} USD</strong>
                          {typeof dep.clientFeeUsd === 'number' && dep.clientFeeUsd > 0
                            ? ` (+ frais ${dep.clientFeeUsd.toFixed(2)} USD)`
                            : ''}
                        </span>
                      )}
                      {dep.presentmentAmount != null && dep.presentmentCurrency && (
                        <span>
                          Payé (client): {dep.presentmentAmount} {dep.presentmentCurrency}
                        </span>
                      )}
                      {dep.capturedAmount != null && dep.capturedCurrency && (
                        <span>
                          Capturé: {dep.capturedAmount} {dep.capturedCurrency}
                        </span>
                      )}
                      {dep.stripeFeeUsd != null && (
                        <span>Frais Stripe: {dep.stripeFeeUsd.toFixed(2)} {dep.settlementCurrency || 'USD'}</span>
                      )}
                      {dep.conversionFeeUsd != null && dep.conversionFeeUsd > 0 && (
                        <span>Frais conv.: {dep.conversionFeeUsd.toFixed(2)} {dep.settlementCurrency || 'USD'}</span>
                      )}
                      {dep.merchantNetUsd != null && (
                        <span>Net marchand: {dep.merchantNetUsd.toFixed(2)} {dep.settlementCurrency || 'USD'}</span>
                      )}
                      {dep.exchangeRate != null && (
                        <span>Taux FX Stripe: {dep.exchangeRate}</span>
                      )}
                      {dep.stripeSessionId && <span>Session: {dep.stripeSessionId}</span>}
                      {dep.stripePaymentIntentId && <span>PI: {dep.stripePaymentIntentId}</span>}
                      {dep.stripeChargeId && <span>Charge: {dep.stripeChargeId}</span>}
                      {dep.disputeStatus && (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          Litige: {dep.disputeStatus}
                        </span>
                      )}
                      {dep.failureReason && (
                        <span className="text-rose-600 dark:text-rose-400">{dep.failureReason}</span>
                      )}
                    </div>
                  )}
                  {dep.adminNote && (
                    <p className="text-[11px] text-zinc-500 italic">{dep.adminNote}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isGatewayDeposit && dep.status === 'EN_ATTENTE' ? (
                    <>
                      <input
                        type="text"
                        placeholder="Note admin (optionnel)"
                        value={depositNotes[dep.id] || ''}
                        onChange={(e) =>
                          setDepositNotes((p) => ({ ...p, [dep.id]: e.target.value }))
                        }
                        className="bg-white dark:bg-[#111216] border border-zinc-300 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={processingDepId === dep.id}
                        onClick={async () => {
                          setProcessingDepId(dep.id);
                          try {
                            await approveClientDepositAtomic(dep, depositNotes[dep.id] || '');
                            notifyOk(`Dépôt ${dep.paymentRef} approuvé et crédité.`);
                          } catch (err) {
                            notifyErr(err);
                          } finally {
                            setProcessingDepId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approuver</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingDepId === dep.id}
                        onClick={async () => {
                          setProcessingDepId(dep.id);
                          try {
                            await rejectClientDepositAdmin(dep, depositNotes[dep.id] || '');
                            notifyOk(`Dépôt ${dep.paymentRef} rejeté.`);
                          } catch (err) {
                            notifyErr(err);
                          } finally {
                            setProcessingDepId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Rejeter</span>
                      </button>
                    </>
                  ) : (
                    <div className="flex flex-col items-end gap-1">
                      <span className={`font-mono font-bold px-2.5 py-1 rounded border ${statusTone}`}>
                        {dep.status}
                      </span>
                      {isGatewayDeposit && (
                        <span className="text-[10px] font-mono text-zinc-500">
                          Validation webhook Stripe uniquement
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              );
            })}
            {clientDeposits.length > depositsLimit && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setDepositsLimit((prev) => prev + ADMIN_TABLE_PAGE_SIZE)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
                >
                  Afficher plus ({depositsLimit} / {clientDeposits.length})
                </button>
              </div>
            )}
            </>
          )}
          </div>
        </div>
      )}

      {/* SUB-TAB: CLIENT ORDERS & REFUNDS */}
      {subTab === 'orders' && (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
          {clientOrders.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">Aucune commande boutique client.</p>
          ) : (
            <>
            {clientOrders.slice(0, ordersLimit).map((ord) => {
              const catLabel = resolveReceiptCategoryLabel({
                category: ord.category,
                catalogItemId: ord.catalogItemId,
                brand: ord.brand,
                productName: ord.productName,
                catalog: publicCatalog,
              });
              const staleMinutes = staleOrderAgeById.get(ord.id);
              return (
              <div
                key={ord.id}
                className={`p-4 rounded-xl bg-zinc-50 dark:bg-[#09090B] border flex flex-wrap items-center justify-between gap-4 text-xs ${
                  staleMinutes
                    ? 'border-rose-500/50'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-mono font-bold text-amber-600 dark:text-amber-400">
                    <span>
                      {ord.receiptNumber} · {ord.fulfillmentStatus} · {ord.paymentStatus}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-200 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                      {catLabel}
                    </span>
                    {staleMinutes && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                        Non livrée ({staleMinutes} min)
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-zinc-950 dark:text-white">
                    {ord.productName} × {ord.quantity} —{' '}
                    {formatCurrencyAmount(ord.totalAmount, ord.saleCurrency)}
                  </div>
                  <div className="text-zinc-500">
                    {ord.clientName} ({ord.clientEmail})
                  </div>
                  {ord.refundStatus === 'DEMANDE' && (
                    <p className="text-rose-600 dark:text-rose-300 font-semibold">
                      Remboursement demandé : {ord.refundReason}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedClientOrderReceipt(ord)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 hover:bg-amber-400 font-semibold cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Reçu</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFulfillOrderTarget(ord);
                      setManualFulfillStatus(ord.fulfillmentStatus);
                      setManualCodeInput(ord.giftCardCode);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 font-semibold cursor-pointer"
                  >
                    Livrer / Code manuel
                  </button>

                  {ord.refundStatus === 'DEMANDE' && ord.paymentStatus === 'PAYE' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await approveClientRefundAtomic(ord);
                            notifyOk(`Commande ${ord.receiptNumber} remboursée.`);
                          } catch (err) {
                            notifyErr(err);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                      >
                        Approuver remboursement
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await rejectClientRefundAtomic(ord);
                            notifyOk('Demande de remboursement refusée.');
                          } catch (err) {
                            notifyErr(err);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                </div>
              </div>
              );
            })}
            {clientOrders.length > ordersLimit && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setOrdersLimit((prev) => prev + ADMIN_TABLE_PAGE_SIZE)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
                >
                  Afficher plus ({ordersLimit} / {clientOrders.length})
                </button>
              </div>
            )}
            </>
          )}
        </div>
      )}

      {/* SUB-TAB: PROMO CODES */}
      {subTab === 'promos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleCreatePromo(e)}
            className="lg:col-span-5 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Créer un code promo
            </h2>
            <input
              type="text"
              required
              placeholder="CODE (ex: ETOPUP10)"
              value={promoCodeInput}
              onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono uppercase"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={promoType}
                onChange={(e) => setPromoType(e.target.value as 'percent' | 'fixed')}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              >
                <option value="percent">% Pourcentage</option>
                <option value="fixed">Montant fixe</option>
              </select>
              <input
                type="number"
                step="any"
                required
                value={promoValue}
                onChange={(e) => setPromoValue(e.target.value)}
                placeholder="Valeur"
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <select
                value={promoCurrency}
                onChange={(e) => setPromoCurrency(e.target.value as 'ALL' | WalletCurrency)}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              >
                <option value="ALL">ALL</option>
                <option value="USD">USD</option>
                <option value="DOP">DOP</option>
                <option value="HTG">HTG</option>
              </select>
              <input
                type="number"
                value={promoMaxUses}
                onChange={(e) => setPromoMaxUses(e.target.value)}
                placeholder="Max utilisations"
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={promoMinOrder}
                onChange={(e) => setPromoMinOrder(e.target.value)}
                placeholder="Min commande"
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <input
                type="date"
                value={promoExpires}
                onChange={(e) => setPromoExpires(e.target.value)}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
            >
              Enregistrer code promo
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-2.5 text-xs">
            {promoCodes.map((pc) => (
              <div
                key={pc.id}
                className="p-3 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3"
              >
                <div>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {pc.code}
                  </span>
                  <p className="text-[11px] text-zinc-500 font-mono">
                    {pc.discountValue} {pc.discountType === 'percent' ? '%' : pc.currency} · {pc.usedCount}/{pc.maxUses}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await savePromoCodeAdmin({ ...pc, active: !pc.active });
                      notifyOk(`Code promo ${pc.code} ${pc.active ? 'désactivé' : 'activé'}.`);
                    } catch (err) {
                      notifyErr(err);
                    }
                  }}
                  className={`px-3 py-1 rounded font-mono font-bold cursor-pointer ${
                    pc.active ? 'bg-emerald-500/15 text-emerald-600' : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                  }`}
                >
                  {pc.active ? 'ACTIF' : 'INACTIF'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB: CLIENTS & DELETION REQUESTS */}
      {subTab === 'clients' && (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3 text-xs">
          {clients.slice(0, clientsLimit).map((cl) => (
            <div
              key={cl.uid}
              className="p-3.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <div className="font-bold text-zinc-950 dark:text-white">
                  {cl.displayName} · <span className="font-mono text-zinc-500">{cl.email}</span>
                </div>
                <div className="font-mono text-[11px] text-zinc-500">
                  Fidélité: {cl.loyaltyPointsUsd} USD · {cl.loyaltyPointsDop} DOP · {cl.loyaltyPointsHtg} HTG pts · Code: {cl.referralCode} · Statut: {cl.accountStatus}
                </div>
                {cl.deletionReason && (
                  <p className="text-rose-500 font-semibold mt-1">
                    Demande suppression : {cl.deletionReason}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  const next = cl.accountStatus === 'SUSPENDU' ? 'ACTIF' : 'SUSPENDU';
                  try {
                    await updateClientAccountStatusAdmin(cl.uid, next);
                    notifyOk(`Statut client mis à jour : ${next}`);
                  } catch (err) {
                    notifyErr(err);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-800 font-semibold cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{cl.accountStatus === 'SUSPENDU' ? 'Réactiver' : 'Suspendre'}</span>
              </button>
            </div>
          ))}
          {clients.length > clientsLimit && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setClientsLimit((prev) => prev + ADMIN_TABLE_PAGE_SIZE)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
              >
                Afficher plus ({clientsLimit} / {clients.length})
              </button>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB: STORE SETTINGS & DEPOSIT METHODS */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          {fsMetrics && quotaHealth && (
            <div
              data-testid="admin-firestore-monitor"
              className="lg:col-span-12 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-amber-500" />
                    <span>Surveillance Consommation Firestore & Cache</span>
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Suivi des lectures, écritures, hits cache IndexedDB, listeners actifs et alertes quota ({fsMetrics.dateKey}).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetFirestoreMetrics(false);
                      notifyOk('Compteurs de session réinitialisés.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 font-semibold cursor-pointer"
                  >
                    Réinitialiser session
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetFirestoreMetrics(true);
                      notifyOk('Compteurs journaliers et session réinitialisés.');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-rose-500 text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                  >
                    Réinitialiser jour
                  </button>
                </div>
              </div>

              {quotaHealth.level !== 'ok' && (
                <div
                  role="alert"
                  className={`px-3.5 py-2.5 rounded-lg border flex items-center gap-2 font-medium ${
                    quotaHealth.level === 'exceeded' || quotaHealth.level === 'critical'
                      ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
                      : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {quotaHealth.level === 'exceeded'
                      ? 'Alerte critique : quota quotidien Firestore atteint ou dépassé. Le cache IndexedDB maintient la boutique.'
                      : quotaHealth.level === 'critical'
                      ? `Consommation élevée (${quotaHealth.percentUsed}% du quota gratuit). Évitez les resynchronisations manuelles répétées.`
                      : `Attention : ${quotaHealth.percentUsed}% du quota quotidien gratuit de 50 000 lectures utilisé.`}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] uppercase text-zinc-500">
                    <span>Lectures (Jour / 50 000)</span>
                    <span className="font-mono font-bold text-zinc-700 dark:text-zinc-300">
                      {quotaHealth.percentUsed}%
                    </span>
                  </div>
                  <div className="font-mono text-base font-bold text-zinc-950 dark:text-white">
                    {quotaHealth.dailyReads.toLocaleString('fr-FR')}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        quotaHealth.level === 'exceeded' || quotaHealth.level === 'critical'
                          ? 'bg-rose-500'
                          : quotaHealth.level === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, quotaHealth.percentUsed)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Session : {fsMetrics.sessionReads.toLocaleString('fr-FR')} · Reste : {quotaHealth.remainingReads.toLocaleString('fr-FR')}
                  </div>
                </div>

                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 space-y-1.5">
                  <div className="text-[10px] uppercase text-zinc-500">Écritures & Suppressions</div>
                  <div className="font-mono text-base font-bold text-zinc-950 dark:text-white">
                    {fsMetrics.dailyWrites.toLocaleString('fr-FR')} / jour
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Session : {fsMetrics.sessionWrites} écrit. · {fsMetrics.sessionDeletes} supp.
                  </div>
                </div>

                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 space-y-1.5">
                  <div className="text-[10px] uppercase text-zinc-500">Efficacité Cache IDB</div>
                  <div className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {quotaHealth.cacheEfficiencyPercent}%
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Économisé : {fsMetrics.dailyCacheSavedReads.toLocaleString('fr-FR')} lect. ({fsMetrics.sessionCacheHits} hits / {fsMetrics.sessionCacheMisses} miss)
                  </div>
                </div>

                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 space-y-1.5">
                  <div className="text-[10px] uppercase text-zinc-500">Listeners & Erreurs</div>
                  <div className="font-mono text-base font-bold text-zinc-950 dark:text-white">
                    {fsMetrics.activeListeners.length} listener(s)
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Erreurs session : {fsMetrics.sessionErrors} (quota : {fsMetrics.sessionQuotaErrors})
                  </div>
                </div>
              </div>

              {fsMetrics.activeListeners.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-zinc-500 mr-1">Abonnements actifs :</span>
                  {fsMetrics.activeListeners.map((name, idx) => (
                    <span
                      key={`${name}-${idx}`}
                      className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="space-y-2">
                  <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Consommation par collection (session)
                  </h3>
                  {Object.keys(fsMetrics.byCollection).length === 0 ? (
                    <p className="text-[11px] text-zinc-500">Aucune opération enregistrée dans cette session.</p>
                  ) : (
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {Object.entries(fsMetrics.byCollection)
                        .sort(([, a], [, b]) => b.reads + b.writes - (a.reads + a.writes))
                        .slice(0, 8)
                        .map(([colName, m]) => (
                          <div
                            key={colName}
                            className="px-3 py-2 bg-zinc-50/70 dark:bg-[#09090B] flex items-center justify-between gap-2 font-mono text-[11px]"
                          >
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                              {colName}
                            </span>
                            <span className="text-zinc-600 dark:text-zinc-400 shrink-0">
                              {m.reads}L · {m.writes}E · {m.cacheSavedReads} cache · {m.errors} err
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Opérations les plus coûteuses (session)
                  </h3>
                  {Object.keys(fsMetrics.byOperation).length === 0 ? (
                    <p className="text-[11px] text-zinc-500">Aucune opération enregistrée dans cette session.</p>
                  ) : (
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {Object.values(fsMetrics.byOperation)
                        .sort((a, b) => b.reads + b.writes - (a.reads + a.writes))
                        .slice(0, 8)
                        .map((op) => (
                          <div
                            key={`${op.operation}::${op.collection}`}
                            className="px-3 py-2 bg-zinc-50/70 dark:bg-[#09090B] flex items-center justify-between gap-2 font-mono text-[11px]"
                          >
                            <span className="truncate text-zinc-900 dark:text-zinc-100">
                              {op.operation} <span className="text-zinc-500">({op.collection})</span>
                            </span>
                            <span className="text-zinc-600 dark:text-zinc-400 shrink-0">
                              {op.reads}L · {op.cacheHits} hits · {op.errors} err
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="lg:col-span-6 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Paramètres Généraux Boutique
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">WhatsApp Support</label>
                <input
                  type="text"
                  placeholder="+509XXXXXXXX"
                  value={settingsDraft.whatsappNumber}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({ ...s, whatsappNumber: e.target.value }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email Support</label>
                <input
                  type="email"
                  value={settingsDraft.supportEmail}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({ ...s, supportEmail: e.target.value }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Taux DOP / 1 USD</label>
                <input
                  type="number"
                  step="any"
                  value={settingsDraft.dopPerUsd}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({ ...s, dopPerUsd: Number(e.target.value) || 68 }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Taux HTG / 1 USD</label>
                <input
                  type="number"
                  step="any"
                  value={settingsDraft.htgPerUsd}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({ ...s, htgPerUsd: Number(e.target.value) || 148.99 }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Cashback Fidélité (% par devise)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="10"
                  value={settingsDraft.loyaltyCashbackPercent}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({
                      ...s,
                      loyaltyCashbackPercent: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Bonus Parrainage (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={settingsDraft.referralBonusUsd}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({
                      ...s,
                      referralBonusUsd: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Commande min. Parrainage (&gt; USD)</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="1000"
                  value={settingsDraft.referralMinOrderUsd}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({
                      ...s,
                      referralMinOrderUsd: Math.max(0, Math.min(1000, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Délai Parrainage (jours)</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="365"
                  value={settingsDraft.referralWindowDays}
                  onChange={(e) =>
                    updateSettingsDraft((s) => ({
                      ...s,
                      referralWindowDays: Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 7))),
                    }))
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsDraft.autoFulfillHexz}
                onChange={(e) =>
                  updateSettingsDraft((s) => ({ ...s, autoFulfillHexz: e.target.checked }))
                }
              />
              <span>Livraison automatique HEXZ activée</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsDraft.promoBannerActive}
                onChange={(e) =>
                  updateSettingsDraft((s) => ({ ...s, promoBannerActive: e.target.checked }))
                }
              />
              <span>Afficher bannière promo accueil</span>
            </label>

            <input
              type="text"
              placeholder="Bannière FR"
              value={settingsDraft.promoBannerFr}
              onChange={(e) => updateSettingsDraft((s) => ({ ...s, promoBannerFr: e.target.value }))}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
            />
            <input
              type="text"
              placeholder="Banner ES"
              value={settingsDraft.promoBannerEs}
              onChange={(e) => updateSettingsDraft((s) => ({ ...s, promoBannerEs: e.target.value }))}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
            />

            <button
              type="button"
              disabled={savingSettings}
              onClick={async () => {
                setSavingSettings(true);
                try {
                  await persistSettings();
                  notifyOk('Paramètres boutique enregistrés.');
                } catch (err) {
                  notifyErr(err);
                } finally {
                  setSavingSettings(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Enregistrer paramètres</span>
            </button>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Comptes & Méthodes de Dépôt Client
            </h2>
            {depositMethods.map((m) => (
              <div
                key={m.id}
                className="p-3.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {m.nameFr} ({m.currency})
                  </span>
                  {m.kind === 'gateway' ? (
                    <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">
                      Passerelle Stripe (configurée ci-dessous)
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={savingMethodId !== null || methodAccountDrafts[m.id] !== undefined}
                      onClick={async () => {
                        setSavingMethodId(m.id);
                        try {
                          await saveDepositMethodAdmin(m,{active:!m.active});
                          await onStorefrontMutated?.();
                          notifyOk(
                            `Méthode ${m.nameFr} ${!m.active ? 'activée' : 'désactivée'}.`
                          );
                        } catch (err) {
                          notifyErr(err);
                          if(err instanceof MethodConflict){
                            clearMethodDraft(m.id);
                            try{await onStorefrontMutated?.();}catch(refreshError){notifyErr(refreshError);}
                          }
                        } finally {
                          setSavingMethodId(null);
                        }
                      }}
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold cursor-pointer ${
                        m.active
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 border-zinc-300 dark:border-zinc-700'
                      }`}
                    >
                      {m.active ? 'ACTIF' : 'INACTIF'}
                    </button>
                  )}
                </div>
                {m.kind === 'manual' && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      disabled={savingMethodId !== null}
                      value={methodAccountDrafts[m.id]?.value ?? m.accountValue}
                      onChange={(e) => {
                        const value=e.currentTarget.value;
                        if(value===m.accountValue)clearMethodDraft(m.id);
                        else setMethodAccountDrafts(prev=>({
                          ...prev,[m.id]:{base:prev[m.id]?.base??m,value}
                        }));
                      }}
                      placeholder="Numéro MonCash / NatCash / IBAN..."
                      aria-label={`Compte ${m.nameFr}`}
                      className="flex-1 bg-white dark:bg-[#111216] border border-zinc-300 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 font-mono"
                    />
                    <button
                      type="button"
                      disabled={savingMethodId !== null}
                      onClick={async () => {
                        const draft=methodAccountDrafts[m.id];
                        setSavingMethodId(m.id);
                        try {
                          await saveDepositMethodAdmin(draft?.base??m,{accountValue:draft?.value??m.accountValue});
                          clearMethodDraft(m.id);
                          await onStorefrontMutated?.();
                          notifyOk(`Compte ${m.nameFr} enregistré.`);
                        } catch (err) {
                          notifyErr(err);
                          if(err instanceof MethodConflict){
                            clearMethodDraft(m.id);
                            try{await onStorefrontMutated?.();}catch(refreshError){notifyErr(refreshError);}
                          }
                        } finally {
                          setSavingMethodId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Sauver
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Stripe Checkout Gateway Admin Config Panel */}
          <div className="lg:col-span-12 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                    Passerelle Stripe Checkout (Carte & USDC) — Mode{' '}
                    {stripeOverview?.status.mode === 'live' ? 'LIVE' : 'TEST'}
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    Configuration stockée dans <code className="font-mono">paymentConfig/stripe</code> et indexée publiquement sans clé secrète. Validation administrative manuelle requise.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {stripeOverview && (
                  <span
                    className={`px-2.5 py-1 rounded border font-mono text-[11px] font-bold ${
                      stripeOverview.status.available
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {stripeOverview.status.available
                      ? `ACTIF (${stripeOverview.status.mode.toUpperCase()})`
                      : `INACTIF (${stripeOverview.status.mode.toUpperCase()})`}
                  </span>
                )}
                <button
                  type="button"
                  disabled={stripeLoading}
                  onClick={() => void loadStripeOverview(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:border-amber-500 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${stripeLoading ? 'animate-spin' : ''}`} />
                  <span>Actualiser</span>
                </button>
              </div>
            </div>

            {stripeLoadError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {stripeLoadError}
              </div>
            )}

            {stripeOverview && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono text-[11px]">
                <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-zinc-500">STRIPE_MODE</span>
                  <span className={stripeOverview.modeValid ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-500 font-bold'}>
                    {stripeOverview.status.mode.toUpperCase()} {stripeOverview.modeValid ? 'OK' : 'INVALIDE'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-zinc-500">Clé secrète</span>
                  <span className={stripeOverview.secretConfigured ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-amber-600 dark:text-amber-400 font-bold'}>
                    {stripeOverview.secretConfigured ? 'CONFIGURÉE' : 'MANQUANTE'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-zinc-500">Clé publique</span>
                  <span className={stripeOverview.publishableKeyConfigured ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-zinc-500 font-bold'}>
                    {stripeOverview.publishableKeyConfigured ? 'CONFIGURÉE' : 'OPTIONNELLE'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                  <span className="text-zinc-500">Validation Admin REST</span>
                  <span className={stripeOverview.status.adminFirestoreReady ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-500 font-bold'}>
                    {stripeOverview.status.adminFirestoreReady ? 'PRÊT (Starter Tier)' : 'INDISPONIBLE'}
                  </span>
                </div>
              </div>
            )}

            {stripeOverview &&
              (!stripeOverview.status.adminFirestoreReady ||
                !stripeOverview.secretConfigured ||
                !stripeOverview.modeValid) && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Prérequis serveur Stripe à compléter</span>
                  </div>
                  {stripeOverview.adminFirestoreError && (
                    <p className="text-[11px]">{stripeOverview.adminFirestoreError}</p>
                  )}
                  {stripeOverview.modeError && (
                    <p className="text-[11px]">{stripeOverview.modeError}</p>
                  )}
                </div>
              )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-fee-percent">
                  Frais Carte (%)
                </label>
                <input
                  id="stripe-fee-percent"
                  type="number"
                  step="0.01"
                  min="0"
                  max="25"
                  value={stripeConfigDraft.feePercent}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      feePercent: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-fee-fixed">
                  Frais fixe Carte (USD)
                </label>
                <input
                  id="stripe-fee-fixed"
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={stripeConfigDraft.feeFixedUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      feeFixedUsd: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-crypto-fee-percent">
                  Frais USDC (%)
                </label>
                <input
                  id="stripe-crypto-fee-percent"
                  type="number"
                  step="0.01"
                  min="0"
                  max="25"
                  value={stripeConfigDraft.cryptoFeePercent}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      cryptoFeePercent: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-crypto-fee-fixed">
                  Frais fixe USDC (USD)
                </label>
                <input
                  id="stripe-crypto-fee-fixed"
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={stripeConfigDraft.cryptoFeeFixedUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      cryptoFeeFixedUsd: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-min-usd">
                  Min USD
                </label>
                <input
                  id="stripe-min-usd"
                  type="number"
                  step="0.5"
                  min="1"
                  max="10000"
                  value={stripeConfigDraft.minUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      minUsd: Math.max(1, Number(e.target.value) || 5),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-max-usd">
                  Max USD
                </label>
                <input
                  id="stripe-max-usd"
                  type="number"
                  step="1"
                  min="1"
                  max="50000"
                  value={stripeConfigDraft.maxUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      maxUsd: Math.max(1, Number(e.target.value) || 1000),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-min-fee">
                  Frais min (USD)
                </label>
                <input
                  id="stripe-min-fee"
                  type="number"
                  step="0.01"
                  min="0"
                  max="500"
                  value={stripeConfigDraft.minFeeUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      minFeeUsd: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1" htmlFor="stripe-max-fee">
                  Frais max (USD)
                </label>
                <input
                  id="stripe-max-fee"
                  type="number"
                  step="1"
                  min="0"
                  max="5000"
                  value={stripeConfigDraft.maxFeeUsd}
                  onChange={(e) => {
                    setStripeConfigDirty(true);
                    setStripeConfigDraft((p) => ({
                      ...p,
                      maxFeeUsd: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripeConfigDraft.active}
                    disabled
                  />
                  <span className="font-semibold">Stripe Checkout · activation verrouillée avant validation</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripeConfigDraft.enableCryptoUsdc}
                    onChange={(e) => {
                      setStripeConfigDirty(true);
                      setStripeConfigDraft((p) => ({
                        ...p,
                        enableCryptoUsdc: e.target.checked,
                      }));
                    }}
                  />
                  <span className="font-semibold">Activer USDC / Crypto dans Stripe Checkout</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripeConfigDraft.adaptivePricingEnabled}
                    onChange={(e) => {
                      setStripeConfigDirty(true);
                      setStripeConfigDraft((p) => ({
                        ...p,
                        adaptivePricingEnabled: e.target.checked,
                      }));
                    }}
                  />
                  <span>Adaptive Pricing (devises locales)</span>
                </label>
              </div>

              <button
                type="button"
                disabled={savingStripeConfig}
                onClick={async () => {
                  setSavingStripeConfig(true);
                  try {
                    const saved = await saveAdminStripeConfig(user, stripeConfigDraft);
                    setStripeConfigDraft(saved);
                    setStripeConfigDirty(false);
                    await loadStripeOverview(true);
                    await onStorefrontMutated?.();
                    notifyOk('Configuration passerelle Stripe enregistrée dans paymentConfig/stripe.');
                  } catch (err) {
                    notifyErr(err);
                  } finally {
                    setSavingStripeConfig(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingStripeConfig ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Enregistrer configuration Stripe</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Catalog Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form
            onSubmit={(e) => void handleSaveCatalogEdit(e)}
            className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-6 space-y-3 text-xs my-8"
          >
            <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Éditer produit boutique
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Marque"
                value={editingItem.brand}
                onChange={(e) => setEditingItem({ ...editingItem, brand: e.target.value })}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              />
              <input
                required
                placeholder="Nom du produit"
                value={editingItem.productName}
                onChange={(e) => setEditingItem({ ...editingItem, productName: e.target.value })}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              />
              <select
                value={editingItem.category}
                onChange={(e) => {
                  const nextCat = e.target.value as ActiveCatalogCategory;
                  setEditingItem({
                    ...editingItem,
                    category: nextCat,
                    hexzSection:
                      nextCat === 'gift_cards'
                        ? 'gift_card'
                        : editingItem.hexzSection === 'gift_card'
                        ? 'recharge'
                        : editingItem.hexzSection,
                  });
                }}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              >
                <option value="gift_cards">GIFT CARDS</option>
                <option value="topup_game">TOPUP GAME</option>
              </select>
              <input
                required
                placeholder="Région"
                value={editingItem.region}
                onChange={(e) => setEditingItem({ ...editingItem, region: e.target.value })}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              />
              <input
                placeholder="Devise faciale (ex: USD, EUR)"
                value={editingItem.faceCurrency}
                onChange={(e) =>
                  setEditingItem({ ...editingItem, faceCurrency: e.target.value.toUpperCase() })
                }
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <input
                placeholder="URL Logo (optionnel)"
                value={editingItem.logoUrl}
                onChange={(e) => setEditingItem({ ...editingItem, logoUrl: e.target.value })}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              />
              <input
                type="number"
                step="any"
                placeholder="Prix USD"
                value={editingItem.priceUsd}
                onChange={(e) =>
                  setEditingItem({
                    ...editingItem,
                    priceUsd: Number(e.target.value) || 0,
                    customPriceOverride: true,
                  })
                }
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <input
                type="number"
                step="any"
                placeholder="Prix DOP"
                value={editingItem.priceDop}
                onChange={(e) =>
                  setEditingItem({
                    ...editingItem,
                    priceDop: Number(e.target.value) || 0,
                    customPriceOverride: true,
                  })
                }
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <input
                type="number"
                step="any"
                placeholder="Prix HTG"
                value={editingItem.priceHtg}
                onChange={(e) =>
                  setEditingItem({
                    ...editingItem,
                    priceHtg: Number(e.target.value) || 0,
                    customPriceOverride: true,
                  })
                }
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
              />
              <input
                placeholder="Emoji"
                value={editingItem.badgeEmoji}
                onChange={(e) => setEditingItem({ ...editingItem, badgeEmoji: e.target.value })}
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editingItem.published}
                  onChange={(e) => setEditingItem({ ...editingItem, published: e.target.checked })}
                />
                Publié
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editingItem.inStock}
                  onChange={(e) => setEditingItem({ ...editingItem, inStock: e.target.checked })}
                />
                En stock
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editingItem.isPopular}
                  onChange={(e) => setEditingItem({ ...editingItem, isPopular: e.target.checked })}
                />
                Populaire
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editingItem.isPromo}
                  onChange={(e) => setEditingItem({ ...editingItem, isPromo: e.target.checked })}
                />
                En promo
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editingItem.customPriceOverride}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, customPriceOverride: e.target.checked })
                  }
                />
                Prix manuel (protégé du recalcul)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 rounded-lg text-zinc-500 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Fulfill Modal */}
      {fulfillOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Livraison manuelle · {fulfillOrderTarget.receiptNumber}
            </h3>
            <select
              value={manualFulfillStatus}
              onChange={(e) =>
                setManualFulfillStatus(e.target.value as ClientOrder['fulfillmentStatus'])
              }
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2"
            >
              <option value="EN_ATTENTE">EN_ATTENTE</option>
              <option value="EN_COURS">EN_COURS</option>
              <option value="LIVRE">LIVRE</option>
              <option value="ECHEC">ECHEC</option>
            </select>
            <input
              type="text"
              placeholder="Code / PIN à livrer au client"
              value={manualCodeInput}
              onChange={(e) => setManualCodeInput(e.target.value)}
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFulfillOrderTarget(null)}
                className="px-4 py-2 rounded-lg text-zinc-500 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await updateClientOrderManualFulfillAdmin({
                      order: fulfillOrderTarget,
                      fulfillmentStatus: manualFulfillStatus,
                      giftCardCode: manualCodeInput,
                    });
                    setFulfillOrderTarget(null);
                    notifyOk('Livraison manuelle enregistrée et client notifié.');
                  } catch (err) {
                    notifyErr(err);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold cursor-pointer"
              >
                Enregistrer & Notifier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Order Receipt Viewer Modal */}
      {selectedClientOrderReceipt && (() => {
        const receiptData = buildClientOrderReceiptData(selectedClientOrderReceipt, publicCatalog);
        const fulfillmentTone =
          selectedClientOrderReceipt.fulfillmentStatus === 'LIVRE'
            ? ('emerald' as const)
            : selectedClientOrderReceipt.fulfillmentStatus === 'ECHEC'
            ? ('rose' as const)
            : ('amber' as const);
        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={`Reçu client ${selectedClientOrderReceipt.receiptNumber}`}
          >
            <div className="bg-[#0D0E12] border border-zinc-800 rounded-2xl max-w-lg w-full p-4 sm:p-5 space-y-3 shadow-2xl my-auto">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3 no-print">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-bold text-amber-400 truncate">
                    Reçu électronique : {receiptData.categoryLabel}
                  </p>
                  <h3 className="font-mono text-sm font-bold text-white truncate">
                    {selectedClientOrderReceipt.receiptNumber} · {selectedClientOrderReceipt.clientName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedClientOrderReceipt(null)}
                  aria-label="Fermer le reçu client"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <ReceiptPreview
                form={receiptData.form}
                categoryLabelOverride={receiptData.categoryLabel}
                catalogRef={publicCatalog}
                dateIso={receiptData.dateIso}
                discountAmount={receiptData.discountAmount}
                promoCode={receiptData.promoCode}
                paymentMethodLabel="Portefeuille E-TOPUP (SOLDE)"
                fulfillmentBadge={{
                  label: selectedClientOrderReceipt.fulfillmentStatus,
                  tone: fulfillmentTone,
                }}
                hideSaveButton
                hideWalletAction
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
};
