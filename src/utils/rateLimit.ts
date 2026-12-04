/**
 * Limiteur de débit en mémoire (fenêtre glissante), sans dépendance externe.
 * Suffisant pour une instance unique (Cloud Run avec 1 instance) ; pour du
 * multi-instances, remplacer par un store partagé (Redis / Firestore).
 */
export interface RateLimiter {
  /** Retourne true si la requête est autorisée, false si la limite est dépassée. */
  consume(key: string, now?: number): boolean;
  /** Secondes à attendre avant de pouvoir réessayer. */
  retryAfterSeconds(key: string, now?: number): number;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, max } = options;
  const maxKeys = options.maxKeys ?? 10000;
  const hits = new Map<string, number[]>();

  function prune(list: number[], now: number): number[] {
    const cutoff = now - windowMs;
    let i = 0;
    while (i < list.length && list[i] <= cutoff) i++;
    return i === 0 ? list : list.slice(i);
  }

  return {
    consume(key: string, now: number = Date.now()): boolean {
      const list = prune(hits.get(key) ?? [], now);
      if (list.length >= max) {
        hits.set(key, list);
        return false;
      }
      list.push(now);
      hits.set(key, list);
      if (hits.size > maxKeys) {
        for (const [k, v] of hits) {
          if (prune(v, now).length === 0) hits.delete(k);
          if (hits.size <= maxKeys) break;
        }
      }
      return true;
    },
    retryAfterSeconds(key: string, now: number = Date.now()): number {
      const list = prune(hits.get(key) ?? [], now);
      if (list.length < max) return 0;
      return Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
    },
  };
}
