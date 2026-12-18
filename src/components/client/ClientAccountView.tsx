import React, { useEffect, useState } from 'react';
import { GoogleAuthProvider, reauthenticateWithPopup, type User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Laptop,
  LogOut,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  fetchClientOtpStatus,
  requestClientAccountDeletion,
  revokeClientSession,
  updateClientPreferences,
  updateClientSecurityPin,
} from '../../services/clientFirestore';
import type {
  AppLanguage,
  AppTheme,
  ClientProfile,
  ClientSession,
  OtpSecurityStatus,
  WalletCurrency,
} from '../../types/client';
import {
  getDeviceSessionMetadata,
  hashSecurityPin,
  WALLET_CURRENCIES,
} from '../../utils/clientMath';
import { t } from '../../utils/i18n';
import { formatGoogleAuthError } from '../../utils/googleAuth';
import {
  canUseGoogleRedirectBridge,
  reauthenticateWithGoogleBridge,
} from '../../utils/googleAuthBridge';
import { useOnlineStatus } from '../OfflineIndicator';

interface ClientAccountViewProps {
  lang: AppLanguage;
  theme: AppTheme;
  user: User | null;
  profile: ClientProfile | null;
  sessions: ClientSession[];
  onChangeLanguage: (lang: AppLanguage) => void;
  onChangeTheme: (theme: AppTheme) => void;
  onChangeCurrency: (cur: WalletCurrency) => void;
  onRequireSignIn: () => void;
  authBusy?: boolean;
  onSignOut: () => void;
}

export const ClientAccountView: React.FC<ClientAccountViewProps> = ({
  lang,
  theme,
  user,
  profile,
  sessions,
  onChangeLanguage,
  onChangeTheme,
  onChangeCurrency,
  onRequireSignIn,
  authBusy = false,
  onSignOut,
}) => {
  const isOnline = useOnlineStatus();
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [country, setCountry] = useState(profile?.country || 'Haïti');
  const [preferredCurrency, setPreferredCurrency] = useState<WalletCurrency>(
    profile?.preferredCurrency || 'USD'
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [pinInput, setPinInput] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [otpStatus, setOtpStatus] = useState<OtpSecurityStatus | null>(null);
  const [deletionReason, setDeletionReason] = useState('');
  const [requestingDelete, setRequestingDelete] = useState(false);
  const [reauthing, setReauthing] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentDeviceId = getDeviceSessionMetadata().sessionId;

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setPhone(profile.phone);
      setCountry(profile.country || 'Haïti');
      setPreferredCurrency(profile.preferredCurrency);
    }
  }, [profile]);

  useEffect(() => {
    if (!user) {
      setOtpStatus(null);
      return;
    }
    void fetchClientOtpStatus(user)
      .then(setOtpStatus)
      .catch(() => setOtpStatus(null));
  }, [user]);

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

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!isOnline) {
      setErrorMsg(t(lang, 'offlineNotice'));
      return;
    }
    setSavingProfile(true);
    try {
      await updateClientPreferences(user.uid, {
        displayName,
        phone,
        country,
        language: lang,
        theme,
        preferredCurrency,
      });
      onChangeCurrency(preferredCurrency);
      setFeedback(
        lang === 'es' ? 'Preferencias guardadas.' : 'Préférences enregistrées.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    if (!/^[0-9]{6}$/.test(pinInput)) {
      setErrorMsg(
        lang === 'es'
          ? 'El PIN de seguridad debe tener exactamente 6 dígitos.'
          : 'Le code PIN de sécurité doit contenir exactement 6 chiffres.'
      );
      return;
    }
    setSavingPin(true);
    try {
      const hashed = await hashSecurityPin(pinInput, user.uid);
      await updateClientSecurityPin(user.uid, true, hashed);
      setPinInput('');
      setFeedback(
        lang === 'es'
          ? 'PIN de seguridad actualizado.'
          : 'Code PIN de sécurité activé et mis à jour.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur PIN.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleTestGoogleReauth = async (preferRedirect = false) => {
    if (reauthing) return;
    setFeedback(null);
    setErrorMsg(null);
    setReauthing(true);
    try {
      const handled = await reauthenticateWithGoogleBridge(user, { preferRedirect });
      if (!handled) {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
      }
      if (!preferRedirect) {
        setFeedback(
          lang === 'es'
            ? 'Re-autenticación de Google verificada correctamente.'
            : 'Re-authentification Google confirmée avec succès.'
        );
      }
    } catch (err) {
      setErrorMsg(
        formatGoogleAuthError(err, lang, {
          canOfferRedirect: canUseGoogleRedirectBridge(),
        })
      );
    } finally {
      setReauthing(false);
    }
  };

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setErrorMsg(null);
    setRequestingDelete(true);
    try {
      await requestClientAccountDeletion(user.uid, deletionReason);
      setDeletionReason('');
      setFeedback(
        lang === 'es'
          ? 'Solicitud de eliminación enviada. El administrador la revisará.'
          : 'Demande de suppression enregistrée. Elle sera examinée par l’administrateur.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setRequestingDelete(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold text-zinc-950 dark:text-white flex items-center gap-2.5">
            <UserIcon className="w-5 h-5 text-amber-500" />
            <span>{t(lang, 'accountTitle')}</span>
          </h1>
          <p className="text-xs text-zinc-500 font-mono">{profile.email}</p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:border-rose-500 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 text-rose-500" />
          <span>{t(lang, 'signOut')}</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="text-xs px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="text-xs px-4 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-200 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Preferences */}
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="lg:col-span-6 bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white">
            {t(lang, 'profileSection')}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'displayNameLabel')}
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'phoneLabel')}
              </label>
              <input
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+509 / +1 809..."
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'countryLabel')}
              </label>
              <input
                type="text"
                maxLength={80}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'preferredCurrencyLabel')}
              </label>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value as WalletCurrency)}
                className="w-full bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-950 dark:text-white"
              >
                {WALLET_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'languageLabel')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['fr', 'es'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => onChangeLanguage(l)}
                    className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      lang === l
                        ? 'bg-amber-500 text-zinc-950 border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {l === 'fr' ? 'Français' : 'Español'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {t(lang, 'themeLabel')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['dark', 'light'] as const).map((th) => (
                  <button
                    key={th}
                    type="button"
                    onClick={() => onChangeTheme(th)}
                    className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      theme === th
                        ? 'bg-amber-500 text-zinc-950 border-amber-500'
                        : 'bg-zinc-50 dark:bg-[#09090B] text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    {th === 'dark' ? t(lang, 'themeDark') : t(lang, 'themeLight')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 cursor-pointer"
          >
            {savingProfile ? '...' : t(lang, 'saveProfileBtn')}
          </button>
        </form>

        {/* Security PIN + OTP Honesty */}
        <div className="lg:col-span-6 space-y-6">
          <form
            onSubmit={(e) => void handleSavePin(e)}
            className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-500" />
                <span>{t(lang, 'securityPinSection')}</span>
              </h2>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                  profile.hasSecurityPin
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 border-zinc-200 dark:border-zinc-700'
                }`}
              >
                {profile.hasSecurityPin ? 'ACTIF' : 'NON DÉFINI'}
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder={t(lang, 'securityPinPlaceholder')}
                className="flex-1 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono tracking-widest text-zinc-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={savingPin || pinInput.length !== 6}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
              >
                {t(lang, 'savePinBtn')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={reauthing}
                onClick={() => void handleTestGoogleReauth(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-60 disabled:cursor-wait cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{reauthing ? t(lang, 'signingInGoogle') : t(lang, 'verifyWithGoogleBtn')}</span>
              </button>
              {canUseGoogleRedirectBridge() && (
                <button
                  type="button"
                  disabled={reauthing}
                  onClick={() => void handleTestGoogleReauth(true)}
                  className="text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:underline disabled:opacity-60 cursor-pointer"
                >
                  {t(lang, 'retryWithRedirect')}
                </button>
              )}
            </div>
          </form>

          {/* Honest Email/SMS OTP Panel */}
          <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-2.5 text-xs">
            <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
              {t(lang, 'otpHonestyTitle')}
            </h2>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800">
                Email OTP:{' '}
                <strong className={otpStatus?.emailOtpConfigured ? 'text-emerald-500' : 'text-amber-500'}>
                  {otpStatus?.emailOtpConfigured ? 'SMTP OK' : 'SMTP non configuré'}
                </strong>
              </div>
              <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800">
                SMS OTP:{' '}
                <strong className={otpStatus?.smsOtpConfigured ? 'text-emerald-500' : 'text-amber-500'}>
                  {otpStatus?.smsOtpConfigured ? 'Twilio OK' : 'Twilio non configuré'}
                </strong>
              </div>
            </div>
            {(!otpStatus?.emailOtpConfigured || !otpStatus?.smsOtpConfigured) && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {t(lang, 'otpNotConfiguredNote')}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Connected Sessions */}
      <div className="bg-white dark:bg-[#111216] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <h2 className="font-display text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
          <Laptop className="w-4 h-4 text-amber-500" />
          <span>{t(lang, 'sessionsTitle')}</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sessions.map((sess) => {
            const isCurrent = sess.id === currentDeviceId;
            return (
              <div
                key={sess.id}
                className="p-3.5 rounded-lg bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                    <span>{sess.deviceLabel}</span>
                    {isCurrent && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                        {t(lang, 'currentDeviceBadge')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {sess.browserLabel} · {sess.isPwa ? 'PWA' : 'Web'}
                  </p>
                  <p className="font-mono text-[10px] text-zinc-400">
                    {sess.lastSeenAtIso.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
                {!isCurrent && (
                  <button
                    type="button"
                    onClick={() => void revokeClientSession(user.uid, sess.id)}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    {t(lang, 'revokeSessionBtn')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Account Deletion Request */}
      <div className="bg-white dark:bg-[#111216] border border-rose-500/30 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
          <Trash2 className="w-4 h-4" />
          <span>{t(lang, 'deleteAccountSection')}</span>
        </h2>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{t(lang, 'deleteAccountDesc')}</p>

        {profile.accountStatus === 'SUPPRESSION_DEMANDEE' ? (
          <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
            {lang === 'es'
              ? 'Tu solicitud de eliminación ya está registrada y pendiente de revisión.'
              : 'Votre demande de suppression est déjà enregistrée et en cours d’examen.'}
          </div>
        ) : (
          <form onSubmit={(e) => void handleRequestDeletion(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              maxLength={240}
              required
              value={deletionReason}
              onChange={(e) => setDeletionReason(e.target.value)}
              placeholder={
                lang === 'es' ? 'Motivo (opcional / breve)' : 'Raison de votre demande'
              }
              className="flex-1 bg-zinc-50 dark:bg-[#09090B] border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={requestingDelete}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 cursor-pointer shrink-0"
            >
              {t(lang, 'requestDeletionBtn')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
