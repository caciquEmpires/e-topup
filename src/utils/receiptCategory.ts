import { SERVICE_CATEGORIES } from '../data/clientDefaults';
import type { ClientOrder, PublicCatalogItem, ServiceCategoryId, StoreSettings } from '../types/client';
import type { CatalogItem, GiftCardOrderForm, PaymentStatus, SavedOrder } from '../types/receipt';
import {
  formatHexzDateForReceipt,
  formatHexzRegionLabel,
  inferBrandFromHexzProduct,
  type HexzLikesOrder,
  type HexzOrderDetail,
} from './hexzApi';
import { computePvuForCurrency, roundMoney } from './orderMath';

const VALID_SERVICE_CATEGORY_IDS: ServiceCategoryId[] = [
  'topup_game',
  'gift_cards',
  'topup_mobile',
  'topup_crypto',
  'topup_money',
  'topup_bill',
];

export const RECEIPT_CATEGORY_LABELS: Record<ServiceCategoryId, string> = {
  topup_game: 'Topup Game',
  gift_cards: 'Gift Cards',
  topup_mobile: 'Topup Mobile',
  topup_crypto: 'Topup Crypto',
  topup_money: 'Topup Money',
  topup_bill: 'Topup Bill',
};

export function normalizeServiceCategoryId(raw: unknown): ServiceCategoryId {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if ((VALID_SERVICE_CATEGORY_IDS as string[]).includes(clean)) {
      return clean as ServiceCategoryId;
    }
    if (clean === 'gift_card' || clean === 'gift card' || clean === 'gift cards') {
      return 'gift_cards';
    }
    if (clean === 'topup game' || clean === 'topup_games') {
      return 'topup_game';
    }
    if (clean === 'topupmobile' || clean === 'topup mobile') {
      return 'topup_mobile';
    }
    if (clean === 'topupcrypto' || clean === 'topup crypto') {
      return 'topup_crypto';
    }
    if (clean === 'topupmoney' || clean === 'topup money') {
      return 'topup_money';
    }
    if (clean === 'topupbill' || clean === 'topup bill') {
      return 'topup_bill';
    }
  }
  return 'gift_cards';
}

export interface ReceiptCategoryInput {
  category?: string | null;
  hexzSection?: string | null;
  catalogItemId?: string | null;
  brand?: string | null;
  productName?: string | null;
  catalog?: Array<{
    id?: string;
    brand?: string;
    productName?: string;
    category?: string;
    hexzSection?: string;
  }>;
}

export interface ResolvedReceiptCategory {
  categoryId: ServiceCategoryId | null;
  label: string;
  isEmpty: boolean;
}

const GIFT_CARD_PATTERN =
  /\b(gift\s*card|carte\s*cadeau|tarjeta\s*de\s*regalo|binance\s*gift|playstation|psn|xbox|steam|netflix|disney\+?|amazon|apple|itunes|google\s*play|nintendo|eshop|spotify|razer\s*gold|hulu|crunchyroll|shein|twitch|zalando|airbnb|uber|starbucks|roblox\s*gift|sephora)\b/i;

const TOPUP_MOBILE_PATTERN =
  /\b(digicel|natcom|claro|altice|orange|movistar|telcel|tigo|viva|verizon|at&t|t-mobile|metro\s*pcs|boost\s*mobile|topup\s*mobile|topupmobile|recharge\s*mobile|recarga\s*movil|airtime|minutes?\s*mobile|data\s*plan)\b/i;

const TOPUP_CRYPTO_PATTERN =
  /\b(usdt|usdc|btc|bitcoin|eth|ethereum|xpl|solana|sol|bnb|trx|tron|ton|ltc|litecoin|topup\s*crypto|binance\s*pay)\b/i;

const TOPUP_MONEY_PATTERN =
  /\b(meru(\s*card)?|wise|plasma|pana|zinli|airtm|skrill|neteller|payoneer|paysafecard|neosurf|topup\s*money|carte\s*virtuelle|virtual\s*card)\b/i;

const TOPUP_BILL_PATTERN =
  /\b(edh|dinepa|electricite|électricité|electricity|facture|topup\s*bill|water\s*bill|internet\s*bill)\b/i;

const TOPUP_GAME_PATTERN =
  /\b(free\s*fire|freefire|blood\s*strike|bloodstrike|mobile\s*legends|mlbb|pubg|roblox|robux|genshin|honkai|star\s*rail|zenless|call\s*of\s*duty|codm|cod\s*mobile|valorant|riot\s*points|league\s*of\s*legends|wild\s*rift|brawl\s*stars|clash\s*royale|clash\s*of\s*clans|lords\s*mobile|delta\s*force|arena\s*breakout|8\s*ball\s*pool|efootball|fc\s*2[456]|eafc|fifa|fortnite|v-?bucks|minecraft|honor\s*of\s*kings|stumble\s*guys|farlight|booyah\s*pass|evo\s*access|weekly\s*pass|twilight\s*pass|likes\s*free\s*fire|topup\s*game)\b|\b\d+\s*(\+\s*\d+\s*)?(diamants?|diamonds?|uc|cp|vp|gems?|gemmes?|robux|likes|tokens?)\b/i;

function matchExplicitCategoryId(raw: string | null | undefined): ServiceCategoryId | null {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if ((VALID_SERVICE_CATEGORY_IDS as string[]).includes(clean)) {
    return clean as ServiceCategoryId;
  }
  const normalized = clean.replace(/[\s_-]+/g, '');
  if (normalized === 'topupgame' || normalized === 'topupgames') return 'topup_game';
  if (normalized === 'giftcard' || normalized === 'giftcards') return 'gift_cards';
  if (normalized === 'topupmobile') return 'topup_mobile';
  if (normalized === 'topupcrypto') return 'topup_crypto';
  if (normalized === 'topupmoney') return 'topup_money';
  if (normalized === 'topupbill') return 'topup_bill';
  return null;
}

/**
 * Resolves the customer storefront category label for a receipt header
 * ("Reçu électronique : <Catégorie>").
 */
export function resolveReceiptCategory(input: ReceiptCategoryInput): ResolvedReceiptCategory {
  const brand = (input.brand || '').trim();
  const productName = (input.productName || '').trim();
  const combined = `${brand} ${productName}`.trim();

  const explicitId = matchExplicitCategoryId(input.category);
  if (explicitId) {
    if (explicitId === 'gift_cards' && combined && !GIFT_CARD_PATTERN.test(combined)) {
      if (TOPUP_MOBILE_PATTERN.test(combined)) {
        return { categoryId: 'topup_mobile', label: RECEIPT_CATEGORY_LABELS.topup_mobile, isEmpty: false };
      }
      if (TOPUP_BILL_PATTERN.test(combined)) {
        return { categoryId: 'topup_bill', label: RECEIPT_CATEGORY_LABELS.topup_bill, isEmpty: false };
      }
      if (TOPUP_MONEY_PATTERN.test(combined)) {
        return { categoryId: 'topup_money', label: RECEIPT_CATEGORY_LABELS.topup_money, isEmpty: false };
      }
      if (TOPUP_CRYPTO_PATTERN.test(combined)) {
        return { categoryId: 'topup_crypto', label: RECEIPT_CATEGORY_LABELS.topup_crypto, isEmpty: false };
      }
    }
    return {
      categoryId: explicitId,
      label: RECEIPT_CATEGORY_LABELS[explicitId],
      isEmpty: false,
    };
  }

  const catalogItemId = (input.catalogItemId || '').trim();

  if (Array.isArray(input.catalog) && input.catalog.length > 0) {
    const byId = catalogItemId
      ? input.catalog.find((c) => c.id && c.id === catalogItemId)
      : undefined;
    const byName =
      !byId && (brand || productName)
        ? input.catalog.find((c) => {
            const cBrand = (c.brand || '').trim().toLowerCase();
            const cProd = (c.productName || '').trim().toLowerCase();
            if (brand && productName) {
              return cBrand === brand.toLowerCase() && cProd === productName.toLowerCase();
            }
            if (productName) return cProd === productName.toLowerCase();
            return cBrand === brand.toLowerCase();
          })
        : undefined;

    const matched = byId || byName;
    if (matched) {
      const catId = matchExplicitCategoryId(matched.category);
      if (catId) {
        return {
          categoryId: catId,
          label: RECEIPT_CATEGORY_LABELS[catId],
          isEmpty: false,
        };
      }
      const sec = (matched.hexzSection || '').trim().toLowerCase();
      if (sec === 'gift_card') {
        return { categoryId: 'gift_cards', label: RECEIPT_CATEGORY_LABELS.gift_cards, isEmpty: false };
      }
      if (sec === 'recharge' || sec === 'evo' || sec === 'pass' || sec === 'pin') {
        return { categoryId: 'topup_game', label: RECEIPT_CATEGORY_LABELS.topup_game, isEmpty: false };
      }
    }
  }

  if (TOPUP_MOBILE_PATTERN.test(combined)) {
    return { categoryId: 'topup_mobile', label: RECEIPT_CATEGORY_LABELS.topup_mobile, isEmpty: false };
  }
  if (TOPUP_BILL_PATTERN.test(combined)) {
    return { categoryId: 'topup_bill', label: RECEIPT_CATEGORY_LABELS.topup_bill, isEmpty: false };
  }
  if (TOPUP_MONEY_PATTERN.test(combined)) {
    return { categoryId: 'topup_money', label: RECEIPT_CATEGORY_LABELS.topup_money, isEmpty: false };
  }

  const sectionNorm = (input.hexzSection || '').trim().toLowerCase();
  if (sectionNorm === 'recharge' || sectionNorm === 'evo' || sectionNorm === 'pass' || sectionNorm === 'pin') {
    return { categoryId: 'topup_game', label: RECEIPT_CATEGORY_LABELS.topup_game, isEmpty: false };
  }

  if (GIFT_CARD_PATTERN.test(combined)) {
    return { categoryId: 'gift_cards', label: RECEIPT_CATEGORY_LABELS.gift_cards, isEmpty: false };
  }
  if (TOPUP_CRYPTO_PATTERN.test(combined)) {
    return { categoryId: 'topup_crypto', label: RECEIPT_CATEGORY_LABELS.topup_crypto, isEmpty: false };
  }
  if (TOPUP_GAME_PATTERN.test(combined)) {
    return { categoryId: 'topup_game', label: RECEIPT_CATEGORY_LABELS.topup_game, isEmpty: false };
  }

  if (sectionNorm === 'gift_card') {
    return { categoryId: 'gift_cards', label: RECEIPT_CATEGORY_LABELS.gift_cards, isEmpty: false };
  }

  if (!combined) {
    return { categoryId: null, label: 'Boutique E-TOPUP', isEmpty: true };
  }

  const descriptor = SERVICE_CATEGORIES.find((c) => {
    const terms = `${c.labelFr} ${c.subtitleFr}`.toLowerCase();
    return brand.length >= 3 && terms.includes(brand.toLowerCase());
  });
  if (descriptor) {
    return {
      categoryId: descriptor.id,
      label: RECEIPT_CATEGORY_LABELS[descriptor.id],
      isEmpty: false,
    };
  }

  return { categoryId: 'gift_cards', label: RECEIPT_CATEGORY_LABELS.gift_cards, isEmpty: false };
}

export function resolveReceiptCategoryLabel(input: ReceiptCategoryInput): string {
  return resolveReceiptCategory(input).label;
}

export function mapClientPaymentStatusToReceiptStatus(
  status: ClientOrder['paymentStatus']
): PaymentStatus {
  switch (status) {
    case 'REMBOURSE':
      return 'REMBOURSÉ';
    case 'ANNULE':
      return 'ANNULÉ';
    case 'PAYE':
    default:
      return 'PAYÉ';
  }
}

export function parseTargetPayloadEntries(
  rawJson: string | null | undefined
): Array<{ key: string; label: string; value: string }> {
  if (!rawJson || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const entries: Array<{ key: string; label: string; value: string }> = [];
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val !== 'string' || !val.trim()) continue;
      const kLow = key.toLowerCase();
      let label = key;
      if (kLow === 'player_id' || kLow === 'uid' || kLow === 'user_id') label = 'ID Joueur';
      else if (kLow === 'zone_id' || kLow === 'server_id' || kLow === 'server') label = 'Serveur / Zone';
      else if (kLow === 'phone' || kLow === 'phone_number') label = 'Téléphone';
      else if (kLow === 'email') label = 'Email cible';
      entries.push({ key, label, value: val.trim() });
    }
    return entries;
  } catch {
    return [];
  }
}

export function buildClientOrderReceiptData(
  order: ClientOrder,
  catalog?: PublicCatalogItem[]
): {
  form: GiftCardOrderForm;
  categoryLabel: string;
  dateIso: string;
  discountAmount: number;
  promoCode: string;
  fulfillmentStatus: ClientOrder['fulfillmentStatus'];
} {
  const categoryLabel = resolveReceiptCategoryLabel({
    category: order.category,
    catalogItemId: order.catalogItemId,
    brand: order.brand,
    productName: order.productName,
    catalog,
  });

  const codeDisplay =
    order.deliveredCodes.length > 0
      ? order.deliveredCodes.join(' · ')
      : order.giftCardCode || '';

  const targetEntries = parseTargetPayloadEntries(order.targetPayloadJson);
  const noteParts: string[] = [];
  for (const entry of targetEntries) {
    noteParts.push(`${entry.label} : ${entry.value}`);
  }
  if (order.giftMessage?.trim()) {
    noteParts.push(`Message : ${order.giftMessage.trim()}`);
  }
  if (order.promoCode?.trim() && order.discountAmount > 0) {
    noteParts.push(`Code promo appliqué : ${order.promoCode.trim()}`);
  }
  if (order.refundStatus === 'DEMANDE' && order.refundReason?.trim()) {
    noteParts.push(`Demande remboursement : ${order.refundReason.trim()}`);
  }

  const form: GiftCardOrderForm = {
    receiptNumber: order.receiptNumber || order.id,
    customerName: order.clientName || 'Client E-TOPUP',
    customerWhatsapp: '',
    customerEmail: order.clientEmail || '',
    customerOrderId: order.id,
    catalogItemId: order.catalogItemId || '',
    isManualProduct: false,
    category: order.category,
    brand: order.brand || 'E-TOPUP',
    productName: order.productName || 'Produit numérique',
    faceValue: '',
    currency: order.saleCurrency,
    region: order.region || 'Global',
    quantity: Math.max(1, order.quantity || 1),
    giftCardCode: codeDisplay,
    supplierPurchasePrice: '',
    unitSellingPrice: String(order.unitPrice ?? order.totalAmount ?? 0),
    extraFees: '0',
    saleCurrency: order.saleCurrency,
    paymentMethod: 'Autre',
    paymentStatus: mapClientPaymentStatusToReceiptStatus(order.paymentStatus),
    paymentReference: order.id,
    note: noteParts.join('\n'),
    supplierOrderRef: order.hexzReferenceCode || order.hexzOrderId || '',
    supplierOrderDate: order.createdAtIso
      ? formatHexzDateForReceipt(order.createdAtIso) || ''
      : '',
    receiptOptions: {
      showSupplierRef: Boolean(order.hexzReferenceCode || order.hexzOrderId),
      showRegionNotice: true,
      showWhatsappContact: false,
      showUnitBreakdown: true,
      showGiftCardCode: Boolean(codeDisplay),
      customFooterNote: 'Merci pour votre confiance · E-TOPUP',
    },
  };

  return {
    form,
    categoryLabel,
    dateIso: order.createdAtIso || new Date().toISOString(),
    discountAmount: Math.max(0, order.discountAmount || 0),
    promoCode: order.promoCode || '',
    fulfillmentStatus: order.fulfillmentStatus,
  };
}

export function mapHexzStatusToPaymentStatus(status: string | null | undefined): PaymentStatus {
  const s = (status || '').trim().toLowerCase();
  if (s === 'completed' || s === 'partially_completed' || s === 'confirmed') {
    return 'PAYÉ';
  }
  if (s === 'refunded') {
    return 'REMBOURSÉ';
  }
  if (s === 'cancelled' || s === 'failed') {
    return 'ANNULÉ';
  }
  return 'EN ATTENTE';
}

function buildDeterministicReceiptNumber(ref: string, iso: string | null): string {
  const dateObj = iso ? new Date(iso) : new Date();
  const d = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const y = d.getFullYear().toString().slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const suffix = ref.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase().padStart(4, 'X');
  return `ETP-GC-${y}${m}${day}-${suffix}`.slice(0, 64);
}

function clampText(val: string | null | undefined, max: number): string {
  if (!val) return '';
  return val.trim().slice(0, max);
}

export function buildSavedOrderFromHexzOrder(
  order: HexzOrderDetail,
  opts?: {
    catalog?: CatalogItem[];
    publicCatalog?: PublicCatalogItem[];
    settings?: StoreSettings;
    customerNameOverride?: string;
    section?: string | null;
  }
): SavedOrder {
  const firstLine = order.items[0];
  const productName = clampText(firstLine?.productName || 'Commande HEXZ', 140) || 'Commande HEXZ';
  const brand =
    clampText(inferBrandFromHexzProduct(null, productName) || 'HEXZ', 80) || 'HEXZ';
  const region =
    clampText(formatHexzRegionLabel(firstLine?.region || 'US') || 'US', 80) || 'US';
  const quantity = Math.max(1, Math.min(1000, Math.round(firstLine?.quantity ?? 1)));

  let supplierUnitCost: number | null = firstLine?.unitPrice ?? null;
  if (supplierUnitCost === null && order.totalAmount !== null && quantity > 0) {
    supplierUnitCost = Math.round((order.totalAmount / quantity) * 10000) / 10000;
  }

  const matchedAdminCat = opts?.catalog?.find(
    (c) =>
      c.brand.toLowerCase() === brand.toLowerCase() &&
      c.productName.toLowerCase() === productName.toLowerCase()
  );
  const matchedPubCat = opts?.publicCatalog?.find(
    (c) =>
      (firstLine?.productId && c.hexzProductId === firstLine.productId) ||
      (c.brand.toLowerCase() === brand.toLowerCase() &&
        c.productName.toLowerCase() === productName.toLowerCase())
  );

  const unitSellingPrice =
    matchedPubCat?.priceUsd ??
    matchedAdminCat?.sellingPrice ??
    (supplierUnitCost !== null ? computePvuForCurrency(supplierUnitCost, 'USD') : null) ??
    0;
  const totalAmount = roundMoney(unitSellingPrice * quantity);

  const allCodes =
    order.codes.length > 0 ? order.codes : order.items.flatMap((l) => l.codes);
  const giftCardCode = clampText(allCodes.join(' · '), 140);

  const ref = clampText(order.referenceCode || order.id, 120) || `HX-${Date.now()}`;
  const safeIdPart = ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || `${Date.now()}`;

  const customerName =
    clampText(opts?.customerNameOverride, 120) ||
    clampText(order.note, 120) ||
    clampText(firstLine?.playerName ? `Joueur ${firstLine.playerName}` : '', 120) ||
    'Client HEXZ';

  const noteParts: string[] = [];
  if (firstLine?.playerName) noteParts.push(`Joueur : ${firstLine.playerName}`);
  if (order.note && order.note !== customerName) noteParts.push(order.note);
  if (order.sandbox) noteParts.push('HEXZ Sandbox');
  if (order.statusReasonMessage) noteParts.push(order.statusReasonMessage);

  const nowIso = order.createdAt || new Date().toISOString();
  const categoryResolved = resolveReceiptCategory({
    category: matchedPubCat?.category,
    hexzSection: opts?.section ?? matchedPubCat?.hexzSection,
    brand,
    productName,
    catalog: opts?.publicCatalog,
  });

  return {
    id: `hxord-${safeIdPart}`,
    receiptNumber: buildDeterministicReceiptNumber(ref, order.createdAt),
    customerName,
    customerWhatsapp: '',
    customerEmail: '',
    customerOrderId: clampText(ref, 80),
    category: categoryResolved.categoryId || undefined,
    brand,
    productName,
    faceValue: matchedPubCat?.faceValue ?? matchedAdminCat?.faceValue ?? null,
    currency: clampText(order.currency || 'USD', 12) || 'USD',
    region,
    quantity,
    giftCardCode,
    supplierPurchasePrice: supplierUnitCost,
    unitSellingPrice,
    extraFees: 0,
    totalAmount,
    saleCurrency: 'USD',
    paymentMethod: 'Autre',
    paymentStatus: mapHexzStatusToPaymentStatus(order.status),
    paymentReference: ref,
    note: clampText(noteParts.join(' · '), 500),
    supplierOrderRef: ref,
    supplierOrderDate: clampText(
      formatHexzDateForReceipt(order.completedAt ?? order.createdAt) || '',
      64
    ),
    showSupplierRef: true,
    showRegionNotice: true,
    showWhatsappContact: false,
    showUnitBreakdown: true,
    showGiftCardCode: Boolean(giftCardCode),
    customFooterNote: 'Merci pour votre confiance',
    createdAtIso: nowIso,
    updatedAtIso: new Date().toISOString(),
  };
}

export function buildSavedOrderFromHexzLikesOrder(
  likesOrder: HexzLikesOrder,
  opts?: { customerNameOverride?: string }
): SavedOrder {
  const ref =
    clampText(likesOrder.referenceCode || likesOrder.id, 120) || `HXL-${Date.now()}`;
  const safeIdPart = ref.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80) || `${Date.now()}`;
  const supplierCost = likesOrder.totalAmount;
  const sellingPrice =
    supplierCost !== null ? computePvuForCurrency(supplierCost, 'USD') ?? supplierCost : 0;

  const customerName =
    clampText(opts?.customerNameOverride, 120) ||
    `Joueur ${likesOrder.playerId}`.slice(0, 120);

  const noteParts = [
    `ID Joueur : ${likesOrder.playerId} (${likesOrder.deliveredQuantity}/${likesOrder.quantity} likes)`,
  ];
  if (likesOrder.sandbox) noteParts.push('HEXZ Sandbox');

  return {
    id: `hxlks-${safeIdPart}`,
    receiptNumber: buildDeterministicReceiptNumber(ref, likesOrder.createdAt),
    customerName,
    customerWhatsapp: '',
    customerEmail: '',
    customerOrderId: clampText(ref, 80),
    category: 'topup_game',
    brand: 'Free Fire',
    productName: `Free Fire ${likesOrder.quantity} Likes`,
    faceValue: null,
    currency: clampText(likesOrder.currency || 'USD', 12) || 'USD',
    region: clampText(formatHexzRegionLabel(likesOrder.region) || likesOrder.region, 80) || 'SAC',
    quantity: 1,
    giftCardCode: '',
    supplierPurchasePrice: supplierCost,
    unitSellingPrice: sellingPrice,
    extraFees: 0,
    totalAmount: roundMoney(sellingPrice),
    saleCurrency: 'USD',
    paymentMethod: 'Autre',
    paymentStatus:
      likesOrder.status === 'cancelled'
        ? 'ANNULÉ'
        : likesOrder.status === 'refunded'
        ? 'REMBOURSÉ'
        : likesOrder.status === 'completed'
        ? 'PAYÉ'
        : 'EN ATTENTE',
    paymentReference: ref,
    note: clampText(noteParts.join(' · '), 500),
    supplierOrderRef: ref,
    supplierOrderDate: clampText(formatHexzDateForReceipt(likesOrder.createdAt) || '', 64),
    showSupplierRef: true,
    showRegionNotice: true,
    showWhatsappContact: false,
    showUnitBreakdown: true,
    showGiftCardCode: false,
    customFooterNote: 'Merci pour votre confiance',
    createdAtIso: likesOrder.createdAt || new Date().toISOString(),
    updatedAtIso: new Date().toISOString(),
  };
}
