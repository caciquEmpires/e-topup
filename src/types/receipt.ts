export type PaymentMethod = 'MonCash' | 'NatCash' | 'Virement bancaire' | 'Autre';

export type PaymentStatus = 'PAYÉ' | 'EN ATTENTE' | 'ANNULÉ' | 'REMBOURSÉ';

export type WalletCardStatus = 'ACTIF' | 'UTILISÉ';

export interface CatalogItem {
  id: string;
  brand: string;
  productName: string;
  faceValue: number | null;
  currency: string;
  region: string;
  availableRegions?: string[];
  supplierPurchasePrice: number | null;
  sellingPrice: number | null;
  isCustom: boolean;
  priceSourceNote?: string;
}

export interface ReceiptOptions {
  showSupplierRef: boolean;
  showRegionNotice: boolean;
  showWhatsappContact: boolean;
  showUnitBreakdown: boolean;
  showGiftCardCode: boolean;
  customFooterNote: string;
}

export interface GiftCardOrderForm {
  receiptNumber: string;
  customerName: string;
  customerWhatsapp: string;
  customerEmail: string;
  customerOrderId: string;
  catalogItemId: string;
  isManualProduct: boolean;
  category?: string;
  brand: string;
  productName: string;
  faceValue: string;
  currency: string;
  region: string;
  quantity: number;
  giftCardCode: string;
  supplierPurchasePrice: string;
  unitSellingPrice: string;
  extraFees: string;
  saleCurrency: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference: string;
  note: string;
  supplierOrderRef: string;
  supplierOrderDate: string;
  receiptOptions: ReceiptOptions;
}

export interface SavedOrder {
  id: string;
  receiptNumber: string;
  customerName: string;
  customerWhatsapp: string;
  customerEmail: string;
  customerOrderId: string;
  category?: string;
  brand: string;
  productName: string;
  faceValue: number | null;
  currency: string;
  region: string;
  quantity: number;
  giftCardCode: string;
  supplierPurchasePrice: number | null;
  unitSellingPrice: number;
  extraFees: number;
  totalAmount: number;
  saleCurrency: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference: string;
  note: string;
  supplierOrderRef: string;
  supplierOrderDate: string;
  showSupplierRef: boolean;
  showRegionNotice: boolean;
  showWhatsappContact: boolean;
  showUnitBreakdown: boolean;
  showGiftCardCode: boolean;
  customFooterNote: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface WalletCard {
  id: string;
  receiptNumber: string;
  brand: string;
  productName: string;
  faceValue: number | null;
  currency: string;
  region: string;
  giftCardCode: string;
  status: WalletCardStatus;
  notes: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ScanExtractionResult {
  category?: string | null;
  brand: string | null;
  productName: string | null;
  faceValue: number | null;
  currency: string | null;
  region: string | null;
  quantity: number | null;
  giftCardCode: string | null;
  supplierPurchasePrice: number | null;
  supplierOrderRef: string | null;
  supplierOrderDate: string | null;
  supplierOrderStatus: string | null;
  supplierNotice: string | null;
  uncertainFields: string[];
  missingFields: string[];
  confidenceNotes: string;
}
