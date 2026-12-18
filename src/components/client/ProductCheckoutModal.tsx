import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EmailAuthProvider, GoogleAuthProvider, reauthenticateWithPopup, type User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Tag,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  createClientOrderAtomic,
  createGuestStripeCheckoutSession,
  createStripeProductCheckoutSession,
  fetchStripePublicStatus,
  fulfillClientOrderServer,
  lookupPromoCode,
  validateClientPlayerId,
  verifyCatalogItemLiveServer,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  ClientProfile,
  ClientWallet,
  PromoCode,
  PublicCatalogItem,
  StoreSettings,
  StripeCheckoutMethodChoice,
  StripePublicStatus,
  TargetSchemaField,
  WalletCurrency,
} from '../../types/client';
import type { GiftCardOrderForm } from '../../types/receipt';
import {
  CheckoutValidationError,
  createCheckoutAttempt,
  generateCheckoutIdempotencyKey,
  isCatalogPriceUnconfirmed,
  shouldRetryCheckoutFulfillment,
} from '../../utils/checkoutSecurity';
import {
  computeLoyaltyConversionCredit,
  computeLoyaltyPointsEarned,
  formatCurrencyAmount,
  getPublicItemPricing,
  hashSecurityPin,
  roundForCurrency,
  validateAndComputePromo,
} from '../../utils/clientMath';
import { t } from '../../utils/i18n';
import { formatGoogleAuthError } from '../../utils/googleAuth';
import {
  canUseGoogleRedirectBridge,
  reauthenticateWithGoogleBridge,
} from '../../utils/googleAuthBridge';
import { resolveReceiptCategoryLabel } from '../../utils/receiptCategory';
import { downloadReceiptAsPng } from '../../utils/receiptCanvasExport';
import { computeStripeProductQuote } from '../../utils/stripeTopup';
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
  isCatalogCached?: boolean;
  forceLiveVerification?: boolean;
  onVerifiedCatalogItem?: (liveItem: PublicCatalogItem) => void;
  onClose: () => void;
  onRequireSignIn: () => void;
  authBusy?: boolean;
  onGoToWalletDeposit: (currency: WalletCurrency) => void;
  onOrderCompleted: (orderId: string) => void;
}

const TAB_INSTANCE_ID = generateCheckoutIdempotencyKey();
const CROSS_TAB_LOCK_TTL_MS = 45_000;

export const ProductCheckoutModal: React.FC<ProductCheckoutModalProps> = ({
  item,
  lang,
  user,
  profile,
  wallets,
  settings,
  defaultCurrency,
  isCatalogCached = false,
  forceLiveVerification = false,
  onVerifiedCatalogItem,
  onClose,
  onRequireSignIn,
  authBusy = false,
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

  const [verifiedItemOverride, setVerifiedItemOverride] = useState<PublicCatalogItem | null>(null);
  const [verificationState, setVerificationState] = useState<
    'idle' | 'verifying' | 'verified' | 'error'
  >('idle');
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const [stripeStatus, setStripeStatus] = useState<StripePublicStatus | null>(null);
  const [stripeLoadingStatus, setStripeLoadingStatus] = useState(false);
  const [paymentChannel, setPaymentChannel] = useState<'wallet' | 'stripe'>(
    user ? 'wallet' : 'stripe'
  );
  const [stripeMethodChoice, setStripeMethodChoice] =
    useState<StripeCheckoutMethodChoice>('card');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestName, setGuestName] = useState('');
  const [stripeRedirectUrl, setStripeRedirectUrl] = useState<string | null>(null);
  const userChangedChannelRef = useRef(false);

  const [step, setStep] = useState<'details' | 'security' | 'processing' | 'done'>('details');
  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdInfo, setCreatedInfo] = useState<{
    orderId: string;
    receiptNumber: string;
    fulfillmentStatus: string;
    codes: string[];
  } | null>(null);

  const submitLockRef = useRef(false);
  const [stripeAttempt] = useState(createCheckoutAttempt);
  useEffect(() => { stripeAttempt.clear(); }, [user?.uid, item?.id, stripeAttempt]);
  const idempotencyKeyRef = useRef<string>(generateCheckoutIdempotencyKey());
  const onVerifiedCatalogItemRef = useRef(onVerifiedCatalogItem);
  onVerifiedCatalogItemRef.current = onVerifiedCatalogItem;

  const mustVerifyLiveServer = isCatalogCached || forceLiveVerification || !isOnline;

  const runLiveServerVerification = useCallback(
    async (targetItem: PublicCatalogItem) => {
      if (!navigator.onLine) {
        setVerificationState('error');
        setVerificationError(t(lang, 'verificationFailedRetry'));
        return;
      }
      setVerificationState('verifying');
      setVerificationError(null);
      try {
        const live = await verifyCatalogItemLiveServer(targetItem.id);
        if (!live || !live.published || live.hexzRemoved || !live.inStock) {
          if (live) {
            setVerifiedItemOverride(live);
            onVerifiedCatalogItemRef.current?.(live);
          }
          setVerificationState('error');
          setVerificationError(
            lang === 'es'
              ? 'Este producto ya no está disponible o se encuentra agotado.'
              : 'Ce produit n’est plus disponible ou est en rupture de stock.'
          );
          return;
        }
        setVerifiedItemOverride(live);
        onVerifiedCatalogItemRef.current?.(live);
        setVerificationState('verified');
      } catch (err) {
        setVerificationState('error');
        setVerificationError(
          err instanceof Error && err.message
            ? `${t(lang, 'verificationFailedRetry')} (${err.message})`
            : t(lang, 'verificationFailedRetry')
        );
      }
    },
    [lang]
  );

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
      setVerifiedItemOverride(null);
      setVerificationError(null);
      setStripeRedirectUrl(null);
      setStripeMethodChoice('card');
      setPaymentChannel(user ? 'wallet' : 'stripe');
      userChangedChannelRef.current = false;
      setIsSubmitting(false);
      submitLockRef.current = false;
      idempotencyKeyRef.current = generateCheckoutIdempotencyKey();

      if (mustVerifyLiveServer) {
        void runLiveServerVerification(item);
      } else {
        setVerificationState('idle');
      }
    }
  }, [item?.id, defaultCurrency, mustVerifyLiveServer, runLiveServerVerification, user]);

  useEffect(() => {
    if (!item || !isOnline) return;
    let cancelled = false;
    setStripeLoadingStatus(true);
    void fetchStripePublicStatus()
      .then((next) => {
        if (!cancelled) {
          setStripeStatus(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStripeStatus(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStripeLoadingStatus(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [item?.id, isOnline]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step !== 'processing' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, step, isSubmitting, onClose]);

  if (!item) return null;

  const effectiveItem =
    verifiedItemOverride && verifiedItemOverride.id === item.id ? verifiedItemOverride : item;

  const priceUnconfirmed = isCatalogPriceUnconfirmed({
    fromCache: isCatalogCached || forceLiveVerification,
    isOnline,
    serverVerifiedForItem: verificationState === 'verified',
  });
  const verificationLocked =
    (mustVerifyLiveServer && verificationState !== 'verified') ||
    !effectiveItem.inStock ||
    !effectiveItem.published ||
    effectiveItem.hexzRemoved;

  const pricing = getPublicItemPricing(effectiveItem, saleCurrency);
  const subtotal = roundForCurrency(pricing.effectivePrice * quantity, saleCurrency);
  const promoEval = appliedPromo
    ? validateAndComputePromo(subtotal, appliedPromo, saleCurrency)
    : { valid: false, discountAmount: 0 };
  const discountAmount = promoEval.valid ? promoEval.discountAmount : 0;
  const totalAmount = Math.max(0, roundForCurrency(subtotal - discountAmount, saleCurrency));

  const walletBalance = wallets ? wallets[saleCurrency]?.balance ?? 0 : 0;
  const balanceAfter = roundForCurrency(walletBalance - totalAmount, saleCurrency);
  const hasEnoughFunds = walletBalance >= totalAmount;
  const estimatedLoyaltyPts = computeLoyaltyPointsEarned(totalAmount, saleCurrency, settings);
  const estimatedLoyaltyCredit =
    estimatedLoyaltyPts >= 10
      ? computeLoyaltyConversionCredit(estimatedLoyaltyPts, saleCurrency, settings)
      : roundForCurrency(estimatedLoyaltyPts / (settings.loyaltyRedeemPtsPerUnit || 100), saleCurrency);

  // Auto-prioritize Wallet when signed-in client has sufficient balance
  const effectivePaymentChannel: 'wallet' | 'stripe' = !user
    ? 'stripe'
    : !userChangedChannelRef.current && hasEnoughFunds
    ? 'wallet'
    : paymentChannel;

  const stripeQuoteResult = (() => {
    try {
      const quote = computeStripeProductQuote({
        item: effectiveItem,
        quantity,
        saleCurrency,
        promo: user && promoEval.valid ? appliedPromo : null,
        paymentMethodChoice: stripeMethodChoice,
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
  })();

  const resolvedTargetSchema: TargetSchemaField[] = (() => {
    const schema = Array.isArray(effectiveItem.targetSchema) ? effectiveItem.targetSchema : [];
    if (schema.length > 0) {
      return schema;
    }
    if (effectiveItem.requiresTarget && effectiveItem.targetFields.length > 0) {
      return effectiveItem.targetFields.map((key) => ({
        key,
        label:
          (lang === 'es' ? effectiveItem.targetFieldLabelEs : effectiveItem.targetFieldLabelFr) ||
          key,
        type: 'text',
      }));
    }
    if (effectiveItem.requiresTarget) {
      return [
        {
          key: 'player_id',
          label:
            (lang === 'es' ? effectiveItem.targetFieldLabelEs : effectiveItem.targetFieldLabelFr) ||
            'Player ID',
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
    if (!found || !check.valid || check.discountAmount <= 0) {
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
    if (!effectiveItem.hexzProductId) return;
    setErrorMsg(null);
    setValidatingPlayer(true);
    try {
      const res = await validateClientPlayerId(user, {
        productId: effectiveItem.hexzProductId,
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

  const validateTargetFields = (): boolean => {
    for (const field of resolvedTargetSchema) {
      const val = (targetFieldsMap[field.key] || '').trim();
      const label = field.label || field.key;
      if (!val) {
        setErrorMsg(
          lang === 'es'
            ? `Completa el campo obligatorio (${label}).`
            : `Veuillez renseigner le champ requis (${label}).`
        );
        return false;
      }
      if (val && typeof field.minLength === 'number' && val.length < field.minLength) {
        setErrorMsg(
          lang === 'es'
            ? `${label} debe tener al menos ${field.minLength} caracteres.`
            : `${label} doit contenir au moins ${field.minLength} caractères.`
        );
        return false;
      }
      if (val && typeof field.maxLength === 'number' && val.length > field.maxLength) {
        setErrorMsg(
          lang === 'es'
            ? `${label} no puede superar ${field.maxLength} caracteres.`
            : `${label} ne peut pas dépasser ${field.maxLength} caractères.`
        );
        return false;
      }
    }
    return true;
  };

  const handleStartDirectStripeCheckout = async (
    forcedMethod?: StripeCheckoutMethodChoice
  ) => {
    if (submitLockRef.current || isSubmitting) return;
    setErrorMsg(null);
    setStripeRedirectUrl(null);
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    if (verificationLocked) {
      setErrorMsg(
        verificationError ||
          (verificationState === 'verifying'
            ? t(lang, 'verifyingLivePrice')
            : t(lang, 'verificationFailedRetry'))
      );
      return;
    }
    if (!stripeStatus?.available) {
      setErrorMsg(stripeStatus?.blockReason || t(lang, 'stripeUnavailableFallback'));
      return;
    }
    if (!validateTargetFields()) return;

    if (appliedPromo && (!promoEval.valid || discountAmount <= 0)) {
      setAppliedPromo(null);
      setPromoMsg(t(lang, 'promoInvalid'));
      setStep('details');
      return;
    }
    const methodChoice = forcedMethod ?? stripeMethodChoice;
    if (!stripeQuoteResult.quote) {
      setErrorMsg(
        stripeQuoteResult.error ||
          (lang === 'es'
            ? 'Monto incompatible con Stripe Checkout.'
            : 'Montant non éligible au paiement Stripe Checkout.')
      );
      return;
    }

    if (!user) {
      const cleanEmail = guestEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        setErrorMsg(
          lang === 'es'
            ? 'Ingresa un correo electrónico válido para recibir tu recibo.'
            : 'Veuillez saisir une adresse e-mail valide pour recevoir votre reçu.'
        );
        return;
      }
    } else if (profile?.accountStatus === 'SUSPENDU') {
      setErrorMsg(lang === 'es' ? 'Cuenta suspendida.' : 'Compte suspendu.');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const targetPayload = targetKeys.length > 0 ? targetFieldsMap : undefined;
      const request = {
        catalogItemId: effectiveItem.id,
        quantity,
        saleCurrency,
        promoCode: appliedPromo?.code,
        promoQuote: appliedPromo ? {
          discountMinor: Math.round(discountAmount * 100),
          netMinor: Math.round(totalAmount * 100),
        } : undefined,
        targetPayload,
        giftMessage: giftMessage.trim() || undefined,
        paymentMethodChoice: methodChoice,
      };
      const result = user
        ? await createStripeProductCheckoutSession(user, {
            ...request,
            idempotencyKey: stripeAttempt.keyFor(user.uid, request),
            clientName: profile?.displayName || user.displayName || undefined,
          })
        : await createGuestStripeCheckoutSession({
            guestEmail: guestEmail.trim().toLowerCase(),
            guestName: guestName.trim() || undefined,
            catalogItemId: effectiveItem.id,
            quantity,
            saleCurrency,
            targetPayload,
            giftMessage: giftMessage.trim() || undefined,
            paymentMethodChoice: methodChoice,
            idempotencyKey: idempotencyKeyRef.current,
          });

      if (!result.url) {
        throw new Error('URL Stripe Checkout introuvable.');
      }
      setStripeRedirectUrl(result.url);
      window.location.assign(result.url);
      if (user) stripeAttempt.clear();
    } catch (err) {
      if (!user) idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
      setErrorMsg(err instanceof Error ? err.message : t(lang, 'stripeUnavailableFallback'));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleContinueToConfirm = () => {
    setErrorMsg(null);
    if (!user) {
      void handleStartDirectStripeCheckout();
      return;
    }
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    if (verificationLocked) {
      setErrorMsg(
        verificationError ||
          (verificationState === 'verifying'
            ? t(lang, 'verifyingLivePrice')
            : t(lang, 'verificationFailedRetry'))
      );
      return;
    }
    if (profile?.accountStatus === 'SUSPENDU') {
      setErrorMsg(lang === 'es' ? 'Cuenta suspendida.' : 'Compte suspendu.');
      return;
    }
    if (!validateTargetFields()) return;
    if (effectivePaymentChannel === 'stripe') {
      void handleStartDirectStripeCheckout();
      return;
    }
    if (!hasEnoughFunds) {
      setErrorMsg(t(lang, 'insufficientBalance'));
      return;
    }
    setStep('security');
  };

  const executeAtomicOrderAndFulfill = async () => {
    if (!user || !profile) return;
    if (submitLockRef.current || isSubmitting || verificationLocked) return;

    if (appliedPromo && (!promoEval.valid || discountAmount <= 0)) {
      setAppliedPromo(null);
      setPromoMsg(t(lang, 'promoInvalid'));
      setStep('details');
      return;
    }
    const crossTabLockKey = `etopup_tx_inflight_${user.uid}_${effectiveItem.id}`;
    let acquiredCrossTabLock = false;
    try {
      const rawExisting = localStorage.getItem(crossTabLockKey);
      if (rawExisting) {
        const parsed = JSON.parse(rawExisting) as { tabId?: string; startedAt?: number };
        const ageMs = Date.now() - Number(parsed.startedAt ?? 0);
        if (parsed.tabId && parsed.tabId !== TAB_INSTANCE_ID && ageMs < CROSS_TAB_LOCK_TTL_MS) {
          setErrorMsg(t(lang, 'doubleTabCheckoutBlocked'));
          return;
        }
      }
      localStorage.setItem(
        crossTabLockKey,
        JSON.stringify({ tabId: TAB_INSTANCE_ID, startedAt: Date.now() })
      );
      acquiredCrossTabLock = true;
    } catch {
      // Ignore localStorage unavailability; Firestore runTransaction still guarantees server atomicity
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setStep('processing');
    setErrorMsg(null);

    try {
      const {
        orderId,
        receiptNumber,
        alreadyExists,
        autoFulfillAllowed,
        existingHexzOrderId,
        existingFulfillmentStatus,
        existingRefundStatus,
        existingHexzProductId,
      } = await createClientOrderAtomic({
        uid: user.uid,
        clientEmail: user.email || profile.email,
        clientName: profile.displayName || user.displayName || 'Client E-TOPUP',
        item: effectiveItem,
        saleCurrency,
        quantity,
        unitPrice: pricing.effectivePrice,
        promo: promoEval.valid ? appliedPromo : null,
        discountAmount,
        totalAmount,
        currentWalletBalance: walletBalance,
        profile,
        settings,
        idempotencyKey: idempotencyKeyRef.current,
        targetPayload: targetKeys.length > 0 ? targetFieldsMap : undefined,
        giftMessage: giftMessage.trim() || undefined,
      });

      let fulfillmentStatus = existingFulfillmentStatus || 'EN_ATTENTE';
      let codes: string[] = [];

      if (
        shouldRetryCheckoutFulfillment({
          alreadyExists,
          existingHexzOrderId,
          existingFulfillmentStatus,
          existingRefundStatus,
          existingHexzProductId,
          hexzProductId: effectiveItem.hexzProductId,
          autoFulfillHexz: autoFulfillAllowed && settings.autoFulfillHexz,
        })
      ) {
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
      if (err instanceof CheckoutValidationError) {
        if (err.code === 'PRICE_CHANGED') {
          idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
          void runLiveServerVerification(effectiveItem);
        } else if (err.code === 'PROMO_INVALID') {
          setAppliedPromo(null);
          setPromoMsg(t(lang, 'promoInvalid'));
          idempotencyKeyRef.current = generateCheckoutIdempotencyKey();
        }
      }
      setStep('details');
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du paiement.');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
      if (acquiredCrossTabLock) {
        try {
          localStorage.removeItem(crossTabLockKey);
        } catch {
          // Ignore storage errors
        }
      }
    }
  };

  const handleConfirmWithPin = async () => {
    if (submitLockRef.current || isSubmitting || verificationLocked) return;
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
    if (submitLockRef.current || isSubmitting || verificationLocked) return;
    if (!user) return;
    setErrorMsg(null);
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const handled = await reauthenticateWithGoogleBridge(user);
      if (!handled) {
        const provider = new GoogleAuthProvider();
        await reauthenticateWithPopup(user, provider);
      }
      submitLockRef.current = false;
      setIsSubmitting(false);
      await executeAtomicOrderAndFulfill();
    } catch (err) {
      submitLockRef.current = false;
      setIsSubmitting(false);
      void EmailAuthProvider;
      setErrorMsg(
        formatGoogleAuthError(err, lang, {
          canOfferRedirect: canUseGoogleRedirectBridge(),
        })
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={effectiveItem.productName}
    >
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-5 shadow-2xl my-8">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <PlatformLogoBadge
              logoUrl={effectiveItem.logoUrl}
              badgeEmoji={effectiveItem.badgeEmoji || '🎁'}
              alt={effectiveItem.brand}
              size="md"
            />
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {effectiveItem.brand} · {effectiveItem.region}
              </p>
              <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
                {effectiveItem.productName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting || step === 'processing'}
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Price / Cache Verification Gate */}
        {(priceUnconfirmed || verificationState === 'verifying' || verificationState === 'verified' || verificationState === 'error') &&
          step !== 'done' && (
            <div
              data-testid="checkout-verification-banner"
              className={`text-xs px-3.5 py-2.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                verificationState === 'verified'
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : verificationState === 'error'
                  ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
                  : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center gap-2 font-medium min-w-0">
                {verificationState === 'verifying' ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-amber-500" />
                ) : verificationState === 'verified' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
                )}
                <span>
                  {verificationState === 'verifying'
                    ? `${t(lang, 'priceUnconfirmedBadge')} — ${t(lang, 'verifyingLivePrice')}`
                    : verificationState === 'verified'
                    ? t(lang, 'priceVerifiedBadge')
                    : verificationError || t(lang, 'priceUnconfirmedCheckout')}
                </span>
              </div>
              {verificationState === 'error' && (
                <button
                  type="button"
                  onClick={() => void runLiveServerVerification(item)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-semibold text-[11px] hover:bg-amber-400 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t(lang, 'retryVerificationBtn')}</span>
                </button>
              )}
            </div>
          )}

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
            {(lang === 'es' ? effectiveItem.instructionsEs : effectiveItem.instructionsFr) && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3.5 py-2.5">
                {lang === 'es' ? effectiveItem.instructionsEs : effectiveItem.instructionsFr}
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
                  {t(lang, 'quantityLabel')} ({effectiveItem.minQuantity}-{effectiveItem.maxQuantity})
                </label>
                <input
                  type="number"
                  min={effectiveItem.minQuantity}
                  max={effectiveItem.maxQuantity}
                  value={quantity}
                  onChange={(e) =>
                    setQuantity(
                      Math.min(
                        effectiveItem.maxQuantity,
                        Math.max(effectiveItem.minQuantity, Math.round(Number(e.target.value) || 1))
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

                {effectiveItem.hexzProductId && (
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
            {effectiveItem.acceptsGiftMessage && (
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

            {/* Guest Checkout Contact Info (when unauthenticated) */}
            {!user && (
              <div className="space-y-3 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                    {t(lang, 'guestCheckoutBadge')}
                  </span>
                  {stripeStatus?.mode === 'test' && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 font-mono text-[10px] font-bold text-amber-600 dark:text-amber-300">
                      TEST
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="guest-checkout-email"
                      className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                    >
                      {t(lang, 'guestEmailLabel')}
                    </label>
                    <input
                      id="guest-checkout-email"
                      type="email"
                      required
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="client@email.com"
                      className="w-full bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="guest-checkout-name"
                      className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                    >
                      {t(lang, 'guestNameLabel')}
                    </label>
                    <input
                      id="guest-checkout-name"
                      type="text"
                      maxLength={120}
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Jean Dupont"
                      className="w-full bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="guest-stripe-method"
                    className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                  >
                    {t(lang, 'stripeMethodLabel')}
                  </label>
                  <select
                    id="guest-stripe-method"
                    value={stripeMethodChoice}
                    onChange={(e) =>
                      setStripeMethodChoice(e.target.value === 'crypto' ? 'crypto' : 'card')
                    }
                    className="w-full bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-3 py-2 text-xs text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="card">{t(lang, 'stripeCardOption')}</option>
                    {(!stripeStatus || stripeStatus.enableCryptoUsdc) && (
                      <option value="crypto">{t(lang, 'stripeUsdcOption')}</option>
                    )}
                  </select>
                </div>
              </div>
            )}

            {/* Promo Code (for signed-in clients) */}
            {user && (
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
                      onChange={(e) => setPromoInput(e.target.value)}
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
            )}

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
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="checkout-payment-mode"
                      className="text-zinc-600 dark:text-zinc-400 font-semibold"
                    >
                      {t(lang, 'paymentModeLabel')}
                    </label>
                    <select
                      id="checkout-payment-mode"
                      value={
                        effectivePaymentChannel === 'wallet'
                          ? 'wallet'
                          : stripeMethodChoice === 'crypto'
                          ? 'stripe_crypto'
                          : 'stripe_card'
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        userChangedChannelRef.current = true;
                        if (val === 'wallet') {
                          setPaymentChannel('wallet');
                        } else if (val === 'stripe_crypto') {
                          setPaymentChannel('stripe');
                          setStripeMethodChoice('crypto');
                        } else {
                          setPaymentChannel('stripe');
                          setStripeMethodChoice('card');
                        }
                      }}
                      className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500 cursor-pointer"
                    >
                      <option value="wallet">{t(lang, 'walletPriorityOption')}</option>
                      {stripeStatus?.available && (
                        <>
                          <option value="stripe_card">Stripe — {t(lang, 'stripeCardOption')}</option>
                          {stripeStatus.enableCryptoUsdc && (
                            <option value="stripe_crypto">Stripe — {t(lang, 'stripeUsdcOption')}</option>
                          )}
                        </>
                      )}
                    </select>
                  </div>

                  {effectivePaymentChannel === 'wallet' && (
                    <>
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
                      {estimatedLoyaltyPts > 0 && (
                        <div className="flex justify-between text-amber-600 dark:text-amber-400 pt-1">
                          <span>
                            {lang === 'es'
                              ? `Fidelidad ganada (${settings.loyaltyCashbackPercent ?? 1}%)`
                              : `Fidélité gagnée (${settings.loyaltyCashbackPercent ?? 1}%)`}
                          </span>
                          <span className="font-mono font-semibold">
                            +{estimatedLoyaltyPts} pts ({formatCurrencyAmount(estimatedLoyaltyCredit, saleCurrency, lang)})
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Pre-Checkout Stripe Estimated Fee Breakdown */}
              {(effectivePaymentChannel === 'stripe' || !user) && (
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1 text-[11px]">
                  {stripeQuoteResult.quote ? (
                    <>
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>{t(lang, 'stripeUsdRefLabel')}</span>
                        <span className="font-mono">
                          {formatCurrencyAmount(stripeQuoteResult.quote.usdReferenceAmount, 'USD', lang)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>{t(lang, 'stripeFeeLabel')}</span>
                        <span className="font-mono">
                          {formatCurrencyAmount(stripeQuoteResult.quote.estimatedFeeUsd, 'USD', lang)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-zinc-950 dark:text-white">
                        <span>{t(lang, 'stripeTotalUsdLabel')}</span>
                        <span className="font-mono text-amber-600 dark:text-amber-400">
                          {formatCurrencyAmount(stripeQuoteResult.quote.totalChargeUsd, 'USD', lang)}
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-500 pt-0.5">
                        {t(lang, 'estimatedFeeBreakdownNote')}
                      </p>
                    </>
                  ) : stripeQuoteResult.error ? (
                    <p className="text-rose-600 dark:text-rose-400">{stripeQuoteResult.error}</p>
                  ) : null}
                </div>
              )}
            </div>

            {stripeRedirectUrl && (
              <div className="text-xs px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
                <span>{t(lang, 'stripeRedirectingBtn')}</span>
                <a
                  href={stripeRedirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                >
                  <span>Stripe Checkout</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-2 pt-1">
              {!user ? (
                <>
                  {stripeStatus && !stripeStatus.available && (
                    <div className="text-xs px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-200 flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>{stripeStatus.blockReason || t(lang, 'stripeUnavailableFallback')}</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={
                      verificationLocked ||
                      isSubmitting ||
                      stripeLoadingStatus ||
                      !stripeStatus?.available ||
                      !stripeQuoteResult.quote
                    }
                    onClick={() => void handleStartDirectStripeCheckout()}
                    data-testid="checkout-submit-btn"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    {isSubmitting || verificationState === 'verifying' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CreditCard className="w-4 h-4" />
                    )}
                    <span>
                      {isSubmitting
                        ? t(lang, 'stripeRedirectingBtn')
                        : verificationState === 'verifying'
                        ? t(lang, 'verifyingLivePrice')
                        : verificationLocked
                        ? t(lang, 'priceUnconfirmedBadge')
                        : stripeQuoteResult.quote
                        ? `${t(lang, 'payDirectStripeBtn')} · ${formatCurrencyAmount(
                            stripeQuoteResult.quote.totalChargeUsd,
                            'USD',
                            lang
                          )}`
                        : t(lang, 'payDirectStripeBtn')}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={onRequireSignIn}
                    className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 disabled:opacity-60 disabled:cursor-wait transition-colors cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5 text-amber-500" />
                    <span>{authBusy ? t(lang, 'signingInGoogle') : t(lang, 'signInGoogleOptional')}</span>
                  </button>
                </>
              ) : effectivePaymentChannel === 'stripe' ? (
                <button
                  type="button"
                  disabled={
                    verificationLocked ||
                    isSubmitting ||
                    !stripeStatus?.available ||
                    !stripeQuoteResult.quote
                  }
                  onClick={() => void handleStartDirectStripeCheckout()}
                  data-testid="checkout-submit-btn"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {isSubmitting || verificationState === 'verifying' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CreditCard className="w-4 h-4" />
                  )}
                  <span>
                    {isSubmitting
                      ? t(lang, 'stripeRedirectingBtn')
                      : stripeQuoteResult.quote
                      ? `${t(lang, 'payDirectStripeBtn')} · ${formatCurrencyAmount(
                          stripeQuoteResult.quote.totalChargeUsd,
                          'USD',
                          lang
                        )}`
                      : t(lang, 'payDirectStripeBtn')}
                  </span>
                </button>
              ) : !hasEnoughFunds ? (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToWalletDeposit(saleCurrency);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors cursor-pointer"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>{t(lang, 'goToDepositBtn')}</span>
                  </button>
                  {stripeStatus?.available && stripeQuoteResult.quote && (
                    <button
                      type="button"
                      disabled={verificationLocked || isSubmitting}
                      onClick={() => {
                        userChangedChannelRef.current = true;
                        setPaymentChannel('stripe');
                        void handleStartDirectStripeCheckout();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white border border-zinc-700 hover:border-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4 text-amber-400" />
                      <span>
                        {t(lang, 'payDirectStripeBtn')} (
                        {formatCurrencyAmount(stripeQuoteResult.quote.totalChargeUsd, 'USD', lang)})
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  disabled={verificationLocked || isSubmitting}
                  onClick={handleContinueToConfirm}
                  data-testid="checkout-submit-btn"
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {verificationState === 'verifying' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>
                    {verificationState === 'verifying'
                      ? t(lang, 'verifyingLivePrice')
                      : verificationLocked
                      ? t(lang, 'priceUnconfirmedBadge')
                      : `${t(lang, 'confirmPurchaseBtn')} · ${formatCurrencyAmount(
                          totalAmount,
                          saleCurrency,
                          lang
                        )}`}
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
                    disabled={isSubmitting}
                    onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••••"
                    className="flex-1 bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono tracking-widest text-zinc-900 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    disabled={pinInput.length < 4 || isSubmitting || verificationLocked}
                    onClick={() => void handleConfirmWithPin()}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {t(lang, 'verifyWithPinBtn')}
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={isSubmitting || verificationLocked}
                onClick={() => void handleConfirmWithGoogle()}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>{t(lang, 'verifyWithGoogleBtn')}</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setStep('details')}
                className="px-4 py-2.5 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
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
                {createdInfo.receiptNumber} · PAYÉ · {createdInfo.fulfillmentStatus}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                {lang === 'es'
                  ? 'Recibo electrónico registrado automáticamente en tu historial.'
                  : 'Reçu électronique enregistré automatiquement dans votre historique.'}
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

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  const categoryLabel = resolveReceiptCategoryLabel({
                    category: effectiveItem.category,
                    catalogItemId: effectiveItem.id,
                    brand: effectiveItem.brand,
                    productName: effectiveItem.productName,
                  });
                  const codeDisplay = createdInfo.codes.join(' · ');
                  const targetEntries = Object.entries(targetFieldsMap)
                    .filter(([, v]) => v.trim().length > 0)
                    .map(([k, v]) => `${k} : ${v.trim()}`);
                  const noteLines = [...targetEntries];
                  if (giftMessage.trim()) noteLines.push(`Message : ${giftMessage.trim()}`);
                  if (appliedPromo && discountAmount > 0) {
                    noteLines.push(`Code promo appliqué : ${appliedPromo.code}`);
                  }
                  const receiptForm: GiftCardOrderForm = {
                    receiptNumber: createdInfo.receiptNumber,
                    customerName: profile?.displayName || user?.displayName || 'Client E-TOPUP',
                    customerWhatsapp: '',
                    customerEmail: user?.email || profile?.email || '',
                    customerOrderId: createdInfo.orderId,
                    catalogItemId: effectiveItem.id,
                    isManualProduct: false,
                    category: effectiveItem.category,
                    brand: effectiveItem.brand,
                    productName: effectiveItem.productName,
                    faceValue: effectiveItem.faceValue !== null ? String(effectiveItem.faceValue) : '',
                    currency: effectiveItem.faceCurrency || saleCurrency,
                    region: effectiveItem.region || 'Global',
                    quantity,
                    giftCardCode: codeDisplay,
                    supplierPurchasePrice: '',
                    unitSellingPrice: String(pricing.effectivePrice),
                    extraFees: '0',
                    saleCurrency,
                    paymentMethod: 'Autre',
                    paymentStatus: 'PAYÉ',
                    paymentReference: createdInfo.orderId,
                    note: noteLines.join('\n'),
                    supplierOrderRef: '',
                    supplierOrderDate: '',
                    receiptOptions: {
                      showSupplierRef: false,
                      showRegionNotice: true,
                      showWhatsappContact: false,
                      showUnitBreakdown: true,
                      showGiftCardCode: Boolean(codeDisplay),
                      customFooterNote: 'Merci pour votre confiance · E-TOPUP',
                    },
                  };
                  void downloadReceiptAsPng(
                    receiptForm,
                    new Date().toLocaleDateString(lang === 'es' ? 'es-ES' : 'fr-FR'),
                    {
                      categoryLabel,
                      discountAmount,
                      promoCode: appliedPromo?.code,
                      paymentMethodLabel: 'Portefeuille E-TOPUP (SOLDE)',
                    }
                  );
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white border border-zinc-700 hover:border-amber-500 cursor-pointer"
              >
                <Download className="w-4 h-4 text-amber-400" />
                <span>{lang === 'es' ? 'Descargar PNG' : 'Télécharger PNG'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOrderCompleted(createdInfo.orderId);
                  onClose();
                }}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
              >
                {t(lang, 'viewReceiptBtn')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
