import type {
  StripeAdminTxStatus,
  StripeCheckoutMethodChoice,
  StripeTransaction,
  StripeTransactionFlow,
  WalletCurrency,
} from '../types/client.ts';
import { WALLET_CURRENCIES } from './clientMath.ts';

export type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface FirestoreRestTarget {
  projectId: string;
  databaseId: string;
}

export interface FirestoreRestCommitWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  updateMask?: {
    fieldPaths: string[];
  };
  updateTransforms?: Array<{
    fieldPath: string;
    setToServerValue: 'REQUEST_TIME';
  }>;
  currentDocument?: {
    exists?: boolean;
    updateTime?: string;
  };
}

export function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  if ('doubleValue' in v) {
    const n = Number(v.doubleValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('arrayValue' in v) {
    const arr = v.arrayValue as { values?: unknown[] } | undefined;
    return Array.isArray(arr?.values) ? arr.values.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const map = v.mapValue as { fields?: Record<string, unknown> } | undefined;
    return decodeFirestoreFields(map?.fields ?? {});
  }
  return null;
}

export function decodeFirestoreFields(
  fields: Record<string, unknown> | undefined | null
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const result: Record<string, unknown> = {};
  for (const [k, rawVal] of Object.entries(fields)) {
    result[k] = decodeFirestoreValue(rawVal);
  }
  return result;
}

export function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: Number.isFinite(val) ? val : 0 };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: encodeFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = encodeFirestoreValue(v);
  }
  return fields;
}

export function buildFirestoreDocName(
  target: FirestoreRestTarget,
  collection: string,
  docId: string
): string {
  return `projects/${target.projectId}/databases/${target.databaseId}/documents/${collection}/${docId}`;
}

export function extractDocIdFromFirestoreName(name: string): string {
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

export function buildFirestoreSetWrite(params: {
  target: FirestoreRestTarget;
  collection: string;
  docId: string;
  fields: Record<string, unknown>;
  serverTimestampFields?: string[];
  existsPrecondition?: boolean;
}): FirestoreRestCommitWrite {
  const encoded = encodeFirestoreFields(params.fields);
  const tsFields = params.serverTimestampFields ?? [];
  return {
    update: {
      name: buildFirestoreDocName(params.target, params.collection, params.docId),
      fields: encoded,
    },
    ...(tsFields.length > 0
      ? {
          updateTransforms: tsFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME' as const,
          })),
        }
      : {}),
    ...(typeof params.existsPrecondition === 'boolean'
      ? { currentDocument: { exists: params.existsPrecondition } }
      : {}),
  };
}

export function buildFirestoreUpdateWrite(params: {
  target: FirestoreRestTarget;
  collection: string;
  docId: string;
  patchFields: Record<string, unknown>;
  serverTimestampFields?: string[];
  existsPrecondition?: boolean;
  updateTimePrecondition?: string;
}): FirestoreRestCommitWrite {
  if (params.updateTimePrecondition !== undefined &&
      (!params.updateTimePrecondition || params.existsPrecondition !== undefined)) {
    throw new Error('Précondition de version Firestore invalide.');
  }
  const encoded = encodeFirestoreFields(params.patchFields);
  const tsFields = params.serverTimestampFields ?? [];
  const fieldPaths = Array.from(new Set([...Object.keys(encoded)]));
  return {
    update: {
      name: buildFirestoreDocName(params.target, params.collection, params.docId),
      fields: encoded,
    },
    updateMask: { fieldPaths },
    ...(params.updateTimePrecondition
      ? { currentDocument: { updateTime: params.updateTimePrecondition } }
      : {}),
    ...(tsFields.length > 0
      ? {
          updateTransforms: tsFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME' as const,
          })),
        }
      : {}),
    ...(typeof params.existsPrecondition === 'boolean'
      ? { currentDocument: { exists: params.existsPrecondition } }
      : {}),
  };
}

export function buildFirestorePatchCommitBody(params: {
  projectId: string;
  databaseId: string;
  collection: string;
  docId: string;
  patchFields: Record<string, unknown>;
  serverTimestampField?: string;
}): {
  writes: FirestoreRestCommitWrite[];
} {
  return {
    writes: [
      buildFirestoreUpdateWrite({
        target: { projectId: params.projectId, databaseId: params.databaseId },
        collection: params.collection,
        docId: params.docId,
        patchFields: params.patchFields,
        serverTimestampFields: params.serverTimestampField ? [params.serverTimestampField] : [],
      }),
    ],
  };
}

export async function readFirestoreDocRest(params: {
  target: FirestoreRestTarget;
  collection: string;
  docId: string;
  bearerToken?: string;
}): Promise<{ ok: boolean; status: number; exists: boolean; updateTime?: string; data: Record<string, unknown> | null; errorText?: string }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.target.projectId
  )}/databases/${encodeURIComponent(
    params.target.databaseId
  )}/documents/${encodeURIComponent(params.collection)}/${encodeURIComponent(params.docId)}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (params.bearerToken) {
    headers.Authorization = `Bearer ${params.bearerToken}`;
  }

  const res = await fetch(url, { method: 'GET', headers });
  if (res.status === 404) {
    return { ok: true, status: 404, exists: false, data: null };
  }
  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    return { ok: false, status: res.status, exists: false, data: null, errorText };
  }
  const json = (await res.json()) as { fields?: Record<string, unknown>; updateTime?: string };
  return {
    ok: true,
    status: 200,
    exists: true,
    updateTime: json.updateTime,
    data: decodeFirestoreFields(json.fields ?? {}),
  };
}

export async function queryFirestoreCollectionRest(params: {
  target: FirestoreRestTarget;
  collection: string;
  bearerToken?: string;
  exactDocId?: string;
  whereEqual?: Array<{ field: string; value: string | boolean | number }>;
  orderByDesc?: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  status: number;
  docs: Array<{ id: string; data: Record<string, unknown> }>;
  errorText?: string;
}> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.target.projectId
  )}/databases/${encodeURIComponent(params.target.databaseId)}/documents:runQuery`;

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: params.collection }],
    limit: Math.min(200, Math.max(1, params.limit ?? 50)),
  };

  const exactName = params.exactDocId === undefined ? undefined
    : buildFirestoreDocName(params.target, params.collection, params.exactDocId);
  if (params.whereEqual?.length || params.exactDocId !== undefined) {
    const filters: Array<{fieldFilter:{field:{fieldPath:string};op:string;value:unknown}}> =
      (params.whereEqual ?? []).map(w => ({
        fieldFilter: {field:{fieldPath:w.field},op:'EQUAL',value:encodeFirestoreValue(w.value)},
      }));
    if (params.exactDocId !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(params.exactDocId)) throw new Error('Référence invalide.');
      for(const op of ['GREATER_THAN_OR_EQUAL','LESS_THAN_OR_EQUAL']) {
        filters.push({fieldFilter:{field:{fieldPath:'__name__'},op,value:{referenceValue:exactName}}});
      }
    }
    structuredQuery.where =
      filters.length === 1
        ? filters[0]
        : {
            compositeFilter: {
              op: 'AND',
              filters,
            },
          };
  }

  if (params.orderByDesc) {
    structuredQuery.orderBy = [
      {
        field: { fieldPath: params.orderByDesc },
        direction: 'DESCENDING',
      },
    ];
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (params.bearerToken) {
    headers.Authorization = `Bearer ${params.bearerToken}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    return { ok: false, status: res.status, docs: [], errorText };
  }

  const rows = (await res.json()) as Array<{
    readTime?: string;
    document?: { name?: string; fields?: Record<string, unknown> };
  }>;
  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
  if (params.exactDocId !== undefined && (!Array.isArray(rows) || !rows.length ||
      rows.some(row => row?.document !== undefined
        ? row.document?.name !== exactName
        : !row?.readTime || !Number.isFinite(Date.parse(row.readTime))))) {
    return {ok:false,status:502,docs:[]};
  }
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row?.document?.name) {
        docs.push({
          id: extractDocIdFromFirestoreName(row.document.name),
          data: decodeFirestoreFields(row.document.fields ?? {}),
        });
      }
    }
  }

  return { ok: true, status: 200, docs };
}

export async function commitFirestoreWritesRest(params: {
  target: FirestoreRestTarget;
  bearerToken: string;
  writes: FirestoreRestCommitWrite[];
}): Promise<{ ok: boolean; status: number; errorText?: string }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.target.projectId
  )}/databases/${encodeURIComponent(params.target.databaseId)}/documents:commit`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.bearerToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ writes: params.writes }),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    return { ok: false, status: res.status, errorText };
  }

  return { ok: true, status: 200 };
}

const VALID_STRIPE_TX_FLOWS: ReadonlySet<StripeTransactionFlow> = new Set([
  'wallet_topup',
  'client_product',
  'guest_product',
]);

const VALID_STRIPE_TX_STATUSES: ReadonlySet<StripeAdminTxStatus> = new Set([
  'EN_ATTENTE_PAIEMENT',
  'EN_ATTENTE_VERIF',
  'VERIFIE_STRIPE',
  'APPROUVE',
  'REJETE',
  'ANNULE',
  'EXPIRE',
  'ECHEC',
  'REMBOURSE',
]);

export function buildStripeTransactionCreateFields(
  tx: Omit<StripeTransaction, 'id' | 'createdAtIso' | 'updatedAtIso'>
): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    internalRef: tx.internalRef.slice(0, 64),
    flow: tx.flow,
    stripeMode: tx.stripeMode === 'live' ? 'live' : 'test',
    livemode: Boolean(tx.livemode),
    ownerUid: tx.ownerUid.slice(0, 128),
    isGuest: Boolean(tx.isGuest),
    customerEmail: (tx.customerEmail || 'client@e-topup.local').slice(0, 254),
    customerName: (tx.customerName || 'Client E-TOPUP').slice(0, 120),
    requestedCurrency: tx.requestedCurrency,
    requestedAmount: tx.requestedAmount,
    usdReferenceAmount: tx.usdReferenceAmount,
    paymentMethodChoice: tx.paymentMethodChoice === 'crypto' ? 'crypto' : 'card',
    estimatedFeeUsd: tx.estimatedFeeUsd,
    totalChargeUsd: tx.totalChargeUsd,
    stripeSessionId: tx.stripeSessionId.slice(0, 160),
    status: tx.status,
    testModeSimulated: Boolean(tx.testModeSimulated),
    walletCredited: Boolean(tx.walletCredited),
    hexzTriggered: Boolean(tx.hexzTriggered),
  };

  if (tx.catalogItemId) fields.catalogItemId = tx.catalogItemId.slice(0, 128);
  if (tx.brand) fields.brand = tx.brand.slice(0, 80);
  if (tx.productName) fields.productName = tx.productName.slice(0, 140);
  if (tx.region) fields.region = tx.region.slice(0, 80);
  if (tx.hexzProductId) fields.hexzProductId = tx.hexzProductId.slice(0, 128);
  if (typeof tx.quantity === 'number' && Number.isInteger(tx.quantity) && tx.quantity >= 0) {
    fields.quantity = tx.quantity;
  }
  if (typeof tx.unitPrice === 'number' && tx.unitPrice >= 0) fields.unitPrice = tx.unitPrice;
  if (tx.promoCode) fields.promoCode = tx.promoCode.slice(0, 40);
  if (typeof tx.discountAmount === 'number' && tx.discountAmount >= 0) {
    fields.discountAmount = tx.discountAmount;
  }
  if (tx.targetPayloadJson) fields.targetPayloadJson = tx.targetPayloadJson.slice(0, 500);
  if (tx.giftMessage) fields.giftMessage = tx.giftMessage.slice(0, 140);
  if (typeof tx.appliedDopPerUsd === 'number' && tx.appliedDopPerUsd >= 0) {
    fields.appliedDopPerUsd = tx.appliedDopPerUsd;
  }
  if (typeof tx.appliedHtgPerUsd === 'number' && tx.appliedHtgPerUsd >= 0) {
    fields.appliedHtgPerUsd = tx.appliedHtgPerUsd;
  }
  if (tx.stripePaymentIntentId) fields.stripePaymentIntentId = tx.stripePaymentIntentId.slice(0, 160);
  if (tx.stripeChargeId) fields.stripeChargeId = tx.stripeChargeId.slice(0, 160);
  if (tx.stripePaymentStatus) fields.stripePaymentStatus = tx.stripePaymentStatus.slice(0, 40);
  if (tx.stripeSessionStatus) fields.stripeSessionStatus = tx.stripeSessionStatus.slice(0, 40);
  if (tx.paymentMethodUsed) fields.paymentMethodUsed = tx.paymentMethodUsed.slice(0, 80);
  if (tx.paidCurrency) fields.paidCurrency = tx.paidCurrency.slice(0, 16);
  if (typeof tx.paidAmount === 'number' && tx.paidAmount >= 0) fields.paidAmount = tx.paidAmount;
  if (tx.presentmentCurrency) fields.presentmentCurrency = tx.presentmentCurrency.slice(0, 16);
  if (typeof tx.presentmentAmount === 'number' && tx.presentmentAmount >= 0) {
    fields.presentmentAmount = tx.presentmentAmount;
  }
  if (tx.settlementCurrency) fields.settlementCurrency = tx.settlementCurrency.slice(0, 16);
  if (typeof tx.realStripeFeeUsd === 'number' && tx.realStripeFeeUsd >= 0) {
    fields.realStripeFeeUsd = tx.realStripeFeeUsd;
  }
  if (typeof tx.conversionFeeUsd === 'number' && tx.conversionFeeUsd >= 0) {
    fields.conversionFeeUsd = tx.conversionFeeUsd;
  }
  if (typeof tx.netMerchantUsd === 'number' && tx.netMerchantUsd >= 0) {
    fields.netMerchantUsd = tx.netMerchantUsd;
  }
  if (typeof tx.exchangeRate === 'number' && tx.exchangeRate >= 0) {
    fields.exchangeRate = tx.exchangeRate;
  }
  if (tx.verificationMessage) fields.verificationMessage = tx.verificationMessage.slice(0, 300);
  if (tx.adminNote) fields.adminNote = tx.adminNote.slice(0, 300);
  if (tx.verifiedAtIso) fields.verifiedAtIso = tx.verifiedAtIso.slice(0, 64);
  if (tx.approvedByEmail) fields.approvedByEmail = tx.approvedByEmail.slice(0, 254);
  if (tx.approvedAtIso) fields.approvedAtIso = tx.approvedAtIso.slice(0, 64);
  if (tx.creditedLedgerId) fields.creditedLedgerId = tx.creditedLedgerId.slice(0, 128);
  if (tx.createdOrderId) fields.createdOrderId = tx.createdOrderId.slice(0, 128);
  if (tx.createdHexzOrderId) fields.createdHexzOrderId = tx.createdHexzOrderId.slice(0, 128);

  return fields;
}

export function mapFirestoreDocToStripeTransaction(
  id: string,
  d: Record<string, unknown>
): StripeTransaction {
  const cur = WALLET_CURRENCIES.includes(d.requestedCurrency as WalletCurrency)
    ? (d.requestedCurrency as WalletCurrency)
    : 'USD';
  const flow = VALID_STRIPE_TX_FLOWS.has(d.flow as StripeTransactionFlow)
    ? (d.flow as StripeTransactionFlow)
    : 'wallet_topup';
  const status = VALID_STRIPE_TX_STATUSES.has(d.status as StripeAdminTxStatus)
    ? (d.status as StripeAdminTxStatus)
    : 'EN_ATTENTE_VERIF';
  const choice: StripeCheckoutMethodChoice =
    d.paymentMethodChoice === 'crypto' ? 'crypto' : 'card';

  return {
    id,
    internalRef: String(d.internalRef ?? id),
    flow,
    stripeMode: d.stripeMode === 'live' ? 'live' : 'test',
    livemode: Boolean(d.livemode),
    ownerUid: String(d.ownerUid ?? 'guest'),
    isGuest: Boolean(d.isGuest),
    customerEmail: String(d.customerEmail ?? ''),
    customerName: String(d.customerName ?? ''),
    catalogItemId: typeof d.catalogItemId === 'string' && d.catalogItemId ? d.catalogItemId : undefined,
    brand: typeof d.brand === 'string' && d.brand ? d.brand : undefined,
    productName: typeof d.productName === 'string' && d.productName ? d.productName : undefined,
    region: typeof d.region === 'string' && d.region ? d.region : undefined,
    hexzProductId: typeof d.hexzProductId === 'string' && d.hexzProductId ? d.hexzProductId : undefined,
    quantity: typeof d.quantity === 'number' ? d.quantity : undefined,
    unitPrice: typeof d.unitPrice === 'number' ? d.unitPrice : undefined,
    promoCode: typeof d.promoCode === 'string' && d.promoCode ? d.promoCode : undefined,
    discountAmount: typeof d.discountAmount === 'number' ? d.discountAmount : undefined,
    targetPayloadJson:
      typeof d.targetPayloadJson === 'string' && d.targetPayloadJson ? d.targetPayloadJson : undefined,
    giftMessage: typeof d.giftMessage === 'string' && d.giftMessage ? d.giftMessage : undefined,
    requestedCurrency: cur,
    requestedAmount: Number(d.requestedAmount ?? 0),
    usdReferenceAmount: Number(d.usdReferenceAmount ?? 0),
    appliedDopPerUsd: typeof d.appliedDopPerUsd === 'number' ? d.appliedDopPerUsd : 68,
    appliedHtgPerUsd: typeof d.appliedHtgPerUsd === 'number' ? d.appliedHtgPerUsd : 148.99,
    paymentMethodChoice: choice,
    estimatedFeeUsd: Number(d.estimatedFeeUsd ?? 0),
    totalChargeUsd: Number(d.totalChargeUsd ?? 0),
    stripeSessionId: String(d.stripeSessionId ?? ''),
    stripePaymentIntentId:
      typeof d.stripePaymentIntentId === 'string' ? d.stripePaymentIntentId : '',
    stripeChargeId: typeof d.stripeChargeId === 'string' ? d.stripeChargeId : '',
    stripePaymentStatus:
      typeof d.stripePaymentStatus === 'string' ? d.stripePaymentStatus : '',
    stripeSessionStatus:
      typeof d.stripeSessionStatus === 'string' ? d.stripeSessionStatus : '',
    paymentMethodUsed:
      typeof d.paymentMethodUsed === 'string' ? d.paymentMethodUsed : '',
    paidCurrency: typeof d.paidCurrency === 'string' ? d.paidCurrency : '',
    paidAmount: typeof d.paidAmount === 'number' ? d.paidAmount : null,
    presentmentCurrency:
      typeof d.presentmentCurrency === 'string' ? d.presentmentCurrency : '',
    presentmentAmount: typeof d.presentmentAmount === 'number' ? d.presentmentAmount : null,
    settlementCurrency:
      typeof d.settlementCurrency === 'string' ? d.settlementCurrency : '',
    realStripeFeeUsd: typeof d.realStripeFeeUsd === 'number' ? d.realStripeFeeUsd : null,
    conversionFeeUsd: typeof d.conversionFeeUsd === 'number' ? d.conversionFeeUsd : null,
    netMerchantUsd: typeof d.netMerchantUsd === 'number' ? d.netMerchantUsd : null,
    exchangeRate: typeof d.exchangeRate === 'number' ? d.exchangeRate : null,
    status,
    verificationMessage:
      typeof d.verificationMessage === 'string' ? d.verificationMessage : '',
    adminNote: typeof d.adminNote === 'string' ? d.adminNote : '',
    verifiedAtIso: typeof d.verifiedAtIso === 'string' ? d.verifiedAtIso : undefined,
    approvedByEmail: typeof d.approvedByEmail === 'string' ? d.approvedByEmail : undefined,
    approvedAtIso: typeof d.approvedAtIso === 'string' ? d.approvedAtIso : undefined,
    testModeSimulated: Boolean(d.testModeSimulated),
    walletCredited: Boolean(d.walletCredited),
    creditedLedgerId: typeof d.creditedLedgerId === 'string' ? d.creditedLedgerId : undefined,
    hexzTriggered: Boolean(d.hexzTriggered),
    createdOrderId: typeof d.createdOrderId === 'string' ? d.createdOrderId : undefined,
    createdHexzOrderId:
      typeof d.createdHexzOrderId === 'string' ? d.createdHexzOrderId : undefined,
    createdAtIso:
      typeof d.createdAt === 'string' && d.createdAt ? d.createdAt : new Date(0).toISOString(),
    updatedAtIso:
      typeof d.updatedAt === 'string' && d.updatedAt ? d.updatedAt : new Date(0).toISOString(),
  };
}
