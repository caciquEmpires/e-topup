import {createHash} from 'node:crypto';
import type {Principal} from './merchantStore.ts';
import {authorize,type Scope} from './access.ts';

// Comparison only. Permissions always come from the verified private host.
export function formContext(session:Principal,scope:Scope,right:'extensions.manage'|'cms.edit'|'cms.publish'){
  const {actor,policy,delegatedRole}=session;
  authorize(policy,actor,right,scope,Date.now());
  return createHash('sha256').update(JSON.stringify([
    right==='extensions.manage'?'extensions':'studio',
    scope.entity,scope.market,scope.region,scope.currency,
    actor.uid,actor.version,delegatedRole
  ])).digest('hex');
}
