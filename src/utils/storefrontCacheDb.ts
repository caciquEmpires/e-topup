import type {
  AdminHexzItem,
  DepositMethod,
  PublicCatalogItem,
  PublicPlatform,
} from '../types/client';

export const STOREFRONT_IDB_NAME = 'etopup_storefront_cache_db';
export const STOREFRONT_IDB_VERSION = 1;
export const STOREFRONT_IDB_STORE = 'kv';
export const STOREFRONT_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours when version matches

export interface StorefrontCacheEntry {
  versionKey: string;
  depositMethodsVersionKey?: string;
  cachedAtMs: number;
  catalog: PublicCatalogItem[];
  platforms: PublicPlatform[];
  depositMethods: DepositMethod[];
}

export interface AdminHexzCacheEntry {
  versionKey: string;
  cachedAtMs: number;
  items: AdminHexzItem[];
}

export interface HomeShowcaseCacheEntry {
  versionKey: string;
  cachedAtMs: number;
  items: PublicCatalogItem[];
}

export interface PlatformsCacheEntry {
  versionKey: string;
  cachedAtMs: number;
  platforms: PublicPlatform[];
}

export interface DepositMethodsCacheEntry {
  versionKey: string;
  cachedAtMs: number;
  depositMethods: DepositMethod[];
}

export interface PlatformOffersCacheEntry {
  versionKey: string;
  cachedAtMs: number;
  platformKey: string;
  items: PublicCatalogItem[];
  hasMore?: boolean;
  lastDocId?: string | null;
  matchedBy?: 'brand' | 'family';
}

const STOREFRONT_KEY_PUB = 'storefront_pub_v3';
const STOREFRONT_KEY_ADM = 'storefront_adm_v3';
const ADMIN_HEXZ_KEY = 'admin_hexz_v1';
const HOME_SHOWCASE_KEY = 'storefront_home_v1';
const PLATFORMS_KEY_PUB = 'storefront_platforms_pub_v1';
const PLATFORMS_KEY_ADM = 'storefront_platforms_adm_v1';
const DEPOSIT_METHODS_KEY_PUB = 'storefront_dep_pub_v1';
const DEPOSIT_METHODS_KEY_ADM = 'storefront_dep_adm_v1';
const PLATFORM_OFFERS_PREFIX = 'plat_offers_v1_';

// In-memory mirror & Node fallback store (used when indexedDB is unavailable)
const memoryFallbackStore = new Map<string, unknown>();

export function getStorefrontIdbKey(isAdminMode: boolean): string {
  return isAdminMode ? STOREFRONT_KEY_ADM : STOREFRONT_KEY_PUB;
}

export function getPlatformOffersIdbKey(platformKey: string): string {
  return `${PLATFORM_OFFERS_PREFIX}${platformKey.slice(0, 120)}`;
}

export function isStorefrontCacheEntryFresh(
  entry:
    | {
        versionKey: string;
        cachedAtMs: number;
        catalog?: unknown[];
        items?: unknown[];
        platforms?: unknown[];
        depositMethods?: unknown[];
      }
    | null,
  expectedVersionKey: string,
  forceRefresh = false,
  nowMs = Date.now(),
  ttlMs = STOREFRONT_CACHE_TTL_MS
): boolean {
  if (forceRefresh || !entry) return false;
  const listLength = Array.isArray(entry.catalog)
    ? entry.catalog.length
    : Array.isArray(entry.items)
    ? entry.items.length
    : Array.isArray(entry.platforms)
    ? entry.platforms.length
    : Array.isArray(entry.depositMethods)
    ? entry.depositMethods.length
    : 0;
  if (listLength === 0) return false;
  if (entry.versionKey !== expectedVersionKey) return false;
  return nowMs - entry.cachedAtMs < ttlMs;
}

function openIdbDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(STOREFRONT_IDB_NAME, STOREFRONT_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STOREFRONT_IDB_STORE)) {
          db.createObjectStore(STOREFRONT_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  if (memoryFallbackStore.has(key)) {
    return memoryFallbackStore.get(key) as T;
  }
  const db = await openIdbDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STOREFRONT_IDB_STORE, 'readonly');
      const store = tx.objectStore(STOREFRONT_IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = (req.result as T | undefined) ?? null;
        if (val !== null) {
          memoryFallbackStore.set(key, val);
        }
        resolve(val);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  memoryFallbackStore.set(key, value);
  const db = await openIdbDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STOREFRONT_IDB_STORE, 'readwrite');
      const store = tx.objectStore(STOREFRONT_IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbClearAll(): Promise<void> {
  memoryFallbackStore.clear();
  const db = await openIdbDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STOREFRONT_IDB_STORE, 'readwrite');
      tx.objectStore(STOREFRONT_IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function cleanupLegacyStorefrontLocalStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem('etopup_storefront_cache_v2_pub');
    localStorage.removeItem('etopup_storefront_cache_v2_adm');
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function readStorefrontIdbCache(
  isAdminMode: boolean
): Promise<StorefrontCacheEntry | null> {
  const key = getStorefrontIdbKey(isAdminMode);
  const entry = await idbGet<StorefrontCacheEntry>(key);
  if (!entry || !Array.isArray(entry.catalog) || !Array.isArray(entry.platforms)) {
    return null;
  }
  return entry;
}

export async function writeStorefrontIdbCache(
  isAdminMode: boolean,
  entry: StorefrontCacheEntry
): Promise<void> {
  cleanupLegacyStorefrontLocalStorage();
  await idbSet(getStorefrontIdbKey(isAdminMode), entry);
}

export async function readAdminHexzIdbCache(): Promise<AdminHexzCacheEntry | null> {
  const entry = await idbGet<AdminHexzCacheEntry>(ADMIN_HEXZ_KEY);
  if (!entry || !Array.isArray(entry.items)) {
    return null;
  }
  return entry;
}

export async function writeAdminHexzIdbCache(entry: AdminHexzCacheEntry): Promise<void> {
  await idbSet(ADMIN_HEXZ_KEY, entry);
}

export async function readHomeShowcaseIdbCache(): Promise<HomeShowcaseCacheEntry | null> {
  const entry = await idbGet<HomeShowcaseCacheEntry>(HOME_SHOWCASE_KEY);
  if (!entry || !Array.isArray(entry.items)) return null;
  return entry;
}

export async function writeHomeShowcaseIdbCache(entry: HomeShowcaseCacheEntry): Promise<void> {
  cleanupLegacyStorefrontLocalStorage();
  await idbSet(HOME_SHOWCASE_KEY, entry);
}

export async function readPublicPlatformsIdbCache(
  isAdminMode: boolean
): Promise<PlatformsCacheEntry | null> {
  const key = isAdminMode ? PLATFORMS_KEY_ADM : PLATFORMS_KEY_PUB;
  const entry = await idbGet<PlatformsCacheEntry>(key);
  if (!entry || !Array.isArray(entry.platforms)) return null;
  return entry;
}

export async function writePublicPlatformsIdbCache(
  isAdminMode: boolean,
  entry: PlatformsCacheEntry
): Promise<void> {
  const key = isAdminMode ? PLATFORMS_KEY_ADM : PLATFORMS_KEY_PUB;
  await idbSet(key, entry);
}

export async function readDepositMethodsIdbCache(
  isAdminMode: boolean
): Promise<DepositMethodsCacheEntry | null> {
  const key = isAdminMode ? DEPOSIT_METHODS_KEY_ADM : DEPOSIT_METHODS_KEY_PUB;
  const entry = await idbGet<DepositMethodsCacheEntry>(key);
  if (!entry || !Array.isArray(entry.depositMethods)) return null;
  return entry;
}

export async function writeDepositMethodsIdbCache(
  isAdminMode: boolean,
  entry: DepositMethodsCacheEntry
): Promise<void> {
  const key = isAdminMode ? DEPOSIT_METHODS_KEY_ADM : DEPOSIT_METHODS_KEY_PUB;
  await idbSet(key, entry);
}

export async function readPlatformOffersIdbCache(
  platformKey: string
): Promise<PlatformOffersCacheEntry | null> {
  const entry = await idbGet<PlatformOffersCacheEntry>(getPlatformOffersIdbKey(platformKey));
  if (!entry || !Array.isArray(entry.items)) return null;
  return entry;
}

export async function writePlatformOffersIdbCache(entry: PlatformOffersCacheEntry): Promise<void> {
  await idbSet(getPlatformOffersIdbKey(entry.platformKey), entry);
}

export async function clearAllStorefrontIdbCaches(): Promise<void> {
  cleanupLegacyStorefrontLocalStorage();
  await idbClearAll();
}
