// Synthetic rehearsal only. No route, privileged login, persistent signing key or real account.
import './loopback-only.cjs';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as wait} from 'node:timers/promises';
import {once} from 'node:events';
import express from 'express';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {contentRouter} from '../../src/server/admin/contentRouter.ts';
import {campaignRouter} from '../../src/server/admin/campaignRouter.ts';
import {assets,contentPolicy,demoWorkspace,demoCampaign} from './demo-content.ts';
import {challengeBytes,recoveryFixture} from './owner-recovery.ts';

const projectId='demo-orders-lot1';
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
const app=initializeApp({projectId});
const db=getFirestore(app),auth=getAuth(app);
const uid='demo-owner';
const account=db.collection('demoContentPolicies').doc(uid);
const control=db.collection('demoOwnerRecovery').doc(uid);
const audit=control.collection('audit').doc('2');
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const owner=contentPolicy(uid);
owner.grants.push({effect:'deny',action:'cms.publish',scope:{}});
const locked={...owner,recovery:{locked:true,after:0}};
const open={subject:hash(uid),epoch:1,hold:false,phase:'locked'};

async function rehearse(){
  const email=uid+'@example.test';
  const secret=randomBytes(32).toString('hex');
  // Only create fresh records. Never reuse or overwrite an existing fixture.
  await auth.createUser({uid,email,emailVerified:true,password:secret});
  const batch=db.batch();
  batch.create(account,locked);
  batch.create(control,open);
  batch.create(db.collection('demoContent').doc('studio'),demoWorkspace());
  batch.create(db.collection('demoCampaigns').doc('demo-sale'),demoCampaign(Date.now()));
  await batch.commit();
  async function login(){
    const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email,password:secret,returnSecureToken:true})});
    assert.equal(response.status,200);
    return (await response.json()).idToken as string;
  }
  const old=await login();
  const api=express();
  api.use('/studio',contentRouter(auth,db,assets));
  api.use('/campaigns',campaignRouter(auth,db));
  const server=api.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const addr=server.address();
    assert.ok(addr&&typeof addr!=='string');
    const status=async(token:string,path:string,expected:number)=>{
      const response=await fetch('http://127.0.0.1:'+addr.port+path,{headers:{authorization:'Bearer '+token}});
      assert.equal(response.status,expected,path);
      await response.body?.cancel();
    };
    for(const path of ['/studio','/campaigns/demo-sale']) await status(old,path,403);
    const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519');
    const verifier=recoveryFixture(uid,a.publicKey,b.publicKey);
    const state={owner,locked:true,epoch:1,hold:false};
    const request=verifier.begin(state,Date.now());
    const bytes=challengeBytes(request);
    const proof={owner:sign(null,bytes,a.privateKey),reviewer:sign(null,bytes,b.privateKey)};
    const {audit:decision}=verifier.finish(state,proof,Date.now());
    // Persist only the verified decision. Recheck eligibility on every transaction retry.
    async function stage(){
      await db.runTransaction(async tx=>{
        const [profile,record]=await tx.getAll(account,control);
        assert.deepEqual(profile.data(),locked);
        assert.deepEqual(record.data(),open);
        assert.ok(Date.now()<request.expires);
        tx.update(control,{phase:'pending',decision,expires:request.expires});
      });
    }
    const attempts=await Promise.allSettled([stage(),stage()]);
    assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
    await status(old,'/studio',403);
    // A separate runtime resumes using Firestore, without signatures, private keys or session.
    await promisify(execFile)(process.execPath,['--require','./scripts/orders-lot1/loopback-only.cjs',
      '--import','tsx',process.argv[1],'--resume'],{timeout:45000});
    await assert.rejects(resume(),/pending/);
    await assert.rejects(auth.verifyIdToken(old,true),{code:'auth/id-token-revoked'});
    await status(old,'/studio',401);
    const policy=(await account.get()).data()!;
    assert.deepEqual(policy.grants,owner.grants);
    assert.equal(policy.version,2);
    assert.equal(policy.revoked,false);
    await wait(Math.max(0,policy.recovery.after+1100-Date.now()));
    const fresh=await login();
    await status(fresh,'/studio',200);
    await status(fresh,'/campaigns/demo-sale',200);
    await status(fresh,'/studio?view=release',403);
    for(const ref of [control,audit,account]){
      const response=await fetch('http://127.0.0.1:8080/v1/projects/'+projectId+'/databases/(default)/documents/'+ref.path,
        {headers:{authorization:'Bearer '+fresh}});
      assert.equal(response.status,403);
    }
    const entry=(await audit.get()).data();
    assert.equal(entry?.challenge,decision.challenge);
    assert.doesNotMatch(JSON.stringify(entry),/nonce|demo-owner|signature|token/i);
    console.log('PASS A1 concurrent reservation, process restart, Auth revocation, fresh CMS and campaign session, retained deny, REST 403');
  }finally{server.close();}
}

async function resume(){
  const pending=(await control.get()).data()!;
  assert.equal(pending.phase,'pending');
  const {decision,expires}=pending;
  assert.deepEqual(pending,{...open,phase:'pending',decision,expires});
  assert.equal(decision.subject,open.subject);
  assert.equal(decision.action,'fixture-recovery');
  assert.equal(decision.version,2);
  assert.match(decision.challenge,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(expires)&&Number.isSafeInteger(decision.at)&&
    decision.at<=Date.now()&&expires<=decision.at+300000&&Date.now()<expires);
  // Claim once before the Auth side effect. A crash during revocation leaves the account locked.
  const revoking={...pending,phase:'revoking'};
  await db.runTransaction(async tx=>{
    const [profile,record]=await tx.getAll(account,control);
    assert.deepEqual(profile.data(),locked);
    assert.deepEqual(record.data(),pending);
    assert.ok(Date.now()<expires);
    tx.set(control,revoking);
  });
  // The emulator records revocation to the second. Never unlock on an unconfirmed cutoff.
  await wait(Math.max(0,decision.at+1100-Date.now()));
  await auth.revokeRefreshTokens(uid);
  const user=await auth.getUser(uid);
  const cutoff=Date.parse(user.tokensValidAfterTime??'');
  assert.ok(!user.disabled&&user.emailVerified&&cutoff>decision.at);
  await db.runTransaction(async tx=>{
    const [profile,record]=await tx.getAll(account,control);
    assert.deepEqual(profile.data(),locked);
    assert.deepEqual(record.data(),revoking);
    const now=Date.now();
    assert.ok(now<expires&&cutoff<=now);
    tx.update(account,{version:decision.version,recovery:{locked:false,after:now}});
    tx.set(control,{...open,phase:'completed',epoch:2});
    tx.create(audit,{...decision,cutoff,completed:now});
  });
}
try{
  if(process.argv[2]==='--resume'){
    const workers=await Promise.allSettled([resume(),resume()]);
    assert.equal(workers.filter(x=>x.status==='fulfilled').length,1);
  }
  else await rehearse();
}finally{await db.terminate();await deleteApp(app);}
