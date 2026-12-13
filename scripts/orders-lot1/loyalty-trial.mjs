// Local experiment only. Move the existing loyalty alternative intact, after
// the administrator branch and before other profile updates. Never write the source.
import assert from 'node:assert/strict';

function moveFirst(source) {
  const profile=source.indexOf('match /clients/{uid}');
  const update=source.indexOf('allow update:',profile);
  const separator='\n          (\n';
  const first=source.indexOf(separator,source.indexOf('isAdmin() ||',update));
  const fields=source.indexOf("'loyaltyPointsUsd', 'loyaltyPointsDop', 'loyaltyPointsHtg',\n              'lastLoyaltyTxId'",first);
  const start=source.lastIndexOf(separator,fields);
  const end=source.indexOf(separator,fields);
  assert.ok(profile>=0 && update>profile && first>update && start>first && fields>start && end>fields);
  const clause=source.slice(start,end);
  assert.ok(clause.startsWith(separator+'            isVerifiedOwner(uid)') &&
    clause.includes('lastLoyaltyCurrency') && clause.includes("== 'LOYALTY_CONVERSION'") &&
    clause.endsWith(') ||') && source.slice(first,start).endsWith(') ||'));
  return source.slice(0,first)+clause+source.slice(first,start)+source.slice(end);
}

// In the isolated variant, reject unrelated fields before evaluating expensive
// checks. Move only direct owner guards, never an alternative nested in a purchase.
function fieldsFirst(expression) {
  const separator='\n          (\n';
  const parts=expression.split(separator);
  let moved=0;
  const result=parts.map(part=>{
    const owner='            isVerifiedOwner(uid)';
    if(!part.startsWith(owner))return part;
    const guard=part.match(/^            && (next\.diff\(prev\)\.affectedKeys\(\)\.hasOnly\(\[[^\]]+\]\))$/m);
    if(!guard)return part;
    moved++;
    return part.replace('\n'+guard[0],'').replace(owner,'            '+guard[1]+'\n            && isVerifiedOwner(uid)');
  });
  assert.equal(moved,5);
  return result.join(separator);
}

// Bind the two repeated document accessors once, retaining every comparison.
export function prioritizeLoyalty(original) {
  // Match the client's fractional credits. Never change the rate or tolerance.
  assert.equal(original.split('points / (perUnit').length,2);
  let source=moveFirst(original).replace('points / (perUnit','float(points) / (perUnit');
  return bindDocuments(source,[
    ['clients/{uid}','update','profileUpdate'],
    ['clientWallets/{walletId}','update','walletUpdate'],
    ['clientLedger/{txId}','create','ledgerCreate']
  ]);
}

// Independent experiment: only bind repeated accessors in the Stripe update.
// No changes to order creation, the admin check, or any other alternative.
export function stripeTrial(source) {
  return bindDocuments(source,[['stripeTransactions/{txId}','update','stripeUpdate']]);
}

function bindDocuments(source,operations) {
  for(const [path,operation,fn] of operations){
    const match=source.indexOf('match /'+path+' {');
    const statement='allow '+operation+': if ';
    const start=source.indexOf(statement,match);
    const end=source.indexOf(';',start);
    assert.ok(match>=0 && start>match && end>start && end<source.indexOf('\n    }',match));
    let expression=source.slice(start+statement.length,end)
      .replaceAll('incoming()','next').replaceAll('existing()','prev');
    if(fn==='profileUpdate')expression=fieldsFirst(expression);
    const params=operation==='update'?'next, prev':'next';
    const args=operation==='update'?'incoming(), existing()':'incoming()';
    const replacement='function '+fn+'('+params+') {\n        return '+expression+';\n      }\n      '+statement+fn+'('+args+')';
    source=source.slice(0,start)+replacement+source.slice(end);
  }
  return source;
}

// Emulator only. Keep all checks but short-circuit the expensive schema body
// when identity, required/allowed keys or status already disqualify a write.
export function stripeGuardTrial(original) {
  const source=stripeTrial(original);
  const validator='function isValidStripeTransaction(data) {';
  const start=source.indexOf(validator);
  const end=source.indexOf(';',start);
  const update=source.indexOf('function stripeUpdate(next, prev) {');
  const stop=source.indexOf(';',update);
  assert.ok(start>=0 && end>start && update>end && stop>update);
  const schema=source.slice(start,end);
  const checks=source.slice(update,stop);
  const keysEnd=schema.indexOf('\n        && data.internalRef is string');
  const status=schema.match(/\n        && data\.status in \[[^\]]+\]/g);
  assert.ok(keysEnd>0 && schema.slice(0,keysEnd).includes('data.keys().hasOnly(['));
  assert.equal(status?.length,1);
  assert.ok(schema.indexOf(status[0])>keysEnd);
  const validation='\n        && isValidStripeTransaction(next)';
  assert.equal(checks.split(validation).length,2);
  assert.ok(checks.endsWith('&& next.updatedAt == request.time'));
  const guardedSchema=schema.slice(0,keysEnd)+status[0]+'\n        ? '+
    schema.slice(keysEnd+'\n        && '.length).replace(status[0],'')+' : false';
  const guardedUpdate=checks.replace(validation,'')+' ? isValidStripeTransaction(next) : false';
  return source.slice(0,start)+guardedSchema+source.slice(end,update)+guardedUpdate+source.slice(stop);
}
