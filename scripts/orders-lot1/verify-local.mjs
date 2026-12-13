// Run from the repository root. Requires local dependencies, JRE 21 and the pinned emulator.
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

import {financeEvidence,scenarios} from './finance-evidence.mjs';

const [, ,java,jar,mode]=process.argv;
const named=mode==='--audit-named';
assert.ok(process.argv.length===4 || (process.argv.length===5 && (mode==='--audit' || named)));
assert.equal(process.versions.node.split('.')[0],'22');
assert.ok(java&&jar,'Usage: node scripts/orders-lot1/verify-local.mjs java emulator.jar [--audit|--audit-named]');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
function snapshot(){
  assert.equal(git('branch','--show-current'),'develop');
  const files=git('ls-files','-z','--cached','--others','--exclude-standard','--',
    'scripts','src','firestore.rules','*.json','*.lock','*.ts','*.tsx','*.mjs','*.cjs');
  const digest=createHash('sha256');
  for(const path of files.split('\0').filter(Boolean).sort()){
    digest.update(path+'\0').update(createHash('sha256').update(readFileSync(path)).digest());
  }
  return {base:git('rev-parse','HEAD'),source:digest.digest('hex'),dirty:Boolean(git('status','--porcelain'))};
}
const start=snapshot();
const report=(phase,data)=>console.log(JSON.stringify({phase,at:new Date().toISOString(),...data}));
report('start',start);
function execute(args){
  return spawnSync(process.execPath,args,{encoding:'utf8',timeout:300000,maxBuffer:8*1024*1024,
    env:{...process.env,GOMAXPROCS:'2',GOMEMLIMIT:'400MiB'},windowsHide:true});
}
function run(phase,args){
  const result=execute(args);
  if(result.status!==0) {
    report(phase,{ok:false,exit:result.status,reason:result.error?.code??result.signal});
    throw Error('Run the failing step separately for local diagnostics: '+phase);
  }
  return result.stdout;
}
run('types',['node_modules/typescript/bin/tsc','--noEmit']);
report('types',{ok:true});
run('lint',['node_modules/eslint/bin/eslint.js','firestore.rules']);
report('lint',{ok:true});
const tests=run('tests',['-r','./scripts/orders-lot1/loopback-only.cjs','-r','./scripts/orders-lot1/http-memory.cjs',
  '--import','tsx','--test','--test-reporter=tap','--test-concurrency=1','src/utils/*.test.ts',
  'scripts/orders-lot1/*.test.ts','scripts/orders-lot1/finance.test.mjs']);
const count=Number(tests.match(/^# tests (\d+)/m)?.[1]);
assert.ok(count>0 && Number(tests.match(/^# pass (\d+)/m)?.[1])===count);
report('tests',{passed:count});
const rules=run('rules',['scripts/orders-lot1/embedded-rules.mjs',java,jar]);
const total=Number(rules.match(/^PASS (\d+)/m)?.[1]);
assert.ok(total>0);
report('rules',{passed:total});
const operator=run('syntheticOperator',['scripts/orders-lot1/embedded-rules.mjs',java,jar,'--synthetic-operator']);
const additional=Number(operator.match(/^PASS OPERATOR (\d+)/m)?.[1]);
assert.ok(additional>=48);
report('syntheticOperator',{additional});
assert.deepEqual(snapshot(),start,'Source changed during verification');
if(mode==='--audit' || named){
  const outcomes=[];
  for(const name of Object.keys(scenarios)){
    const flags=name==='simulatedOperator'?[]:['--'+name];
    if(named)flags.unshift('--named');
    const result=execute(['scripts/orders-lot1/finance-emulator.mjs',java,jar,...flags]);
    const evidence=financeEvidence(name,result,named);
    report('finance',{name,database:named?'etopup-fixtures':'(default)',...evidence});
    outcomes.push(evidence.outcome);
    assert.deepEqual(snapshot(),start,'Source changed during audit');
  }
  const exit=outcomes.includes('error')?1:outcomes.includes('blocked')?2:0;
  report('complete',{...start,scope:named?'local-audit-named':'local-audit',exit});
  process.exitCode=exit;
}else report('complete',start);
