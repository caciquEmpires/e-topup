import type { User } from 'firebase/auth';
import type {
  HexzCatalogProduct,
  HexzCreateOrderRequest,
  HexzLikesOptions,
  HexzLikesOrder,
  HexzOrderDetail,
  HexzPlatformSummary,
  HexzPlayerValidationResult,
  HexzStatusPayload,
} from './hexzApi';

async function getAdminAuthHeaders(user: User | null): Promise<Record<string, string>> {
  if (!user) {
    throw new Error('Connectez-vous avec votre compte Google marchand pour utiliser l’API HEXZ.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };
}

async function parseHexzProxyResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      (json && typeof json.error === 'string' && json.error) ||
      `Erreur serveur (${res.status}).`;
    throw new Error(errMsg);
  }

  if (!json) {
    throw new Error('Réponse serveur HEXZ invalide.');
  }
  return json as T;
}

export async function fetchHexzStatus(user: User | null): Promise<HexzStatusPayload> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch('/api/hexz/status', { headers });
  return parseHexzProxyResponse<HexzStatusPayload>(res);
}

export interface HexzCatalogFetchResponse {
  sandbox: boolean;
  items: HexzCatalogProduct[];
  platforms: HexzPlatformSummary[];
  total: number;
  reportedTotal: number | null;
  pagesFetched: number;
  truncated: boolean;
  syncedAtIso: string;
}

export async function fetchHexzCatalog(
  user: User | null,
  params?: {
    section?: string;
    region?: string;
    family?: string;
    q?: string;
    outOfStock?: 'show' | 'hide';
    refresh?: boolean;
  }
): Promise<HexzCatalogFetchResponse> {
  const headers = await getAdminAuthHeaders(user);
  const qs = new URLSearchParams();
  if (params?.section && params.section !== 'all') qs.set('section', params.section);
  if (params?.region) qs.set('region', params.region);
  if (params?.family) qs.set('family', params.family);
  if (params?.q) qs.set('q', params.q);
  if (params?.outOfStock) qs.set('out_of_stock', params.outOfStock);
  if (params?.refresh) qs.set('refresh', '1');

  const queryStr = qs.toString();
  const res = await fetch(`/api/hexz/catalog${queryStr ? `?${queryStr}` : ''}`, {
    headers,
  });
  return parseHexzProxyResponse<HexzCatalogFetchResponse>(res);
}

export async function validateHexzPlayer(
  user: User | null,
  payload: { productId: string; targetPayload: Record<string, string> }
): Promise<{ sandbox: boolean; validation: HexzPlayerValidationResult }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch('/api/hexz/player/validate', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseHexzProxyResponse<{
    sandbox: boolean;
    validation: HexzPlayerValidationResult;
  }>(res);
}

export async function fetchHexzOrders(
  user: User | null,
  limit = 20
): Promise<{ sandbox: boolean; orders: HexzOrderDetail[] }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(`/api/hexz/orders?limit=${encodeURIComponent(String(limit))}`, {
    headers,
  });
  return parseHexzProxyResponse<{ sandbox: boolean; orders: HexzOrderDetail[] }>(res);
}

export async function fetchHexzOrderDetail(
  user: User | null,
  orderIdOrRef: string
): Promise<HexzOrderDetail> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(`/api/hexz/orders/${encodeURIComponent(orderIdOrRef.trim())}`, {
    headers,
  });
  const data = await parseHexzProxyResponse<{ order: HexzOrderDetail }>(res);
  if (!data.order) {
    throw new Error('Détails commande HEXZ introuvables.');
  }
  return data.order;
}

export async function createHexzOrder(
  user: User | null,
  payload: HexzCreateOrderRequest
): Promise<HexzOrderDetail> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch('/api/hexz/orders', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await parseHexzProxyResponse<{ order: HexzOrderDetail }>(res);
  if (!data.order) {
    throw new Error('Commande créée sans détail retourné par HEXZ.');
  }
  return data.order;
}

export async function retryHexzOrder(
  user: User | null,
  orderIdOrRef: string
): Promise<{
  order: HexzOrderDetail | null;
  retriedLines: number | null;
  waitingForStock: boolean;
}> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(
    `/api/hexz/orders/${encodeURIComponent(orderIdOrRef.trim())}/retry`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }
  );
  return parseHexzProxyResponse<{
    order: HexzOrderDetail | null;
    retriedLines: number | null;
    waitingForStock: boolean;
  }>(res);
}

export async function fetchHexzLikesOptions(
  user: User | null
): Promise<{ sandbox: boolean; options: HexzLikesOptions }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch('/api/hexz/likes/options', { headers });
  return parseHexzProxyResponse<{ sandbox: boolean; options: HexzLikesOptions }>(res);
}

export async function fetchHexzLikesOrders(
  user: User | null,
  limit = 20
): Promise<{ sandbox: boolean; orders: HexzLikesOrder[] }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(`/api/hexz/likes?limit=${encodeURIComponent(String(limit))}`, {
    headers,
  });
  return parseHexzProxyResponse<{ sandbox: boolean; orders: HexzLikesOrder[] }>(res);
}

export async function fetchHexzLikesDetail(
  user: User | null,
  likesIdOrRef: string
): Promise<{ sandbox: boolean; likesOrder: HexzLikesOrder }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(
    `/api/hexz/likes/${encodeURIComponent(likesIdOrRef.trim())}`,
    { headers }
  );
  return parseHexzProxyResponse<{ sandbox: boolean; likesOrder: HexzLikesOrder }>(res);
}

export async function createHexzLikesOrder(
  user: User | null,
  payload: {
    playerId: string;
    region: string;
    quantity: number;
    idempotencyKey: string;
    note?: string;
  }
): Promise<{ sandbox: boolean; likesOrder: HexzLikesOrder }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch('/api/hexz/likes', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await parseHexzProxyResponse<{
    sandbox: boolean;
    likesOrder: HexzLikesOrder;
  }>(res);
  if (!data.likesOrder) {
    throw new Error('Commande Likes créée sans détail retourné par HEXZ.');
  }
  return data;
}

export async function cancelHexzLikesOrder(
  user: User | null,
  likesIdOrRef: string
): Promise<{ sandbox: boolean; likesOrder: HexzLikesOrder }> {
  const headers = await getAdminAuthHeaders(user);
  const res = await fetch(
    `/api/hexz/likes/${encodeURIComponent(likesIdOrRef.trim())}/cancel`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
    }
  );
  return parseHexzProxyResponse<{ sandbox: boolean; likesOrder: HexzLikesOrder }>(res);
}
