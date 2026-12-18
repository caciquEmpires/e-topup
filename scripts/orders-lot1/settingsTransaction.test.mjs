import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// Run the actual UI service against a network-free Firestore transaction double.
test('Réglages · reprise Firestore, absence, refus et mesures de lectures',async()=>{
  const result=await build({bundle:true,platform:'node',format:'esm',write:false,
    stdin:{resolveDir:process.cwd(),contents:`
      export {saveStoreSettingsAdmin as save} from './src/services/clientFirestore';
      export {DEFAULT_STORE_SETTINGS as base} from './src/data/clientDefaults';
      export {commercialFields} from './src/services/settingsMutation';
      export {state} from 'firebase/firestore';
    `},
    plugins:[{name:'isolated',setup(b){
      b.onResolve({filter:/^(firebase\/firestore|\.\.\/firebase|\.\.\/utils\/firestoreMetrics)$/},()=>({path:'shared',namespace:'double'}));
      b.onLoad({filter:/.*/,namespace:'double'},()=>({contents:`
        export const state={reads:0,writes:0,attempts:[],commits:[]};
        export const db={},OperationType={},Timestamp=class {};
        export function handleFirestoreError(){throw Error('denied')}
        export function recordFirestoreRead(){state.reads++}
        export function recordFirestoreWrite(){state.writes++}
        export function doc(db,...parts){return parts.join('/')}
        export function serverTimestamp(){return 'SERVER_TIME'}
        export async function runTransaction(db,apply){
          let result,commit;
          for(const data of state.attempts){
            commit=null;
            result=await apply({
              get:async path=>{
                if(path!=='storeSettings/public'||data===false)throw Error('refused');
                return {exists:()=>data!==null,data:()=>data};
              },
              set:(path,value)=>{commit={op:'set',value}},
              update:(path,value)=>{commit={op:'update',value}}
            });
          }
          if(commit)state.commits.push(commit);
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
  const {save,state,base,commercialFields}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
  const current=commercialFields(base),draft={...base,promoBannerFr:'Version locale'};
  state.attempts=[current,{...current,promoBannerFr:'Version tierce'}];
  await assert.rejects(save(draft,base),/modifiés ailleurs/);
  assert.equal(state.reads,2);assert.equal(state.writes,0);
  state.attempts=[current,{...current,pricingPercentMargin:30}];
  assert.equal(await save(draft,base),true);
  assert.deepEqual(state.commits,[{op:'update',value:{updatedAt:'SERVER_TIME',promoBannerFr:'Version locale'}}]);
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
