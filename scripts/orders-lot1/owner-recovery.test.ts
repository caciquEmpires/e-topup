import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {authorize} from '../../src/server/admin/access.ts';
import {contentPolicy,demoScope} from './demo-content.ts';
import {challengeBytes,recoveryFixture} from './owner-recovery.ts';

test('isolated owner recovery requires two keys, no hold, unchanged version and a single-use challenge',()=>{
  const owner=generateKeyPairSync('ed25519'), reviewer=generateKeyPairSync('ed25519');
  const uid='demo-owner';
  const state={owner:contentPolicy(uid),locked:true,epoch:1,hold:false};
  state.owner.grants.push({effect:'deny',action:'cms.publish',scope:{}});
  assert.throws(()=>recoveryFixture(uid,owner.publicKey,owner.publicKey));
  const fixture=recoveryFixture(uid,owner.publicKey,reviewer.publicKey);
  const begin=()=>{
    const request=fixture.begin(state,100);
    const bytes=challengeBytes(request);
    return {owner:sign(null,bytes,owner.privateKey),reviewer:sign(null,bytes,reviewer.privateKey)};
  };
  for(const change of [{hold:true},{locked:false},{epoch:2},{owner:{...state.owner,revoked:true}},
      {owner:{...state.owner,uid:'demo-other'}},{owner:{...state.owner,version:2}}]) {
    const proof=begin();
    assert.throws(()=>fixture.finish({...state,...change},proof,101));
    assert.throws(()=>fixture.finish(state,proof,102));
  }
  for(const at of [99,300100]) assert.throws(()=>fixture.finish(state,begin(),at));
  const one=begin();
  assert.throws(()=>fixture.finish(state,{...one,reviewer:one.owner},101));
  const replaced=begin();begin();
  assert.throws(()=>fixture.finish(state,replaced,101));
  const cancelled=begin();fixture.cancel();
  assert.throws(()=>fixture.finish(state,cancelled,101));
  const valid=begin();
  const {next,audit}=fixture.finish(state,valid,101);
  assert.equal(state.locked,true);
  assert.equal(next.locked,false);
  assert.deepEqual(next.owner.grants,state.owner.grants);
  assert.doesNotMatch(JSON.stringify(audit),/demo-owner|nonce|signature/);
  assert.throws(()=>fixture.finish(state,valid,102));
  assert.throws(()=>fixture.begin(state,103));
  assert.throws(()=>authorize(next.owner,{uid,version:1},'cms.edit',demoScope,102));
  authorize(next.owner,{uid,version:2},'cms.edit',demoScope,102);
  assert.throws(()=>authorize(next.owner,{uid,version:2},'cms.publish',demoScope,102));
});
