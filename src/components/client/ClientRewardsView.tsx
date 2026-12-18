import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  Check,
  Clock,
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
  getClientLoyaltyPointsByCurrency,
  getReferralWindowRemaining,
  MIN_LOYALTY_REDEEM_POINTS,
  roundForCurrency,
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
  authBusy?: boolean;
}

export const ClientRewardsView: React.FC<ClientRewardsViewProps> = ({
  lang,
  user,
  profile,
  wallets,
  settings,
  onRequireSignIn,
  authBusy = false,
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
          disabled={authBusy}
          onClick={onRequireSignIn}
          className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-wait cursor-pointer"
        >
          {authBusy ? t(lang, 'signingInGoogle') : t(lang, 'signInGoogle')}
        </button>
      </div>
    );
  }

  const ptsPerUnit = settings.loyaltyRedeemPtsPerUnit > 0 ? settings.loyaltyRedeemPtsPerUnit : 100;
  const cashbackPct = settings.loyaltyCashbackPercent ?? 1;
  const bonusUsd = settings.referralBonusUsd >= 0 ? settings.referralBonusUsd : 0.1;
  const minOrderUsd = settings.referralMinOrderUsd >= 0 ? settings.referralMinOrderUsd : 10;
  const windowDays = settings.referralWindowDays > 0 ? settings.referralWindowDays : 7;

  const availablePtsForCurrency = getClientLoyaltyPointsByCurrency(profile, currency);
  const ptsNum = Math.floor(Number(pointsInput) || 0);
  const creditPreview = computeLoyaltyConversionCredit(ptsNum, currency, settings);
  const referralWindow = getReferralWindowRemaining(profile.createdAtIso, Date.now(), windowDays);

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    if (ptsNum < MIN_LOYALTY_REDEEM_POINTS || ptsNum > availablePtsForCurrency) {
      setErrorMsg(
        lang === 'es'
          ? `Ingresa un mínimo de ${MIN_LOYALTY_REDEEM_POINTS} puntos disponibles en ${currency}.`
          : `Veuillez saisir au minimum ${MIN_LOYALTY_REDEEM_POINTS} points disponibles en ${currency}.`
      );
      return;
    }

    setConverting(true);
    try {
      const currentBal = wallets?.[currency]?.balance ?? 0;
      const credited = await convertLoyaltyPointsAtomic({
        uid: user.uid,
        pointsToRedeem: ptsNum,
        currentCurrencyLoyaltyPoints: availablePtsForCurrency,
        currency,
        currentWalletBalance: currentBal,
        settings,
      });
      setFeedback(
        lang === 'es'
          ? `¡Conversión exitosa! Se acreditaron ${formatCurrencyAmount(credited, currency, lang)} en tu billetera ${currency}.`
          : `Conversion réussie ! ${formatCurrencyAmount(credited, currency, lang)} crédités sur votre portefeuille ${currency}.`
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
      await claimReferralCodeForClient(user.uid, referralInput);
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
      {/* Header + 3 independent per-currency loyalty balances */}
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
              <Award className="w-5 h-5 text-amber-500" />
              <span>{t(lang, 'rewardsTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {lang === 'es'
                ? `Gana ${cashbackPct}% en cada compra en su propia divisa (100 USD → 1 USD, 100 HTG → 1 HTG, 100 DOP → 1 DOP).`
                : `Cumulez ${cashbackPct}% sur chaque achat dans sa devise exacte (100 USD → 1 USD, 100 HTG → 1 HTG, 100 DOP → 1 DOP).`}
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold px-3 py-1 rounded-lg bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300">
            {cashbackPct}% CASHBACK · {ptsPerUnit} PTS = 1,00
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {WALLET_CURRENCIES.map((cur) => {
            const pts = getClientLoyaltyPointsByCurrency(profile, cur);
            const value = roundForCurrency(pts / ptsPerUnit, cur);
            const isSelected = currency === cur;
            return (
              <button
                key={cur}
                type="button"
                onClick={() => setCurrency(cur)}
                className={`text-left rounded-xl p-4 border transition-colors cursor-pointer tabular-nums ${
                  isSelected
                    ? 'bg-amber-500/12 border-amber-500/60'
                    : 'bg-zinc-50 dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  <span>
                    {t(lang, 'loyaltyBalanceLabel')} · {cur}
                  </span>
                  <span className="font-mono text-amber-600 dark:text-amber-400">{cur}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xl font-bold text-zinc-950 dark:text-white">
                    {pts} PTS
                  </span>
                  <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    = {formatCurrencyAmount(value, cur, lang)}
                  </span>
                </div>
              </button>
            );
          })}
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
        {/* Points Converter (strictly matching currency) */}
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
              ? `Regla ${currency}: ${cashbackPct}% en compras · Canje estricto ${ptsPerUnit} pts ${currency} = 1,00 ${currency} (mín. ${MIN_LOYALTY_REDEEM_POINTS} pts).`
              : `Règle ${currency} : ${cashbackPct}% sur vos achats · Échange strict ${ptsPerUnit} pts ${currency} = 1,00 ${currency} (min. ${MIN_LOYALTY_REDEEM_POINTS} pts).`}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t(lang, 'pointsToConvertLabel')}
                </label>
                {availablePtsForCurrency >= MIN_LOYALTY_REDEEM_POINTS && (
                  <button
                    type="button"
                    onClick={() => setPointsInput(String(availablePtsForCurrency))}
                    className="text-[11px] font-mono font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    Max ({availablePtsForCurrency})
                  </button>
                )}
              </div>
              <input
                type="number"
                min={MIN_LOYALTY_REDEEM_POINTS}
                step={1}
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
                    {c} ({getClientLoyaltyPointsByCurrency(profile, c)} pts)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg p-3.5 flex items-center justify-between text-xs tabular-nums">
            <span className="text-zinc-600 dark:text-zinc-400">
              {lang === 'es' ? `Crédito a billetera ${currency}:` : `Crédit vers portefeuille ${currency} :`}
            </span>
            <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
              +{formatCurrencyAmount(creditPreview, currency, lang)}
            </span>
          </div>

          <button
            type="submit"
            disabled={
              converting ||
              ptsNum < MIN_LOYALTY_REDEEM_POINTS ||
              ptsNum > availablePtsForCurrency
            }
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            {converting ? '...' : t(lang, 'convertBtn')}
          </button>
        </form>

        {/* Referral Box */}
        <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-base font-bold text-zinc-950 dark:text-white">
              <Users className="w-4 h-4 text-amber-500" />
              <h2>{t(lang, 'referralTitle')}</h2>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
              +{bonusUsd.toFixed(2)} USD / filleul
            </span>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {lang === 'es'
              ? `Gana ${bonusUsd.toFixed(2)} USD (${Math.round(bonusUsd * 100)} pts USD) por cada persona que refieras y que realice un pedido superior a ${minOrderUsd} USD dentro de los ${windowDays} días siguientes a su registro.`
              : `Gagnez ${bonusUsd.toFixed(2)} USD (${Math.round(bonusUsd * 100)} pts USD) pour chaque personne parrainée qui passe une commande de plus de ${minOrderUsd} USD dans les ${windowDays} jours suivant son inscription.`}
          </p>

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
            <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <Gift className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'es'
                    ? `Referido vinculado: ${profile.referredByUid}`
                    : `Parrain enregistré : ${profile.referredByUid}`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] opacity-90">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {profile.referralRewarded
                    ? lang === 'es'
                      ? `Bono de ${bonusUsd.toFixed(2)} USD ya otorgado a tu padrino.`
                      : `Bonus de ${bonusUsd.toFixed(2)} USD déjà attribué à votre parrain.`
                    : referralWindow.withinWindow
                    ? lang === 'es'
                      ? `Quedan ${referralWindow.daysLeft}d (${referralWindow.hoursLeft}h) para realizar un pedido > ${minOrderUsd} USD y activar el bono de ${bonusUsd.toFixed(2)} USD.`
                      : `Il reste ${referralWindow.daysLeft}j (${referralWindow.hoursLeft}h) pour passer une commande > ${minOrderUsd} USD et déclencher le bonus de ${bonusUsd.toFixed(2)} USD.`
                    : lang === 'es'
                    ? `Plazo de ${windowDays} días expirado para el bono de referido.`
                    : `Délai de ${windowDays} jours expiré pour déclencher le bonus de parrainage.`}
                </span>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleClaimReferral(e)} className="space-y-2.5">
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                {t(lang, 'claimReferralLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={33}
                  value={referralInput}
                  onChange={(e) => setReferralInput(e.target.value)}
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
