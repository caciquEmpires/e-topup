// Separate from verify-local. A trial result is never official evidence.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {combinedTrial} from './loyalty-trial.mjs';
import {scenarios} from './finance-evidence.mjs';

const [, ,java,jar,flag]=process.argv;
assert.equal(process.versions.node.split('.')[0],'22');
assert.ok(java && jar && (flag===undefined || flag==='--named'));
const source=readFileSync('firestore.rules','utf8');
const hash=createHash('sha256').update(combinedTrial(source)).digest('hex');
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
verify('embedded-rules',['--combined-trial'],['PASS TRIAL 185']);
verify('embedded-rules',['--combined-operator-trial'],['PASS TRIAL OPERATOR 48']);
let total=0;
for(const [name,checks] of Object.entries(scenarios)){
  const args=flag?[flag]:[];
  args.push('--combined-trial');
  if(name!=='simulatedOperator')args.push('--'+name);
  const expected=['PASS combined trial only'];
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
const couponChecks=['PASS combined trial only'];
if(flag)couponChecks.push('PASS named database isolation');
for(const currency of ['USD','DOP','HTG']){
  couponChecks.push('PASS coupon refusals '+currency,'PASS last coupon race '+currency);
}
verify('finance-emulator',[...couponFlags,'--combined-trial','--coupons'],couponChecks);
const percentChecks=couponChecks.map(label=>label.replace('coupon','percent'));
verify('finance-emulator',[...couponFlags,'--combined-trial','--percent-coupons'],percentChecks);
console.log('EXPERIMENT ONLY',total,'financial groups, 68 rejected checkout mutations, 6 last coupon races');
