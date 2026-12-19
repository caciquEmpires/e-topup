import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Run the actual UI service against a network-free Firestore transaction double.
test('Réglages · reprise Firestore, absence, refus et mesures de lectures',async()=>{
  const {saveSettings:save,state,base,commercialFields}=await service();
  const current=commercialFields(base),draft={...base,promoBannerFr:'Version locale'};
  state.attempts=[current,{...current,promoBannerFr:'Version tierce'}];
  await assert.rejects(save(draft,base),/modifiés ailleurs/);
  assert.equal(state.reads,2);assert.equal(state.writes,0);
  state.attempts=[current,{...current,pricingPercentMargin:30}];
  assert.equal(await save(draft,base),true);
  assert.deepEqual(state.commits,[{op:'update',path:'storeSettings/public',value:{updatedAt:'SERVER_TIME',promoBannerFr:'Version locale'}}]);
  assert.equal(state.reads,4);assert.equal(state.writes,1);
  state.attempts=[current];
  assert.equal(await save(base,base),false);
  state.attempts=[false];
  await assert.rejects(save(draft,base),/denied/);
  state.attempts=[null];
  await assert.rejects(save(draft,{...base,updatedAtIso:'prior'}),/modifiés ailleurs/);
  assert.equal(state.commits.length,1);
  await save(draft,base);
  assert.equal(state.commits[1].op,'set');
  assert.equal(state.commits[1].value.promoBannerFr,'Version locale');
});

let sequence=0;
async function service(){
  const result=await build({bundle:true,platform:'node',format:'esm',write:false,
    stdin:{resolveDir:process.cwd(),contents:`
      export {DEFAULT_STORE_SETTINGS as base} from './src/data/clientDefaults';
      export {commercialFields} from './src/services/settingsMutation';
      export {saveStoreSettingsAdmin as saveSettings,saveDepositMethodAdmin as save} from './src/services/clientFirestore';
      export {DEFAULT_DEPOSIT_METHODS as defaults} from './src/data/clientDefaults';
      export {state} from 'firebase/firestore';
    `},
    plugins:[{name:'isolated',setup(b){
      b.onResolve({filter:/^(firebase\/firestore|\.\.\/firebase|\.\.\/utils\/firestoreMetrics)$/},()=>({path:'shared',namespace:'double'}));
      b.onLoad({filter:/.*/,namespace:'double'},()=>({contents:`
        export const state={path:"storeSettings/public",reads:0,writes:0,attempts:[],commits:[],deny:false};
        export const db={},OperationType={},Timestamp=class {};
        export function handleFirestoreError(){throw Error('denied')}
        export function recordFirestoreRead(){state.reads++}
        export function recordFirestoreWrite(){state.writes++}
        export function doc(db,...parts){return parts.join('/')}
        export function serverTimestamp(){return 'SERVER_TIME'}
        export async function runTransaction(db,apply){
          let result,changes;
          for(const data of state.attempts){
            changes=[];
            result=await apply({
              get:async path=>{
                if(path!==state.path||data===false)throw Error('unexpected path');
                return {exists:()=>data!==null,data:()=>data};
              },
              set:(path,value)=>changes.push({op:'set',path,value}),
              update:(path,value)=>changes.push({op:'update',path,value})
            });
          }
          if(state.deny)throw Error('refused');
          state.commits.push(...changes);
          return result;
        }
        const fail=()=>{throw Error('unexpected call')};
        export {fail as collection,fail as deleteDoc,fail as getDoc,fail as getDocFromServer,
          fail as getDocs,fail as getDocsFromServer,fail as documentId,fail as increment,fail as limit,
          fail as onSnapshot,fail as orderBy,fail as query,fail as setDoc,fail as startAfter,fail as updateDoc,
          fail as where,fail as writeBatch,fail as isFirestoreQuotaError,fail as recordFirestoreCacheHit,
          fail as recordFirestoreCacheMiss,fail as recordFirestoreError,fail as registerActiveFirestoreListener};
      `}));
    }}]});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64')+'#'+(++sequence));
}

async function methods(){
  const {save,state,defaults}=await service();
  state.path='depositMethods/moncash-htg';
  const base={...defaults[0],updatedAtIso:'2026-12-19T10:00:00.000Z',accountValue:'fixture'};
  const row={...base,updatedAt:base.updatedAtIso};
  state.attempts=[row];
  return {base,row,save,state};
}

test('Méthodes · mise à jour minimale et invalidation atomique du cache public',async()=>{
  const {base,save,state}=await methods();
  assert.equal(await save(base,{active:false}),true);
  assert.deepEqual(state.commits,[
    {op:'update',path:'depositMethods/moncash-htg',value:{active:false,updatedAt:'SERVER_TIME'}},
    {op:'update',path:'storeSettings/public',value:{updatedAt:'SERVER_TIME'}}
  ]);
  assert.equal(await save(base,{accountValue:' fixture '}),false);
  assert.equal(state.reads,2);assert.equal(state.writes,2);
  assert.equal(await save(base,{accountValue:'  '}),true);
  assert.deepEqual(state.commits[2].value,{accountValue:'',isConfigured:false,updatedAt:'SERVER_TIME'});
});

test('Méthodes · modification concurrente, suppression ou passerelle pendant une reprise',async()=>{
  const {base,row,save,state}=await methods();
  for(const latest of [null,{...row,feePercent:2},{...row,kind:'gateway'},
    {...row,accountValue:'other'},{...row,updatedAt:'2026-12-19T11:00:00.000Z'}]){
    state.attempts=[row,latest];
    await assert.rejects(save(base,{accountValue:'next'}),/modifiée/);
  }
  assert.equal(state.reads,10);assert.equal(state.writes,0);
  assert.deepEqual(state.commits,[]);
});

test('Méthodes · refus avant lecture des commandes invalides et annulation sur refus Firestore',async()=>{
  const {base,save,state}=await methods();
  for(const patch of [{accountValue:'x'.repeat(121)},{active:true,accountValue:'x'},{feePercent:2},{active:1}])
    await assert.rejects(save(base,patch),/invalide/);
  for(const changes of [{id:'stripe-gateway'},{kind:'gateway'},{id:'invalid/id'}])
    await assert.rejects(save({...base,...changes},{active:true}),/invalide/);
  assert.equal(state.reads,0);
  state.deny=true;
  await assert.rejects(save(base,{active:false}),/denied/);
  assert.equal(state.writes,0);
  assert.deepEqual(state.commits,[]);
});
