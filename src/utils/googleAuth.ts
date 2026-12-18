import type { AppLanguage } from '../types/client';

export interface GoogleAuthEnvironment {
  isInIframe: boolean;
  isStandalonePwa: boolean;
  isMobileBrowser: boolean;
}

export interface GoogleRedirectOutcome<TUser = unknown> {
  user: TUser | null;
  error: unknown | null;
  context?: 'signin' | 'reauth' | null;
}

const KNOWN_REDIRECT_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export function extractFirebaseAuthCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    if (typeof error === 'string') {
      const m = error.match(/\(?(auth\/[a-z0-9-]+)\)?/i);
      return m ? m[1].toLowerCase() : null;
    }
    return null;
  }

  const maybeCode = (error as { code?: unknown }).code;
  if (typeof maybeCode === 'string' && maybeCode.trim().length > 0) {
    const normalized = maybeCode.trim().toLowerCase();
    return normalized.startsWith('auth/') ? normalized : `auth/${normalized}`;
  }

  const maybeMessage = (error as { message?: unknown }).message;
  if (typeof maybeMessage === 'string') {
    const m = maybeMessage.match(/\(?(auth\/[a-z0-9-]+)\)?/i);
    if (m) return m[1].toLowerCase();
  }

  return null;
}

export function formatGoogleAuthError(
  error: unknown,
  lang: AppLanguage = 'fr',
  options?: { canOfferRedirect?: boolean }
): string {
  const code = extractFirebaseAuthCode(error);
  const canRedirect = options?.canOfferRedirect ?? false;

  switch (code) {
    case 'auth/cancelled-popup-request':
      if (lang === 'es') {
        return canRedirect
          ? 'Ya había un inicio de sesión con Google en curso o fue interrumpido. Evita pulsar dos veces o usa la conexión por redirección.'
          : 'Ya había un inicio de sesión con Google en curso o fue interrumpido. Espera un momento e inténtalo una sola vez.';
      }
      return canRedirect
        ? 'Une connexion Google était déjà en cours ou a été interrompue. Évitez les clics répétés ou utilisez la connexion par redirection.'
        : 'Une connexion Google était déjà en cours ou a été interrompue. Patientez un instant puis réessayez une seule fois.';

    case 'auth/popup-closed-by-user':
      return lang === 'es'
        ? 'La ventana de Google se cerró antes de completar el acceso. Vuelve a intentarlo o usa la redirección.'
        : 'La fenêtre Google a été fermée avant la fin de la connexion. Réessayez ou utilisez la redirection.';

    case 'auth/popup-blocked':
      return lang === 'es'
        ? 'El navegador bloqueó la ventana emergente de Google. Autoriza los pop-ups o continúa por redirección.'
        : 'Le navigateur a bloqué la fenêtre pop-up Google. Autorisez les fenêtres pop-up ou continuez par redirection.';

    case 'auth/unauthorized-domain':
      return lang === 'es'
        ? 'Este dominio aún no está autorizado en Firebase Authentication (Authorized domains).'
        : 'Ce domaine n’est pas encore autorisé dans Firebase Authentication (Authorized domains).';

    case 'auth/network-request-failed':
      return lang === 'es'
        ? 'Conexión de red interrumpida durante el acceso con Google. Verifica tu conexión a Internet.'
        : 'Connexion réseau interrompue pendant l’authentification Google. Vérifiez votre connexion Internet.';

    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return lang === 'es'
        ? 'Este navegador o modo privado restringe las ventanas emergentes o el almacenamiento web. Prueba en un navegador estándar o por redirección.'
        : 'Ce navigateur ou mode privé restreint les fenêtres pop-up ou le stockage web. Essayez un navigateur standard ou la redirection.';

    case 'auth/account-exists-with-different-credential':
      return lang === 'es'
        ? 'Ya existe una cuenta con este correo electrónico mediante otro método de acceso.'
        : 'Un compte existe déjà avec cette adresse e-mail via une autre méthode de connexion.';

    case 'auth/user-disabled':
      return lang === 'es'
        ? 'Esta cuenta de usuario ha sido deshabilitada.'
        : 'Ce compte utilisateur a été désactivé.';

    case 'auth/too-many-requests':
      return lang === 'es'
        ? 'Demasiados intentos consecutivos. Espera unos segundos antes de volver a intentarlo.'
        : 'Trop de tentatives successives. Patientez quelques secondes avant de réessayer.';

    default:
      return lang === 'es'
        ? 'No se pudo completar el inicio de sesión con Google en este momento. Inténtalo de nuevo o usa la redirección.'
        : 'Connexion Google impossible pour le moment. Réessayez ou utilisez la connexion par redirection.';
  }
}

export function canUseRedirectAuth(env: GoogleAuthEnvironment): boolean {
  return !env.isInIframe;
}

export function shouldPreferRedirectAuth(env: GoogleAuthEnvironment): boolean {
  return !env.isInIframe && env.isStandalonePwa;
}

export function shouldFallbackToRedirectOnError(
  error: unknown,
  canUseRedirect: boolean
): boolean {
  if (!canUseRedirect) return false;
  const code = extractFirebaseAuthCode(error);
  return code !== null && KNOWN_REDIRECT_FALLBACK_CODES.has(code);
}

export function detectGoogleAuthEnvironment(win?: {
  self?: unknown;
  top?: unknown;
  matchMedia?: (q: string) => { matches: boolean };
  navigator?: { standalone?: boolean; userAgent?: string };
}): GoogleAuthEnvironment {
  const targetWin = win ?? (typeof window !== 'undefined' ? window : undefined);
  if (!targetWin) {
    return {
      isInIframe: false,
      isStandalonePwa: false,
      isMobileBrowser: false,
    };
  }

  let isInIframe = false;
  try {
    isInIframe = Boolean(targetWin.top && targetWin.self !== targetWin.top);
  } catch {
    isInIframe = true;
  }

  let isStandalonePwa = false;
  try {
    const standaloneMedia = targetWin.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const iosStandalone = Boolean(
      (targetWin.navigator as { standalone?: boolean } | undefined)?.standalone
    );
    isStandalonePwa = standaloneMedia || iosStandalone;
  } catch {
    isStandalonePwa = false;
  }

  const ua = targetWin.navigator?.userAgent ?? '';
  const isMobileBrowser = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  return {
    isInIframe,
    isStandalonePwa,
    isMobileBrowser,
  };
}

export interface SingleFlightAuthDeps<TUser> {
  getEnvironment: () => GoogleAuthEnvironment;
  signInWithPopup: () => Promise<TUser>;
  signInWithRedirect: () => Promise<void>;
  consumeRedirectResult: () => Promise<{ user: TUser | null; error?: unknown }>;
}

export interface SingleFlightAuthRunner<TUser> {
  signIn: (options?: { preferRedirect?: boolean }) => Promise<TUser | null>;
  consumeRedirectOutcome: () => Promise<GoogleRedirectOutcome<TUser>>;
  isBusy: () => boolean;
}

export function createSingleFlightAuthRunner<TUser>(
  deps: SingleFlightAuthDeps<TUser>
): SingleFlightAuthRunner<TUser> {
  let inFlightSignIn: Promise<TUser | null> | null = null;
  let redirectOutcomePromise: Promise<GoogleRedirectOutcome<TUser>> | null = null;

  const consumeRedirectOutcome = (): Promise<GoogleRedirectOutcome<TUser>> => {
    if (!redirectOutcomePromise) {
      redirectOutcomePromise = deps
        .consumeRedirectResult()
        .then((res) => ({
          user: res.user ?? null,
          error: res.error ?? null,
        }))
        .catch((error: unknown) => ({
          user: null,
          error,
        }));
    }
    return redirectOutcomePromise;
  };

  const signIn = (options?: { preferRedirect?: boolean }): Promise<TUser | null> => {
    if (inFlightSignIn) {
      return inFlightSignIn;
    }

    const env = deps.getEnvironment();
    const allowRedirect = canUseRedirectAuth(env);
    const useRedirectNow =
      allowRedirect && (Boolean(options?.preferRedirect) || shouldPreferRedirectAuth(env));

    const run = (async (): Promise<TUser | null> => {
      if (useRedirectNow) {
        await deps.signInWithRedirect();
        return null;
      }

      try {
        return await deps.signInWithPopup();
      } catch (err) {
        if (shouldFallbackToRedirectOnError(err, allowRedirect)) {
          await deps.signInWithRedirect();
          return null;
        }
        throw err;
      }
    })();

    inFlightSignIn = run.finally(() => {
      if (inFlightSignIn === tracked) {
        inFlightSignIn = null;
      }
    });
    const tracked = inFlightSignIn;
    return tracked;
  };

  return {
    signIn,
    consumeRedirectOutcome,
    isBusy: () => inFlightSignIn !== null,
  };
}
