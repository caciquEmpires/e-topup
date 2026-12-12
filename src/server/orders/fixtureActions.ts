import { createHash } from 'node:crypto';
import { authorize, type Policy, type Operator, type Scope } from '../admin/access.ts';
type Incident = {status:'open'|'assigned'|'investigating'|'resolved';version:number;assignee?:string;proof?:string};
type Action = {type:'assign';uid:string}|{type:'investigate'}|{type:'resolve';proof:string};
export function transition(caseFile:Incident, expected:number, action:Action, scope:Scope, actor:Operator,
  policy:Policy|undefined, now:number):Incident {
  authorize(policy,actor,'incidents.manage',scope,now);
  if (expected!==caseFile.version || !Number.isSafeInteger(expected)) throw Error('Version périmée');
  const version=expected+1;
  if (caseFile.status==='open' && action.type==='assign' && /^[a-zA-Z0-9_-]{1,64}$/.test(action.uid))
    return {status:'assigned',version,assignee:action.uid};
  if (caseFile.assignee!==actor.uid) throw Error('Dossier non attribué');
  if (caseFile.status==='assigned' && action.type==='investigate') return {...caseFile,status:'investigating',version};
  if (caseFile.status==='investigating' && action.type==='resolve' && /^[a-f0-9]{64}$/.test(action.proof))
    return {...caseFile,status:'resolved',version,proof:action.proof};
  throw Error('Transition interdite');
}

export type Notification = {
  key:string; scope:Scope; template:'demo-payment-v1'|'demo-offer-v1'|'demo-incident-v1'; stage:'queued'|'simulated'|'suppressed';
};
export function prepareNotification(recordId:string,scope:Scope,template:Notification['template']):Notification {
  if (!/^[a-f0-9]{64}$/.test(recordId) || !['demo-payment-v1','demo-offer-v1','demo-incident-v1'].includes(template))
    throw Error('Événement inconnu');
  return {key:createHash('sha256').update(JSON.stringify([recordId,scope.entity,scope.market,scope.region,
    scope.currency,template])).digest('hex'),scope:{...scope},template,stage:'queued'};
}

type Settings={lang:'fr'|'es';channel:'in-app';consent:boolean;configured:boolean;remaining:number};
const templates={
  'demo-incident-v1':{fr:'Incident de démonstration en attente d’investigation.',es:'Incidente de demostración pendiente de investigación.'},
  'demo-payment-v1':{fr:'Paiement confirmé en démonstration.',es:'Pago confirmado en demostración.'},
  'demo-offer-v1':{fr:'Offre de démonstration disponible.',es:'Oferta de demostración disponible.'}
};
// Simulation only. No transport or external recipient. Persist the returned state atomically with its quota.
export function simulateNotification(item:Notification,settings:Settings|undefined,actor:Operator,
  policy:Policy|undefined,now:number) {
  authorize(policy,actor,'notifications.simulate',item.scope,now);
  if (item.stage!=='queued') return {item,preview:null,remaining:settings?.remaining};
  if (!settings || settings.channel!=='in-app' || settings.consent!==true || settings.configured!==true ||
      !Number.isSafeInteger(settings.remaining) || settings.remaining<=0 || !['fr','es'].includes(settings.lang))
    return {item:{...item,stage:'suppressed' as const},preview:null,remaining:settings?.remaining};
  return {item:{...item,stage:'simulated' as const},preview:templates[item.template][settings.lang],
    remaining:settings.remaining-1};
}
export function notificationStats(items:Notification[],actor:Operator,policy:Policy|undefined,now:number) {
  if (items.length>250) throw Error('Page trop grande');
  const totals={queued:0,suppressed:0,simulated:0};
  const seen=new Map<string,string>();
  for(const item of items){
    authorize(policy,actor,'audit.read',item.scope,now);
    if (!Object.hasOwn(totals,item.stage)) throw Error('État inconnu');
    if (seen.has(item.key) && seen.get(item.key)!==item.stage) throw Error('Historique ambigu');
    if (!seen.has(item.key)) totals[item.stage]++;
    seen.set(item.key,item.stage);
  }
  return totals;
}
