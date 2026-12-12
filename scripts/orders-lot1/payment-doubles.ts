// Local-only contracts, not provider SDKs. No URL, credentials, webhook or delivery path.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {fixtureProviders,recordFixtureProof,type FixtureEvent,type FixtureProvider}
  from '../../src/server/orders/fixtureProof.ts';

type Binding=Pick<FixtureEvent,'orderId'|'version'|'checkout'|'scope'|'customer'>;
type Profile={provider:FixtureProvider;enabled:boolean;scope:string;currency:'USD'|'DOP'|'HTG';limitMinor:string};
const reject=():never=>{throw Error('Simulation refusée');};
function fields(value:unknown,names:string){
  const keys=names.split(' ');
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
      !keys.every(k=>Object.hasOwn(value,k))) return reject();
  return value as Record<string,unknown>;
}
const minor=(x:unknown):string=>typeof x==='string'&&/^[1-9][0-9]{0,17}$/.test(x)?x:reject();
function decimal(x:unknown){
  if(typeof x!=='string'||!/^(0|[1-9][0-9]{0,15})\.[0-9]{2}$/.test(x)) return reject();
  return minor(BigInt(x.replace('.','')).toString());
}
function normalize(provider:FixtureProvider,payload:unknown){
  if(provider==='paypal-double'){
    const p=fields(payload,'status finalCapture amount');
    const amount=fields(p.amount,'currency_code value');
    if(p.status!=='COMPLETED'||p.finalCapture!==true) return reject();
    return {currency:amount.currency_code,amountMinor:decimal(amount.value)};
  }
  if(provider==='stripe-double'){
    const p=fields(payload,'status livemode currency amount_received');
    if(p.status!=='succeeded'||p.livemode!==false||typeof p.currency!=='string'||
        !/^[a-z]{3}$/.test(p.currency)||!Number.isSafeInteger(p.amount_received)) return reject();
    return {currency:p.currency.toUpperCase(),amountMinor:minor(String(p.amount_received))};
  }
  const p=fields(payload,'status currency amount');
  if(p.status!=='settled') return reject();
  return {currency:p.currency,amountMinor:provider==='mobile-double'?minor(p.amount):decimal(p.amount)};
}

// Each simulated source has an independent temporary verification key.
// A configuration change requires a new registry. Credentials never enter the configuration.
export function paymentDoubles(db:Firestore,profiles:Profile[],keys:ReadonlyMap<FixtureProvider,Buffer>){
  if(!Array.isArray(profiles)||!profiles.length||profiles.length>fixtureProviders.length) return reject();
  const registry=new Map<FixtureProvider,{profile:Profile;key:Buffer}>();
  for(const profile of profiles){
    fields(profile,'provider enabled scope currency limitMinor');
    const {provider,enabled,scope,currency,limitMinor}=profile;
    const key=keys.get(provider);
    if(!fixtureProviders.includes(provider)||registry.has(provider)||typeof enabled!=='boolean'||
        typeof scope!=='string'||!/^demo(?:-[a-z0-9-]{1,40})?$/.test(scope)||
        !['USD','DOP','HTG'].includes(currency)||!Buffer.isBuffer(key)||key.length!==32||
        [...registry.values()].some(entry=>entry.key.equals(key))) return reject();
    minor(limitMinor);
    registry.set(provider,{profile:{...profile},key:Buffer.from(key)});
  }
  const internal=randomBytes(32);
  return async(provider:FixtureProvider,raw:Buffer,signature:Buffer)=>{
    const entry=registry.get(provider);
    if(!entry?.profile.enabled||!Buffer.isBuffer(raw)||raw.length>4096||
        !Buffer.isBuffer(signature)||signature.length!==32||
        !timingSafeEqual(signature,createHmac('sha256',entry.key).update(raw).digest())) return reject();
    const e=fields(JSON.parse(raw.toString('utf8')),'mode provider eventId paymentId binding payload');
    const binding=fields(e.binding,'orderId version checkout scope customer') as Binding;
    const {currency,amountMinor}=normalize(provider,e.payload);
    if(e.mode!=='test'||e.provider!==provider||typeof e.eventId!=='string'||typeof e.paymentId!=='string'||
        binding.scope!==entry.profile.scope||currency!==entry.profile.currency||
        BigInt(amountMinor)>BigInt(entry.profile.limitMinor)) return reject();
    const event:FixtureEvent={mode:'test',provider,eventId:e.eventId,paymentId:e.paymentId,
      orderId:binding.orderId,version:binding.version,checkout:binding.checkout,scope:binding.scope,
      customer:binding.customer,currency:entry.profile.currency,amountMinor,result:'captured'};
    const body=Buffer.from(JSON.stringify(event));
    return recordFixtureProof(db,body,createHmac('sha256',internal).update(body).digest('hex'),internal);
  };
}

export function demoSource(provider:FixtureProvider,currency:Profile['currency'],binding:Binding){
  const key=randomBytes(32);
  const profile:Profile={provider,enabled:true,scope:binding.scope,currency,limitMinor:'1200'};
  const payload=provider==='paypal-double'?
    {status:'COMPLETED',finalCapture:true,amount:{currency_code:currency,value:'12.00'}}:
    provider==='stripe-double'?{status:'succeeded',livemode:false,currency:currency.toLowerCase(),amount_received:1200}:
    {status:'settled',currency,amount:provider==='mobile-double'?'1200':'12.00'};
  function sign(changes:Record<string,unknown>={}){
    const raw=Buffer.from(JSON.stringify({mode:'test',provider,eventId:'demo-event',paymentId:'demo-payment',
      binding,payload,...changes}));
    return [raw,createHmac('sha256',key).update(raw).digest()] as const;
  }
  return {profile,key,payload,sign};
}
