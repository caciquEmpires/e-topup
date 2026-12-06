import type { PublicCatalogItem, PublicPlatform } from '../types/client';
import { buildPlatformBucketKey } from './hexzApi';

export type AdminWorkspaceTab = 'order' | 'catalog' | 'history' | 'ewallet' | 'storefront';
export type AdminOpsSubTab = 'catalog' | 'deposits' | 'orders' | 'promos' | 'clients' | 'settings';
export type ClientPortalTab = 'home' | 'shop' | 'wallet' | 'orders' | 'rewards' | 'account';

export interface ListenerLatches {
  uid: string | null;
  merchantCatalog: boolean;
  merchantOrders: boolean;
  walletCards: boolean;
  adminOpsCatalog: boolean;
  adminOpsDeposits: boolean;
  adminOpsOrders: boolean;
  adminOpsPromos: boolean;
  adminOpsClients: boolean;
  clientCore: boolean;
  clientWalletData: boolean;
  clientOrdersData: boolean;
  clientAccountData: boolean;
  clientShopPlatforms: boolean;
}

export function createEmptyListenerLatches(uid: string | null = null): ListenerLatches {
  return {
    uid,
    merchantCatalog: false,
    merchantOrders: false,
    walletCards: false,
    adminOpsCatalog: false,
    adminOpsDeposits: false,
    adminOpsOrders: false,
    adminOpsPromos: false,
    adminOpsClients: false,
    clientCore: false,
    clientWalletData: false,
    clientOrdersData: false,
    clientAccountData: false,
    clientShopPlatforms: false,
  };
}

export interface ListenerLatchInput {
  authReady: boolean;
  uid: string | null;
  isAdmin: boolean;
  renderAdminShell: boolean;
  adminActiveView: AdminWorkspaceTab;
  adminOpsSubTab: AdminOpsSubTab;
  clientActiveTab: ClientPortalTab;
  hasPendingWalletClaim?: boolean;
}

/**
 * Pure monotonic listener activation planner:
 * - Lazy-loads per-tab client and admin listeners only when needed.
 * - Preserves already-activated listeners across Admin <-> Client mode toggles
 *   for the same UID so switching modes never destroys/re-subscribes listeners.
 * - Resets cleanly when user signs out or UID changes.
 */
export function computeNextListenerLatches(
  prev: ListenerLatches,
  input: ListenerLatchInput
): ListenerLatches {
  if (!input.authReady || !input.uid) {
    return createEmptyListenerLatches(null);
  }

  const base =
    prev.uid === input.uid ? prev : createEmptyListenerLatches(input.uid);

  const claimPending = Boolean(input.hasPendingWalletClaim);

  if (input.renderAdminShell && input.isAdmin) {
    const inStorefront = input.adminActiveView === 'storefront';
    return {
      ...base,
      uid: input.uid,
      merchantCatalog:
        base.merchantCatalog ||
        input.adminActiveView === 'order' ||
        input.adminActiveView === 'catalog',
      merchantOrders: true,
      walletCards:
        base.walletCards ||
        input.adminActiveView === 'ewallet' ||
        input.adminActiveView === 'order' ||
        claimPending,
      adminOpsCatalog: base.adminOpsCatalog || inStorefront,
      adminOpsDeposits:
        base.adminOpsDeposits || (inStorefront && input.adminOpsSubTab === 'deposits'),
      adminOpsOrders:
        base.adminOpsOrders || (inStorefront && input.adminOpsSubTab === 'orders'),
      adminOpsPromos:
        base.adminOpsPromos || (inStorefront && input.adminOpsSubTab === 'promos'),
      adminOpsClients:
        base.adminOpsClients || (inStorefront && input.adminOpsSubTab === 'clients'),
    };
  }

  // Client workspace (regular users or admin previewing Boutique Client)
  return {
    ...base,
    uid: input.uid,
    clientCore: true,
    clientWalletData: base.clientWalletData || input.clientActiveTab === 'wallet' || claimPending,
    clientOrdersData: base.clientOrdersData || input.clientActiveTab === 'orders',
    clientAccountData: base.clientAccountData || input.clientActiveTab === 'account',
    clientShopPlatforms: base.clientShopPlatforms || input.clientActiveTab === 'shop',
    walletCards: base.walletCards || input.clientActiveTab === 'wallet' || claimPending,
  };
}

export function mergeCatalogItems(
  existing: PublicCatalogItem[],
  incoming: PublicCatalogItem[]
): PublicCatalogItem[] {
  if (incoming.length === 0) return existing;
  const byId = new Map<string, PublicCatalogItem>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

/**
 * Progressive platform reconciliation: preserves all Firestore platform summaries
 * even when only a subset of catalog items (e.g., 16 Home items or 1 clicked platform)
 * has been fetched so far.
 */
export function mergePublicPlatformsProgressive(
  loadedCatalogItems: PublicCatalogItem[],
  firestorePlatforms: PublicPlatform[],
  deriveFn: (catalogItems: PublicCatalogItem[]) => PublicPlatform[]
): PublicPlatform[] {
  if (firestorePlatforms.length === 0) {
    return deriveFn(loadedCatalogItems);
  }

  const byKey = new Map<string, PublicPlatform>();
  for (const p of firestorePlatforms) {
    const key = buildPlatformBucketKey(p.category, p.familyId, p.brand);
    const normalized = p.id === key ? p : { ...p, id: key };
    const existing = byKey.get(key);
    if (!existing || normalized.productCount > existing.productCount) {
      byKey.set(key, {
        ...normalized,
        logoUrl: normalized.logoUrl || existing?.logoUrl || '',
      });
    } else if (!existing.logoUrl && normalized.logoUrl) {
      byKey.set(key, { ...existing, logoUrl: normalized.logoUrl });
    }
  }

  for (const derived of deriveFn(loadedCatalogItems)) {
    const existing = byKey.get(derived.id);
    if (!existing) {
      byKey.set(derived.id, derived);
    } else if (derived.productCount >= existing.productCount) {
      byKey.set(derived.id, {
        ...derived,
        logoUrl: derived.logoUrl || existing.logoUrl,
      });
    } else if (!existing.logoUrl && derived.logoUrl) {
      byKey.set(derived.id, { ...existing, logoUrl: derived.logoUrl });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => a.brand.localeCompare(b.brand));
}

export const HOME_SHOWCASE_LIMIT = 16;
export const PLATFORM_GRID_PAGE_SIZE = 24;
export const OFFER_LIST_PAGE_SIZE = 24;
export const ADMIN_TABLE_PAGE_SIZE = 50;
