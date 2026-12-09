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

export type ClientDepositStatus =
  | 'EN_ATTENTE'
  | 'APPROUVE'
  | 'REJETE'
  | 'CREE'
  | 'ANNULE'
  | 'ECHEC'
  | 'EXPIRE'
  | 'REMBOURSE'
  | 'LITIGE';

export interface ClientDeposit {
  id: string;
  ownerUid: string;
  clientEmail: string;
  clientName: string;
  methodId: string;
  methodName: string;
  kind?: 'manual' | 'gateway';
  currency: WalletCurrency;
  grossAmount: number;
  feeAmount: number;
  netCreditAmount: number;
  paymentRef: string;
  senderName: string;
  note: string;
  status: ClientDepositStatus;
  adminNote: string;
  requestedCurrency?: WalletCurrency;
  requestedCreditAmount?: number;
  usdReferenceAmount?: number;
  appliedDopPerUsd?: number;
  appliedHtgPerUsd?: number;
  clientFeeUsd?: number;
  stripeFeeUsd?: number | null;
  conversionFeeUsd?: number | null;
  merchantNetUsd?: number | null;
  presentmentCurrency?: string;
  presentmentAmount?: number | null;
  capturedCurrency?: string;
  capturedAmount?: number | null;
  settlementCurrency?: string;
  exchangeRate?: number | null;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  stripeChargeId?: string;
  disputeStatus?: string;
  failureReason?: string;
  creditedAtIso?: string;
  refundedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type StripeCheckoutMethodChoice = 'card' | 'crypto';

export type StripeTransactionFlow = 'wallet_topup' | 'client_product' | 'guest_product';

export type StripeAdminTxStatus =
  | 'EN_ATTENTE_PAIEMENT'
  | 'EN_ATTENTE_VERIF'
  | 'VERIFIE_STRIPE'
  | 'APPROUVE'
  | 'REJETE'
  | 'ANNULE'
  | 'EXPIRE'
  | 'ECHEC'
  | 'REMBOURSE';

export interface StripePaymentConfig {
  active: boolean;
  feePercent: number;
  feeFixedUsd: number;
  cryptoFeePercent: number;
  cryptoFeeFixedUsd: number;
  enableCryptoUsdc: boolean;
  minUsd: number;
  maxUsd: number;
  minFeeUsd: number;
  maxFeeUsd: number;
  adaptivePricingEnabled: boolean;
  updatedAtIso?: string;
}

export interface StripePublicStatus {
  available: boolean;
  active: boolean;
  mode: 'test' | 'live';
  configured: boolean;
  publishableKeyConfigured: boolean;
  publishableKey: string | null;
  manualVerificationRequired: boolean;
  adminFirestoreReady: boolean;
  blockReason: string | null;
  minUsd: number;
  maxUsd: number;
  feePercent: number;
  feeFixedUsd: number;
  cryptoFeePercent: number;
  cryptoFeeFixedUsd: number;
  enableCryptoUsdc: boolean;
  minFeeUsd: number;
  maxFeeUsd: number;
  adaptivePricingEnabled: boolean;
  dopPerUsd: number;
  htgPerUsd: number;
}

export interface StripeTransaction {
  id: string;
  internalRef: string;
  flow: StripeTransactionFlow;
  stripeMode: 'test' | 'live';
  livemode: boolean;
  ownerUid: string;
  isGuest: boolean;
  customerEmail: string;
  customerName: string;
  catalogItemId?: string;
  brand?: string;
  productName?: string;
  region?: string;
  hexzProductId?: string;
  quantity?: number;
  unitPrice?: number;
  promoCode?: string;
  discountAmount?: number;
  targetPayloadJson?: string;
  giftMessage?: string;
  requestedCurrency: WalletCurrency;
  requestedAmount: number;
  usdReferenceAmount: number;
  appliedDopPerUsd: number;
  appliedHtgPerUsd: number;
  paymentMethodChoice: StripeCheckoutMethodChoice;
  estimatedFeeUsd: number;
  totalChargeUsd: number;
  stripeSessionId: string;
  stripePaymentIntentId: string;
  stripeChargeId: string;
  stripePaymentStatus: string;
  stripeSessionStatus: string;
  paymentMethodUsed: string;
  paidCurrency: string;
  paidAmount: number | null;
  presentmentCurrency: string;
  presentmentAmount: number | null;
  settlementCurrency: string;
  realStripeFeeUsd: number | null;
  conversionFeeUsd: number | null;
  netMerchantUsd: number | null;
  exchangeRate: number | null;
  status: StripeAdminTxStatus;
  verificationMessage: string;
  adminNote: string;
  verifiedAtIso?: string;
  approvedByEmail?: string;
  approvedAtIso?: string;
  testModeSimulated: boolean;
  walletCredited: boolean;
  creditedLedgerId?: string;
  hexzTriggered: boolean;
  createdOrderId?: string;
  createdHexzOrderId?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface StripeAdminOverview {
  status: StripePublicStatus;
  secretConfigured: boolean;
  publishableKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  modeValid: boolean;
  modeError: string | null;
  adminFirestoreError: string | null;
  config: StripePaymentConfig;
  recentDeposits: ClientDeposit[];
  transactions?: StripeTransaction[];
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
  paymentMethod: 'WALLET' | 'STRIPE';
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
