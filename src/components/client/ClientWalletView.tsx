import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDownCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  cancelStripeTopupClient,
  createStripeCheckoutSession,
  fetchStripePublicStatus,
  fetchStripeTopupStatus,
  submitDepositRequest,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  ClientDeposit,
  ClientLedgerEntry,
  ClientProfile,
  ClientWallet,
  DepositMethod,
  StoreSettings,
  StripeCheckoutMethodChoice,
  StripePublicStatus,
  WalletCurrency,
} from '../../types/client';
import type { WalletCard, WalletCardStatus } from '../../types/receipt';
import type { WalletQrPayload } from '../../utils/walletQr';
import {
  computeDepositBreakdown,
  formatCurrencyAmount,
  ledgerEntriesToCsv,
  WALLET_CURRENCIES,
} from '../../utils/clientMath';
import { createCheckoutAttempt } from '../../utils/checkoutSecurity';
import { computeStripeTopupQuote, STRIPE_GATEWAY_METHOD_ID } from '../../utils/stripeTopup';
import { t } from '../../utils/i18n';
import { EWalletView } from '../EWalletView';
import { useOnlineStatus } from '../OfflineIndicator';

interface ClientWalletViewProps {
  lang: AppLanguage;
  user: User | null;
  profile: ClientProfile | null;
  settings: StoreSettings;
  activeCurrency: WalletCurrency;
  onChangeCurrency: (cur: WalletCurrency) => void;
  wallets: Record<WalletCurrency, ClientWallet> | null;
  depositMethods: DepositMethod[];
  deposits: ClientDeposit[];
  ledger: ClientLedgerEntry[];
  walletCards: WalletCard[];
  walletFeedback: string | null;
  walletError: string | null;
  onClaimWalletCard: (payload: WalletQrPayload) => Promise<void> | void;
  onToggleWalletCardStatus: (cardId: string, next: WalletCardStatus) => Promise<void> | void;
  onDeleteWalletCard: (cardId: string) => Promise<void> | void;
  onRequireSignIn: () => void;
  authBusy?: boolean;
  initialSubTab?: 'balances' | 'ledger' | 'qrcards';
  stripeReturnInfo?: { outcome: 'success' | 'cancel'; topupId: string } | null;
  onDismissStripeReturn?: () => void;
}

export const ClientWalletView: React.FC<ClientWalletViewProps> = ({
  lang,
  user,
  profile,
  settings,
  activeCurrency,
  onChangeCurrency,
  wallets,
  depositMethods,
  deposits,
  ledger,
  walletCards,
  walletFeedback,
  walletError,
  onClaimWalletCard,
  onToggleWalletCardStatus,
  onDeleteWalletCard,
  onRequireSignIn,
  authBusy = false,
  initialSubTab = 'balances',
  stripeReturnInfo = null,
  onDismissStripeReturn,
}) => {
  const isOnline = useOnlineStatus();
  const [subTab, setSubTab] = useState<'balances' | 'ledger' | 'qrcards'>(initialSubTab);

  // Deposit form state
  const manualMethods = useMemo(
    () => depositMethods.filter((m) => m.kind === 'manual' && m.visibleInClient),
    [depositMethods]
  );
  const otherGatewayMethods = useMemo(
    () =>
      depositMethods.filter(
        (m) => m.kind === 'gateway' && m.visibleInClient && m.id !== STRIPE_GATEWAY_METHOD_ID
      ),
    [depositMethods]
  );

  // Stripe card / USDC top-up state
  const [stripeStatus, setStripeStatus] = useState<StripePublicStatus | null>(null);
  const [stripeStatusError, setStripeStatusError] = useState<string | null>(null);
  const [stripeCurrency, setStripeCurrency] = useState<WalletCurrency>(activeCurrency);
  const [stripeMethodChoice, setStripeMethodChoice] = useState<StripeCheckoutMethodChoice>('card');
  const [stripeAmountInput, setStripeAmountInput] = useState<string>('20');
  const [stripeAttempt] = useState(createCheckoutAttempt);
  const stripeLock = React.useRef(false);
  useEffect(() => { stripeAttempt.clear(); }, [user?.uid, stripeAttempt]);
  const [stripeSubmitting, setStripeSubmitting] = useState(false);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [stripeCheckoutUrl, setStripeCheckoutUrl] = useState<string | null>(null);
  const [stripeReturnDeposit, setStripeReturnDeposit] = useState<ClientDeposit | null>(null);
  const [stripeReturnLoading, setStripeReturnLoading] = useState(false);

  const [selectedMethodId, setSelectedMethodId] = useState<string>(() => {
    const firstActive = manualMethods.find((m) => m.currency === activeCurrency && m.active);
    return firstActive?.id || manualMethods[0]?.id || 'moncash';
  });

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setStripeCurrency(activeCurrency);
    setStripeAmountInput(activeCurrency === 'HTG' ? '1500' : activeCurrency === 'DOP' ? '1000' : '20');
  }, [activeCurrency]);

  useEffect(() => {
    if (!user || subTab !== 'balances') return;
    let cancelled = false;
    void fetchStripePublicStatus()
      .then((next) => {
        if (!cancelled) {
          setStripeStatus(next);
          setStripeStatusError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStripeStatusError(err instanceof Error ? err.message : t(lang, 'stripeUnavailableFallback'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user, subTab, lang]);

  // Read-only polling when returning from Stripe Checkout (never credits client-side)
  useEffect(() => {
    if (!user || !stripeReturnInfo) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const runCheck = async () => {
      if (cancelled) return;
      setStripeReturnLoading(true);
      try {
        const dep =
          stripeReturnInfo.outcome === 'cancel' && attempts === 0
            ? await cancelStripeTopupClient(user, stripeReturnInfo.topupId)
            : await fetchStripeTopupStatus(user, stripeReturnInfo.topupId);
        if (cancelled) return;
        setStripeReturnDeposit(dep);
        if (
          stripeReturnInfo.outcome === 'success' &&
          (dep.status === 'CREE' || dep.status === 'EN_ATTENTE') &&
          attempts < 7
        ) {
          attempts += 1;
          timer = setTimeout(() => void runCheck(), 2500);
        }
      } catch (err) {
        if (!cancelled) {
          setStripeError(err instanceof Error ? err.message : t(lang, 'stripeUnavailableFallback'));
        }
      } finally {
        if (!cancelled) setStripeReturnLoading(false);
      }
    };

    void runCheck();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [user, stripeReturnInfo, lang]);

  useEffect(() => {
    if (manualMethods.length === 0) return;
    const current = manualMethods.find((m) => m.id === selectedMethodId);
    const matchingCurrency =
      manualMethods.find((m) => m.currency === activeCurrency && m.active) ||
      manualMethods.find((m) => m.currency === activeCurrency);
    if (!current || (matchingCurrency && current.currency !== activeCurrency)) {
      setSelectedMethodId((matchingCurrency || manualMethods[0]).id);
    }
  }, [activeCurrency, manualMethods, selectedMethodId]);

  const selectedMethod = useMemo(
    () => manualMethods.find((m) => m.id === selectedMethodId) || manualMethods[0] || null,
    [manualMethods, selectedMethodId]
  );

  const [grossAmountInput, setGrossAmountInput] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [senderName, setSenderName] = useState('');
  const [note, setNote] = useState('');
  const [depositAttempt] = useState(createCheckoutAttempt);
  const depositLock = React.useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [depositMsg, setDepositMsg] = useState<string | null>(null);
  const [depositErr, setDepositErr] = useState<string | null>(null);

  // Ledger filters
  const [ledgerCurFilter, setLedgerCurFilter] = useState<'ALL' | WalletCurrency>('ALL');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('ALL');

  const filteredLedger = useMemo(() => {
    return ledger.filter((entry) => {
      if (ledgerCurFilter !== 'ALL' && entry.currency !== ledgerCurFilter) return false;
      if (ledgerTypeFilter !== 'ALL' && entry.type !== ledgerTypeFilter) return false;
      return true;
    });
  }, [ledger, ledgerCurFilter, ledgerTypeFilter]);

  const grossNumeric = Number(grossAmountInput) || 0;
  const breakdown = selectedMethod
    ? computeDepositBreakdown(grossNumeric, selectedMethod)
    : { grossAmount: 0, feeAmount: 0, netCreditAmount: 0 };

  const stripeQuoteResult = useMemo(() => {
    const amount = Number(stripeAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { quote: null, error: null as string | null };
    }
    try {
      const quote = computeStripeTopupQuote({
        requestedCurrency: stripeCurrency,
        requestedCreditAmount: amount,
        paymentMethodChoice:
          stripeMethodChoice === 'crypto' && stripeStatus?.enableCryptoUsdc === false
            ? 'card'
            : stripeMethodChoice,
        settings: {
          activeCurrencies: settings.activeCurrencies,
          dopPerUsd: stripeStatus?.dopPerUsd ?? settings.dopPerUsd,
          htgPerUsd: stripeStatus?.htgPerUsd ?? settings.htgPerUsd,
        },
        config: stripeStatus
          ? {
              active: stripeStatus.active,
              feePercent: stripeStatus.feePercent,
              feeFixedUsd: stripeStatus.feeFixedUsd,
              cryptoFeePercent: stripeStatus.cryptoFeePercent,
              cryptoFeeFixedUsd: stripeStatus.cryptoFeeFixedUsd,
              enableCryptoUsdc: stripeStatus.enableCryptoUsdc,
              minUsd: stripeStatus.minUsd,
              maxUsd: stripeStatus.maxUsd,
              minFeeUsd: stripeStatus.minFeeUsd,
              maxFeeUsd: stripeStatus.maxFeeUsd,
              adaptivePricingEnabled: stripeStatus.adaptivePricingEnabled,
            }
          : undefined,
      });
      return { quote, error: null as string | null };
    } catch (err) {
      return { quote: null, error: err instanceof Error ? err.message : null };
    }
  }, [stripeAmountInput, stripeCurrency, stripeMethodChoice, settings, stripeStatus]);

  const handleStartStripeCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stripeLock.current) return;
    setStripeError(null);
    setStripeCheckoutUrl(null);
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!isOnline) {
      setStripeError(t(lang, 'offlineNotice'));
      return;
    }
    if (!stripeStatus?.available) {
      setStripeError(stripeStatus?.blockReason || t(lang, 'stripeUnavailableFallback'));
      return;
    }
    if (!stripeQuoteResult.quote) {
      setStripeError(stripeQuoteResult.error || 'Montant invalide.');
      return;
    }

    stripeLock.current = true;
    setStripeSubmitting(true);
    try {
      const request = {
        currency: stripeCurrency,
        creditAmount: stripeQuoteResult.quote.requestedCreditAmount,
        paymentMethodChoice: stripeQuoteResult.quote.paymentMethodChoice,
      };
      const res = await createStripeCheckoutSession(user, {
        ...request,
        idempotencyKey: stripeAttempt.keyFor(user.uid, request),
        clientName: profile?.displayName || user.displayName || undefined,
      });
      if (!res.url) {
        throw new Error('URL Stripe Checkout introuvable.');
      }
      setStripeCheckoutUrl(res.url);
      window.location.assign(res.url);
      stripeAttempt.clear();
    } catch (err) {
      setStripeError(err instanceof Error ? err.message : t(lang, 'stripeUnavailableFallback'));
    } finally {
      stripeLock.current = false;
      setStripeSubmitting(false);
    }
  };

  const handleSubmitDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (depositLock.current) return;
    setDepositMsg(null);
    setDepositErr(null);

    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!isOnline) {
      setDepositErr(t(lang, 'offlineNotice'));
      return;
    }
    if (!selectedMethod || !selectedMethod.active) {
      setDepositErr(
        lang === 'es'
          ? 'Este método de depósito está temporalmente deshabilitado.'
          : 'Cette méthode de dépôt est actuellement désactivée.'
      );
      return;
    }
    if (!Number.isFinite(grossNumeric) || grossNumeric < selectedMethod.minAmount) {
      setDepositErr(
        lang === 'es'
          ? `El monto mínimo es ${formatCurrencyAmount(selectedMethod.minAmount, selectedMethod.currency, lang)}.`
          : `Le montant minimum est ${formatCurrencyAmount(selectedMethod.minAmount, selectedMethod.currency, lang)}.`
      );
      return;
    }
    if (grossNumeric > selectedMethod.maxAmount) {
      setDepositErr(
        lang === 'es'
          ? `El monto máximo es ${formatCurrencyAmount(selectedMethod.maxAmount, selectedMethod.currency, lang)}.`
          : `Le montant maximum est ${formatCurrencyAmount(selectedMethod.maxAmount, selectedMethod.currency, lang)}.`
      );
      return;
    }
    if (paymentRef.trim().length < 2) {
      setDepositErr(
        lang === 'es'
          ? 'Ingresa el número o referencia de transacción.'
          : 'Veuillez saisir la référence ou le numéro de transaction.'
      );
      return;
    }
    const resolvedSender = senderName.trim() || profile?.displayName || user.displayName || '';
    if (!resolvedSender) {
      setDepositErr(
        lang === 'es' ? 'Ingresa el nombre del remitente.' : 'Veuillez saisir le nom de l’expéditeur.'
      );
      return;
    }

    depositLock.current = true;
    setSubmitting(true);
    try {
      const request = {
        uid: user.uid,
        clientEmail: user.email || profile?.email || '',
        clientName: profile?.displayName || user.displayName || 'Client E-TOPUP',
        method: selectedMethod,
        grossAmount: breakdown.grossAmount,
        feeAmount: breakdown.feeAmount,
        netCreditAmount: breakdown.netCreditAmount,
        paymentRef: paymentRef.trim(),
        senderName: resolvedSender,
        note: note.trim(),
      };
      // Exclude display metadata and refresh timestamps from the pending attempt.
      const idempotencyKey = depositAttempt.keyFor(user.uid, {
        methodId: selectedMethod.id, currency: selectedMethod.currency,
        ...breakdown, paymentRef: request.paymentRef, senderName: resolvedSender, note: request.note,
      });
      await submitDepositRequest({ ...request, idempotencyKey });
      depositAttempt.clear();
      setGrossAmountInput('');
      setPaymentRef('');
      setNote('');
      setDepositMsg(t(lang, 'depositSubmittedMsg'));
    } catch (err) {
      setDepositErr(err instanceof Error ? err.message : 'Erreur lors de la soumission.');
    } finally {
      depositLock.current = false;
      setSubmitting(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = ledgerEntriesToCsv(filteredLedger, lang);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `etopup-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tabs */}
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Wallet className="w-5 h-5 text-amber-500" />
            <span>{t(lang, 'walletTitle')}</span>
          </h1>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">{t(lang, 'walletSubtitle')}</p>
        </div>

        <div className="flex flex-wrap sm:inline-flex items-center gap-1 p-1 bg-zinc-100 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setSubTab('balances')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'balances'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <ArrowDownCircle className="w-3.5 h-3.5" />
            <span>{t(lang, 'tabBalances')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ledger')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'ledger'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t(lang, 'tabLedger')} ({ledger.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('qrcards')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === 'qrcards'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t(lang, 'tabQrCards')} ({walletCards.length})</span>
          </button>
        </div>
      </div>

      {/* Sign-in Prompt when unauthenticated on Balances / Ledger */}
      {!user && subTab !== 'qrcards' && (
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
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-wait cursor-pointer"
          >
            {authBusy ? t(lang, 'signingInGoogle') : t(lang, 'signInGoogle')}
          </button>
        </div>
      )}

      {/* SUB-TAB 1: BALANCES & DEPOSIT */}
      {user && subTab === 'balances' && (
        <div className="space-y-6">
          {/* 3 Independent Per-Currency Wallets */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {WALLET_CURRENCIES.map((cur) => {
              const bal = wallets?.[cur]?.balance ?? 0;
              const isSelected = activeCurrency === cur;
              const isEnabled = settings.activeCurrencies.includes(cur);
              return (
                <button
                  key={cur}
                  type="button"
                  onClick={() => {
                    onChangeCurrency(cur);
                    const matching = manualMethods.find((m) => m.currency === cur);
                    if (matching) setSelectedMethodId(matching.id);
                  }}
                  className={`text-left rounded-xl p-5 border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/8 dark:bg-[#16140D] border-amber-500'
                      : 'bg-white dark:bg-[#111216] border-zinc-200 dark:border-zinc-800 hover:border-amber-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-amber-600 dark:text-amber-400">
                      {cur}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isEnabled
                        ? isSelected
                          ? lang === 'es'
                            ? 'Divisa activa'
                            : 'Devise sélectionnée'
                          : lang === 'es'
                          ? 'Saldo independiente'
                          : 'Solde indépendant'
                        : lang === 'es'
                        ? 'Pausada'
                        : 'En pause'}
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
                    {formatCurrencyAmount(bal, cur, lang)}
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{t(lang, 'noCrossConvertNote')}</span>
          </p>

          {/* Stripe Checkout Return Status Banner (Strictly read-only until webhook confirms) */}
          {stripeReturnInfo && (
            <div
              role="status"
              className={`rounded-xl border p-4 text-xs flex flex-wrap items-center justify-between gap-3 ${
                stripeReturnDeposit?.status === 'APPROUVE'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                  : stripeReturnInfo.outcome === 'cancel' ||
                    stripeReturnDeposit?.status === 'ANNULE' ||
                    stripeReturnDeposit?.status === 'ECHEC' ||
                    stripeReturnDeposit?.status === 'EXPIRE'
                  ? 'bg-rose-500/10 border-rose-500/35 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-500/10 border-amber-500/35 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="space-y-1">
                <div className="font-bold flex items-center gap-2">
                  {stripeReturnLoading && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                  <span>
                    {stripeReturnDeposit?.status === 'APPROUVE'
                      ? t(lang, 'stripeReturnApproved')
                      : stripeReturnInfo.outcome === 'cancel' ||
                        stripeReturnDeposit?.status === 'ANNULE'
                      ? t(lang, 'stripeReturnCancelled')
                      : stripeReturnDeposit?.status === 'ECHEC' ||
                        stripeReturnDeposit?.status === 'EXPIRE'
                      ? t(lang, 'stripeReturnFailed')
                      : stripeReturnLoading && !stripeReturnDeposit
                      ? t(lang, 'stripeReturnChecking')
                      : t(lang, 'stripeReturnPending')}
                  </span>
                </div>
                {stripeReturnDeposit && (
                  <div className="font-mono text-[11px] opacity-90">
                    Réf: {stripeReturnDeposit.id} ·{' '}
                    {formatCurrencyAmount(
                      stripeReturnDeposit.requestedCreditAmount ?? stripeReturnDeposit.netCreditAmount,
                      stripeReturnDeposit.requestedCurrency ?? stripeReturnDeposit.currency,
                      lang
                    )}{' '}
                    · {t(lang, `depositStatus_${stripeReturnDeposit.status}`)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {stripeReturnDeposit?.status !== 'APPROUVE' && (
                  <button
                    type="button"
                    disabled={stripeReturnLoading}
                    onClick={async () => {
                      if (!user) return;
                      setStripeReturnLoading(true);
                      try {
                        const latest = await fetchStripeTopupStatus(user, stripeReturnInfo.topupId);
                        setStripeReturnDeposit(latest);
                      } catch (err) {
                        setStripeError(
                          err instanceof Error ? err.message : t(lang, 'stripeUnavailableFallback')
                        );
                      } finally {
                        setStripeReturnLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/80 dark:bg-zinc-900 border border-current/25 font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${stripeReturnLoading ? 'animate-spin' : ''}`} />
                    <span>{t(lang, 'stripeRefreshStatusBtn')}</span>
                  </button>
                )}
                {onDismissStripeReturn && (
                  <button
                    type="button"
                    onClick={onDismissStripeReturn}
                    className="px-2.5 py-1.5 rounded-lg underline cursor-pointer"
                  >
                    {lang === 'es' ? 'Cerrar' : 'Fermer'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Stripe Card Top-Up Section (Direct multi-currency wallet credit via webhook) */}
          <form
            onSubmit={(e) => void handleStartStripeCheckout(e)}
            className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-amber-500" />
                  <span>{t(lang, 'stripeCardTitle')}</span>
                </h2>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {t(lang, 'stripeCardSubtitle')}
                </p>
              </div>
              {stripeStatus?.mode === 'test' && (
                <span className="px-2.5 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-bold">
                  {t(lang, 'stripeTestModeBadge')}
                </span>
              )}
            </div>

            {stripeStatusError && (
              <div className="text-xs px-3.5 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400">
                {stripeStatusError}
              </div>
            )}

            {stripeStatus && !stripeStatus.available && (
              <div
                role="status"
                className="text-xs px-3.5 py-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-200 flex items-start gap-2"
              >
                <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {!stripeStatus.adminFirestoreReady || !stripeStatus.configured
                    ? t(lang, 'stripeUnavailableFallback')
                    : stripeStatus.blockReason || t(lang, 'stripeUnavailableFallback')}
                </span>
              </div>
            )}

            {stripeError && (
              <div
                role="alert"
                className="text-xs px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{stripeError}</span>
              </div>
            )}

            {stripeCheckoutUrl && (
              <div className="text-xs px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
                <span>{t(lang, 'stripeRedirectingBtn')}</span>
                <a
                  href={stripeCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                >
                  <span>Stripe Checkout</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {(!stripeStatus || stripeStatus.enableCryptoUsdc) && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'stripeMethodLabel')}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setStripeMethodChoice('card')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
                      stripeMethodChoice === 'card'
                        ? 'bg-amber-500/15 border-amber-500 text-zinc-950 dark:text-white'
                        : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {t(lang, 'stripeCardOption')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStripeMethodChoice('crypto')}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
                      stripeMethodChoice === 'crypto'
                        ? 'bg-amber-500/15 border-amber-500 text-zinc-950 dark:text-white'
                        : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {t(lang, 'stripeUsdcOption')}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-4 space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'stripeCreditCurrencyLabel')}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {WALLET_CURRENCIES.map((cur) => {
                    const enabled = settings.activeCurrencies.includes(cur);
                    return (
                      <button
                        key={cur}
                        type="button"
                        disabled={!enabled}
                        onClick={() => {
                          setStripeCurrency(cur);
                          setStripeAmountInput(
                            cur === 'HTG' ? '1500' : cur === 'DOP' ? '1000' : '20'
                          );
                        }}
                        className={`py-2 px-2 rounded-lg border font-mono text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                          stripeCurrency === cur
                            ? 'bg-amber-500 text-zinc-950 border-amber-500'
                            : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {cur}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'stripeCreditAmountLabel')} ({stripeCurrency})
                </label>
                <input
                  type="number"
                  step={stripeCurrency === 'USD' ? '0.01' : '1'}
                  min="0.5"
                  required
                  value={stripeAmountInput}
                  onChange={(e) => setStripeAmountInput(e.target.value)}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="md:col-span-4">
                <button
                  type="submit"
                  disabled={
                    stripeSubmitting ||
                    !isOnline ||
                    !stripeStatus?.available ||
                    !stripeQuoteResult.quote
                  }
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer transition-colors inline-flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {stripeSubmitting ? t(lang, 'stripeRedirectingBtn') : t(lang, 'stripePayBtn')}
                  </span>
                </button>
              </div>
            </div>

            {stripeQuoteResult.error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{stripeQuoteResult.error}</p>
            )}

            {stripeQuoteResult.quote && (
              <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 text-xs space-y-1.5 tabular-nums">
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>{t(lang, 'stripeMethodLabel')}</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-200">
                    {stripeQuoteResult.quote.paymentMethodChoice === 'crypto'
                      ? t(lang, 'stripeUsdcOption')
                      : t(lang, 'stripeCardOption')}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>{t(lang, 'stripeCreditAmountLabel')}</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyAmount(
                      stripeQuoteResult.quote.requestedCreditAmount,
                      stripeQuoteResult.quote.requestedCurrency,
                      lang
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>{t(lang, 'stripeUsdRefLabel')}</span>
                  <span className="font-mono">
                    {formatCurrencyAmount(stripeQuoteResult.quote.usdReferenceAmount, 'USD', lang)}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>{t(lang, 'stripeFeeLabel')}</span>
                  <span className="font-mono">
                    {formatCurrencyAmount(stripeQuoteResult.quote.clientFeeUsd, 'USD', lang)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-zinc-950 dark:text-white pt-1 border-t border-zinc-200 dark:border-zinc-800">
                  <span>{t(lang, 'stripeTotalUsdLabel')}</span>
                  <span className="font-mono">
                    {formatCurrencyAmount(stripeQuoteResult.quote.totalChargeUsd, 'USD', lang)}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 pt-1">
                  {t(lang, 'estimatedFeeBreakdownNote')}
                </p>
                {stripeStatus?.adaptivePricingEnabled && (
                  <p className="text-[11px] text-zinc-500">{t(lang, 'stripeAdaptiveNote')}</p>
                )}
              </div>
            )}
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Deposit Form */}
            <form
              onSubmit={(e) => void handleSubmitDeposit(e)}
              className="lg:col-span-7 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
            >
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                {t(lang, 'requestDepositTitle')}
              </h2>

              {depositMsg && (
                <div
                  role="status"
                  className="text-xs px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{depositMsg}</span>
                </div>
              )}

              {depositErr && (
                <div
                  role="alert"
                  className="text-xs px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{depositErr}</span>
                </div>
              )}

              {/* Method Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'depositMethodLabel')}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {manualMethods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMethodId(m.id)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        selectedMethod?.id === m.id
                          ? 'bg-amber-500/12 border-amber-500 text-zinc-950 dark:text-white'
                          : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">
                        {lang === 'es' ? m.nameEs : m.nameFr}
                      </div>
                      <div className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                        {m.currency}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Method Instructions & Merchant Destination */}
              {selectedMethod && (
                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {selectedMethod.accountLabel || 'Compte marchand'}
                    </span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                      {selectedMethod.accountValue
                        ? selectedMethod.accountValue
                        : lang === 'es'
                        ? 'Por configurar en panel Admin'
                        : 'À configurer dans Espace Marchand'}
                    </span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {lang === 'es' ? selectedMethod.instructionsEs : selectedMethod.instructionsFr}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500">
                    Min: {formatCurrencyAmount(selectedMethod.minAmount, selectedMethod.currency, lang)} · Max:{' '}
                    {formatCurrencyAmount(selectedMethod.maxAmount, selectedMethod.currency, lang)}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'depositGrossLabel')} ({selectedMethod?.currency || 'HTG'})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={selectedMethod?.minAmount ?? 1}
                    max={selectedMethod?.maxAmount ?? 100000}
                    required
                    value={grossAmountInput}
                    onChange={(e) => setGrossAmountInput(e.target.value)}
                    placeholder={selectedMethod ? String(selectedMethod.minAmount) : '100'}
                    className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'depositRefLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="Ex: MC-99482710"
                    className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'depositSenderLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder={profile?.displayName || user.displayName || 'Nom complet'}
                    className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {t(lang, 'depositNoteLabel')}
                  </label>
                  <input
                    type="text"
                    maxLength={280}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {/* Transparent Fee Breakdown */}
              {selectedMethod && (
                <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 text-xs space-y-1.5 tabular-nums">
                  <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>{t(lang, 'depositFeesLabel')}</span>
                    <span className="font-mono">
                      {formatCurrencyAmount(breakdown.feeAmount, selectedMethod.currency, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-zinc-950 dark:text-white">
                    <span>{t(lang, 'depositNetLabel')}</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {formatCurrencyAmount(breakdown.netCreditAmount, selectedMethod.currency, lang)}
                    </span>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isOnline}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer transition-colors"
              >
                {submitting ? '...' : t(lang, 'submitDepositBtn')}
              </button>

              {/* Honest Disabled Other Automated Gateways (non-Stripe) */}
              {otherGatewayMethods.length > 0 && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  {otherGatewayMethods.map((gw) => (
                    <div
                      key={gw.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-100/70 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 opacity-75"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-zinc-500" />
                          <span>{lang === 'es' ? gw.nameEs : gw.nameFr}</span>
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          {lang === 'es' ? gw.instructionsEs : gw.instructionsFr}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 shrink-0">
                        {t(lang, 'gatewayDisabledBadge')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </form>

            {/* Recent Deposit Requests */}
            <div className="lg:col-span-5 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                {t(lang, 'recentDepositsTitle')}
              </h2>
              {deposits.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  {lang === 'es'
                    ? 'Aún no has enviado solicitudes de depósito.'
                    : 'Aucune demande de dépôt soumise pour le moment.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {deposits.map((dep) => {
                    const isGreen = dep.status === 'APPROUVE';
                    const isRed =
                      dep.status === 'REJETE' || dep.status === 'ECHEC' || dep.status === 'LITIGE';
                    const isRefunded = dep.status === 'REMBOURSE';
                    const isNeutral = dep.status === 'ANNULE' || dep.status === 'EXPIRE';
                    const badgeCls = isGreen
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : isRed
                      ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
                      : isRefunded
                      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                      : isNeutral
                      ? 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/30'
                      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';
                    return (
                      <div
                        key={dep.id}
                        className="p-3.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-zinc-900 dark:text-white">
                            {dep.methodName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${badgeCls}`}
                          >
                            {isGreen ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : isRed ? (
                              <XCircle className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            <span>{t(lang, `depositStatus_${dep.status}`)}</span>
                          </span>
                        </div>
                        <div className="flex justify-between text-zinc-600 dark:text-zinc-400 tabular-nums">
                          <span className="font-mono truncate max-w-[60%]">Réf: {dep.paymentRef}</span>
                          <span className="font-mono font-bold text-zinc-950 dark:text-white">
                            +{formatCurrencyAmount(dep.netCreditAmount, dep.currency, lang)}
                          </span>
                        </div>
                        {dep.kind === 'gateway' && typeof dep.usdReferenceAmount === 'number' && (
                          <div className="flex justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                            <span>Réf. USD: {dep.usdReferenceAmount.toFixed(2)} USD</span>
                            {dep.presentmentCurrency && dep.presentmentAmount != null && (
                              <span>
                                Affiché: {dep.presentmentAmount} {dep.presentmentCurrency}
                              </span>
                            )}
                          </div>
                        )}
                        {dep.adminNote && (
                          <p className="text-[11px] text-zinc-500 pt-1 border-t border-zinc-200 dark:border-zinc-800">
                            {dep.adminNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: IMMUTABLE LEDGER */}
      {user && subTab === 'ledger' && (
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              {t(lang, 'ledgerTitle')}
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ledgerCurFilter}
                onChange={(e) => setLedgerCurFilter(e.target.value as 'ALL' | WalletCurrency)}
                aria-label="Filter ledger currency"
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="ALL">{lang === 'es' ? 'Todas divisas' : 'Toutes devises'}</option>
                {WALLET_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={ledgerTypeFilter}
                onChange={(e) => setLedgerTypeFilter(e.target.value)}
                aria-label="Filter ledger type"
                className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="ALL">{lang === 'es' ? 'Todos tipos' : 'Tous types'}</option>
                <option value="DEPOSIT">DEPOSIT</option>
                <option value="PURCHASE">PURCHASE</option>
                <option value="REFUND">REFUND</option>
                <option value="LOYALTY_CONVERSION">LOYALTY_CONVERSION</option>
                <option value="REFERRAL_BONUS">REFERRAL_BONUS</option>
              </select>

              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={filteredLedger.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t(lang, 'exportCsvBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t(lang, 'printPdfBtn')}</span>
              </button>
            </div>
          </div>

          {filteredLedger.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">
              {lang === 'es'
                ? 'No hay movimientos financieros para mostrar.'
                : 'Aucune écriture financière enregistrée.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <th className="py-2.5 pr-3 font-semibold">Date</th>
                    <th className="py-2.5 pr-3 font-semibold">Type</th>
                    <th className="py-2.5 pr-3 font-semibold">Description</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">Montant</th>
                    <th className="py-2.5 font-semibold text-right">Solde après</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 tabular-nums">
                  {filteredLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                        {entry.createdAtIso.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                        {entry.type}
                      </td>
                      <td className="py-2.5 pr-3 text-zinc-800 dark:text-zinc-200">
                        <div>{lang === 'es' ? entry.descriptionEs : entry.descriptionFr}</div>
                        <div className="font-mono text-[10px] text-zinc-500">{entry.reference}</div>
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono font-bold whitespace-nowrap ${
                          entry.direction === 'CREDIT'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {entry.direction === 'CREDIT' ? '+' : '-'}
                        {formatCurrencyAmount(entry.amount, entry.currency, lang)}
                      </td>
                      <td className="py-2.5 text-right font-mono text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {formatCurrencyAmount(entry.balanceAfter, entry.currency, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: SAVED QR GIFT CARDS (Preserved E-Wallet) */}
      {subTab === 'qrcards' && (
        <EWalletView
          cards={walletCards}
          onClaimCard={onClaimWalletCard}
          onToggleStatus={onToggleWalletCardStatus}
          onDeleteCard={onDeleteWalletCard}
          walletFeedback={walletFeedback}
          walletError={walletError}
          isRestrictedClientMode
        />
      )}
    </div>
  );
};
