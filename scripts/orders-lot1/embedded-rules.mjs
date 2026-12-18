// Include direct denials for the scoped audit projection.
// Firestore emulator 1.22.0, JRE 21. Invoke the embedded router with the repository rules.
// Emit a small JVM test class because the bundled runtime does not include javac.
// No listener, network client, credentials or real identity. The optional second run
// substitutes a synthetic allowlist in a temporary file for the privileged scenarios.
import { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { delimiter } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
const require=createRequire(import.meta.url);
const proto=require('../../node_modules/@google-cloud/firestore/build/protos/firestore_v1_proto_api.js').google.firestore.v1;

const [java,jar,mode,dbFlag,...extra]=process.argv.slice(2);
assert.ok(extra.length===0 && (dbFlag===undefined || dbFlag==='--default'));
const databaseId=dbFlag==='--default'?'(default)':'etopup-fixtures';
const referral=mode==='--referral-trial' || mode==='--referral-operator-trial';
const combined=referral || mode==='--combined-trial' || mode==='--combined-operator-trial';
const guardedOperator=mode==='--referral-operator-trial' || mode==='--combined-operator-trial' || mode==='--stripe-guard-operator-trial';
const guarded=mode==='--stripe-guard-trial' || guardedOperator;
const candidate=mode==='--a4';
const trial=candidate || combined || mode==='--loyalty-trial' || guarded;
assert.ok(mode===undefined || mode==='--synthetic-operator' || trial);
const operator=mode==='--synthetic-operator' || guardedOperator;
assert.ok(java && jar && jar.endsWith('cloud-firestore-emulator-v1.22.0.jar'));
assert.equal(createHash('sha256').update(readFileSync(jar)).digest('hex'),'9b6498b7f62714d67f48f59b3818883cd682dbcd46b9f59511de81c97bb5166c','Unexpected emulator artifact');
const u2=n=>[n>>8&255,n&255],u4=n=>[...u2(n>>>16),...u2(n)];
const pool=[],ids=new Map(),code=[],catches=[];
function constant(...bytes){
  const id=bytes.join(',');
  if(!ids.has(id)) ids.set(id,pool.push(bytes));
  return ids.get(id);
}
const utf=s=>constant(1,...u2(Buffer.byteLength(s)),...Buffer.from(s));
const cls=s=>constant(7,...u2(utf(s)));
const type=s=>'L'+s+';';
const emit=(...bytes)=>code.push(...bytes);
const string=s=>emit(19,...u2(constant(8,...u2(utf(s)))));
function member(op,owner,name,sig){
  const nt=constant(12,...u2(utf(name)),...u2(utf(sig)));
  emit(op,...u2(constant(op===178?9:10,...u2(cls(owner)),...u2(nt))));
}
const call=(owner,name,sig)=>member(182,owner,name,sig);
const stat=(owner,name,sig)=>member(184,owner,name,sig);
const field=(owner,name)=>member(178,owner,name,type(owner));
const init=owner=>stat(owner,'newBuilder','()'+type(owner+'$Builder'));
const build=owner=>call(owner+'$Builder','build','()'+type(owner));
const set=(owner,name,value)=>{ string(value);call(owner+'$Builder',name,'(Ljava/lang/String;)'+type(owner+'$Builder')); };
const print=()=>member(178,'java/lang/System','out','Ljava/io/PrintStream;');
const line=()=>call('java/io/PrintStream','println','(Ljava/lang/Object;)V');
const root='com/google/cloud/datastore/emulator/';
const cfg=root+'impl/config/FirestoreEmulatorConfig',builder=cfg+'$Builder';
const router=root+'impl/firestore/CloudFirestoreV1Router';
const keys=root+'firestore/FirestoreEmulatorMetadataKeys',ctx='io/grpc/Context';
const source='com/google/firebase/rules/v1/Source', file='com/google/firebase/rules/v1/File';
const prefix='com/google/firestore/v1/';
const project='demo-et-isolated', database='projects/'+project+'/databases/'+databaseId+'/documents';
const exception='com/google/cloud/datastore/core/exception/DatastoreException';
const errorCode='com/google/apphosting/datastore/DatastoreV3Pb$Error$ErrorCode';

// new CloudFirestoreV1Router(config with explicit Source and projectId)
emit(187,...u2(cls(router)),89);
stat(cfg,'builder','()'+type(builder));
string(project);call(builder,'projectId','(Ljava/lang/String;)'+type(builder));
init(source);init(file);set(file,'setName','firestore.rules');
emit(187,...u2(cls('java/io/File')),89);string('firestore.rules');
member(183,'java/io/File','<init>','(Ljava/lang/String;)V');
call('java/io/File','toPath','()Ljava/nio/file/Path;');
stat('java/nio/file/Files','readString','(Ljava/nio/file/Path;)Ljava/lang/String;');
call(file+'$Builder','setContent','(Ljava/lang/String;)'+type(file+'$Builder'));
build(file);
call(source+'$Builder','addFiles','('+type(file)+')'+type(source+'$Builder'));
build(source);
call(builder,'defaultRules','('+type(source)+')'+type(builder));
call(builder,'build','()'+type(cfg));
member(183,router,'<init>','('+type(cfg)+')V');
emit(76); // local 1 = router

const expected=[], labels=[];
let principal='anonymous';
function check(path,expect,write=false) {
  const parts=path.split('/');
  const id=parts.pop(),collection=parts.pop();
  const parent=[database,...parts].join('/');
  labels.push([principal,write?'create':'get',path].join(' '));
  expected.push(expect);
  const op=write?'createDocument':'getDocument';
  const data=write?{parent,collectionId:collection,documentId:id,document:{}}:{name:database+'/'+path};
  request(op,data);
}
function commit(writes,expect){
  labels.push([principal,'commit',...writes.map(w=>w.update?.name??w.delete)].join(' '));
  expected.push(expect);
  request('commit',{database:database.slice(0,-'/documents'.length),writes});
}
function request(op,data){
  const name=op[0].toUpperCase()+op.slice(1)+'Request';
  const message=proto[name];
  const payload=message.encode(message.fromObject(data)).finish();
  emit(43);
  stat('java/util/Base64','getDecoder','()Ljava/util/Base64$Decoder;');
  string(Buffer.from(payload).toString('base64'));
  call('java/util/Base64$Decoder','decode','(Ljava/lang/String;)[B');
  stat(prefix+name,'parseFrom','([B)'+type(prefix+name));
  const start=code.length;
  call(router,op,'('+type(prefix+name)+')'+type(prefix+(op==='commit'?'CommitResponse':'Document')));
  const end=code.length;
  emit(87);print();string('SUCCESS');line();
  const jump=code.length;emit(167,0,0);
  catches.push(...u2(start),...u2(end),...u2(code.length),...u2(cls(exception)));
  emit(77);print();emit(44);call(exception,'getErrorCode','()'+type(errorCode));line();
  code.splice(jump+1,2,...u2(code.length-jump));
}
function identity(uid,verified){
  principal=uid+(verified?' verified':' unverified');
  const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const token=encode({alg:'none',typ:'JWT'})+'.'+encode({sub:uid,user_id:uid,email_verified:verified,
    email:uid+'@example.test',aud:project,iss:'https://securetoken.google.com/'+project,
    iat:Math.floor(Date.now()/1000)-60,exp:Math.floor(Date.now()/1000)+900,firebase:{sign_in_provider:'password'}})+'.';
  stat(ctx,'current','()'+type(ctx));
  field(keys,'AUTHORIZATION');call(keys,'contextKey','()Lio/grpc/Context$Key;');
  string('Bearer '+token);
  call(ctx,'withValue','(Lio/grpc/Context$Key;Ljava/lang/Object;)Lio/grpc/Context;');
  call(ctx,'attach','()Lio/grpc/Context;');emit(87);
}
const denied='PERMISSION_DENIED',missing='NOT_FOUND';
check('storeSettings/public',missing);
check('clients/demoA',denied);
check('paymentConfig/stripe',denied);
check('promoCodes/DEMO',denied);
check('clientWallets/demoA_USD',denied,true);
identity('demoA',false);
check('promoCodes/DEMO',denied);
check('clients/demoA',denied);
identity('demoA',true);
check('promoCodes/DEMO',missing);
const coupon={
  update:{name:database+'/promoCodes/DEMO',fields:{
    code:{stringValue:'DEMO'},discountType:{stringValue:'percent'},discountValue:{integerValue:10},
    currency:{stringValue:'USD'},minOrderAmount:{integerValue:5},maxUses:{integerValue:3},
    usedCount:{integerValue:0},active:{booleanValue:true},lastOrderId:{stringValue:''}
  }},
  updateTransforms:['createdAt','updatedAt'].map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))
};
commit([coupon],denied);
check('promoCodes/DEMO',missing);
check('clients/demoA',missing);
check('clients/demoB',denied);
check('clientWallets/demoA_USD',missing);
check('clientWallets/demoB_USD',denied);
for(const collection of ['paymentConfig','demoReceipts','demoProofEvents','demoContentPolicies',
  'demoRefundBlocks','demoRefundPolicies','demoRefundEvidence','demoRefundCases','demoRefundIntents','demoRefundLedger',
  'demoFinancePolicies','ordersOperatorPolicies','ordersCommercialRegistry','demoContent',
  'demoNoticeQueue','demoProofConflicts','demoPaymentClaims','catalogOperatorPolicies','catalogFixtureSupply',
  'demoIncidentPreferences','demoIncidentPolicies','demoIncidentEvidence','demoRoleManagers','demoRoleTargets','demoOwnerRecovery','demoAuditScopes','demoAuditPolicies',
  'demoCampaigns','demoAudience','demoSupplyFeeds','adminRoles','roleAuditLogs','ordersReadPartitions','ordersCommercialAudit']){
  check(collection+'/demoA',denied);
  check(collection+'/demoA',denied,true);
}
for (const collection of ['clientOrders','clientLedger','stripeTransactions','clientDeposits','clientWallets'])
  check(collection+'/demoA_USD',denied,true);
check('demoProofConflicts/demo-a/reminders/assigned',denied);
check('demoProofConflicts/demo-a/reminders/assigned',denied,true);
for(const name of ['demoContentPolicies','demoFinancePolicies','demoIncidentPolicies']){
  check(name+'/demo-a/audit/3',denied);
  check(name+'/demo-a/audit/3',denied,true);
}
check('demoAuditScopes/demo-a/events/demo-event',denied);
check('demoAuditScopes/demo-a/events/demo-event',denied,true);
check('demoOwnerRecovery/demo-a/audit/2',denied);
check('demoOwnerRecovery/demo-a/audit/2',denied,true);
check('demoRefundCases/demo-a/audit/2',denied);
check('demoRefundCases/demo-a/audit/2',denied,true);
for(const step of ['in-progress','delivered']){
  const path='demoDeliveryEvidence/demo-a/steps/'+step;
  check(path,denied);
  check(path,denied,true);
}
check('demoCampaigns/demo-a/events/demoA',denied);
check('demoCampaigns/demo-a/events/demoA',denied,true);
const wallet=(uid,currency,balance=0)=>({
  update:{name:database+'/clientWallets/'+uid+'_'+currency,fields:{
    ownerUid:{stringValue:uid},currency:{stringValue:currency},balance:{integerValue:balance}}},
  updateTransforms:['createdAt','updatedAt'].map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))
});
const credit=(uid,currency)=>({
  update:{name:database+'/clientWallets/'+uid+'_'+currency,fields:{
    balance:{integerValue:1},lastTxId:{stringValue:'fixture-only'}}},
  updateMask:{fieldPaths:['balance','lastTxId']},
  updateTransforms:[{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'}]
});
const currencies=['USD','HTG','DOP'];
commit([wallet('demoA','USD',1)],denied);
commit([wallet('demoB','USD')],denied);
commit([wallet('demoA','EUR')],denied);
commit([wallet('demoA','USD'),coupon],denied);
check('clientWallets/demoA_USD',missing);
commit(currencies.map(c=>wallet('demoA',c)),'SUCCESS');
for (const c of currencies) {
  check('clientWallets/demoA_'+c,'SUCCESS');
  commit([credit('demoA',c)],denied);
  commit([{delete:database+'/clientWallets/demoA_'+c}],denied);
}
// Negative controls for manual operations. The fixture has no approved order or points balance.
const ledger=(currency,type)=>({
  update:{name:database+'/clientLedger/fixture-only',fields:{
    ownerUid:{stringValue:'demoA'},currency:{stringValue:currency},type:{stringValue:type},
    direction:{stringValue:'CREDIT'},amount:{integerValue:1},balanceBefore:{integerValue:0},
    balanceAfter:{integerValue:1},reference:{stringValue:'demo-order'},
    descriptionFr:{stringValue:'Simulation'},descriptionEs:{stringValue:'Simulación'}
  }},
  updateTransforms:[{fieldPath:'createdAt',setToServerValue:'REQUEST_TIME'}]
});
for(const currency of currencies) {
  for(const type of ['REFUND','LOYALTY_CONVERSION']){
    commit([ledger(currency,type)],denied);
    commit([credit('demoA',currency),ledger(currency,type)],denied);
  }
}
// Historical submitDepositRequest omits kind. A pending request cannot authorize a credit.
function pendingDeposit(currency, overrides={}) {
  const data={ownerUid:'demoA',clientEmail:'demoA@example.test',clientName:'Demo',
    methodId:'demo-manual',methodName:'Demo',currency,grossAmount:10,feeAmount:1,
    netCreditAmount:9,paymentRef:'demo-ref',senderName:'Demo',note:'',status:'EN_ATTENTE',
    adminNote:'',...overrides};
  return {
    update:{name:database+'/clientDeposits/demo-'+currency,
      fields:Object.fromEntries(Object.entries(data).map(([k,v])=>
        [k,typeof v==='number'?{integerValue:v}:{stringValue:v}]))},
    updateTransforms:['createdAt','updatedAt'].map(fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'}))
  };
}
for (const c of currencies) {
  for(const change of [{status:'APPROUVE'},{methodId:'stripe-gateway'},{kind:'gateway'},
      {ownerUid:'demoB'},{adminNote:'approved'},{netCreditAmount:11}])
    commit([pendingDeposit(c,change)],denied);
  commit([pendingDeposit(c),credit('demoA',c)],denied);
  // The successful create also checks rollback of the preceding mixed batch.
  commit([pendingDeposit(c)],'SUCCESS');
  check('clientDeposits/demo-'+c,'SUCCESS');
  commit([pendingDeposit(c)],denied);
  const approval=pendingDeposit(c,{status:'APPROUVE'});
  approval.updateMask={fieldPaths:['status','adminNote']};
  approval.updateTransforms=approval.updateTransforms.filter(t=>t.fieldPath==='updatedAt');
  commit([approval],denied);
  commit([{delete:database+'/clientDeposits/demo-'+c}],denied);
}
identity('demoB',true);
for(const c of currencies) check('clientDeposits/demo-'+c,denied);
for(const c of currencies) {
  check('clientWallets/demoA_'+c,denied);
  commit([credit('demoA',c)],denied);
}
commit([wallet('demoB','USD'),credit('demoA','USD')],denied);
check('clientWallets/demoB_USD',missing);
commit([wallet('demoB','USD')],'SUCCESS');
check('clientWallets/demoB_USD','SUCCESS');
check('clients/demoA',denied);
check('clients/demoB',missing);
const baseline=expected.length;
if(candidate){
  for(const c of currencies){
    const foreign='clientWallets/demoA_'+c;
    commit([{delete:database+'/'+foreign}],denied);
    commit([credit('demoB','USD'),credit('demoA',c)],denied);
    const changed=credit('demoB','USD');
    changed.update.fields.ownerUid={stringValue:'demoA'};
    changed.update.fields.currency={stringValue:c};
    changed.updateMask.fieldPaths.push('ownerUid','currency');
    commit([changed],denied);
    check(foreign,denied);
  }
  check('clientWallets/demoB_USD','SUCCESS');
}
if(operator){
  const {depositChecks}=await import('./deposit-rules.mjs');
  await depositChecks({database,identity,commit,check,pendingDeposit,currencies,denied});
}
emit(3);stat('java/lang/System','exit','(I)V');emit(177);
const self=cls('RuleChecks'),parent=cls('java/lang/Object');
const main=utf('main'),sig=utf('([Ljava/lang/String;)V'),attribute=utf('Code');
const body=[...u2(16),...u2(3),...u4(code.length),...code,...u2(catches.length/8),...catches,...u2(0)];
const bytes=Buffer.from([202,254,186,190,0,0,0,49,...u2(pool.length+1),...pool.flat(),
  ...u2(33),...u2(self),...u2(parent),...u2(0),...u2(0),...u2(1),...u2(9),...u2(main),...u2(sig),
  ...u2(1),...u2(attribute),...u4(body.length),...body,...u2(0)]);
const dir=mkdtempSync(join(tmpdir(),'et-rules-')),output=join(dir,'RuleChecks.class');
const tempRules=join(dir,'firestore.rules');
try {
  if(trial || operator){
    let local=readFileSync('firestore.rules','utf8');
    if(candidate){
      const file=readFileSync('firestore.a4.rules','utf8');
      assert.ok(file===(await import('./loyalty-trial.mjs')).referralTrial(local),'Candidate drift');
      local=file;
    }
    if(referral)local=(await import('./loyalty-trial.mjs')).referralTrial(local);
    else if(combined)local=(await import('./loyalty-trial.mjs')).combinedTrial(local);
    if(operator){
      const simulated=local.replace(/function isAdmin\(\) \{[^}]+\}/,block=>
        block.replace(/'[^'\s]+@[^'\s]+'/g,"'demoOperator@example.test'"));
      assert.ok(simulated!==local);
      local=simulated;
    }
    if(trial && !combined && !candidate){
      const {prioritizeLoyalty,stripeGuardTrial}=await import('./loyalty-trial.mjs');
      local=guarded?stripeGuardTrial(local):prioritizeLoyalty(local);
    }
    writeFileSync(tempRules,local,{flag:'wx',mode:0o600});
  }
  writeFileSync(output,bytes,{flag:'wx'});
  const result=spawnSync(java,['-Xms32m','-Xmx320m','-XX:ActiveProcessorCount=2','-Duser.language=en','-Duser.country=US','-cp',dir+delimiter+resolve(jar),'RuleChecks'],{cwd:operator||trial?dir:process.cwd(),encoding:'utf8',timeout:90000});

  if(result.status!==0) console.error(result.stderr.split('\n').filter(line=>line.startsWith('Exception in thread')).map(x=>x.split(':')[0]));
  if(result.status!==0) throw Error(result.error?.message??'Emulator failed at '+labels[result.stdout.trim().split(/\r?\n/).filter(Boolean).length]+' (exit '+result.status+')');
  const actual=result.stdout.trim().split(/\r?\n/);
  console.log('Results',Object.fromEntries([...new Set(actual)].map(x=>[x,actual.filter(y=>x===y).length])));
  assert.equal(actual.length,expected.length);
  actual.forEach((result,i)=>assert.equal(result,expected[i],labels[i]));
  console.log(guardedOperator?'PASS TRIAL OPERATOR':operator?'PASS OPERATOR':trial?'PASS TRIAL':'PASS',operator?expected.length-baseline:expected.length);
} finally {
  for(const path of [output,tempRules]){
    try{unlinkSync(path)}catch(error){if(error.code!=='ENOENT')throw error}
  }
  rmdirSync(dir);
}
