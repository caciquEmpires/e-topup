import type {MetricSource} from './metricSource.ts';

// React may replay an effect for the same memoized source. Never reuse a completed
// measurement or share an entry by query text across mounts, accounts or refreshes.
const pending = new WeakMap<MetricSource,Promise<number|null>>();
export function pendingMetric(source:MetricSource, read:()=>Promise<number|null>){
  const existing=pending.get(source);
  if(existing) return existing;
  const request=read().finally(()=>pending.delete(source));
  pending.set(source,request);
  return request;
}
