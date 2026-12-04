import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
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
  generateReferralCode,
  getDeviceSessionMetadata,
  parsePricingRegionRulesJson,
  parseTargetSchemaJson,
  roundForCurrency,
  serializePricingRegionRules,
  serializeTargetSchema,
  WALLET_CURRENCIES,
} from '../utils/clientMath';
import {
  buildHexzCatalogDiffPlan,
  buildPlatformBucketKey,
  type HexzCatalogProduct,
  type HexzOrderDetail,
  type HexzPlayerValidationResult,
} from '../utils/hexzApi';
import {
  normalizePublicCatalogItem,
  serializeTargetPayloadSafe,
} from '../utils/catalogNormalization';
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
  OtpSecurityStatus,
  PromoCode,
  PublicCatalogItem,
  PublicPlatform,
  StoreSettings,
  WalletCurrency,
} from '../types/client';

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

// ==================== PUBLIC STOREFRONT SUBSCRIPTIONS ====================

export function subscribeStoreSettings(
  onData: (settings: StoreSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'storeSettings/public';
  return onSnapshot(
    doc(db, 'storeSettings', 'public'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_STORE_SETTINGS);
        return;
      }
      const d = snap.data();
      onData({
        isPublic: d.isPublic !== false,
        activeCurrencies: Array.isArray(d.activeCurrencies)
          ? (d.activeCurrencies.filter((c): c is WalletCurrency =>
              WALLET_CURRENCIES.includes(c as WalletCurrency)
            ) as WalletCurrency[])
          : ['HTG', 'DOP', 'USD'],
        dopPerUsd: typeof d.dopPerUsd === 'number' && d.dopPerUsd > 0 ? d.dopPerUsd : 68,
        htgPerUsd: typeof d.htgPerUsd === 'number' && d.htgPerUsd > 0 ? d.htgPerUsd : 148.99,
        whatsappNumber: String(d.whatsappNumber ?? ''),
        supportEmail: String(d.supportEmail ?? ''),
        promoBannerActive: Boolean(d.promoBannerActive),
        promoBannerFr: String(d.promoBannerFr ?? ''),
        promoBannerEs: String(d.promoBannerEs ?? ''),
        loyaltyEarnPerUsd: typeof d.loyaltyEarnPerUsd === 'number' ? d.loyaltyEarnPerUsd : 10,
        loyaltyRedeemPtsPerUsd:
          typeof d.loyaltyRedeemPtsPerUsd === 'number' && d.loyaltyRedeemPtsPerUsd > 0
            ? d.loyaltyRedeemPtsPerUsd
            : 100,
        loyaltyRedeemPtsPerDop:
          typeof d.loyaltyRedeemPtsPerDop === 'number' && d.loyaltyRedeemPtsPerDop > 0
            ? d.loyaltyRedeemPtsPerDop
            : 1.5,
        loyaltyRedeemPtsPerHtg:
          typeof d.loyaltyRedeemPtsPerHtg === 'number' && d.loyaltyRedeemPtsPerHtg > 0
            ? d.loyaltyRedeemPtsPerHtg
            : 0.7,
        referralBonusPts: typeof d.referralBonusPts === 'number' ? d.referralBonusPts : 50,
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
        updatedAtIso: tsToIso(d.updatedAt),
      });
    },
    (err) => {
      if (onError) onError(err);
      else console.error(path, err);
    }
  );
}

export function subscribeDepositMethods(
  isAdminMode: boolean,
  onData: (methods: DepositMethod[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'depositMethods'))
    : query(collection(db, 'depositMethods'), where('visibleInClient', '==', true));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(DEFAULT_DEPOSIT_METHODS);
        return;
      }
      const list: DepositMethod[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          code: String(d.code ?? docSnap.id),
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
      });
      list.sort((a, b) => a.sortOrder - b.sortOrder);
      onData(list);
    },
    (err) => {
      console.error('depositMethods subscription error:', err);
      onData(DEFAULT_DEPOSIT_METHODS);
    }
  );
}

export function subscribePublicCatalog(
  isAdminMode: boolean,
  onData: (items: PublicCatalogItem[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publicCatalog'))
    : query(collection(db, 'publicCatalog'), where('published', '==', true));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty && !isAdminMode) {
        onData(buildFallbackPublicCatalog());
        return;
      }
      const list: PublicCatalogItem[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return normalizePublicCatalogItem({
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
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        });
      });
      onData(list);
    },
    (err) => {
      console.error('publicCatalog subscription error:', err);
      if (!isAdminMode) onData(buildFallbackPublicCatalog());
    }
  );
}

export function subscribePublicPlatforms(
  isAdminMode: boolean,
  onData: (platforms: PublicPlatform[]) => void
): Unsubscribe {
  const q = isAdminMode
    ? query(collection(db, 'publicPlatforms'))
    : query(collection(db, 'publicPlatforms'), where('published', '==', true));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData([]);
        return;
      }
      const list: PublicPlatform[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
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
      });
      list.sort((a, b) => a.brand.localeCompare(b.brand));
      onData(list);
    },
    (err) => {
      console.error('publicPlatforms subscription error:', err);
      onData([]);
    }
  );
}

export function subscribeAdminHexzCatalog(
  onData: (items: AdminHexzItem[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'adminHexzCatalog')),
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
      onData(list);
    },
    (err) => console.error('subscribeAdminHexzCatalog error:', err)
  );
}

// ==================== CLIENT PROFILE, WALLETS & SESSIONS ====================

export async function ensureClientProfileAndWallets(
  user: User,
  defaults: { language: AppLanguage; theme: AppTheme; preferredCurrency: WalletCurrency }
): Promise<void> {
  if (!user.emailVerified) return;
  const uid = user.uid;
  const profileRef = doc(db, 'clients', uid);
  try {
    const snap = await getDoc(profileRef);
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
        referralCode: generateReferralCode(uid),
        referredByUid: '',
        referralRewarded: false,
        loyaltyPoints: 0,
        lastOrderId: '',
        lastLoyaltyTxId: '',
        lastLoyaltyCurrency: '',
        hasSecurityPin: false,
        securityPinHash: '',
        accountStatus: 'ACTIF',
        deletionReason: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Initialize independent currency wallets at 0 balance if absent
    for (const currency of WALLET_CURRENCIES) {
      const walletId = `${uid}_${currency}`;
      const walletRef = doc(db, 'clientWallets', walletId);
      const wSnap = await getDoc(walletRef);
      if (!wSnap.exists()) {
        await setDoc(walletRef, {
          ownerUid: uid,
          currency,
          balance: 0,
          lastTxId: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Register / heartbeat device session
    const meta = getDeviceSessionMetadata();
    const sessRef = doc(db, 'clients', uid, 'sessions', meta.sessionId);
    const sSnap = await getDoc(sessRef);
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
    } else {
      await updateDoc(sessRef, {
        active: true,
        lastSeenAtIso: nowIso,
        deviceLabel: meta.deviceLabel,
        browserLabel: meta.browserLabel,
        isPwa: meta.isPwa,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clients/${uid}`);
  }
}

export function subscribeClientProfile(
  uid: string,
  onData: (profile: ClientProfile | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'clients', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        uid: snap.id,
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
        referralCode: String(d.referralCode ?? generateReferralCode(snap.id)),
        referredByUid: String(d.referredByUid ?? ''),
        referralRewarded: Boolean(d.referralRewarded),
        loyaltyPoints: Number(d.loyaltyPoints ?? 0),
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
      });
    },
    (err) => console.error('subscribeClientProfile error:', err)
  );
}

export function subscribeClientWallets(
  uid: string,
  onData: (wallets: Record<WalletCurrency, ClientWallet>) => void
): Unsubscribe {
  const q = query(collection(db, 'clientWallets'), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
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
    (err) => console.error('subscribeClientWallets error:', err)
  );
}

export function subscribeClientDeposits(
  uid: string | null,
  onData: (deposits: ClientDeposit[]) => void
): Unsubscribe {
  const q = uid
    ? query(collection(db, 'clientDeposits'), where('ownerUid', '==', uid))
    : query(collection(db, 'clientDeposits'));
  return onSnapshot(
    q,
    (snap) => {
      const items: ClientDeposit[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          clientEmail: String(d.clientEmail ?? ''),
          clientName: String(d.clientName ?? ''),
          methodId: String(d.methodId ?? ''),
          methodName: String(d.methodName ?? ''),
          currency: (WALLET_CURRENCIES.includes(d.currency as WalletCurrency)
            ? d.currency
            : 'HTG') as WalletCurrency,
          grossAmount: Number(d.grossAmount ?? 0),
          feeAmount: Number(d.feeAmount ?? 0),
          netCreditAmount: Number(d.netCreditAmount ?? 0),
          paymentRef: String(d.paymentRef ?? ''),
          senderName: String(d.senderName ?? ''),
          note: String(d.note ?? ''),
          status:
            d.status === 'APPROUVE'
              ? 'APPROUVE'
              : d.status === 'REJETE'
              ? 'REJETE'
              : 'EN_ATTENTE',
          adminNote: String(d.adminNote ?? ''),
          createdAtIso: tsToIso(d.createdAt),
          updatedAtIso: tsToIso(d.updatedAt),
        };
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => console.error('subscribeClientDeposits error:', err)
  );
}

export function subscribeClientOrders(
  uid: string | null,
  onData: (orders: ClientOrder[]) => void
): Unsubscribe {
  const q = uid
    ? query(collection(db, 'clientOrders'), where('ownerUid', '==', uid))
    : query(collection(db, 'clientOrders'));

  return onSnapshot(
    q,
    (snap) => {
      const items: ClientOrder[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerUid: String(d.ownerUid ?? ''),
          receiptNumber: String(d.receiptNumber ?? ''),
          clientEmail: String(d.clientEmail ?? ''),
          clientName: String(d.clientName ?? ''),
          catalogItemId: String(d.catalogItemId ?? ''),
          category: d.category === 'topup_game' ? 'topup_game' : 'gift_cards',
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
          paymentMethod: 'WALLET',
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
    (err) => console.error('subscribeClientOrders error:', err)
  );
}

export function subscribeClientLedger(
  uid: string,
  onData: (entries: ClientLedgerEntry[]) => void
): Unsubscribe {
  const q = query(collection(db, 'clientLedger'), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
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
    (err) => console.error('subscribeClientLedger error:', err)
  );
}

export function subscribeClientNotifications(
  uid: string,
  onData: (notifs: ClientNotification[]) => void
): Unsubscribe {
  const q = query(collection(db, 'clientNotifications'), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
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
    (err) => console.error('subscribeClientNotifications error:', err)
  );
}

export function subscribeClientSessions(
  uid: string,
  onData: (sessions: ClientSession[]) => void
): Unsubscribe {
  const q = query(collection(db, 'clients', uid, 'sessions'), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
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
    (err) => console.error('subscribeClientSessions error:', err)
  );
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
  const code = clamp(referralCodeInput.toUpperCase(), 32);
  if (!code || code.length < 4) {
    throw new Error('Code de parrainage invalide.');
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
}): Promise<string> {
  const depositId = sanitizeId(`dep-${params.uid.slice(0, 8)}-${Date.now()}`);
  const path = `clientDeposits/${depositId}`;
  try {
    await setDoc(doc(db, 'clientDeposits', depositId), {
      ownerUid: params.uid,
      clientEmail: clamp(params.clientEmail, 254),
      clientName: clamp(params.clientName, 120) || 'Client E-TOPUP',
      methodId: clamp(params.method.id, 80),
      methodName: clamp(params.method.nameFr, 80),
      currency: params.method.currency,
      grossAmount: params.grossAmount,
      feeAmount: params.feeAmount,
      netCreditAmount: params.netCreditAmount,
      paymentRef: clamp(params.paymentRef, 120),
      senderName: clamp(params.senderName, 120),
      note: clamp(params.note, 300),
      status: 'EN_ATTENTE',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return depositId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function lookupPromoCode(codeRaw: string): Promise<PromoCode | null> {
  const code = codeRaw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (code.length < 2 || code.length > 40) return null;
  try {
    const snap = await getDoc(doc(db, 'promoCodes', code));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: snap.id,
      code: String(d.code ?? snap.id),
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
  currentLoyaltyPoints: number;
  settings: StoreSettings;
  targetPayload?: Record<string, string>;
  giftMessage?: string;
}): Promise<{ orderId: string; receiptNumber: string }> {
  const orderId = sanitizeId(`ord-${params.uid.slice(0, 6)}-${Date.now()}`);
  const receiptNumber = `ETP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(
    1000 + Math.random() * 9000
  )}`;
  const walletId = `${params.uid}_${params.saleCurrency}`;
  const balanceAfter = roundForCurrency(
    params.currentWalletBalance - params.totalAmount,
    params.saleCurrency
  );
  if (balanceAfter < 0) {
    throw new Error('Solde insuffisant pour cette devise.');
  }

  const loyaltyPointsEarned = computeLoyaltyPointsEarned(
    params.totalAmount,
    params.saleCurrency,
    params.settings
  );

  const batch = writeBatch(db);
  const hasHexzAuto = Boolean(params.item.hexzProductId && params.settings.autoFulfillHexz);

  // 1. Update independent currency wallet balance
  batch.update(doc(db, 'clientWallets', walletId), {
    balance: balanceAfter,
    lastTxId: orderId,
    updatedAt: serverTimestamp(),
  });

  // 2. Create immutable ledger entry (docId === orderId so rules verify clientOrders existsAfter)
  batch.set(doc(db, 'clientLedger', orderId), {
    ownerUid: params.uid,
    currency: params.saleCurrency,
    type: 'PURCHASE',
    direction: 'DEBIT',
    amount: params.totalAmount,
    balanceBefore: params.currentWalletBalance,
    balanceAfter,
    reference: receiptNumber,
    descriptionFr: `Achat ${params.item.productName} (x${params.quantity})`,
    descriptionEs: `Compra ${params.item.productName} (x${params.quantity})`,
    createdAt: serverTimestamp(),
  });

  // 3. Create client order
  batch.set(doc(db, 'clientOrders', orderId), {
    ownerUid: params.uid,
    receiptNumber,
    clientEmail: clamp(params.clientEmail, 254),
    clientName: clamp(params.clientName, 120) || 'Client E-TOPUP',
    catalogItemId: params.item.id,
    category: params.item.category,
    brand: clamp(params.item.brand, 80),
    productName: clamp(params.item.productName, 140),
    region: clamp(params.item.region, 80),
    hexzProductId: clamp(params.item.hexzProductId, 128),
    quantity: params.quantity,
    unitPrice: params.unitPrice,
    promoCode: params.promo ? params.promo.code : '',
    discountAmount: params.discountAmount,
    totalAmount: params.totalAmount,
    saleCurrency: params.saleCurrency,
    paymentMethod: 'WALLET',
    paymentStatus: 'PAYE',
    fulfillmentStatus: hasHexzAuto ? 'EN_COURS' : 'EN_ATTENTE',
    hexzOrderId: '',
    hexzReferenceCode: '',
    giftCardCode: '',
    deliveredCodes: [],
    targetPayloadJson: serializeTargetPayloadSafe(params.targetPayload, 400),
    giftMessage: clamp(params.giftMessage, 140),
    fulfillmentError: '',
    loyaltyPointsEarned,
    refundStatus: 'AUCUN',
    refundReason: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4. Credit loyalty points atomically if > 0
  if (loyaltyPointsEarned > 0) {
    batch.update(doc(db, 'clients', params.uid), {
      loyaltyPoints: params.currentLoyaltyPoints + loyaltyPointsEarned,
      lastOrderId: orderId,
      updatedAt: serverTimestamp(),
    });
  }

  // 5. Increment promo code usedCount if applied
  if (params.promo) {
    batch.update(doc(db, 'promoCodes', params.promo.code), {
      usedCount: params.promo.usedCount + 1,
      lastOrderId: orderId,
      updatedAt: serverTimestamp(),
    });
  }

  // 6. Create notification
  const notifId = sanitizeId(`notif-${orderId}`);
  batch.set(doc(db, 'clientNotifications', notifId), {
    ownerUid: params.uid,
    kind: 'order',
    titleFr: `Commande ${receiptNumber} confirmée`,
    titleEs: `Pedido ${receiptNumber} confirmado`,
    bodyFr: `${params.item.productName} payé (${params.totalAmount} ${params.saleCurrency}).`,
    bodyEs: `${params.item.productName} pagado (${params.totalAmount} ${params.saleCurrency}).`,
    read: false,
    linkView: 'orders',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { orderId, receiptNumber };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${orderId}`);
  }
}

export async function convertLoyaltyPointsAtomic(params: {
  uid: string;
  pointsToRedeem: number;
  currentLoyaltyPoints: number;
  currency: WalletCurrency;
  currentWalletBalance: number;
  settings: StoreSettings;
}): Promise<number> {
  const creditAmount = computeLoyaltyConversionCredit(
    params.pointsToRedeem,
    params.currency,
    params.settings
  );
  if (creditAmount <= 0 || params.pointsToRedeem > params.currentLoyaltyPoints) {
    throw new Error('Points insuffisants pour cette conversion.');
  }

  const txId = sanitizeId(`loy-${params.uid.slice(0, 6)}-${Date.now()}`);
  const walletId = `${params.uid}_${params.currency}`;
  const balanceAfter = roundForCurrency(
    params.currentWalletBalance + creditAmount,
    params.currency
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'clients', params.uid), {
    loyaltyPoints: params.currentLoyaltyPoints - params.pointsToRedeem,
    lastLoyaltyTxId: txId,
    lastLoyaltyCurrency: params.currency,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'clientWallets', walletId), {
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
    reference: `${params.pointsToRedeem} PTS`,
    descriptionFr: `Conversion fidélité (${params.pointsToRedeem} pts -> ${creditAmount} ${params.currency})`,
    descriptionEs: `Conversión fidelidad (${params.pointsToRedeem} pts -> ${creditAmount} ${params.currency})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return creditAmount;
  } catch (err) {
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
      loyaltyEarnPerUsd: settings.loyaltyEarnPerUsd,
      loyaltyRedeemPtsPerUsd: settings.loyaltyRedeemPtsPerUsd,
      loyaltyRedeemPtsPerDop: settings.loyaltyRedeemPtsPerDop,
      loyaltyRedeemPtsPerHtg: settings.loyaltyRedeemPtsPerHtg,
      referralBonusPts: Math.round(settings.referralBonusPts),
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

  for (const plat of derived) {
    const id = sanitizeId(plat.id, 'plat');
    ops.push({
      kind: 'set',
      path: ['publicPlatforms', id],
      data: buildPublicPlatformWritePayload(plat),
    });
  }

  for (const prev of existingPlatforms) {
    if (!derivedMap.has(prev.id) && (prev.published || prev.productCount > 0)) {
      ops.push({
        kind: 'set',
        path: ['publicPlatforms', sanitizeId(prev.id, 'plat')],
        data: buildPublicPlatformWritePayload({
          ...prev,
          productCount: 0,
          inStockCount: 0,
          published: false,
        }),
      });
    }
  }

  if (ops.length === 0) return;
  try {
    await commitBatchedOpsInChunks(ops);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicPlatforms');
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

  for (const plat of [...plan.platformUpserts, ...plan.platformDeactivations]) {
    const id = sanitizeId(plat.id, 'plat');
    ops.push({
      kind: 'set',
      path: ['publicPlatforms', id],
      data: buildPublicPlatformWritePayload(plat),
    });
  }

  try {
    await commitBatchedOpsInChunks(ops);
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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'publicCatalog/reprice');
  }

  return { updatedCount: updatedList.length };
}

export async function deletePublicCatalogItemAdmin(itemId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'publicCatalog', sanitizeId(itemId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `publicCatalog/${itemId}`);
  }
}

export async function savePromoCodeAdmin(promo: PromoCode): Promise<void> {
  const codeId = promo.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
  if (codeId.length < 2) throw new Error('Code promo invalide.');
  const ref = doc(db, 'promoCodes', codeId);
  try {
    const snap = await getDoc(ref);
    const payload = {
      code: codeId,
      discountType: promo.discountType,
      discountValue: Math.max(0, promo.discountValue),
      currency: promo.currency,
      minOrderAmount: Math.max(0, promo.minOrderAmount),
      maxUses: Math.max(1, Math.round(promo.maxUses)),
      usedCount: snap.exists() ? Number(snap.data().usedCount ?? 0) : 0,
      lastOrderId: snap.exists() ? String(snap.data().lastOrderId ?? '') : '',
      active: promo.active,
      expiresAtIso: clamp(promo.expiresAtIso, 64),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `promoCodes/${codeId}`);
  }
}

export function subscribePromoCodesAdmin(onData: (codes: PromoCode[]) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'promoCodes')),
    (snap) => {
      const items: PromoCode[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          code: String(x.code ?? d.id),
          discountType: x.discountType === 'fixed' ? 'fixed' : 'percent',
          discountValue: Number(x.discountValue ?? 0),
          currency: (x.currency as PromoCode['currency']) || 'ALL',
          minOrderAmount: Number(x.minOrderAmount ?? 0),
          maxUses: Number(x.maxUses ?? 1),
          usedCount: Number(x.usedCount ?? 0),
          active: Boolean(x.active),
          expiresAtIso: String(x.expiresAtIso ?? ''),
          createdAtIso: tsToIso(x.createdAt),
          updatedAtIso: tsToIso(x.updatedAt),
        };
      });
      onData(items);
    },
    (err) => console.error('subscribePromoCodesAdmin error:', err)
  );
}

export function subscribeAllClientsAdmin(onData: (clients: ClientProfile[]) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'clients')),
    (snap) => {
      const items: ClientProfile[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: docSnap.id,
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
          referralCode: String(d.referralCode ?? ''),
          referredByUid: String(d.referredByUid ?? ''),
          referralRewarded: Boolean(d.referralRewarded),
          loyaltyPoints: Number(d.loyaltyPoints ?? 0),
          hasSecurityPin: Boolean(d.hasSecurityPin),
          securityPinHash: '',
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
      });
      items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
      onData(items);
    },
    (err) => console.error('subscribeAllClientsAdmin error:', err)
  );
}

export async function approveClientDepositAtomic(
  deposit: ClientDeposit,
  adminNote: string
): Promise<void> {
  const walletId = `${deposit.ownerUid}_${deposit.currency}`;
  const walletRef = doc(db, 'clientWallets', walletId);
  const wSnap = await getDoc(walletRef);
  const currentBalance = wSnap.exists() ? Number(wSnap.data().balance ?? 0) : 0;
  const nextBalance = roundForCurrency(
    currentBalance + deposit.netCreditAmount,
    deposit.currency
  );
  const txId = sanitizeId(`dep-tx-${deposit.id}`);
  const batch = writeBatch(db);

  if (wSnap.exists()) {
    batch.update(walletRef, {
      balance: nextBalance,
      lastTxId: txId,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(walletRef, {
      ownerUid: deposit.ownerUid,
      currency: deposit.currency,
      balance: nextBalance,
      lastTxId: txId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'clientLedger', txId), {
    ownerUid: deposit.ownerUid,
    currency: deposit.currency,
    type: 'DEPOSIT',
    direction: 'CREDIT',
    amount: deposit.netCreditAmount,
    balanceBefore: currentBalance,
    balanceAfter: nextBalance,
    reference: deposit.paymentRef,
    descriptionFr: `Dépôt ${deposit.methodName} approuvé`,
    descriptionEs: `Depósito ${deposit.methodName} aprobado`,
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'clientDeposits', deposit.id), {
    status: 'APPROUVE',
    adminNote: clamp(adminNote, 300),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'clientNotifications', sanitizeId(`notif-${txId}`)), {
    ownerUid: deposit.ownerUid,
    kind: 'deposit',
    titleFr: `Dépôt crédité (${deposit.netCreditAmount} ${deposit.currency})`,
    titleEs: `Depósito acreditado (${deposit.netCreditAmount} ${deposit.currency})`,
    bodyFr: `Votre demande ${deposit.methodName} (réf. ${deposit.paymentRef}) a été approuvée.`,
    bodyEs: `Tu solicitud ${deposit.methodName} (ref. ${deposit.paymentRef}) fue aprobada.`,
    read: false,
    linkView: 'wallet',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clientDeposits/${deposit.id}`);
  }
}

export async function rejectClientDepositAdmin(
  deposit: ClientDeposit,
  adminNote: string
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'clientDeposits', deposit.id), {
    status: 'REJETE',
    adminNote: clamp(adminNote, 300) || 'Justificatif non validé',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'clientNotifications', sanitizeId(`notif-rej-${deposit.id}`)), {
    ownerUid: deposit.ownerUid,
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
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clientDeposits/${deposit.id}`);
  }
}

export async function approveClientRefundAtomic(order: ClientOrder): Promise<void> {
  const walletId = `${order.ownerUid}_${order.saleCurrency}`;
  const walletRef = doc(db, 'clientWallets', walletId);
  const wSnap = await getDoc(walletRef);
  const currentBalance = wSnap.exists() ? Number(wSnap.data().balance ?? 0) : 0;
  const nextBalance = roundForCurrency(currentBalance + order.totalAmount, order.saleCurrency);
  const txId = sanitizeId(`ref-${order.id}`);

  const batch = writeBatch(db);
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

  batch.update(doc(db, 'clientOrders', order.id), {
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

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${order.id}`);
  }
}

export async function updateClientOrderManualFulfillAdmin(params: {
  order: ClientOrder;
  fulfillmentStatus: ClientOrder['fulfillmentStatus'];
  giftCardCode: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'clientOrders', params.order.id), {
    fulfillmentStatus: params.fulfillmentStatus,
    giftCardCode: clamp(params.giftCardCode, 400),
    deliveredCodes: params.giftCardCode ? [clamp(params.giftCardCode, 200)] : [],
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'clientNotifications', sanitizeId(`notif-ord-${Date.now()}`)), {
    ownerUid: params.order.ownerUid,
    kind: 'order',
    titleFr: `Mise à jour commande ${params.order.receiptNumber}`,
    titleEs: `Actualización pedido ${params.order.receiptNumber}`,
    bodyFr: `Statut livraison : ${params.fulfillmentStatus}`,
    bodyEs: `Estado de entrega: ${params.fulfillmentStatus}`,
    read: false,
    linkView: 'orders',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `clientOrders/${params.order.id}`);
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

export async function seedStorefrontDataAdmin(): Promise<{
  seededSettings: boolean;
  seededMethods: number;
  seededCatalog: number;
}> {
  let seededSettings = false;
  let seededMethods = 0;
  let seededCatalog = 0;

  const settingsSnap = await getDoc(doc(db, 'storeSettings', 'public'));
  if (!settingsSnap.exists()) {
    await saveStoreSettingsAdmin(DEFAULT_STORE_SETTINGS);
    seededSettings = true;
  }

  const methodsSnap = await getDocs(collection(db, 'depositMethods'));
  if (methodsSnap.empty) {
    for (const m of DEFAULT_DEPOSIT_METHODS) {
      await saveDepositMethodAdmin(m);
      seededMethods++;
    }
  }

  const catSnap = await getDocs(collection(db, 'publicCatalog'));
  if (catSnap.empty) {
    const initial = buildFallbackPublicCatalog();
    for (const item of initial) {
      await upsertPublicCatalogItemAdmin(item);
      seededCatalog++;
    }
    await rebuildPublicPlatformsAdmin(initial, []);
  } else {
    const normalizedItems: PublicCatalogItem[] = [];
    const staleOps: BatchedMutationOp[] = [];
    for (const docSnap of catSnap.docs) {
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

    const platSnap = await getDocs(collection(db, 'publicPlatforms'));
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
    }
  }

  return { seededSettings, seededMethods, seededCatalog };
}
