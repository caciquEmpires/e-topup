import type { GiftCardOrderForm, PaymentStatus } from '../types/receipt';

export const PRICING_RULES = {
  markupMultiplier: 1.11,
  dopPerUsd: 68,
  htgPerUsd: 148.99,
} as const;

export interface PvuBreakdown {
  supplierUsd: number;
  rawUsd: number;
  usd: number;
  rawDop: number;
  dop: number;
  rawHtg: number;
  htg: number;
}

/**
 * Computes unit selling price (PVU) from supplier USD price:
 * - USD: ceil((supplierUsd * 1.11) to nearest $0.50) -> e.g. 14.7612 * 1.11 = 16.384932 -> 16.50
 * - DOP: round(usd * 68) -> e.g. 16.50 * 68 = 1122 DOP
 * - HTG: ceil((usd * 148.99) to nearest 10 HTG) -> e.g. 16.50 * 148.99 = 2458.335 -> 2460 HTG
 */
export function computePvuBreakdown(supplierUsd: number): PvuBreakdown {
  const rawUsd = supplierUsd * PRICING_RULES.markupMultiplier;
  const usd = Math.ceil(rawUsd * 2) / 2;
  const rawDop = rawUsd * PRICING_RULES.dopPerUsd;
  const dop = Math.round(usd * PRICING_RULES.dopPerUsd);
  const rawHtg = rawUsd * PRICING_RULES.htgPerUsd;
  const htg = Math.ceil((usd * PRICING_RULES.htgPerUsd) / 10) * 10;

  return {
    supplierUsd,
    rawUsd,
    usd,
    rawDop,
    dop,
    rawHtg,
    htg,
  };
}

export function computePvuForCurrency(
  supplierUsd: number | null,
  saleCurrency: string
): number | null {
  if (supplierUsd === null || !Number.isFinite(supplierUsd) || supplierUsd <= 0) {
    return null;
  }
  const breakdown = computePvuBreakdown(supplierUsd);
  switch (saleCurrency.toUpperCase()) {
    case 'USD':
      return breakdown.usd;
    case 'DOP':
      return breakdown.dop;
    case 'HTG':
      return breakdown.htg;
    default:
      return breakdown.usd;
  }
}

export interface OrderTotals {
  quantity: number;
  unitSellingPrice: number;
  extraFees: number;
  subtotal: number;
  totalAmount: number;
  supplierUnitCost: number | null;
  supplierTotalCost: number | null;
  grossMargin: number | null;
  marginPercent: number | null;
}

export function parseOptionalNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function computeOrderTotals(params: {
  quantity: number;
  unitSellingPrice: string | number | null | undefined;
  extraFees: string | number | null | undefined;
  supplierPurchasePrice: string | number | null | undefined;
  saleCurrency?: string;
}): OrderTotals {
  const quantity = Number.isInteger(params.quantity) && params.quantity > 0 ? params.quantity : 1;
  const unitSellingPrice = parseOptionalNumber(params.unitSellingPrice) ?? 0;
  const extraFees = parseOptionalNumber(params.extraFees) ?? 0;
  const subtotal = roundMoney(quantity * unitSellingPrice);
  const totalAmount = roundMoney(subtotal + extraFees);

  const supplierUnitCost = parseOptionalNumber(params.supplierPurchasePrice);
  const supplierTotalCostUsd =
    supplierUnitCost !== null ? roundMoney(supplierUnitCost * quantity) : null;

  const saleCurrency = (params.saleCurrency || 'USD').toUpperCase();
  const rate =
    saleCurrency === 'DOP'
      ? PRICING_RULES.dopPerUsd
      : saleCurrency === 'HTG'
      ? PRICING_RULES.htgPerUsd
      : 1;

  const supplierTotalCostInSaleCurrency =
    supplierTotalCostUsd !== null ? roundMoney(supplierTotalCostUsd * rate) : null;

  let grossMargin: number | null = null;
  let marginPercent: number | null = null;

  if (supplierTotalCostInSaleCurrency !== null && unitSellingPrice > 0) {
    grossMargin = roundMoney(subtotal - supplierTotalCostInSaleCurrency);
    if (supplierTotalCostInSaleCurrency > 0) {
      marginPercent =
        Math.round(((grossMargin / supplierTotalCostInSaleCurrency) * 100) * 100) / 100;
    }
  }

  return {
    quantity,
    unitSellingPrice,
    extraFees,
    subtotal,
    totalAmount,
    supplierUnitCost,
    supplierTotalCost: supplierTotalCostUsd,
    grossMargin,
    marginPercent,
  };
}

export function computeCatalogMargin(
  supplierPurchasePrice: number | null,
  sellingPrice: number | null
): { margin: number | null; marginPercent: number | null } {
  if (
    supplierPurchasePrice === null ||
    sellingPrice === null ||
    !Number.isFinite(supplierPurchasePrice) ||
    !Number.isFinite(sellingPrice)
  ) {
    return { margin: null, marginPercent: null };
  }
  const margin = Math.round((sellingPrice - supplierPurchasePrice) * 10000) / 10000;
  const marginPercent =
    supplierPurchasePrice > 0
      ? Math.round(((margin / supplierPurchasePrice) * 100) * 100) / 100
      : null;
  return { margin, marginPercent };
}

export function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatMoney(amount: number | null, currency = 'USD', decimals?: number): string {
  if (amount === null || !Number.isFinite(amount)) return '—';
  const cur = currency.toUpperCase();
  const resolvedDecimals = decimals ?? (cur === 'DOP' || cur === 'HTG' ? 0 : 2);
  return `${amount.toLocaleString('fr-FR', {
    minimumFractionDigits: resolvedDecimals,
    maximumFractionDigits: resolvedDecimals,
  })} ${cur}`;
}

export function formatSupplierPrice(amount: number | null, currency = 'USD'): string {
  if (amount === null || !Number.isFinite(amount)) return 'Non fourni';
  return `${amount.toLocaleString('fr-FR', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })} ${currency}`;
}

export function generateReceiptNumber(date = new Date()): string {
  const y = date.getFullYear().toString().slice(-2);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `ETP-GC-${y}${m}${d}-${rand}`;
}

export function getStatusVisual(status: PaymentStatus): {
  label: PaymentStatus;
  badgeClasses: string;
  receiptTextColor: string;
  receiptBgColor: string;
  receiptBorderColor: string;
} {
  switch (status) {
    case 'PAYÉ':
      return {
        label: 'PAYÉ',
        badgeClasses: 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10',
        receiptTextColor: '#047857',
        receiptBgColor: '#ECFDF5',
        receiptBorderColor: '#A7F3D0',
      };
    case 'EN ATTENTE':
      return {
        label: 'EN ATTENTE',
        badgeClasses: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
        receiptTextColor: '#B45309',
        receiptBgColor: '#FFFBEB',
        receiptBorderColor: '#FDE68A',
      };
    case 'ANNULÉ':
      return {
        label: 'ANNULÉ',
        badgeClasses: 'text-rose-400 border-rose-500/40 bg-rose-500/10',
        receiptTextColor: '#BE123C',
        receiptBgColor: '#FFF1F2',
        receiptBorderColor: '#FECDD3',
      };
    case 'REMBOURSÉ':
      return {
        label: 'REMBOURSÉ',
        badgeClasses: 'text-sky-400 border-sky-500/40 bg-sky-500/10',
        receiptTextColor: '#0369A1',
        receiptBgColor: '#F0F9FF',
        receiptBorderColor: '#BAE6FD',
      };
  }
}

export function validateOrderForm(form: GiftCardOrderForm): string[] {
  const errors: string[] = [];
  if (!form.customerName.trim()) {
    errors.push('Le nom du client est requis.');
  }
  if (!form.brand.trim()) {
    errors.push('La marque de la carte cadeau est requise.');
  }
  if (!form.productName.trim()) {
    errors.push('Le nom du produit est requis.');
  }
  if (!form.region.trim()) {
    errors.push('La région ou le pays de validité est requis.');
  }
  if (!Number.isInteger(form.quantity) || form.quantity < 1) {
    errors.push('La quantité doit être au minimum 1.');
  }
  const unitPrice = parseOptionalNumber(form.unitSellingPrice);
  if (unitPrice === null) {
    errors.push('Le prix de vente unitaire est requis.');
  }
  return errors;
}

export function buildWhatsappSummary(
  form: GiftCardOrderForm,
  dateLabel: string,
  categoryLabel?: string,
  discountAmount = 0
): string {
  const totals = computeOrderTotals({
    quantity: form.quantity,
    unitSellingPrice: form.unitSellingPrice,
    extraFees: form.extraFees,
    supplierPurchasePrice: form.supplierPurchasePrice,
    saleCurrency: form.saleCurrency,
  });
  const finalTotal = Math.max(0, roundMoney(totals.totalAmount - discountAmount));
  const resolvedCategory = categoryLabel?.trim() || 'Produit numérique';

  const lines = [
    `*E-TOPUP — REÇU ÉLECTRONIQUE : ${resolvedCategory}*`,
    `Reçu N° : ${form.receiptNumber}`,
    `Date : ${dateLabel}`,
    `Statut : *${form.paymentStatus}*`,
    `--------------------------------`,
    `Client : ${form.customerName || '—'}`,
  ];

  if (form.receiptOptions.showWhatsappContact && form.customerWhatsapp.trim()) {
    lines.push(`WhatsApp : ${form.customerWhatsapp.trim()}`);
  }
  if (form.customerOrderId.trim()) {
    lines.push(`ID Commande : ${form.customerOrderId.trim()}`);
  }

  lines.push(
    `--------------------------------`,
    `Catégorie : ${resolvedCategory}`,
    `Marque : ${form.brand || '—'}`,
    `Produit : ${form.productName || '—'}`,
    `Région : ${form.region || '—'}`,
    `Quantité : ${totals.quantity}`,
    `Prix unitaire : ${formatMoney(totals.unitSellingPrice, form.saleCurrency)}`,
  );

  if (totals.extraFees > 0) {
    lines.push(`Frais supplémentaires : ${formatMoney(totals.extraFees, form.saleCurrency)}`);
  }
  if (discountAmount > 0) {
    lines.push(`Remise promo : -${formatMoney(discountAmount, form.saleCurrency)}`);
  }

  lines.push(`*TOTAL : ${formatMoney(finalTotal, form.saleCurrency)}*`);

  if (form.receiptOptions.showGiftCardCode && form.giftCardCode.trim()) {
    lines.push(`Code / PIN : \`${form.giftCardCode.trim()}\``);
  }

  lines.push(`Paiement : ${form.paymentMethod}`);

  if (form.paymentReference.trim()) {
    lines.push(`Réf. paiement : ${form.paymentReference.trim()}`);
  }
  if (form.receiptOptions.showSupplierRef && form.supplierOrderRef.trim()) {
    lines.push(`Réf. fournisseur : ${form.supplierOrderRef.trim()}`);
  }
  if (form.note.trim()) {
    lines.push(`Note : ${form.note.trim()}`);
  }
  if (form.receiptOptions.showRegionNotice && form.region.trim()) {
    lines.push(`_Valide uniquement sur les comptes de la région : ${form.region.trim()}_`);
  }
  if (form.receiptOptions.customFooterNote.trim()) {
    lines.push(form.receiptOptions.customFooterNote.trim());
  }

  return lines.join('\n');
}

export function buildEmailShareContent(
  form: GiftCardOrderForm,
  dateLabel: string,
  walletClaimUrl: string,
  categoryLabel?: string,
  discountAmount = 0
): { subject: string; body: string; mailtoHref: string } {
  const totals = computeOrderTotals({
    quantity: form.quantity,
    unitSellingPrice: form.unitSellingPrice,
    extraFees: form.extraFees,
    supplierPurchasePrice: form.supplierPurchasePrice,
    saleCurrency: form.saleCurrency,
  });
  const finalTotal = Math.max(0, roundMoney(totals.totalAmount - discountAmount));
  const resolvedCategory = categoryLabel?.trim() || 'Produit numérique';

  const subject = `Reçu E-TOPUP ${form.receiptNumber} — ${form.brand || resolvedCategory} ${form.productName || ''}`.trim();

  const lines = [
    `Bonjour ${form.customerName.trim() || ''},`.trim(),
    '',
    `Voici votre reçu E-TOPUP pour votre commande :`,
    '',
    `Reçu électronique : ${resolvedCategory}`,
    `Numéro de reçu : ${form.receiptNumber}`,
    `Catégorie : ${resolvedCategory}`,
    `Date : ${dateLabel}`,
    `Statut : ${form.paymentStatus}`,
    `Produit : ${form.brand} — ${form.productName}`,
    `Région de validité : ${form.region}`,
    `Quantité : ${totals.quantity}`,
    `Prix unitaire : ${formatMoney(totals.unitSellingPrice, form.saleCurrency)}`,
  ];

  if (totals.extraFees > 0) {
    lines.push(`Frais supplémentaires : ${formatMoney(totals.extraFees, form.saleCurrency)}`);
  }
  if (discountAmount > 0) {
    lines.push(`Remise promo : -${formatMoney(discountAmount, form.saleCurrency)}`);
  }

  lines.push(
    `Total facturé : ${formatMoney(finalTotal, form.saleCurrency)}`,
    `Moyen de paiement : ${form.paymentMethod}`,
  );

  if (form.paymentReference.trim()) {
    lines.push(`Référence paiement : ${form.paymentReference.trim()}`);
  }
  if (form.receiptOptions.showGiftCardCode && form.giftCardCode.trim()) {
    lines.push('', `CODE D'ACTIVATION / PIN : ${form.giftCardCode.trim()}`);
  }
  if (walletClaimUrl) {
    lines.push('', `Ajouter ce produit dans votre E-Wallet E-TOPUP : ${walletClaimUrl}`);
  }
  if (form.note.trim()) {
    lines.push('', `Note : ${form.note.trim()}`);
  }
  if (form.receiptOptions.showRegionNotice && form.region.trim()) {
    lines.push(
      '',
      `Note importante : ce produit est valide uniquement sur les comptes enregistrés dans la région ${form.region.trim()}.`
    );
  }
  if (form.receiptOptions.customFooterNote.trim()) {
    lines.push('', form.receiptOptions.customFooterNote.trim());
  }

  const body = lines.join('\n');
  const recipient = encodeURIComponent(form.customerEmail.trim());
  const mailtoHref = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return { subject, body, mailtoHref };
}
