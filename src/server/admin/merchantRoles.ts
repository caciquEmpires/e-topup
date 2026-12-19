import type { DatabaseSync } from 'node:sqlite';
import {createHash} from 'node:crypto';
import {authorize, Forbidden, type Policy, type Scope} from './access.ts';
import type {Principal} from './merchantStore.ts';

// Same three rights as A1. No role can grant, publish, pay or export.
const rights={editor:'cms.edit', reviewer:'incidents.manage', analyst:'wallets.reconcile'} as const;
export class RoleConflict extends Error {}
type Role=keyof typeof rights;
type Profile={scope:Scope; eligible:boolean; owner:boolean; locked:boolean; policy:Policy};
export type Directory={
  // Trusted server lookups. Bump policy.version on any change, including account recovery.
  recipient:(uid:string)=>Profile|undefined;
  managerByHash:(hash:string)=>Policy|undefined;
};
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const deny=():never=>{throw new Forbidden('Délégation refusée');};
const valid=(uid:string)=>typeof uid==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid);
const scopeId=(s:Scope)=>JSON.stringify([s.entity,s.market,s.region,s.currency]);

export function merchantRoles(db:DatabaseSync,directory:Directory|undefined,
  current:()=>Principal, transaction:<T>(fn:()=>T)=>T){
  db.exec(`CREATE TABLE IF NOT EXISTS delegated(
    subject TEXT NOT NULL, role TEXT NOT NULL, revision INTEGER NOT NULL,
    profile INTEGER NOT NULL, scope TEXT NOT NULL, issuer TEXT NOT NULL,
    epoch INTEGER NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(subject,role)) STRICT;`);
  function target(uid:string,role:Role){
    if(!valid(uid)||typeof role!=='string'||!Object.hasOwn(rights,role))return deny();
    const p=directory?.recipient(uid);
    if(!p||p.owner!==false||p.eligible!==true||p.locked!==false||p.policy.uid!==uid||
       p.policy.revoked!==false||!Number.isSafeInteger(p.policy.version)||p.policy.version<1||
       !Array.isArray(p.policy.grants)||p.policy.grants.some(g=>g.effect!=='deny'))return deny();
    return p;
  }
  function read(uid:string,role:Role){
    return db.prepare('SELECT * FROM delegated WHERE subject=? AND role=?').get(hash(uid),role);
  }
  function resolve(session:Principal,now:number):Principal{
    const role=session.delegatedRole;
    if(role===undefined)return session;
    const {actor}=session;
    const p=target(actor.uid,role);
    const row=read(actor.uid,role);
    if(!row||row.revision!==actor.version||row.profile!==p.policy.version||
      row.scope!==scopeId(p.scope)||typeof row.expires!=='number'||row.expires<=now||
      typeof row.issuer!=='string'||row.issuer===hash(actor.uid))return deny();
    const manager=directory?.managerByHash(row.issuer);
    if(!manager||hash(manager.uid)!==row.issuer||manager.version!==row.epoch)return deny();
    const right=rights[role];
    authorize(manager,manager,'roles.manage',p.scope,now);
    authorize(manager,manager,right,p.scope,now);
    const policy:Policy={...actor,revoked:false,grants:[...p.policy.grants,
      {action:right,scope:p.scope,effect:'allow',until:row.expires}]};
    authorize(policy,actor,right,p.scope,now);
    return {actor,policy,delegatedRole:role};
  }
  function management(uid:string,role:Role,scope?:Scope){
    const session=current();
    const {actor,policy}=session;
    const now=Date.now();
    if(session.delegatedRole!==undefined||!valid(actor.uid)||actor.uid===uid||
      session.secondFactor!==true||typeof session.authTime!=='number'||!Number.isSafeInteger(session.authTime)||
      session.authTime>now||now-session.authTime>300000)return deny();
    if(scope)authorize(policy,actor,'roles.manage',scope,now);
    const p=target(uid,role);
    if(scope&&scopeId(scope)!==scopeId(p.scope))return deny();
    authorize(policy,actor,'roles.manage',p.scope,now);
    const row=read(uid,role);
    if(row&&row.scope!==scopeId(p.scope))return deny();
    return {actor,policy,p,now,authTime:session.authTime,revision:Number(row?.revision??0),expires:Number(row?.expires??0)};
  }
  function binding(uid:string,role:Role,m:ReturnType<typeof management>){
    return JSON.stringify([uid,role,scopeId(m.p.scope),m.p.policy.version,m.actor.uid,m.actor.version,m.authTime,m.revision]);
  }
  return {
    resolve,
    review(uid:string,role:Role,scope:Scope,grant:boolean){
      const m=management(uid,role,scope);
      if(grant){
        authorize(m.policy,m.actor,rights[role],scope,m.now);
        const proposed={...m.p.policy,grants:[...m.p.policy.grants,
          {action:rights[role],scope,effect:'allow' as const}]};
        authorize(proposed,m.p.policy,rights[role],scope,m.now);
      }
      return {binding:binding(uid,role,m),revision:m.revision,expires:m.expires,now:m.now};
    },
    inspect(uid:string,role:Role){
      const {revision,expires}=management(uid,role);
      // An expiry is not proof of effective access.
      return {revision,expires};
    },
    update(uid:string,role:Role,expected:number,until:number|null,guard?:{scope:Scope;binding:string}){
      return transaction(()=>{
        const m=management(uid,role,guard?.scope);
        if(guard&&guard.binding!==binding(uid,role,m))throw new RoleConflict();
        const {actor,policy,p,now,revision}=m;
        if(expected!==revision||!Number.isSafeInteger(revision+1))throw Error('Révision incompatible');
        if(until!==null){
          if(!Number.isSafeInteger(until)||until<=now||until-now>3600000)return deny();
          authorize(policy,actor,rights[role],p.scope,now);
        }
        const next=revision+1, scope=scopeId(p.scope);
        db.prepare('INSERT OR REPLACE INTO delegated VALUES(?,?,?,?,?,?,?,?)')
          .run(hash(uid),role,next,p.policy.version,scope,hash(actor.uid),actor.version,until??0);
        if(until!==null)resolve({actor:{uid,version:next},policy:undefined,delegatedRole:role},now);
        db.prepare('INSERT INTO events(scope,at,operatorHash,action,detail) VALUES(?,?,?,?,?)')
          .run(scope,now,hash(actor.uid),until===null?'role.revoke':'role.grant',
            JSON.stringify({role,subject:hash(uid),revision:next,until}));
        return {revision:next,expires:until??0};
      });
    }
  };
}
