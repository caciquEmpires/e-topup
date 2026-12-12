type Health={id:string;state:string;pages:number};
export type Alert={id:string;since:number;last:number;failures:number;reason:'partial'|'unavailable'};

// One open incident per linked supplier. A new binding starts a new observation series.
export function supplierAlerts(health:Health[], previous:Alert[], generation:number) {
  const prior=new Map(previous.map(a=>[a.id,a]));
  if (prior.size!==previous.length||previous.length>12||health.length>12||
      new Set(health.map(x=>x.id)).size!==health.length||!Number.isSafeInteger(generation)||generation<1)
    throw Error('Invalid supplier history');
  const alerts:Alert[]=[];
  const recovered:string[]=[];
  for (const current of health) {
    const {id,state}=current;
    const old=prior.get(id);
    if (old && (old.last!==generation-1||!Number.isSafeInteger(old.since)||old.since<1||
        old.since>old.last||old.failures!==generation-old.since)) throw Error('Invalid incident sequence');
    if (state==='ready') {
      if (old) recovered.push(id);
    } else if (state==='partial'||state==='unavailable') {
      alerts.push({id,since:old?.since??generation,last:generation,failures:(old?.failures??0)+1,reason:state});
    } else if (state!=='unlinked') throw Error('Unknown supplier state');
  }
  return {alerts,recovered};
}
