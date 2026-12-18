import {collection, getAggregateFromServer, getCountFromServer, sum, query, Timestamp, where, type Firestore} from 'firebase/firestore';
import {measurement, type MetricSource} from './metricSource';

export async function loadMetric(db: Firestore, source: MetricSource) {
  const constraints = source.conditions.map(([field, op, value]) =>
    where(field, op, typeof value === 'number' ? Timestamp.fromMillis(value) : value));
  const q = query(collection(db, source.path), ...constraints);
  const value = source.operation === 'count'
    ? (await getCountFromServer(q)).data().count
    : (await getAggregateFromServer(q, {balance: sum('balance')})).data().balance;
  return measurement(source.operation, value);
}
