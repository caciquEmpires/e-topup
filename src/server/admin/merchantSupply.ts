import {createHash,randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {Forbidden,authorize,type Scope,type Operator} from './access.ts';
import type {Directory} from './merchantRoles.ts';
import type {State} from './extensions.ts';
import type {Principal} from './merchantStore.ts';
import {supplyPreview} from '../catalog/supplyPreview.ts';
import {transition} from '../orders/fixtureActions.ts';
import {supplierAlerts} from '../catalog/supplierAlerts.ts';

// Scope-filtered server source only. The adapter owns timeouts and provider credentials.
export class SupplyConflict extends Error {}
export type SupplySource={
  draft:(scope:Scope)=>Parameters<typeof supplyPreview>[0];
  feed:(scope:Scope)=>Parameters<typeof supplyPreview>[2];
  canSync:(actor:Operator,scope:Scope)=>boolean;
};
type Review={id:string;since:number;version:number;status:'open'|'assigned'|'investigating';owner?:string;subject?:string;delegation?:number};
export type IncidentCommand={id:string;action:'claim'|'investigate'|'release';context:string;generation:number;version:number};
type Observation={reviews?:Review[];generation:number; observedAt:number; fingerprint:string;
  health:Parameters<typeof supplierAlerts>[0]; incidents:ReturnType<typeof supplierAlerts>};
const fingerprint=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

export function merchantSupply(db:DatabaseSync,source:SupplySource|undefined,current:()=>Principal,
  transaction:<T>(fn:()=>T)=>T,key:(s:Scope)=>string,registry:(s:Scope)=>State,
  record:(s:Scope,a:Operator,action:string,detail:string)=>void,directory?:Directory){
  db.exec('CREATE TABLE IF NOT EXISTS supply(scope TEXT PRIMARY KEY, observation TEXT NOT NULL) STRICT');
  // One collection per scope across connections. Never hold a write lock during provider I/O.
  db.exec('CREATE TABLE IF NOT EXISTS supplyLease(scope TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL) STRICT');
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
  function context(scope:Scope,actor:Operator,signature:string,revision:number){
    return fingerprint([key(scope),actor.uid,actor.version,signature,revision]);
  }
  function monitorSupply(scope:Scope){
      const actor=check(scope,false);
      const signature=fingerprint(source!.draft(scope));
      // Existing observations and incident assignments retain their own expiry.
      const modules=registry(scope);
      const meta={context:context(scope,actor,signature,modules.revision),
        canSync:modules.active.includes('catalog')&&source!.canSync(actor,scope)===true};
      const row=read(scope);
      const age=Date.now()-(row?.observedAt??0);
      if(!row||age<0||age>=60000||row.fingerprint!==signature)
        return {...meta,stale:true as const,incidents:undefined,generation:row?.generation??0};
      return {...meta,stale:false as const,generation:row.generation,observedAt:row.observedAt,health:row.health,incidents:row.incidents};
  }
  function reviewOwner(actor:Operator,role:Principal['delegatedRole']){
    return fingerprint(['review',actor.uid,actor.version,role]);
  }
  // Missing evidence, including assignments predating this metadata, never permits takeover.
  function mayRelease(review:Review,scope:Scope,session:Principal,owner:string){
    if(review.status==='open')return false;
    if(review.owner===owner)return true;
    if(!review.subject||session.delegatedRole!==undefined)return false;
    try{authorize(session.policy,session.actor,'roles.manage',scope,Date.now());}
    catch(error){if(error instanceof Forbidden)return false;throw error;}
    if(review.delegation!==undefined){
      const entry=db.prepare("SELECT revision,expires FROM delegated WHERE subject=? AND role='reviewer' AND scope=?")
        .get(review.subject,key(scope));
      return !!entry&&Number(entry.revision)>review.delegation&&entry.expires===0;
    }
    const policy=directory?.managerByHash(review.subject);
    return !!policy&&policy.revoked===true&&createHash('sha256').update(policy.uid).digest('hex')===review.subject;
  }
  function reviewIncidents(scope:Scope,command?:IncidentCommand){
    return transaction(()=>{
      const session=current();
      const {actor,policy,delegatedRole}=session;
      authorize(policy,actor,'incidents.manage',scope,Date.now());
      if(!source)throw Error('Source indisponible');
      const row=read(scope);
      const signature=fingerprint(source.draft(scope));
      const age=Date.now()-(row?.observedAt??0);
      const owner=reviewOwner(actor,delegatedRole);
      const token=fingerprint([owner,key(scope),signature]);
      if(!row||age<0||age>=60000||row.fingerprint!==signature){
        if(command)throw new SupplyConflict();
        return {stale:true,items:[]};
      }
      const reviews=row.reviews??[];
      if(command){
        const {id,action,version}=command;
        const alert=row.incidents.alerts.find(a=>a.id===id);
        const previous=reviews.find(r=>r.id===id);
        if(!alert||command.context!==token||command.generation!==row.generation||
          previous&&previous.since!==alert.since||version!==(previous?.version??0)||
          !Number.isSafeInteger(version+1))throw new SupplyConflict();
        const now=Date.now();
        let next:Review;
        if(action==='claim'&&(!previous||previous.status==='open')){
          // The transition accepts a bounded identifier. Persist only a pseudonym.
          const assigned=transition({status:'open',version},version,{type:'assign',uid:owner},scope,actor,policy,now);
          next={id,since:alert.since,status:'assigned',version:assigned.version,owner,
            subject:createHash('sha256').update(actor.uid).digest('hex'),
            delegation:delegatedRole==='reviewer'?actor.version:undefined};
        }else if(action==='investigate'&&previous?.status==='assigned'){
          if(previous.owner!==owner)throw new Forbidden();
          const active=transition({status:'assigned',version,assignee:actor.uid},version,
            {type:'investigate'},scope,actor,policy,now);
          next={...previous,version:active.version,status:'investigating'};
        }else if(action==='release'&&previous&&previous.status!=='open'){
          if(!mayRelease(previous,scope,session,owner))throw new Forbidden();
          next={id,since:alert.since,version:version+1,status:'open'};
        }else throw new SupplyConflict();
        const fresh=current();
        authorize(fresh.policy,fresh.actor,'incidents.manage',scope,Date.now());
        if(reviewOwner(fresh.actor,fresh.delegatedRole)!==owner)throw new Forbidden();
        if(action==='release'&&previous&&!mayRelease(previous,scope,fresh,owner))throw new Forbidden();
        if(fingerprint(source.draft(scope))!==signature||Date.now()-row.observedAt>=60000)
          throw new SupplyConflict();
        row.reviews=[...reviews.filter(r=>r.id!==id),next];
        db.prepare('UPDATE supply SET observation=? WHERE scope=?').run(JSON.stringify(row),key(scope));
        record(scope,actor,'incident.'+action,JSON.stringify({source:fingerprint(id),since:alert.since,
          generation:row.generation,version:next.version}));
      }
      return {stale:false,generation:row.generation,context:token,observedAt:row.observedAt,
        items:row.incidents.alerts.map(({id,since,failures,reason})=>{
          if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw new SupplyConflict();
          const review=row.reviews?.find(r=>r.id===id&&r.since===since);
          return {id,since,failures,reason,status:review?.status??'open',version:review?.version??0,
            mine:review?.owner===owner,canRelease:review?mayRelease(review,scope,session,owner):false};
        })};
    });
  }
  return {
    monitorSupply,reviewIncidents,
    async syncSupply(scope:Scope,expected:number,expectedContext?:string){
      const s=Object.freeze({...scope});
      const actor=check(s,true);
      const modules=registry(s);
      if(!modules.active.includes('catalog'))throw new Forbidden();
      function verifyRegistry(){
        const live=registry(s);
        if(live.revision!==modules.revision||!live.active.includes('catalog'))throw new SupplyConflict();
      }
      if(!Number.isSafeInteger(expected)||expected<0||!Number.isSafeInteger(expected+1)||
        (read(s)?.generation??0)!==expected)throw new SupplyConflict();
      const draft=structuredClone(source!.draft(s)), signature=fingerprint(draft);
      if(expectedContext!==undefined&&context(s,actor,signature,modules.revision)!==expectedContext)throw new SupplyConflict();
      const observedAt=Date.now();
      const token=randomUUID(), scopeKey=key(s);
      transaction(()=>{
        if((read(s)?.generation??0)!==expected)throw new SupplyConflict();
        verifyRegistry();
        const acquired=db.prepare(`INSERT INTO supplyLease VALUES(?,?,?)
          ON CONFLICT(scope) DO UPDATE SET token=excluded.token,expires=excluded.expires
          WHERE supplyLease.expires<=?`).run(scopeKey,token,observedAt+60000,observedAt);
        if(acquired.changes!==1)throw new SupplyConflict();
      });
      const release=()=>db.prepare('DELETE FROM supplyLease WHERE scope=? AND token=?').run(scopeKey,token);
      let committed=false;
      try{
        const feed=source!.feed(s);
        const verify=()=>{
          const fresh=check(s,true);
          const age=Date.now()-observedAt;
          if(fresh.uid!==actor.uid||fresh.version!==actor.version||age<0||age>=60000)
            throw Error('Observation expirée');
        };
        // supplyPreview converts provider failures into alerts. A failed guard must
        // invalidate the whole observation, even if access returns before commit.
        let stopped:Error|undefined;
        const {health}=await supplyPreview(draft,draft.revision,async(...args)=>{
          if(stopped)throw stopped;
          try{
            verify();
            if(signature!==fingerprint(source!.draft(s)))throw new SupplyConflict();
            verifyRegistry();
          }catch(error){stopped=error instanceof Error?error:new SupplyConflict();throw stopped;}
          return feed(...args);
        });
        if(stopped)throw stopped;
        const result=transaction(()=>{
          verify();
          const old=read(s);
          if((old?.generation??0)!==expected||signature!==fingerprint(source!.draft(s))||
             release().changes!==1)throw new SupplyConflict();
          verifyRegistry();
          const generation=expected+1;
          const incidents=supplierAlerts(health,old?.fingerprint===signature?old.incidents.alerts:[],generation);
          // Read the latest assignment inside the commit, including reviews made while fetching pages.
          const reviews=(old?.reviews??[]).filter(r=>incidents.alerts.some(a=>a.id===r.id&&a.since===r.since));
          for(const id of incidents.recovered){
            record(s,actor,'incident.recovered',JSON.stringify({source:fingerprint(id),generation}));
          }
          const row:Observation={generation,observedAt,health,incidents,reviews,fingerprint:signature};
          db.prepare('INSERT OR REPLACE INTO supply VALUES(?,?)').run(key(s),JSON.stringify(row));
          record(s,actor,'supply.sync',JSON.stringify({generation,alerts:incidents.alerts.length,recovered:incidents.recovered.length}));
          return {generation,health,incidents};
        });
        committed=true;
        return result;
      }finally{
        // A timed-out worker cannot delete its successor's reservation.
        if(!committed)release();
      }
    }
  };
}
