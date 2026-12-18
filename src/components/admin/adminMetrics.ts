import { pendingMetric } from './pendingMetric';
import {useEffect, useMemo, useState} from 'react';
import {db} from '../../firebase';
import {loadMetric} from './loadMetric';
import {merchantOrders, merchantCards, walletBalances, type MetricSource, type CommercialFilters, type MerchantCurrency} from './metricSource';

export {currencies, defaultCommercialFilters, type CommercialFilters, type MerchantCurrency} from './metricSource';
export type Measurement = number | 'loading' | null;

function useMetric(source: MetricSource | null): Measurement {
  const [result, setResult] = useState<{source: MetricSource; value: number | null}>();
  useEffect(() => {
    if (!source) return;
    let active = true;
    void pendingMetric(source, () => loadMetric(db, source)).then(
      value => { if (active) setResult({source, value}); },
      () => { if (active) setResult({source, value: null}); }
    );
    return () => { active = false; };
  }, [source]);
  // An earlier request, even with the same filters, cannot fill a new session or refresh.
  if (!source) return null;
  return result?.source === source ? result.value : 'loading';
}

export function useMerchantOrderCount(uid: string | null, filters: CommercialFilters): Measurement {
  const {days, currency, market, supplier, product} = filters;
  const source = useMemo(() => merchantOrders(uid, {days, currency, market, supplier, product}, Date.now()),
    [uid, days, currency, market, supplier, product]);
  return useMetric(source);
}

export function useMerchantCardCount(uid: string | null): Measurement {
  return useMetric(useMemo(() => merchantCards(uid), [uid]));
}

export function useClientWalletBalance(uid: string | null, currency: MerchantCurrency): Measurement {
  return useMetric(useMemo(() => walletBalances(uid, currency), [uid, currency]));
}
