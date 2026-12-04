export const AUTHORIZED_ADMIN_EMAILS = ['harrysthilaire98@gmail.com'] as const;

export interface AuthIdentity {
  email?: string | null;
  emailVerified?: boolean;
}

export interface PortalBootstrapState {
  walletClaimRaw: string | null;
  clientLocked: boolean;
  requestedAdminGate: boolean;
}

export function isAdminUser(user: AuthIdentity | null | undefined): boolean {
  if (!user || user.emailVerified !== true || !user.email) {
    return false;
  }
  const normalized = user.email.trim().toLowerCase();
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function resolvePortalBootstrap(params: {
  search: string;
  pathname: string;
  hash: string;
  storedClientLock: boolean;
}): PortalBootstrapState {
  const urlParams = new URLSearchParams(params.search);
  const hashParams = new URLSearchParams(params.hash.replace(/^#/, ''));
  const walletClaimRaw = urlParams.get('wallet_claim') ?? hashParams.get('wallet_claim');
  const modeParam = (urlParams.get('mode') || '').toLowerCase();
  const adminParam = urlParams.get('admin');

  const isClientRoute =
    walletClaimRaw !== null ||
    modeParam === 'client' ||
    modeParam === 'wallet' ||
    params.pathname.toLowerCase().includes('/wallet') ||
    params.hash.toLowerCase() === '#ewallet';

  return {
    walletClaimRaw,
    clientLocked: isClientRoute || params.storedClientLock,
    requestedAdminGate: adminParam === '1' || modeParam === 'admin',
  };
}

export function canShowAdminWorkspace(
  user: AuthIdentity | null | undefined,
  clientLocked: boolean
): boolean {
  return isAdminUser(user) && !clientLocked;
}
