import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  Check,
  Copy,
  Gift,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  claimReferralCodeForClient,
  convertLoyaltyPointsAtomic,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  ClientProfile,
  ClientWallet,
  StoreSettings,
  WalletCurrency,
} from '../../types/client';
import {
  computeLoyaltyConversionCredit,
  formatCurrencyAmount,
  WALLET_CURRENCIES,
} from '../../utils/clientMath';
import { t } from '../../utils/i18n';
import { useOnlineStatus } from '../OfflineIndicator';

interface ClientRewardsViewProps {
  lang: AppLanguage;
  user: User | null;
  profile: ClientProfile | null;
  wallets: Record<WalletCurrency, ClientWallet> | null;
  settings: StoreSettings;
  onRequireSignIn: () => void;
}

export const ClientRewardsView: React.FC<ClientRewardsViewProps> = ({
  lang,
  user,
  profile,
  wallets,
  settings,
  onRequireSignIn,
}) => {
  const isOnline = useOnlineStatus();
  const [pointsInput, setPointsInput] = useState('100');
  const [currency, setCurrency] = useState<WalletCurrency>(profile?.preferredCurrency || 'USD');
  const [converting, setConverting] = useState(false);

  const [referralInput, setReferralInput] = useState('');
  const [claimingRef, setClaimingRef] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!user || !profile) {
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
          onClick={onRequireSignIn}
          className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
        >
          {t(lang, 'signInGoogle')}
        </button>
      </div>
    );
  }

  const ptsNum = Math.floor(Number(pointsInput) || 0);
  const creditPreview = computeLoyaltyConversionCredit(ptsNum, currency, settings);

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    if (ptsNum < 100 || ptsNum > profile.loyaltyPoints) {
      setErrorMsg(
        lang === 'es'
          ? 'Ingresa un mínimo de 100 puntos disponibles.'
          : 'Veuillez saisir au minimum 100 points disponibles.'
      );
      return;
    }

    setConverting(true);
    try {
      const currentBal = wallets?.[currency]?.balance ?? 0;
      const credited = await convertLoyaltyPointsAtomic({
        uid: user.uid,
        pointsToRedeem: ptsNum,
        currentLoyaltyPoints: profile.loyaltyPoints,
        currency,
        currentWalletBalance: currentBal,
        settings,
      });
      setFeedback(
        lang === 'es'
          ? `¡Conversión exitosa! Se acreditaron ${formatCurrencyAmount(credited, currency, lang)} en tu billetera.`
          : `Conversion réussie ! ${formatCurrencyAmount(credited, currency, lang)} crédités sur votre portefeuille.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur conversion.');
    } finally {
      setConverting(false);
    }
  };

  const handleClaimReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    const clean = referralInput.trim().toUpperCase();
    if (clean === profile.referralCode.toUpperCase() || clean === user.uid.toUpperCase()) {
      setErrorMsg(
        lang === 'es'
          ? 'No puedes usar tu propio código de referido.'
          : 'Vous ne pouvez pas utiliser votre propre code de parrainage.'
      );
      return;
    }

    setClaimingRef(true);
    try {
      await claimReferralCodeForClient(user.uid, clean);
      setReferralInput('');
      setFeedback(
        lang === 'es'
          ? 'Código de referido registrado en tu cuenta.'
          : 'Code de parrainage enregistré sur votre compte.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Code invalide.');
    } finally {
      setClaimingRef(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(profile.referralCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
            <Award className="w-5 h-5 text-amber-500" />
            <span>{t(lang, 'rewardsTitle')}</span>
          </h1>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">{t(lang, 'rewardsSubtitle')}</p>
        </div>

        <div className="bg-amber-500/12 border border-amber-500/35 rounded-xl px-4 py-2.5 text-right tabular-nums">
          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            {t(lang, 'loyaltyBalanceLabel')}
          </p>
          <p className="font-mono text-2xl font-bold text-zinc-950 dark:text-white">
            {profile.loyaltyPoints} PTS
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="text-xs px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
        >
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="text-xs px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Points Converter */}
        <form
          onSubmit={(e) => void handleConvert(e)}
          className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <h2>{t(lang, 'convertPointsTitle')}</h2>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {lang === 'es'
              ? `Tasa actual: ${settings.loyaltyEarnPerUsd} pts / 1 USD · Canje: ${settings.loyaltyRedeemPtsPerUsd} pts = 1 USD`
              : `Taux actuel : ${settings.loyaltyEarnPerUsd} pts / 1 USD · Échange : ${settings.loyaltyRedeemPtsPerUsd} pts = 1 USD`}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'pointsToConvertLabel')}
              </label>
              <input
                type="number"
                min={100}
                step={10}
                value={pointsInput}
                onChange={(e) => setPointsInput(e.target.value)}
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'currencySelectLabel')}
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as WalletCurrency)}
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-950 dark:text-white"
              >
                {WALLET_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 flex items-center justify-between text-xs tabular-nums">
            <span className="text-zinc-600 dark:text-zinc-400">
              {lang === 'es' ? 'Crédito estimado:' : 'Crédit estimé :'}
            </span>
            <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
              +{formatCurrencyAmount(creditPreview, currency, lang)}
            </span>
          </div>

          <button
            type="submit"
            disabled={converting || ptsNum < 100 || ptsNum > profile.loyaltyPoints}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            {converting ? '...' : t(lang, 'convertBtn')}
          </button>
        </form>

        {/* Referral Box */}
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
            <Users className="w-4 h-4 text-amber-500" />
            <h2>{t(lang, 'referralTitle')}</h2>
          </div>

          <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2">
            <p className="text-xs font-semibold text-zinc-500">{t(lang, 'myReferralCodeLabel')}</p>
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono text-lg font-bold text-amber-600 dark:text-amber-400 tracking-wider">
                {profile.referralCode}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{t(lang, 'copyCodeBtn')}</span>
              </button>
            </div>
          </div>

          {profile.referredByUid ? (
            <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <Gift className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'es'
                  ? `Referido vinculado: ${profile.referredByUid} (bono procesado tras compra validada).`
                  : `Parrain enregistré : ${profile.referredByUid} (bonus validé après premier achat).`}
              </span>
            </div>
          ) : (
            <form onSubmit={(e) => void handleClaimReferral(e)} className="space-y-2.5">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {t(lang, 'claimReferralLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={referralInput}
                  onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
                  placeholder="ETP-XXXXYYYY"
                  className="flex-1 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono uppercase text-zinc-950 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={claimingRef || referralInput.trim().length < 4}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 cursor-pointer"
                >
                  {t(lang, 'claimReferralBtn')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
