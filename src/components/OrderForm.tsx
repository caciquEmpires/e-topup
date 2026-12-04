import React from 'react';
import { Calculator, RefreshCw, RotateCcw, ScanLine, Server } from 'lucide-react';
import type {
  CatalogItem,
  GiftCardOrderForm,
  PaymentMethod,
  PaymentStatus,
} from '../types/receipt';
import type { HexzStatusPayload } from '../utils/hexzApi';
import {
  computeOrderTotals,
  computePvuBreakdown,
  computePvuForCurrency,
  formatMoney,
  formatSupplierPrice,
  generateReceiptNumber,
  parseOptionalNumber,
} from '../utils/orderMath';

interface OrderFormProps {
  form: GiftCardOrderForm;
  catalog: CatalogItem[];
  onChange: (updater: (prev: GiftCardOrderForm) => GiftCardOrderForm) => void;
  onSelectCatalogItem: (itemId: string) => void;
  onReset: () => void;
  onOpenScanner: () => void;
  onOpenHexz?: () => void;
  hexzStatus?: HexzStatusPayload | null;
  validationErrors: string[];
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'MonCash',
  'NatCash',
  'Virement bancaire',
  'Autre',
];

const PAYMENT_STATUSES: PaymentStatus[] = [
  'PAYÉ',
  'EN ATTENTE',
  'ANNULÉ',
  'REMBOURSÉ',
];

const SALE_CURRENCIES = ['USD', 'DOP', 'HTG', 'EUR', 'CAD'];
const CARD_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'BRL', 'MXN', 'TRY'];

export const OrderForm: React.FC<OrderFormProps> = ({
  form,
  catalog,
  onChange,
  onSelectCatalogItem,
  onReset,
  onOpenScanner,
  onOpenHexz,
  hexzStatus,
  validationErrors,
}) => {
  const brands = Array.from(new Set(catalog.map((c) => c.brand)));
  const filteredCatalog = form.brand
    ? catalog.filter((c) => c.brand === form.brand)
    : catalog;

  const totals = computeOrderTotals({
    quantity: form.quantity,
    unitSellingPrice: form.unitSellingPrice,
    extraFees: form.extraFees,
    supplierPurchasePrice: form.supplierPurchasePrice,
    saleCurrency: form.saleCurrency,
  });

  const supplierPriceNum = parseOptionalNumber(form.supplierPurchasePrice);
  const pvuPreview =
    supplierPriceNum !== null && supplierPriceNum > 0
      ? computePvuBreakdown(supplierPriceNum)
      : null;

  const inputClass =
    'w-full bg-[#09090B] border border-zinc-700/80 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/40 transition-colors';
  const labelClass = 'block text-xs font-medium text-zinc-300 mb-1.5';

  return (
    <section
      aria-label="Formulaire de nouvelle commande"
      className="bg-[#111216] border border-zinc-800 rounded-xl overflow-hidden"
    >
      {/* Form Header */}
      <div className="px-5 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white">
            Nouvelle commande
          </h2>
          <p className="text-xs text-zinc-400">
            Saisie manuelle, capture fournisseur ou import direct via l’API HEXZ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {onOpenHexz && (
            <button
              type="button"
              onClick={onOpenHexz}
              className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-900 text-amber-300 border border-amber-500/40 hover:border-amber-400 hover:bg-zinc-800/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Server className="w-4 h-4 text-amber-400" />
              <span>HEXZ API</span>
              {hexzStatus?.connected && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200">
                  {hexzStatus.sandbox ? 'Test' : 'Réel'}
                  {hexzStatus.availableBalance
                    ? ` · ${hexzStatus.availableBalance} ${hexzStatus.currency}`
                    : ''}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenScanner}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex-1 sm:flex-initial"
          >
            <ScanLine className="w-4 h-4" />
            Scanner une capture fournisseur
          </button>
          <button
            type="button"
            onClick={onReset}
            title="Réinitialiser le formulaire"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-300 border border-zinc-700 hover:text-white hover:border-zinc-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Réinitialiser
          </button>
        </div>
      </div>

      <div className="p-5 space-y-7">
        {/* Section 1: Informations client */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
            <h3 className="font-display text-sm font-semibold text-amber-400">
              01. Informations client
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="customerName" className={labelClass}>
                Nom du client *
              </label>
              <input
                id="customerName"
                type="text"
                value={form.customerName}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, customerName: e.target.value }))
                }
                placeholder="Ex. Jean Marc"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="customerWhatsapp" className={labelClass}>
                Numéro WhatsApp
              </label>
              <input
                id="customerWhatsapp"
                type="tel"
                value={form.customerWhatsapp}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, customerWhatsapp: e.target.value }))
                }
                placeholder="Ex. +509 3712-4490"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="customerEmail" className={labelClass}>
                Email du client (facultatif, pour partage)
              </label>
              <input
                id="customerEmail"
                type="email"
                value={form.customerEmail}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, customerEmail: e.target.value }))
                }
                placeholder="Ex. client@gmail.com"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="customerOrderId" className={labelClass}>
                Identifiant de commande client (facultatif)
              </label>
              <input
                id="customerOrderId"
                type="text"
                value={form.customerOrderId}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, customerOrderId: e.target.value }))
                }
                placeholder="Ex. CMD-2026-042"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Détails de la carte cadeau */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
            <h3 className="font-display text-sm font-semibold text-amber-400">
              02. Détails de la carte cadeau
            </h3>

            <div className="inline-flex items-center p-0.5 bg-zinc-900 border border-zinc-800 rounded-lg">
              <button
                type="button"
                onClick={() =>
                  onChange((prev) => ({ ...prev, isManualProduct: false }))
                }
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  !form.isManualProduct
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Catalogue
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange((prev) => ({
                    ...prev,
                    isManualProduct: true,
                    catalogItemId: '',
                  }))
                }
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  form.isManualProduct
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Produit manuel
              </button>
            </div>
          </div>

          {!form.isManualProduct && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="catalogBrandFilter" className={labelClass}>
                  Marque (catalogue)
                </label>
                <select
                  id="catalogBrandFilter"
                  value={form.brand}
                  onChange={(e) => {
                    const nextBrand = e.target.value;
                    onChange((prev) => ({
                      ...prev,
                      brand: nextBrand,
                      catalogItemId: '',
                    }));
                  }}
                  className={inputClass}
                >
                  <option value="">Toutes les marques</option>
                  {brands.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="catalogProductSelect" className={labelClass}>
                  Produit du catalogue
                </label>
                <select
                  id="catalogProductSelect"
                  value={form.catalogItemId}
                  onChange={(e) => onSelectCatalogItem(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Sélectionner une carte cadeau...</option>
                  {filteredCatalog.map((item) => {
                    const buyLabel =
                      item.supplierPurchasePrice !== null
                        ? `${item.supplierPurchasePrice.toFixed(4)} ${item.currency}`
                        : 'Achat n/d';
                    const sellLabel =
                      item.sellingPrice !== null
                        ? ` · Vente ${item.sellingPrice.toFixed(2)}`
                        : '';
                    return (
                      <option key={item.id} value={item.id}>
                        {form.brand ? item.productName : `${item.brand} · ${item.productName}`} ({buyLabel}{sellLabel})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="brandInput" className={labelClass}>
                Marque de la carte cadeau *
              </label>
              <input
                id="brandInput"
                type="text"
                value={form.brand}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, brand: e.target.value }))
                }
                placeholder="Ex. Disney+, Amazon, Apple..."
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="productNameInput" className={labelClass}>
                Nom du produit *
              </label>
              <input
                id="productNameInput"
                type="text"
                value={form.productName}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, productName: e.target.value }))
                }
                placeholder="Ex. Disney 10 USD"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="faceValueInput" className={labelClass}>
                Valeur faciale
              </label>
              <input
                id="faceValueInput"
                type="text"
                inputMode="decimal"
                value={form.faceValue}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, faceValue: e.target.value }))
                }
                placeholder="Ex. 10"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="cardCurrencySelect" className={labelClass}>
                Devise carte
              </label>
              <select
                id="cardCurrencySelect"
                value={form.currency}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, currency: e.target.value }))
                }
                className={inputClass}
              >
                {CARD_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2">
              <label htmlFor="regionInput" className={labelClass}>
                Région / Pays de validité *
              </label>
              <input
                id="regionInput"
                type="text"
                value={form.region}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, region: e.target.value }))
                }
                placeholder="Ex. US (Estados Unidos)"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="quantityInput" className={labelClass}>
                Quantité *
              </label>
              <input
                id="quantityInput"
                type="number"
                min={1}
                max={1000}
                value={form.quantity}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    quantity: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                  }))
                }
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label htmlFor="supplierPriceInput" className={labelClass}>
                Achat fournisseur
              </label>
              <input
                id="supplierPriceInput"
                type="text"
                inputMode="decimal"
                value={form.supplierPurchasePrice}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    supplierPurchasePrice: e.target.value,
                  }))
                }
                placeholder="Facultatif"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label htmlFor="unitSellingPriceInput" className="text-xs font-medium text-zinc-300">
                  Prix vente unitaire *
                </label>
                {supplierPriceNum !== null && supplierPriceNum > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextPvu = computePvuForCurrency(supplierPriceNum, form.saleCurrency);
                      if (nextPvu !== null) {
                        const decimals =
                          form.saleCurrency === 'DOP' || form.saleCurrency === 'HTG' ? 0 : 2;
                        onChange((prev) => ({
                          ...prev,
                          unitSellingPrice: nextPvu.toFixed(decimals),
                        }));
                      }
                    }}
                    title="Calculer le PVU automatique (×1,11 arrondi)"
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    <Calculator className="w-3 h-3" />
                    Auto
                  </button>
                )}
              </div>
              <input
                id="unitSellingPriceInput"
                type="text"
                inputMode="decimal"
                value={form.unitSellingPrice}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    unitSellingPrice: e.target.value,
                  }))
                }
                placeholder="Ex. 16.50"
                className={`${inputClass} font-mono tabular-nums border-amber-500/50`}
              />
            </div>

            <div>
              <label htmlFor="extraFeesInput" className={labelClass}>
                Frais suppl.
              </label>
              <input
                id="extraFeesInput"
                type="text"
                inputMode="decimal"
                value={form.extraFees}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, extraFees: e.target.value }))
                }
                placeholder="0.00"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          {/* Gift Card Redemption Code */}
          <div>
            <label htmlFor="giftCardCodeInput" className={labelClass}>
              Code / PIN de la carte cadeau (affiché sur le reçu et dans le QR E-Wallet)
            </label>
            <input
              id="giftCardCodeInput"
              type="text"
              value={form.giftCardCode}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, giftCardCode: e.target.value.toUpperCase() }))
              }
              placeholder="Ex. NAA3NEPPGGT3S58W"
              className={`${inputClass} font-mono tracking-wider text-amber-300`}
            />
          </div>

          {/* Supplier Ref & Sale Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="saleCurrencySelect" className={labelClass}>
                Devise de facturation
              </label>
              <select
                id="saleCurrencySelect"
                value={form.saleCurrency}
                onChange={(e) => {
                  const nextCurrency = e.target.value;
                  onChange((prev) => {
                    const supplierUsd = parseOptionalNumber(prev.supplierPurchasePrice);
                    let nextUnitPrice = prev.unitSellingPrice;
                    if (supplierUsd !== null && supplierUsd > 0) {
                      const pvu = computePvuForCurrency(supplierUsd, nextCurrency);
                      if (pvu !== null) {
                        const decimals =
                          nextCurrency === 'DOP' || nextCurrency === 'HTG' ? 0 : 2;
                        nextUnitPrice = pvu.toFixed(decimals);
                      }
                    }
                    return {
                      ...prev,
                      saleCurrency: nextCurrency,
                      unitSellingPrice: nextUnitPrice,
                    };
                  });
                }}
                className={inputClass}
              >
                {SALE_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="supplierOrderRefInput" className={labelClass}>
                Réf. commande fournisseur
              </label>
              <input
                id="supplierOrderRefInput"
                type="text"
                value={form.supplierOrderRef}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, supplierOrderRef: e.target.value }))
                }
                placeholder="Optionnel / issu du scan"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="supplierOrderDateInput" className={labelClass}>
                Date commande fournisseur
              </label>
              <input
                id="supplierOrderDateInput"
                type="text"
                value={form.supplierOrderDate}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    supplierOrderDate: e.target.value,
                  }))
                }
                placeholder="Ex. 01/12/2026, 22:36"
                className={inputClass}
              />
            </div>
          </div>

          {/* Live Margin, PVU Breakdown & Cost Summary */}
          <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg px-4 py-2.5 space-y-1.5 text-xs tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-zinc-400">
                <span>
                  Coût fournisseur :{' '}
                  <strong className="font-mono text-zinc-200">
                    {formatSupplierPrice(totals.supplierTotalCost, form.currency)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Marge estimée :{' '}
                  <strong
                    className={`font-mono ${
                      totals.grossMargin !== null && totals.grossMargin >= 0
                        ? 'text-emerald-400'
                        : totals.grossMargin !== null
                        ? 'text-rose-400'
                        : 'text-zinc-400'
                    }`}
                  >
                    {totals.grossMargin !== null
                      ? `${totals.grossMargin >= 0 ? '+' : ''}${formatMoney(
                          totals.grossMargin,
                          form.saleCurrency
                        )}${totals.marginPercent !== null ? ` (${totals.marginPercent}%)` : ''}`
                      : 'Non calculable'}
                  </strong>
                </span>
              </div>
              <div className="font-mono font-bold text-amber-400">
                Total : {formatMoney(totals.totalAmount, form.saleCurrency)}
              </div>
            </div>

            {pvuPreview && (
              <div className="pt-1.5 border-t border-zinc-800/80 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                <span className="text-zinc-500">Barème PVU (×1,11) :</span>
                <span className="font-mono text-zinc-200">
                  {pvuPreview.usd.toFixed(2)} USD
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-zinc-200">{pvuPreview.dop} DOP</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-zinc-200">{pvuPreview.htg} HTG</span>
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Paiement */}
        <div className="space-y-4">
          <div className="border-b border-zinc-800/80 pb-2">
            <h3 className="font-display text-sm font-semibold text-amber-400">
              03. Paiement
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="paymentMethodSelect" className={labelClass}>
                Moyen de paiement
              </label>
              <select
                id="paymentMethodSelect"
                value={form.paymentMethod}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    paymentMethod: e.target.value as PaymentMethod,
                  }))
                }
                className={inputClass}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="paymentStatusSelect" className={labelClass}>
                Statut du paiement
              </label>
              <select
                id="paymentStatusSelect"
                value={form.paymentStatus}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    paymentStatus: e.target.value as PaymentStatus,
                  }))
                }
                className={inputClass}
              >
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="paymentReferenceInput" className={labelClass}>
                Référence de paiement
              </label>
              <input
                id="paymentReferenceInput"
                type="text"
                value={form.paymentReference}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, paymentReference: e.target.value }))
                }
                placeholder="Ex. MC-88921"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="orderNoteInput" className={labelClass}>
              Note facultative
            </label>
            <textarea
              id="orderNoteInput"
              rows={2}
              value={form.note}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, note: e.target.value }))
              }
              placeholder="Instruction ou précision affichée sur le reçu..."
              className={inputClass}
            />
          </div>
        </div>

        {/* Section 4: Options du reçu */}
        <div className="space-y-4">
          <div className="border-b border-zinc-800/80 pb-2">
            <h3 className="font-display text-sm font-semibold text-amber-400">
              04. Options du reçu
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={form.receiptOptions.showWhatsappContact}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      showWhatsappContact: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Afficher le numéro WhatsApp sur le reçu
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={form.receiptOptions.showUnitBreakdown}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      showUnitBreakdown: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Afficher le détail unitaire et frais
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={form.receiptOptions.showRegionNotice}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      showRegionNotice: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Afficher l'avertissement de région
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={form.receiptOptions.showSupplierRef}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      showSupplierRef: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Afficher la référence fournisseur
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none py-1 sm:col-span-2">
              <input
                type="checkbox"
                checked={form.receiptOptions.showGiftCardCode}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      showGiftCardCode: e.target.checked,
                    },
                  }))
                }
                className="w-4 h-4 accent-amber-500 rounded"
              />
              Afficher le code cadeau sur le reçu et l'intégrer au QR E-Wallet
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="receiptNumberInput" className={labelClass}>
                Numéro de reçu
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="receiptNumberInput"
                  type="text"
                  value={form.receiptNumber}
                  onChange={(e) =>
                    onChange((prev) => ({ ...prev, receiptNumber: e.target.value }))
                  }
                  className={`${inputClass} font-mono`}
                />
                <button
                  type="button"
                  onClick={() =>
                    onChange((prev) => ({
                      ...prev,
                      receiptNumber: generateReceiptNumber(),
                    }))
                  }
                  aria-label="Générer un nouveau numéro de reçu"
                  className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-amber-400 hover:border-amber-500/50 transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="customFooterNoteInput" className={labelClass}>
                Note de pied de page
              </label>
              <input
                id="customFooterNoteInput"
                type="text"
                value={form.receiptOptions.customFooterNote}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    receiptOptions: {
                      ...prev.receiptOptions,
                      customFooterNote: e.target.value,
                    },
                  }))
                }
                placeholder="Ex. Merci pour votre achat chez E-TOPUP"
                className={inputClass}
              />
            </div>
          </div>
        </div>

        {validationErrors.length > 0 && (
          <div
            role="alert"
            className="text-xs bg-zinc-950 border border-amber-500/30 rounded-lg px-3.5 py-2.5 text-amber-300 space-y-1"
          >
            <div className="font-semibold">Champs requis avant enregistrement :</div>
            <ul className="list-disc list-inside text-zinc-300 space-y-0.5">
              {validationErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
};
