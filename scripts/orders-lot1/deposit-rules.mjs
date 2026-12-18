// Convert the actual approval callback's synthetic writes into Firestore V1 commits.
import assert from 'node:assert/strict';
import {fixture} from './finance-fixture.mjs';

function field(value) {
  if(typeof value==='string')return {stringValue:value};
  if(typeof value==='boolean')return {booleanValue:value};
  assert.ok(Number.isSafeInteger(value));
  return {integerValue:value};
}

export async function depositChecks({database,identity,commit,check,pendingDeposit,currencies,denied}) {
  for(const currency of currencies){
    const {approve,rows,writes}=fixture();
    const id='demo-'+currency;
    const data=pendingDeposit(currency).update.fields;
    const deposit={id,updatedAtIso:'2026-12-01T00:00:00.000Z',...Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.stringValue??v.integerValue]))};
    rows.set('clientDeposits/'+id,{...deposit,updatedAt:deposit.updatedAtIso});
    rows.set('clientWallets/demoA_'+currency,{ownerUid:'demoA',currency,balance:0});
    await approve(deposit,'Demo');
    assert.equal(writes.length,4);
    const batch=writes.map(({key,values,merge})=>{
      const fields={},updateTransforms=[];
      for(const [name,value] of Object.entries(values)){
        if(name==='createdAt'||name==='updatedAt')updateTransforms.push({fieldPath:name,setToServerValue:'REQUEST_TIME'});
        else fields[name]=field(value);
      }
      return {update:{name:database+'/'+key,fields},updateTransforms,
        ...(merge?{updateMask:{fieldPaths:Object.keys(fields)}}:{})};
    });
    assert.equal(rows.get('clientWallets/demoA_'+currency).balance,9);
    identity('demoA',true);
    commit(batch,denied);
    identity('demoOperator',false);
    commit(batch,denied);
    identity('demoOperator',true);
    check('clientDeposits/'+id,'SUCCESS');
    check('clientWallets/demoA_'+currency,'SUCCESS');
    const broken=structuredClone(batch);
    broken.find(w=>w.update.name.includes('/clientNotifications/')).update.fields.kind.stringValue='invalid';
    commit(broken,denied);
    // Success requires that the denied batch left the pending request and immutable ledger intact.
    commit(batch,'SUCCESS');
    commit(batch,denied);
    const entry=writes.find(w=>w.key.startsWith('clientLedger/')).key;
    commit([{delete:database+'/'+entry}],denied);
    identity('demoA',true);
    for(const {key} of writes)check(key,'SUCCESS');
    identity('demoB',true);
    for(const {key} of writes)check(key,denied);
  }
}
