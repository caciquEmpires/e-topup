import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Mail,
  Printer,
  QrCode,
  Save,
  Wallet,
  X,
} from 'lucide-react';
import type { GiftCardOrderForm } from '../types/receipt';
import {
  buildEmailShareContent,
  buildWhatsappSummary,
  computeOrderTotals,
  formatMoney,
  getStatusVisual,
  validateOrderForm,
} from '../utils/orderMath';
import { downloadReceiptAsPng } from '../utils/receiptCanvasExport';
import { buildWalletQrPayload, encodeWalletQrUrl, type WalletQrPayload } from '../utils/walletQr';
import { EtopupLogo } from './EtopupLogo';

interface ReceiptPreviewProps {
  form: GiftCardOrderForm;
  onSaveOrder: () => Promise<void> | void;
  isSaving: boolean;
  saveFeedback: string | null;
  onAddToWallet: (payload: WalletQrPayload) => Promise<void> | void;
  isInWallet: boolean;
}

export const ReceiptPreview: React.FC<ReceiptPreviewProps> = ({
  form,
  onSaveOrder,
  isSaving,
  saveFeedback,
  onAddToWallet,
  isInWallet,
}) => {
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedEmailBody, setCopiedEmailBody] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailRecipient, setEmailRecipient] = useState(form.customerEmail);

  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    setEmailRecipient(form.customerEmail);
  }, [form.customerEmail]);

  const dateLabel = useMemo(() => {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date());
  }, [form.receiptNumber]);

  const totals = computeOrderTotals({
    quantity: form.quantity,
    unitSellingPrice: form.unitSellingPrice,
    extraFees: form.extraFees,
    supplierPurchasePrice: form.supplierPurchasePrice,
    saleCurrency: form.saleCurrency,
  });

  const statusVis = getStatusVisual(form.paymentStatus);
  const validationErrors = validateOrderForm(form);
  const canSave = validationErrors.length === 0;

  const walletClaimUrl = useMemo(() => encodeWalletQrUrl(form), [
    form.receiptNumber,
    form.brand,
    form.productName,
    form.faceValue,
    form.currency,
    form.region,
    form.giftCardCode,
    form.receiptOptions.showGiftCardCode,
  ]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(walletClaimUrl, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [walletClaimUrl]);

  const emailContent = useMemo(
    () =>
      buildEmailShareContent(
        { ...form, customerEmail: emailRecipient },
        dateLabel,
        walletClaimUrl
      ),
    [form, emailRecipient, dateLabel, walletClaimUrl]
  );

  const handleCopySummary = async () => {
    const text = buildWhatsappSummary(form, dateLabel);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsapp(true);
      setTimeout(() => setCopiedWhatsapp(false), 2200);
    } catch {
      setCopiedWhatsapp(false);
    }
  };

  const handleCopyGiftCode = async () => {
    if (!form.giftCardCode.trim()) return;
    try {
      await navigator.clipboard.writeText(form.giftCardCode.trim());
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleCopyEmailText = async () => {
    try {
      await navigator.clipboard.writeText(
        `Objet : ${emailContent.subject}\n\n${emailContent.body}`
      );
      setCopiedEmailBody(true);
      setTimeout(() => setCopiedEmailBody(false), 2200);
    } catch {
      setCopiedEmailBody(false);
    }
  };

  const hasGiftCodeOnReceipt = Boolean(
    form.receiptOptions.showGiftCardCode && form.giftCardCode.trim()
  );

  return (
    <div className="space-y-4">
      {/* Receipt Action Toolbar */}
      <div className="no-print space-y-2 bg-[#111216] border border-zinc-800 rounded-xl p-3">
        <button
          type="button"
          onClick={() => void onSaveOrder()}
          disabled={!canSave || isSaving}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          {isSaving ? 'Enregistrement...' : 'Enregistrer la commande'}
        </button>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => void downloadReceiptAsPng(form, dateLabel)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-100 border border-zinc-700 hover:border-amber-500/50 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            PNG
          </button>
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-zinc-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedWhatsapp ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedWhatsapp ? 'Copié' : 'WhatsApp'}
          </button>
          <button
            type="button"
            onClick={() => setIsEmailModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-amber-500/50 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            Email
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            aria-label="Imprimer ou enregistrer en PDF"
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-zinc-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div
          role="status"
          className="no-print text-xs font-medium px-3.5 py-2.5 rounded-lg bg-emerald-950/60 border border-emerald-500/30 text-emerald-300"
        >
          {saveFeedback}
        </div>
      )}

      {/* Live Electronic Receipt Card */}
      <article
        aria-label="Aperçu du reçu électronique E-TOPUP"
        data-testid="receipt-preview-card"
        className="print-only-receipt bg-white text-zinc-900 rounded-xl border border-amber-500/40 shadow-sm overflow-hidden"
      >
        {/* Obsidian & Gold Receipt Header */}
        <header className="bg-[#0D0E12] text-white px-6 py-5 border-b-[3px] border-amber-500">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <EtopupLogo variant="receipt" />
              <p className="text-xs font-medium tracking-wide text-amber-400">
                Reçu électronique · Carte cadeau numérique
              </p>
            </div>

            <div className="text-right space-y-1">
              <div className="text-[11px] font-medium text-zinc-400">Numéro de reçu</div>
              <div
                data-testid="receipt-number-display"
                className="font-mono text-sm font-bold text-white tabular-nums"
              >
                {form.receiptNumber}
              </div>
              <div className="text-xs text-zinc-400 tabular-nums">{dateLabel}</div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="receipt-status-badge"
              style={{
                color: statusVis.receiptTextColor,
                backgroundColor: statusVis.receiptBgColor,
                borderColor: statusVis.receiptBorderColor,
              }}
              className="inline-flex items-center px-2.5 py-1 rounded border font-mono text-xs font-bold tracking-wide"
            >
              STATUT : {form.paymentStatus}
            </span>
            <span className="text-xs text-zinc-400">
              Mode : <strong className="text-zinc-200 font-medium">{form.paymentMethod}</strong>
            </span>
          </div>
        </header>

        {/* Receipt Body */}
        <div className="p-6 space-y-5 text-sm">
          {/* Customer Block */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-zinc-500 tracking-wide">
              Informations client
            </h3>
            <div className="bg-zinc-50 border border-zinc-200 rounded-lg px-4 py-3 space-y-1.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-zinc-600">Client</span>
                <span data-testid="receipt-customer-name" className="font-semibold text-zinc-950 text-right">
                  {form.customerName.trim() || 'À renseigner'}
                </span>
              </div>
              {form.receiptOptions.showWhatsappContact && form.customerWhatsapp.trim() && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-600">WhatsApp</span>
                  <span className="font-mono text-xs font-medium text-zinc-800 tabular-nums">
                    {form.customerWhatsapp.trim()}
                  </span>
                </div>
              )}
              {form.customerEmail.trim() && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-600">Email</span>
                  <span className="text-xs font-medium text-zinc-800">
                    {form.customerEmail.trim()}
                  </span>
                </div>
              )}
              {form.customerOrderId.trim() && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-600">ID commande client</span>
                  <span className="font-mono text-xs font-medium text-zinc-800">
                    {form.customerOrderId.trim()}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* Gift Card Line Item */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-zinc-500 tracking-wide">
              Détails du produit numérique
            </h3>
            <div className="border border-zinc-200 rounded-lg divide-y divide-zinc-200">
              <div className="px-4 py-3 flex items-start justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-amber-700">
                    {form.brand.trim() || 'Marque non sélectionnée'}
                  </div>
                  <div data-testid="receipt-product-name" className="font-semibold text-zinc-950">
                    {form.productName.trim() || 'Produit non renseigné'}
                  </div>
                  <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-1.5">
                    {form.faceValue.trim() && (
                      <span>
                        Valeur : {form.faceValue.trim()} {form.currency}
                      </span>
                    )}
                    {form.faceValue.trim() && form.region.trim() && <span aria-hidden="true">·</span>}
                    <span>Région : {form.region.trim() || '—'}</span>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-xs text-zinc-500">Qté</div>
                  <div className="font-mono font-bold text-zinc-950">×{totals.quantity}</div>
                </div>
              </div>

              {form.receiptOptions.showUnitBreakdown && (
                <div className="px-4 py-2.5 bg-zinc-50/70 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>Prix unitaire</span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatMoney(totals.unitSellingPrice, form.saleCurrency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-600">
                    <span>
                      Sous-total ({totals.quantity} × {formatMoney(totals.unitSellingPrice, form.saleCurrency)})
                    </span>
                    <span className="font-mono font-medium text-zinc-900 tabular-nums">
                      {formatMoney(totals.subtotal, form.saleCurrency)}
                    </span>
                  </div>
                  {totals.extraFees > 0 && (
                    <div className="flex items-center justify-between text-zinc-600">
                      <span>Frais supplémentaires</span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums">
                        {formatMoney(totals.extraFees, form.saleCurrency)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Gift Card Activation Code Panel (professional display) */}
          {hasGiftCodeOnReceipt && (
            <section
              aria-label="Code d'activation de la carte cadeau"
              data-testid="receipt-gift-code-panel"
              className="bg-amber-50/80 border border-amber-400/70 rounded-lg px-4 py-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-amber-900">
                  <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                  CODE D'ACTIVATION / PIN
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyGiftCode()}
                  className="no-print inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:text-zinc-950 cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-700" />
                      Copié
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copier code
                    </>
                  )}
                </button>
              </div>
              <div className="font-mono text-base sm:text-lg font-bold tracking-widest text-zinc-950 bg-white border border-amber-300/80 rounded px-3 py-2 text-center select-all">
                {form.giftCardCode.trim()}
              </div>
            </section>
          )}

          {/* Total Banner */}
          <div className="bg-[#0D0E12] text-white rounded-lg px-4 py-3.5 border border-amber-500/70 flex items-center justify-between gap-4">
            <span className="text-xs font-semibold tracking-wide text-amber-400">
              Total facturé
            </span>
            <span
              data-testid="receipt-total-amount"
              className="font-mono text-2xl font-bold text-white tabular-nums"
            >
              {formatMoney(totals.totalAmount, form.saleCurrency)}
            </span>
          </div>

          {/* Payment & Optional References */}
          <section className="space-y-1.5 text-xs border-t border-zinc-200 pt-4">
            <div className="flex items-center justify-between gap-4">
              <span className="text-zinc-500">Moyen de paiement</span>
              <span className="font-semibold text-zinc-900">{form.paymentMethod}</span>
            </div>
            {form.paymentReference.trim() && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-zinc-500">Référence paiement</span>
                <span className="font-mono font-medium text-zinc-900">
                  {form.paymentReference.trim()}
                </span>
              </div>
            )}
            {form.receiptOptions.showSupplierRef && form.supplierOrderRef.trim() && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-zinc-500">Réf. commande fournisseur</span>
                <span className="font-mono font-medium text-zinc-900">
                  {form.supplierOrderRef.trim()}
                  {form.supplierOrderDate.trim() ? ` (${form.supplierOrderDate.trim()})` : ''}
                </span>
              </div>
            )}
            {form.note.trim() && (
              <div
                data-testid="receipt-note-display"
                className="pt-1.5 text-zinc-700 bg-zinc-50 border border-zinc-200 rounded px-3 py-2 whitespace-pre-line"
              >
                <span className="font-semibold text-zinc-900">Note : </span>
                {form.note.trim()}
              </div>
            )}
          </section>

          {/* Animated Scannable QR Code + Add to E-Wallet */}
          <section
            aria-label="QR Code E-Wallet"
            className="border-t border-dashed border-zinc-300 pt-4 space-y-3"
          >
            <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3.5 flex flex-col sm:flex-row items-center gap-4">
              <motion.div
                initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className="relative w-24 h-24 shrink-0 bg-white border-2 border-amber-500/80 rounded-lg p-1.5 overflow-hidden flex items-center justify-center"
              >
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR Code E-Wallet pour ${form.receiptNumber}`}
                    data-testid="receipt-qr-image"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <QrCode className="w-12 h-12 text-zinc-400" />
                )}

                {!shouldReduceMotion && qrDataUrl && (
                  <motion.div
                    aria-hidden="true"
                    animate={{ y: [-38, 38, -38] }}
                    transition={{
                      duration: 3.2,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                    className="no-print absolute inset-x-1 h-0.5 bg-amber-500/75 pointer-events-none"
                  />
                )}
              </motion.div>

              <div className="flex-1 text-center sm:text-left space-y-1.5">
                <div className="text-xs font-bold text-zinc-900 flex items-center justify-center sm:justify-start gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-amber-700" />
                  QR Code E-Wallet E-TOPUP
                </div>
                <p className="text-[11px] text-zinc-600 leading-relaxed">
                  Scannez ce QR Code pour enregistrer la carte cadeau
                  {hasGiftCodeOnReceipt ? ' et son code ' : ' '}
                  dans votre espace E-Wallet.
                </p>
                <div className="no-print pt-0.5">
                  <button
                    type="button"
                    onClick={() => void onAddToWallet(buildWalletQrPayload(form))}
                    disabled={!form.productName.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#0D0E12] text-amber-400 border border-amber-500/50 hover:bg-zinc-900 disabled:opacity-45 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    {isInWallet ? 'Dans le E-Wallet' : 'Ajouter au E-Wallet'}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Region Notice & Footer */}
          <footer className="space-y-2 text-center">
            {form.receiptOptions.showRegionNotice && form.region.trim() && (
              <p className="text-xs text-zinc-600 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Validité régionale : cette carte cadeau fonctionne uniquement sur les comptes enregistrés dans la région{' '}
                <strong className="text-zinc-900">{form.region.trim()}</strong>.
              </p>
            )}
            {form.receiptOptions.customFooterNote.trim() && (
              <p className="text-xs font-medium text-zinc-800">
                {form.receiptOptions.customFooterNote.trim()}
              </p>
            )}
            <div className="font-mono text-[10px] tracking-widest text-zinc-500 pt-1">
              {form.receiptNumber}
            </div>
          </footer>
        </div>
      </article>

      {/* Email Share Modal */}
      {isEmailModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-share-title"
          className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-[#111216] border border-amber-500/35 rounded-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-400" />
                <h2 id="email-share-title" className="font-display text-sm font-bold text-white">
                  Partager le reçu par Email
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                aria-label="Fermer la fenêtre email"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div>
                <label htmlFor="emailShareRecipient" className="block text-zinc-300 mb-1.5 font-medium">
                  Destinataire email
                </label>
                <input
                  id="emailShareRecipient"
                  type="email"
                  value={emailRecipient}
                  onChange={(e) => setEmailRecipient(e.target.value)}
                  placeholder="client@exemple.com"
                  className="w-full bg-[#09090B] border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <div className="text-zinc-400 mb-1">Objet</div>
                <div className="bg-[#09090B] border border-zinc-800 rounded-lg px-3 py-2 font-medium text-zinc-200">
                  {emailContent.subject}
                </div>
              </div>

              <div>
                <div className="text-zinc-400 mb-1">Aperçu du message</div>
                <pre className="bg-[#09090B] border border-zinc-800 rounded-lg p-3 text-[11px] font-mono text-zinc-300 whitespace-pre-wrap max-h-52 overflow-y-auto">
                  {emailContent.body}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void handleCopyEmailText()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-900 text-zinc-200 border border-zinc-700 hover:border-zinc-500 cursor-pointer"
                >
                  {copiedEmailBody ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedEmailBody ? 'Texte copié' : "Copier l'email"}
                </button>
                <a
                  href={emailContent.mailtoHref}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Ouvrir dans Messagerie
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
