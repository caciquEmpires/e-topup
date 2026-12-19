import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {Forbidden,authorize,type Scope,type Operator} from './access.ts';
import type {Principal} from './merchantStore.ts';
import {supplyPreview} from '../catalog/supplyPreview.ts';
import {supplierAlerts} from '../catalog/supplierAlerts.ts';

// Scope-filtered server source only. The adapter owns timeouts and provider credentials.
export class SupplyConflict extends Error {}
export type SupplySource={
  draft:(scope:Scope)=>Parameters<typeof supplyPreview>[0];
  feed:(scope:Scope)=>Parameters<typeof supplyPreview>[2];
  canSync:(actor:Operator,scope:Scope)=>boolean;
};
type Observation={generation:number; observedAt:number; fingerprint:string;
  health:Parameters<typeof supplierAlerts>[0]; incidents:ReturnType<typeof supplierAlerts>};
const fingerprint=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

export function merchantSupply(db:DatabaseSync,source:SupplySource|undefined,current:()=>Principal,
  transaction:<T>(fn:()=>T)=>T,key:(s:Scope)=>string,
  record:(s:Scope,a:Operator,action:string,detail:string)=>void){
  db.exec('CREATE TABLE IF NOT EXISTS supply(scope TEXT PRIMARY KEY, observation TEXT NOT NULL) STRICT');
  function check(scope:Scope,sync:boolean){
    const {actor,policy}=current();
    authorize(policy,actor,'suppliers.monitor',scope,Date.now());
    if(!source)throw Error('Source indisponible');
    if(sync&&source.canSync(actor,scope)!==true)throw new Forbidden();
    return {uid:actor.uid,version:actor.version};
  }
  function read(scope:Scope):Observation|undefined{
    const row=db.prepare('SELECT observation FROM supply WHERE scope=?').get(key(scope));
    return row?JSON.parse(String(row.observation)):undefined;
  }
  function context(scope:Scope,actor:Operator,signature:string){
    return fingerprint([key(scope),actor.uid,actor.version,signature]);
  }
  function monitorSupply(scope:Scope){
      const actor=check(scope,false);
      const signature=fingerprint(source!.draft(scope));
      const meta={context:context(scope,actor,signature),canSync:source!.canSync(actor,scope)===true};
      const row=read(scope);
      const age=Date.now()-(row?.observedAt??0);
      if(!row||age<0||age>=60000||row.fingerprint!==signature)
        return {...meta,stale:true as const,incidents:undefined,generation:row?.generation??0};
      return {...meta,stale:false as const,generation:row.generation,observedAt:row.observedAt,health:row.health,incidents:row.incidents};
  }
  return {
    monitorSupply,
    async syncSupply(scope:Scope,expected:number,expectedContext?:string){
      const s=Object.freeze({...scope});
      const actor=check(s,true);
      if(!Number.isSafeInteger(expected)||expected<0||!Number.isSafeInteger(expected+1)||
        (read(s)?.generation??0)!==expected)throw new SupplyConflict();
      const draft=structuredClone(source!.draft(s)), signature=fingerprint(draft);
      if(expectedContext!==undefined&&context(s,actor,signature)!==expectedContext)throw new SupplyConflict();
      const observedAt=Date.now();
      const feed=source!.feed(s);
      const verify=()=>{
        const fresh=check(s,true);
        const age=Date.now()-observedAt;
        if(fresh.uid!==actor.uid||fresh.version!==actor.version||age<0||age>=60000)
          throw Error('Observation expirée');
      };
      const {health}=await supplyPreview(draft,draft.revision,async(...args)=>{verify();return feed(...args);});
      return transaction(()=>{
        verify();
        const old=read(s);
        if((old?.generation??0)!==expected||signature!==fingerprint(source!.draft(s)))
          throw new SupplyConflict();
        const generation=expected+1;
        const incidents=supplierAlerts(health,old?.fingerprint===signature?old.incidents.alerts:[],generation);
        const row:Observation={generation,observedAt,health,incidents,fingerprint:signature};
        db.prepare('INSERT OR REPLACE INTO supply VALUES(?,?)').run(key(s),JSON.stringify(row));
        record(s,actor,'supply.sync',JSON.stringify({generation,alerts:incidents.alerts.length,recovered:incidents.recovered.length}));
        return {generation,health,incidents};
      });
    }
  };
}
