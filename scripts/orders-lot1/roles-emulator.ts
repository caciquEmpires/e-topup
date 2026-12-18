// Only synthetic accounts in empty local emulators. No external SMS, real sessions or IAM.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {auditRouter} from '../../src/server/admin/auditRouter.ts';
import {appendAudit,partition} from '../../src/server/admin/demoAudit.ts';
import {recordFixtureProof} from '../../src/server/orders/fixtureProof.ts';
import {createOrdersStore} from '../../src/server/orders/readOrders.ts';
import {event,policy} from './proof-fixture.ts';
import {randomBytes,createHmac,createHash} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {delegationRouter,effective,type Managed} from '../../src/server/admin/delegation.ts';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {fixtureFinance} from '../../src/server/admin/fixtureRouter.ts';
import {incidentRouter} from '../../src/server/orders/incidentRouter.ts';
import {assets,demoScope as scope,demoWorkspace} from './demo-content.ts';
import {demoWallets} from './demo-wallets.ts';

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
const projectId='demo-orders-lot1';
const app=initializeApp({projectId});
const auth=getAuth(app),db=getFirestore(app);
const issuer='demo-manager',target='demo-recipient';
const origin='http://127.0.0.1:9099';
async function session(uid:string,mfa:boolean){
  const email=uid+'@example.test',secret=randomBytes(32).toString('hex');
  await auth.createUser({uid,email,emailVerified:true,password:secret,...(mfa?{
    multiFactor:{enrolledFactors:[{factorId:'phone',phoneNumber:'+12025550127'}]}}:{})});
  async function post(path:string,data:object){
    const response=await fetch(origin+'/identitytoolkit.googleapis.com/'+path+'?key=demo',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    assert.equal(response.status,200,path);
    return response.json();
  }
  const first=await post('v1/accounts:signInWithPassword',{email,password:secret,returnSecureToken:true});
  if(!mfa) return first.idToken as string;
  const {mfaPendingCredential,mfaInfo}=first;
  const start=await post('v2/accounts/mfaSignIn:start',{mfaPendingCredential,mfaEnrollmentId:mfaInfo[0].mfaEnrollmentId});
  const sessionInfo=start.phoneResponseInfo.sessionInfo;
  const local=await fetch(origin+'/emulator/v1/projects/'+projectId+'/verificationCodes');
  assert.equal(local.status,200);
  const list=await local.json();
  const match=list.verificationCodes.find((value:{sessionInfo:string})=>value.sessionInfo===sessionInfo);
  assert.ok(match);
  const result=await post('v2/accounts/mfaSignIn:finalize',{mfaPendingCredential,
    phoneVerificationInfo:{sessionInfo,code:match.code}});
  assert.equal((await auth.verifyIdToken(result.idToken,true)).firebase.sign_in_second_factor,'phone');
  return result.idToken as string;
}

async function exercise(){
  const manager=await session(issuer,true),user=await session(target,false);
  const root=db.collection('demoRoleManagers').doc(issuer);
  const profile=db.collection('demoRoleTargets').doc(target);
  const ref=(name:string)=>db.collection(name).doc(target);
  const order=event.orderId,key=randomBytes(32);
  const conflict=Buffer.from(JSON.stringify({...event,paymentId:'other'}));
  const incident=createHash('sha256').update(conflict.toString('base64')).digest('hex');
  const send=(raw:Buffer)=>recordFixtureProof(db,raw,createHmac('sha256',key).update(raw).digest('hex'),key);
  const auditor=db.collection('demoAuditPolicies').doc(issuer);
  const rights={version:1,area:scope,revoked:false,grants:['audit.read','monitoring.read','automation.resume']
    .map(action=>({action,effect:'allow',scope}))};
  const roles=[
    ['editor','demoContentPolicies','/studio',403],
    ['analyst','demoFinancePolicies','/finance/wallets',403],
    ['reviewer','demoIncidentPolicies','/incidents/'+incident,404],
  ] as const;
  const batch=db.batch();
  batch.create(root,{uid:issuer,version:1,revoked:false,grants:['roles.manage','cms.edit','wallets.reconcile','incidents.manage']
    .map(action=>({action,effect:'allow',scope}))});
  batch.create(profile,{eligible:true,owner:false,scope});
  for(const [,collection] of roles) batch.create(ref(collection),{uid:target,version:1,grants:[],managed:true,revoked:false});
  batch.create(db.collection('demoContent').doc('studio'),demoWorkspace());
  batch.create(ref('ordersOperatorPolicies'),policy);
  batch.create(auditor,{...rights,uid:issuer});
  batch.create(db.collection('ordersCommercialRegistry').doc(order),{verified:true,state:'verified',version:'v1',
    kind:'server-checkout',source:'client',customerId:event.customer,evidenceId:event.checkout,
    scopeId:'demo',entityId:scope.entity,marketId:scope.market,regionId:scope.region});
  batch.create(db.collection('ordersReadPartitions').doc('demo').collection('rows').doc(order),
    {scopeId:'demo',source:'client',reference:'DEMO-02',customerId:event.customer,delivery:'pending',
      declaredPayment:'paid',total:{currency:'USD',amount:'12.00'}});
  await batch.commit();
  assert.equal(await send(Buffer.from(JSON.stringify(event))),'confirmed');
  assert.ok((await createOrdersStore(db).detail(target,'demo',order))?.receipt);
  assert.equal(await send(conflict),'review');
  assert.equal(await send(conflict),'review');
  const api=express();
  api.use('/audit',auditRouter(auth,db));
  api.use('/roles',delegationRouter(auth,db));
  api.use('/studio',contentRouter(auth,db,assets));
  api.use('/incidents',incidentRouter(auth,db));
  api.use('/finance',fixtureFinance(auth,uid=>db.runTransaction(async tx=>{
    const grant=await tx.get(db.collection('demoFinancePolicies').doc(uid));
    return {policy:await effective(db,tx,grant.data() as Managed,Date.now()),
      statements:demoWallets().filter(x=>x.scope.currency===scope.currency)};
  },{readOnly:true})));
  const server=api.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const base='http://127.0.0.1:'+address.port;
    async function call(path:string,token:string,body?:object){
      const response=await fetch(base+path,{headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      await response.body?.cancel();
      return response.status;
    }
    const read=async(path:string)=>{
      const response=await fetch(base+'/audit/'+path,{headers:{authorization:'Bearer '+manager}});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('cache-control'),'no-store');
      return response.json();
    };
    let review='missing';
    const resume=(version:number,token=manager)=>call('/audit/resume',token,{version,reason:'review-complete',confirm:true,review});
    assert.equal(await call('/audit/events',user),403);
    assert.equal(await call('/audit/events?scope=other',manager),400);
    assert.equal((await read('monitor')).state.active,1);
    assert.equal(await resume(1),409);
    for(const [role,collection,path,denied] of roles){
      const action=(operation:string,version:number)=>call('/roles/'+role+'/'+target,manager,
        {operation,version,until:Date.now()+60000});
      assert.equal(await call(path,user),denied);
      const results=await Promise.all([action('grant',1),action('grant',1)]);
      assert.deepEqual(results.sort(),[200,409]);
      assert.equal(await call(path,user),200);
      for(const [other,,url,status] of roles) if(other!==role) assert.equal(await call(url,user),status);
      if(role==='analyst') assert.equal(await call(path+'?format=csv',user),403);
      if(role==='editor') assert.equal(await call(path+'?view=release',user),403);
      if(role==='reviewer'){
        const proof='c'.repeat(64);
        await db.collection('demoIncidentEvidence').doc(proof).create({caseId:incident,version:3,orderVersion:'v1',verified:true});
        assert.equal(await call(path,user,{version:1,action:{type:'assign',uid:target}}),200);
        assert.equal(await call(path,user,{version:2,action:{type:'investigate'}}),200);
        assert.equal(await call(path,user,{version:3,action:{type:'resolve',proof}}),200);
      }
      await profile.update({scope:{...scope,market:'demo-other'}});
      assert.equal(await call(path,user),denied);
      await profile.update({scope});
      assert.equal(await action('revoke',2),200);
      assert.equal(await call(path,user),denied);
      const audit=ref(collection).collection('audit').doc('3');
      assert.equal((await audit.get()).get('action'),'revoke');
      const direct=await fetch('http://127.0.0.1:8080/v1/projects/'+projectId+'/databases/(default)/documents/'+audit.path,
        {headers:{authorization:'Bearer '+user}});
      assert.equal(direct.status,403);
    }
    const report=await read('monitor');
    const state=report.state;
    assert.equal(await resume(2),409);
    review=report.review;
    assert.ok(review);
    assert.equal(state.active,0);
    assert.equal(state.suspended,true);
    await ref('demoAuditPolicies').create({...rights,uid:target});
    assert.equal(await resume(2,user),403);
    assert.equal(await resume(1),409);
    assert.deepEqual((await Promise.all([resume(2),resume(2)])).sort(),[200,409]);
    assert.equal((await read('monitor')).state.suspended,false);
    const initial=await read('events');
    const actions=initial.items.map((item:{action:string})=>item.action);
    for(const action of ['payment.confirmed','receipt.read','incident.open','incident.resolve','automation.resume'])
      assert.equal(actions.filter((a:string)=>a===action).length,1);
    assert.equal(initial.items.length,13);
    assert.doesNotMatch(JSON.stringify(initial),/demo-manager|demo-recipient|customer|paymentId|nonce|eventKey/);
    await db.runTransaction(async tx=>{
      for(let i=0;i<18;i++) appendAudit(db,tx,scope,'cms.save',issuer,'studio',i);
      appendAudit(db,tx,{...scope,currency:'HTG'},'cms.publish',issuer,'studio',1);
    });
    const first=await read('events');
    const more='events?cursor='+first.next;
    const second=await read(more);
    assert.equal(first.items.length,25);
    assert.equal(second.items.length,6);
    assert.equal(second.next,null);
    const rows=[...first.items,...second.items];
    assert.deepEqual(rows.map(x=>x.at),rows.map(x=>x.at).sort((a,b)=>b-a));
    assert.equal(new Set(rows.map(x=>JSON.stringify(x))).size,31);
    assert.ok(!rows.some(x=>x.action==='cms.publish'));
    assert.equal(await call('/audit/'+more,user),409);
    assert.equal(await call('/audit/'+more+'z',manager),409);
    await auditor.update({version:2});
    assert.equal(await call('/audit/'+more,manager),409);
    await auditor.update({grants:[...rights.grants,{effect:'deny',action:'audit.read',scope:{}}]});
    assert.equal(await call('/audit/events',manager),403);
    await auditor.update({revoked:true});
    assert.equal(await call('/audit/monitor',manager),403);
    const journal=partition(db,scope);
    const sample=(await journal.collection('events').limit(1).get()).docs[0];
    for(const doc of [journal,sample.ref,auditor]){
      const direct=await fetch('http://127.0.0.1:8080/v1/projects/'+projectId+'/databases/(default)/documents/'+doc.path,
        {headers:{authorization:'Bearer '+manager}});
      assert.equal(direct.status,403);
    }
    console.log('PASS A2 masked journal, 25+6 scoped events, conflict, resolution, MFA resume, revocation, REST 403');
    console.log('PASS A1 Auth MFA, concurrent grants, CMS, finance, incidents, scope change, revocation and private audit');
  }finally{server.close();}
}
try{await exercise();}finally{await db.terminate();await deleteApp(app);}
