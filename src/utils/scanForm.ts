import type { CatalogItem, GiftCardOrderForm, ScanExtractionResult } from '../types/receipt.ts';
import type { PublicCatalogItem } from '../types/client.ts';
import { computePvuForCurrency } from './orderMath.ts';

// Applying a supplier screenshot starts a draft. It is never a buyer payment confirmation.
export function applySupplierScan(
  prev: GiftCardOrderForm,
  scan: ScanExtractionResult,
  focusManual: boolean,
  catalog: readonly CatalogItem[],
  publicCatalog: readonly PublicCatalogItem[]
): GiftCardOrderForm {
  const matchedCatalog = catalog.find(
    (item) =>
      scan.brand &&
      scan.productName &&
      item.brand.toLowerCase() === scan.brand.toLowerCase() &&
      item.productName.toLowerCase() === scan.productName.toLowerCase()
  );
  const matchedPub = publicCatalog.find(
    (item) =>
      scan.brand &&
      scan.productName &&
      item.brand.toLowerCase() === scan.brand.toLowerCase() &&
      item.productName.toLowerCase() === scan.productName.toLowerCase()
  );

  const supplierUsd =
    scan.supplierPurchasePrice ?? matchedCatalog?.supplierPurchasePrice ?? null;
  const computedPvu =
    supplierUsd !== null
      ? computePvuForCurrency(supplierUsd, prev.saleCurrency)
      : matchedCatalog?.sellingPrice ?? null;
  const decimals =
    prev.saleCurrency === 'DOP' || prev.saleCurrency === 'HTG' ? 0 : 2;

  const extractedNotice = scan.supplierNotice?.trim() || '';
  const existingNote = prev.note.trim();
  let nextNote = existingNote;
  if (extractedNotice) {
    if (!existingNote) {
      nextNote = extractedNotice;
    } else if (!existingNote.includes(extractedNotice)) {
      nextNote = `${existingNote}\n${extractedNotice}`;
    }
  }

  return {
    ...prev,
    catalogItemId: matchedCatalog?.id ?? '',
    isManualProduct: focusManual || !matchedCatalog,
    category: scan.category ?? matchedPub?.category ?? undefined,
    brand: scan.brand ?? '',
    productName: scan.productName ?? '',
    faceValue: scan.faceValue !== null ? String(scan.faceValue) : '',
    currency: scan.currency ?? prev.currency,
    region: scan.region ?? '',
    quantity: scan.quantity ?? 1,
    giftCardCode: scan.giftCardCode ?? '',
    paymentStatus: 'EN ATTENTE',
    paymentReference: '',
    supplierPurchasePrice:
      supplierUsd !== null ? String(supplierUsd) : '',
    unitSellingPrice:
      computedPvu !== null ? computedPvu.toFixed(decimals) : '',
    note: nextNote,
    supplierOrderRef: scan.supplierOrderRef ?? '',
    supplierOrderDate: scan.supplierOrderDate ?? '',
    receiptOptions: {
      ...prev.receiptOptions,
      showSupplierRef: Boolean(scan.supplierOrderRef),
      showGiftCardCode: Boolean(scan.giftCardCode),
    },
  };
}
