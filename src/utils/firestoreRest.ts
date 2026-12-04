export type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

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

export function buildFirestorePatchCommitBody(params: {
  projectId: string;
  databaseId: string;
  collection: string;
  docId: string;
  patchFields: Record<string, unknown>;
  serverTimestampField?: string;
}): {
  writes: Array<{
    update: { name: string; fields: Record<string, FirestoreRestValue> };
    updateMask: { fieldPaths: string[] };
    updateTransforms?: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }>;
  }>;
} {
  const name = `projects/${params.projectId}/databases/${params.databaseId}/documents/${params.collection}/${params.docId}`;
  const fields = encodeFirestoreFields(params.patchFields);
  const fieldPaths = Object.keys(fields);

  return {
    writes: [
      {
        update: { name, fields },
        updateMask: { fieldPaths },
        ...(params.serverTimestampField
          ? {
              updateTransforms: [
                {
                  fieldPath: params.serverTimestampField,
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            }
          : {}),
      },
    ],
  };
}
