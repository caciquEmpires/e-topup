import type { Statement } from '../../src/server/admin/walletReport.ts';
import type { Policy } from '../../src/server/admin/access.ts';
export function demoWallets(): Statement[] {
  return (['HTG','DOP','USD'] as const).map((currency,i) => {
    const ownerUid = 'synthetic-only';
    const scope = {entity:'demo-entity', market:i === 0 ? 'demo-market-two' : 'demo-market', region:'demo-global', currency};
    return { scope, opening:0, previousTxId:'', complete:true,
      wallet:{id:ownerUid+'_'+currency,ownerUid,currency,balance:i===1 ? 7.26 : 7.25,lastTxId:currency+'-2'},
      entries:[
        {id:currency+'-1',ownerUid,currency,type:'DEPOSIT',direction:'CREDIT',amount:10,balanceBefore:0,balanceAfter:10},
        {id:currency+'-2',ownerUid,currency,type:'PURCHASE',direction:'DEBIT',amount:2.75,balanceBefore:10,balanceAfter:7.25}
      ]};
  });
}
export function financePolicy(uid:string): Policy {
  return {uid,version:1,revoked:false,grants:demoWallets().flatMap(({scope}) => [
    {action:'wallets.reconcile' as const,scope,effect:'allow' as const},
    {action:'finance.export' as const,scope,effect:'allow' as const}
  ])};
}
