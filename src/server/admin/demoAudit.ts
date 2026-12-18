// Private projection for the local demonstration. No source payloads or free-form messages.
import {createHash,randomUUID} from 'node:crypto';
import type {Firestore,Transaction} from 'firebase-admin/firestore';
import type {Scope} from './access.ts';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const fields=['entity','market','region','currency'] as const;
export function area(scope:Scope){
  if(!scope||!['USD','DOP','HTG'].includes(scope.currency)||
    !fields.every(k=>typeof scope[k]==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(scope[k])))
    throw Error('Périmètre indisponible');
  return hash(JSON.stringify(fields.map(k=>scope[k])));
}
export const actions={
  'payment.confirmed':'proof','receipt.read':'document','incident.open':'conflict',
  'incident.assign':'assigned','incident.investigate':'investigating','incident.resolve':'resolved',
  'role.grant':'delegated','role.revoke':'revoked','cms.save':'draft','cms.restore':'restored',
  'cms.toggle':'module','cms.publish':'published','automation.resume':'reviewed',
} as const;
type Action=keyof typeof actions;
export const partition=(db:Firestore,scope:Scope)=>db.collection('demoAuditScopes').doc(area(scope));
export function appendAudit(db:Firestore,tx:Transaction,scope:Scope,action:Action,actor:string,target:string,
    revision:string|number,correlation=target){
  const at=Date.now(),key=area(scope);
  const mask=(type:string,value:string)=>hash(JSON.stringify([key,type,value]));
  const record=partition(db,scope).collection('events').doc(at+'-'+randomUUID());
  tx.create(record,{at,area:key,action,result:actions[action],actor:mask('actor',actor),
    target:mask('resource',target),revision:mask('version',String(revision)),correlation:mask('flow',correlation)});
}

export function risk(value:Record<string,unknown>|undefined){
  if(!value) return null;
  const {active,version,updated,suspended}=value;
  if(typeof active!=='number'||!Number.isSafeInteger(active)||active<0||
     typeof version!=='number'||!Number.isSafeInteger(version)||version<1||
     typeof updated!=='number'||!Number.isSafeInteger(updated)||updated<1||
     typeof suspended!=='boolean'||(active>0&&!suspended)) throw Error('Indicateur invalide');
  return {active,version,updated,suspended};
}

// Only deferred fixture campaigns use this gate. Manual operations remain independent.
export async function changeRisk(db:Firestore,tx:Transaction,scope:Scope,delta:1|-1){
  const ref=partition(db,scope);
  const previous=risk((await tx.get(ref)).data());
  const active=(previous?.active??0)+delta;
  if(active<0) throw Error('Incident non comptabilisé');
  const next={active,version:(previous?.version??0)+1,suspended:true,updated:Date.now()};
  if(previous) tx.update(ref,next);
  else tx.create(ref,next);
}
