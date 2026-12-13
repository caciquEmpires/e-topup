// Only fixed labels may reach the audit log. Never echo emulator diagnostics.
export const scenarios = {
  simulatedOperator: ['deposit', 'refund', 'manual delivery', 'manual conflict', 'Stripe refusals', 'Stripe fields', 'client_product', 'guest_product'],
  loyalty: ['original {currency} 50', 'original {currency} 100'],
  profiles: ['preferences and PIN', 'sponsor privacy', 'referral link and refusal to replace',
    'deletion request', 'existing wallet order replay'],
  checkout: ['scoped lookup, access, price and balance', 'first checkout'],
};

export function financeEvidence(name, {status, stdout, error, signal}, named=false) {
  const expected = new Map();
  for (const currency of ['USD', 'DOP', 'HTG']) {
    for (const operation of scenarios[name]) {
      const label = operation.includes('{currency}')
        ? operation.replace('{currency}', currency) : operation + ' ' + currency;
      expected.set('PASS ' + label, label);
      const refusal = label.replace(/^original /, 'loyalty ')
        .replace(/^referral link and refusal to replace /, 'referral ')
        .replace(/^deletion request /, 'deletion ');
      if (refusal !== label || ['Stripe fields','first checkout','client_product','guest_product'].includes(operation)) {
        const suffix = operation === 'first checkout' ? ' write' : '';
        expected.set('BLOCKED ' + refusal + suffix + ' expression limit, no changes', label);
      }
    }
  }
  // Require exactly one proof of isolation without counting it as a financial group.
  if(named)expected.set('PASS named database isolation','named database isolation');
  const required = new Set(expected.values());
  const blocked = [];
  const invalid = {outcome:'error', exit:status};
  if (error || signal || ![0, 2].includes(status)) return invalid;
  for (const line of stdout.split(/\r?\n/)) {
    if (!/^(PASS|BLOCKED)\b/.test(line)) continue;
    const label = expected.get(line);
    if (!label || !required.delete(label)) return invalid;
    if (line.startsWith('BLOCKED ')) blocked.push(label);
  }
  if (required.size || status !== (blocked.length ? 2 : 0)) return invalid;
  return {outcome:blocked.length ? 'blocked' : 'pass',
    passed:scenarios[name].length * 3 - blocked.length, blocked};
}
