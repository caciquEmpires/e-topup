import { INITIAL_SUPPLIER_CATALOG } from './initialCatalog.ts';
import { buildPlatformBucketKey, getHexzProductBadge } from '../utils/hexzApi.ts';
import { computeRetailPricesFromUsdCost, DEFAULT_FX_RATES } from '../utils/clientMath.ts';
import type {
  DepositMethod,
  PublicCatalogItem,
  PublicPlatform,
  ServiceCategoryId,
  StoreSettings,
} from '../types/client.ts';

export interface ServiceCategoryDescriptor {
  id: ServiceCategoryId;
  emoji: string;
  active: boolean;
  labelFr: string;
  labelEs: string;
  subtitleFr: string;
  subtitleEs: string;
  statusTagFr?: string;
  statusTagEs?: string;
}

export const SERVICE_CATEGORIES: ServiceCategoryDescriptor[] = [
  {
    id: 'topup_game',
    emoji: '🎮',
    active: true,
    labelFr: 'TOPUP GAME',
    labelEs: 'TOPUP GAME',
    subtitleFr: 'Recharges directes, diamants, passes & EVO (Free Fire, Blood Strike, Mobile Legends...)',
    subtitleEs: 'Recargas directas, diamantes, pases y EVO (Free Fire, Blood Strike, Mobile Legends...)',
  },
  {
    id: 'gift_cards',
    emoji: '🎁',
    active: true,
    labelFr: 'GIFT CARDS',
    labelEs: 'GIFT CARDS',
    subtitleFr: 'Cartes cadeaux numériques officielles (PlayStation, Xbox, Steam, Netflix, Apple, Amazon...)',
    subtitleEs: 'Tarjetas de regalo digitales oficiales (PlayStation, Xbox, Steam, Netflix, Apple, Amazon...)',
  },
  {
    id: 'topup_mobile',
    emoji: '📱',
    active: false,
    labelFr: 'TOPUP MOBILE',
    labelEs: 'TOPUP MOBILE',
    subtitleFr: 'Recharges téléphoniques Digicel, Natcom, Claro, Altice',
    subtitleEs: 'Recargas móviles Digicel, Natcom, Claro, Altice',
    statusTagFr: 'Bientôt disponible',
    statusTagEs: 'Próximamente',
  },
  {
    id: 'topup_crypto',
    emoji: '🪙',
    active: false,
    labelFr: 'TOPUP CRYPTO',
    labelEs: 'TOPUP CRYPTO',
    subtitleFr: 'USDT, USDC, BTC, ETH, XPL',
    subtitleEs: 'USDT, USDC, BTC, ETH, XPL',
    statusTagFr: 'En préparation',
    statusTagEs: 'En preparación',
  },
  {
    id: 'topup_money',
    emoji: '💳',
    active: false,
    labelFr: 'TOPUP MONEY',
    labelEs: 'TOPUP MONEY',
    subtitleFr: 'Meru Card, Wise, Plasma, Pana',
    subtitleEs: 'Meru Card, Wise, Plasma, Pana',
    statusTagFr: 'En préparation',
    statusTagEs: 'En preparación',
  },
  {
    id: 'topup_bill',
    emoji: '🧾',
    active: false,
    labelFr: 'TOPUP BILL',
    labelEs: 'TOPUP BILL',
    subtitleFr: 'Électricité, Eau, Internet',
    subtitleEs: 'Electricidad, Agua, Internet',
    statusTagFr: 'Bientôt disponible',
    statusTagEs: 'Próximamente',
  },
];

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  isPublic: true,
  activeCurrencies: ['HTG', 'DOP', 'USD'],
  dopPerUsd: DEFAULT_FX_RATES.dopPerUsd,
  htgPerUsd: DEFAULT_FX_RATES.htgPerUsd,
  whatsappNumber: '',
  supportEmail: '',
  promoBannerActive: true,
  promoBannerFr: 'Livraison automatique sur vos recharges & cartes cadeaux via E-Wallet.',
  promoBannerEs: 'Entrega automática en tus recargas y tarjetas de regalo con tu Billetera.',
  loyaltyCashbackPercent: 1,
  loyaltyRedeemPtsPerUnit: 100,
  referralBonusUsd: 0.1,
  referralMinOrderUsd: 10,
  referralWindowDays: 7,
  loyaltyEarnPerUsd: 1,
  loyaltyRedeemPtsPerUsd: 100,
  loyaltyRedeemPtsPerDop: 100,
  loyaltyRedeemPtsPerHtg: 100,
  referralBonusPts: 10,
  autoFulfillHexz: true,
  pricingPercentMargin: 11,
  pricingFixedMarginUsd: 0,
  pricingRoundingMode: 'half_dollar',
  pricingRegionRules: [],
  lastHexzSyncAtIso: '',
  lastSyncTotalProducts: 0,
  lastSyncTopupCount: 0,
  lastSyncGiftCardCount: 0,
};

export const DEFAULT_DEPOSIT_METHODS: DepositMethod[] = [
  {
    id: 'moncash-htg',
    code: 'moncash',
    nameFr: 'MonCash (HTG)',
    nameEs: 'MonCash (HTG)',
    kind: 'manual',
    currency: 'HTG',
    minAmount: 250,
    maxAmount: 250000,
    feePercent: 0,
    feeFixed: 0,
    instructionsFr:
      'Effectuez le transfert MonCash puis indiquez l’ID de transaction exact. Validation manuelle par l’administrateur avant crédit.',
    instructionsEs:
      'Realiza la transferencia MonCash e ingresa el ID de transacción exacto. Validación manual del administrador antes de acreditar.',
    accountLabel: 'Compte MonCash E-TOPUP',
    accountValue: 'À configurer par l’administrateur',
    active: true,
    isConfigured: true,
    visibleInClient: true,
    sortOrder: 1,
  },
  {
    id: 'natcash-htg',
    code: 'natcash',
    nameFr: 'NatCash (HTG)',
    nameEs: 'NatCash (HTG)',
    kind: 'manual',
    currency: 'HTG',
    minAmount: 250,
    maxAmount: 250000,
    feePercent: 0,
    feeFixed: 0,
    instructionsFr:
      'Envoyez le montant sur le numéro NatCash indiqué et saisissez la référence de reçu.',
    instructionsEs:
      'Envía el monto al número NatCash indicado e ingresa la referencia del recibo.',
    accountLabel: 'Compte NatCash E-TOPUP',
    accountValue: 'À configurer par l’administrateur',
    active: true,
    isConfigured: true,
    visibleInClient: true,
    sortOrder: 2,
  },
  {
    id: 'bank-dop',
    code: 'bank_dop',
    nameFr: 'Virement bancaire (DOP)',
    nameEs: 'Transferencia bancaria (DOP)',
    kind: 'manual',
    currency: 'DOP',
    minAmount: 300,
    maxAmount: 250000,
    feePercent: 0,
    feeFixed: 0,
    instructionsFr:
      'Effectuez le virement bancaire en DOP puis soumettez le numéro de référence bancaire.',
    instructionsEs:
      'Realiza la transferencia bancaria en DOP y envía el número de referencia bancaria.',
    accountLabel: 'Compte bancaire DOP',
    accountValue: 'À configurer par l’administrateur',
    active: true,
    isConfigured: true,
    visibleInClient: true,
    sortOrder: 3,
  },
  {
    id: 'bank-usd',
    code: 'bank_usd',
    nameFr: 'Virement / Dépôt USD',
    nameEs: 'Transferencia / Depósito USD',
    kind: 'manual',
    currency: 'USD',
    minAmount: 5,
    maxAmount: 5000,
    feePercent: 0,
    feeFixed: 0,
    instructionsFr:
      'Transférez le montant en USD et indiquez la référence de paiement pour validation manuelle.',
    instructionsEs:
      'Transfiere el monto en USD e indica la referencia de pago para validación manual.',
    accountLabel: 'Compte USD E-TOPUP',
    accountValue: 'À configurer par l’administrateur',
    active: true,
    isConfigured: true,
    visibleInClient: true,
    sortOrder: 4,
  },
  {
    id: 'stripe-gateway',
    code: 'stripe',
    nameFr: 'Carte Bancaire (Stripe)',
    nameEs: 'Tarjeta Bancaria (Stripe)',
    kind: 'gateway',
    currency: 'USD',
    minAmount: 5,
    maxAmount: 1000,
    feePercent: 0,
    feeFixed: 0,
    instructionsFr: 'Paiement instantané par carte bancaire via Stripe Checkout (mode test).',
    instructionsEs: 'Pago instantáneo con tarjeta mediante Stripe Checkout (modo prueba).',
    accountLabel: 'Passerelle Stripe',
    accountValue: 'Stripe Checkout (TEST)',
    active: false,
    isConfigured: false,
    visibleInClient: true,
    sortOrder: 5,
  },
  {
    id: 'paypal-gateway',
    code: 'paypal',
    nameFr: 'PayPal Checkout',
    nameEs: 'PayPal Checkout',
    kind: 'gateway',
    currency: 'USD',
    minAmount: 5,
    maxAmount: 1000,
    feePercent: 4.4,
    feeFixed: 0.3,
    instructionsFr: 'Intégration PayPal en attente d’identifiants API marchands.',
    instructionsEs: 'Integración PayPal pendiente de credenciales API del comercio.',
    accountLabel: 'Passerelle PayPal',
    accountValue: 'Non configurée',
    active: false,
    isConfigured: false,
    visibleInClient: true,
    sortOrder: 6,
  },
];

export function buildFallbackPublicCatalog(): PublicCatalogItem[] {
  return INITIAL_SUPPLIER_CATALOG.filter((item) => item.sellingPrice !== null && item.sellingPrice > 0).map(
    (item, idx) => {
      const prices = computeRetailPricesFromUsdCost(
        item.supplierPurchasePrice,
        item.sellingPrice,
        DEFAULT_STORE_SETTINGS,
        item.region
      );
      const badge = getHexzProductBadge({
        familyName: item.brand,
        productName: item.productName,
        section: 'gift_card',
      });

      return {
        id: item.id,
        category: 'gift_cards',
        brand: item.brand,
        productName: item.productName,
        badgeEmoji: badge.emoji,
        logoUrl: '',
        faceValue: item.faceValue,
        currency: item.currency,
        faceCurrency: item.currency || 'USD',
        region: item.region,
        hexzProductId: '',
        hexzFamilyId: item.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        hexzSection: 'gift_card',
        hexzType: 'gift_card',
        priceUsd: prices.priceUsd,
        priceDop: prices.priceDop,
        priceHtg: prices.priceHtg,
        promoPriceUsd: null,
        promoPriceDop: null,
        promoPriceHtg: null,
        isPromo: false,
        isPopular: idx < 6 || item.brand === 'Netflix' || item.brand === 'Disney+' || item.brand === 'PlayStation',
        isNew: idx < 4,
        inStock: true,
        availableStock: null,
        published: true,
        customPriceOverride: false,
        hexzRemoved: false,
        requiresTarget: false,
        targetFields: [],
        targetSchema: [],
        targetFieldLabelFr: '',
        targetFieldLabelEs: '',
        acceptsGiftMessage: false,
        descriptionFr: `${item.brand} — ${item.productName} valide pour la région ${item.region}.`,
        descriptionEs: `${item.brand} — ${item.productName} válido para la región ${item.region}.`,
        instructionsFr: `Utilisable uniquement sur les comptes enregistrés dans la région : ${item.region}.`,
        instructionsEs: `Válido únicamente en cuentas registradas en la región: ${item.region}.`,
        minQuantity: 1,
        maxQuantity: 10,
      };
    }
  );
}

export function derivePlatformsFromCatalogItems(items: PublicCatalogItem[]): PublicPlatform[] {
  const buckets = new Map<
    string,
    {
      id: string;
      category: 'topup_game' | 'gift_cards';
      familyId: string;
      brand: string;
      logoUrl: string;
      badgeEmoji: string;
      regions: Set<string>;
      sections: Set<string>;
      faceCurrencies: Set<string>;
      productCount: number;
      inStockCount: number;
      minPriceUsd: number | null;
      minPriceDop: number | null;
      minPriceHtg: number | null;
    }
  >();

  for (const item of items) {
    if (!item.published || item.hexzRemoved) continue;
    const key = buildPlatformBucketKey(item.category, item.hexzFamilyId, item.brand);
    const famSlug = key.slice(`${item.category}--`.length) || 'other';

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        id: key,
        category: item.category,
        familyId: item.hexzFamilyId || famSlug,
        brand: item.brand,
        logoUrl: item.logoUrl || '',
        badgeEmoji: item.badgeEmoji || (item.category === 'topup_game' ? '🎮' : '🎁'),
        regions: new Set<string>(),
        sections: new Set<string>(),
        faceCurrencies: new Set<string>(),
        productCount: 0,
        inStockCount: 0,
        minPriceUsd: null,
        minPriceDop: null,
        minPriceHtg: null,
      };
      buckets.set(key, bucket);
    }

    if (!bucket.logoUrl && item.logoUrl) bucket.logoUrl = item.logoUrl;
    if (item.region) bucket.regions.add(item.region);
    if (item.hexzSection) bucket.sections.add(item.hexzSection);
    if (item.faceCurrency || item.currency) {
      bucket.faceCurrencies.add((item.faceCurrency || item.currency).toUpperCase());
    }
    bucket.productCount += 1;
    if (item.inStock) bucket.inStockCount += 1;

    const effUsd =
      item.isPromo && item.promoPriceUsd !== null && item.promoPriceUsd < item.priceUsd
        ? item.promoPriceUsd
        : item.priceUsd;
    const effDop =
      item.isPromo && item.promoPriceDop !== null && item.promoPriceDop < item.priceDop
        ? item.promoPriceDop
        : item.priceDop;
    const effHtg =
      item.isPromo && item.promoPriceHtg !== null && item.promoPriceHtg < item.priceHtg
        ? item.promoPriceHtg
        : item.priceHtg;

    if (bucket.minPriceUsd === null || effUsd < bucket.minPriceUsd) bucket.minPriceUsd = effUsd;
    if (bucket.minPriceDop === null || effDop < bucket.minPriceDop) bucket.minPriceDop = effDop;
    if (bucket.minPriceHtg === null || effHtg < bucket.minPriceHtg) bucket.minPriceHtg = effHtg;
  }

  return Array.from(buckets.values())
    .map((b) => ({
      id: b.id,
      category: b.category,
      familyId: b.familyId,
      brand: b.brand,
      logoUrl: b.logoUrl,
      badgeEmoji: b.badgeEmoji,
      regions: Array.from(b.regions),
      sections: Array.from(b.sections),
      faceCurrencies: Array.from(b.faceCurrencies),
      productCount: b.productCount,
      inStockCount: b.inStockCount,
      minPriceUsd: b.minPriceUsd,
      minPriceDop: b.minPriceDop,
      minPriceHtg: b.minPriceHtg,
      published: b.productCount > 0,
    }))
    .sort((a, b) => a.brand.localeCompare(b.brand));
}
