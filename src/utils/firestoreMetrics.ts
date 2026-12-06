export interface CollectionMetrics {
  reads: number;
  writes: number;
  deletes: number;
  cacheHits: number;
  cacheMisses: number;
  cacheSavedReads: number;
  errors: number;
}

export interface OperationMetrics {
  operation: string;
  collection: string;
  reads: number;
  writes: number;
  cacheHits: number;
  cacheMisses: number;
  cacheSavedReads: number;
  errors: number;
  lastAtIso: string;
}

export interface FirestoreMetricsSnapshot {
  dateKey: string;
  sessionReads: number;
  sessionWrites: number;
  sessionDeletes: number;
  sessionCacheHits: number;
  sessionCacheMisses: number;
  sessionCacheSavedReads: number;
  sessionErrors: number;
  sessionQuotaErrors: number;
  dailyReads: number;
  dailyWrites: number;
  dailyCacheSavedReads: number;
  activeListeners: string[];
  byCollection: Record<string, CollectionMetrics>;
  byOperation: Record<string, OperationMetrics>;
  lastUpdatedIso: string;
}

const DAILY_STORAGE_PREFIX = 'etopup_fs_metrics_v1_';
const activeListenersMap = new Map<string, number>();
const metricsSubscribers = new Set<(snapshot: FirestoreMetricsSnapshot) => void>();

function getTodayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function emptyCollectionMetrics(): CollectionMetrics {
  return {
    reads: 0,
    writes: 0,
    deletes: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cacheSavedReads: 0,
    errors: 0,
  };
}

interface DailyPersistedCounters {
  dailyReads: number;
  dailyWrites: number;
  dailyCacheSavedReads: number;
}

function loadDailyCounters(dateKey: string): DailyPersistedCounters {
  if (typeof localStorage === 'undefined') {
    return { dailyReads: 0, dailyWrites: 0, dailyCacheSavedReads: 0 };
  }
  try {
    const raw = localStorage.getItem(`${DAILY_STORAGE_PREFIX}${dateKey}`);
    if (!raw) return { dailyReads: 0, dailyWrites: 0, dailyCacheSavedReads: 0 };
    const parsed = JSON.parse(raw) as Partial<DailyPersistedCounters>;
    return {
      dailyReads: typeof parsed.dailyReads === 'number' ? parsed.dailyReads : 0,
      dailyWrites: typeof parsed.dailyWrites === 'number' ? parsed.dailyWrites : 0,
      dailyCacheSavedReads:
        typeof parsed.dailyCacheSavedReads === 'number' ? parsed.dailyCacheSavedReads : 0,
    };
  } catch {
    return { dailyReads: 0, dailyWrites: 0, dailyCacheSavedReads: 0 };
  }
}

function persistDailyCounters(dateKey: string, counters: DailyPersistedCounters): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${DAILY_STORAGE_PREFIX}${dateKey}`, JSON.stringify(counters));
  } catch {
    // Ignore storage quota errors
  }
}

function createInitialState(): FirestoreMetricsSnapshot {
  const dateKey = getTodayKey();
  const daily = loadDailyCounters(dateKey);
  return {
    dateKey,
    sessionReads: 0,
    sessionWrites: 0,
    sessionDeletes: 0,
    sessionCacheHits: 0,
    sessionCacheMisses: 0,
    sessionCacheSavedReads: 0,
    sessionErrors: 0,
    sessionQuotaErrors: 0,
    dailyReads: daily.dailyReads,
    dailyWrites: daily.dailyWrites,
    dailyCacheSavedReads: daily.dailyCacheSavedReads,
    activeListeners: Array.from(activeListenersMap.keys()),
    byCollection: {},
    byOperation: {},
    lastUpdatedIso: new Date().toISOString(),
  };
}

let state: FirestoreMetricsSnapshot = createInitialState();

function ensureDayRollover(): void {
  const today = getTodayKey();
  if (state.dateKey !== today) {
    state = createInitialState();
  }
}

function getOrCreateCollection(collectionName: string): CollectionMetrics {
  if (!state.byCollection[collectionName]) {
    state.byCollection[collectionName] = emptyCollectionMetrics();
  }
  return state.byCollection[collectionName];
}

function getOrCreateOperation(operation: string, collectionName: string): OperationMetrics {
  const key = `${operation}::${collectionName}`;
  if (!state.byOperation[key]) {
    state.byOperation[key] = {
      operation,
      collection: collectionName,
      reads: 0,
      writes: 0,
      cacheHits: 0,
      cacheMisses: 0,
      cacheSavedReads: 0,
      errors: 0,
      lastAtIso: new Date().toISOString(),
    };
  }
  return state.byOperation[key];
}

function syncGlobalDebugHandle(): void {
  const snap = getFirestoreMetricsSnapshot();
  if (typeof globalThis !== 'undefined') {
    (globalThis as Record<string, unknown>).__etopupFirestoreMetrics = snap;
  }
  for (const subscriber of metricsSubscribers) {
    try {
      subscriber(snap);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function recordFirestoreRead(
  collectionName: string,
  count = 1,
  operation = 'query'
): void {
  const safeCount = Math.max(0, Math.round(count));
  ensureDayRollover();
  state.sessionReads += safeCount;
  state.dailyReads += safeCount;
  const col = getOrCreateCollection(collectionName);
  col.reads += safeCount;
  const op = getOrCreateOperation(operation, collectionName);
  op.reads += safeCount;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  persistDailyCounters(state.dateKey, {
    dailyReads: state.dailyReads,
    dailyWrites: state.dailyWrites,
    dailyCacheSavedReads: state.dailyCacheSavedReads,
  });
  syncGlobalDebugHandle();
}

export function recordFirestoreWrite(
  collectionName: string,
  count = 1,
  operation = 'write'
): void {
  const safeCount = Math.max(0, Math.round(count));
  ensureDayRollover();
  state.sessionWrites += safeCount;
  state.dailyWrites += safeCount;
  const col = getOrCreateCollection(collectionName);
  col.writes += safeCount;
  const op = getOrCreateOperation(operation, collectionName);
  op.writes += safeCount;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  persistDailyCounters(state.dateKey, {
    dailyReads: state.dailyReads,
    dailyWrites: state.dailyWrites,
    dailyCacheSavedReads: state.dailyCacheSavedReads,
  });
  syncGlobalDebugHandle();
}

export function recordFirestoreDelete(
  collectionName: string,
  count = 1,
  operation = 'delete'
): void {
  const safeCount = Math.max(0, Math.round(count));
  ensureDayRollover();
  state.sessionDeletes += safeCount;
  state.dailyWrites += safeCount;
  const col = getOrCreateCollection(collectionName);
  col.deletes += safeCount;
  const op = getOrCreateOperation(operation, collectionName);
  op.writes += safeCount;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  persistDailyCounters(state.dateKey, {
    dailyReads: state.dailyReads,
    dailyWrites: state.dailyWrites,
    dailyCacheSavedReads: state.dailyCacheSavedReads,
  });
  syncGlobalDebugHandle();
}

export function recordFirestoreCacheHit(
  collectionName: string,
  savedReadsCount = 0,
  operation = 'cache_hit'
): void {
  const safeSaved = Math.max(0, Math.round(savedReadsCount));
  ensureDayRollover();
  state.sessionCacheHits += 1;
  state.sessionCacheSavedReads += safeSaved;
  state.dailyCacheSavedReads += safeSaved;
  const col = getOrCreateCollection(collectionName);
  col.cacheHits += 1;
  col.cacheSavedReads += safeSaved;
  const op = getOrCreateOperation(operation, collectionName);
  op.cacheHits += 1;
  op.cacheSavedReads += safeSaved;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  persistDailyCounters(state.dateKey, {
    dailyReads: state.dailyReads,
    dailyWrites: state.dailyWrites,
    dailyCacheSavedReads: state.dailyCacheSavedReads,
  });
  syncGlobalDebugHandle();
}

export function recordFirestoreCacheMiss(
  collectionName: string,
  operation = 'cache_miss'
): void {
  ensureDayRollover();
  state.sessionCacheMisses += 1;
  const col = getOrCreateCollection(collectionName);
  col.cacheMisses += 1;
  const op = getOrCreateOperation(operation, collectionName);
  op.cacheMisses += 1;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  syncGlobalDebugHandle();
}

export function recordFirestoreError(
  collectionName: string,
  isQuota = false,
  operation = 'error'
): void {
  ensureDayRollover();
  state.sessionErrors += 1;
  if (isQuota) state.sessionQuotaErrors += 1;
  const col = getOrCreateCollection(collectionName);
  col.errors += 1;
  const op = getOrCreateOperation(operation, collectionName);
  op.errors += 1;
  op.lastAtIso = new Date().toISOString();
  state.lastUpdatedIso = op.lastAtIso;
  syncGlobalDebugHandle();
}

export function registerActiveFirestoreListener(name: string): () => void {
  const prev = activeListenersMap.get(name) ?? 0;
  activeListenersMap.set(name, prev + 1);
  syncGlobalDebugHandle();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const cur = activeListenersMap.get(name) ?? 0;
    if (cur <= 1) {
      activeListenersMap.delete(name);
    } else {
      activeListenersMap.set(name, cur - 1);
    }
    syncGlobalDebugHandle();
  };
}

export function subscribeFirestoreMetrics(
  listener: (snapshot: FirestoreMetricsSnapshot) => void
): () => void {
  metricsSubscribers.add(listener);
  listener(getFirestoreMetricsSnapshot());
  return () => {
    metricsSubscribers.delete(listener);
  };
}

export function getFirestoreMetricsSnapshot(): FirestoreMetricsSnapshot {
  ensureDayRollover();
  return {
    ...state,
    activeListeners: Array.from(activeListenersMap.entries()).flatMap(([name, count]) =>
      count > 1 ? Array.from({ length: count }, () => name) : [name]
    ),
    byCollection: Object.fromEntries(
      Object.entries(state.byCollection).map(([k, v]) => [k, { ...v }])
    ),
    byOperation: Object.fromEntries(
      Object.entries(state.byOperation).map(([k, v]) => [k, { ...v }])
    ),
  };
}

export function resetFirestoreMetrics(clearDaily = false): void {
  const dateKey = getTodayKey();
  if (clearDaily && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(`${DAILY_STORAGE_PREFIX}${dateKey}`);
    } catch {
      // Ignore storage errors
    }
  }
  state = createInitialState();
  syncGlobalDebugHandle();
}
