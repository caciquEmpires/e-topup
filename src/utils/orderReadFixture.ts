// Contrats de préparation. Ce module ne reçoit que des fixtures et n'est relié à aucune route.
import type { ClientOrder } from '../types/client';
import type { SavedOrder } from '../types/receipt';

export type OrderKey = readonly [source: 'merchant' | 'client', scope: string, id: string];
type MerchantRow = Partial<SavedOrder> & { ownerId: string };
type ClientRow = Partial<ClientOrder> & { ownerUid: string };
type Permission = 'orders.read' | 'orders.finance.read';

export type FixtureScope = { id: string; marketId?: string; entityId?: string };
type GrantScope =
  | { kind: 'global' }
  | { kind: 'market' | 'entity'; id: string }
  | { kind: 'order'; key: OrderKey };

export type FixtureGrant = {
  subject: string;
  permission: Permission;
  effect: 'allow' | 'deny';
  scope: GrantScope;
};

export type FixtureAccess = {
  subject: string;
  allows: (permission: Permission, key: OrderKey, scope: FixtureScope) => boolean;
};

export function fixtureAccessFromGrants(subject: string, grants: readonly FixtureGrant[]): FixtureAccess {
  return {
    subject,
    allows(permission, key, scope) {
      const matching = grants.filter(grant => {
        if (grant.subject !== subject || grant.permission !== permission) return false;
        switch (grant.scope.kind) {
          case 'global': return true;
          case 'market': return grant.scope.id === scope.marketId;
          case 'entity': return grant.scope.id === scope.entityId;
          case 'order': return JSON.stringify(grant.scope.key) === JSON.stringify(key);
        }
      });
      return matching.some(grant => grant.effect === 'allow') &&
        !matching.some(grant => grant.effect === 'deny');
    },
  };
}

const paymentStates = {
  'PAYÉ': 'paid',
  PAYE: 'paid',
  'EN ATTENTE': 'pending',
  'ANNULÉ': 'cancelled',
  ANNULE: 'cancelled',
  'REMBOURSÉ': 'refunded',
  REMBOURSE: 'refunded',
} as const;

const deliveryStates = {
  EN_ATTENTE: 'pending',
  EN_COURS: 'in-progress',
  LIVRE: 'delivered',
  ECHEC: 'failed',
} as const;

function state<T extends string>(states: Record<string, T>, value: unknown): T | 'unknown' {
  return typeof value === 'string' && Object.hasOwn(states, value) ? states[value] : 'unknown';
}

function fixtureMoney(amount: unknown, currency: unknown) {
  return typeof amount === 'number' && Number.isFinite(amount) &&
    typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)
    ? { amount: String(amount), currency }
    : null;
}

function project(key: OrderKey, row: MerchantRow | ClientRow, delivery: unknown) {
  const iso = row.createdAtIso;
  const date = typeof iso === 'string' ? new Date(iso) : null;
  return {
    key,
    createdAtIso: date && Number.isFinite(date.getTime()) && date.toISOString() === iso ? iso : null,
    total: fixtureMoney(row.totalAmount, row.saleCurrency),
    declaredPayment: state(paymentStates, row.paymentStatus),
    serverPaymentEvidence: 'unverified' as const,
    delivery: state(deliveryStates, delivery),
  };
}

export type OrderFixtureProjection = ReturnType<typeof project> & {
  finance?: { supplierUnitCost: ReturnType<typeof fixtureMoney> };
};

export function adaptMerchantFixture(
  uid: string, id: string, row: MerchantRow, access?: FixtureAccess,
): OrderFixtureProjection | null {
  const key: OrderKey = ['merchant', uid, id];
  const scope = { id: uid };
  if (!uid || !id || row.ownerId !== uid || !access?.subject ||
      !access.allows('orders.read', key, scope)) {
    return null;
  }
  const order: OrderFixtureProjection = project(key, row, undefined);
  if (access.allows('orders.finance.read', key, scope)) {
    // Le champ devise de la carte peut différer de la devise du coût historique.
    order.finance = { supplierUnitCost: null };
  }
  return order;
}

export function adaptClientFixture(
  id: string, row: ClientRow, verifiedScope: FixtureScope | null, access?: FixtureAccess,
): OrderFixtureProjection | null {
  if (!verifiedScope?.id || !id || !access?.subject) {
    return null;
  }
  const key: OrderKey = ['client', verifiedScope.id, id];
  if (!access.allows('orders.read', key, verifiedScope)) return null;
  return project(key, row, row.fulfillmentStatus);
}

export function compareOrderFixtures(a: OrderFixtureProjection, b: OrderFixtureProjection) {
  if (a.createdAtIso !== b.createdAtIso) {
    if (a.createdAtIso === null) return 1;
    if (b.createdAtIso === null) return -1;
    return a.createdAtIso > b.createdAtIso ? -1 : 1;
  }
  const aKey = JSON.stringify(a.key);
  const bKey = JSON.stringify(b.key);
  return aKey < bKey ? -1 : aKey > bKey ? 1 : 0;
}

type OrderSource = OrderKey[0];
// null représente une lecture indisponible. Une liste vide représente une lecture réussie.
type FixtureBatch = readonly OrderFixtureProjection[] | null;
export const fixturePageSize = 25;

export function mergeOrderFixtureBatches(merchant: FixtureBatch, client: FixtureBatch) {
  const batches: Record<OrderSource, FixtureBatch> = { merchant, client };
  const unavailable: OrderSource[] = [];
  const candidates: OrderFixtureProjection[] = [];
  for (const source of ['merchant', 'client'] as const) {
    const batch = batches[source];
    if (batch === null) {
      unavailable.push(source);
      continue;
    }
    if (batch.length > fixturePageSize + 1 || batch.some(order => order.key[0] !== source)) {
      throw new RangeError('Invalid order fixture batch');
    }
    candidates.push(...batch);
  }
  const orders = candidates.sort(compareOrderFixtures).slice(0, fixturePageSize);
  const consumed: Partial<Record<OrderSource, Pick<OrderFixtureProjection, 'key' | 'createdAtIso'>>> = {};
  for (const { key, createdAtIso } of orders) consumed[key[0]] = { key, createdAtIso };
  return {
    orders,
    unavailable,
    consumed,
    hasMore: candidates.length > orders.length,
    examined: candidates.length,
  };
}
