import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutTarget, validStoredTarget} from '../../src/server/checkoutEvidence.ts';

test('a target must fit the entire order field after JSON escaping',()=>{
  const spec={requiresTarget:true,targetSchema:[],targetFields:['a','b','c']};
  const input={a:'x'.repeat(160),b:'y'.repeat(160),c:'"'};
  input.c+='z'.repeat(400-JSON.stringify(input).length);
  const {targetPayloadJson}=checkoutTarget(input,spec);
  assert.equal(targetPayloadJson.length,400);
  assert.deepEqual(JSON.parse(targetPayloadJson),input);
  assert.equal(validStoredTarget(targetPayloadJson),true);
  input.c+='z';
  assert.throws(()=>checkoutTarget(input,spec),{code:'invalid_target_payload'});
  assert.equal(validStoredTarget(JSON.stringify(input)),false);
});

test('catalog target schema requires every field, allowed choices and exact keys',()=>{
  const spec={requiresTarget:true,targetFields:[],targetSchema:[
    {key:'player',label:'Player',type:'text' as const,minLength:3,maxLength:6},
    {key:'zone',label:'Zone',type:'select' as const,options:[{value:'a',label:'A'}]},
  ]};
  const valid={player:'123',zone:'a'};
  assert.deepEqual(checkoutTarget({...valid,player:' 123 '},spec).targetPayload,valid);
  for(const input of [null,[],{player:'123'},{...valid,zone:'b'},{...valid,player:123},
    {...valid,player:'12'},{...valid,player:'1234567'},{...valid,' player':'456'}]){
    assert.throws(()=>checkoutTarget(input,spec));
  }
  assert.equal(checkoutTarget(undefined,{requiresTarget:false,targetSchema:[],targetFields:[]}).targetPayloadJson,'');
  assert.equal(checkoutTarget({player_id:'abc'},{requiresTarget:true,targetSchema:[],targetFields:[]}).targetPayloadJson,
    '{"player_id":"abc"}');
});
