export const currencies = ['DOP', 'HTG', 'USD'] as const;
export type MerchantCurrency = typeof currencies[number];
export interface CommercialFilters {
  days: 7 | 30 | 90;
  currency: MerchantCurrency;
  market: string;
  product: string;
  supplier: string;
}
export const defaultCommercialFilters: CommercialFilters = {
  days: 30, currency: 'DOP', market: '', product: '', supplier: '',
};

type Condition = [string, '==', string] | ['createdAt', '>=' | '<=', number];
export type MetricSource = {
  path: string;
  conditions: Condition[];
  operation: 'count' | 'balance';
};
const validUser = (uid: string | null): uid is string => !!uid && !uid.includes('/');

export function merchantOrders(uid: string | null, filters: CommercialFilters, now: number): MetricSource | null {
  const {days, currency, market, supplier, product} = filters;
  if (!validUser(uid) || market || supplier || !currencies.includes(currency) ||
      ![7, 30, 90].includes(days) || !Number.isSafeInteger(now)) return null;
  const conditions: Condition[] = [
    ['ownerId', '==', uid], ['saleCurrency', '==', currency],
    ['createdAt', '>=', now - days * 86_400_000], ['createdAt', '<=', now],
  ];
  if (product.trim()) conditions.push(['productName', '==', product.trim()]);
  return {path: 'users/' + uid + '/orders', conditions, operation: 'count'};
}

export function merchantCards(uid: string | null): MetricSource | null {
  if (!validUser(uid)) return null;
  return {path: 'users/' + uid + '/walletCards', operation: 'count',
    conditions: [['ownerId', '==', uid], ['status', '==', 'ACTIF']]};
}

export function walletBalances(uid: string | null, currency: MerchantCurrency): MetricSource | null {
  if (!validUser(uid) || !currencies.includes(currency)) return null;
  return {path: 'clientWallets', operation: 'balance', conditions: [['currency', '==', currency]]};
}

export function measurement(operation: MetricSource['operation'], value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  if (operation === 'count') return Number.isSafeInteger(value) ? value : null;
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}
