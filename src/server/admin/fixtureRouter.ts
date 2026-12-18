import { Router } from 'express';
import type { Auth } from 'firebase-admin/auth';
import { verifiedOperator } from '../orders/readOrders.ts';
import { Forbidden, type Policy } from './access.ts';
import { walletReport, type Statement } from './walletReport.ts';
export type Snapshot = { policy: Policy | undefined; statements: Statement[] };
export function fixtureFinance(auth: Auth, snapshot: (uid:string) => Promise<Snapshot>) {
  const router = Router();
  router.use((_req,res,next) => { res.set('Cache-Control','no-store'); next(); });
  router.use(verifiedOperator(auth));
  router.get('/wallets', async (req,res) => {
    const format = req.query.format ?? 'json';
    if (!['csv','json'].includes(String(format)) || typeof format !== 'string' ||
        Object.keys(req.query).some(k => k !== 'format')) return void res.sendStatus(400);
    try {
      const uid = res.locals.uid;
      const {policy,statements} = await snapshot(uid);
      if (!policy) throw new Forbidden();
      const result = walletReport({uid,version:policy.version},policy,statements,format === 'csv',Date.now());
      if (typeof result === 'string') res.attachment('demo-wallets.csv').type('text/csv').send(result);
      else res.json({mode:'fixture',rows:result});
    } catch (err) { res.sendStatus(err instanceof Forbidden ? 403 : 503); }
  });
  return router;
}
