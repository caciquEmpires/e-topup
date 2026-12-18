import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  fulfillClientOrderServer,
  requestClientOrderRefund,
  syncClientOrderServer,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  ClientOrder,
  PublicCatalogItem,
  StoreSettings,
} from '../../types/client';
import {
  buildClientSupportWhatsappUrl,
  formatCurrencyAmount,
} from '../../utils/clientMath';
import {
  findOrdersEligibleForAutoRecovery,
  isClientOrderRetryEligible,
} from '../../utils/checkoutSecurity';
import { t } from '../../utils/i18n';
import {
  buildClientOrderReceiptData,
  resolveReceiptCategoryLabel,
} from '../../utils/receiptCategory';
import { useOnlineStatus } from '../OfflineIndicator';
import { ReceiptPreview } from '../ReceiptPreview';
import { maskGiftCardCode } from '../../utils/maskCode';

interface ClientOrdersViewProps {
  lang: AppLanguage;
  user: User | null;
  orders: ClientOrder[];
  settings: StoreSettings;
  catalog?: PublicCatalogItem[];
  initialReceiptOrderId?: string | null;
  onRequireSignIn: () => void;
  authBusy?: boolean;
}

export const ClientOrdersView: React.FC<ClientOrdersViewProps> = ({
  lang,
  user,
  orders,
  settings,
  catalog,
  initialReceiptOrderId,
  onRequireSignIn,
  authBusy = false,
}) => {
  const isOnline = useOnlineStatus();
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<ClientOrder | null>(null);
  const [refundTarget, setRefundTarget] = useState<ClientOrder | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const handledInitialOrderRef = useRef<string | null>(null);
  const autoRecoveredOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!initialReceiptOrderId || handledInitialOrderRef.current === initialReceiptOrderId) {
      return;
    }
    const found = orders.find((o) => o.id === initialReceiptOrderId);
    if (found) {
      handledInitialOrderRef.current = initialReceiptOrderId;
      setSelectedReceipt(found);
    }
  }, [initialReceiptOrderId, orders]);

  useEffect(() => {
    if (!user || !isOnline || orders.length === 0) return;
    const candidates = findOrdersEligibleForAutoRecovery(orders, catalog, settings).filter(
      (ord) => !autoRecoveredOrderIdsRef.current.has(ord.id)
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    for (const ord of candidates) {
      autoRecoveredOrderIdsRef.current.add(ord.id);
    }

    (async () => {
      for (const ord of candidates) {
        if (cancelled) break;
        try {
          setRetryingId(ord.id);
          await fulfillClientOrderServer(user, ord.id);
          if (!cancelled) {
            setFeedback(
              lang === 'es'
                ? `Entrega automática reanudada para ${ord.receiptNumber}.`
                : `Reprise automatique de la livraison effectuée pour ${ord.receiptNumber}.`
            );
          }
        } catch {
          // Leave available for manual "Relancer la livraison" retry if server call fails
        } finally {
          if (!cancelled) {
            setRetryingId((curr) => (curr === ord.id ? null : curr));
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, isOnline, orders, catalog, settings, lang]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'ALL') return orders;
    return orders.filter((o) => o.fulfillmentStatus === statusFilter);
  }, [orders, statusFilter]);

  const handleSyncOrder = async (order: ClientOrder) => {
    if (!user || !isOnline) return;
    setSyncingId(order.id);
    setFeedback(null);
    try {
      await syncClientOrderServer(user, order.id);
      setFeedback(
        lang === 'es'
          ? `Estado de ${order.receiptNumber} actualizado.`
          : `Statut de ${order.receiptNumber} mis à jour.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur synchronisation.');
    } finally {
      setSyncingId(null);
    }
  };

  const handleRetryFulfillment = async (order: ClientOrder) => {
    if (!user || !isOnline) return;
    setRetryingId(order.id);
    setFeedback(null);
    try {
      const res = await fulfillClientOrderServer(user, order.id);
      setFeedback(
        lang === 'es'
          ? `Entrega procesada para ${order.receiptNumber} (${res.fulfillmentStatus}).`
          : `Livraison relancée pour ${order.receiptNumber} (${res.fulfillmentStatus}).`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur lors de la relance livraison.');
    } finally {
      setRetryingId(null);
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget || !isOnline) return;
    setSubmittingRefund(true);
    try {
      await requestClientOrderRefund(refundTarget.id, refundReason);
      setRefundTarget(null);
      setRefundReason('');
      setFeedback(
        lang === 'es'
          ? 'Solicitud de reembolso enviada al administrador.'
          : 'Demande de remboursement envoyée à l’administrateur.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleCopyCode = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  if (!user) {
    return (
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-8 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-amber-500 mx-auto" />
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
            {t(lang, 'signedInRequiredTitle')}
          </h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
            {t(lang, 'signedInRequiredDesc')}
          </p>
        </div>
        <button
          type="button"
          disabled={authBusy}
          onClick={onRequireSignIn}
          className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-wait cursor-pointer"
        >
          {authBusy ? t(lang, 'signingInGoogle') : t(lang, 'signInGoogle')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-amber-500" />
            <span>{t(lang, 'ordersTitle')}</span>
          </h1>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">{t(lang, 'ordersSubtitle')}</p>
        </div>

        <div className="inline-flex items-center p-1 bg-zinc-100 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-x-auto max-w-full">
          {(['ALL', 'LIVRE', 'EN_COURS', 'EN_ATTENTE', 'ECHEC'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === st
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              {st === 'ALL' ? t(lang, 'viewAll') : t(lang, `fulfillmentStatus_${st}`)}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="text-xs font-medium px-4 py-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-900 dark:text-amber-200"
        >
          {feedback}
        </div>
      )}

      {filteredOrders.length === 0 ? (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">
            {lang === 'es' ? 'No tienes pedidos registrados.' : 'Aucune commande enregistrée.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const supportUrl = buildClientSupportWhatsappUrl(settings.whatsappNumber, order, lang);
            const codeDisplay =
              order.deliveredCodes.length > 0
                ? order.deliveredCodes.join(' · ')
                : order.giftCardCode;
            const isRevealed = Boolean(revealedCodes[order.id]);
            const categoryLabel = resolveReceiptCategoryLabel({
              category: order.category,
              catalogItemId: order.catalogItemId,
              brand: order.brand,
              productName: order.productName,
              catalog,
            });

            return (
              <article
                key={order.id}
                className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                        {order.receiptNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-mono text-[10px] font-semibold text-zinc-700 dark:text-zinc-300">
                        {categoryLabel}
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="text-zinc-500 font-mono">
                        {order.createdAtIso.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                      {order.productName} × {order.quantity}
                    </h2>
                    <p className="text-xs text-zinc-500">
                      {order.brand} · {order.region}
                    </p>
                  </div>

                  <div className="text-right space-y-1 tabular-nums">
                    <div className="font-mono text-base font-bold text-zinc-950 dark:text-white">
                      {formatCurrencyAmount(order.totalAmount, order.saleCurrency, lang)}
                    </div>
                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
                          order.fulfillmentStatus === 'LIVRE'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : order.fulfillmentStatus === 'ECHEC'
                            ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {order.fulfillmentStatus === 'LIVRE' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : order.fulfillmentStatus === 'ECHEC' ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        <span>{t(lang, `fulfillmentStatus_${order.fulfillmentStatus}`)}</span>
                      </span>

                      {order.refundStatus !== 'AUCUN' && (
                        <span className="px-2 py-0.5 rounded border font-mono text-[10px] font-bold bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30">
                          {t(lang, `refundStatus_${order.refundStatus}`)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Delivered Code / PIN Box */}
                {codeDisplay && (
                  <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase text-zinc-500">
                        Code / PIN
                      </p>
                      <code className="font-mono text-xs sm:text-sm font-bold text-amber-600 dark:text-amber-300 break-all">
                        {isRevealed
                          ? codeDisplay
                          : maskGiftCardCode(codeDisplay)}
                      </code>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedCodes((p) => ({ ...p, [order.id]: !p[order.id] }))
                        }
                        aria-label="Afficher ou masquer le code"
                        className="p-1.5 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                      >
                        {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(order.id, codeDisplay)}
                        aria-label="Copier le code"
                        className="p-1.5 rounded text-zinc-500 hover:text-amber-500 cursor-pointer"
                      >
                        {copiedId === order.id ? (
                          <Check className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {order.fulfillmentError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-300">
                    {order.fulfillmentError}
                  </p>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedReceipt(order)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{t(lang, 'viewReceiptBtn')}</span>
                  </button>

                  {isClientOrderRetryEligible(order, catalog, settings) && (
                    <button
                      type="button"
                      disabled={retryingId === order.id || !isOnline}
                      onClick={() => void handleRetryFulfillment(order)}
                      data-testid={`retry-fulfill-${order.id}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
                    >
                      {retryingId === order.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{t(lang, 'retryFulfillBtn')}</span>
                    </button>
                  )}

                  {order.hexzOrderId &&
                    (order.fulfillmentStatus === 'EN_COURS' ||
                      order.fulfillmentStatus === 'EN_ATTENTE') && (
                      <button
                        type="button"
                        disabled={syncingId === order.id || !isOnline}
                        onClick={() => void handleSyncOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
                      >
                        {syncingId === order.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>{t(lang, 'refreshHexzBtn')}</span>
                      </button>
                    )}

                  {order.paymentStatus === 'PAYE' && order.refundStatus === 'AUCUN' && (
                    <button
                      type="button"
                      onClick={() => setRefundTarget(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-rose-500 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{t(lang, 'requestRefundBtn')}</span>
                    </button>
                  )}

                  {supportUrl ? (
                    <a
                      href={supportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{t(lang, 'supportWhatsappBtn')}</span>
                    </a>
                  ) : (
                    <span className="text-[11px] text-zinc-500">
                      {lang === 'es'
                        ? 'WhatsApp soporte por configurar en Admin'
                        : 'WhatsApp support à configurer par le marchand'}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Official Receipt Modal */}
      {selectedReceipt && (() => {
        const receiptData = buildClientOrderReceiptData(selectedReceipt, catalog);
        const fulfillmentTone =
          selectedReceipt.fulfillmentStatus === 'LIVRE'
            ? ('emerald' as const)
            : selectedReceipt.fulfillmentStatus === 'ECHEC'
            ? ('rose' as const)
            : ('amber' as const);
        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={`Reçu électronique ${selectedReceipt.receiptNumber}`}
          >
            <div className="bg-[#0D0E12] border border-zinc-800 rounded-2xl max-w-lg w-full p-4 sm:p-5 space-y-3 shadow-2xl my-auto">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3 no-print">
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-bold text-amber-400 truncate">
                    Reçu électronique : {receiptData.categoryLabel}
                  </p>
                  <h3 className="font-mono text-sm font-bold text-white truncate">
                    {selectedReceipt.receiptNumber}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReceipt(null)}
                  aria-label="Fermer le reçu"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <ReceiptPreview
                form={receiptData.form}
                categoryLabelOverride={receiptData.categoryLabel}
                catalogRef={catalog}
                dateIso={receiptData.dateIso}
                discountAmount={receiptData.discountAmount}
                promoCode={receiptData.promoCode}
                paymentMethodLabel="Portefeuille E-TOPUP (SOLDE)"
                fulfillmentBadge={{
                  label: t(lang, `fulfillmentStatus_${selectedReceipt.fulfillmentStatus}`),
                  tone: fulfillmentTone,
                }}
                hideSaveButton
                hideWalletAction
              />
            </div>
          </div>
        );
      })()}

      {/* Refund Request Modal */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitRefund(e)}
            className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              {t(lang, 'requestRefundBtn')} · {refundTarget.receiptNumber}
            </h3>
            <textarea
              required
              rows={3}
              maxLength={300}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder={
                lang === 'es'
                  ? 'Describe el motivo de tu solicitud de reembolso...'
                  : 'Décrivez la raison de votre demande de remboursement...'
              }
              className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 rounded-lg text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer"
              >
                {lang === 'es' ? 'Cancelar' : 'Annuler'}
              </button>
              <button
                type="submit"
                disabled={submittingRefund}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
              >
                {submittingRefund ? '...' : t(lang, 'requestRefundBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
