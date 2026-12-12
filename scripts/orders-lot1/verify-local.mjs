// Run from the repository root. Requires local dependencies, JRE 21 and the pinned emulator.
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const [, ,java,jar]=process.argv;
assert.equal(process.versions.node.split('.')[0],'22');
assert.ok(java&&jar,'Usage: node scripts/orders-lot1/verify-local.mjs java emulator.jar');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
function snapshot(){
  assert.equal(git('branch','--show-current'),'develop');
  const files=git('ls-files','-z','--cached','--others','--exclude-standard','--',
    'scripts','src','firestore.rules','*.json','*.lock','*.ts','*.tsx','*.mjs','*.cjs');
  const digest=createHash('sha256');
  for(const path of files.split('\0').filter(Boolean)){
    digest.update(path+'\0').update(createHash('sha256').update(readFileSync(path)).digest());
  }
  return {base:git('rev-parse','HEAD'),source:digest.digest('hex'),dirty:Boolean(git('status','--porcelain'))};
}
const start=snapshot();
const report=(phase,data)=>console.log(JSON.stringify({phase,at:new Date().toISOString(),...data}));
report('start',start);
function run(phase,args){
  const result=spawnSync(process.execPath,args,{encoding:'utf8',timeout:300000,maxBuffer:8*1024*1024,
    env:{...process.env,GOMAXPROCS:'2',GOMEMLIMIT:'400MiB'},windowsHide:true});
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
report('complete',start);
