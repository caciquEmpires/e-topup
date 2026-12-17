import { checkoutPromoCode, readCheckoutPromo } from '../utils/checkoutPromo.ts';
import { assertManualDepositQuote, assertManualFulfillmentReview, assertRefundReview, creditBalance, refundBalance, sameManualDeposit } from '../utils/financialReview';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  documentId,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreQuotaError, OperationType } from '../firebase';
import {
  buildFallbackPublicCatalog,
  DEFAULT_DEPOSIT_METHODS,
  DEFAULT_STORE_SETTINGS,
  derivePlatformsFromCatalogItems,
} from '../data/clientDefaults';
import {
  computeLoyaltyConversionCredit,
  computeLoyaltyPointsEarned,
  computeRetailPricesFromUsdCost,
  evaluateReferralBonusEligibility,
  referralOwner,
  validReferralCode,
  generateReferralCode,
  getClientLoyaltyPointsByCurrency,
  getDeviceSessionMetadata,
  MIN_LOYALTY_REDEEM_POINTS,
  parsePricingRegionRulesJson,
  parseTargetSchemaJson,
  roundForCurrency,
  serializePricingRegionRules,
  serializeTargetSchema,
  readActiveCurrencies,
  WALLET_CURRENCIES,
} from '../utils/clientMath';
import {
  buildHexzCatalogDiffPlan,
  buildPlatformBucketKey,
  type HexzCatalogProduct,
  type HexzOrderDetail,
  type HexzPlayerValidationResult,
} from '../utils/hexzApi';
import { normalizePublicCatalogItem } from '../utils/catalogNormalization';
import { matchesStoredTarget, TargetError, validateTarget } from '../utils/checkoutTarget';
import { normalizeServiceCategoryId } from '../utils/receiptCategory';
import {
  clearAllStorefrontIdbCaches,
  isStorefrontCacheEntryFresh,
  readAdminHexzIdbCache,
  readDepositMethodsIdbCache,
  readHomeShowcaseIdbCache,
  readPlatformOffersIdbCache,
  readPublicPlatformsIdbCache,
  readStorefrontIdbCache,
  writeAdminHexzIdbCache,
  writeDepositMethodsIdbCache,
  writeHomeShowcaseIdbCache,
  writePlatformOffersIdbCache,
  writePublicPlatformsIdbCache,
  writeStorefrontIdbCache,
} from '../utils/storefrontCacheDb';
import { HOME_SHOWCASE_LIMIT, mergeCatalogItems } from '../utils/listenerPlan';
import {
  CheckoutValidationError,
  buildDeterministicOrderId,
  generateCheckoutIdempotencyKey,
  selectPublishedPlatformsForIndex,
  validateServerOrderTransactionInputs,
} from '../utils/checkoutSecurity';
import {
  recordFirestoreCacheHit,
  recordFirestoreCacheMiss,
  recordFirestoreError,
  recordFirestoreRead,
  recordFirestoreWrite,
  registerActiveFirestoreListener,
} from '../utils/firestoreMetrics';
import type {
  AdminHexzItem,
  AppLanguage,
  AppTheme,
  ClientDeposit,
  ClientDepositStatus,
  ClientLedgerEntry,
  ClientNotification,
  ClientOrder,
  ClientProfile,
  ClientSession,
  ClientWallet,
  DepositMethod,
  OtpSecurityStatus,
  PromoCode,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
  StripeAdminOverview,
  StripePaymentConfig,
  StripePublicStatus,
  WalletCurrency,
} from '../types/client';
import {
  assertManualDepositPendingForTransition,
  STRIPE_GATEWAY_METHOD_ID,
} from '../utils/stripeTopup';

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

function clamp(val: string | null | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export function invalidateStorefrontCache(): void {
  cachedAdminHexzItems = null;
  void clearAllStorefrontIdbCaches();
}

async function touchStoreSettingsUpdatedAtAdmin(): Promise<void> {
  try {
    await updateDoc(doc(db, 'storeSettings', 'public'), {
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrite('storeSettings', 1, 'touchStoreSettingsUpdatedAtAdmin');
  } catch {
    // Best effort: ignore if storeSettings/public hasn't been created yet
  }
}

function mapDepositMethodDoc(id: string, d: Record<string, unknown>): DepositMethod {
  return {
    id,
    code: String(d.code ?? id),
    nameFr: String(d.nameFr ?? ''),
    nameEs: String(d.nameEs ?? ''),
    kind: d.kind === 'gateway' ? 'gateway' : 'manual',
    currency: (WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
      ? d.currency
      : 'HTG') as WalletCurrency,
    minAmount: Number(d.minAmount ?? 0),
    maxAmount: Number(d.maxAmount ?? 100000),
    feePercent: Number(d.feePercent ?? 0),
    feeFixed: Number(d.feeFixed ?? 0),
    instructionsFr: String(d.instructionsFr ?? ''),
    instructionsEs: String(d.instructionsEs ?? ''),
    accountLabel: String(d.accountLabel ?? ''),
    accountValue: String(d.accountValue ?? ''),
    active: Boolean(d.active),
    isConfigured: Boolean(d.isConfigured),
    visibleInClient: d.visibleInClient !== false,
    sortOrder: Number(d.sortOrder ?? 0),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

function mapPublicCatalogDoc(id: string, d: Record<string, unknown>): PublicCatalogItem {
  return normalizePublicCatalogItem({
    id,
    category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
    brand: String(d.brand ?? ''),
    productName: String(d.productName ?? ''),
    badgeEmoji: String(d.badgeEmoji ?? '🎁'),
    logoUrl: String(d.logoUrl ?? ''),
    faceValue: typeof d.faceValue === 'number' ? d.faceValue : null,
    currency: String(d.currency ?? 'USD'),
    faceCurrency: String(d.faceCurrency ?? d.currency ?? 'USD'),
    region: String(d.region ?? 'US'),
    hexzProductId: String(d.hexzProductId ?? ''),
    hexzFamilyId: String(d.hexzFamilyId ?? ''),
    hexzSection: String(d.hexzSection ?? 'gift_card'),
    hexzType: String(d.hexzType ?? d.hexzSection ?? 'gift_card'),
    priceUsd: Number(d.priceUsd ?? 0),
    priceDop: Number(d.priceDop ?? 0),
    priceHtg: Number(d.priceHtg ?? 0),
    promoPriceUsd: typeof d.promoPriceUsd === 'number' ? d.promoPriceUsd : null,
    promoPriceDop: typeof d.promoPriceDop === 'number' ? d.promoPriceDop : null,
    promoPriceHtg: typeof d.promoPriceHtg === 'number' ? d.promoPriceHtg : null,
    isPromo: Boolean(d.isPromo),
    isPopular: Boolean(d.isPopular),
    isNew: Boolean(d.isNew),
    inStock: d.inStock !== false,
    availableStock: typeof d.availableStock === 'number' ? d.availableStock : null,
    published: d.published !== false,
    customPriceOverride: Boolean(d.customPriceOverride),
    hexzRemoved: Boolean(d.hexzRemoved),
    requiresTarget: Boolean(d.requiresTarget),
    targetFields: Array.isArray(d.targetFields)
      ? d.targetFields.filter((x): x is string => typeof x === 'string')
      : [],
    targetSchema: parseTargetSchemaJson(d.targetSchemaJson),
    targetFieldLabelFr: String(d.targetFieldLabelFr ?? ''),
    targetFieldLabelEs: String(d.targetFieldLabelEs ?? ''),
    acceptsGiftMessage: Boolean(d.acceptsGiftMessage),
    descriptionFr: String(d.descriptionFr ?? ''),
    descriptionEs: String(d.descriptionEs ?? ''),
    instructionsFr: String(d.instructionsFr ?? ''),
    instructionsEs: String(d.instructionsEs ?? ''),
    minQuantity: typeof d.minQuantity === 'number' ? d.minQuantity : 1,
    maxQuantity: typeof d.maxQuantity === 'number' ? d.maxQuantity : 10,
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  });
}

function mapPublicPlatformDoc(id: string, d: Record<string, unknown>): PublicPlatform {
  return {
    id,
    category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
    familyId: String(d.familyId ?? ''),
    brand: String(d.brand ?? ''),
    logoUrl: String(d.logoUrl ?? ''),
    badgeEmoji: String(d.badgeEmoji ?? (d.category === 'topup_game' ? '🎮' : '🎁')),
    regions: Array.isArray(d.regions)
      ? d.regions.filter((x): x is string => typeof x === 'string')
      : [],
    sections: Array.isArray(d.sections)
      ? d.sections.filter((x): x is string => typeof x === 'string')
      : [],
    faceCurrencies: Array.isArray(d.faceCurrencies)
      ? d.faceCurrencies.filter((x): x is string => typeof x === 'string')
      : [],
    productCount: Number(d.productCount ?? 0),
    inStockCount: Number(d.inStockCount ?? 0),
    minPriceUsd: typeof d.minPriceUsd === 'number' ? d.minPriceUsd : null,
    minPriceDop: typeof d.minPriceDop === 'number' ? d.minPriceDop : null,
    minPriceHtg: typeof d.minPriceHtg === 'number' ? d.minPriceHtg : null,
    published: d.published !== false,
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

function buildPublicPlatformsIndexPayload(platforms: PublicPlatform[]) {
  const { publishedPlatforms } = selectPublishedPlatformsForIndex(platforms);
  const cleanList = publishedPlatforms.map((p) => ({
    id: p.id,
    category: p.category,
    familyId: clamp(p.familyId, 80) || 'other',
    brand: clamp(p.brand, 80) || 'Autre',
    logoUrl: clamp(p.logoUrl, 400),
    badgeEmoji: clamp(p.badgeEmoji, 16) || '🎮',
    regions: (p.regions || []).slice(0, 80),
    sections: (p.sections || []).slice(0, 10),
    faceCurrencies: (p.faceCurrencies || []).slice(0, 20),
    productCount: Math.max(0, Math.min(20000, Math.round(p.productCount))),
    inStockCount: Math.max(0, Math.min(20000, Math.round(p.inStockCount))),
    minPriceUsd: p.minPriceUsd,
    minPriceDop: p.minPriceDop,
    minPriceHtg: p.minPriceHtg,
    published: true,
  }));

  return {
    platforms: cleanList,
    count: cleanList.length,
    updatedAt: serverTimestamp(),
  };
}

async function writePublicPlatformsIndexAdmin(platforms: PublicPlatform[]): Promise<void> {
  try {
    await setDoc(
      doc(db, 'publicIndexes', 'platforms'),
      buildPublicPlatformsIndexPayload(platforms)
    );
    recordFirestoreWrite('publicIndexes', 1, 'writePublicPlatformsIndexAdmin');
  } catch {
    // Best effort: ignore if firestore.rules hasn't deployed publicIndexes/platforms yet
  }
}

async function readPlatformsViaIndexWithFallback(
  isAdminMode: boolean,
  operation: string
): Promise<PublicPlatform[]> {
  try {
    const idxSnap = await getDoc(doc(db, 'publicIndexes', 'platforms'));
    recordFirestoreRead('publicIndexes', 1, operation);
    if (idxSnap.exists()) {
      const data = idxSnap.data() as Record<string, unknown>;
      if (Array.isArray(data.platforms)) {
        const mapped = data.platforms
          .filter(
            (entry): entry is Record<string, unknown> =>
              Boolean(entry) && typeof entry === 'object'
          )
          .map((entry) =>
            mapPublicPlatformDoc(
              String(entry.id ?? buildPlatformBucketKey(
                entry.category === 'topup_game' ? 'topup_game' : 'gift_cards',
                String(entry.familyId ?? ''),
                String(entry.brand ?? '')
              )),
              entry
            )
          )
          .filter((p) => isAdminMode || p.published)
          .sort((a, b) => a.brand.localeCompare(b.brand));

        if (mapped.length > 0 || Number(data.count ?? -1) === 0) {
          return mapped;
        }
      }
    }
  } catch {
    // Fallback cleanly to publicPlatforms collection (e.g. doc missing or rules not yet deployed)
  }

  const platformsQ = isAdminMode
    ? query(collection(db, 'publicPlatforms'), limit(500))
    : query(collection(db, 'publicPlatforms'), where('published', '==', true), limit(500));
  const platformsSnap = await getDocs(platformsQ);
  recordFirestoreRead('publicPlatforms', platformsSnap.size || 1, `${operation}_fallback`);
  return platformsSnap.empty
    ? []
    : platformsSnap.docs
        .map((d) => mapPublicPlatformDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.brand.localeCompare(b.brand));
}

function mapStoreSettingsDoc(d: Record<string, unknown>): StoreSettings {
  return {
    isPublic: d.isPublic !== false,
    activeCurrencies: readActiveCurrencies(d.activeCurrencies),
    dopPerUsd: typeof d.dopPerUsd === 'number' && d.dopPerUsd > 0 ? d.dopPerUsd : 68,
    htgPerUsd: typeof d.htgPerUsd === 'number' && d.htgPerUsd > 0 ? d.htgPerUsd : 148.99,
    whatsappNumber: String(d.whatsappNumber ?? ''),
    supportEmail: String(d.supportEmail ?? ''),
    promoBannerActive: Boolean(d.promoBannerActive),
    promoBannerFr: String(d.promoBannerFr ?? ''),
    promoBannerEs: String(d.promoBannerEs ?? ''),
    loyaltyCashbackPercent:
      typeof d.loyaltyCashbackPercent === 'number' && d.loyaltyCashbackPercent >= 0
        ? Math.min(10, d.loyaltyCashbackPercent)
        : 1,
    loyaltyRedeemPtsPerUnit:
      typeof d.loyaltyRedeemPtsPerUnit === 'number' && d.loyaltyRedeemPtsPerUnit > 0
        ? d.loyaltyRedeemPtsPerUnit
        : 100,
    referralBonusUsd:
      typeof d.referralBonusUsd === 'number' && d.referralBonusUsd >= 0
        ? Math.min(50, d.referralBonusUsd)
        : 0.1,
    referralMinOrderUsd:
      typeof d.referralMinOrderUsd === 'number' && d.referralMinOrderUsd >= 0
        ? Math.min(1000, d.referralMinOrderUsd)
        : 10,
    referralWindowDays:
      typeof d.referralWindowDays === 'number' && d.referralWindowDays >= 1
        ? Math.min(365, Math.round(d.referralWindowDays))
        : 7,
    loyaltyEarnPerUsd: typeof d.loyaltyEarnPerUsd === 'number' ? d.loyaltyEarnPerUsd : 1,
    loyaltyRedeemPtsPerUsd:
      typeof d.loyaltyRedeemPtsPerUsd === 'number' && d.loyaltyRedeemPtsPerUsd > 0
        ? d.loyaltyRedeemPtsPerUsd
        : 100,
    loyaltyRedeemPtsPerDop:
      typeof d.loyaltyRedeemPtsPerDop === 'number' && d.loyaltyRedeemPtsPerDop > 0
        ? d.loyaltyRedeemPtsPerDop
        : 100,
    loyaltyRedeemPtsPerHtg:
      typeof d.loyaltyRedeemPtsPerHtg === 'number' && d.loyaltyRedeemPtsPerHtg > 0
        ? d.loyaltyRedeemPtsPerHtg
        : 100,
    referralBonusPts: typeof d.referralBonusPts === 'number' ? d.referralBonusPts : 10,
    autoFulfillHexz: d.autoFulfillHexz !== false,
    pricingPercentMargin:
      typeof d.pricingPercentMargin === 'number' && d.pricingPercentMargin >= 0
        ? d.pricingPercentMargin
        : 11,
    pricingFixedMarginUsd:
      typeof d.pricingFixedMarginUsd === 'number' && d.pricingFixedMarginUsd >= 0
        ? d.pricingFixedMarginUsd
        : 0,
    pricingRoundingMode:
      d.pricingRoundingMode === 'integer' ||
      d.pricingRoundingMode === 'point_99' ||
      d.pricingRoundingMode === 'none'
        ? d.pricingRoundingMode
        : 'half_dollar',
    pricingRegionRules: parsePricingRegionRulesJson(d.pricingRegionRulesJson),
    lastHexzSyncAtIso: typeof d.lastHexzSyncAtIso === 'string' ? d.lastHexzSyncAtIso : '',
    lastSyncTotalProducts:
      typeof d.lastSyncTotalProducts === 'number' ? d.lastSyncTotalProducts : 0,
    lastSyncTopupCount:
      typeof d.lastSyncTopupCount === 'number' ? d.lastSyncTopupCount : 0,
    lastSyncGiftCardCount:
      typeof d.lastSyncGiftCardCount === 'number' ? d.lastSyncGiftCardCount : 0,
    updatedAtIso:
      d.updatedAt instanceof Timestamp
        ? d.updatedAt.toDate().toISOString()
        : typeof d.updatedAt === 'string'
        ? d.updatedAt
        : '',
  };
}

function mapAdminHexzDoc(id: string, d: Record<string, unknown>): AdminHexzItem {
  return {
    id,
    publicItemId: String(d.publicItemId ?? id),
    hexzProductId: String(d.hexzProductId ?? ''),
    sku: String(d.sku ?? ''),
    category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
    familyId: String(d.familyId ?? ''),
    familyName: String(d.familyName ?? ''),
    productName: String(d.productName ?? ''),
    region: String(d.region ?? ''),
    section: String(d.section ?? ''),
    hexzType: String(d.hexzType ?? ''),
    supplierPriceUsd: typeof d.supplierPriceUsd === 'number' ? d.supplierPriceUsd : null,
    supplierCurrency: String(d.supplierCurrency ?? 'USD'),
    availableStock: typeof d.availableStock === 'number' ? d.availableStock : null,
    inStock: d.inStock !== false,
    hexzStatus: String(d.hexzStatus ?? 'active'),
    hexzRemoved: Boolean(d.hexzRemoved),
    hexzUpdatedAt: String(d.hexzUpdatedAt ?? ''),
    priceUpdatedAt: String(d.priceUpdatedAt ?? ''),
    lastSyncedAtIso: String(d.lastSyncedAtIso ?? ''),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

function mapClientProfileDoc(id: string, d: Record<string, unknown>): ClientProfile {
  return {
    uid: id,
    email: String(d.email ?? ''),
    displayName: String(d.displayName ?? ''),
    photoUrl: String(d.photoUrl ?? ''),
    phone: String(d.phone ?? ''),
    country: String(d.country ?? ''),
    language: d.language === 'es' ? 'es' : 'fr',
    theme: d.theme === 'light' ? 'light' : 'dark',
    preferredCurrency: (WALLET_CURRENCIES.includes(d.preferredCurrency as WalletCurrency)
      ? d.preferredCurrency
      : 'USD') as WalletCurrency,
    referralCode: String(d.referralCode ?? generateReferralCode(id)),
    referredByUid: String(d.referredByUid ?? ''),
    referralRewarded: Boolean(d.referralRewarded),
    loyaltyPoints: Number(d.loyaltyPoints ?? 0),
    loyaltyPointsUsd: Number(d.loyaltyPointsUsd ?? 0),
    loyaltyPointsDop: Number(d.loyaltyPointsDop ?? 0),
    loyaltyPointsHtg: Number(d.loyaltyPointsHtg ?? 0),
    lastReferralOrderId: String(d.lastReferralOrderId ?? ''),
    hasSecurityPin: Boolean(d.hasSecurityPin),
    securityPinHash: String(d.securityPinHash ?? ''),
    accountStatus:
      d.accountStatus === 'SUPPRESSION_DEMANDEE'
        ? 'SUPPRESSION_DEMANDEE'
        : d.accountStatus === 'SUSPENDU'
        ? 'SUSPENDU'
        : 'ACTIF',
    deletionReason: String(d.deletionReason ?? ''),
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

function mapPromoCodeDoc(id: string, d: Record<string, unknown>): PromoCode {
  return {
    id,
    code: String(d.code ?? id),
    discountType: d.discountType === 'fixed' ? 'fixed' : 'percent',
    discountValue: Number(d.discountValue ?? 0),
    currency: (d.currency as PromoCode['currency']) || 'ALL',
    minOrderAmount: Number(d.minOrderAmount ?? 0),
    maxUses: Number(d.maxUses ?? 1),
    usedCount: Number(d.usedCount ?? 0),
    active: Boolean(d.active),
    expiresAtIso: String(d.expiresAtIso ?? ''),
    createdAtIso: tsToIso(d.createdAt),
    updatedAtIso: tsToIso(d.updatedAt),
  };
}

const CATALOG_PAGINATION_CHUNK = 1000;
const CATALOG_MAX_PAGINATED_DOCS = 15000;

async function fetchCollectionDocsPaginated(
  collectionName: string,
  baseConstraints: QueryConstraint[],
  pageSize = CATALOG_PAGINATION_CHUNK,
  maxDocs = CATALOG_MAX_PAGINATED_DOCS,
  operation = 'fetchCollectionDocsPaginated'
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  while (allDocs.length < maxDocs) {
    const remaining = maxDocs - allDocs.length;
    const chunkLimit = Math.min(pageSize, remaining);
    const q: Query<DocumentData> = cursor
      ? query(collection(db, collectionName), ...baseConstraints, startAfter(cursor), limit(chunkLimit))
      : query(collection(db, collectionName), ...baseConstraints, limit(chunkLimit));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    recordFirestoreRead(collectionName, snap.size || (allDocs.length === 0 ? 1 : 0), operation);
    if (snap.empty) break;
    allDocs.push(...snap.docs);
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < chunkLimit) break;
  }

  return allDocs;
}

const platformOfferCursors = new Map<
  string,
  {
    lastDoc: QueryDocumentSnapshot<DocumentData> | null;
    matchedBy: 'brand' | 'family';
    hasMore: boolean;
  }
>();

let cachedAdminHexzItems: AdminHexzItem[] | null = null;
let cachedAdminHexzVersionKey: string | null = null;

export async function loadPublicStorefrontCached(params: {
  isAdminMode: boolean;
  catalogVersionKey: string;
  settingsVersionKey: string;
  forceRefresh?: boolean;
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  catalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  depositMethods: DepositMethod[];
  fromCache: boolean;
  cachedAtMs?: number;
}> {
  const cached = await readStorefrontIdbCache(params.isAdminMode);
  const cacheFresh = isStorefrontCacheEntryFresh(
    cached,
    params.catalogVersionKey,
    Boolean(params.forceRefresh)
  );

  if (cacheFresh && cached) {
    recordFirestoreCacheHit('publicCatalog', cached.catalog.length, 'loadPublicStorefrontCached');
    recordFirestoreCacheHit('publicPlatforms', cached.platforms.length, 'loadPublicStorefrontCached');

    let depositMethods = cached.depositMethods;
    if (cached.depositMethodsVersionKey === params.settingsVersionKey) {
      recordFirestoreCacheHit('depositMethods', depositMethods.length, 'loadPublicStorefrontCached');
    } else {
      const dmRes = await loadDepositMethodsCached({
        isAdminMode: params.isAdminMode,
        settingsVersionKey: params.settingsVersionKey,
        forceRefresh: Boolean(params.forceRefresh),
        onQuotaError: params.onQuotaError,
      });
      depositMethods = dmRes.depositMethods;
      await writeStorefrontIdbCache(params.isAdminMode, {
        ...cached,
        depositMethodsVersionKey: params.settingsVersionKey,
        depositMethods,
      });
    }

    return {
      catalog: cached.catalog,
      platforms: cached.platforms,
      depositMethods,
      fromCache: true,
      cachedAtMs: cached.cachedAtMs,
    };
  }

  recordFirestoreCacheMiss('publicCatalog', 'loadPublicStorefrontCached');

  try {
    const methodsQ = params.isAdminMode
      ? query(collection(db, 'depositMethods'), limit(50))
      : query(collection(db, 'depositMethods'), where('visibleInClient', '==', true), limit(50));

    const catalogConstraints: QueryConstraint[] = params.isAdminMode
      ? []
      : [where('published', '==', true)];

    const [methodsSnap, catalogDocs, platforms] = await Promise.all([
      getDocs(methodsQ),
      fetchCollectionDocsPaginated(
        'publicCatalog',
        catalogConstraints,
        CATALOG_PAGINATION_CHUNK,
        CATALOG_MAX_PAGINATED_DOCS,
        'loadPublicStorefrontCached'
      ),
      readPlatformsViaIndexWithFallback(params.isAdminMode, 'loadPublicStorefrontCached'),
    ]);

    recordFirestoreRead('depositMethods', methodsSnap.size || 1, 'loadPublicStorefrontCached');

    const depositMethods = methodsSnap.empty
      ? DEFAULT_DEPOSIT_METHODS
      : methodsSnap.docs
          .map((d) => mapDepositMethodDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.sortOrder - b.sortOrder);

    const catalog =
      catalogDocs.length === 0 && !params.isAdminMode
        ? buildFallbackPublicCatalog()
        : catalogDocs.map((d) =>
            mapPublicCatalogDoc(d.id, d.data() as Record<string, unknown>)
          );

    const cachedAtMs = Date.now();
    await writeStorefrontIdbCache(params.isAdminMode, {
      versionKey: params.catalogVersionKey,
      depositMethodsVersionKey: params.settingsVersionKey,
      cachedAtMs,
      catalog,
      platforms,
      depositMethods,
    });

    return { catalog, platforms, depositMethods, fromCache: false, cachedAtMs };
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('publicCatalog', isQuota, 'loadPublicStorefrontCached');
    if (isQuota) {
      params.onQuotaError?.(err);
    } else {
      console.error('loadPublicStorefrontCached error:', err);
    }
    if (cached) {
      return {
        catalog: cached.catalog,
        platforms: cached.platforms,
        depositMethods: cached.depositMethods,
        fromCache: true,
        cachedAtMs: cached.cachedAtMs,
      };
    }
    const fallback = buildFallbackPublicCatalog();
    return {
      catalog: params.isAdminMode ? [] : fallback,
      platforms: params.isAdminMode ? [] : derivePlatformsFromCatalogItems(fallback),
      depositMethods: DEFAULT_DEPOSIT_METHODS,
      fromCache: true,
    };
  }
}

export async function loadClientHomeShowcaseCached(params: {
  catalogVersionKey: string;
  forceRefresh?: boolean;
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  items: PublicCatalogItem[];
  fromCache: boolean;
}> {
  const fullCached = await readStorefrontIdbCache(false);
  if (
    isStorefrontCacheEntryFresh(
      fullCached,
      params.catalogVersionKey,
      Boolean(params.forceRefresh)
    ) &&
    fullCached
  ) {
    const sliced = fullCached.catalog.slice(0, HOME_SHOWCASE_LIMIT);
    recordFirestoreCacheHit('publicCatalog', sliced.length, 'loadClientHomeShowcaseCached');
    return { items: sliced, fromCache: true };
  }

  const homeCached = await readHomeShowcaseIdbCache();
  if (
    isStorefrontCacheEntryFresh(
      homeCached,
      params.catalogVersionKey,
      Boolean(params.forceRefresh)
    ) &&
    homeCached
  ) {
    recordFirestoreCacheHit(
      'publicCatalog',
      homeCached.items.length,
      'loadClientHomeShowcaseCached'
    );
    return { items: homeCached.items, fromCache: true };
  }

  recordFirestoreCacheMiss('publicCatalog', 'loadClientHomeShowcaseCached');
  try {
    const q = query(
      collection(db, 'publicCatalog'),
      where('published', '==', true),
      limit(HOME_SHOWCASE_LIMIT)
    );
    const snap = await getDocs(q);
    recordFirestoreRead('publicCatalog', snap.size || 1, 'loadClientHomeShowcaseCached');
    const items = snap.empty
      ? buildFallbackPublicCatalog().slice(0, HOME_SHOWCASE_LIMIT)
      : snap.docs.map((d) => mapPublicCatalogDoc(d.id, d.data() as Record<string, unknown>));

    await writeHomeShowcaseIdbCache({
      versionKey: params.catalogVersionKey,
      cachedAtMs: Date.now(),
      items,
    });
    return { items, fromCache: false };
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('publicCatalog', isQuota, 'loadClientHomeShowcaseCached');
    if (isQuota) params.onQuotaError?.(err);
    else console.error('loadClientHomeShowcaseCached error:', err);
    if (homeCached) return { items: homeCached.items, fromCache: true };
    if (fullCached) return { items: fullCached.catalog.slice(0, HOME_SHOWCASE_LIMIT), fromCache: true };
    return { items: buildFallbackPublicCatalog().slice(0, HOME_SHOWCASE_LIMIT), fromCache: true };
  }
}

export async function loadPublicPlatformsCached(params: {
  isAdminMode: boolean;
  catalogVersionKey: string;
  forceRefresh?: boolean;
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  platforms: PublicPlatform[];
  fromCache: boolean;
}> {
  const fullCached = await readStorefrontIdbCache(params.isAdminMode);
  if (
    isStorefrontCacheEntryFresh(
      fullCached,
      params.catalogVersionKey,
      Boolean(params.forceRefresh)
    ) &&
    fullCached &&
    fullCached.platforms.length > 0
  ) {
    recordFirestoreCacheHit(
      'publicPlatforms',
      fullCached.platforms.length,
      'loadPublicPlatformsCached'
    );
    return { platforms: fullCached.platforms, fromCache: true };
  }

  const cached = await readPublicPlatformsIdbCache(params.isAdminMode);
  if (
    isStorefrontCacheEntryFresh(cached, params.catalogVersionKey, Boolean(params.forceRefresh)) &&
    cached
  ) {
    recordFirestoreCacheHit('publicPlatforms', cached.platforms.length, 'loadPublicPlatformsCached');
    return { platforms: cached.platforms, fromCache: true };
  }

  recordFirestoreCacheMiss('publicPlatforms', 'loadPublicPlatformsCached');
  try {
    const platforms = await readPlatformsViaIndexWithFallback(
      params.isAdminMode,
      'loadPublicPlatformsCached'
    );

    await writePublicPlatformsIdbCache(params.isAdminMode, {
      versionKey: params.catalogVersionKey,
      cachedAtMs: Date.now(),
      platforms,
    });
    return { platforms, fromCache: false };
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('publicPlatforms', isQuota, 'loadPublicPlatformsCached');
    if (isQuota) params.onQuotaError?.(err);
    else console.error('loadPublicPlatformsCached error:', err);
    if (cached) return { platforms: cached.platforms, fromCache: true };
    if (fullCached) return { platforms: fullCached.platforms, fromCache: true };
    return {
      platforms: params.isAdminMode ? [] : derivePlatformsFromCatalogItems(buildFallbackPublicCatalog()),
      fromCache: true,
    };
  }
}

export async function loadDepositMethodsCached(params: {
  isAdminMode: boolean;
  settingsVersionKey: string;
  forceRefresh?: boolean;
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  depositMethods: DepositMethod[];
  fromCache: boolean;
}> {
  const fullCached = await readStorefrontIdbCache(params.isAdminMode);
  if (
    fullCached &&
    !params.forceRefresh &&
    fullCached.depositMethods.length > 0 &&
    fullCached.depositMethodsVersionKey === params.settingsVersionKey &&
    Date.now() - fullCached.cachedAtMs < 6 * 60 * 60 * 1000
  ) {
    recordFirestoreCacheHit(
      'depositMethods',
      fullCached.depositMethods.length,
      'loadDepositMethodsCached'
    );
    return { depositMethods: fullCached.depositMethods, fromCache: true };
  }

  const cached = await readDepositMethodsIdbCache(params.isAdminMode);
  if (
    isStorefrontCacheEntryFresh(cached, params.settingsVersionKey, Boolean(params.forceRefresh)) &&
    cached
  ) {
    recordFirestoreCacheHit(
      'depositMethods',
      cached.depositMethods.length,
      'loadDepositMethodsCached'
    );
    return { depositMethods: cached.depositMethods, fromCache: true };
  }

  recordFirestoreCacheMiss('depositMethods', 'loadDepositMethodsCached');
  try {
    const q = params.isAdminMode
      ? query(collection(db, 'depositMethods'), limit(50))
      : query(collection(db, 'depositMethods'), where('visibleInClient', '==', true), limit(50));
    const snap = await getDocs(q);
    recordFirestoreRead('depositMethods', snap.size || 1, 'loadDepositMethodsCached');
    const depositMethods = snap.empty
      ? DEFAULT_DEPOSIT_METHODS
      : snap.docs
          .map((d) => mapDepositMethodDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.sortOrder - b.sortOrder);

    await writeDepositMethodsIdbCache(params.isAdminMode, {
      versionKey: params.settingsVersionKey,
      cachedAtMs: Date.now(),
      depositMethods,
    });
    return { depositMethods, fromCache: false };
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('depositMethods', isQuota, 'loadDepositMethodsCached');
    if (isQuota) params.onQuotaError?.(err);
    else console.error('loadDepositMethodsCached error:', err);
    return {
      depositMethods: cached?.depositMethods ?? fullCached?.depositMethods ?? DEFAULT_DEPOSIT_METHODS,
      fromCache: true,
    };
  }
}

export async function loadPlatformOffersCached(params: {
  platform: PublicPlatform;
  catalogVersionKey: string;
  forceRefresh?: boolean;
  loadMore?: boolean;
  pageSize?: number;
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  items: PublicCatalogItem[];
  fromCache: boolean;
  hasMore: boolean;
}> {
  const {
    platform,
    catalogVersionKey,
    forceRefresh,
    loadMore = false,
    pageSize = 150,
    onQuotaError,
  } = params;
  const cursorKey = `${platform.id}|${catalogVersionKey}`;

  const fullCached = await readStorefrontIdbCache(false);
  if (
    isStorefrontCacheEntryFresh(fullCached, catalogVersionKey, Boolean(forceRefresh)) &&
    fullCached
  ) {
    const matched = fullCached.catalog.filter(
      (item) =>
        item.category === platform.category &&
        !item.hexzRemoved &&
        (buildPlatformBucketKey(platform.category, item.hexzFamilyId, item.brand) === platform.id ||
          (platform.familyId && item.hexzFamilyId === platform.familyId) ||
          item.brand.trim().toLowerCase() === platform.brand.trim().toLowerCase())
    );
    if (matched.length > 0) {
      recordFirestoreCacheHit('publicCatalog', matched.length, 'loadPlatformOffersCached_full');
      return { items: matched, fromCache: true, hasMore: false };
    }
  }

  const platCached = await readPlatformOffersIdbCache(platform.id);
  const platCacheFresh =
    isStorefrontCacheEntryFresh(platCached, catalogVersionKey, Boolean(forceRefresh)) &&
    Boolean(platCached);

  if (!loadMore && platCacheFresh && platCached) {
    recordFirestoreCacheHit('publicCatalog', platCached.items.length, 'loadPlatformOffersCached');
    const inferredHasMore =
      typeof platCached.hasMore === 'boolean'
        ? platCached.hasMore
        : platform.productCount > platCached.items.length;
    return {
      items: platCached.items,
      fromCache: true,
      hasMore: inferredHasMore,
    };
  }

  recordFirestoreCacheMiss(
    'publicCatalog',
    `${loadMore ? 'loadPlatformOffersMore' : 'loadPlatformOffersCached'}:${platform.brand}`
  );
  try {
    const safePageSize = Math.max(1, Math.min(250, pageSize));
    let matchedBy: 'brand' | 'family' = platCached?.matchedBy ?? 'brand';
    let cursorSnap: QueryDocumentSnapshot<DocumentData> | null = null;
    const baseItems: PublicCatalogItem[] = loadMore && platCacheFresh && platCached ? platCached.items : [];

    if (loadMore) {
      const memCursor = platformOfferCursors.get(cursorKey);
      if (memCursor?.lastDoc) {
        cursorSnap = memCursor.lastDoc;
        matchedBy = memCursor.matchedBy;
      } else if (platCached?.lastDocId) {
        const refSnap = await getDoc(doc(db, 'publicCatalog', platCached.lastDocId));
        recordFirestoreRead('publicCatalog', 1, 'loadPlatformOffersCursorResume');
        if (refSnap.exists()) {
          cursorSnap = refSnap as QueryDocumentSnapshot<DocumentData>;
        }
      }
      if (!cursorSnap && baseItems.length > 0) {
        const lastKnownId = baseItems[baseItems.length - 1].id;
        const refSnap = await getDoc(doc(db, 'publicCatalog', lastKnownId));
        recordFirestoreRead('publicCatalog', 1, 'loadPlatformOffersCursorFallback');
        if (refSnap.exists()) {
          cursorSnap = refSnap as QueryDocumentSnapshot<DocumentData>;
        }
      }
    }

    const buildPlatformQuery = (by: 'brand' | 'family', cur: QueryDocumentSnapshot<DocumentData> | null) => {
      const fieldConstraint =
        by === 'family'
          ? where('hexzFamilyId', '==', platform.familyId)
          : where('brand', '==', platform.brand);
      return cur
        ? query(
            collection(db, 'publicCatalog'),
            where('published', '==', true),
            fieldConstraint,
            startAfter(cur),
            limit(safePageSize)
          )
        : query(
            collection(db, 'publicCatalog'),
            where('published', '==', true),
            fieldConstraint,
            limit(safePageSize)
          );
    };

    let snap = await getDocs(buildPlatformQuery(matchedBy, cursorSnap));
    recordFirestoreRead(
      'publicCatalog',
      snap.size || 1,
      loadMore ? 'loadPlatformOffersMore' : 'loadPlatformOffersCached'
    );

    if (!loadMore && snap.empty && platform.familyId && matchedBy !== 'family') {
      matchedBy = 'family';
      snap = await getDocs(buildPlatformQuery('family', null));
      recordFirestoreRead('publicCatalog', snap.size || 1, 'loadPlatformOffersCached_family');
    }

    const pageItems = snap.docs
      .map((d) => mapPublicCatalogDoc(d.id, d.data() as Record<string, unknown>))
      .filter((item) => item.category === platform.category && !item.hexzRemoved);

    const mergedItems = loadMore ? mergeCatalogItems(baseItems, pageItems) : pageItems;
    const nextCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    const hasMore =
      snap.docs.length === safePageSize &&
      (platform.productCount <= 0 || mergedItems.length < platform.productCount);

    platformOfferCursors.set(cursorKey, {
      lastDoc: nextCursor,
      matchedBy,
      hasMore,
    });

    if (mergedItems.length > 0) {
      await writePlatformOffersIdbCache({
        versionKey: catalogVersionKey,
        cachedAtMs: Date.now(),
        platformKey: platform.id,
        items: mergedItems,
        hasMore,
        lastDocId: nextCursor?.id ?? platCached?.lastDocId ?? null,
        matchedBy,
      });
    }
    return { items: mergedItems, fromCache: false, hasMore };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code === 'failed-precondition') {
      const fullRes = await loadPublicStorefrontCached({
        isAdminMode: false,
        catalogVersionKey,
        settingsVersionKey: catalogVersionKey,
        onQuotaError,
      });
      const matched = fullRes.catalog.filter(
        (item) =>
          item.category === platform.category &&
          !item.hexzRemoved &&
          (buildPlatformBucketKey(platform.category, item.hexzFamilyId, item.brand) ===
            platform.id ||
            (platform.familyId && item.hexzFamilyId === platform.familyId) ||
            item.brand.trim().toLowerCase() === platform.brand.trim().toLowerCase())
      );
      return { items: matched, fromCache: fullRes.fromCache, hasMore: false };
    }

    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('publicCatalog', isQuota, 'loadPlatformOffersCached');
    if (isQuota) onQuotaError?.(err);
    else console.error('loadPlatformOffersCached error:', err);
    return {
      items: platCached?.items ?? [],
      fromCache: true,
      hasMore: Boolean(platCached?.hasMore),
    };
  }
}

export async function verifyCatalogItemLiveServer(
  itemId: string
): Promise<PublicCatalogItem | null> {
  const cleanId = sanitizeId(itemId, 'pub');
  const snap = await getDoc(doc(db, 'publicCatalog', cleanId));
  recordFirestoreRead('publicCatalog', 1, 'verifyCatalogItemLiveServer');
  if (!snap.exists()) return null;
  return mapPublicCatalogDoc(snap.id, snap.data() as Record<string, unknown>);
}

export async function loadCatalogOffersPage(params: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  segment?: 'all' | 'promo' | 'new' | 'popular';
  onQuotaError?: (err: unknown) => void;
}): Promise<{
  items: PublicCatalogItem[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}> {
  const pageSize = Math.max(1, Math.min(100, params.pageSize ?? 24));
  const seg = params.segment ?? 'all';
  try {
    const buildQuery = (useSegmentFilter: boolean) => {
      if (useSegmentFilter && seg === 'promo') {
        return params.cursor
          ? query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isPromo', '==', true),
              startAfter(params.cursor),
              limit(pageSize)
            )
          : query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isPromo', '==', true),
              limit(pageSize)
            );
      }
      if (useSegmentFilter && seg === 'new') {
        return params.cursor
          ? query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isNew', '==', true),
              startAfter(params.cursor),
              limit(pageSize)
            )
          : query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isNew', '==', true),
              limit(pageSize)
            );
      }
      if (useSegmentFilter && seg === 'popular') {
        return params.cursor
          ? query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isPopular', '==', true),
              startAfter(params.cursor),
              limit(pageSize)
            )
          : query(
              collection(db, 'publicCatalog'),
              where('published', '==', true),
              where('isPopular', '==', true),
              limit(pageSize)
            );
      }
      return params.cursor
        ? query(
            collection(db, 'publicCatalog'),
            where('published', '==', true),
            startAfter(params.cursor),
            limit(pageSize)
          )
        : query(
            collection(db, 'publicCatalog'),
            where('published', '==', true),
            limit(pageSize)
          );
    };

    let snap;
    try {
      snap = await getDocs(buildQuery(seg !== 'all'));
    } catch (innerErr) {
      const code =
        typeof innerErr === 'object' && innerErr !== null && 'code' in innerErr
          ? String((innerErr as { code?: unknown }).code ?? '')
          : '';
      if (code === 'failed-precondition' && seg !== 'all') {
        snap = await getDocs(buildQuery(false));
      } else {
        throw innerErr;
      }
    }

    recordFirestoreRead('publicCatalog', snap.size || 1, `loadCatalogOffersPage:${seg}`);
    const items = snap.docs
      .map((d) => mapPublicCatalogDoc(d.id, d.data() as Record<string, unknown>))
      .filter((item) => !item.hexzRemoved);
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      items,
      lastDoc,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('publicCatalog', isQuota, 'loadCatalogOffersPage');
    if (isQuota) params.onQuotaError?.(err);
    else console.error('loadCatalogOffersPage error:', err);
    return { items: [], lastDoc: null, hasMore: false };
  }
}

export async function fetchAdminHexzCatalogOnce(
  forceRefresh = false,
  onQuotaError?: (err: unknown) => void,
  versionKey = 'default'
): Promise<AdminHexzItem[]> {
  if (!forceRefresh && cachedAdminHexzItems !== null && cachedAdminHexzVersionKey === versionKey) {
    recordFirestoreCacheHit('adminHexzCatalog', cachedAdminHexzItems.length, 'fetchAdminHexzCatalogOnce_mem');
    return cachedAdminHexzItems;
  }

  const idbCached = await readAdminHexzIdbCache();
  if (isStorefrontCacheEntryFresh(idbCached, versionKey, forceRefresh) && idbCached) {
    cachedAdminHexzItems = idbCached.items;
    cachedAdminHexzVersionKey = versionKey;
    recordFirestoreCacheHit('adminHexzCatalog', idbCached.items.length, 'fetchAdminHexzCatalogOnce_idb');
    return idbCached.items;
  }

  recordFirestoreCacheMiss('adminHexzCatalog', 'fetchAdminHexzCatalogOnce');
  try {
    const docs = await fetchCollectionDocsPaginated(
      'adminHexzCatalog',
      [],
      CATALOG_PAGINATION_CHUNK,
      CATALOG_MAX_PAGINATED_DOCS,
      'fetchAdminHexzCatalogOnce'
    );
    const list: AdminHexzItem[] = docs.map((docSnap) =>
      mapAdminHexzDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    );
    cachedAdminHexzItems = list;
    cachedAdminHexzVersionKey = versionKey;
    await writeAdminHexzIdbCache({
      versionKey,
      cachedAtMs: Date.now(),
      items: list,
    });
    return list;
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err);
    recordFirestoreError('adminHexzCatalog', isQuota, 'fetchAdminHexzCatalogOnce');
    if (isQuota) {
      onQuotaError?.(err);
    } else {
      console.error('fetchAdminHexzCatalogOnce error:', err);
    }
    return cachedAdminHexzItems ?? idbCached?.items ?? [];
  }
}

export function subscribeStoreSettings(
  onData: (settings: StoreSettings, loadedFromCloud: boolean) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'storeSettings/public';
  const release = registerActiveFirestoreListener('subscribeStoreSettings');
  const unsub = onSnapshot(
    doc(db, 'storeSettings', 'public'),
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('storeSettings', 1, 'subscribeStoreSettings');
      }
      if (!snap.exists()) {
        onData(DEFAULT_STORE_SETTINGS, true);
        return;
      }
      onData(mapStoreSettingsDoc(snap.data() as Record<string, unknown>), true);
    },
    (err) => {
      recordFirestoreError('storeSettings', isFirestoreQuotaError(err), 'subscribeStoreSettings');
      if (onError) onError(err);
      else console.error(path, err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeDepositMethods(
  isAdminMode: boolean,
  onData: (methods: DepositMethod[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'depositMethods'), limit(50))
    : query(collection(db, 'depositMethods'), where('visibleInClient', '==', true), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(DEFAULT_DEPOSIT_METHODS);
        return;
      }
      const list = snap.docs
        .map((docSnap) => mapDepositMethodDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        onQuotaError?.(err);
      } else {
        console.error('depositMethods subscription error:', err);
      }
      onData(DEFAULT_DEPOSIT_METHODS);
    }
  );
}

export function subscribePublicCatalog(
  isAdminMode: boolean,
  onData: (items: PublicCatalogItem[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publicCatalog'), limit(2500))
    : query(collection(db, 'publicCatalog'), where('published', '==', true), limit(2500));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty && !isAdminMode) {
        onData(buildFallbackPublicCatalog());
        return;
      }
      const list = snap.docs.map((docSnap) =>
        mapPublicCatalogDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        onQuotaError?.(err);
      } else {
        console.error('publicCatalog subscription error:', err);
      }
      if (!isAdminMode) onData(buildFallbackPublicCatalog());
    }
  );
}

export function subscribePublicPlatforms(
  isAdminMode: boolean,
  onData: (platforms: PublicPlatform[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publicPlatforms'), limit(250))
    : query(collection(db, 'publicPlatforms'), where('published', '==', true), limit(250));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData([]);
        return;
      }
      const list = snap.docs
        .map((docSnap) => mapPublicPlatformDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => a.brand.localeCompare(b.brand));
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        onQuotaError?.(err);
      } else {
        console.error('publicPlatforms subscription error:', err);
      }
      onData([]);
    }
  );
}

export function subscribeAdminHexzCatalog(
  onData: (items: AdminHexzItem[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'adminHexzCatalog'), limit(2500)),
    (snap) => {
      const list: AdminHexzItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          publicItemId: String(d.publicItemId ?? docSnap.id),
          hexzProductId: String(d.hexzProductId ?? ''),
          sku: String(d.sku ?? ''),
          category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
          familyId: String(d.familyId ?? ''),
          familyName: String(d.familyName ?? ''),
          productName: String(d.productName ?? ''),
          region: String(d.region ?? ''),
          section: String(d.section ?? ''),
          hexzType: String(d.hexzType ?? ''),
          supplierPriceUsd: typeof d.supplierPriceUsd === 'number' ? d.supplierPriceUsd : null,
          supplierCurrency: String(d.supplierCurrency ?? 'USD'),
          availableStock: typeof d.availableStock === 'number' ? d.availableStock : null,
          inStock: d.inStock !== false,
          hexzStatus: String(d.hexzStatus ?? 'active'),
          hexzRemoved: Boolean(d.hexzRemoved),
          hexzUpdatedAt: String(d.hexzUpdatedAt ?? ''),
          priceUpdatedAt: String(d.priceUpdatedAt ?? ''),
          lastSyncedAtIso: String(d.lastSyncedAtIso ?? ''),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      cachedAdminHexzItems = list;
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        onQuotaError?.(err);
      } else {
        console.error('subscribeAdminHexzCatalog error:', err);
      }
    }
  );
}

// ==================== CLIENT PROFILE, WALLETS & SESSIONS ====================

export async function ensureClientProfileAndWallets(
  user: User,
  defaults: { language: AppLanguage; theme: AppTheme; preferredCurrency: WalletCurrency }
): Promise<void> {
  if (!user.emailVerified) return;
  const uid = user.uid;
  const sessionDoneKey = `etopup_profile_ensured_${uid}`;
  try {
    if (sessionStorage.getItem(sessionDoneKey) === '1') {
      return;
    }
  } catch {
    // Ignore sessionStorage unavailable
  }

  const profileRef = doc(db, 'clients', uid);
  try {
    const snap = await getDoc(profileRef);
    recordFirestoreRead('clients', 1, 'ensureClientProfileAndWallets');
    let myReferralCode = generateReferralCode(uid);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        uid,
        email: clamp(user.email || 'client@e-topup.local', 254),
        displayName: clamp(user.displayName || user.email || 'Client E-TOPUP', 120),
        photoUrl: clamp(user.photoURL || '', 500),
        phone: '',
        country: 'Haïti',
        language: defaults.language,
        theme: defaults.theme,
        preferredCurrency: defaults.preferredCurrency,
        referralCode: myReferralCode,
        referredByUid: '',
        referralRewarded: false,
        loyaltyPoints: 0,
        loyaltyPointsUsd: 0,
        loyaltyPointsDop: 0,
        loyaltyPointsHtg: 0,
        lastOrderId: '',
        lastReferralOrderId: '',
        lastLoyaltyTxId: '',
        lastLoyaltyCurrency: '',
        hasSecurityPin: false,
        securityPinHash: '',
        accountStatus: 'ACTIF',
        deletionReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('clients', 1, 'ensureClientProfileAndWallets');
    } else {
      const existingCode = String(snap.data()?.referralCode ?? '').trim();
      if (existingCode) myReferralCode = existingCode;
    }

    // Ensure non-PII referral lookup index exists for this user's referral code
    if (myReferralCode) {
      const refCodeRef = doc(db, 'referralCodes', myReferralCode);
      const refCodeSnap = await getDoc(refCodeRef);
      recordFirestoreRead('referralCodes', 1, 'ensureClientProfileAndWallets');
      if (!refCodeSnap.exists()) {
        await setDoc(refCodeRef, {
          code: myReferralCode,
          ownerUid: uid,
          createdAt: serverTimestamp(),
        });
        recordFirestoreWrite('referralCodes', 1, 'ensureClientProfileAndWallets');
      }
    }

    // Initialize independent currency wallets at 0 balance if absent
    for (const currency of WALLET_CURRENCIES) {
      const walletId = `${uid}_${currency}`;
      const walletRef = doc(db, 'clientWallets', walletId);
      const wSnap = await getDoc(walletRef);
      recordFirestoreRead('clientWallets', 1, 'ensureClientProfileAndWallets');
      if (!wSnap.exists()) {
        await setDoc(walletRef, {
          ownerUid: uid,
          currency,
          balance: 0,
          lastTxId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        recordFirestoreWrite('clientWallets', 1, 'ensureClientProfileAndWallets');
      }
    }

    // Register / heartbeat device session
    const meta = getDeviceSessionMetadata();
    const sessRef = doc(db, 'clients', uid, 'sessions', meta.sessionId);
    const sSnap = await getDoc(sessRef);
    recordFirestoreRead('sessions', 1, 'ensureClientProfileAndWallets');
    const nowIso = new Date().toISOString();
    if (!sSnap.exists()) {
      await setDoc(sessRef, {
        ownerUid: uid,
        deviceLabel: meta.deviceLabel,
        browserLabel: meta.browserLabel,
        platformLabel: meta.platformLabel,
        isPwa: meta.isPwa,
        active: true,
        lastSeenAtIso: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('sessions', 1, 'ensureClientProfileAndWallets');
    } else {
      await updateDoc(sessRef, {
        active: true,
        lastSeenAtIso: nowIso,
        deviceLabel: meta.deviceLabel,
        browserLabel: meta.browserLabel,
        isPwa: meta.isPwa,
        updatedAt: serverTimestamp(),
      });
      recordFirestoreWrite('sessions', 1, 'ensureClientProfileAndWallets');
    }

    try {
      sessionStorage.setItem(sessionDoneKey, '1');
    } catch {
      // Ignore storage errors
    }
  } catch (err) {
    recordFirestoreError('clients', isFirestoreQuotaError(err), 'ensureClientProfileAndWallets');
    if (isFirestoreQuotaError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `clients/${uid}`);
  }
}

export function subscribeClientProfile(
  uid: string,
  onData: (profile: ClientProfile | null) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const release = registerActiveFirestoreListener('subscribeClientProfile');
  const unsub = onSnapshot(
    doc(db, 'clients', uid),
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clients', 1, 'subscribeClientProfile');
      }
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapClientProfileDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (err) => {
      recordFirestoreError('clients', isFirestoreQuotaError(err), 'subscribeClientProfile');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientProfile error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientWallets(
  uid: string,
  onData: (wallets: Record<WalletCurrency, ClientWallet>) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'clientWallets'), where('ownerUid', '==', uid), limit(10));
  const release = registerActiveFirestoreListener('subscribeClientWallets');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clientWallets', snap.docChanges().length || snap.size, 'subscribeClientWallets');
      }
      const map: Record<WalletCurrency, ClientWallet> = {
        HTG: { id: `${uid}_HTG`, ownerUid: uid, currency: 'HTG', balance: 0, lastTxId: '', updatedAtIso: '' },
        DOP: { id: `${uid}_DOP`, ownerUid: uid, currency: 'DOP', balance: 0, lastTxId: '', updatedAtIso: '' },
        USD: { id: `${uid}_USD`, ownerUid: uid, currency: 'USD', balance: 0, lastTxId: '', updatedAtIso: '' },
      };
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const cur = d.currency as WalletCurrency;
        if (WALLET_CURRENCIES.includes(cur)) {
          map[cur] = {
            id: docSnap.id,
            ownerUid: uid,
            currency: cur,
            balance: Number(d.balance ?? 0),
            lastTxId: String(d.lastTxId ?? ''),
            updatedAtIso: tsToIso(d.updatedAt),
          };
        }
      }
      onData(map);
    },
    (err) => {
      recordFirestoreError('clientWallets', isFirestoreQuotaError(err), 'subscribeClientWallets');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientWallets error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientDeposits(
  uid: string | null,
  onData: (deposits: ClientDeposit[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = uid
    ? query(collection(db, 'clientDeposits'), where('ownerUid', '==', uid), limit(100))
    : query(collection(db, 'clientDeposits'), orderBy('createdAt', 'desc'), limit(150));
  const release = registerActiveFirestoreListener(uid ? 'subscribeClientDeposits' : 'subscribeAllDepositsAdmin');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clientDeposits', snap.docChanges().length || snap.size, 'subscribeClientDeposits');
      }
      const VALID_STATUSES: ReadonlySet<ClientDepositStatus> = new Set([
        'EN_ATTENTE',
        'APPROUVE',
        'REJETE',
        'CREE',
        'ANNULE',
        'ECHEC',
        'EXPIRE',
        'REMBOURSE',
        'LITIGE',
      ]);
      const items: ClientDeposit[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const cur = (WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
          ? d.currency
          : 'HTG') as WalletCurrency;
        const rawStatus = typeof d.status === 'string' ? d.status : 'EN_ATTENTE';
        const status: ClientDepositStatus = VALID_STATUSES.has(rawStatus as ClientDepositStatus)
          ? (rawStatus as ClientDepositStatus)
          : 'EN_ATTENTE';
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          clientEmail: String(d.clientEmail ?? ''),
          clientName: String(d.clientName ?? ''),
          methodId: String(d.methodId ?? ''),
          methodName: String(d.methodName ?? ''),
          kind:
            d.kind === 'gateway' || d.methodId === STRIPE_GATEWAY_METHOD_ID
              ? 'gateway'
              : 'manual',
          currency: cur,
          grossAmount: Number(d.grossAmount ?? 0),
          feeAmount: Number(d.feeAmount ?? 0),
          netCreditAmount: Number(d.netCreditAmount ?? 0),
          paymentRef: String(d.paymentRef ?? ''),
          senderName: String(d.senderName ?? ''),
          note: String(d.note ?? ''),
          status,
          adminNote: String(d.adminNote ?? ''),
          requestedCurrency: WALLET_CURRENCIES.includes(d.requestedCurrency as WalletCurrency)
            ? (d.requestedCurrency as WalletCurrency)
            : cur,
          requestedCreditAmount:
            typeof d.requestedCreditAmount === 'number'
              ? d.requestedCreditAmount
              : Number(d.netCreditAmount ?? 0),
          usdReferenceAmount:
            typeof d.usdReferenceAmount === 'number' ? d.usdReferenceAmount : undefined,
          appliedDopPerUsd:
            typeof d.appliedDopPerUsd === 'number' ? d.appliedDopPerUsd : undefined,
          appliedHtgPerUsd:
            typeof d.appliedHtgPerUsd === 'number' ? d.appliedHtgPerUsd : undefined,
          clientFeeUsd: typeof d.clientFeeUsd === 'number' ? d.clientFeeUsd : undefined,
          stripeFeeUsd: typeof d.stripeFeeUsd === 'number' ? d.stripeFeeUsd : null,
          conversionFeeUsd: typeof d.conversionFeeUsd === 'number' ? d.conversionFeeUsd : null,
          merchantNetUsd: typeof d.merchantNetUsd === 'number' ? d.merchantNetUsd : null,
          presentmentCurrency:
            typeof d.presentmentCurrency === 'string' ? d.presentmentCurrency : undefined,
          presentmentAmount:
            typeof d.presentmentAmount === 'number' ? d.presentmentAmount : null,
          capturedCurrency:
            typeof d.capturedCurrency === 'string' ? d.capturedCurrency : undefined,
          capturedAmount: typeof d.capturedAmount === 'number' ? d.capturedAmount : null,
          settlementCurrency:
            typeof d.settlementCurrency === 'string' ? d.settlementCurrency : undefined,
          exchangeRate: typeof d.exchangeRate === 'number' ? d.exchangeRate : null,
          stripeSessionId:
            typeof d.stripeSessionId === 'string' ? d.stripeSessionId : undefined,
          stripePaymentIntentId:
            typeof d.stripePaymentIntentId === 'string' ? d.stripePaymentIntentId : undefined,
          stripeChargeId: typeof d.stripeChargeId === 'string' ? d.stripeChargeId : undefined,
          disputeStatus: typeof d.disputeStatus === 'string' ? d.disputeStatus : undefined,
          failureReason: typeof d.failureReason === 'string' ? d.failureReason : undefined,
          creditedAtIso: typeof d.creditedAtIso === 'string' ? d.creditedAtIso : undefined,
          refundedAtIso: typeof d.refundedAtIso === 'string' ? d.refundedAtIso : undefined,
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('clientDeposits', isFirestoreQuotaError(err), 'subscribeClientDeposits');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientDeposits error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientOrders(
  uid: string | null,
  onData: (orders: ClientOrder[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = uid
    ? query(collection(db, 'clientOrders'), where('ownerUid', '==', uid), limit(100))
    : query(collection(db, 'clientOrders'), orderBy('createdAt', 'desc'), limit(150));

  const release = registerActiveFirestoreListener(uid ? 'subscribeClientOrders' : 'subscribeAllOrdersAdmin');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clientOrders', snap.docChanges().length || snap.size, 'subscribeClientOrders');
      }
      const items: ClientOrder[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          receiptNumber: String(d.receiptNumber ?? ''),
          clientEmail: String(d.clientEmail ?? ''),
          clientName: String(d.clientName ?? ''),
          catalogItemId: String(d.catalogItemId ?? ''),
          category: normalizeServiceCategoryId(d.category),
          brand: String(d.brand ?? ''),
          productName: String(d.productName ?? ''),
          region: String(d.region ?? ''),
          hexzProductId: String(d.hexzProductId ?? ''),
          quantity: Number(d.quantity ?? 1),
          unitPrice: Number(d.unitPrice ?? 0),
          promoCode: String(d.promoCode ?? ''),
          discountAmount: Number(d.discountAmount ?? 0),
          totalAmount: Number(d.totalAmount ?? 0),
          saleCurrency: (WALLET_CURRENCIES.includes(d.saleCurrency as WalletCurrency)
            ? d.saleCurrency
            : 'USD') as WalletCurrency,
          paymentMethod: d.paymentMethod === 'STRIPE' ? 'STRIPE' : 'WALLET',
          paymentStatus:
            d.paymentStatus === 'ANNULE'
              ? 'ANNULE'
              : d.paymentStatus === 'REMBOURSE'
              ? 'REMBOURSE'
              : 'PAYE',
          fulfillmentStatus:
            d.fulfillmentStatus === 'LIVRE'
              ? 'LIVRE'
              : d.fulfillmentStatus === 'ECHEC'
              ? 'ECHEC'
              : d.fulfillmentStatus === 'EN_COURS'
              ? 'EN_COURS'
              : 'EN_ATTENTE',
          hexzOrderId: String(d.hexzOrderId ?? ''),
          hexzReferenceCode: String(d.hexzReferenceCode ?? ''),
          giftCardCode: String(d.giftCardCode ?? ''),
          deliveredCodes: Array.isArray(d.deliveredCodes)
            ? d.deliveredCodes.filter((c): c is string => typeof c === 'string')
            : [],
          targetPayloadJson: String(d.targetPayloadJson ?? ''),
          giftMessage: String(d.giftMessage ?? ''),
          fulfillmentError: String(d.fulfillmentError ?? ''),
          loyaltyPointsEarned: Number(d.loyaltyPointsEarned ?? 0),
          refundStatus:
            d.refundStatus === 'DEMANDE'
              ? 'DEMANDE'
              : d.refundStatus === 'APPROUVE'
              ? 'APPROUVE'
              : d.refundStatus === 'REJETE'
              ? 'REJETE'
              : 'AUCUN',
          refundReason: String(d.refundReason ?? ''),
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('clientOrders', isFirestoreQuotaError(err), 'subscribeClientOrders');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientOrders error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientLedger(
  uid: string,
  onData: (entries: ClientLedgerEntry[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'clientLedger'), where('ownerUid', '==', uid), limit(100));
  const release = registerActiveFirestoreListener('subscribeClientLedger');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clientLedger', snap.docChanges().length || snap.size, 'subscribeClientLedger');
      }
      const items: ClientLedgerEntry[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          currency: (WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
            ? d.currency
            : 'USD') as WalletCurrency,
          type: (d.type as ClientLedgerEntry['type']) || 'DEPOSIT',
          direction: d.direction === 'DEBIT' ? 'DEBIT' : 'CREDIT',
          amount: Number(d.amount ?? 0),
          balanceBefore: Number(d.balanceBefore ?? 0),
          balanceAfter: Number(d.balanceAfter ?? 0),
          reference: String(d.reference ?? ''),
          descriptionFr: String(d.descriptionFr ?? ''),
          descriptionEs: String(d.descriptionEs ?? ''),
          createdAtIso: tsToIso(d.createdAt),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('clientLedger', isFirestoreQuotaError(err), 'subscribeClientLedger');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientLedger error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientNotifications(
  uid: string,
  onData: (notifs: ClientNotification[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'clientNotifications'), where('ownerUid', '==', uid), limit(25));
  const release = registerActiveFirestoreListener('subscribeClientNotifications');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clientNotifications', snap.docChanges().length || snap.size, 'subscribeClientNotifications');
      }
      const items: ClientNotification[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          kind: (d.kind as ClientNotification['kind']) || 'order',
          titleFr: String(d.titleFr ?? ''),
          titleEs: String(d.titleEs ?? ''),
          bodyFr: String(d.bodyFr ?? ''),
          bodyEs: String(d.bodyEs ?? ''),
          read: Boolean(d.read),
          linkView: String(d.linkView ?? ''),
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('clientNotifications', isFirestoreQuotaError(err), 'subscribeClientNotifications');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientNotifications error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeClientSessions(
  uid: string,
  onData: (sessions: ClientSession[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'clients', uid, 'sessions'), where('ownerUid', '==', uid), limit(25));
  const release = registerActiveFirestoreListener('subscribeClientSessions');
  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('sessions', snap.docChanges().length || snap.size, 'subscribeClientSessions');
      }
      const items: ClientSession[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          deviceLabel: String(d.deviceLabel ?? ''),
          browserLabel: String(d.browserLabel ?? ''),
          platformLabel: String(d.platformLabel ?? ''),
          isPwa: Boolean(d.isPwa),
          active: Boolean(d.active),
          lastSeenAtIso: String(d.lastSeenAtIso ?? ''),
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => Date.parse(b.lastSeenAtIso) - Date.parse(a.lastSeenAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('sessions', isFirestoreQuotaError(err), 'subscribeClientSessions');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeClientSessions error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

// ==================== CLIENT MUTATIONS ====================

export async function updateClientPreferences(
  uid: string,
  patch: Partial<
    Pick<
      ClientProfile,
      'displayName' | 'phone' | 'country' | 'language' | 'theme' | 'preferredCurrency'
    >
  >
): Promise<void> {
  const path = `clients/${uid}`;
  try {
    const cleanPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.displayName !== undefined) cleanPatch.displayName = clamp(patch.displayName, 120) || 'Client';
    if (patch.phone !== undefined) cleanPatch.phone = clamp(patch.phone, 40);
    if (patch.country !== undefined) cleanPatch.country = clamp(patch.country, 80);
    if (patch.language !== undefined) cleanPatch.language = patch.language;
    if (patch.theme !== undefined) cleanPatch.theme = patch.theme;
    if (patch.preferredCurrency !== undefined) cleanPatch.preferredCurrency = patch.preferredCurrency;

    await updateDoc(doc(db, 'clients', uid), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateClientSecurityPin(
  uid: string,
  hasSecurityPin: boolean,
  securityPinHash: string
): Promise<void> {
  const path = `clients/${uid}`;
  try {
    await updateDoc(doc(db, 'clients', uid), {
      hasSecurityPin,
      securityPinHash: clamp(securityPinHash, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function claimReferralCodeForClient(
  uid: string,
  referralCodeInput: string
): Promise<void> {
  const raw = referralCodeInput.trim();
  if (!validReferralCode(raw)) {
    throw new Error('Code de parrainage invalide.');
  }
  const code = raw.toUpperCase();
  const refSnap = await getDoc(doc(db, 'referralCodes', code));
  if (!refSnap.exists()) {
    throw new Error('Code de parrainage introuvable. Vérifiez que votre parrain a activé son compte.');
  }
  const ownerUid = referralOwner(code, refSnap.data());
  if (!ownerUid) throw new Error('Code de parrainage invalide.');
  if (ownerUid === uid) {
    throw new Error('Vous ne pouvez pas utiliser votre propre code de parrainage.');
  }
  const path = `clients/${uid}`;
  try {
    await updateDoc(doc(db, 'clients', uid), {
      referredByUid: code,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function requestClientAccountDeletion(
  uid: string,
  reason: string
): Promise<void> {
  const path = `clients/${uid}`;
  try {
    await updateDoc(doc(db, 'clients', uid), {
      accountStatus: 'SUPPRESSION_DEMANDEE',
      deletionReason: clamp(reason, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeClientSession(uid: string, sessionId: string): Promise<void> {
  const path = `clients/${uid}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'clients', uid, 'sessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function markClientNotificationRead(notifId: string): Promise<void> {
  const path = `clientNotifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'clientNotifications', notifId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function submitDepositRequest(params: {
  uid: string;
  clientEmail: string;
  clientName: string;
  method: DepositMethod;
  grossAmount: number;
  feeAmount: number;
  netCreditAmount: number;
  paymentRef: string;
  senderName: string;
  note: string;
  idempotencyKey?: string;
}): Promise<string> {
  if (params.method.kind === 'gateway' || params.method.id === STRIPE_GATEWAY_METHOD_ID) {
    throw new Error('Utilisez le paiement sécurisé Stripe Checkout pour cette méthode.');
  }
  const methodId = params.method.id;
  if (params.method.kind !== 'manual' || !/^[a-zA-Z0-9_-]{1,80}$/.test(methodId)) {
    throw new Error('Méthode de dépôt invalide.');
  }
  const key = params.idempotencyKey ?? generateCheckoutIdempotencyKey();
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(key) || params.paymentRef.trim().length > 120 ||
      params.senderName.trim().length > 120 || params.note.trim().length > 300) {
    throw new Error('Référence ou informations de dépôt invalides.');
  }
  const depositId = sanitizeId(`dep-${params.uid.slice(0, 8)}-${key}`);
  const depositRef = doc(db, 'clientDeposits', depositId);
  const request = {
    ownerUid: params.uid,
    clientEmail: clamp(params.clientEmail, 254),
    clientName: clamp(params.clientName, 120) || 'Client E-TOPUP',
    methodId,
    methodName: clamp(params.method.nameFr, 80),
    currency: params.method.currency,
    grossAmount: params.grossAmount,
    feeAmount: params.feeAmount,
    netCreditAmount: params.netCreditAmount,
    paymentRef: clamp(params.paymentRef, 120),
    senderName: clamp(params.senderName, 120),
    note: clamp(params.note, 300),
  };
  const path = `clientDeposits/${depositId}`;
  try {
    await runTransaction(db, async (tx) => {
      const settings = await tx.get(doc(db, 'storeSettings', 'public'));
      // Mirror the storefront fallback only for a genuinely empty visible catalogue.
      // A failed read must never be interpreted as a missing method.
      const fallback = DEFAULT_DEPOSIT_METHODS.find(m => m.id === methodId && m.kind === 'manual');
      const useDefault = fallback && (await getDocsFromServer(query(
        collection(db, 'depositMethods'), where('visibleInClient', '==', true), limit(1)
      ))).empty;
      const method = useDefault ? fallback : (await tx.get(doc(db, 'depositMethods', methodId))).data();
      assertManualDepositQuote(params, method, settings.data()?.activeCurrencies);
      tx.set(depositRef, {
        ...request,
        status: 'EN_ATTENTE',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return depositId;
  } catch (err) {
    // A second create cannot overwrite a pending deposit. Resolve an uncertain
    // first commit from the server only, never from the local Firestore cache.
    if (params.idempotencyKey) {
      const saved = await getDocFromServer(depositRef).catch(() => undefined);
      const data = saved?.data();
      if (data) {
        if ((data.kind !== undefined && data.kind !== 'manual') ||
            !Object.entries(request).every(([field, value]) => data[field] === value)) {
          throw new Error('Cette référence correspond à une autre demande de dépôt.');
        }
        if (data.status === 'EN_ATTENTE' || data.status === 'APPROUVE') return depositId;
        throw new Error('Cette demande de dépôt est clôturée. Vérifiez son historique.');
      }
    }
    if (err instanceof Error && /Dépôt non enregistré|Montant invalide/.test(err.message)) throw err;
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function lookupPromoCode(codeRaw: string): Promise<PromoCode | null> {
  const code = checkoutPromoCode(codeRaw);
  if (!code) return null;
  try {
    const snap = await getDoc(doc(db, 'promoCodes', code));
    recordFirestoreRead('promoCodes', 1, 'lookupPromoCode');
    if (!snap.exists()) return null;
    return readCheckoutPromo(code, snap.data());
  } catch {
    return null;
  }
}

export async function createClientOrderAtomic(params: {
  uid: string;
  clientEmail: string;
  clientName: string;
  item: PublicCatalogItem;
  saleCurrency: WalletCurrency;
  quantity: number;
  unitPrice: number;
  promo: PromoCode | null;
  discountAmount: number;
  totalAmount: number;
  currentWalletBalance: number;
  profile: ClientProfile;
  settings: StoreSettings;
  idempotencyKey?: string;
  targetPayload?: Record<string, string>;
  giftMessage?: string;
}): Promise<{
  orderId: string;
  receiptNumber: string;
  alreadyExists?: boolean;
  autoFulfillAllowed: boolean;
  existingHexzOrderId?: string;
  existingFulfillmentStatus?: string;
  existingRefundStatus?: string;
  existingHexzProductId?: string;
}> {
  const promoCode = checkoutPromoCode(params.promo?.code);
  if (params.promo && !promoCode) {
    throw new CheckoutValidationError('PROMO_INVALID', 'Code promotionnel invalide.');
  }
  const attemptKey = params.idempotencyKey || generateCheckoutIdempotencyKey();
  const orderId = buildDeterministicOrderId(params.uid, attemptKey);
  const receiptNumber = `ETP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(
    1000 + Math.random() * 9000
  )}`;
  const walletId = `${params.uid}_${params.saleCurrency}`;

  let totalReads = 0;
  let totalWrites = 0;

  try {
    const txResult = await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'clientOrders', orderId);
      // A direct get of a missing order is forbidden. Only probe this owner's
      // exact key. The immutable ledger entry with the same ID prevents a second
      // debit even if another transaction wins after the query.
      const matches = await getDocsFromServer(query(
        collection(db, 'clientOrders'),
        where('ownerUid', '==', params.uid),
        where(documentId(), '>=', orderId),
        where(documentId(), '<=', orderId),
        limit(1)
      ));
      totalReads += 1;
      if (!matches.empty) {
        const existingOrderSnap = await tx.get(orderRef);
        totalReads += 1;
        if (!existingOrderSnap.exists()) {
          throw new CheckoutValidationError('ORDER_CONFLICT', 'Cette commande ne peut pas être reprise.');
        }
        const existingData = existingOrderSnap.data();
        // Bind every retry to the original purchase before returning any receipt.
        if (existingData.paymentMethod !== 'WALLET' || existingData.paymentStatus !== 'PAYE' ||
            typeof existingData.receiptNumber !== 'string' || existingData.receiptNumber.trim().length < 3 ||
            existingData.receiptNumber.length > 64) {
          throw new CheckoutValidationError('ORDER_CONFLICT', 'Cette commande ne peut pas être reprise.');
        }
        if (existingData.ownerUid !== params.uid || existingData.catalogItemId !== params.item.id ||
            existingData.promoCode !== promoCode ||
            existingData.saleCurrency !== params.saleCurrency || existingData.quantity !== params.quantity ||
            existingData.unitPrice !== params.unitPrice || existingData.discountAmount !== params.discountAmount ||
            existingData.totalAmount !== params.totalAmount ||
            !matchesStoredTarget(params.targetPayload, existingData.targetPayloadJson) ||
            existingData.giftMessage !== clamp(params.giftMessage, 140)) {
          throw new CheckoutValidationError(
            existingData.promoCode || params.promo ? 'PROMO_INVALID' : 'ORDER_CONFLICT',
            'Cette référence correspond à une autre commande.'
          );
        }
        let autoFulfillAllowed = false;
        if (existingData.hexzProductId && !existingData.hexzOrderId && existingData.refundStatus === 'AUCUN' &&
            ['EN_ATTENTE', 'EN_COURS'].includes(existingData.fulfillmentStatus)) {
          const publicSettings = await tx.get(doc(db, 'storeSettings', 'public'));
          totalReads += 1;
          autoFulfillAllowed = publicSettings.data()?.autoFulfillHexz === true;
        }
        return {
          orderId,
          receiptNumber: existingData.receiptNumber,
          autoFulfillAllowed,
          alreadyExists: true,
          existingHexzOrderId: String(existingData?.hexzOrderId ?? ''),
          existingFulfillmentStatus: String(existingData.fulfillmentStatus ?? ''),
          existingRefundStatus: String(existingData.refundStatus ?? ''),
          existingHexzProductId: String(existingData.hexzProductId ?? ''),
        };
      }

      const catalogRef = doc(db, 'publicCatalog', params.item.id);
      const settingsRef = doc(db, 'storeSettings', 'public');
      const walletRef = doc(db, 'clientWallets', walletId);
      const clientRef = doc(db, 'clients', params.uid);
      const promoRef = promoCode ? doc(db, 'promoCodes', promoCode) : null;

      const [catalogSnap, settingsSnap, walletSnap, clientSnap, promoSnap] = await Promise.all([
        tx.get(catalogRef),
        tx.get(settingsRef),
        tx.get(walletRef),
        tx.get(clientRef),
        promoRef ? tx.get(promoRef) : Promise.resolve(null),
      ]);
      totalReads += promoRef ? 5 : 4;

      const serverItem = catalogSnap.exists()
        ? mapPublicCatalogDoc(catalogSnap.id, catalogSnap.data() as Record<string, unknown>)
        : null;
      const serverSettings = settingsSnap.exists()
        ? mapStoreSettingsDoc(settingsSnap.data() as Record<string, unknown>)
        : { ...DEFAULT_STORE_SETTINGS, autoFulfillHexz: false };
      const walletData = walletSnap.data();
      if (walletSnap.exists() && (walletData?.ownerUid !== params.uid ||
          walletData.currency !== params.saleCurrency || typeof walletData.balance !== 'number')) {
        throw new CheckoutValidationError('INVALID_BALANCE', 'Portefeuille incohérent avec la commande.');
      }
      const serverWalletBalance = walletData?.balance ?? 0;
      const profileData = clientSnap.data();
      // Check the persisted status before the display mapper can default it to ACTIF.
      if (!profileData || profileData.uid !== params.uid ||
          !['ACTIF', 'SUSPENDU', 'SUPPRESSION_DEMANDEE'].includes(profileData.accountStatus)) {
        throw new CheckoutValidationError('INVALID_PROFILE', 'Profil client absent ou incohérent.');
      }
      const serverProfile = mapClientProfileDoc(clientSnap.id, profileData);
      const serverPromo = readCheckoutPromo(promoCode, promoSnap?.data());

      const validated = validateServerOrderTransactionInputs({
        serverItem,
        serverWalletExists: walletSnap.exists(),
        serverWalletBalance,
        serverSettings,
        serverPromo,
        requestedPromoCode: promoCode || null,
        saleCurrency: params.saleCurrency,
        quantity: params.quantity,
        expectedUnitPrice: params.unitPrice,
        expectedTotalAmount: params.totalAmount,
        accountStatus: serverProfile.accountStatus,
      });

      if (params.promo && (!validated.validatedPromo || params.discountAmount !== validated.serverDiscountAmount)) {
        throw new CheckoutValidationError('PROMO_INVALID', 'La remise a changé. Veuillez vérifier la commande.');
      }
      const liveItem = serverItem!;
      let targetPayloadJson: string;
      try {
        targetPayloadJson = validateTarget(params.targetPayload, liveItem).targetPayloadJson;
      } catch (error) {
        if (error instanceof TargetError) throw new CheckoutValidationError('INVALID_TARGET', error.message);
        throw error;
      }
      // Display defaults must never reopen a referral window or infer an unpaid bonus.
      const referralCode = typeof profileData.referredByUid === 'string' ? profileData.referredByUid : '';
      const referralEval = evaluateReferralBonusEligibility({
        referredByUid: referralCode,
        referralRewarded: profileData.referralRewarded !== false,
        accountCreatedAtMs: profileData.createdAt instanceof Timestamp ? profileData.createdAt.toMillis() : NaN,
        orderCreatedAtMs: Date.now(),
        orderTotalAmount: validated.serverTotalAmount,
        orderCurrency: params.saleCurrency,
        settings: serverSettings,
      });
      // The buyer can read the referral code, never the sponsor's private profile.
      // The atomic update below requires an existing sponsor and uses increment.
      let qualifiedSponsorUid = '';
      if (referralEval.eligible && referralEval.bonusUsdPoints > 0 && validReferralCode(referralCode)) {
        const refDoc = await tx.get(doc(db, 'referralCodes', referralCode));
        totalReads += 1;
        const ownerUid = referralOwner(referralCode, refDoc.data());
        if (ownerUid && ownerUid !== params.uid) qualifiedSponsorUid = ownerUid;
      }

      const productId = clamp(liveItem.hexzProductId, 128);
      // Match the delivery route. Display defaults cannot authorize fulfillment.
      const hasHexzAuto = Boolean(productId) && settingsSnap.data()?.autoFulfillHexz === true;
      const fulfillmentStatus = hasHexzAuto ? 'EN_COURS' : 'EN_ATTENTE';
      let writesInTx = 0;

      // 1. Update independent currency wallet balance
      tx.update(walletRef, {
        balance: validated.serverBalanceAfter,
        lastTxId: orderId,
        updatedAt: serverTimestamp(),
      });
      writesInTx += 1;

      // 2. Create immutable ledger entry (docId === orderId so rules verify clientOrders existsAfter)
      tx.set(doc(db, 'clientLedger', orderId), {
        ownerUid: params.uid,
        currency: params.saleCurrency,
        type: 'PURCHASE',
        direction: 'DEBIT',
        amount: validated.serverTotalAmount,
        balanceBefore: validated.serverBalanceBefore,
        balanceAfter: validated.serverBalanceAfter,
        reference: receiptNumber,
        descriptionFr: `Achat ${liveItem.productName} (x${params.quantity})`,
        descriptionEs: `Compra ${liveItem.productName} (x${params.quantity})`,
        createdAt: serverTimestamp(),
      });
      writesInTx += 1;

      // 3. Create client order using server-verified pricing
      tx.set(orderRef, {
        ownerUid: params.uid,
        receiptNumber,
        clientEmail: clamp(serverProfile.email, 254),
        clientName: clamp(serverProfile.displayName, 120) || 'Client E-TOPUP',
        catalogItemId: liveItem.id,
        category: liveItem.category,
        brand: clamp(liveItem.brand, 80),
        productName: clamp(liveItem.productName, 140),
        region: clamp(liveItem.region, 80),
        hexzProductId: productId,
        quantity: params.quantity,
        unitPrice: validated.serverUnitPrice,
        promoCode: validated.validatedPromo ? validated.validatedPromo.code : '',
        discountAmount: validated.serverDiscountAmount,
        totalAmount: validated.serverTotalAmount,
        saleCurrency: params.saleCurrency,
        paymentMethod: 'WALLET',
        paymentStatus: 'PAYE',
        fulfillmentStatus,
        hexzOrderId: '',
        hexzReferenceCode: '',
        giftCardCode: '',
        deliveredCodes: [],
        targetPayloadJson,
        giftMessage: clamp(params.giftMessage, 140),
        fulfillmentError: '',
        loyaltyPointsEarned: validated.loyaltyPointsEarned,
        refundStatus: 'AUCUN',
        refundReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      writesInTx += 1;

      // 4. Credit 1% loyalty points strictly in matching currency bucket
      if (validated.loyaltyPointsEarned > 0 || Boolean(qualifiedSponsorUid)) {
        const currentBucket = getClientLoyaltyPointsByCurrency(serverProfile, params.saleCurrency);
        const bucketField =
          params.saleCurrency === 'USD'
            ? 'loyaltyPointsUsd'
            : params.saleCurrency === 'DOP'
            ? 'loyaltyPointsDop'
            : 'loyaltyPointsHtg';

        const clientUpdatePayload: Record<string, unknown> = {
          [bucketField]: currentBucket + validated.loyaltyPointsEarned,
          lastOrderId: orderId,
          updatedAt: serverTimestamp(),
        };
        if (qualifiedSponsorUid) {
          clientUpdatePayload.referralRewarded = true;
        }
        tx.update(clientRef, clientUpdatePayload);
        writesInTx += 1;
      }

      // 4b. Award sponsor $0.10 USD (10 USD points) atomically if referral qualified
      if (qualifiedSponsorUid) {
        tx.update(doc(db, 'clients', qualifiedSponsorUid), {
          loyaltyPointsUsd: increment(referralEval.bonusUsdPoints),
          lastReferralOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
        const minUsdLabel = serverSettings.referralMinOrderUsd ?? 10;
        const winDaysLabel = serverSettings.referralWindowDays || 7;
        tx.set(doc(db, 'clientNotifications', sanitizeId(`notif-ref-${orderId}`)), {
          ownerUid: qualifiedSponsorUid,
          kind: 'loyalty',
          titleFr: `Bonus parrainage +${referralEval.bonusUsd.toFixed(2)} USD`,
          titleEs: `Bono de referido +${referralEval.bonusUsd.toFixed(2)} USD`,
          bodyFr: `Votre filleul a passé une commande > ${minUsdLabel} USD dans les ${winDaysLabel} jours (+${referralEval.bonusUsdPoints} pts USD).`,
          bodyEs: `Tu referido realizó un pedido > ${minUsdLabel} USD dentro de ${winDaysLabel} días (+${referralEval.bonusUsdPoints} pts USD).`,
          read: false,
          linkView: 'rewards',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        writesInTx += 2;
      }

      // 5. Increment promo code usedCount if applied
      if (validated.validatedPromo && promoRef) {
        tx.update(promoRef, {
          usedCount: validated.validatedPromo.usedCount + 1,
          lastOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
        writesInTx += 1;
      }

      // 6. Create notification for buyer
      const notifId = sanitizeId(`notif-${orderId}`);
      tx.set(doc(db, 'clientNotifications', notifId), {
        ownerUid: params.uid,
        kind: 'order',
        titleFr: `Commande ${receiptNumber} confirmée`,
        titleEs: `Pedido ${receiptNumber} confirmado`,
        bodyFr: `${liveItem.productName} payé (${validated.serverTotalAmount} ${params.saleCurrency}).`,
        bodyEs: `${liveItem.productName} pagado (${validated.serverTotalAmount} ${params.saleCurrency}).`,
        read: false,
        linkView: 'orders',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      writesInTx += 1;

      totalWrites = writesInTx;
      return {
        orderId,
        receiptNumber,
        alreadyExists: false,
        autoFulfillAllowed: hasHexzAuto,
        existingFulfillmentStatus: fulfillmentStatus,
        existingRefundStatus: 'AUCUN',
        existingHexzProductId: productId,
        existingHexzOrderId: '',
      };
    });

    recordFirestoreRead('clientOrders', totalReads, 'createClientOrderAtomic_tx');
    if (totalWrites > 0) {
      recordFirestoreWrite('clientOrders', totalWrites, 'createClientOrderAtomic_tx');
    }
    return txResult;
  } catch (err) {
    if (totalReads > 0) {
      recordFirestoreRead('clientOrders', totalReads, 'createClientOrderAtomic_tx');
    }
    recordFirestoreError('clientOrders', isFirestoreQuotaError(err), 'createClientOrderAtomic_tx');
    if (err instanceof Error && err.name === 'CheckoutValidationError') {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${orderId}`);
  }
}

export async function convertLoyaltyPointsAtomic(params: {
  uid: string;
  pointsToRedeem: number;
  currentCurrencyLoyaltyPoints: number;
  currency: WalletCurrency;
  currentWalletBalance: number;
  settings: StoreSettings;
}): Promise<number> {
  const creditAmount = computeLoyaltyConversionCredit(
    params.pointsToRedeem,
    params.currency,
    params.settings
  );
  if (
    !WALLET_CURRENCIES.includes(params.currency) || creditAmount <= 0 ||
    params.pointsToRedeem < MIN_LOYALTY_REDEEM_POINTS ||
    params.pointsToRedeem > params.currentCurrencyLoyaltyPoints
  ) {
    throw new Error('Points insuffisants pour cette conversion.');
  }

  const txId = sanitizeId(`loy-${params.uid.slice(0, 6)}-${Date.now()}`);
  const walletId = `${params.uid}_${params.currency}`;
  const bucketField =
    params.currency === 'USD'
      ? 'loyaltyPointsUsd'
      : params.currency === 'DOP'
      ? 'loyaltyPointsDop'
      : 'loyaltyPointsHtg';

  const clientRef = doc(db, 'clients', params.uid);
  const walletRef = doc(db, 'clientWallets', walletId);
  try {
    await runTransaction(db, async (batch) => {
      const [profileSnapshot, walletSnapshot, settingsSnapshot] = await Promise.all([
        batch.get(clientRef),
        batch.get(walletRef),
        batch.get(doc(db, 'storeSettings', 'public')),
      ]);
      const client = profileSnapshot.data();
      const wallet = walletSnapshot.data();
      if (!client || client.uid !== params.uid || client.accountStatus !== 'ACTIF') {
        throw new Error('Profil indisponible pour cette conversion.');
      }
      // Recheck the confirmed amount on every retry, including when settings were deleted.
      const settings = settingsSnapshot.data();
      const rate = settings?.loyaltyRedeemPtsPerUnit;
      if ((settings && Object.hasOwn(settings, 'loyaltyRedeemPtsPerUnit') &&
          (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0)) ||
          computeLoyaltyConversionCredit(params.pointsToRedeem, params.currency, settings) !== creditAmount) {
        throw new Error('Taux de conversion modifié ou invalide. Actualisez avant de confirmer.');
      }
      if (!wallet || wallet.ownerUid !== params.uid || wallet.currency !== params.currency ||
          !Number.isSafeInteger(params.pointsToRedeem) || !Number.isFinite(creditAmount) ||
          !Number.isFinite(wallet.balance) || wallet.balance !== params.currentWalletBalance ||
          !Number.isSafeInteger(client[bucketField]) || client[bucketField] !== params.currentCurrencyLoyaltyPoints) {
        throw new Error('Solde ou points modifiés. Actualisez avant de confirmer.');
      }
      const balanceAfter = creditBalance(wallet.balance, creditAmount);
      batch.update(clientRef, {
        [bucketField]: params.currentCurrencyLoyaltyPoints - params.pointsToRedeem,
        lastLoyaltyTxId: txId,
        lastLoyaltyCurrency: params.currency,
        updatedAt: serverTimestamp(),
      });
      batch.update(walletRef, {
        balance: balanceAfter,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'clientLedger', txId), {
        ownerUid: params.uid,
        currency: params.currency,
        type: 'LOYALTY_CONVERSION',
        direction: 'CREDIT',
        amount: creditAmount,
        balanceBefore: params.currentWalletBalance,
        balanceAfter,
        reference: `${params.pointsToRedeem} PTS ${params.currency}`,
        descriptionFr: `Conversion fidélité (${params.pointsToRedeem} pts -> ${creditAmount} ${params.currency})`,
        descriptionEs: `Conversión fidelidad (${params.pointsToRedeem} pts -> ${creditAmount} ${params.currency})`,
        createdAt: serverTimestamp(),
      });
    });
    return creditAmount;
  } catch (err) {
    if (err instanceof Error && /Solde ou points modifiés|Montant invalide|Taux de conversion modifié|Profil indisponible pour cette conversion/.test(err.message)) throw err;
    handleFirestoreError(err, OperationType.WRITE, `clientLedger/${txId}`);
  }
}

export async function requestClientOrderRefund(
  orderId: string,
  reason: string
): Promise<void> {
  const path = `clientOrders/${orderId}`;
  try {
    await updateDoc(doc(db, 'clientOrders', orderId), {
      refundStatus: 'DEMANDE',
      refundReason: clamp(reason, 300) || 'Demande client',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ==================== CLIENT SERVER API CALLS ====================

export async function validateClientPlayerId(
  user: User,
  payload: { productId: string; targetPayload: Record<string, string> }
): Promise<{ sandbox: boolean; validation: HexzPlayerValidationResult }> {
  const token = await user.getIdToken();
  const res = await fetch('/api/client/hexz/player/validate', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as {
    sandbox?: boolean;
    validation?: HexzPlayerValidationResult;
    error?: string;
  };
  if (!res.ok || !json.validation) {
    throw new Error(json.error || 'Vérification joueur impossible.');
  }
  return { sandbox: Boolean(json.sandbox), validation: json.validation };
}

export async function fulfillClientOrderServer(
  user: User,
  orderId: string
): Promise<{
  ok: boolean;
  manualFulfillment?: boolean;
  fulfillmentStatus: string;
  hexzOrder?: HexzOrderDetail | null;
}> {
  const token = await user.getIdToken();
  const res = await fetch(`/api/client/orders/${encodeURIComponent(orderId)}/fulfill`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({}),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    manualFulfillment?: boolean;
    fulfillmentStatus?: string;
    hexzOrder?: HexzOrderDetail | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || 'Livraison fournisseur échouée.');
  }
  return {
    ok: true,
    manualFulfillment: json.manualFulfillment,
    fulfillmentStatus: json.fulfillmentStatus || 'EN_ATTENTE',
    hexzOrder: json.hexzOrder ?? null,
  };
}

export async function syncClientOrderServer(
  user: User,
  orderId: string
): Promise<{ fulfillmentStatus: string; hexzOrder: HexzOrderDetail | null }> {
  const token = await user.getIdToken();
  const res = await fetch(`/api/client/orders/${encodeURIComponent(orderId)}/sync`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({}),
  });
  const json = (await res.json()) as {
    fulfillmentStatus?: string;
    hexzOrder?: HexzOrderDetail | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || 'Synchronisation statut impossible.');
  }
  return {
    fulfillmentStatus: json.fulfillmentStatus || 'EN_ATTENTE',
    hexzOrder: json.hexzOrder ?? null,
  };
}

export async function fetchClientOtpStatus(user: User): Promise<OtpSecurityStatus> {
  const token = await user.getIdToken();
  const res = await fetch('/api/client/security/otp-status', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  const json = (await res.json()) as OtpSecurityStatus & { error?: string };
  if (!res.ok) {
    throw new Error(json.error || 'Impossible de vérifier la configuration OTP.');
  }
  return json;
}

// ==================== ADMIN STOREFRONT OPERATIONS ====================

export async function saveStoreSettingsAdmin(settings: StoreSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'storeSettings', 'public'), {
      isPublic: settings.isPublic,
      activeCurrencies: settings.activeCurrencies,
      dopPerUsd: settings.dopPerUsd,
      htgPerUsd: settings.htgPerUsd,
      whatsappNumber: clamp(settings.whatsappNumber, 40),
      supportEmail: clamp(settings.supportEmail, 254),
      promoBannerActive: settings.promoBannerActive,
      promoBannerFr: clamp(settings.promoBannerFr, 240),
      promoBannerEs: clamp(settings.promoBannerEs, 240),
      loyaltyCashbackPercent: Math.max(0, Math.min(10, Number(settings.loyaltyCashbackPercent ?? 1))),
      loyaltyRedeemPtsPerUnit: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      referralBonusUsd: Math.max(0, Math.min(50, Number(settings.referralBonusUsd ?? 0.1))),
      referralMinOrderUsd: Math.max(0, Math.min(1000, Number(settings.referralMinOrderUsd ?? 10))),
      referralWindowDays: Math.max(1, Math.min(365, Math.round(settings.referralWindowDays ?? 7))),
      loyaltyEarnPerUsd: Math.max(0, Number(settings.loyaltyCashbackPercent ?? 1)),
      loyaltyRedeemPtsPerUsd: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      loyaltyRedeemPtsPerDop: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      loyaltyRedeemPtsPerHtg: Math.max(1, Number(settings.loyaltyRedeemPtsPerUnit ?? 100)),
      referralBonusPts: Math.max(0, Math.round((settings.referralBonusUsd ?? 0.1) * 100)),
      autoFulfillHexz: settings.autoFulfillHexz,
      pricingPercentMargin: Math.max(0, Math.min(300, Number(settings.pricingPercentMargin ?? 11))),
      pricingFixedMarginUsd: Math.max(0, Math.min(500, Number(settings.pricingFixedMarginUsd ?? 0))),
      pricingRoundingMode: settings.pricingRoundingMode || 'half_dollar',
      pricingRegionRulesJson: serializePricingRegionRules(settings.pricingRegionRules || []),
      ...(settings.lastHexzSyncAtIso ? { lastHexzSyncAtIso: clamp(settings.lastHexzSyncAtIso, 64) } : {}),
      ...(typeof settings.lastSyncTotalProducts === 'number'
        ? { lastSyncTotalProducts: Math.max(0, Math.round(settings.lastSyncTotalProducts)) }
        : {}),
      ...(typeof settings.lastSyncTopupCount === 'number'
        ? { lastSyncTopupCount: Math.max(0, Math.round(settings.lastSyncTopupCount)) }
        : {}),
      ...(typeof settings.lastSyncGiftCardCount === 'number'
        ? { lastSyncGiftCardCount: Math.max(0, Math.round(settings.lastSyncGiftCardCount)) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storeSettings/public');
  }
}

export async function saveDepositMethodAdmin(method: DepositMethod): Promise<void> {
  const id = sanitizeId(method.id, 'method');
  try {
    await setDoc(doc(db, 'depositMethods', id), {
      code: clamp(method.code, 40),
      nameFr: clamp(method.nameFr, 80),
      nameEs: clamp(method.nameEs, 80),
      kind: method.kind,
      currency: method.currency,
      minAmount: method.minAmount,
      maxAmount: method.maxAmount,
      feePercent: method.feePercent,
      feeFixed: method.feeFixed,
      instructionsFr: clamp(method.instructionsFr, 400),
      instructionsEs: clamp(method.instructionsEs, 400),
      accountLabel: clamp(method.accountLabel, 80),
      accountValue: clamp(method.accountValue, 120),
      active: method.active,
      isConfigured: method.isConfigured,
      visibleInClient: method.visibleInClient,
      sortOrder: Math.round(method.sortOrder),
      updatedAt: serverTimestamp(),
    });
    invalidateStorefrontCache();
    await touchStoreSettingsUpdatedAtAdmin();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `depositMethods/${id}`);
  }
}

function buildPublicCatalogWritePayload(item: PublicCatalogItem) {
  const minQty = Math.max(1, Math.min(100, Math.round(item.minQuantity || 1)));
  const maxQty = Math.max(minQty, Math.min(500, Math.round(item.maxQuantity || minQty)));
  return {
    category: item.category,
    brand: clamp(item.brand, 80) || 'Autre',
    productName: clamp(item.productName, 140) || 'Produit',
    badgeEmoji: clamp(item.badgeEmoji, 16) || '🎁',
    logoUrl: clamp(item.logoUrl, 400),
    faceValue: item.faceValue,
    currency: clamp(item.currency, 12) || 'USD',
    faceCurrency: clamp(item.faceCurrency || item.currency, 16) || 'USD',
    region: clamp(item.region, 80) || 'US',
    hexzProductId: clamp(item.hexzProductId, 128),
    hexzFamilyId: clamp(item.hexzFamilyId, 80),
    hexzSection: clamp(item.hexzSection, 40),
    hexzType: clamp(item.hexzType || item.hexzSection, 40),
    priceUsd: Math.max(0, item.priceUsd),
    priceDop: Math.max(0, item.priceDop),
    priceHtg: Math.max(0, item.priceHtg),
    promoPriceUsd: item.promoPriceUsd,
    promoPriceDop: item.promoPriceDop,
    promoPriceHtg: item.promoPriceHtg,
    isPromo: item.isPromo,
    isPopular: item.isPopular,
    isNew: item.isNew,
    inStock: item.inStock,
    availableStock:
      typeof item.availableStock === 'number' && Number.isFinite(item.availableStock)
        ? Math.max(0, item.availableStock)
        : null,
    published: item.published,
    customPriceOverride: Boolean(item.customPriceOverride),
    hexzRemoved: Boolean(item.hexzRemoved),
    requiresTarget: item.requiresTarget,
    targetFields: item.targetFields.slice(0, 6),
    targetSchemaJson: serializeTargetSchema(item.targetSchema || []),
    targetFieldLabelFr: clamp(item.targetFieldLabelFr, 100),
    targetFieldLabelEs: clamp(item.targetFieldLabelEs, 100),
    acceptsGiftMessage: item.acceptsGiftMessage,
    descriptionFr: clamp(item.descriptionFr, 400),
    descriptionEs: clamp(item.descriptionEs, 400),
    instructionsFr: clamp(item.instructionsFr, 400),
    instructionsEs: clamp(item.instructionsEs, 400),
    minQuantity: minQty,
    maxQuantity: maxQty,
    updatedAt: serverTimestamp(),
  };
}

function buildPublicPlatformWritePayload(p: PublicPlatform) {
  const productCount = Math.max(0, Math.min(20000, Math.round(p.productCount)));
  const inStockCount = Math.max(0, Math.min(productCount, Math.round(p.inStockCount)));
  return {
    category: p.category,
    familyId: clamp(p.familyId, 80) || 'other',
    brand: clamp(p.brand, 80) || 'Autre',
    logoUrl: clamp(p.logoUrl, 400),
    badgeEmoji: clamp(p.badgeEmoji, 16) || '🎮',
    regions: (p.regions || []).slice(0, 80),
    sections: (p.sections || []).slice(0, 10),
    faceCurrencies: (p.faceCurrencies || []).slice(0, 20),
    productCount,
    inStockCount,
    minPriceUsd: p.minPriceUsd,
    minPriceDop: p.minPriceDop,
    minPriceHtg: p.minPriceHtg,
    published: p.published,
    updatedAt: serverTimestamp(),
  };
}

function buildAdminHexzWritePayload(a: AdminHexzItem) {
  return {
    publicItemId: clamp(a.publicItemId, 128),
    hexzProductId: clamp(a.hexzProductId, 128),
    sku: clamp(a.sku, 120),
    category: a.category,
    familyId: clamp(a.familyId, 80),
    familyName: clamp(a.familyName, 80),
    productName: clamp(a.productName, 140),
    region: clamp(a.region, 80),
    section: clamp(a.section, 40),
    hexzType: clamp(a.hexzType, 40),
    supplierPriceUsd:
      typeof a.supplierPriceUsd === 'number' && Number.isFinite(a.supplierPriceUsd)
        ? Math.max(0, a.supplierPriceUsd)
        : null,
    supplierCurrency: clamp(a.supplierCurrency, 16) || 'USD',
    availableStock:
      typeof a.availableStock === 'number' && Number.isFinite(a.availableStock)
        ? Math.max(0, a.availableStock)
        : null,
    inStock: Boolean(a.inStock),
    hexzStatus: clamp(a.hexzStatus, 40),
    hexzRemoved: Boolean(a.hexzRemoved),
    hexzUpdatedAt: clamp(a.hexzUpdatedAt, 64),
    priceUpdatedAt: clamp(a.priceUpdatedAt, 64),
    lastSyncedAtIso: clamp(a.lastSyncedAtIso, 64) || new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
}

type BatchedMutationOp =
  | { kind: 'set'; path: [string, string]; data: Record<string, unknown> }
  | { kind: 'update'; path: [string, string]; data: Record<string, unknown> };

async function commitBatchedOpsInChunks(
  ops: BatchedMutationOp[],
  chunkSize = 350
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const chunk = ops.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, op.path[0], op.path[1]);
      if (op.kind === 'set') {
        batch.set(ref, op.data);
      } else {
        batch.update(ref, op.data);
      }
    }
    await batch.commit();
    recordFirestoreWrite('batch', chunk.length, 'commitBatchedOpsInChunks');
  }
}

export async function upsertPublicCatalogItemAdmin(item: PublicCatalogItem): Promise<void> {
  const id = sanitizeId(item.id, 'pub');
  const ref = doc(db, 'publicCatalog', id);
  try {
    const snap = await getDoc(ref);
    const basePayload = buildPublicCatalogWritePayload(item);

    if (snap.exists()) {
      await updateDoc(ref, basePayload);
    } else {
      await setDoc(ref, {
        ...basePayload,
        createdAt: serverTimestamp(),
      });
    }
    invalidateStorefrontCache();
    await touchStoreSettingsUpdatedAtAdmin();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publicCatalog/${id}`);
  }
}

export async function rebuildPublicPlatformsAdmin(
  allPublicItems: PublicCatalogItem[],
  existingPlatforms: PublicPlatform[]
): Promise<void> {
  const derived = derivePlatformsFromCatalogItems(allPublicItems);
  const derivedMap = new Map(derived.map((p) => [p.id, p]));
  const ops: BatchedMutationOp[] = [];
  const nextIndexPlatforms: PublicPlatform[] = [...derived];

  for (const plat of derived) {
    const id = sanitizeId(plat.id, 'plat');
    ops.push({
      kind: 'set',
      path: ['publicPlatforms', id],
      data: buildPublicPlatformWritePayload(plat),
    });
  }

  for (const prev of existingPlatforms) {
    if (!derivedMap.has(prev.id)) {
      const deactivated: PublicPlatform = {
        ...prev,
        productCount: 0,
        inStockCount: 0,
        published: false,
      };
      nextIndexPlatforms.push(deactivated);
      if (prev.published || prev.productCount > 0) {
        ops.push({
          kind: 'set',
          path: ['publicPlatforms', sanitizeId(prev.id, 'plat')],
          data: buildPublicPlatformWritePayload(deactivated),
        });
      }
    }
  }

  try {
    if (ops.length > 0) {
      await commitBatchedOpsInChunks(ops);
    }
    await writePublicPlatformsIndexAdmin(nextIndexPlatforms);
    invalidateStorefrontCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicPlatforms');
  }
}

export async function rebuildPublicPlatformsIndexOnlyAdmin(
  fallbackCatalog: PublicCatalogItem[] = [],
  existingPlatforms: PublicPlatform[] = []
): Promise<{ writtenCount: number; platforms: PublicPlatform[]; fromFirestore: boolean }> {
  let sourcePlatforms: PublicPlatform[] = [];
  let fromFirestore = false;

  try {
    const publishedSnap = await getDocs(
      query(
        collection(db, 'publicPlatforms'),
        where('published', '==', true),
        limit(500)
      )
    );
    recordFirestoreRead(
      'publicPlatforms',
      publishedSnap.size || 1,
      'rebuildPublicPlatformsIndexOnlyAdmin'
    );

    if (!publishedSnap.empty) {
      sourcePlatforms = publishedSnap.docs.map((d) =>
        mapPublicPlatformDoc(d.id, d.data() as Record<string, unknown>)
      );
      fromFirestore = true;
    } else if (fallbackCatalog.length > 0) {
      sourcePlatforms = derivePlatformsFromCatalogItems(fallbackCatalog);
    } else {
      sourcePlatforms = existingPlatforms;
    }

    const { publishedPlatforms, publishedCount } =
      selectPublishedPlatformsForIndex(sourcePlatforms);

    if (publishedCount === 0) {
      throw new Error(
        'Aucune plateforme publiée trouvée pour construire publicIndexes/platforms.'
      );
    }

    const payload = buildPublicPlatformsIndexPayload(publishedPlatforms);
    await setDoc(doc(db, 'publicIndexes', 'platforms'), payload);
    recordFirestoreWrite('publicIndexes', 1, 'rebuildPublicPlatformsIndexOnlyAdmin');
    invalidateStorefrontCache();
    return {
      writtenCount: payload.count,
      platforms: publishedPlatforms,
      fromFirestore,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicIndexes/platforms');
    return { writtenCount: 0, platforms: [], fromFirestore };
  }
}

export async function syncFullHexzCatalogAdmin(params: {
  hexzProducts: HexzCatalogProduct[];
  existingPublicItems: PublicCatalogItem[];
  existingAdminItems: AdminHexzItem[];
  existingPlatforms: PublicPlatform[];
  settings: StoreSettings;
}): Promise<{
  totalFetched: number;
  topupCount: number;
  giftCardCount: number;
  addedCount: number;
  updatedCount: number;
  deactivatedCount: number;
  platformCount: number;
  topupPlatformCount: number;
  giftCardPlatformCount: number;
}> {
  const nowIso = new Date().toISOString();
  const plan = buildHexzCatalogDiffPlan({
    hexzProducts: params.hexzProducts,
    existingPublicItems: params.existingPublicItems,
    existingAdminItems: params.existingAdminItems,
    existingPlatforms: params.existingPlatforms,
    settings: params.settings,
    nowIso,
  });

  const existingIds = new Set(params.existingPublicItems.map((i) => i.id));
  const ops: BatchedMutationOp[] = [];

  for (const item of plan.publicUpserts) {
    const id = sanitizeId(item.id, 'hx');
    const payload = buildPublicCatalogWritePayload(item);
    if (existingIds.has(item.id)) {
      ops.push({ kind: 'update', path: ['publicCatalog', id], data: payload });
    } else {
      ops.push({
        kind: 'set',
        path: ['publicCatalog', id],
        data: { ...payload, createdAt: serverTimestamp() },
      });
    }
  }

  for (const item of plan.publicDeactivations) {
    const id = sanitizeId(item.id, 'hx');
    const payload = buildPublicCatalogWritePayload(item);
    if (existingIds.has(item.id)) {
      ops.push({ kind: 'update', path: ['publicCatalog', id], data: payload });
    }
  }

  for (const adm of plan.adminUpserts) {
    const id = sanitizeId(adm.id, 'hx');
    ops.push({
      kind: 'set',
      path: ['adminHexzCatalog', id],
      data: buildAdminHexzWritePayload(adm),
    });
  }

  const mergedPlatformMap = new Map<string, PublicPlatform>();
  for (const prevPlat of params.existingPlatforms) {
    mergedPlatformMap.set(prevPlat.id, prevPlat);
  }
  for (const plat of [...plan.platformUpserts, ...plan.platformDeactivations]) {
    mergedPlatformMap.set(plat.id, plat);
    const id = sanitizeId(plat.id, 'plat');
    ops.push({
      kind: 'set',
      path: ['publicPlatforms', id],
      data: buildPublicPlatformWritePayload(plat),
    });
  }

  try {
    await commitBatchedOpsInChunks(ops);
    await writePublicPlatformsIndexAdmin(Array.from(mergedPlatformMap.values()));
    invalidateStorefrontCache();
    await saveStoreSettingsAdmin({
      ...params.settings,
      lastHexzSyncAtIso: nowIso,
      lastSyncTotalProducts: plan.stats.totalFetched,
      lastSyncTopupCount: plan.stats.topupCount,
      lastSyncGiftCardCount: plan.stats.giftCardCount,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicCatalog/sync');
  }

  return plan.stats;
}

export async function recalculateNonCustomPricesAdmin(params: {
  existingPublicItems: PublicCatalogItem[];
  existingAdminItems: AdminHexzItem[];
  existingPlatforms: PublicPlatform[];
  settings: StoreSettings;
}): Promise<{ updatedCount: number }> {
  const adminMap = new Map(params.existingAdminItems.map((a) => [a.id, a]));
  const updatedList: PublicCatalogItem[] = [];
  const nextAll: PublicCatalogItem[] = [];

  for (const item of params.existingPublicItems) {
    if (item.customPriceOverride || item.hexzRemoved) {
      nextAll.push(item);
      continue;
    }
    const adminRec = adminMap.get(item.id);
    if (!adminRec || adminRec.supplierPriceUsd === null || adminRec.supplierPriceUsd <= 0) {
      nextAll.push(item);
      continue;
    }

    const nextPrices = computeRetailPricesFromUsdCost(
      adminRec.supplierPriceUsd,
      item.priceUsd,
      params.settings,
      item.region
    );

    if (
      nextPrices.priceUsd !== item.priceUsd ||
      nextPrices.priceDop !== item.priceDop ||
      nextPrices.priceHtg !== item.priceHtg
    ) {
      const updated = {
        ...item,
        priceUsd: nextPrices.priceUsd,
        priceDop: nextPrices.priceDop,
        priceHtg: nextPrices.priceHtg,
      };
      updatedList.push(updated);
      nextAll.push(updated);
    } else {
      nextAll.push(item);
    }
  }

  if (updatedList.length === 0) {
    return { updatedCount: 0 };
  }

  const ops: BatchedMutationOp[] = updatedList.map((item) => ({
    kind: 'update',
    path: ['publicCatalog', sanitizeId(item.id, 'hx')],
    data: buildPublicCatalogWritePayload(item),
  }));

  try {
    await commitBatchedOpsInChunks(ops);
    await rebuildPublicPlatformsAdmin(nextAll, params.existingPlatforms);
    invalidateStorefrontCache();
    await touchStoreSettingsUpdatedAtAdmin();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicCatalog/reprice');
  }

  return { updatedCount: updatedList.length };
}

export async function deletePublicCatalogItemAdmin(itemId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'publicCatalog', sanitizeId(itemId)));
    invalidateStorefrontCache();
    await touchStoreSettingsUpdatedAtAdmin();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `publicCatalog/${itemId}`);
  }
}

export async function savePromoCodeAdmin(promo: PromoCode): Promise<void> {
  const codeId = promo.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
  if (codeId.length < 2) throw new Error('Code promo invalide.');
  const ref = doc(db, 'promoCodes', codeId);
  try {
    // A concurrent redemption must never be rolled back by an editor.
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const payload = {
        code: codeId,
        discountType: promo.discountType,
        discountValue: Math.max(0, promo.discountValue),
        currency: promo.currency,
        minOrderAmount: Math.max(0, promo.minOrderAmount),
        maxUses: Math.max(1, Math.round(promo.maxUses)),
        active: promo.active,
        expiresAtIso: clamp(promo.expiresAtIso, 64),
        updatedAt: serverTimestamp(),
      };
      if (snap.exists()) {
        if (payload.maxUses < snap.data().usedCount) {
          throw new Error('La limite est inférieure aux utilisations déjà enregistrées.');
        }
        tx.update(ref, payload);
      } else {
        tx.set(ref, { ...payload, usedCount: 0, lastOrderId: '', createdAt: serverTimestamp() });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `promoCodes/${codeId}`);
  }
}

export function subscribePromoCodesAdmin(
  onData: (codes: PromoCode[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const release = registerActiveFirestoreListener('subscribePromoCodesAdmin');
  const unsub = onSnapshot(
    query(collection(db, 'promoCodes'), limit(100)),
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('promoCodes', snap.docChanges().length || snap.size, 'subscribePromoCodesAdmin');
      }
      const items: PromoCode[] = snap.docs.map((d) =>
        mapPromoCodeDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(items);
    },
    (err) => {
      recordFirestoreError('promoCodes', isFirestoreQuotaError(err), 'subscribePromoCodesAdmin');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribePromoCodesAdmin error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export function subscribeAllClientsAdmin(
  onData: (clients: ClientProfile[]) => void,
  onQuotaError?: (err: unknown) => void
): Unsubscribe {
  const release = registerActiveFirestoreListener('subscribeAllClientsAdmin');
  const unsub = onSnapshot(
    query(collection(db, 'clients'), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      if (!snap.metadata.fromCache) {
        recordFirestoreRead('clients', snap.docChanges().length || snap.size, 'subscribeAllClientsAdmin');
      }
      const items: ClientProfile[] = snap.docs.map((docSnap) => ({
        ...mapClientProfileDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
        securityPinHash: '',
      }));
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => {
      recordFirestoreError('clients', isFirestoreQuotaError(err), 'subscribeAllClientsAdmin');
      if (isFirestoreQuotaError(err)) onQuotaError?.(err);
      else console.error('subscribeAllClientsAdmin error:', err);
    }
  );
  return () => {
    unsub();
    release();
  };
}

export async function approveClientDepositAtomic(
  deposit: ClientDeposit,
  adminNote: string
): Promise<void> {
  const depositRef = doc(db, 'clientDeposits', deposit.id);
  const walletId = `${deposit.ownerUid}_${deposit.currency}`;
  const walletRef = doc(db, 'clientWallets', walletId);
  const txId = sanitizeId(`dep-tx-${deposit.id}`);
  const ledgerRef = doc(db, 'clientLedger', txId);
  const notifRef = doc(db, 'clientNotifications', sanitizeId(`notif-${txId}`));

  try {
    await runTransaction(db, async (tx) => {
      // ALL reads BEFORE any writes
      const [depSnap, wSnap] = await Promise.all([tx.get(depositRef), tx.get(walletRef)]);
      if (!depSnap.exists()) {
        throw new Error('Demande de dépôt introuvable.');
      }
      const depData = depSnap.data();
      if (depData.kind === 'gateway' || depData.methodId === STRIPE_GATEWAY_METHOD_ID) {
        throw new Error(
          'Les dépôts Stripe sont validés automatiquement par webhook signé uniquement.'
        );
      }
      assertManualDepositPendingForTransition(String(depData.status ?? ''), 'approve');

      // The wallet path was selected from the reviewed snapshot. Never redirect a stale approval.
      const { ownerUid, currency, netCreditAmount, methodName, paymentRef } = deposit;
      const wallet = wSnap.exists() ? wSnap.data() : null;
      const unchanged = sameManualDeposit(deposit, depData, depData.updatedAt ? tsToIso(depData.updatedAt) : '');
      const blocked = 'Ce dépôt ne peut plus être approuvé. Actualisez et vérifiez les montants et le portefeuille.';
      if (!unchanged || !ownerUid || !WALLET_CURRENCIES.includes(currency) ||
          !deposit.methodId || !paymentRef ||
          (wallet && (wallet.ownerUid !== ownerUid || wallet.currency !== currency))) {
        throw new Error(blocked);
      }

      const cents = (value: number) => {
        const units = Math.round(value * 100);
        if (!Number.isSafeInteger(units) || units < 0 || units / 100 !== value) throw new Error(blocked);
        return units;
      };
      const net = cents(netCreditAmount);
      if (!net || cents(deposit.grossAmount) - cents(deposit.feeAmount) !== net) throw new Error(blocked);
      const currentBalance = wallet ? wallet.balance : 0;
      const total = cents(currentBalance) + net;
      const nextBalance = total / 100;
      if (cents(nextBalance) !== total) throw new Error(blocked);

      if (wSnap.exists()) {
        tx.update(walletRef, {
          balance: nextBalance,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          ownerUid,
          currency,
          balance: nextBalance,
          lastTxId: txId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(ledgerRef, {
        ownerUid,
        currency,
        type: 'DEPOSIT',
        direction: 'CREDIT',
        amount: netCreditAmount,
        balanceBefore: currentBalance,
        balanceAfter: nextBalance,
        reference: paymentRef,
        descriptionFr: `Dépôt ${methodName} approuvé`,
        descriptionEs: `Depósito ${methodName} aprobado`,
        createdAt: serverTimestamp(),
      });

      tx.update(depositRef, {
        status: 'APPROUVE',
        adminNote: clamp(adminNote, 300),
        updatedAt: serverTimestamp(),
      });

      tx.set(notifRef, {
        ownerUid,
        kind: 'deposit',
        titleFr: `Dépôt crédité (${netCreditAmount} ${currency})`,
        titleEs: `Depósito acreditado (${netCreditAmount} ${currency})`,
        bodyFr: `Votre demande ${methodName} (réf. ${paymentRef}) a été approuvée.`,
        bodyEs: `Tu solicitud ${methodName} (ref. ${paymentRef}) fue aprobada.`,
        read: false,
        linkView: 'wallet',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && /ne peut plus être approuvé|introuvable|webhook/i.test(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `clientDeposits/${deposit.id}`);
  }
}

export async function rejectClientDepositAdmin(
  deposit: ClientDeposit,
  adminNote: string
): Promise<void> {
  const depositRef = doc(db, 'clientDeposits', deposit.id);
  const notifRef = doc(db, 'clientNotifications', sanitizeId(`notif-rej-${deposit.id}`));
  try {
    await runTransaction(db, async (tx) => {
      const depSnap = await tx.get(depositRef);
      if (!depSnap.exists()) {
        throw new Error('Demande de dépôt introuvable.');
      }
      const depData = depSnap.data();
      if (depData.kind === 'gateway' || depData.methodId === STRIPE_GATEWAY_METHOD_ID) {
        throw new Error(
          'Les transactions Stripe sont gérées automatiquement par webhook.'
        );
      }
      assertManualDepositPendingForTransition(String(depData.status ?? ''), 'reject');

      if (!sameManualDeposit(deposit, depData, depData.updatedAt ? tsToIso(depData.updatedAt) : '')) {
        throw new Error('Ce dépôt ne peut plus être rejeté. Actualisez et vérifiez la demande.');
      }

      tx.update(depositRef, {
        status: 'REJETE',
        adminNote: clamp(adminNote, 300) || 'Justificatif non validé',
        updatedAt: serverTimestamp(),
      });
      tx.set(notifRef, {
        ownerUid: String(depData.ownerUid ?? deposit.ownerUid),
        kind: 'deposit',
        titleFr: `Dépôt rejeté (${deposit.grossAmount} ${deposit.currency})`,
        titleEs: `Depósito rechazado (${deposit.grossAmount} ${deposit.currency})`,
        bodyFr: adminNote || 'Votre demande de dépôt a été refusée par l’administrateur.',
        bodyEs: adminNote || 'Tu solicitud de depósito fue rechazada por el administrador.',
        read: false,
        linkView: 'wallet',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && /ne peut plus être rejeté|introuvable|automatiquement/i.test(err.message)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `clientDeposits/${deposit.id}`);
  }
}

export async function rejectClientRefundAtomic(order: ClientOrder): Promise<void> {
  const orderRef = doc(db, 'clientOrders', order.id);
  await runTransaction(db, async tx => {
    const current = (await tx.get(orderRef)).data();
    assertRefundReview(order, current, current?.updatedAt ? tsToIso(current.updatedAt) : '');
    tx.update(orderRef, { refundStatus: 'REJETE', updatedAt: serverTimestamp() });
  });
}

export async function approveClientRefundAtomic(order: ClientOrder): Promise<void> {
  const orderRef = doc(db, 'clientOrders', order.id);
  const walletRef = doc(db, 'clientWallets', order.ownerUid + '_' + order.saleCurrency);
  const txId = sanitizeId('ref-' + order.id);
  try {
    await runTransaction(db, async (batch) => {
      const current = (await batch.get(orderRef)).data();
      assertRefundReview(order, current, current?.updatedAt ? tsToIso(current.updatedAt) : '');
      if (order.paymentMethod !== 'WALLET' || order.ownerUid === 'guest' ||
          !WALLET_CURRENCIES.includes(order.saleCurrency)) {
        throw new Error('Remboursement bloqué. Vérifier le moyen de paiement d’origine.');
      }
      const [wSnap, purchase] = await Promise.all([
        batch.get(walletRef), batch.get(doc(db, 'clientLedger', order.id)),
      ]);
      const wallet = wSnap.data();
      if (wallet && (wallet.ownerUid !== order.ownerUid || wallet.currency !== order.saleCurrency)) {
        throw new Error('Portefeuille incompatible.');
      }
      const currentBalance = wallet ? wallet.balance : 0;
      const nextBalance = refundBalance(order, purchase.data(), currentBalance);
      if (wSnap.exists()) {
        batch.update(walletRef, {
          balance: nextBalance,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(walletRef, {
          ownerUid: order.ownerUid,
          currency: order.saleCurrency,
          balance: nextBalance,
          lastTxId: txId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'clientLedger', txId), {
        ownerUid: order.ownerUid,
        currency: order.saleCurrency,
        type: 'REFUND',
        direction: 'CREDIT',
        amount: order.totalAmount,
        balanceBefore: currentBalance,
        balanceAfter: nextBalance,
        reference: order.receiptNumber,
        descriptionFr: `Remboursement commande ${order.receiptNumber}`,
        descriptionEs: `Reembolso pedido ${order.receiptNumber}`,
        createdAt: serverTimestamp(),
      });

      batch.update(orderRef, {
        paymentStatus: 'REMBOURSE',
        refundStatus: 'APPROUVE',
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'clientNotifications', sanitizeId(`notif-${txId}`)), {
        ownerUid: order.ownerUid,
        kind: 'refund',
        titleFr: `Remboursement crédité (${order.totalAmount} ${order.saleCurrency})`,
        titleEs: `Reembolso acreditado (${order.totalAmount} ${order.saleCurrency})`,
        bodyFr: `La commande ${order.receiptNumber} a été remboursée sur votre portefeuille.`,
        bodyEs: `El pedido ${order.receiptNumber} ha sido reembolsado a tu billetera.`,
        read: false,
        linkView: 'orders',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && /Remboursement bloqué|Portefeuille incompatible|Montant invalide/.test(err.message)) throw err;
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${order.id}`);
  }
}

export async function updateClientOrderManualFulfillAdmin(params: {
  order: ClientOrder;
  fulfillmentStatus: ClientOrder['fulfillmentStatus'];
  giftCardCode: string;
}): Promise<void> {
  const { order, fulfillmentStatus } = params;
  const code = params.giftCardCode.trim();
  if (code.length > 400) throw Error('Code de livraison trop long.');
  const orderRef = doc(db, 'clientOrders', order.id);
  const notificationRef = doc(collection(db, 'clientNotifications'));
  try {
    await runTransaction(db, async tx => {
      const current = (await tx.get(orderRef)).data();
      assertManualFulfillmentReview(order, current,
        current?.updatedAt instanceof Timestamp ? tsToIso(current.updatedAt) : '');
      // A status-only edit must preserve all codes, including multi-code orders.
      tx.update(orderRef, {
        fulfillmentStatus,
        ...(code === (order.giftCardCode ?? '').trim() ? {} : {
          giftCardCode: code,
          deliveredCodes: code ? [code] : [],
        }),
        updatedAt: serverTimestamp(),
      });
      tx.set(notificationRef, {
        ownerUid: order.ownerUid,
        kind: 'order',
        titleFr: `Mise à jour commande ${order.receiptNumber}`,
        titleEs: `Actualización pedido ${order.receiptNumber}`,
        bodyFr: `Statut livraison : ${fulfillmentStatus}`,
        bodyEs: `Estado de entrega: ${fulfillmentStatus}`,
        read: false,
        linkView: 'orders',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Livraison bloquée')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${order.id}`);
  }
}

export async function updateClientAccountStatusAdmin(
  uid: string,
  accountStatus: ClientProfile['accountStatus']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'clients', uid), {
      accountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `clients/${uid}`);
  }
}

export const SEED_QUERY_LIMITS = {
  depositMethods: 50,
  publicCatalogChunk: CATALOG_PAGINATION_CHUNK,
  publicCatalogMax: CATALOG_MAX_PAGINATED_DOCS,
  publicPlatforms: 250,
} as const;

export async function seedStorefrontDataAdmin(): Promise<{
  seededSettings: boolean;
  seededMethods: number;
  seededCatalog: number;
}> {
  let seededSettings = false;
  let seededMethods = 0;
  let seededCatalog = 0;

  const settingsSnap = await getDoc(doc(db, 'storeSettings', 'public'));
  recordFirestoreRead('storeSettings', 1, 'seedStorefrontDataAdmin');
  if (!settingsSnap.exists()) {
    await saveStoreSettingsAdmin(DEFAULT_STORE_SETTINGS);
    recordFirestoreWrite('storeSettings', 1, 'seedStorefrontDataAdmin');
    seededSettings = true;
  }

  const methodsSnap = await getDocs(
    query(collection(db, 'depositMethods'), limit(SEED_QUERY_LIMITS.depositMethods))
  );
  recordFirestoreRead('depositMethods', methodsSnap.size || 1, 'seedStorefrontDataAdmin');
  if (methodsSnap.empty) {
    const methodOps: BatchedMutationOp[] = DEFAULT_DEPOSIT_METHODS.map((m) => ({
      kind: 'set',
      path: ['depositMethods', sanitizeId(m.id, 'method')],
      data: {
        code: clamp(m.code, 40),
        nameFr: clamp(m.nameFr, 80),
        nameEs: clamp(m.nameEs, 80),
        kind: m.kind,
        currency: m.currency,
        minAmount: m.minAmount,
        maxAmount: m.maxAmount,
        feePercent: m.feePercent,
        feeFixed: m.feeFixed,
        instructionsFr: clamp(m.instructionsFr, 400),
        instructionsEs: clamp(m.instructionsEs, 400),
        accountLabel: clamp(m.accountLabel, 80),
        accountValue: clamp(m.accountValue, 120),
        active: m.active,
        isConfigured: m.isConfigured,
        visibleInClient: m.visibleInClient,
        sortOrder: Math.round(m.sortOrder),
        updatedAt: serverTimestamp(),
      },
    }));
    await commitBatchedOpsInChunks(methodOps);
    seededMethods = DEFAULT_DEPOSIT_METHODS.length;
  }

  const catDocs = await fetchCollectionDocsPaginated(
    'publicCatalog',
    [],
    SEED_QUERY_LIMITS.publicCatalogChunk,
    SEED_QUERY_LIMITS.publicCatalogMax,
    'seedStorefrontDataAdmin'
  );
  if (catDocs.length === 0) {
    const initial = buildFallbackPublicCatalog();
    const catalogOps: BatchedMutationOp[] = initial.map((item) => ({
      kind: 'set',
      path: ['publicCatalog', sanitizeId(item.id, 'pub')],
      data: {
        ...buildPublicCatalogWritePayload(item),
        createdAt: serverTimestamp(),
      },
    }));
    await commitBatchedOpsInChunks(catalogOps);
    seededCatalog = initial.length;
    await rebuildPublicPlatformsAdmin(initial, []);
  } else {
    const normalizedItems: PublicCatalogItem[] = [];
    const staleOps: BatchedMutationOp[] = [];
    for (const docSnap of catDocs) {
      const d = docSnap.data();
      const raw: PublicCatalogItem = {
        id: docSnap.id,
        category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
        brand: String(d.brand ?? ''),
        productName: String(d.productName ?? ''),
        badgeEmoji: String(d.badgeEmoji ?? '🎁'),
        logoUrl: String(d.logoUrl ?? ''),
        faceValue: typeof d.faceValue === 'number' ? d.faceValue : null,
        currency: String(d.currency ?? 'USD'),
        faceCurrency: String(d.faceCurrency ?? d.currency ?? 'USD'),
        region: String(d.region ?? 'US'),
        hexzProductId: String(d.hexzProductId ?? ''),
        hexzFamilyId: String(d.hexzFamilyId ?? ''),
        hexzSection: String(d.hexzSection ?? 'gift_card'),
        hexzType: String(d.hexzType ?? d.hexzSection ?? 'gift_card'),
        priceUsd: Number(d.priceUsd ?? 0),
        priceDop: Number(d.priceDop ?? 0),
        priceHtg: Number(d.priceHtg ?? 0),
        promoPriceUsd: typeof d.promoPriceUsd === 'number' ? d.promoPriceUsd : null,
        promoPriceDop: typeof d.promoPriceDop === 'number' ? d.promoPriceDop : null,
        promoPriceHtg: typeof d.promoPriceHtg === 'number' ? d.promoPriceHtg : null,
        isPromo: Boolean(d.isPromo),
        isPopular: Boolean(d.isPopular),
        isNew: Boolean(d.isNew),
        inStock: d.inStock !== false,
        availableStock: typeof d.availableStock === 'number' ? d.availableStock : null,
        published: d.published !== false,
        customPriceOverride: Boolean(d.customPriceOverride),
        hexzRemoved: Boolean(d.hexzRemoved),
        requiresTarget: Boolean(d.requiresTarget),
        targetFields: Array.isArray(d.targetFields)
          ? d.targetFields.filter((x): x is string => typeof x === 'string')
          : [],
        targetSchema: parseTargetSchemaJson(d.targetSchemaJson),
        targetFieldLabelFr: String(d.targetFieldLabelFr ?? ''),
        targetFieldLabelEs: String(d.targetFieldLabelEs ?? ''),
        acceptsGiftMessage: Boolean(d.acceptsGiftMessage),
        descriptionFr: String(d.descriptionFr ?? ''),
        descriptionEs: String(d.descriptionEs ?? ''),
        instructionsFr: String(d.instructionsFr ?? ''),
        instructionsEs: String(d.instructionsEs ?? ''),
        minQuantity: typeof d.minQuantity === 'number' ? d.minQuantity : 1,
        maxQuantity: typeof d.maxQuantity === 'number' ? d.maxQuantity : 10,
      };
      const normalized = normalizePublicCatalogItem(raw);
      normalizedItems.push(normalized);
      if (
        normalized.category !== raw.category ||
        normalized.hexzSection !== raw.hexzSection ||
        normalized.hexzType !== raw.hexzType ||
        normalized.badgeEmoji !== raw.badgeEmoji ||
        normalized.hexzFamilyId !== raw.hexzFamilyId
      ) {
        staleOps.push({
          kind: 'update',
          path: ['publicCatalog', sanitizeId(normalized.id, 'pub')],
          data: buildPublicCatalogWritePayload(normalized),
        });
        seededCatalog++;
      }
    }

    if (staleOps.length > 0) {
      await commitBatchedOpsInChunks(staleOps);
    }

    const platSnap = await getDocs(
      query(collection(db, 'publicPlatforms'), limit(SEED_QUERY_LIMITS.publicPlatforms))
    );
    recordFirestoreRead('publicPlatforms', platSnap.size || 1, 'seedStorefrontDataAdmin');
    const existingPlatforms: PublicPlatform[] = platSnap.docs.map((pDoc) => {
      const pd = pDoc.data();
      return {
        id: pDoc.id,
        category: pd.category === 'topup_game' ? 'topup_game' : 'gift_cards',
        familyId: String(pd.familyId ?? ''),
        brand: String(pd.brand ?? ''),
        logoUrl: String(pd.logoUrl ?? ''),
        badgeEmoji: String(pd.badgeEmoji ?? '🎁'),
        regions: Array.isArray(pd.regions) ? (pd.regions as string[]) : [],
        sections: Array.isArray(pd.sections) ? (pd.sections as string[]) : [],
        faceCurrencies: Array.isArray(pd.faceCurrencies) ? (pd.faceCurrencies as string[]) : [],
        productCount: Number(pd.productCount ?? 0),
        inStockCount: Number(pd.inStockCount ?? 0),
        minPriceUsd: typeof pd.minPriceUsd === 'number' ? pd.minPriceUsd : null,
        minPriceDop: typeof pd.minPriceDop === 'number' ? pd.minPriceDop : null,
        minPriceHtg: typeof pd.minPriceHtg === 'number' ? pd.minPriceHtg : null,
        published: pd.published !== false,
      };
    });

    const expectedPlatforms = derivePlatformsFromCatalogItems(normalizedItems);
    const expectedIds = new Set(expectedPlatforms.map((p) => buildPlatformBucketKey(p.category, p.familyId, p.brand)));
    const hasStalePlatform =
      staleOps.length > 0 ||
      existingPlatforms.length !== expectedPlatforms.length ||
      existingPlatforms.some((p) => p.published && !expectedIds.has(p.id));

    if (hasStalePlatform) {
      await rebuildPublicPlatformsAdmin(normalizedItems, existingPlatforms);
    } else {
      try {
        const idxSnap = await getDoc(doc(db, 'publicIndexes', 'platforms'));
        if (!idxSnap.exists()) {
          await writePublicPlatformsIndexAdmin(expectedPlatforms);
        }
      } catch {
        // Ignore if index rule not yet deployed
      }
    }
  }

  if (seededMethods > 0 || seededCatalog > 0) {
    await touchStoreSettingsUpdatedAtAdmin();
  }
  invalidateStorefrontCache();
  return { seededSettings, seededMethods, seededCatalog };
}

async function callAuthenticatedJsonApi<T>(
  user: User,
  url: string,
  options?: { method?: string; body?: unknown }
): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(url, {
    method: options?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(options?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const errMsg =
      typeof json?.error === 'string' && json.error.trim()
        ? json.error.trim()
        : `Erreur serveur (${res.status})`;
    throw new Error(errMsg);
  }
  return (json ?? {}) as T;
}

export async function fetchStripePublicStatus(): Promise<StripePublicStatus> {
  const res = await fetch('/api/stripe/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as StripePublicStatus & { error?: string }) : null;
  if (!res.ok || !json) {
    throw new Error(json?.error || `Erreur lecture statut Stripe (${res.status})`);
  }
  return json;
}

export async function createStripeCheckoutSession(
  user: User,
  params: {
    currency: WalletCurrency;
    creditAmount: number;
    paymentMethodChoice?: 'card' | 'crypto';
    idempotencyKey: string;
    clientName?: string;
  }
): Promise<{
  txId?: string;
  internalRef?: string;
  depositId: string;
  sessionId: string;
  url: string | null;
}> {
  return callAuthenticatedJsonApi(user, '/api/stripe/checkout-session', {
    method: 'POST',
    body: {
      currency: params.currency,
      creditAmount: params.creditAmount,
      paymentMethodChoice: params.paymentMethodChoice ?? 'card',
      idempotencyKey: params.idempotencyKey,
      clientName: params.clientName,
    },
  });
}

export async function createStripeProductCheckoutSession(
  user: User,
  params: {
    catalogItemId: string;
    quantity: number;
    saleCurrency: WalletCurrency;
    promoCode?: string;
    promoQuote?: { discountMinor: number; netMinor: number };
    targetPayload?: Record<string, string>;
    giftMessage?: string;
    paymentMethodChoice?: 'card' | 'crypto';
    idempotencyKey: string;
    clientName?: string;
  }
): Promise<{
  txId: string;
  internalRef: string;
  sessionId: string;
  url: string | null;
}> {
  return callAuthenticatedJsonApi(user, '/api/stripe/product-checkout-session', {
    method: 'POST',
    body: {
      catalogItemId: params.catalogItemId,
      quantity: params.quantity,
      saleCurrency: params.saleCurrency,
      promoCode: params.promoCode,
      promoQuote: params.promoQuote,
      targetPayload: params.targetPayload,
      giftMessage: params.giftMessage || undefined,
      paymentMethodChoice: params.paymentMethodChoice ?? 'card',
      idempotencyKey: params.idempotencyKey,
      clientName: params.clientName,
    },
  });
}

export async function createGuestStripeCheckoutSession(params: {
  guestEmail: string;
  guestName?: string;
  catalogItemId: string;
  quantity: number;
  saleCurrency: WalletCurrency;
  targetPayload?: Record<string, string>;
  giftMessage?: string;
  paymentMethodChoice?: 'card' | 'crypto';
  idempotencyKey: string;
}): Promise<{
  txId: string;
  internalRef: string;
  sessionId: string;
  url: string | null;
}> {
  const res = await fetch('/api/stripe/guest/checkout-session', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      guestEmail: params.guestEmail,
      guestName: params.guestName || undefined,
      catalogItemId: params.catalogItemId,
      quantity: params.quantity,
      saleCurrency: params.saleCurrency,
      targetPayload: params.targetPayload,
      giftMessage: params.giftMessage || undefined,
      paymentMethodChoice: params.paymentMethodChoice ?? 'card',
      idempotencyKey: params.idempotencyKey,
    }),
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const errMsg =
      typeof json?.error === 'string' && json.error.trim()
        ? json.error.trim()
        : `Erreur serveur (${res.status})`;
    throw new Error(errMsg);
  }
  return (json ?? {}) as {
    txId: string;
    internalRef: string;
    sessionId: string;
    url: string | null;
  };
}

export interface StripeReturnStatusResponse {
  verificationStatus: 'CANCELLED' | 'EXPIRED' | 'PENDING_ADMIN_VERIFICATION' | 'UNPAID' | 'UNAVAILABLE';
  internalRef: string | null;
  flow?: 'wallet_topup' | 'client_product' | 'guest_product' | null;
  stripeMode?: 'test' | 'live';
  livemode?: boolean;
  sessionId: string | null;
  stripeStatus?: string;
  paymentStatus?: string;
  amountUsd?: number;
  manualVerificationRequired: boolean;
  walletCredited: boolean;
  hexzTriggered: boolean;
}

export async function fetchStripeReturnStatus(params: {
  sessionId?: string;
  txRef?: string;
  outcome?: 'success' | 'cancel';
}): Promise<StripeReturnStatusResponse> {
  const qs = new URLSearchParams();
  if (params.sessionId) qs.set('session_id', params.sessionId);
  if (params.txRef) qs.set('tx_ref', params.txRef);
  if (params.outcome) qs.set('outcome', params.outcome);
  const res = await fetch(`/api/stripe/return-status?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as StripeReturnStatusResponse & { error?: string }) : null;
  if (!res.ok || !json) {
    throw new Error(json?.error || `Erreur lecture retour Stripe (${res.status})`);
  }
  return json;
}

export async function fetchStripeTopupStatus(
  user: User,
  depositId: string
): Promise<ClientDeposit> {
  const res = await callAuthenticatedJsonApi<{ deposit: ClientDeposit }>(
    user,
    `/api/stripe/topups/${encodeURIComponent(depositId)}`
  );
  return res.deposit;
}

export async function cancelStripeTopupClient(
  user: User,
  depositId: string
): Promise<ClientDeposit> {
  const res = await callAuthenticatedJsonApi<{ deposit: ClientDeposit }>(
    user,
    `/api/stripe/topups/${encodeURIComponent(depositId)}/cancel`,
    { method: 'POST' }
  );
  return res.deposit;
}

export async function fetchAdminStripeOverview(user: User): Promise<StripeAdminOverview> {
  return callAuthenticatedJsonApi<StripeAdminOverview>(user, '/api/admin/stripe/overview');
}

export async function fetchAdminStripeTransactions(user: User): Promise<{
  transactions: import('../types/client').StripeTransaction[];
  mode: 'test' | 'live';
}> {
  return callAuthenticatedJsonApi(user, '/api/admin/stripe/transactions');
}

export async function verifyAdminStripeTransaction(
  user: User,
  params: { txId?: string; sessionId?: string }
): Promise<{
  ok: boolean;
  unchanged?: boolean;
  message: string;
  tx: import('../types/client').StripeTransaction;
}> {
  return callAuthenticatedJsonApi(user, '/api/admin/stripe/verify-session', {
    method: 'POST',
    body: params,
  });
}

export async function approveAdminStripeTransaction(
  user: User,
  params: { txId: string; adminNote?: string }
): Promise<{
  ok: boolean;
  simulated: boolean;
  message: string;
  tx: import('../types/client').StripeTransaction;
}> {
  return callAuthenticatedJsonApi(user, '/api/admin/stripe/approve', {
    method: 'POST',
    body: params,
  });
}

export async function rejectAdminStripeTransaction(
  user: User,
  params: { txId: string; adminNote?: string }
): Promise<{
  ok: boolean;
  message: string;
  tx: import('../types/client').StripeTransaction;
}> {
  return callAuthenticatedJsonApi(user, '/api/admin/stripe/reject', {
    method: 'POST',
    body: params,
  });
}

export async function saveAdminStripeConfig(
  user: User,
  config: StripePaymentConfig
): Promise<StripePaymentConfig> {
  const res = await callAuthenticatedJsonApi<{ config: StripePaymentConfig }>(
    user,
    '/api/admin/stripe/config',
    {
      method: 'PUT',
      body: config,
    }
  );
  return res.config;
}


