import {
  canUseRedirectAuth,
  detectGoogleAuthEnvironment,
  type GoogleRedirectOutcome,
} from './googleAuth';

export interface GoogleAuthBridgeHandlers {
  signInWithGoogle: (options?: { preferRedirect?: boolean }) => Promise<unknown>;
  signInWithGoogleRedirect: () => Promise<void>;
  consumeGoogleRedirectOutcome: () => Promise<GoogleRedirectOutcome<unknown>>;
  reauthenticateWithGoogle: (
    user: unknown,
    options?: { preferRedirect?: boolean }
  ) => Promise<void>;
  canUseGoogleRedirect: () => boolean;
}

let registeredHandlers: GoogleAuthBridgeHandlers | null = null;

export function registerGoogleAuthHandlers(handlers: GoogleAuthBridgeHandlers): void {
  registeredHandlers = handlers;
}

export function canUseGoogleRedirectBridge(): boolean {
  if (registeredHandlers) {
    return registeredHandlers.canUseGoogleRedirect();
  }
  return canUseRedirectAuth(detectGoogleAuthEnvironment());
}

export async function consumeGoogleRedirectOutcomeBridge(): Promise<
  GoogleRedirectOutcome<unknown>
> {
  if (!registeredHandlers) {
    return { user: null, error: null, context: null };
  }
  return registeredHandlers.consumeGoogleRedirectOutcome();
}

export async function signInWithGoogleBridge(options?: {
  preferRedirect?: boolean;
}): Promise<unknown> {
  if (!registeredHandlers) {
    return null;
  }
  return registeredHandlers.signInWithGoogle(options);
}

export async function signInWithGoogleRedirectBridge(): Promise<void> {
  if (!registeredHandlers) {
    return;
  }
  return registeredHandlers.signInWithGoogleRedirect();
}

export async function reauthenticateWithGoogleBridge(
  user: unknown,
  options?: { preferRedirect?: boolean }
): Promise<boolean> {
  if (!registeredHandlers) {
    return false;
  }
  await registeredHandlers.reauthenticateWithGoogle(user, options);
  return true;
}
