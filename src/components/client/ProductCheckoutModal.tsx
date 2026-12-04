import React, { useEffect, useState } from 'react';
import { EmailAuthProvider, GoogleAuthProvider, reauthenticateWithPopup, type User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldCheck,
  Tag,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  createClientOrderAtomic,
  fulfillClientOrderServer,
  lookupPromoCode,
  validateClientPlayerId,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  ClientProfile,
  ClientWallet,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  TargetSchemaField,
  WalletCurrency,
} from '../../types/client';
import {
  formatCurrencyAmount,
  getPublicItemPricing,
  hashSecurityPin,
  roundForCurrency,
  validateAndComputePromo,
} from '../../utils/clientMath';
import { t } from '../../utils/i18n';
import { useOnlineStatus } from '../OfflineIndicator';
import { PlatformLogoBadge } from './PlatformLogoBadge';

interface ProductCheckoutModalProps {
  item: PublicCatalogItem | null;
  lang: AppLanguage;
  user: User | null;
  profile: ClientProfile | null;
  wallets: Record<WalletCurrency, ClientWallet> | null;
  settings: StoreSettings;
  defaultCurrency: WalletCurrency;
  onClose: () => void;
  onRequireSignIn: () => void;
  onGoToWalletDeposit: (currency: WalletCurrency) => void;
  onOrderCompleted: (orderId: string) => void;
}

export const ProductCheckoutModal: React.FC<ProductCheckoutModalProps> = ({
  item,
  lang,
  user,
  profile,
  wallets,
  settings,
  defaultCurrency,
  onClose,
  onRequireSignIn,
  onGoToWalletDeposit,
  onOrderCompleted,
}) => {
  const isOnline = useOnlineStatus();
  const [saleCurrency, setSaleCurrency] = useState<WalletCurrency>(defaultCurrency);
  const [quantity, setQuantity] = useState(1);
  const [targetFieldsMap, setTargetFieldsMap] = useState<Record<string, string>>({});
  const [giftMessage, setGiftMessage] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCode | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [playerValidation, setPlayerValidation] = useState<{
    status: 'valid' | 'invalid' | 'unverified';
    playerName: string | null;
    reason: string | null;
  } | null>(null);
  const [validatingPlayer, setValidatingPlayer] = useState(false);

  const [step, setStep] = useState<'details' | 'security' | 'processing' | 'done'>('details');
  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    orderId: string;
    receiptNumber: string;
    fulfillmentStatus: string;
    codes: string[];
  } | null>(null);

  useEffect(() => {
    if (item) {
      setSaleCurrency(defaultCurrency);
      setQuantity(item.minQuantity || 1);
      setTargetFieldsMap({});
      setGiftMessage('');
      setPromoInput('');
      setAppliedPromo(null);
      setPromoMsg(null);
      setPlayerValidation(null);
      setStep('details');
      setPinInput('');
      setErrorMsg(null);
      setCreatedInfo(null);
    }
  }, [item, defaultCurrency]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step !== 'processing') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, step, onClose]);

  if (!item) return null;

  const pricing = getPublicItemPricing(item, saleCurrency);
  const subtotal = roundForCurrency(pricing.effectivePrice * quantity, saleCurrency);
  const promoEval = appliedPromo
    ? validateAndComputePromo(subtotal, appliedPromo, saleCurrency)
    : { valid: false, discountAmount: 0 };
  const discountAmount = promoEval.valid ? promoEval.discountAmount : 0;
  const totalAmount = Math.max(0, roundForCurrency(subtotal - discountAmount, saleCurrency));

  const walletBalance = wallets ? wallets[saleCurrency]?.balance ?? 0 : 0;
  const balanceAfter = roundForCurrency(walletBalance - totalAmount, saleCurrency);
  const hasEnoughFunds = walletBalance >= totalAmount;

  const resolvedTargetSchema: TargetSchemaField[] = (() => {
    const schema = Array.isArray(item.targetSchema) ? item.targetSchema : [];
    if (schema.length > 0) {
      return schema;
    }
    if (item.requiresTarget && item.targetFields.length > 0) {
      return item.targetFields.map((key) => ({
        key,
        label: (lang === 'es' ? item.targetFieldLabelEs : item.targetFieldLabelFr) || key,
        type: 'text',
      }));
    }
    if (item.requiresTarget) {
      return [
        {
          key: 'player_id',
          label: (lang === 'es' ? item.targetFieldLabelEs : item.targetFieldLabelFr) || 'Player ID',
          type: 'text',
        },
      ];
    }
    return [];
  })();

  const targetKeys = resolvedTargetSchema.map((f) => f.key);

  const handleApplyPromo = async () => {
    setPromoMsg(null);
    if (!user) {
      onRequireSignIn();
      return;
    }
    const found = await lookupPromoCode(promoInput);
    const check = validateAndComputePromo(subtotal, found, saleCurrency);
    if (!found || !check.valid) {
      setAppliedPromo(null);
      setPromoMsg(t(lang, 'promoInvalid'));
      return;
    }
    setAppliedPromo(found);
    setPromoMsg(
      `${t(lang, 'promoApplied')}: -${formatCurrencyAmount(check.discountAmount, saleCurrency, lang)}`
    );
  };

  const handleValidatePlayer = async () => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!item.hexzProductId) return;
    setErrorMsg(null);
    setValidatingPlayer(true);
    try {
      const res = await validateClientPlayerId(user, {
        productId: item.hexzProductId,
        targetPayload: targetFieldsMap,
      });
      setPlayerValidation({
        status: res.validation.status,
        playerName: res.validation.playerName,
        reason: res.validation.reason,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur validation.');
    } finally {
      setValidatingPlayer(false);
    }
  };

  const handleContinueToConfirm = () => {
    setErrorMsg(null);
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    if (profile?.accountStatus === 'SUSPENDU') {
      setErrorMsg(lang === 'es' ? 'Cuenta suspendida.' : 'Compte suspendu.');
      return;
    }
    for (const field of resolvedTargetSchema) {
      const val = (targetFieldsMap[field.key] || '').trim();
      const label = field.label || field.key;
      if (!val) {
        setErrorMsg(
          lang === 'es'
            ? `Completa el campo obligatorio (${label}).`
            : `Veuillez renseigner le champ requis (${label}).`
        );
        return;
      }
      if (val && typeof field.minLength === 'number' && val.length < field.minLength) {
        setErrorMsg(
          lang === 'es'
            ? `${label} debe tener al menos ${field.minLength} caracteres.`
            : `${label} doit contenir au moins ${field.minLength} caractères.`
        );
        return;
      }
      if (val && typeof field.maxLength === 'number' && val.length > field.maxLength) {
        setErrorMsg(
          lang === 'es'
            ? `${label} no puede superar ${field.maxLength} caracteres.`
            : `${label} ne peut pas dépasser ${field.maxLength} caractères.`
        );
        return;
      }
    }
    if (!hasEnoughFunds) {
      setErrorMsg(t(lang, 'insufficientBalance'));
      return;
    }
    setStep('security');
  };

  const executeAtomicOrderAndFulfill = async () => {
    if (!user || !profile) return;
    setStep('processing');
    setErrorMsg(null);

    try {
      const { orderId, receiptNumber } = await createClientOrderAtomic({
        uid: user.uid,
        clientEmail: user.email || profile.email,
        clientName: profile.displayName || user.displayName || 'Client E-TOPUP',
        item,
        saleCurrency,
        quantity,
        unitPrice: pricing.effectivePrice,
        promo: promoEval.valid ? appliedPromo : null,
        discountAmount,
        totalAmount,
        currentWalletBalance: walletBalance,
        currentLoyaltyPoints: profile.loyaltyPoints,
        settings,
        targetPayload: targetKeys.length > 0 ? targetFieldsMap : undefined,
        giftMessage: giftMessage.trim() || undefined,
      });

      let fulfillmentStatus = item.hexzProductId && settings.autoFulfillHexz ? 'EN_COURS' : 'EN_ATTENTE';
      let codes: string[] = [];

      if (item.hexzProductId && settings.autoFulfillHexz) {
        try {
          const fulfillRes = await fulfillClientOrderServer(user, orderId);
          fulfillmentStatus = fulfillRes.fulfillmentStatus;
          if (fulfillRes.hexzOrder) {
            codes =
              fulfillRes.hexzOrder.codes.length > 0
                ? fulfillRes.hexzOrder.codes
                : fulfillRes.hexzOrder.items.flatMap((l) => l.codes);
          }
        } catch (fulfillErr) {
          // Order payment succeeded; fulfillment is logged as ECHEC on order so Admin can retry/refund
          fulfillmentStatus = 'ECHEC';
          setErrorMsg(
            fulfillErr instanceof Error
              ? fulfillErr.message
              : 'Livraison automatique reportée.'
          );
        }
      }

      setCreatedInfo({ orderId, receiptNumber, fulfillmentStatus, codes });
      setStep('done');
    } catch (err) {
      setStep('details');
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du paiement.');
    }
  };

  const handleConfirmWithPin = async () => {
    if (!user || !profile?.hasSecurityPin || !profile.securityPinHash) return;
    setErrorMsg(null);
    const hashed = await hashSecurityPin(pinInput, user.uid);
    if (hashed !== profile.securityPinHash) {
      setErrorMsg(t(lang, 'invalidPinError'));
      return;
    }
    await executeAtomicOrderAndFulfill();
  };

  const handleConfirmWithGoogle = async () => {
    if (!user) return;
    setErrorMsg(null);
    try {
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(user, provider);
      await executeAtomicOrderAndFulfill();
    } catch (err) {
      // Fallback: if popup blocked or already fresh auth (< 5 mins), check auth metadata or show error
      if (err instanceof Error && err.message.includes('popup-closed')) {
        setErrorMsg(lang === 'es' ? 'Verificación cancelada.' : 'Vérification Google annulée.');
        return;
      }
      // Also allow EmailAuthProvider guard check? No, Google accounts always use GoogleAuthProvider.
      void EmailAuthProvider;
      setErrorMsg(err instanceof Error ? err.message : 'Re-authentification impossible.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={item.productName}
    >
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-5 shadow-2xl my-8">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <PlatformLogoBadge
              logoUrl={item.logoUrl}
              badgeEmoji={item.badgeEmoji || '🎁'}
              alt={item.brand}
              size="md"
            />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {item.brand} · {item.region}
              </p>
              <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
                {item.productName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="text-xs font-medium px-3.5 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {step === 'details' && (
          <div className="space-y-4">
            {/* Instructions */}
            {(lang === 'es' ? item.instructionsEs : item.instructionsFr) && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3.5 py-2.5">
                {lang === 'es' ? item.instructionsEs : item.instructionsFr}
              </p>
            )}

            {/* Currency & Quantity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {t(lang, 'currencySelectLabel')}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {settings.activeCurrencies.map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => {
                        setSaleCurrency(cur);
                        setAppliedPromo(null);
                        setPromoMsg(null);
                      }}
                      className={`py-2 rounded-lg font-mono text-xs font-bold border transition-colors cursor-pointer ${
                        saleCurrency === cur
                          ? 'bg-amber-500 text-zinc-950 border-amber-500'
                          : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {t(lang, 'quantityLabel')} ({item.minQuantity}-{item.maxQuantity})
                </label>
                <input
                  type="number"
                  min={item.minQuantity}
                  max={item.maxQuantity}
                  value={quantity}
                  onChange={(e) =>
                    setQuantity(
                      Math.min(
                        item.maxQuantity,
                        Math.max(item.minQuantity, Math.round(Number(e.target.value) || 1))
                      )
                    )
                  }
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Dynamic Target Payload Fields */}
            {resolvedTargetSchema.length > 0 && (
              <div className="space-y-2.5 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5">
                <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {t(lang, 'targetSectionTitle')}
                </p>
                {resolvedTargetSchema.map((field) => {
                  const fieldLabel = field.label || field.key;
                  const hasSelectOptions =
                    field.type === 'select' && Array.isArray(field.options) && field.options.length > 0;
                  return (
                    <div key={field.key}>
                      <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                        {fieldLabel} *
                      </label>
                      {hasSelectOptions ? (
                        <select
                          value={targetFieldsMap[field.key] ?? ''}
                          onChange={(e) => {
                            setTargetFieldsMap((prev) => ({ ...prev, [field.key]: e.target.value }));
                            setPlayerValidation(null);
                          }}
                          className="w-full bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                        >
                          <option value="">
                            {lang === 'es' ? 'Seleccionar una opción...' : 'Sélectionner une option...'}
                          </option>
                          {field.options!.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label || opt.value}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          minLength={field.minLength}
                          maxLength={field.maxLength}
                          value={targetFieldsMap[field.key] ?? ''}
                          onChange={(e) => {
                            setTargetFieldsMap((prev) => ({ ...prev, [field.key]: e.target.value }));
                            setPlayerValidation(null);
                          }}
                          placeholder={field.format ? `Format: ${field.format}` : 'Ex: 123456789'}
                          className="w-full bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                      )}
                    </div>
                  );
                })}

                {item.hexzProductId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={validatingPlayer}
                      onClick={() => void handleValidatePlayer()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 border border-zinc-700 cursor-pointer"
                    >
                      {validatingPlayer ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>
                        {validatingPlayer ? t(lang, 'verifyingPlayer') : t(lang, 'verifyPlayerBtn')}
                      </span>
                    </button>

                    {playerValidation && (
                      <span
                        className={`text-xs font-semibold ${
                          playerValidation.status === 'valid'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {playerValidation.status === 'valid'
                          ? `${t(lang, 'playerVerified')}: ${playerValidation.playerName || 'OK'}`
                          : playerValidation.reason || t(lang, 'playerInvalid')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Optional Gift Message */}
            {item.acceptsGiftMessage && (
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {t(lang, 'giftMessageLabel')}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={giftMessage}
                  onChange={(e) => setGiftMessage(e.target.value)}
                  className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {/* Promo Code */}
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'promoCodeLabel')}
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder={t(lang, 'promoCodePlaceholder')}
                    className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg pl-8 pr-3 py-2 text-xs font-mono uppercase text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleApplyPromo()}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 cursor-pointer"
                >
                  {t(lang, 'applyPromoBtn')}
                </button>
              </div>
              {promoMsg && (
                <p
                  className={`text-[11px] mt-1 font-medium ${
                    appliedPromo
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {promoMsg}
                </p>
              )}
            </div>

            {/* Transparent Financial Summary */}
            <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2 text-xs tabular-nums">
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>
                  {quantity} × {formatCurrencyAmount(pricing.effectivePrice, saleCurrency, lang)}
                </span>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-200">
                  {formatCurrencyAmount(subtotal, saleCurrency, lang)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>{t(lang, 'promoApplied')}</span>
                  <span className="font-mono font-semibold">
                    -{formatCurrencyAmount(discountAmount, saleCurrency, lang)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-zinc-950 dark:text-white pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <span>Total</span>
                <span className="font-mono text-amber-600 dark:text-amber-400">
                  {formatCurrencyAmount(totalAmount, saleCurrency, lang)}
                </span>
              </div>

              {user && (
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 text-[11px]">
                  <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                    <span>
                      {t(lang, 'walletBalanceLabel')} ({saleCurrency})
                    </span>
                    <span className="font-mono">
                      {formatCurrencyAmount(walletBalance, saleCurrency, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-600 dark:text-zinc-400">
                      {t(lang, 'balanceAfterLabel')}
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        hasEnoughFunds
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {hasEnoughFunds
                        ? formatCurrencyAmount(balanceAfter, saleCurrency, lang)
                        : t(lang, 'insufficientBalance')}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {!user ? (
                <button
                  type="button"
                  onClick={onRequireSignIn}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  {t(lang, 'signInGoogle')}
                </button>
              ) : !hasEnoughFunds ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToWalletDeposit(saleCurrency);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  <span>{t(lang, 'goToDepositBtn')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleContinueToConfirm}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {t(lang, 'confirmPurchaseBtn')} ·{' '}
                    {formatCurrencyAmount(totalAmount, saleCurrency, lang)}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {step === 'security' && (
          <div className="space-y-4">
            <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-amber-300">
                <Lock className="w-4 h-4" />
                <span>{t(lang, 'securityConfirmTitle')}</span>
              </div>
              <p className="text-xs text-zinc-700 dark:text-zinc-300">
                {t(lang, 'securityConfirmDesc')}
              </p>
            </div>

            {profile?.hasSecurityPin && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'usePinLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••••"
                    className="flex-1 bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono tracking-widest text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    disabled={pinInput.length < 4}
                    onClick={() => void handleConfirmWithPin()}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                  >
                    {t(lang, 'verifyWithPinBtn')}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => void handleConfirmWithGoogle()}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 border border-zinc-700 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>{t(lang, 'verifyWithGoogleBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setStep('details')}
                className="px-4 py-2.5 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {lang === 'es' ? 'Volver' : 'Retour'}
              </button>
            </div>
          </div>
        )}

        {step === 'processing' && (
          <div className="py-10 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-amber-500 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              {t(lang, 'orderProcessingTitle')}
            </p>
          </div>
        )}

        {step === 'done' && createdInfo && (
          <div className="space-y-4">
            <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-5 h-5" />
                <span>{t(lang, 'orderSuccessTitle')}</span>
              </div>
              <p className="text-xs text-zinc-700 dark:text-zinc-300 font-mono">
                {createdInfo.receiptNumber} · {createdInfo.fulfillmentStatus}
              </p>
              {createdInfo.codes.length > 0 && (
                <div className="mt-2 bg-white dark:bg-[#09090B] border border-emerald-500/30 rounded-lg p-3 space-y-1">
                  <p className="text-[11px] font-semibold text-zinc-500">Code / PIN</p>
                  {createdInfo.codes.map((c, idx) => (
                    <code key={idx} className="block font-mono text-sm font-bold text-amber-600 dark:text-amber-300 break-all">
                      {c}
                    </code>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onOrderCompleted(createdInfo.orderId);
                onClose();
              }}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
            >
              {t(lang, 'navOrders')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
