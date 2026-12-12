// Only synthetic accounts in empty local emulators. No external SMS, real sessions or IAM.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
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
  const incident='a'.repeat(64),order='b'.repeat(64);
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
  batch.create(ref('ordersOperatorPolicies'),{read:['demo'],denyScopes:[],denyOrders:[]});
  batch.create(db.collection('demoProofConflicts').doc(incident),{orderId:order,orderVersion:'v1',scope:'demo',
    currency:'USD',kind:'conflict',priority:'critical',status:'open',version:1});
  batch.create(db.collection('ordersCommercialRegistry').doc(order),{verified:true,state:'verified',version:'v1',
    scopeId:'demo',entityId:scope.entity,marketId:scope.market,regionId:scope.region});
  batch.create(db.collection('ordersReadPartitions').doc('demo').collection('rows').doc(order),
    {scopeId:'demo',total:{currency:'USD',amount:'12.00'}});
  await batch.commit();
  const api=express();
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
    console.log('PASS A1 Auth MFA, concurrent grants, CMS, finance, incidents, scope change, revocation and private audit');
  }finally{server.close();}
}
try{await exercise();}finally{await db.terminate();await deleteApp(app);}
