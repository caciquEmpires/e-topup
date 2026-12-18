// Recovery rehearsal only. No account mutations, session, grant, or fallback login.
import {createHash,randomBytes,verify,type KeyObject} from 'node:crypto';
import type {Policy} from '../../src/server/admin/access.ts';

type State={owner:Policy; locked:boolean; hold:boolean; epoch:number};
type Request={nonce:string;subject:string;epoch:number;version:number;issued:number;expires:number};
type Evidence={owner:Buffer;reviewer:Buffer};
const fail=():never=>{throw Error('Recovery unavailable');};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const valid=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<Number.MAX_SAFE_INTEGER;
export function challengeBytes(r:Request) {
  return Buffer.from(JSON.stringify(['demo-owner-recovery-v1',r.subject,r.nonce,r.epoch,r.version,r.issued,r.expires]));
}

// Each instance is bound to one pre-enrolled demo owner. Only one outstanding challenge.
export function recoveryFixture(enrolled:string,ownerKey:KeyObject,reviewKey:KeyObject) {
  const fingerprint=(key:KeyObject)=>{
    if(key.type!=='public'||key.asymmetricKeyType!=='ed25519') return fail();
    return key.export({type:'spki',format:'der'});
  };
  if(!/^demo-[a-z0-9-]{1,48}$/.test(enrolled)||fingerprint(ownerKey).equals(fingerprint(reviewKey))) return fail();
  let pending:Request|undefined;
  let consumed=0;
  function eligible(state:State,now:number) {
    if (!valid(now)||state.owner.uid!==enrolled||state.locked!==true||state.hold!==false||
        state.owner.revoked!==false||!valid(state.owner.version)||!valid(state.epoch)||state.epoch<=consumed) fail();
  }
  return {
    begin(state:State,now:number){
      eligible(state,now);
      if(!valid(now+300000)) return fail();
      pending={nonce:randomBytes(32).toString('hex'),subject:digest(enrolled),epoch:state.epoch,
        version:state.owner.version,issued:now,expires:now+300000};
      return {...pending};
    },
    cancel(){pending=undefined;},
    finish(state:State,proof:Evidence,now:number){
      const request=pending;
      pending=undefined;
      eligible(state,now);
      if(!request||request.epoch!==state.epoch||request.version!==state.owner.version||
          now<request.issued||now>=request.expires) return fail();
      const payload=challengeBytes(request);
      if(!verify(null,payload,ownerKey,proof.owner)||!verify(null,payload,reviewKey,proof.reviewer)) return fail();
      consumed=state.epoch;
      // No un-revocation, change of subject, or replacement of grants. Old sessions become stale.
      const next=structuredClone(state);
      next.locked=false;
      next.epoch++;
      next.owner.version++;
      return {next,audit:{action:'fixture-recovery',subject:request.subject,at:now,
        version:next.owner.version,challenge:digest(request.nonce)}};
    }
  };
}
