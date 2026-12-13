import {test} from 'node:test';
import assert from 'node:assert/strict';
import {financeEvidence} from './finance-evidence.mjs';

const rows = ['USD','DOP','HTG'].flatMap(currency => [
  'PASS scoped lookup, access, price and balance ' + currency,
  'PASS first checkout ' + currency,
]);
const result = (lines:string[],status=0) => financeEvidence('checkout',{
  stdout:lines.join('\r\n'),status,error:undefined,signal:null,
});
const denial='BLOCKED first checkout USD write expression limit, no changes';
test('audit requires every currency and operation exactly once',()=>{
  assert.deepEqual(result(rows),{outcome:'pass',passed:6,blocked:[]});
  for(const lines of [rows.slice(1),[...rows,rows[0]],[...rows,denial],['PASS trial USD 50',...rows]]){
    assert.equal(result(lines).outcome,'error');
  }
});
test('audit requires consistent exit and verified non-mutation',()=>{
  const mixed=[rows[0],denial,...rows.slice(2)];
  assert.deepEqual(result(mixed,2),{outcome:'blocked',passed:5,blocked:['first checkout USD']});
  assert.equal(result(mixed,0).outcome,'error');
  assert.equal(result(rows,2).outcome,'error');
  assert.equal(result(rows,1).outcome,'error');
  assert.equal(result(mixed.map(line=>line.replace(', no changes','')),2).outcome,'error');
});

test('operator audit requires separate guest and customer outcomes even when credits pass',()=>{
  const lines=['USD','DOP','HTG'].flatMap(currency=>[
    'PASS Stripe refusals '+currency,'PASS Stripe fields '+currency,'PASS manual conflict '+currency,'PASS deposit '+currency,'PASS refund '+currency,'PASS manual delivery '+currency,
    'PASS client_product '+currency,'BLOCKED guest_product '+currency+' expression limit, no changes',
  ]);
  const operator=(entries:string[])=>financeEvidence('simulatedOperator',{
    stdout:entries.join('\n'),status:2,error:undefined,signal:null,
  });
  assert.deepEqual(operator(lines),{outcome:'blocked',passed:21,
    blocked:['guest_product USD','guest_product DOP','guest_product HTG']});
  assert.equal(operator(['PASS trial only',...lines]).outcome,'error');
  assert.equal(operator(lines.slice(0,-1)).outcome,'error');
  assert.equal(operator([...lines,'PASS guest_product HTG']).outcome,'error');
});

test('named audit requires one isolation proof, excludes trials and retains the same group count',()=>{
  const proof='PASS named database isolation';
  const named=(lines:string[],status=0)=>financeEvidence('checkout',{
    stdout:lines.join('\n'),status,error:undefined,signal:null,
  },true);
  assert.deepEqual(named([...rows,proof]),result(rows));
  const mixed=[rows[0],denial,...rows.slice(2)];
  assert.deepEqual(named([...mixed,proof],2),result(mixed,2));
  assert.equal(result([...rows,proof]).outcome,'error');
  for(const lines of [rows,[...rows,proof,proof],['PASS trial only',...rows,proof],
    [...rows.slice(1),proof],[...rows,'BLOCKED named database isolation']]){
    assert.equal(named(lines).outcome,'error');
  }
});
