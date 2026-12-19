import {formContext} from './merchantContext.ts';
import {sealContent,unsealContent} from './contentArchive.ts';
import type {DatabaseSync} from 'node:sqlite';
import {authorize,Forbidden,type Scope,type Operator} from './access.ts';
import {change,renderEdition,startWorkspace,validateSite,type Workspace,type Command} from './content.ts';
import type {State} from './extensions.ts';
import type {Principal} from './merchantStore.ts';

export type ContentCommand=Exclude<Command,{action:'toggle'}>;
export type MediaLibrary=(scope:Scope)=>ReadonlySet<string>;
export class ContentConflict extends Error {}
type Stored=Omit<Workspace,'scope'|'modules'>;

// Only private editions. No public reader or deployment path.
export function merchantContent(db:DatabaseSync,library:MediaLibrary|undefined,recoveryCopy:boolean,current:()=>Principal,
  transaction:<T>(fn:()=>T)=>T,key:(s:Scope)=>string,registry:(s:Scope)=>State,
  record:(s:Scope,a:Operator,action:string,detail:string)=>void){
  db.exec('CREATE TABLE IF NOT EXISTS editions(scope TEXT PRIMARY KEY, payload TEXT NOT NULL) STRICT');
  function load(scope:Scope,modules:State):Workspace|undefined{
    const row=db.prepare('SELECT payload FROM editions WHERE scope=?').get(key(scope));
    if(!row)return;
    const value:Stored=JSON.parse(String(row.payload));
    return {...value,scope,modules};
  }
  function assets(scope:Scope){
    if(!library)throw Error('Médiathèque indisponible');
    return library(scope);
  }
  function enabled(modules:State){
    if(!modules.active.includes('pages')||!modules.active.includes('navigation')||
        !modules.active.includes('media'))throw new ContentConflict('Module indisponible');
  }
  function recoveryActor(scope:Scope){
    const session=current(), now=Date.now();
    if(session.delegatedRole!==undefined||session.secondFactor!==true||
       typeof session.authTime!=='number'||!Number.isSafeInteger(session.authTime)||
       session.authTime>now||now-session.authTime>300000)throw new Forbidden();
    authorize(session.policy,session.actor,'backup.restore',scope,now);
    authorize(session.policy,session.actor,'cms.edit',scope,now);
    authorize(session.policy,session.actor,'cms.publish',scope,now);
    return {...session.actor,authTime:session.authTime};
  }
  function confirmActor(scope:Scope,actor:ReturnType<typeof recoveryActor>){
    const fresh=recoveryActor(scope);
    if(fresh.uid!==actor.uid||fresh.version!==actor.version||fresh.authTime!==actor.authTime)throw new Forbidden();
  }
  function restore(scope:Scope,archive:Buffer,secret:Buffer,checkOnly:boolean){
    if(!recoveryCopy)throw new Forbidden();
    return transaction(()=>{
      const actor=recoveryActor(scope);
      const modules=registry(scope);
      enabled(modules);
      if(load(scope,modules))throw new ContentConflict('Destination occupée');
      const allowed=assets(scope);
      const restored=unsealContent(archive,key(scope),allowed,secret);
      const payload=JSON.stringify(restored);
      // Exercise the actual destination schema. The outer transaction also
      // rolls back on a failed read, revoked session or failed audit insert.
      if(checkOnly)db.exec('SAVEPOINT cms_check');
      db.prepare('INSERT INTO editions(scope,payload) VALUES(?,?)').run(key(scope),payload);
      const lookup=db.prepare('SELECT payload FROM editions WHERE scope=?');
      const saved=lookup.get(key(scope));
      if(saved?.payload!==payload)throw new ContentConflict('Relecture incohérente');
      const summary={generation:restored.generation,revision:restored.draft.revision,
        published:restored.published,versions:restored.versions.length};
      // The committed recovery must pass the same bilingual checks as the rehearsal.
      const copy=load(scope,modules);
      if(!copy)throw new ContentConflict();
      for(const lang of ['fr','es'] as const){
        if(!renderEdition(copy,lang,true,allowed))throw new ContentConflict('Aperçu indisponible');
        for(const edition of copy.versions){
          const rendered=renderEdition({...copy,published:edition.revision},lang,false,allowed);
          if(rendered?.revision!==edition.revision)throw new ContentConflict('Version indisponible');
        }
      }
      if(checkOnly){
        db.exec('ROLLBACK TO cms_check; RELEASE cms_check');
        if(load(scope,modules))throw new ContentConflict('Destination non vide');
      }
      confirmActor(scope,actor);
      record(scope,actor,checkOnly?'cms.check':'cms.recover',JSON.stringify(summary));
      const final=lookup.get(key(scope));
      if(checkOnly?final!==undefined:final?.payload!==payload)
        throw new ContentConflict('Relecture incohérente après journalisation');
      return summary;
    });
  }
  return {
    // Private server operations only. Key supplied by the host, never stored here.
    archiveContent(scope:Scope,secret:Buffer){
      return transaction(()=>{
        const actor=recoveryActor(scope);
        const work=load(scope,registry(scope));
        if(!work)throw new ContentConflict();
        const archive=sealContent(work,key(scope),assets(scope),secret);
        confirmActor(scope,actor);
        record(scope,actor,'cms.backup',JSON.stringify({generation:work.generation}));
        return archive;
      });
    },
    checkContentRecovery(scope:Scope,archive:Buffer,secret:Buffer){
      return restore(scope,archive,secret,true);
    },
    recoverContentCopy(scope:Scope,archive:Buffer,secret:Buffer){
      const {generation,revision}=restore(scope,archive,secret,false);
      return {generation,revision};
    },
    contentView(scope:Scope,view:'draft'|'preview'|'release',lang:'fr'|'es'='fr'){
      if(!['draft','preview','release'].includes(view)||!['fr','es'].includes(lang))throw new ContentConflict();
      return transaction(()=>{
        const right=view==='release'?'cms.publish':'cms.edit';
        const context=formContext(current(),scope,right);
        const modules=registry(scope);
        enabled(modules);
        const work=load(scope,modules), allowed=assets(scope);
        const data=view==='draft'?{
          draft:work?{revision:work.draft.revision,site:validateSite(work.draft.site,allowed)}:null,
          assets:[...allowed],versions:work?.versions.map(x=>x.revision)??[],published:work?.published??null
        }:work?renderEdition(work,lang,view==='preview',allowed):null;
        if(formContext(current(),scope,right)!==context)throw new Forbidden();
        return {generation:work?.generation??0,registryRevision:modules.revision,data,context};
      });
    },
    changeContent(scope:Scope,generation:number,registryRevision:number,cmd:ContentCommand,expectedContext?:string){
      return transaction(()=>{
        const session=current();
        const {actor,policy}=session;
        if(!cmd||!['save','restore','publish'].includes(cmd.action))throw new ContentConflict();
        const right=cmd.action==='publish'?'cms.publish':'cms.edit';
        const context=formContext(session,scope,right);
        if(expectedContext!==undefined&&expectedContext!==context)throw new ContentConflict();
        const modules=registry(scope);
        enabled(modules);
        const work=load(scope,modules);
        if(modules.revision!==registryRevision||generation!==(work?.generation??0)||
           !Number.isSafeInteger(generation+1))throw new ContentConflict('Révision périmée');
        const allowed=assets(scope);
        let next:Workspace;
        try{
          if(work){
            next=change(work,generation,cmd,actor,policy,Date.now(),allowed);
          }else{
            if(cmd.action!=='save')throw new ContentConflict();
            next={...startWorkspace(scope,cmd.site,allowed),modules,generation:1};
          }
        }catch(error){
          if(error instanceof Forbidden)throw error;
          throw new ContentConflict('Contenu ou transition invalide');
        }
        if(formContext(current(),scope,right)!==context)throw new Forbidden();
        const {draft,versions,published}=next;
        if(work!==next){
          const stored:Stored={draft,versions,published,generation:next.generation};
          db.prepare('INSERT OR REPLACE INTO editions(scope,payload) VALUES(?,?)')
            .run(key(scope),JSON.stringify(stored));
          record(scope,actor,'cms.'+cmd.action,JSON.stringify({generation:next.generation,revision:draft.revision}));
        }
        return {generation:next.generation,registryRevision,revision:draft.revision,published};
      });
    }
  };
}
