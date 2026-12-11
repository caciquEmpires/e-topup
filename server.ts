import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { AUTHORIZED_ADMIN_EMAILS } from './src/utils/accessControl.ts';
import {
  groupHexzCatalogByPlatform,
  normalizeHexzCatalogItems,
  normalizeHexzLikesOptions,
  normalizeHexzLikesOrder,
  normalizeHexzOrder,
  normalizeHexzPlayerValidation,
  validateHexzCreateLikesInput,
  validateHexzCreateOrderInput,
  validateHexzPlayerInput,
  type HexzCatalogProduct,
  type HexzLikesOrder,
  type HexzOrderDetail,
  type HexzPlatformSummary,
} from './src/utils/hexzApi.ts';
import { buildHexzAuthHeaders, parseHexzApiKey } from './src/utils/hexzServerCrypto.ts';
import { classifyScanFailure, runHedgedModelCall } from './src/utils/scanResilience.ts';
import { createRateLimiter } from './src/utils/rateLimit.ts';
import { buildHexzOrderNote, isHexzOrderBoundTo } from './src/utils/hexzBinding.ts';
import { detectImageMime, estimateBase64Bytes, MAX_SCAN_IMAGE_BYTES } from './src/utils/imageGuard.ts';
import {
  buildFirestorePatchCommitBody,
  decodeFirestoreFields,
} from './src/utils/firestoreRest.ts';
import { resolveStripeKeysFromEnv } from './src/utils/stripeTopup.ts';
import { FirestoreAdminStripeStore } from './src/server/firestoreAdminStripeStore.ts';
import { StarterTierFirestoreStripeStore } from './src/server/stripeRestStore.ts';
import { createStripeApiRouter, createStripeWebhookHandler } from './src/server/stripeRouter.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const HEXZ_BASE_URL = 'https://distribution.hexzrecargas.com';

function loadFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') {
      return null;
    }
    return {
      projectId: raw.projectId,
      firestoreDatabaseId: raw.firestoreDatabaseId || '(default)',
    };
  } catch {
    return null;
  }
}

const firebaseConfigMeta = loadFirebaseConfig();
const firebaseProjectId = firebaseConfigMeta?.projectId ?? null;
const firebaseDatabaseId = firebaseConfigMeta?.firestoreDatabaseId ?? '(default)';
const firebaseAdminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

interface AuthenticatedAdminRequest extends Request {
  adminEmail?: string;
  adminUid?: string;
  adminToken?: string;
}

interface AuthenticatedUserRequest extends Request {
  userEmail?: string;
  userUid?: string;
  userName?: string;
  userToken?: string;
}

async function requireVerifiedAdmin(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!firebaseAdminApp) {
    res.status(503).json({
      error: 'Configuration Firebase serveur indisponible.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentification requise pour accéder à l’API fournisseur HEXZ.',
    });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({
      error: 'Jeton d’authentification manquant.',
    });
    return;
  }

  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (
      decoded.email_verified !== true ||
      !email ||
      !(AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(email)
    ) {
      res.status(403).json({
        error: 'Accès strictement réservé au compte marchand vérifié E-TOPUP.',
      });
      return;
    }
    req.adminEmail = email;
    req.adminUid = decoded.uid;
    req.adminToken = idToken;
    next();
  } catch {
    res.status(401).json({
      error: 'Session expirée ou jeton invalide. Reconnectez-vous avec Google.',
    });
  }
}

async function requireVerifiedUser(
  req: AuthenticatedUserRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!firebaseAdminApp) {
    res.status(503).json({
      error: 'Configuration Firebase serveur indisponible.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Authentification requise.',
    });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({
      error: 'Jeton d’authentification manquant.',
    });
    return;
  }

  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (decoded.email_verified !== true || !email) {
      res.status(403).json({
        error: 'Un compte Google avec adresse e-mail vérifiée est requis.',
      });
      return;
    }
    req.userEmail = email;
    req.userUid = decoded.uid;
    req.userName = typeof decoded.name === 'string' ? decoded.name.trim() : undefined;
    req.userToken = idToken;
    next();
  } catch {
    res.status(401).json({
      error: 'Session expirée ou jeton invalide. Reconnectez-vous avec Google.',
    });
  }
}

async function readFirestoreDocAsUser(
  userToken: string,
  collection: string,
  docId: string
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  if (!firebaseProjectId) {
    return { ok: false, status: 503, data: null };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(
    firebaseDatabaseId
  )}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${userToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  return {
    ok: true,
    status: 200,
    data: decodeFirestoreFields(json.fields ?? {}),
  };
}

async function patchFirestoreDocAsUser(
  userToken: string,
  collection: string,
  docId: string,
  patchFields: Record<string, unknown>
): Promise<boolean> {
  if (!firebaseProjectId) return false;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(firebaseDatabaseId)}/documents:commit`;
  const body = buildFirestorePatchCommitBody({
    projectId: firebaseProjectId,
    databaseId: firebaseDatabaseId,
    collection,
    docId,
    patchFields,
    serverTimestampField: 'updatedAt',
  });
  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${userToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  return res.ok;
}

function mapHexzUpstreamError(status: number, payload: Record<string, unknown> | null): string {
  const errObj =
    payload && payload.error && typeof payload.error === 'object'
      ? (payload.error as Record<string, unknown>)
      : payload;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const requestId = typeof errObj?.request_id === 'string' ? errObj.request_id : '';
  const refSuffix = requestId ? ` (Réf: ${requestId})` : '';

  switch (code) {
    case 'invalid_api_key':
      return `Clé API HEXZ invalide ou révoquée. Vérifiez HEXZ_API_KEY dans Settings > Secrets.${refSuffix}`;
    case 'insufficient_scope':
      return `Permission insuffisante sur cette clé API HEXZ. Activez le scope requis dans votre portail HEXZ.${refSuffix}`;
    case 'ip_not_allowed':
      return `L’adresse IP du serveur n’est pas autorisée dans la liste blanche de cette clé HEXZ.${refSuffix}`;
    case 'insufficient_balance':
      return `Solde HEXZ insuffisant pour passer cette commande.${refSuffix}`;
    case 'out_of_stock':
    case 'insufficient_stock':
      return `Produit HEXZ temporairement en rupture de stock.${refSuffix}`;
    case 'idempotency_key_reused':
      return `Clé d’idempotence déjà utilisée pour un autre achat. Relancez une nouvelle commande.${refSuffix}`;
    case 'rate_limited':
    case 'ip_temporarily_blocked':
      return `Limite de requêtes HEXZ atteinte. Patientez quelques secondes avant de réessayer.${refSuffix}`;
    case 'not_found':
    case 'route_not_found':
      return `Commande ou ressource introuvable chez HEXZ Distribution.${refSuffix}`;
    case 'invalid_request':
    case 'invalid_json': {
      const esMsg =
        typeof errObj?.message_es === 'string' && errObj.message_es.trim()
          ? ` : ${errObj.message_es.trim()}`
          : '';
      return `Requête refusée par HEXZ${esMsg}${refSuffix}`;
    }
    default: {
      const esMsg =
        typeof errObj?.message_es === 'string' && errObj.message_es.trim()
          ? errObj.message_es.trim()
          : typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.message.trim()
          : `Erreur fournisseur HEXZ (HTTP ${status})`;
      return `${esMsg}${refSuffix}`;
    }
  }
}

interface HexzUpstreamResult {
  ok: boolean;
  status: number;
  sandbox: boolean;
  data: Record<string, unknown> | null;
  errorCode?: string;
  errorMessage?: string;
}

async function callHexzApi(
  method: 'GET' | 'POST',
  pathWithQuery: string,
  body?: unknown,
  idempotencyKey?: string
): Promise<HexzUpstreamResult> {
  const rawKey = process.env.HEXZ_API_KEY?.trim() ?? '';
  if (!rawKey) {
    return {
      ok: false,
      status: 503,
      sandbox: false,
      data: null,
      errorCode: 'not_configured',
      errorMessage:
        'Clé API HEXZ non configurée côté serveur. Ajoutez HEXZ_API_KEY dans Settings > Secrets.',
    };
  }

  const parsedKey = parseHexzApiKey(rawKey);
  const rawBody = body !== undefined ? JSON.stringify(body) : '';
  const headers = buildHexzAuthHeaders({
    rawKey,
    method,
    pathWithQuery,
    rawBody,
    idempotencyKey,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const upstream = await fetch(`${HEXZ_BASE_URL}${pathWithQuery}`, {
      method,
      headers,
      body: rawBody || undefined,
      signal: controller.signal,
    });

    const isSandbox =
      upstream.headers.get('x-sandbox')?.toLowerCase() === 'true' || parsedKey.isSandbox;

    const text = await upstream.text();
    let json: Record<string, unknown> | null = null;
    if (text) {
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        json = null;
      }
    }

    if (!upstream.ok) {
      const errObj =
        json && json.error && typeof json.error === 'object'
          ? (json.error as Record<string, unknown>)
          : json;
      return {
        ok: false,
        status: upstream.status,
        sandbox: isSandbox,
        data: json,
        errorCode: typeof errObj?.code === 'string' ? errObj.code : undefined,
        errorMessage: mapHexzUpstreamError(upstream.status, json),
      };
    }

    return {
      ok: true,
      status: upstream.status,
      sandbox: Boolean(json?.sandbox ?? isSandbox),
      data: json,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      sandbox: parsedKey.isSandbox,
      data: null,
      errorCode: isAbort ? 'upstream_timeout' : 'upstream_network_error',
      errorMessage: isAbort
        ? 'Délai dépassé lors de la communication avec HEXZ Distribution.'
        : 'Impossible de joindre le serveur HEXZ Distribution.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchHexzOrderWithCodes(orderIdOrRef: string): Promise<{
  ok: boolean;
  status: number;
  order: HexzOrderDetail | null;
  errorMessage?: string;
}> {
  const safeEncoded = encodeURIComponent(orderIdOrRef);
  const orderRes = await callHexzApi('GET', `/api/v1/orders/${safeEncoded}`);
  if (!orderRes.ok || !orderRes.data) {
    return {
      ok: false,
      status: orderRes.status,
      order: null,
      errorMessage: orderRes.errorMessage || 'Commande HEXZ introuvable.',
    };
  }

  const baseOrder = normalizeHexzOrder(orderRes.data);
  if (!baseOrder) {
    return {
      ok: false,
      status: 502,
      order: null,
      errorMessage: 'Réponse commande HEXZ inattendue.',
    };
  }

  const hasDeliveredItems =
    baseOrder.items.some((item) => item.deliveredCount > 0) ||
    baseOrder.status === 'completed' ||
    baseOrder.status === 'partially_completed';

  if (!hasDeliveredItems) {
    return { ok: true, status: 200, order: baseOrder };
  }

  const codesRes = await callHexzApi('GET', `/api/v1/orders/${safeEncoded}/codes`);
  if (codesRes.ok && codesRes.data) {
    const enriched = normalizeHexzOrder(orderRes.data, codesRes.data, false);
    return { ok: true, status: 200, order: enriched ?? baseOrder };
  }

  const codesPermissionMissing = codesRes.errorCode === 'insufficient_scope';
  const fallbackOrder = normalizeHexzOrder(
    orderRes.data,
    undefined,
    codesPermissionMissing
  );
  return { ok: true, status: 200, order: fallbackOrder ?? baseOrder };
}

const SCAN_SYSTEM_INSTRUCTION = `Assistant OCR strict pour captures d'écran de fournisseurs de cartes cadeaux numériques (HEXZ Distribution, Reloadly, Bitrefill, etc.).
RÈGLES :
- Extrais uniquement les champs clairement visibles sur l'image ; retourne null si absent, coupé ou illisible.
- N'invente jamais de code, prix, référence, quantité ou région.
- Convertis les prix à virgule (ex: "4,8640 US$") en nombre décimal (4.864).
- Conserve le libellé/code pays visible pour la région (ex: "US (Estados Unidos)").
- Extrais le code/PIN visible dans Códigos/PIN dans "giftCardCode", sinon null.
- Extrais toute notice ou avertissement client visible sur la capture (ex: dans le bandeau jaune/orange sous Códigos tel que "Cualquier persona con el código puede canjearlo. Esta consulta queda registrada.") exactement tel quel dans "supplierNotice", sinon null.
- Liste les champs ambigus dans "uncertainFields" et rédige "confidenceNotes" en français (1-2 phrases).`;

function sanitizeScanResponse(raw: Record<string, unknown>) {
  const cleanStr = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const t = v.trim();
    return t.length > 0 ? t : null;
  };
  const cleanNum = (v: unknown): number | null => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === 'string') {
      const normalized = v.trim().replace(',', '.');
      if (!normalized) return null;
      const n = Number(normalized);
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    return null;
  };

  const labels: Array<[string, string]> = [
    ['brand', 'Marque'],
    ['productName', 'Nom du produit'],
    ['faceValue', 'Valeur faciale'],
    ['currency', 'Devise'],
    ['region', 'Région'],
    ['quantity', 'Quantité'],
    ['giftCardCode', 'Code / PIN carte cadeau'],
    ['supplierPurchasePrice', "Prix d'achat fournisseur"],
    ['supplierOrderRef', 'Référence commande fournisseur'],
    ['supplierOrderDate', 'Date de commande fournisseur'],
    ['supplierOrderStatus', 'Statut commande fournisseur'],
  ];

  const quantityRaw = cleanNum(raw.quantity);
  const result = {
    brand: cleanStr(raw.brand),
    productName: cleanStr(raw.productName),
    faceValue: cleanNum(raw.faceValue),
    currency: cleanStr(raw.currency),
    region: cleanStr(raw.region),
    quantity: quantityRaw !== null && quantityRaw >= 1 ? Math.round(quantityRaw) : null,
    giftCardCode: cleanStr(raw.giftCardCode),
    supplierPurchasePrice: cleanNum(raw.supplierPurchasePrice),
    supplierOrderRef: cleanStr(raw.supplierOrderRef),
    supplierOrderDate: cleanStr(raw.supplierOrderDate),
    supplierOrderStatus: cleanStr(raw.supplierOrderStatus),
    supplierNotice: cleanStr(raw.supplierNotice),
    uncertainFields: Array.isArray(raw.uncertainFields)
      ? raw.uncertainFields.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    missingFields: [] as string[],
    confidenceNotes: cleanStr(raw.confidenceNotes) ?? '',
  };

  for (const [key, label] of labels) {
    if ((result as Record<string, unknown>)[key] === null) {
      result.missingFields.push(label);
    }
  }

  return result;
}

const SCAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    brand: { type: Type.STRING, nullable: true },
    productName: { type: Type.STRING, nullable: true },
    faceValue: { type: Type.NUMBER, nullable: true },
    currency: { type: Type.STRING, nullable: true },
    region: { type: Type.STRING, nullable: true },
    quantity: { type: Type.INTEGER, nullable: true },
    giftCardCode: { type: Type.STRING, nullable: true },
    supplierPurchasePrice: { type: Type.NUMBER, nullable: true },
    supplierOrderRef: { type: Type.STRING, nullable: true },
    supplierOrderDate: { type: Type.STRING, nullable: true },
    supplierOrderStatus: { type: Type.STRING, nullable: true },
    supplierNotice: { type: Type.STRING, nullable: true },
    uncertainFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    confidenceNotes: { type: Type.STRING },
  },
  required: ['uncertainFields', 'confidenceNotes'],
};

// Limites anti-abus (coût Gemini) : par utilisateur vérifié.
const scanMinuteLimiter = createRateLimiter({ windowMs: 60_000, max: 4 });
const scanDayLimiter = createRateLimiter({ windowMs: 24 * 60 * 60_000, max: 150 });

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // Cloud Run / AI Studio se trouve derrière un proxy : IP et protocole corrects.
  app.set('trust proxy', 1);

  // En-têtes de sécurité (sans CSP/frame-ancestors : l'aperçu AI Studio est un iframe).
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Évite de fuiter les URL contenant ?wallet_claim=... vers des sites tiers.
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  const stripeStore = firebaseAdminApp
    ? new FirestoreAdminStripeStore(firebaseAdminApp, firebaseDatabaseId)
    : null;
  const stripeRestStore = firebaseProjectId
    ? new StarterTierFirestoreStripeStore(firebaseProjectId, firebaseDatabaseId)
    : null;

  // Webhook Stripe DOIT être monté AVANT express.json() pour conserver le Buffer brut
  // Manual reconciliation only. IAM availability alone must never enable legacy credits.
  const webhookReconciled = false;
  if (stripeStore && webhookReconciled) {
    app.post(
      '/api/stripe/webhook',
      express.raw({ type: 'application/json' }),
      createStripeWebhookHandler({ store: stripeStore })
    );
  } else {
    app.post('/api/stripe/webhook', (_req: Request, res: Response) => {
      res.status(503).json({ error: 'Webhook suspendu pour rapprochement manuel.' });
    });
  }

  // 6 Mo d'image en base64 ≈ 8 Mo de JSON.
  app.use(express.json({ limit: '8mb' }));

  app.get(
    '/api/admin/session',
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    requireVerifiedAdmin,
    (_req, res) => res.status(204).end()
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  if (stripeStore || stripeRestStore) {
    app.use(
      '/api',
      createStripeApiRouter({
        store: stripeStore,
        txStore: stripeRestStore,
        requireVerifiedUser,
        requireVerifiedAdmin,
        triggerLiveHexzOrder: async ({
          orderId,
          ownerUid,
          hexzProductId,
          quantity,
          targetPayload,
          giftMessage,
        }) => {
          const runtimeMode = resolveStripeKeysFromEnv(process.env).mode;
          if (runtimeMode !== 'live') {
            return {
              fulfillmentStatus: 'EN_ATTENTE',
              fulfillmentError: 'Mode TEST actif : aucun appel réel vers HEXZ autorisé.',
            };
          }
          const hexzPayload: Record<string, unknown> = {
            items: [
              {
                catalog_item_id: hexzProductId,
                quantity,
                ...(targetPayload ? { target_payload: targetPayload } : {}),
                ...(giftMessage ? { gift_message: giftMessage } : {}),
              },
            ],
            on_failure: 'refund',
            note: buildHexzOrderNote(ownerUid || 'guest', orderId),
          };
          const createdRes = await callHexzApi(
            'POST',
            '/api/v1/orders',
            hexzPayload,
            `etp-st-${orderId}`.slice(0, 64)
          );
          if (!createdRes.ok || !createdRes.data) {
            return {
              fulfillmentStatus: 'ECHEC',
              fulfillmentError: (
                createdRes.errorMessage || 'Livraison automatique HEXZ refusée.'
              ).slice(0, 290),
            };
          }
          const createdOrder = normalizeHexzOrder(createdRes.data);
          if (
            createdOrder &&
            (createdOrder.status === 'confirmed' || createdOrder.status === 'processing')
          ) {
            await new Promise((resolve) => setTimeout(resolve, 450));
          }
          const lookupId = createdOrder?.id || createdOrder?.referenceCode || '';
          const hydrated = lookupId ? await fetchHexzOrderWithCodes(lookupId) : null;
          const finalHexz = hydrated?.ok && hydrated.order ? hydrated.order : createdOrder;
          const allCodes = finalHexz
            ? finalHexz.codes.length > 0
              ? finalHexz.codes
              : finalHexz.items.flatMap((line) => line.codes)
            : [];
          const nextStatus =
            finalHexz?.status === 'completed' || finalHexz?.status === 'partially_completed'
              ? 'LIVRE'
              : finalHexz?.status === 'failed' ||
                finalHexz?.status === 'cancelled' ||
                finalHexz?.status === 'refunded'
              ? 'ECHEC'
              : 'EN_COURS';
          return {
            hexzOrderId: finalHexz?.id || '',
            hexzReferenceCode: finalHexz?.referenceCode || '',
            deliveredCodes: allCodes.slice(0, 50),
            fulfillmentStatus: nextStatus,
            fulfillmentError: (finalHexz?.statusReasonMessage || '').slice(0, 290),
          };
        },
      })
    );
  }

  app.post(
    '/api/scan-supplier-screenshot',
    requireVerifiedAdmin,
    async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const limiterKey = req.adminUid!;
      if (!scanMinuteLimiter.consume(limiterKey) || !scanDayLimiter.consume(limiterKey)) {
        const retry = Math.max(
          scanMinuteLimiter.retryAfterSeconds(limiterKey),
          scanDayLimiter.retryAfterSeconds(limiterKey)
        );
        res.setHeader('Retry-After', String(retry));
        res.status(429).json({
          error: 'Trop de scans. Patientez quelques instants avant de réessayer.',
        });
        return;
      }

      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Aucune image valide fournie.' });
        return;
      }

      if (estimateBase64Bytes(imageBase64) > MAX_SCAN_IMAGE_BYTES) {
        res.status(413).json({ error: 'Image trop volumineuse (6 Mo maximum).' });
        return;
      }
      // Le type réel est déduit du contenu (magic bytes), pas du champ mimeType déclaré.
      const detectedMime = detectImageMime(imageBase64);
      if (!detectedMime) {
        res.status(400).json({ error: 'Le fichier doit être une image PNG ou JPEG valide.' });
        return;
      }
      void mimeType;
      const resolvedMime = detectedMime;

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error:
            "Clé API Gemini non configurée côté serveur. Vérifiez votre panneau Settings > Secrets.",
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: 20000,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

      const callModel = async (
        model: string,
        thinkingLevel: ThinkingLevel,
        abortSignal: AbortSignal
      ) => {
        const response = await ai.models.generateContent({
          model,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: resolvedMime,
                  data: cleanBase64,
                },
              },
              {
                text: "Extrais uniquement les champs visibles de carte cadeau ou de commande depuis cette capture fournisseur.",
              },
            ],
          },
          config: {
            abortSignal,
            systemInstruction: SCAN_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: SCAN_RESPONSE_SCHEMA,
          },
        });
        return response.text;
      };

      // Launch primary gemini-4-hydrogen immediately; if it stalls >6.5s or hits a transient
      // 503/429 error, hedge in parallel with fast gemini-3.1-flash-lite within a 22s total cap.
      const rawText = (
        await runHedgedModelCall(
          (signal) => callModel('gemini-4-hydrogen', ThinkingLevel.LOW, signal),
          (signal) => callModel('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL, signal),
          { hedgeAfterMs: 6500, totalTimeoutMs: 22000 }
        )
      ).trim();

      const parsed = JSON.parse(rawText || '{}') as Record<string, unknown>;
      const sanitized = sanitizeScanResponse(parsed);
      res.json(sanitized);
    } catch (error) {
      const classified = classifyScanFailure(error);
      if (classified.isExpectedUpstream) {
        console.warn(`[scan-ocr] Service amont indisponible (${classified.status}): ${classified.reason}`);
      } else {
        console.error('Erreur interne lors du scan fournisseur:', error);
      }
      res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  app.get('/api/hexz/status', requireVerifiedAdmin, async (_req: Request, res: Response) => {
    const rawKey = process.env.HEXZ_API_KEY?.trim() ?? '';
    if (!rawKey) {
      res.json({
        configured: false,
        connected: false,
        sandbox: false,
        availableBalance: null,
        heldBalance: null,
        totalBalance: null,
        currency: 'USD',
        error:
          'Clé API HEXZ non configurée dans Settings > Secrets (HEXZ_API_KEY).',
      });
      return;
    }

    const parsed = parseHexzApiKey(rawKey);
    const [pingRes, balanceRes] = await Promise.all([
      callHexzApi('GET', '/api/v1/ping'),
      callHexzApi('GET', '/api/v1/balance'),
    ]);

    if (!pingRes.ok) {
      res.json({
        configured: true,
        connected: false,
        sandbox: parsed.isSandbox || pingRes.sandbox,
        availableBalance: null,
        heldBalance: null,
        totalBalance: null,
        currency: 'USD',
        error: pingRes.errorMessage || 'Connexion HEXZ impossible.',
      });
      return;
    }

    const bal = balanceRes.ok && balanceRes.data ? balanceRes.data : null;
    res.json({
      configured: true,
      connected: true,
      sandbox: pingRes.sandbox || balanceRes.sandbox || parsed.isSandbox,
      availableBalance:
        typeof bal?.available_balance === 'string'
          ? bal.available_balance
          : typeof bal?.balance === 'string'
          ? bal.balance
          : null,
      heldBalance:
        typeof bal?.held_balance === 'string' ? bal.held_balance : null,
      totalBalance:
        typeof bal?.total_balance === 'string' ? bal.total_balance : null,
      currency:
        typeof bal?.currency === 'string' && bal.currency.trim()
          ? bal.currency.trim().toUpperCase()
          : 'USD',
      ...(balanceRes.ok
        ? {}
        : {
            error:
              balanceRes.errorMessage ||
              'Lecture du solde refusée (vérifiez le scope balance:read).',
          }),
    });
  });

  const hexzCatalogCache = new Map<
    string,
    {
      expiresAt: number;
      payload: {
        sandbox: boolean;
        items: HexzCatalogProduct[];
        platforms: HexzPlatformSummary[];
        total: number;
        reportedTotal: number | null;
        pagesFetched: number;
        truncated: boolean;
        syncedAtIso: string;
      };
    }
  >();

  app.get('/api/hexz/catalog', requireVerifiedAdmin, async (req: Request, res: Response) => {
    const allowedSections = new Set(['gift_card', 'pin', 'pass', 'recharge', 'evo']);
    const sectionParam =
      typeof req.query.section === 'string' && allowedSections.has(req.query.section)
        ? req.query.section
        : null;
    const regionParam =
      typeof req.query.region === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(req.query.region)
        ? req.query.region
        : null;
    const familyParam =
      typeof req.query.family === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(req.query.family)
        ? req.query.family
        : null;
    const qParam =
      typeof req.query.q === 'string' && req.query.q.trim().length > 0
        ? req.query.q.trim().slice(0, 80)
        : null;
    const outOfStockParam =
      req.query.out_of_stock === 'hide' || req.query.out_of_stock === 'show'
        ? req.query.out_of_stock
        : 'show';
    const forceRefresh = req.query.refresh === '1';

    const rawKey = process.env.HEXZ_API_KEY?.trim() ?? '';
    const keyScope = rawKey ? parseHexzApiKey(rawKey).keyId : 'none';
    const cacheKey = `${keyScope}|${sectionParam ?? ''}|${regionParam ?? ''}|${familyParam ?? ''}|${qParam ?? ''}|${outOfStockParam}`;

    if (!forceRefresh) {
      const cached = hexzCatalogCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.payload);
        return;
      }
    }

    const collectedRawItems: unknown[] = [];
    const seenCursors = new Set<string>();
    const MAX_PAGES = 250;
    let cursor: string | null = null;
    let isSandbox = false;
    let pagesFetched = 0;
    let reportedTotal: number | null = null;
    let truncated = false;

    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = new URLSearchParams();
      if (sectionParam) qs.set('section', sectionParam);
      if (regionParam) qs.set('region', regionParam);
      if (familyParam) qs.set('family', familyParam);
      if (qParam) qs.set('q', qParam);
      qs.set('out_of_stock', outOfStockParam);
      qs.set('limit', '1000');
      if (cursor) qs.set('cursor', cursor);

      const queryString = qs.toString();
      const upstream = await callHexzApi(
        'GET',
        `/api/v1/catalog${queryString ? `?${queryString}` : ''}`
      );
      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error: upstream.errorMessage || 'Impossible de charger le catalogue HEXZ.',
        });
        return;
      }

      pagesFetched += 1;
      isSandbox = upstream.sandbox;
      if (Array.isArray(upstream.data.items)) {
        collectedRawItems.push(...upstream.data.items);
      }

      const pagination =
        upstream.data.pagination && typeof upstream.data.pagination === 'object'
          ? (upstream.data.pagination as Record<string, unknown>)
          : null;

      if (reportedTotal === null) {
        const candidateTotal = pagination?.total ?? upstream.data.total;
        if (typeof candidateTotal === 'number' && Number.isFinite(candidateTotal)) {
          reportedTotal = candidateTotal;
        }
      }

      const nextCursor =
        pagination && typeof pagination.next_cursor === 'string' && pagination.next_cursor
          ? pagination.next_cursor
          : null;
      if (!nextCursor) break;
      if (seenCursors.has(nextCursor)) {
        break;
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;

      if (page === MAX_PAGES - 1) {
        truncated = true;
      }
    }

    const items = normalizeHexzCatalogItems(collectedRawItems);
    const platforms = groupHexzCatalogByPlatform(items);
    const payload = {
      sandbox: isSandbox,
      items,
      platforms,
      total: items.length,
      reportedTotal,
      pagesFetched,
      truncated,
      syncedAtIso: new Date().toISOString(),
    };

    if (hexzCatalogCache.size >= 20) {
      const oldestKey = hexzCatalogCache.keys().next().value;
      if (oldestKey) hexzCatalogCache.delete(oldestKey);
    }
    hexzCatalogCache.set(cacheKey, {
      expiresAt: Date.now() + 120_000,
      payload,
    });

    res.json(payload);
  });

  app.post(
    '/api/hexz/player/validate',
    requireVerifiedAdmin,
    async (req: Request, res: Response) => {
      const validated = validateHexzPlayerInput(req.body);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const upstream = await callHexzApi('POST', '/api/v1/player/validate', {
        product_id: validated.data.productId,
        target_payload: validated.data.targetPayload,
      });

      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error:
            upstream.errorMessage ||
            'Impossible de vérifier cet identifiant joueur auprès de HEXZ.',
        });
        return;
      }

      const validation = normalizeHexzPlayerValidation(upstream.data);
      if (!validation) {
        res.status(502).json({
          error: 'Réponse de validation joueur HEXZ inattendue.',
        });
        return;
      }

      res.json({ sandbox: upstream.sandbox, validation });
    }
  );

  app.get('/api/hexz/orders', requireVerifiedAdmin, async (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit ?? 20);
    const limit =
      Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 50 ? rawLimit : 20;
    const qs = new URLSearchParams({ limit: String(limit) });

    if (
      typeof req.query.status === 'string' &&
      /^[a-z_,]{1,64}$/.test(req.query.status)
    ) {
      qs.set('status', req.query.status);
    }
    if (
      typeof req.query.cursor === 'string' &&
      /^[A-Za-z0-9_=-]{1,256}$/.test(req.query.cursor)
    ) {
      qs.set('cursor', req.query.cursor);
    }

    const upstream = await callHexzApi('GET', `/api/v1/orders?${qs.toString()}`);
    if (!upstream.ok || !upstream.data) {
      res.status(upstream.status).json({
        error: upstream.errorMessage || 'Impossible de lire les commandes HEXZ.',
      });
      return;
    }

    const rawOrders = Array.isArray(upstream.data.orders) ? upstream.data.orders : [];
    const orders = rawOrders
      .map((entry) => normalizeHexzOrder(entry))
      .filter((entry): entry is HexzOrderDetail => entry !== null);

    res.json({
      sandbox: upstream.sandbox,
      orders,
      pagination: upstream.data.pagination ?? null,
    });
  });

  app.get(
    '/api/hexz/orders/:orderId',
    requireVerifiedAdmin,
    async (req: Request, res: Response) => {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(orderId)) {
        res.status(400).json({ error: 'Identifiant ou référence commande HEXZ invalide.' });
        return;
      }

      const fetched = await fetchHexzOrderWithCodes(orderId);
      if (!fetched.ok || !fetched.order) {
        res.status(fetched.status).json({ error: fetched.errorMessage });
        return;
      }

      res.json({ order: fetched.order });
    }
  );

  app.post('/api/hexz/orders', requireVerifiedAdmin, async (req: Request, res: Response) => {
    const validated = validateHexzCreateOrderInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const {
      catalogItemId,
      quantity,
      idempotencyKey,
      targetPayload,
      giftMessage,
      onFailure,
      note,
    } = validated.data;
    const hexzPayload: Record<string, unknown> = {
      items: [
        {
          catalog_item_id: catalogItemId,
          quantity,
          ...(targetPayload ? { target_payload: targetPayload } : {}),
          ...(giftMessage ? { gift_message: giftMessage } : {}),
        },
      ],
    };
    if (onFailure) {
      hexzPayload.on_failure = onFailure;
    }
    if (note) {
      hexzPayload.note = note;
    }

    const createdRes = await callHexzApi(
      'POST',
      '/api/v1/orders',
      hexzPayload,
      idempotencyKey
    );

    if (!createdRes.ok || !createdRes.data) {
      res.status(createdRes.status).json({
        error: createdRes.errorMessage || 'Création de commande HEXZ refusée.',
      });
      return;
    }

    const createdOrder = normalizeHexzOrder(createdRes.data);
    if (!createdOrder) {
      res.status(201).json({ order: null, raw: createdRes.data });
      return;
    }

    // Wait briefly so instant Sandbox / Gift Card codes settle, then hydrate full order + codes
    if (createdOrder.status === 'confirmed' || createdOrder.status === 'processing') {
      await new Promise((resolve) => setTimeout(resolve, 450));
    }

    const lookupId = createdOrder.id || createdOrder.referenceCode;
    if (lookupId) {
      const hydrated = await fetchHexzOrderWithCodes(lookupId);
      if (hydrated.ok && hydrated.order) {
        res.status(201).json({ order: hydrated.order });
        return;
      }
    }

    res.status(201).json({ order: createdOrder });
  });

  app.post(
    '/api/hexz/orders/:orderId/retry',
    requireVerifiedAdmin,
    async (req: Request, res: Response) => {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(orderId)) {
        res.status(400).json({ error: 'Identifiant ou référence commande HEXZ invalide.' });
        return;
      }

      const upstream = await callHexzApi(
        'POST',
        `/api/v1/orders/${encodeURIComponent(orderId)}/retry`,
        {}
      );
      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error: upstream.errorMessage || 'Impossible de relancer la livraison HEXZ.',
        });
        return;
      }

      const hydrated = await fetchHexzOrderWithCodes(orderId);
      const fallbackOrder = normalizeHexzOrder(upstream.data);
      const order = hydrated.ok && hydrated.order ? hydrated.order : fallbackOrder;

      res.status(202).json({
        order,
        retriedLines:
          typeof upstream.data.retried_lines === 'number'
            ? upstream.data.retried_lines
            : null,
        waitingForStock: Boolean(upstream.data.waiting_for_stock),
      });
    }
  );

  app.get(
    '/api/hexz/likes/options',
    requireVerifiedAdmin,
    async (_req: Request, res: Response) => {
      const upstream = await callHexzApi('GET', '/api/v1/likes/options');
      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error:
            upstream.errorMessage || 'Impossible de charger les options Likes Free Fire.',
        });
        return;
      }
      const options = normalizeHexzLikesOptions(upstream.data);
      if (!options) {
        res.status(502).json({
          error: 'Format de réponse Likes Free Fire inattendu.',
        });
        return;
      }
      res.json({ sandbox: upstream.sandbox, options });
    }
  );

  app.get('/api/hexz/likes', requireVerifiedAdmin, async (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit ?? 20);
    const limit =
      Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 50 ? rawLimit : 20;
    const qs = new URLSearchParams({ limit: String(limit) });
    if (
      typeof req.query.status === 'string' &&
      /^[a-z_,]{1,64}$/.test(req.query.status)
    ) {
      qs.set('status', req.query.status);
    }

    const upstream = await callHexzApi('GET', `/api/v1/likes?${qs.toString()}`);
    if (!upstream.ok || !upstream.data) {
      res.status(upstream.status).json({
        error:
          upstream.errorMessage || 'Impossible de lire les commandes Likes Free Fire.',
      });
      return;
    }

    const rawList = Array.isArray(upstream.data.likes_orders)
      ? upstream.data.likes_orders
      : [];
    const orders = rawList
      .map((entry) => normalizeHexzLikesOrder(entry))
      .filter((entry): entry is HexzLikesOrder => entry !== null);

    res.json({
      sandbox: upstream.sandbox,
      orders,
      pagination: upstream.data.pagination ?? null,
    });
  });

  app.get(
    '/api/hexz/likes/:likesId',
    requireVerifiedAdmin,
    async (req: Request, res: Response) => {
      const likesId =
        typeof req.params.likesId === 'string' ? req.params.likesId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(likesId)) {
        res.status(400).json({ error: 'Identifiant commande Likes HEXZ invalide.' });
        return;
      }

      const upstream = await callHexzApi(
        'GET',
        `/api/v1/likes/${encodeURIComponent(likesId)}`
      );
      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error: upstream.errorMessage || 'Commande Likes introuvable sur HEXZ.',
        });
        return;
      }

      const likesOrder = normalizeHexzLikesOrder(upstream.data);
      if (!likesOrder) {
        res.status(502).json({ error: 'Réponse Likes HEXZ inattendue.' });
        return;
      }

      res.json({ sandbox: upstream.sandbox, likesOrder });
    }
  );

  app.post('/api/hexz/likes', requireVerifiedAdmin, async (req: Request, res: Response) => {
    const validated = validateHexzCreateLikesInput(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { playerId, region, quantity, idempotencyKey, note } = validated.data;
    const hexzBody: Record<string, unknown> = {
      player_id: playerId,
      region,
      quantity,
    };
    if (note) {
      hexzBody.note = note;
    }

    const upstream = await callHexzApi(
      'POST',
      '/api/v1/likes',
      hexzBody,
      idempotencyKey
    );
    if (!upstream.ok || !upstream.data) {
      res.status(upstream.status).json({
        error: upstream.errorMessage || 'Création de commande Likes HEXZ refusée.',
      });
      return;
    }

    const likesOrder = normalizeHexzLikesOrder(upstream.data);
    res.status(201).json({ sandbox: upstream.sandbox, likesOrder });
  });

  app.post(
    '/api/hexz/likes/:likesId/cancel',
    requireVerifiedAdmin,
    async (req: Request, res: Response) => {
      const likesId =
        typeof req.params.likesId === 'string' ? req.params.likesId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(likesId)) {
        res.status(400).json({ error: 'Identifiant commande Likes HEXZ invalide.' });
        return;
      }

      const upstream = await callHexzApi(
        'POST',
        `/api/v1/likes/${encodeURIComponent(likesId)}/cancel`
      );
      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error:
            upstream.errorMessage || 'Impossible d’annuler cette commande Likes HEXZ.',
        });
        return;
      }

      const likesOrder = normalizeHexzLikesOrder(upstream.data);
      res.json({ sandbox: upstream.sandbox, likesOrder });
    }
  );

  // ==================== VERIFIED CLIENT STOREFRONT ENDPOINTS ====================

  app.get(
    '/api/client/security/otp-status',
    requireVerifiedUser,
    (_req: AuthenticatedUserRequest, res: Response) => {
      const emailOtpConfigured = Boolean(
        process.env.SMTP_HOST?.trim() &&
          process.env.SMTP_USER?.trim() &&
          process.env.SMTP_PASS?.trim()
      );
      const smsOtpConfigured = Boolean(
        process.env.TWILIO_ACCOUNT_SID?.trim() &&
          process.env.TWILIO_AUTH_TOKEN?.trim() &&
          process.env.TWILIO_FROM_NUMBER?.trim()
      );
      res.json({
        emailOtpConfigured,
        smsOtpConfigured,
        supportedMethods: ['google_reauth', 'security_pin'],
      });
    }
  );

  app.post(
    '/api/client/hexz/player/validate',
    requireVerifiedUser,
    async (req: AuthenticatedUserRequest, res: Response) => {
      const validated = validateHexzPlayerInput(req.body);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const upstream = await callHexzApi('POST', '/api/v1/player/validate', {
        product_id: validated.data.productId,
        target_payload: validated.data.targetPayload,
      });

      if (!upstream.ok || !upstream.data) {
        res.status(upstream.status).json({
          error:
            upstream.errorMessage ||
            'Impossible de vérifier cet identifiant joueur auprès de HEXZ.',
        });
        return;
      }

      const validation = normalizeHexzPlayerValidation(upstream.data);
      if (!validation) {
        res.status(502).json({
          error: 'Réponse de validation joueur HEXZ inattendue.',
        });
        return;
      }

      res.json({ sandbox: upstream.sandbox, validation });
    }
  );

  app.post(
    '/api/client/orders/:orderId/fulfill',
    requireVerifiedUser,
    async (req: AuthenticatedUserRequest, res: Response) => {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,128}$/.test(orderId)) {
        res.status(400).json({ error: 'Identifiant commande invalide.' });
        return;
      }

      const userToken = req.userToken!;
      const userUid = req.userUid!;

      const orderDoc = await readFirestoreDocAsUser(userToken, 'clientOrders', orderId);
      if (!orderDoc.ok || !orderDoc.data) {
        res.status(orderDoc.status === 404 ? 404 : 403).json({
          error: 'Commande introuvable ou accès refusé.',
        });
        return;
      }

      const order = orderDoc.data;
      if (order.ownerUid !== userUid) {
        res.status(403).json({ error: 'Accès non autorisé à cette commande.' });
        return;
      }
      if (order.paymentStatus !== 'PAYE') {
        res.status(400).json({ error: 'Cette commande n’est pas dans un statut payé.' });
        return;
      }

      const existingHexzId =
        typeof order.hexzOrderId === 'string' ? order.hexzOrderId.trim() : '';
      if (existingHexzId) {
        const fetched = await fetchHexzOrderWithCodes(existingHexzId);
        if (fetched.ok && fetched.order) {
          // hexzOrderId est modifiable par le client : on exige que la commande HEXZ
          // ait été créée par ce serveur pour CE client et CETTE commande.
          if (!isHexzOrderBoundTo(fetched.order.note, userUid, orderId)) {
            res.status(403).json({
              error: 'Cette commande fournisseur n’est pas associée à votre commande.',
            });
            return;
          }
          const allCodes =
            fetched.order.codes.length > 0
              ? fetched.order.codes
              : fetched.order.items.flatMap((line) => line.codes);
          const nextStatus =
            fetched.order.status === 'completed' ||
            fetched.order.status === 'partially_completed'
              ? 'LIVRE'
              : fetched.order.status === 'failed' ||
                fetched.order.status === 'cancelled' ||
                fetched.order.status === 'refunded'
              ? 'ECHEC'
              : 'EN_COURS';

          const patched = await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
            fulfillmentStatus: nextStatus,
            hexzOrderId: fetched.order.id || existingHexzId,
            hexzReferenceCode: fetched.order.referenceCode || existingHexzId,
            giftCardCode: allCodes.join(' · ').slice(0, 400),
            deliveredCodes: allCodes.slice(0, 50),
            fulfillmentError: (fetched.order.statusReasonMessage || '').slice(0, 290),
          });

          res.json({
            ok: true,
            patched,
            fulfillmentStatus: nextStatus,
            hexzOrder: fetched.order,
          });
          return;
        }
      }

      const catalogItemId =
        typeof order.catalogItemId === 'string' ? order.catalogItemId.trim() : '';
      const catDoc = catalogItemId
        ? await readFirestoreDocAsUser(userToken, 'publicCatalog', catalogItemId)
        : { ok: false, status: 404, data: null };

      // Seul le catalogue public (écrit par l'admin) fait foi : order.hexzProductId est
      // fourni par le client et ne doit jamais déterminer ce qui est acheté chez HEXZ.
      const hexzProductId =
        (typeof catDoc.data?.hexzProductId === 'string' && catDoc.data.hexzProductId.trim()) ||
        '';

      if (!hexzProductId) {
        await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
          fulfillmentStatus: 'EN_ATTENTE',
          fulfillmentError: '',
        });
        res.json({
          ok: true,
          manualFulfillment: true,
          fulfillmentStatus: 'EN_ATTENTE',
        });
        return;
      }

      const settingsDoc = await readFirestoreDocAsUser(userToken, 'storeSettings', 'public');
      if (settingsDoc.ok && settingsDoc.data && settingsDoc.data.autoFulfillHexz === false) {
        await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
          fulfillmentStatus: 'EN_ATTENTE',
          fulfillmentError: '',
        });
        res.json({
          ok: true,
          manualFulfillment: true,
          fulfillmentStatus: 'EN_ATTENTE',
        });
        return;
      }

      let targetPayload: Record<string, string> | undefined;
      if (typeof order.targetPayloadJson === 'string' && order.targetPayloadJson.trim()) {
        try {
          const parsed = JSON.parse(order.targetPayloadJson) as Record<string, unknown>;
          const clean: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v.trim()) {
              clean[k] = v.trim().slice(0, 160);
            }
          }
          if (Object.keys(clean).length > 0) targetPayload = clean;
        } catch {
          targetPayload = undefined;
        }
      }

      const quantity =
        typeof order.quantity === 'number' && order.quantity >= 1
          ? Math.round(order.quantity)
          : 1;
      const giftMessage =
        typeof order.giftMessage === 'string' && order.giftMessage.trim()
          ? order.giftMessage.trim().slice(0, 120)
          : undefined;

      const hexzPayload: Record<string, unknown> = {
        items: [
          {
            catalog_item_id: hexzProductId,
            quantity,
            ...(targetPayload ? { target_payload: targetPayload } : {}),
            ...(giftMessage ? { gift_message: giftMessage } : {}),
          },
        ],
        on_failure: 'refund',
        note: buildHexzOrderNote(userUid, orderId),
      };

      const idempotencyKey = `etp-cli-${orderId}`.slice(0, 64);
      const createdRes = await callHexzApi(
        'POST',
        '/api/v1/orders',
        hexzPayload,
        idempotencyKey
      );

      if (!createdRes.ok || !createdRes.data) {
        const errMsg = (createdRes.errorMessage || 'Livraison automatique HEXZ refusée.').slice(
          0,
          290
        );
        await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
          fulfillmentStatus: 'ECHEC',
          fulfillmentError: errMsg,
        });
        res.status(createdRes.status).json({
          error: errMsg,
          fulfillmentStatus: 'ECHEC',
        });
        return;
      }

      const createdOrder = normalizeHexzOrder(createdRes.data);
      if (
        createdOrder &&
        (createdOrder.status === 'confirmed' || createdOrder.status === 'processing')
      ) {
        await new Promise((resolve) => setTimeout(resolve, 450));
      }

      const lookupId = createdOrder?.id || createdOrder?.referenceCode || '';
      const hydrated = lookupId ? await fetchHexzOrderWithCodes(lookupId) : null;
      const finalHexz = hydrated?.ok && hydrated.order ? hydrated.order : createdOrder;

      const allCodes = finalHexz
        ? finalHexz.codes.length > 0
          ? finalHexz.codes
          : finalHexz.items.flatMap((line) => line.codes)
        : [];

      const nextStatus =
        finalHexz?.status === 'completed' || finalHexz?.status === 'partially_completed'
          ? 'LIVRE'
          : finalHexz?.status === 'failed' ||
            finalHexz?.status === 'cancelled' ||
            finalHexz?.status === 'refunded'
          ? 'ECHEC'
          : 'EN_COURS';

      const patched = await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
        fulfillmentStatus: nextStatus,
        hexzOrderId: finalHexz?.id || '',
        hexzReferenceCode: finalHexz?.referenceCode || '',
        giftCardCode: allCodes.join(' · ').slice(0, 400),
        deliveredCodes: allCodes.slice(0, 50),
        fulfillmentError: (finalHexz?.statusReasonMessage || '').slice(0, 290),
      });

      res.json({
        ok: true,
        patched,
        fulfillmentStatus: nextStatus,
        hexzOrder: finalHexz,
      });
    }
  );

  app.post(
    '/api/client/orders/:orderId/sync',
    requireVerifiedUser,
    async (req: AuthenticatedUserRequest, res: Response) => {
      const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
      if (!/^[A-Za-z0-9_-]{3,128}$/.test(orderId)) {
        res.status(400).json({ error: 'Identifiant commande invalide.' });
        return;
      }

      const userToken = req.userToken!;
      const userUid = req.userUid!;
      const orderDoc = await readFirestoreDocAsUser(userToken, 'clientOrders', orderId);
      if (!orderDoc.ok || !orderDoc.data || orderDoc.data.ownerUid !== userUid) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }

      const hexzOrderId =
        typeof orderDoc.data.hexzOrderId === 'string' ? orderDoc.data.hexzOrderId.trim() : '';
      if (!hexzOrderId) {
        res.json({
          ok: true,
          fulfillmentStatus: orderDoc.data.fulfillmentStatus,
          hexzOrder: null,
        });
        return;
      }

      const fetched = await fetchHexzOrderWithCodes(hexzOrderId);
      if (!fetched.ok || !fetched.order) {
        res.status(fetched.status).json({ error: fetched.errorMessage });
        return;
      }
      if (!isHexzOrderBoundTo(fetched.order.note, userUid, orderId)) {
        res.status(403).json({
          error: 'Cette commande fournisseur n’est pas associée à votre commande.',
        });
        return;
      }

      const allCodes =
        fetched.order.codes.length > 0
          ? fetched.order.codes
          : fetched.order.items.flatMap((line) => line.codes);
      const nextStatus =
        fetched.order.status === 'completed' ||
        fetched.order.status === 'partially_completed'
          ? 'LIVRE'
          : fetched.order.status === 'failed' ||
            fetched.order.status === 'cancelled' ||
            fetched.order.status === 'refunded'
          ? 'ECHEC'
          : 'EN_COURS';

      if (orderDoc.data.fulfillmentStatus === 'EN_ATTENTE' || orderDoc.data.fulfillmentStatus === 'EN_COURS') {
        await patchFirestoreDocAsUser(userToken, 'clientOrders', orderId, {
          fulfillmentStatus: nextStatus,
          hexzOrderId: fetched.order.id || hexzOrderId,
          hexzReferenceCode: fetched.order.referenceCode || hexzOrderId,
          giftCardCode: allCodes.join(' · ').slice(0, 400),
          deliveredCodes: allCodes.slice(0, 50),
          fulfillmentError: (fetched.order.statusReasonMessage || '').slice(0, 290),
        });
      }

      res.json({
        ok: true,
        fulfillmentStatus: nextStatus,
        hexzOrder: fetched.order,
      });
    }
  );

  // Ensure any unknown /api/* route returns JSON instead of HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Point de terminaison API introuvable.' });
  });

  // Express JSON error middleware (catches PayloadTooLargeError 413, bad JSON 400, etc.)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const e = err as { type?: string; status?: number; message?: string };
      if (e?.type === 'entity.too.large' || e?.status === 413) {
        res.status(413).json({
          error: "L'image envoyée est trop volumineuse. Réduisez sa taille ou réessayez.",
        });
        return;
      }
      res.status(e?.status && e.status >= 400 ? e.status : 500).json({
        error: "Erreur de traitement de la requête d'analyse.",
      });
      return;
    }
    next(err);
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';

    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== "." && url[0] !== "/")) return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {
  constructor() { super(); }
  close() { this.remove(); }
}
`);
      });
    }

    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          ws: hmrDisabled ? false : { server: httpServer },
        },
        appType: 'spa',
      })
    );
    vitePromise.catch((err) => {
      console.error('Fatal Vite dev middleware initialization error:', err);
      process.exit(1);
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`E-TOPUP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
