import { createHash, createHmac, randomUUID } from 'node:crypto';

export interface ParsedHexzApiKey {
  rawKey: string;
  keyId: string;
  secret: string | null;
  isSandbox: boolean;
  canSign: boolean;
}

/**
 * Parses a HEXZ Distribution API key (`hxd_live_<id>_<43-char secret>` or `hxd_test_<id>_<43-char secret>`).
 * Per HEXZ docs, the secret is always the final 43 characters and may contain `_` or `-`,
 * so we never split on the last `_`.
 */
export function parseHexzApiKey(rawKeyInput: string): ParsedHexzApiKey {
  const rawKey = rawKeyInput.trim();
  const isSandbox = rawKey.startsWith('hxd_test_');
  const match = rawKey.match(/^(hxd_(?:test|live)_[A-Za-z0-9]+)_([A-Za-z0-9_-]{43})$/);
  if (match) {
    return {
      rawKey,
      keyId: match[1],
      secret: match[2],
      isSandbox,
      canSign: true,
    };
  }

  // Fallback for non-standard key lengths: use Bearer auth without splitting
  const fallbackMatch = rawKey.match(/^(hxd_(?:test|live)_[A-Za-z0-9]+)_(.+)$/);
  return {
    rawKey,
    keyId: fallbackMatch ? fallbackMatch[1] : rawKey,
    secret: null,
    isSandbox,
    canSign: false,
  };
}

export interface BuildHexzSignedHeadersParams {
  keyId: string;
  secret: string;
  method: string;
  pathWithQuery: string;
  rawBody?: string;
  timestamp?: string;
  nonce?: string;
  idempotencyKey?: string;
}

/**
 * Computes HEXZ Distribution v1 HMAC-SHA256 authentication headers:
 * base = `${ts}\n${nonce}\n${METHOD}\n${pathWithQuery}\n${sha256Hex(rawBody)}`
 */
export function buildHexzSignedHeaders(
  params: BuildHexzSignedHeadersParams
): Record<string, string> {
  const method = params.method.toUpperCase();
  const rawBody = params.rawBody ?? '';
  const ts = params.timestamp ?? String(Math.floor(Date.now() / 1000));
  const nonce = params.nonce ?? randomUUID().replace(/-/g, '');
  const bodyHash = createHash('sha256').update(rawBody).digest('hex');
  const base = [ts, nonce, method, params.pathWithQuery, bodyHash].join('\n');
  const signature = createHmac('sha256', params.secret).update(base).digest('hex');

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Hexz-Key': params.keyId,
    'X-Hexz-Timestamp': ts,
    'X-Hexz-Nonce': nonce,
    'X-Hexz-Signature': signature,
  };

  if (rawBody.length > 0) {
    headers['Content-Type'] = 'application/json';
  }
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }

  return headers;
}

export function buildHexzAuthHeaders(params: {
  rawKey: string;
  method: string;
  pathWithQuery: string;
  rawBody?: string;
  idempotencyKey?: string;
  forceBearer?: boolean;
}): Record<string, string> {
  const parsed = parseHexzApiKey(params.rawKey);
  if (!params.forceBearer && parsed.canSign && parsed.secret) {
    return buildHexzSignedHeaders({
      keyId: parsed.keyId,
      secret: parsed.secret,
      method: params.method,
      pathWithQuery: params.pathWithQuery,
      rawBody: params.rawBody,
      idempotencyKey: params.idempotencyKey,
    });
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${parsed.rawKey}`,
  };
  if (params.rawBody && params.rawBody.length > 0) {
    headers['Content-Type'] = 'application/json';
  }
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }
  return headers;
}
