// Run only on synthetic data. No Firebase initialization or persistent key.
import assert from 'node:assert/strict';
import {fixtureProviders} from '../../src/server/orders/fixtureProof.ts';
import {fixture,orderPath,demoBinding} from './proof-fixture.ts';
import {demoSource,paymentDoubles} from './payment-doubles.ts';

const [, ,name,currency='USD',limitMinor='1200']=process.argv;
const provider=fixtureProviders.find(id=>id===name);
if(!provider||!['USD','HTG','DOP'].includes(currency)||process.argv.length>5)
  throw Error('Usage: payments-local.ts <stripe-double|paypal-double|mobile-double|bank-double> [USD|HTG|DOP] [limitMinor]');
const {db,rows,detail}=fixture();
rows.get(orderPath)!.total={amount:'12.00',currency};
const source=demoSource(provider,currency as 'USD'|'HTG'|'DOP',demoBinding);
const accept=paymentDoubles(db,[{...source.profile,limitMinor}],new Map([[provider,source.key]]));
const proof=source.sign();
if(BigInt(limitMinor)<1200n){
  await assert.rejects(accept(provider,...proof),/Simulation refusée/);
  assert.equal((await detail())?.receipt,null);
  console.log(JSON.stringify({mode:'fixture',provider,currency,result:'limit-refused'}));
} else {
  const results=await Promise.all([accept(provider,...proof),accept(provider,...proof)]);
  assert.deepEqual(results,['confirmed','replay']);
  const receipt=(await detail())?.receipt;
  assert.equal(receipt?.kind,'demo-non-fiscal');
  console.log(JSON.stringify({mode:'fixture',provider,currency,results,receipt:receipt.kind,total:receipt.total}));
}
