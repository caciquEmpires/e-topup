// Separate from verify-local. A trial result is never official evidence.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {combinedTrial,referralTrial} from './loyalty-trial.mjs';
import {scenarios} from './finance-evidence.mjs';

const [, ,java,jar,...options]=process.argv;
const flag=options[0]==='--named'?options.shift():undefined;
const referral=options[0]==='--referral-trial';
assert.equal(options.length,referral?1:0,'Unexpected trial option');
const variant=referral?'referral':'combined';
const mode='--'+variant+'-trial';
const banner='PASS '+variant+' trial only';
assert.equal(process.versions.node.split('.')[0],'22');
assert.ok(java && jar && (flag===undefined || flag==='--named'));
const source=readFileSync('firestore.rules','utf8');
const hash=createHash('sha256').update(referral?referralTrial(source):combinedTrial(source)).digest('hex');
assert.equal(hash,referral?'3dc4bdd9e2849283e7b0b963ce8059bfbe311c3e4646b09263ae121bbc780e82':
  'd3b116fc07156e762364c9aee112c8bb4eaf1dac00e6d80b9d2226e87f870519');
console.log('EXPERIMENT ONLY',flag?'etopup-fixtures':'(default)',hash);
function verify(script,args,expected) {
  const result=spawnSync(process.execPath,['scripts/orders-lot1/'+script+'.mjs',java,jar,...args],
    {encoding:'utf8',timeout:120000});
  const label=[script,...args].join(' ');
  assert.equal(result.status,0,label);
  const lines=result.stdout.split(/\r?\n/).filter(line=>/^(PASS|BLOCKED|CHECK)\b/.test(line));
  assert.deepEqual(lines.sort(),expected.sort(),label);
  assert.equal(readFileSync('firestore.rules','utf8'),source);
  console.log('EXPERIMENT ONLY',label,'OK');
}
// The embedded router historically targets the named database.
const dbArgs=flag?[]:['--default'];
verify('embedded-rules',[mode,...dbArgs],['PASS TRIAL 185']);
verify('embedded-rules',['--'+variant+'-operator-trial',...dbArgs],['PASS TRIAL OPERATOR 48']);
let total=0;
for(const [name,checks] of Object.entries(scenarios)){
  const args=flag?[flag]:[];
  args.push(mode);
  if(name!=='simulatedOperator')args.push('--'+name);
  const expected=[banner];
  if(flag)expected.push('PASS named database isolation');
  if(name==='checkout')expected.push('CHECK combined refusals 68');
  for(const currency of ['USD','DOP','HTG']){
    for(const check of checks){
      const label=check.includes('{currency}')?
        check.replace('original ','trial ').replace('{currency}',currency):check+' '+currency;
      expected.push('PASS '+label);
      total++;
    }
  }
  verify('finance-emulator',args,expected);
}
assert.equal(total,51);
const couponFlags=flag?[flag]:[];
const couponChecks=[banner];
if(flag)couponChecks.push('PASS named database isolation');
for(const currency of ['USD','DOP','HTG']){
  couponChecks.push('PASS coupon refusals '+currency,'PASS last coupon race '+currency);
}
verify('finance-emulator',[...couponFlags,mode,'--coupons'],couponChecks);
const percentChecks=couponChecks.map(label=>label.replace('coupon','percent'));
verify('finance-emulator',[...couponFlags,mode,'--percent-coupons'],percentChecks);
if(referral){
  const expected=[banner];
  if(flag)expected.push('PASS named database isolation');
  for(const currency of ['USD','DOP','HTG']){
    expected.push('PASS six referral refusals '+currency,'PASS second purchase without duplicate bonus '+currency,
      'PASS referral checkout and replay '+currency);
  }
  verify('finance-emulator',[...couponFlags,mode,'--referral-checkout'],expected);
  console.log('EXPERIMENT ONLY 3 referral purchases, replays and second orders, 18 rejected mutations');
}
console.log('EXPERIMENT ONLY',total,'financial groups, 68 rejected checkout mutations, 6 last coupon races');
