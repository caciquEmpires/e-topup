// Local experiment only. Move the existing loyalty alternative intact, after
// the administrator branch and before other profile updates. Never write the source.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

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

function bindDocuments(source,operations,checkout=false) {
  for(const [path,operation,fn] of operations){
    const match=source.indexOf('match /'+path+' {');
    const statement='allow '+operation+': if ';
    const start=source.indexOf(statement,match);
    const end=source.indexOf(';',start);
    assert.ok(match>=0 && start>match && end>start && end<source.indexOf('\n    }',match));
    let expression=source.slice(start+statement.length,end)
      .replaceAll('incoming()','next').replaceAll('existing()','prev');
    if(fn==='profileUpdate')expression=fieldsFirst(expression);
    if(checkout){
      if(fn==='profileUpdate')expression=purchaseFirst(expression);
      if(fn==='orderCreate'){
        const noCode="(!('promoCode' in next) || next.promoCode == '')";
        const branch='('+noCode+' && next.discountAmount == 0) ||';
        assert.equal(expression.split(branch).length,2);
        expression=expression.replace(branch,noCode+' ? next.discountAmount == 0 :');
      }
      // Try the owner branch first. The common guards still precede
      // both alternatives, including the operator fallback.
      if(['profileUpdate','walletUpdate','ledgerCreate','couponUpdate','noticeCreate'].includes(fn)){
        const admin=/isAdmin\(\)\s*\|\|/;
        assert.ok(admin.test(expression));
        const stop=expression.lastIndexOf('\n        )');
        assert.ok(stop>expression.search(admin));
        expression=expression.slice(0,stop).replace(admin,'')+' || isAdmin()'+expression.slice(stop);
      }
      expression='next is map ? ('+expression+') : false';
    }
    const params=operation==='update'?'next, prev':'next';
    const args=operation==='update'?'incoming(), existing()':'incoming()';
    const [helper,body]=checkout?cacheReads(expression,fn):['',expression];
    const replacement=helper+'function '+fn+'('+params+') {\n        return '+body+';\n      }\n      '+statement+fn+'('+args+')';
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

// Emulator only. Stop on any source drift so the reviewed clauses cannot
// silently change. No output file is produced by this transformation.
export function combinedTrial(original) {
  assert.equal(createHash('sha256').update(original).digest('hex'),
    '1809d230a714a0e579f9e48a9795b252dea6ee85383dd8609692e4a4c1225e34');
  const source=moveFirst(stripeGuardTrial(original))
    .replace('points / (perUnit','float(points) / (perUnit');
  let schemas=0;
  const compact=source.replace(/function isValidClient(?:Profile|Wallet|Order|LedgerEntry|Notification)\([^;]+;/g,fn=>{
    schemas++;
    // Each required key is also read directly by an unconditional check.
    // Missing fields fail that check. Keep the whitelist and all value checks.
    const required=/data\.keys\(\)\.hasAll\(\[([^\]]+)\]\)\s*&& /;
    const fields=fn.match(required)[1].matchAll(/'(\w+)'/g);
    const direct=new Set([...fn.matchAll(/data\.(\w+)/g)].map(m=>m[1]));
    for(const [,field] of fields)assert.ok(direct.has(field),field);
    assert.ok(fn.includes('data.keys().hasOnly('));
    return (fn.startsWith('function isValidClientProfile(')?fn:fn.replace(required,''))
      .replace(/isOptionalString\(data, '(\w+)', (\d+)\)/g,
        "(data.get('$1','') == '' || (data.$1 is string && data.$1.size() <= $2))")
      .replace(/data\.(\w+) is string && isValidId\(data\.\1\)/g,'isValidId(data.$1)');
  });
  assert.equal(schemas,5);
  // Only the ASCII identifier expression encodes length in its pattern.
  // Preserve size() for international text and the numeric lower bound.
  const trimmed=compact.replace(/function isValidId\(id\) \{[^;]+;/,body=>
    body.replace('id.size() >= 1 && id.size() <= 128 && id.matches','id.matches')
      .replace("]+$');",()=>"]{1,128}$');"))
    .replace('return (val is int || val is float) && val >= 0;', 'return val is number && val >= 0;');
  assert.ok(trimmed.includes("]{1,128}$');") && trimmed.includes('return val is number && val >= 0;'));
  return bindDocuments(trimmed,[
    ['clients/{uid}','update','profileUpdate'],
    ['clientWallets/{walletId}','update','walletUpdate'],
    ['promoCodes/{codeId}','update','couponUpdate'],
    ['clientOrders/{orderId}','create','orderCreate'],
    ['clientOrders/{orderId}','update','orderUpdate'],
    ['clientNotifications/{notifId}','create','noticeCreate'],
    ['clientLedger/{txId}','create','ledgerCreate']
  ],true);
}

// Bind a document only within the alternative which already reads it.
// In particular, no lookup of an order on the loyalty conversion path.
function cacheReads(expression,fn){
  const paths={
    couponUpdate:'getAfter(/databases/$(database)/documents/clientOrders/$(next.lastOrderId)).data',
    profileUpdate:'getAfter(/databases/$(database)/documents/clientOrders/$(next.lastOrderId)).data',
    walletUpdate:'getAfter(/databases/$(database)/documents/clientOrders/$(next.lastTxId)).data',
    orderCreate:'get(/databases/$(database)/documents/publicCatalog/$(next.catalogItemId)).data',
    ledgerCreate:'getAfter(/databases/$(database)/documents/clientOrders/$(txId)).data'
  };
  const path=paths[fn];
  if(!path)return ['',expression];
  const pos=expression.indexOf(path);
  const prefix=fn==='orderCreate'?'\n            && ':'&& ';
  const start=expression.lastIndexOf(prefix,pos)+prefix.length;
  const end=expression.indexOf(fn==='ledgerCreate'?'\n              )':'\n          )',pos);
  assert.ok(start>=prefix.length && pos>=start && end>pos);
  let code=expression.slice(start,end).replaceAll(path,'row');
  let coupon='';
  if(fn==='orderCreate'){
    const lookup='get(/databases/$(database)/documents/promoCodes/$(next.promoCode)).data';
    const first=code.indexOf(lookup);
    const last=code.indexOf('\n              )',first);
    assert.ok(first>0 && last>first);
    coupon='function couponTerms(next) { let promo = '+lookup+'; return '+
      code.slice(first,last).replaceAll(lookup,'promo')+'; }\n      ';
    code=code.slice(0,first)+'couponTerms(next)'+code.slice(last);
  }
  const params=fn==='orderCreate'||fn==='ledgerCreate'?'next':'next, prev';
  const aux='function cached'+fn+'('+params+') { let row = '+path+'; return '+code+'; }\n      ';
  return [coupon+aux,expression.slice(0,start)+'cached'+fn+'('+params+')'+expression.slice(end)];
}

// Only the purchase and administrator alternatives may change lastOrderId.
// Keep the purchase alternative available even when the key did not change.
function purchaseFirst(expression){
  const separator='\n          (\n';
  const parts=expression.split(separator);
  assert.equal(parts.length,8);
  const head=parts.shift();
  const [purchase]=parts.splice(5,1);
  assert.ok(head.endsWith('isAdmin() ||') && purchase.includes('isValidId(next.lastOrderId)'));
  for(const part of parts){
    const keys=part.match(/affectedKeys\(\)\.hasOnly\(\[([^\]]+)\]/);
    assert.ok(keys && !keys[1].includes("'lastOrderId'"));
  }
  const end='\n        )';
  const rest=separator+parts.join(separator);
  assert.ok(rest.endsWith(end));
  return head+separator+purchase+" (!next.diff(prev).affectedKeys().hasAny(['lastOrderId']) && ("+
    rest.slice(0,-end.length)+'))'+end;
}

// Separate in-memory experiment. Route by identity before evaluating mutually
// exclusive alternatives. Retain the common guards and administrator fallback.
export function referralTrial(raw){
  const source=combinedTrial(raw);
  const profile=source.indexOf('function profileUpdate(next, prev)');
  const start=source.indexOf('\n          (\n            isVerifiedOwner(uid)',profile);
  const split=source.indexOf(' ||\n          (\n            request.auth.uid != uid',start);
  const end=source.indexOf(')) || isAdmin()',split);
  assert.ok(profile>0 && start>profile && split>start && end>split &&
    end<source.indexOf('allow update: if profileUpdate',profile));
  const owner=source.slice(start,split)+'))';
  assert.equal(owner.match(/isVerifiedOwner\(uid\)/g)?.length,6);
  let sponsor=source.slice(split+3,end);
  assert.ok(sponsor.includes('referralBonusUsdPts()'));
  const guard="!next.diff(prev).affectedKeys().hasAny(['lastOrderId'])";
  assert.ok(owner.includes(guard));
  // Bind repeated lookups only after their existence checks.
  let helpers='';
  for(const [name,path] of [
    ['rewardOrder','getAfter(/databases/$(database)/documents/clientOrders/$(next.lastReferralOrderId)).data'],
    ['rewardBuyer','get(/databases/$(database)/documents/clients/$(request.auth.uid)).data'],
  ]){
    const at=sponsor.indexOf(path);
    assert.ok(at>0 && sponsor.slice(at-3,at)==='&& ' && sponsor.endsWith(')'));
    const terms=sponsor.slice(at,-1).replaceAll(path,'record');
    helpers+='function '+name+'(next, prev) { let record = '+path+'; return '+terms+'; }\n      ';
    sponsor=sponsor.slice(0,at)+name+'(next, prev))';
  }
  return source.slice(0,profile)+helpers+source.slice(profile,start)+'(request.auth.uid == uid ? ('+owner+') : ('+
    guard+' && '+sponsor+'))'+source.slice(end+2);
}
