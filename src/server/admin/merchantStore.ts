import {formContext} from './merchantContext.ts';
import {eventKind,type EventKind,type AuditPage} from './merchantEvents.ts';
import {encodePageCursor,decodePageCursor} from '../pageCursor.ts';
import {merchantFinance,type FinanceSource} from './merchantFinance.ts';
import {merchantContent,type MediaLibrary} from './merchantContent.ts';
import {merchantSupply,type SupplySource} from './merchantSupply.ts';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { authorize, Forbidden, type Operator, type Policy, type Scope } from './access.ts';
import { inspectModules, setModule, modules, type State, type ModuleId } from './extensions.ts';
import { walletReport, type Statement } from './walletReport.ts';

import {merchantRoles,type Directory} from './merchantRoles.ts';
// Authentication time in milliseconds and role revision from verified server sessions only.
export type Principal = {actor: Operator; policy: Policy | undefined; secondFactor?:boolean;
  authTime?:number; delegatedRole?:'editor'|'reviewer'|'analyst'};
// Trusted server adapter only. Never bind a principal or statements from HTTP input.
type Authority = {
  media?:MediaLibrary;
  finance?:FinanceSource;
  recoveryCopy?:boolean;
  directory?:Directory;
  supply?:SupplySource;
  current: () => Principal;
  snapshot: (scope: Scope) => {principal: Principal; statements: readonly Statement[]};
};
const key = (s: Scope) => JSON.stringify([s.entity,s.market,s.region,s.currency]);
const digest = (value:string) => createHash('sha256').update(value).digest('hex');

export function openMerchantStore(filename:string, authority: Authority) {
  // Dedicated file inside a private persistent directory, outside the web root.
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS registry(scope TEXT PRIMARY KEY, revision INTEGER NOT NULL, active TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, scope TEXT NOT NULL,
      at INTEGER NOT NULL, operatorHash TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS events_by_action ON events(scope,action,seq);
    CREATE INDEX IF NOT EXISTS events_by_scope ON events(scope,seq);`);
  function transaction<T>(fn:()=>T):T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result=fn();
      db.exec('COMMIT');
      return result;
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const roles=merchantRoles(db,authority.directory,()=>authority.current(),transaction,record);
  const current=()=>roles.resolve(authority.current(),Date.now());
  function record(scope:Scope, actor:Operator, action:string, detail:string) {
    const scopeKey=key(scope),at=Date.now(),operatorHash=digest(actor.uid);
    const result=db.prepare('INSERT INTO events(scope,at,operatorHash,action,detail) VALUES(?,?,?,?,?)')
      .run(scopeKey,at,operatorHash,action,detail);
    // A successful SQL statement alone does not guarantee an audit row was stored.
    if(result.changes!==1)throw Error('Journal non enregistré');
    const row=db.prepare('SELECT scope,at,operatorHash,action,detail FROM events WHERE seq=?')
      .get(result.lastInsertRowid);
    if(!row||row.scope!==scopeKey||row.at!==at||row.operatorHash!==operatorHash||
       row.action!==action||row.detail!==detail)throw Error('Journal incohérent');
  }
  function read(scope:Scope):State {
    const row=db.prepare('SELECT revision,active FROM registry WHERE scope=?').get(key(scope));
    // Existing installations start with all historical modules enabled.
    const state:State=row ? {revision:Number(row.revision),active:JSON.parse(String(row.active))}
      : {revision:0,active:[...modules]};
    inspectModules(state);
    return state;
  }
  return {
    ...merchantContent(db,authority.media,authority.recoveryCopy===true,current,transaction,key,read,record),
    ...merchantSupply(db,authority.supply,current,transaction,key,read,record,authority.directory),
    financeReport:merchantFinance(authority.finance,current,transaction,key,record),
    inspectRole:roles.inspect,
    reviewRole:roles.review,
    changeRole:roles.update,
    close:()=>db.close(),
    registry(scope:Scope){
      const context=formContext(current(),scope,'extensions.manage');
      return {...read(scope),context};
    },
    change(scope:Scope,expected:number,id:ModuleId,enabled:boolean,expectedContext?:string){
      return transaction(()=>{
        const session=current();
        const {actor,policy}=session;
        const context=formContext(session,scope,'extensions.manage');
        if(expectedContext!==undefined&&context!==expectedContext)throw Error('Modification de module refusée');
        if(typeof id!=='string') throw Error('Module invalide');
        const old=read(scope);
        const next=setModule(old,expected,id,enabled,actor,policy,scope,Date.now());
        if(formContext(current(),scope,'extensions.manage')!==context)throw new Forbidden();
        if(next!==old){
          const written=db.prepare('INSERT OR REPLACE INTO registry(scope,revision,active) VALUES(?,?,?)')
            .run(key(scope),next.revision,JSON.stringify(next.active));
          if(written.changes!==1)throw Error('Registre non enregistré');
          record(scope,actor,'extensions.manage',JSON.stringify({id,enabled,revision:next.revision}));
          const saved=read(scope);
          if(saved.revision!==next.revision||JSON.stringify(saved.active)!==JSON.stringify(next.active))
            throw Error('Registre incohérent');
        }
        return next;
      });
    },
    report(scope:Scope,csv=false){
      const {actor,policy,delegatedRole}=current();
      authorize(policy,actor,'wallets.reconcile',scope,Date.now());
      if(csv) authorize(policy,actor,'finance.export',scope,Date.now());
      const snapshot=authority.snapshot(scope);
      const principal=roles.resolve(snapshot.principal,Date.now()), statements=snapshot.statements;
      if(principal.delegatedRole!==delegatedRole || principal.actor.uid!==actor.uid || principal.actor.version!==actor.version ||
        statements.some(s=>key(s.scope)!==key(scope))) throw Error('Instantané incompatible');
      const report=walletReport(actor,principal.policy,statements,csv,Date.now());
      return transaction(()=>{
        const fresh=current();
        if(fresh.delegatedRole!==delegatedRole || fresh.actor.uid!==actor.uid || fresh.actor.version!==actor.version) throw Error('Session modifiée');
        authorize(fresh.policy,actor,'wallets.reconcile',scope,Date.now());
        if(csv) authorize(fresh.policy,actor,'finance.export',scope,Date.now());
        record(scope,actor,csv?'finance.export':'wallets.reconcile',JSON.stringify({count:statements.length}));
        return report;
      });
    },
    eventPage(scope:Scope,secret:Buffer,action?:EventKind,cursor?:string,journal?:string):AuditPage|null{
      const {actor,policy,delegatedRole}=current();
      const now=Date.now();
      authorize(policy,actor,'audit.read',scope,now);
      if(action!==undefined&&!eventKind(action))return null;
      const partition=key(scope);
      const context=JSON.stringify(['events-v2',journal,partition,actor.uid,actor.version,delegatedRole,action]);
      let before=Number.MAX_SAFE_INTEGER,started=now;
      let expected:string|undefined;
      const stamp=(row:Record<string,unknown>)=>
        digest(JSON.stringify([row.seq,row.at,row.action]));
      if(cursor!==undefined){
        const decoded=decodePageCursor(cursor,context,secret);
        if(!decoded)return null;
        const fields=decoded.split('.');
        if(fields.length!==3||!/^[a-f0-9]{64}$/.test(fields[2]))return null;
        const position=Number(fields[0]),issued=Number(fields[1]);
        if(!Number.isSafeInteger(position)||position<1||!Number.isSafeInteger(issued)||
          issued>now||now-issued>=300000)return null;
        before=position;
        started=issued;
        expected=fields[2];
      }
      // One lookahead row avoids a count query. No details or actor hashes leave SQLite.
      const rows=action?
        db.prepare('SELECT seq,at,action FROM events WHERE scope=? AND action=? AND seq<? ORDER BY seq DESC LIMIT 11')
          .all(partition,action,before):
        db.prepare('SELECT seq,at,action FROM events WHERE scope=? AND seq<? ORDER BY seq DESC LIMIT 11')
          .all(partition,before);
      // Bind the next page to the lookahead row. Do not silently skip a
      // missing or replaced boundary after retention or replica lag.
      if(expected&&(!rows.length||stamp(rows[0])!==expected))return null;
      const events=rows.slice(0,10).map((r):AuditPage['events'][number]=>{
        const at=Number(r.at);
        if(!Number.isSafeInteger(at)||at<=0||at>8640000000000000)throw Error('Date invalide');
        return {at,action:eventKind(r.action)?r.action:'other'};
      });
      return {events,next:rows.length>10?encodePageCursor(rows[9].seq+'.'+started+'.'+stamp(rows[10]),context,secret):null};
    },
    history(scope:Scope,before=Number.MAX_SAFE_INTEGER){
      const {actor,policy}=current();
      authorize(policy,actor,'audit.read',scope,Date.now());
      if(!Number.isSafeInteger(before)||before<1) throw Error('Curseur invalide');
      return db.prepare('SELECT seq,at,operatorHash,action,detail FROM events WHERE scope=? AND seq<? ORDER BY seq DESC LIMIT 50')
        .all(key(scope),before);
    }
  };
}
