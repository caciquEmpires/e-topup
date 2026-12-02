export interface HedgedScanOptions {
  hedgeAfterMs?: number;
  totalTimeoutMs?: number;
}

export interface ClassifiedScanFailure {
  status: number;
  userMessage: string;
  isExpectedUpstream: boolean;
  reason: string;
}

export function isRetryableUpstreamError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|TIMEOUT|AbortError|DEADLINE_EXCEEDED|fetch failed/i.test(
    msg
  );
}

export function classifyScanFailure(err: unknown): ClassifiedScanFailure {
  const rawMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const isAuth = /API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(rawMsg);
  const isQuota = /429|RESOURCE_EXHAUSTED/i.test(rawMsg);
  const isBusy =
    /503|UNAVAILABLE|high demand|overloaded|TIMEOUT|AbortError|DEADLINE_EXCEEDED|fetch failed/i.test(
      rawMsg
    );

  if (isAuth) {
    return {
      status: 503,
      userMessage:
        "Clé API Gemini invalide ou autorisation manquante. Vérifiez votre panneau Settings > Secrets.",
      isExpectedUpstream: true,
      reason: rawMsg,
    };
  }

  if (isBusy) {
    return {
      status: 503,
      userMessage:
        "Le service d'analyse visuelle est momentanément très sollicité. Patientez quelques secondes puis réessayez.",
      isExpectedUpstream: true,
      reason: rawMsg,
    };
  }

  if (isQuota) {
    return {
      status: 429,
      userMessage: "Quota d'analyse temporairement atteint. Réessayez dans un instant.",
      isExpectedUpstream: true,
      reason: rawMsg,
    };
  }

  return {
    status: 500,
    userMessage: "Impossible d'analyser la capture d'écran fournisseur.",
    isExpectedUpstream: false,
    reason: rawMsg,
  };
}

export function runHedgedModelCall(
  primaryFn: (signal: AbortSignal) => Promise<string | undefined>,
  fallbackFn: (signal: AbortSignal) => Promise<string | undefined>,
  options: HedgedScanOptions = {}
): Promise<string> {
  const hedgeAfterMs = options.hedgeAfterMs ?? 6500;
  const totalTimeoutMs = options.totalTimeoutMs ?? 22000;

  return new Promise<string>((resolve, reject) => {
    const primaryCtrl = new AbortController();
    const fallbackCtrl = new AbortController();

    let settled = false;
    let primaryDone = false;
    let fallbackStarted = false;
    let fallbackDone = false;
    let lastError: unknown = null;
    let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
    let totalTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (hedgeTimer) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }
      if (totalTimer) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
    };

    const finishSuccess = (text: string, winner: 'primary' | 'fallback') => {
      if (settled) return;
      settled = true;
      cleanup();
      if (winner === 'primary') {
        fallbackCtrl.abort();
      } else {
        primaryCtrl.abort();
      }
      resolve(text);
    };

    const maybeFailAll = () => {
      if (settled) return;
      if (primaryDone && fallbackStarted && fallbackDone) {
        settled = true;
        cleanup();
        reject(lastError ?? new Error('UPSTREAM_MODEL_UNAVAILABLE'));
      }
    };

    const startFallback = () => {
      if (settled || fallbackStarted) return;
      fallbackStarted = true;
      if (hedgeTimer) {
        clearTimeout(hedgeTimer);
        hedgeTimer = null;
      }

      Promise.resolve()
        .then(() => fallbackFn(fallbackCtrl.signal))
        .then((txt) => {
          fallbackDone = true;
          if (settled) return;
          if (txt && txt.trim()) {
            finishSuccess(txt, 'fallback');
          } else {
            lastError = new Error('EMPTY_FALLBACK_RESPONSE');
            maybeFailAll();
          }
        })
        .catch((err) => {
          fallbackDone = true;
          if (settled) return;
          lastError = err;
          maybeFailAll();
        });
    };

    totalTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      primaryCtrl.abort();
      fallbackCtrl.abort();
      reject(new Error('UPSTREAM_MODEL_TIMEOUT'));
    }, totalTimeoutMs);

    hedgeTimer = setTimeout(startFallback, hedgeAfterMs);

    Promise.resolve()
      .then(() => primaryFn(primaryCtrl.signal))
      .then((txt) => {
        primaryDone = true;
        if (settled) return;
        if (txt && txt.trim()) {
          finishSuccess(txt, 'primary');
        } else {
          lastError = new Error('EMPTY_PRIMARY_RESPONSE');
          if (!fallbackStarted) {
            startFallback();
          }
          maybeFailAll();
        }
      })
      .catch((err) => {
        primaryDone = true;
        if (settled) return;
        lastError = err;
        if (isRetryableUpstreamError(err)) {
          if (!fallbackStarted) {
            startFallback();
          }
        } else if (!fallbackStarted) {
          fallbackStarted = true;
          fallbackDone = true;
        }
        maybeFailAll();
      });
  });
}
