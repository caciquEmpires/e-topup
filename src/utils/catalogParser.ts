import type { CatalogItem, ScanExtractionResult } from '../types/receipt';
import { parseOptionalNumber } from './orderMath.ts';

export interface ParsedCatalogImportRow {
  brand: string;
  productName: string;
  faceValue: number | null;
  currency: string;
  region: string;
  supplierPurchasePrice: number | null;
  sellingPrice: number | null;
}

/**
 * Parses a pasted CSV/TSV price table with columns:
 * Brand | Product | FaceValue | Currency | Region | SupplierPrice | SellingPrice
 * Header row is automatically skipped if detected.
 */
export function parsePriceTableText(rawText: string): {
  rows: ParsedCatalogImportRow[];
  skippedLines: number;
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: ParsedCatalogImportRow[] = [];
  let skippedLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const cells = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));

    // Skip likely header row
    if (
      i === 0 &&
      /marque|brand|produit|product|prix|price|vente|selling/i.test(cells.join(' '))
    ) {
      continue;
    }

    if (cells.length < 2 || !cells[0] || !cells[1]) {
      skippedLines++;
      continue;
    }

    const brand = cells[0];
    const productName = cells[1];
    const faceValue = parseOptionalNumber(cells[2]);
    const currency = (cells[3] || 'USD').toUpperCase();
    const region = cells[4] || 'US (Estados Unidos)';
    const supplierPurchasePrice = parseOptionalNumber(cells[5]);
    const sellingPrice = parseOptionalNumber(cells[6]);

    rows.push({
      brand,
      productName,
      faceValue,
      currency,
      region,
      supplierPurchasePrice,
      sellingPrice,
    });
  }

  return { rows, skippedLines };
}

export function mergeImportedRowsIntoCatalog(
  existingCatalog: CatalogItem[],
  rows: ParsedCatalogImportRow[]
): CatalogItem[] {
  const next = [...existingCatalog];

  for (const row of rows) {
    const matchIdx = next.findIndex(
      (item) =>
        item.brand.toLowerCase() === row.brand.toLowerCase() &&
        item.productName.toLowerCase() === row.productName.toLowerCase() &&
        item.region.toLowerCase() === row.region.toLowerCase()
    );

    if (matchIdx >= 0) {
      const current = next[matchIdx];
      next[matchIdx] = {
        ...current,
        faceValue: row.faceValue !== null ? row.faceValue : current.faceValue,
        currency: row.currency || current.currency,
        supplierPurchasePrice:
          row.supplierPurchasePrice !== null
            ? row.supplierPurchasePrice
            : current.supplierPurchasePrice,
        sellingPrice:
          row.sellingPrice !== null ? row.sellingPrice : current.sellingPrice,
      };
    } else {
      const slug = `${row.brand}-${row.productName}-${row.region}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      next.push({
        id: `custom-${slug}-${Math.random().toString(36).slice(2, 6)}`,
        brand: row.brand,
        productName: row.productName,
        faceValue: row.faceValue,
        currency: row.currency,
        region: row.region,
        supplierPurchasePrice: row.supplierPurchasePrice,
        sellingPrice: row.sellingPrice,
        isCustom: true,
      });
    }
  }

  return next;
}

const SCAN_FIELD_LABELS: Record<
  keyof Omit<
    ScanExtractionResult,
    'category' | 'supplierNotice' | 'uncertainFields' | 'missingFields' | 'confidenceNotes'
  >,
  string
> = {
  brand: 'Marque',
  productName: 'Nom du produit',
  faceValue: 'Valeur faciale',
  currency: 'Devise',
  region: 'Région',
  quantity: 'Quantité',
  giftCardCode: 'Code / PIN carte cadeau',
  supplierPurchasePrice: "Prix d'achat fournisseur",
  supplierOrderRef: 'Référence commande fournisseur',
  supplierOrderDate: 'Date de commande fournisseur',
  supplierOrderStatus: 'Statut commande fournisseur',
};

export function normalizeScanResult(raw: Partial<ScanExtractionResult>): ScanExtractionResult {
  const cleanStr = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
  };
  const cleanNum = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === 'string') return parseOptionalNumber(v);
    return null;
  };

  const cleanCurrency = (v: unknown): string | null => {
    const rawCur = cleanStr(v);
    if (!rawCur) return null;
    const upper = rawCur.toUpperCase();
    if (upper === 'US$' || upper === '$US' || upper === '$' || upper === 'USD') return 'USD';
    if (upper === '€' || upper === 'EUR') return 'EUR';
    if (upper === '£' || upper === 'GBP') return 'GBP';
    return upper;
  };

  const normalized: ScanExtractionResult = {
    brand: cleanStr(raw.brand),
    productName: cleanStr(raw.productName),
    faceValue: cleanNum(raw.faceValue),
    currency: cleanCurrency(raw.currency),
    region: cleanStr(raw.region),
    quantity: (() => {
      const q = cleanNum(raw.quantity);
      return q !== null && q >= 1 && Number.isSafeInteger(q) ? q : null;
    })(),
    giftCardCode: cleanStr(raw.giftCardCode),
    supplierPurchasePrice: cleanNum(raw.supplierPurchasePrice),
    supplierOrderRef: cleanStr(raw.supplierOrderRef),
    supplierOrderDate: cleanStr(raw.supplierOrderDate),
    supplierOrderStatus: cleanStr(raw.supplierOrderStatus),
    supplierNotice: cleanStr(raw.supplierNotice),
    uncertainFields: Array.isArray(raw.uncertainFields)
      ? raw.uncertainFields.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    missingFields: [],
    confidenceNotes: cleanStr(raw.confidenceNotes) ?? '',
  };

  const detectedMissing: string[] = [];
  (Object.keys(SCAN_FIELD_LABELS) as Array<keyof typeof SCAN_FIELD_LABELS>).forEach((key) => {
    if (normalized[key] === null) {
      detectedMissing.push(SCAN_FIELD_LABELS[key]);
    }
  });
  normalized.missingFields = detectedMissing;

  return normalized;
}
