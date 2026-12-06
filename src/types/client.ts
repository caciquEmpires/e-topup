export type AppLanguage = 'fr' | 'es';
export type AppTheme = 'dark' | 'light';
export type WalletCurrency = 'HTG' | 'DOP' | 'USD';

export type ServiceCategoryId =
  | 'topup_game'
  | 'gift_cards'
  | 'topup_mobile'
  | 'topup_crypto'
  | 'topup_money'
  | 'topup_bill';

export type ActiveCatalogCategory = 'topup_game' | 'gift_cards';

export type PricingRoundingMode = 'half_dollar' | 'integer' | 'point_99' | 'none';

export interface PricingRegionRule {
  region: string;
  percentMargin: number;
  fixedMarginUsd: number;
}

export interface TargetSchemaField {
  key: string;
  label: string;
  type: 'text' | 'select';
  format?: string;
  minLength?: number;
  maxLength?: number;
  options?: Array<{ value: string; label: string }>;
}

export interface StoreSettings {
  isPublic: boolean;
  activeCurrencies: WalletCurrency[];
  dopPerUsd: number;
  htgPerUsd: number;
  whatsappNumber: string;
  supportEmail: string;
  promoBannerActive: boolean;
  promoBannerFr: string;
  promoBannerEs: string;
  loyaltyCashbackPercent: number;
  loyaltyRedeemPtsPerUnit: number;
  referralBonusUsd: number;
  referralMinOrderUsd: number;
  referralWindowDays: number;
  loyaltyEarnPerUsd: number;
  loyaltyRedeemPtsPerUsd: number;
  loyaltyRedeemPtsPerDop: number;
  loyaltyRedeemPtsPerHtg: number;
  referralBonusPts: number;
  autoFulfillHexz: boolean;
  pricingPercentMargin: number;
  pricingFixedMarginUsd: number;
  pricingRoundingMode: PricingRoundingMode;
  pricingRegionRules: PricingRegionRule[];
  lastHexzSyncAtIso?: string;
  lastSyncTotalProducts?: number;
  lastSyncTopupCount?: number;
  lastSyncGiftCardCount?: number;
  updatedAtIso?: string;
}

export interface DepositMethod {
  id: string;
  code: string;
  nameFr: string;
  nameEs: string;
  kind: 'manual' | 'gateway';
  currency: WalletCurrency;
  minAmount: number;
  maxAmount: number;
  feePercent: number;
  feeFixed: number;
  instructionsFr: string;
  instructionsEs: string;
  accountLabel: string;
  accountValue: string;
  active: boolean;
  isConfigured: boolean;
  visibleInClient: boolean;
  sortOrder: number;
  updatedAtIso?: string;
}

export interface PublicCatalogItem {
  id: string;
  category: ActiveCatalogCategory;
  brand: string;
  productName: string;
  badgeEmoji: string;
  logoUrl: string;
  faceValue: number | null;
  currency: string;
  faceCurrency: string;
  region: string;
  hexzProductId: string;
  hexzFamilyId: string;
  hexzSection: string;
  hexzType: string;
  priceUsd: number;
  priceDop: number;
  priceHtg: number;
  promoPriceUsd: number | null;
  promoPriceDop: number | null;
  promoPriceHtg: number | null;
  isPromo: boolean;
  isPopular: boolean;
  isNew: boolean;
  inStock: boolean;
  availableStock: number | null;
  published: boolean;
  customPriceOverride: boolean;
  hexzRemoved: boolean;
  requiresTarget: boolean;
  targetFields: string[];
  targetSchema: TargetSchemaField[];
  targetFieldLabelFr: string;
  targetFieldLabelEs: string;
  acceptsGiftMessage: boolean;
  descriptionFr: string;
  descriptionEs: string;
  instructionsFr: string;
  instructionsEs: string;
  minQuantity: number;
  maxQuantity: number;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface PublicPlatform {
  id: string;
  category: ActiveCatalogCategory;
  familyId: string;
  brand: string;
  logoUrl: string;
  badgeEmoji: string;
  regions: string[];
  sections: string[];
  faceCurrencies: string[];
  productCount: number;
  inStockCount: number;
  minPriceUsd: number | null;
  minPriceDop: number | null;
  minPriceHtg: number | null;
  published: boolean;
  updatedAtIso?: string;
}

export interface AdminHexzItem {
  id: string;
  publicItemId: string;
  hexzProductId: string;
  sku: string;
  category: ActiveCatalogCategory;
  familyId: string;
  familyName: string;
  productName: string;
  region: string;
  section: string;
  hexzType: string;
  supplierPriceUsd: number | null;
  supplierCurrency: string;
  availableStock: number | null;
  inStock: boolean;
  hexzStatus: string;
  hexzRemoved: boolean;
  hexzUpdatedAt: string;
  priceUpdatedAt: string;
  lastSyncedAtIso: string;
  updatedAtIso?: string;
}

export interface PromoCode {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  currency: 'ALL' | WalletCurrency;
  minOrderAmount: number;
  maxUses: number;
  usedCount: number;
  lastOrderId?: string;
  active: boolean;
  expiresAtIso: string;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface ClientProfile {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  phone: string;
  country: string;
  language: AppLanguage;
  theme: AppTheme;
  preferredCurrency: WalletCurrency;
  referralCode: string;
  referredByUid: string;
  referralRewarded: boolean;
  loyaltyPoints: number;
  loyaltyPointsUsd: number;
  loyaltyPointsDop: number;
  loyaltyPointsHtg: number;
  lastReferralOrderId?: string;
  hasSecurityPin: boolean;
  securityPinHash: string;
  accountStatus: 'ACTIF' | 'SUPPRESSION_DEMANDEE' | 'SUSPENDU';
  deletionReason: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ClientSession {
  id: string;
  ownerUid: string;
  deviceLabel: string;
  browserLabel: string;
  platformLabel: string;
  isPwa: boolean;
  active: boolean;
  lastSeenAtIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ClientWallet {
  id: string;
  ownerUid: string;
  currency: WalletCurrency;
  balance: number;
  lastTxId: string;
  updatedAtIso: string;
}

export interface ClientDeposit {
  id: string;
  ownerUid: string;
  clientEmail: string;
  clientName: string;
  methodId: string;
  methodName: string;
  currency: WalletCurrency;
  grossAmount: number;
  feeAmount: number;
  netCreditAmount: number;
  paymentRef: string;
  senderName: string;
  note: string;
  status: 'EN_ATTENTE' | 'APPROUVE' | 'REJETE';
  adminNote: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ClientOrder {
  id: string;
  ownerUid: string;
  receiptNumber: string;
  clientEmail: string;
  clientName: string;
  catalogItemId: string;
  category: ServiceCategoryId;
  brand: string;
  productName: string;
  region: string;
  hexzProductId: string;
  quantity: number;
  unitPrice: number;
  promoCode: string;
  discountAmount: number;
  totalAmount: number;
  saleCurrency: WalletCurrency;
  paymentMethod: 'WALLET';
  paymentStatus: 'PAYE' | 'ANNULE' | 'REMBOURSE';
  fulfillmentStatus: 'EN_ATTENTE' | 'EN_COURS' | 'LIVRE' | 'ECHEC';
  hexzOrderId: string;
  hexzReferenceCode: string;
  giftCardCode: string;
  deliveredCodes: string[];
  targetPayloadJson: string;
  giftMessage: string;
  fulfillmentError: string;
  loyaltyPointsEarned: number;
  refundStatus: 'AUCUN' | 'DEMANDE' | 'APPROUVE' | 'REJETE';
  refundReason: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type LedgerEntryType =
  | 'DEPOSIT'
  | 'PURCHASE'
  | 'REFUND'
  | 'FEE'
  | 'LOYALTY_CONVERSION'
  | 'REFERRAL_BONUS'
  | 'ADMIN_ADJUSTMENT';

export interface ClientLedgerEntry {
  id: string;
  ownerUid: string;
  currency: WalletCurrency;
  type: LedgerEntryType;
  direction: 'CREDIT' | 'DEBIT';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reference: string;
  descriptionFr: string;
  descriptionEs: string;
  createdAtIso: string;
}

export interface ClientNotification {
  id: string;
  ownerUid: string;
  kind: 'order' | 'deposit' | 'refund' | 'loyalty' | 'security' | 'promo';
  titleFr: string;
  titleEs: string;
  bodyFr: string;
  bodyEs: string;
  read: boolean;
  linkView: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface OtpSecurityStatus {
  emailOtpConfigured: boolean;
  smsOtpConfigured: boolean;
  supportedMethods: string[];
}
