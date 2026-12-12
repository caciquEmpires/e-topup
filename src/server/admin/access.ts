export type Scope = { entity: string; market: string; region: string; currency: 'HTG' | 'USD' | 'DOP' };
export type Right = 'monitoring.read' | 'automation.resume' | 'refunds.request' | 'refunds.approve' | 'refunds.execute' |
  'campaigns.simulate' | 'incidents.manage' | 'notifications.simulate' | 'wallets.reconcile' | 'finance.export' | 'suppliers.monitor' | 'cms.edit' | 'cms.publish' |
  'extensions.manage' | 'audit.read' | 'backup.restore' | 'roles.manage' | 'documents.issue' | 'documents.read';
export type Grant = {
  action: Right; effect: 'allow' | 'deny'; scope: Partial<Scope>; until?: number;
};
export type Policy = { uid: string; version: number; revoked: boolean; grants: Grant[] };
export type Operator = { uid: string; version: number };
export type Resolve = (uid: string) => Promise<Policy | undefined>;
export class Forbidden extends Error {}
const axes = ['entity','market','region','currency'] as const;

export function authorize(policy: Policy | undefined, actor: Operator, action: Right, scope: Scope, now: number) {
  const deny = () => { throw new Forbidden('Accès refusé'); };
  if (!policy || policy.uid !== actor.uid || !actor.uid || !Number.isSafeInteger(actor.version) ||
      actor.version < 1 || policy.version !== actor.version || policy.revoked !== false ||
      !Number.isSafeInteger(now) || !Array.isArray(policy.grants) || !['HTG','DOP','USD'].includes(scope.currency) ||
      axes.some(k => typeof scope[k] !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(scope[k]))) return deny();
  let allowed = false;
  for (const g of policy.grants) {
    if (!g || !['allow','deny'].includes(g.effect) || !g.scope || typeof g.scope !== 'object' ||
        Array.isArray(g.scope) || Object.keys(g.scope).some(k => !axes.some(axis => k === axis)) ||
        (g.until !== undefined && !Number.isSafeInteger(g.until))) return deny();
    if (g.action !== action || (g.until !== undefined && g.until <= now)) continue;
    if (axes.some(k => Object.hasOwn(g.scope,k) && g.scope[k] !== scope[k])) continue;
    if (g.effect === 'deny') return deny();
    // Never infer an unrestricted allow from a missing axis.
    if (axes.every(k => g.scope[k] === scope[k])) allowed = true;
  }
  if (!allowed) return deny();
}
