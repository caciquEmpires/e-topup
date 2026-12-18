import { authorize, type Operator, type Policy, type Scope } from './access.ts';
import type { ClientLedgerEntry, ClientWallet } from '../../types/client.ts';

type Entry = Pick<ClientLedgerEntry,'id'|'ownerUid'|'currency'|'direction'|'amount'|'balanceBefore'|'balanceAfter'|'type'>;
export type Statement = {
  scope: Scope; opening: number; previousTxId: string; complete: boolean;
  wallet: Pick<ClientWallet,'ownerUid'|'id'|'balance'|'currency'|'lastTxId'>;
  entries: readonly Entry[];
};
function units(value: number) {
  if (!Number.isFinite(value) || value < 0 || !/^\d+(\.\d{1,2})?$/.test(String(value))) throw Error('Montant invalide');
  const [integer, fraction = ''] = String(value).split('.');
  const exact = BigInt(integer) * 100n + BigInt(fraction.padEnd(2,'0'));
  if (exact > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('Montant hors limites');
  return exact;
}
const amount = (v: bigint) => (v < 0n ? '-' : '') + (v < 0n ? -v : v).toString().padStart(3,'0').replace(/(..)$/,'.$1');
const credits = ['DEPOSIT','REFUND','LOYALTY_CONVERSION','REFERRAL_BONUS'];
const debits = ['PURCHASE','FEE'];

export function reconcile(statement: Statement) {
  const {wallet, scope, entries} = statement;
  if (!wallet.ownerUid || wallet.id !== wallet.ownerUid + '_' + scope.currency || wallet.currency !== scope.currency ||
      entries.length > 250) throw Error('Relevé incompatible');
  const seen = new Set<string>([statement.previousTxId]);
  let balance = units(statement.opening), incoming = 0n, outgoing = 0n;
  const anomalies = new Set<string>();
  if (statement.complete !== true) anomalies.add('incomplete');
  for (const e of entries) {
    if (!e.id || e.ownerUid !== wallet.ownerUid || e.currency !== scope.currency) throw Error('Écriture étrangère');
    if (seen.has(e.id)) { anomalies.add('duplicate'); continue; }
    seen.add(e.id);
    if (!['CREDIT','DEBIT'].includes(e.direction) || (e.type !== 'ADMIN_ADJUSTMENT' &&
        !(e.direction === 'CREDIT' ? credits : debits).includes(e.type))) throw Error('Sens invalide');
    const value = units(e.amount);
    if (!value) throw Error('Montant nul');
    if (units(e.balanceBefore) !== balance) anomalies.add('before');
    if (e.direction === 'CREDIT') { incoming += value; balance += value; }
    else { outgoing += value; balance -= value; }
    if (balance < 0n) anomalies.add('overdraft');
    if (units(e.balanceAfter) !== balance) anomalies.add('after');
  }
  if ((entries.at(-1)?.id ?? statement.previousTxId) !== wallet.lastTxId) anomalies.add('last-entry');
  const actual = units(wallet.balance);
  if (actual !== balance) anomalies.add('balance');
  return {currency:scope.currency, opening:amount(units(statement.opening)), credits:amount(incoming),
    debits:amount(outgoing), expected:amount(balance), actual:amount(actual), difference:amount(actual-balance),
    status:anomalies.size ? 'review' : 'matched', anomalies:[...anomalies]};
}

// The source returns a single snapshot of the current policy and server-owned statements.
export function walletReport(actor: Operator, policy: Policy | undefined, statements: readonly Statement[], csv: boolean, now: number) {
  if (!statements.length || statements.length > 30) throw Error('Lot hors limites');
  const ids = new Set<string>();
  for (const s of statements) {
    authorize(policy,actor,'wallets.reconcile',s.scope,now);
    if (csv) authorize(policy,actor,'finance.export',s.scope,now);
    if (ids.has(s.wallet.id)) throw Error('Portefeuille répété');
    ids.add(s.wallet.id);
  }
  const rows = statements.map(reconcile);
  if (!csv) return rows;
  // Only controlled values. No profile, reference, free text or supplier secret.
  return ['currency,opening,credits,debits,expected,actual,difference,status,anomalies',
    ...rows.map(r => [r.currency,r.opening,r.credits,r.debits,r.expected,r.actual,r.difference,r.status,r.anomalies.join('|')].join(','))
  ].join('\r\n') + '\r\n';
}
