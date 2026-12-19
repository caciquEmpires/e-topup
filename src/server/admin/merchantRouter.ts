import {merchantIncidentRouter} from './merchantIncidentRouter.ts';
import {merchantRoleRouter,type RoleOptions} from './merchantRoleRouter.ts';
import {merchantHistoryRouter,type HistoryOptions} from './merchantHistoryRouter.ts';
import {merchantSupplyRouter} from './merchantSupplyRouter.ts';
import {Router} from 'express';
import {merchantContentRouter} from './merchantContentRouter.ts';
import {merchantFinanceRouter} from './merchantFinanceRouter.ts';
import {merchantExtensionsRouter} from './merchantExtensionsRouter.ts';

// Private host only. Allocate one authenticated store per request. No default
// identity, production mount, environment switch or fallback to demo policies.
export function merchantRouter(verify:Parameters<typeof merchantExtensionsRouter>[0],history?:HistoryOptions,
  roles?:RoleOptions){
  if(Buffer.isBuffer(history?.key)&&Buffer.isBuffer(roles?.key)&&history.key.equals(roles.key))
    throw Error('Clés du journal et des rôles obligatoirement distinctes');
  const router=Router();
  router.use('/extensions',merchantExtensionsRouter(verify));
  router.use('/studio',merchantContentRouter(verify));
  router.use('/finance',merchantFinanceRouter(verify));
  router.use('/supply',merchantSupplyRouter(verify));
  router.use('/supply-incidents',merchantIncidentRouter(verify));
  router.use('/history',merchantHistoryRouter(verify,history));
  router.use('/roles',merchantRoleRouter(verify,roles));
  return router;
}
