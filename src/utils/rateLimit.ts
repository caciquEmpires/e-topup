/** Fenêtre glissante en mémoire, limitée à une instance du serveur. */
export interface RateLimiter {
  consume(key: string, now?: number): boolean;
  retryAfterSeconds(key: string, now?: number): number;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, max, maxKeys = 10000 } = options;
  if (![windowMs, max, maxKeys].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('Limites de débit invalides.');
  }

  // Insertion order tracks the last accepted hit. Rejections never extend a window.
  const hits = new Map<string, number[]>();
  let clock = -Infinity;
  function check(key: string, now: number, consume: boolean): number {
    if (!Number.isFinite(now)) throw new RangeError('Horodatage invalide.');
    clock = Math.max(clock, now);
    const cutoff = clock - windowMs;
    const wait = (at: number) => Math.max(1, Math.ceil((at + windowMs - clock) / 1000));
    const list = hits.get(key) ?? [];
    while (list.length && list[0] <= cutoff) list.shift();
    if (list.length >= max) return wait(list[0]);

    // Never evict a live quota to admit a new key. The oldest key expires
    // when its last accepted hit leaves the window.
    if (!hits.has(key) && hits.size >= maxKeys) {
      const [oldest, times] = hits.entries().next().value!;
      const last = times[times.length - 1];
      if (last > cutoff) return wait(last);
      if (consume) hits.delete(oldest);
    }
    if (consume) {
      list.push(clock);
      hits.delete(key);
      hits.set(key, list);
    } else if (!list.length) {
      hits.delete(key);
    }
    return 0;
  }

  return {
    consume: (key, now = Date.now()) => check(key, now, true) === 0,
    retryAfterSeconds: (key, now = Date.now()) => check(key, now, false),
  };
}
