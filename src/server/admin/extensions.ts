import { authorize, type Policy, type Operator, type Scope } from './access.ts';

const dependencies = {
  core: [], catalog: ['core'], pages: ['core'], navigation: ['pages'], media: ['pages'],
  storefront: ['pages','navigation','media','catalog'], promotions: ['catalog'],
  campaigns: ['promotions'], statistics: ['campaigns']
} as const;
export type ModuleId = keyof typeof dependencies;
export const modules = Object.keys(dependencies) as ModuleId[];
export type State = {revision:number; active:ModuleId[]};
export function inspectModules(state: State) {
  if (!Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.active) ||
      !state.active.includes('core') || new Set(state.active).size !== state.active.length ||
      state.active.some(x=>typeof x!=='string'||!Object.hasOwn(dependencies,x))) throw Error('Registre invalide');
  const result = modules.map(id=>({
    id, enabled:state.active.includes(id), requires:[...dependencies[id]],
    missing:dependencies[id].filter(dep=>!state.active.includes(dep)),
  }));
  if (result.some(m=>m.enabled && m.missing.length)) throw Error('Dépendance active requise');
  return result;
}
export function setModule(state:State, expected:number, id:ModuleId, enabled:boolean,
  actor:Operator, policy:Policy|undefined, scope:Scope, now:number): State {
  authorize(policy,actor,'extensions.manage',scope,now);
  inspectModules(state);
  if (typeof id!=='string'||!Object.hasOwn(dependencies,id) || typeof enabled !== 'boolean' || state.revision !== expected ||
      id === 'core') throw Error('Modification de module refusée');
  if (state.active.includes(id)===enabled) return state;
  const next = {revision:state.revision+1,active:enabled?[...state.active,id]:state.active.filter(x=>x!==id)};
  inspectModules(next);
  return next;
}
