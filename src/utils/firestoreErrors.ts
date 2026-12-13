export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'resource-exhausted' ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('resource-exhausted')
  );
}

// Only fixed categories leave this boundary. SDK messages may contain private
// paths, rule diagnostics or personal data. Do not attach the original cause.
export function handleFirestoreError(
  error: unknown,
  _operationType: OperationType,
  _path: string | null
): never {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (isFirestoreQuotaError(error)) {
    throw Object.assign(new Error('Quota temporairement atteint. Réessayez plus tard.'), {
      code: 'resource-exhausted',
    });
  }
  if (code === 'permission-denied' || code === 'unauthenticated') {
    throw Object.assign(new Error('Accès refusé. Vérifiez votre connexion et vos droits.'), { code });
  }
  // A timeout does not establish whether a write committed.
  throw Object.assign(new Error('Opération non confirmée. Vérifiez son état avant de réessayer.'), {
    code: code === 'unavailable' || code === 'deadline-exceeded' ? code : 'unknown',
  });
}
