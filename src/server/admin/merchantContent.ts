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
    return session.actor;
  }
  return {
    // Private server operations only. Key supplied by the host, never stored here.
    archiveContent(scope:Scope,secret:Buffer){
      return transaction(()=>{
        const actor=recoveryActor(scope);
        const work=load(scope,registry(scope));
        if(!work)throw new ContentConflict();
        const archive=sealContent(work,key(scope),assets(scope),secret);
        record(scope,actor,'cms.backup',JSON.stringify({generation:work.generation}));
        return archive;
      });
    },
    recoverContentCopy(scope:Scope,archive:Buffer,secret:Buffer){
      if(!recoveryCopy)throw new Forbidden();
      return transaction(()=>{
        const actor=recoveryActor(scope);
        const modules=registry(scope);
        enabled(modules);
        if(load(scope,modules))throw new ContentConflict('Destination occupée');
        const restored=unsealContent(archive,key(scope),assets(scope),secret);
        db.prepare('INSERT INTO editions(scope,payload) VALUES(?,?)')
          .run(key(scope),JSON.stringify(restored));
        record(scope,actor,'cms.recover',JSON.stringify({generation:restored.generation}));
        return {generation:restored.generation,revision:restored.draft.revision};
      });
    },
    contentView(scope:Scope,view:'draft'|'preview'|'release',lang:'fr'|'es'='fr'){
      if(!['draft','preview','release'].includes(view)||!['fr','es'].includes(lang))throw new ContentConflict();
      return transaction(()=>{
        const {actor,policy}=current();
        authorize(policy,actor,view==='release'?'cms.publish':'cms.edit',scope,Date.now());
        const modules=registry(scope);
        enabled(modules);
        const work=load(scope,modules), allowed=assets(scope);
        const data=view==='draft'?{
          draft:work?{revision:work.draft.revision,site:validateSite(work.draft.site,allowed)}:null,
          assets:[...allowed],versions:work?.versions.map(x=>x.revision)??[],published:work?.published??null
        }:work?renderEdition(work,lang,view==='preview',allowed):null;
        return {generation:work?.generation??0,registryRevision:modules.revision,data};
      });
    },
    changeContent(scope:Scope,generation:number,registryRevision:number,cmd:ContentCommand){
      return transaction(()=>{
        const {actor,policy}=current();
        if(!cmd||!['save','restore','publish'].includes(cmd.action))throw new ContentConflict();
        authorize(policy,actor,cmd.action==='publish'?'cms.publish':'cms.edit',scope,Date.now());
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
