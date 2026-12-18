import type {PublicCatalogItem, TargetSchemaField} from '../types/client.ts';

export class TargetError extends Error {
  code: 'invalid_target_payload' | 'missing_target_payload';

  constructor(message: string, code: TargetError['code']) {
    super(message);
    this.code = code;
  }
}

type TargetSpec = Pick<PublicCatalogItem, 'targetSchema' | 'targetFields' | 'requiresTarget'>;

function invalidTarget(): never {
  throw new TargetError('Informations du destinataire invalides ou trop longues.','invalid_target_payload');
}

// Match the form's required fields and the 400-character order document limit.
export function validateTarget(raw: unknown, item: TargetSpec) {
  const fields: Pick<TargetSchemaField,'key'|'minLength'|'maxLength'|'type'|'options'>[] =
    item.targetSchema?.length ? item.targetSchema :
    item.requiresTarget ? (item.targetFields?.length ? item.targetFields : ['player_id'])
      .map(key => ({key, type:'text' as const})) : [];
  const input = raw ?? {};
  if (typeof input !== 'object' || Array.isArray(input)) invalidTarget();
  const targetPayload: Record<string,string> = {};
  for (const field of fields) {
    const key = field.key;
    if (!key || key.length > 48 || key.trim() !== key || key in targetPayload) invalidTarget();
    const value = Object.hasOwn(input,key) ? (input as Record<string,unknown>)[key] : undefined;
    if (typeof value !== 'string' || !value.trim()) {
      throw new TargetError('Veuillez renseigner le destinataire du produit.','missing_target_payload');
    }
    const clean = value.trim();
    if (clean.length > 160 || clean.length < (field.minLength ?? 0) ||
        clean.length > (field.maxLength ?? 160) ||
        (field.type === 'select' && field.options?.length && !field.options.some(o=>o.value===clean))) {
      invalidTarget();
    }
    targetPayload[key] = clean;
  }
  if (Object.keys(input).length !== fields.length) invalidTarget();
  const targetPayloadJson = fields.length ? JSON.stringify(targetPayload) : '';
  if (targetPayloadJson.length > 400) invalidTarget();
  return {targetPayload:fields.length ? targetPayload : undefined, targetPayloadJson};
}

// A receipt may outlive its catalog entry. Validate against the original keys
// in their stored order without reading or trusting the current product.
export function matchesStoredTarget(raw: unknown, stored: unknown): boolean {
  if (typeof stored !== 'string' || stored.length > 400) return false;
  try {
    const keys = stored ? Object.keys(JSON.parse(stored)) : [];
    const spec = {requiresTarget:keys.length > 0, targetFields:keys, targetSchema:[]};
    return validateTarget(raw, spec).targetPayloadJson === stored;
  } catch {
    return false;
  }
}
