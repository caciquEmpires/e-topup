import { collection, getAggregateFromServer, getCountFromServer, sum, query, Timestamp, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from '../../firebase';

export type MerchantCurrency = 'DOP' | 'HTG' | 'USD';
export type Measurement = number | 'loading' | null;

export interface CommercialFilters {
  days: 7 | 30 | 90;
  currency: MerchantCurrency;
  market: string;
  product: string;
  supplier: string;
}

export const currencies: MerchantCurrency[] = ['DOP', 'HTG', 'USD'];
export const defaultCommercialFilters: CommercialFilters = {
  days: 30, currency: 'DOP', market: '', product: '', supplier: '',
};

export function useMerchantOrderCount(uid: string | null, filters: CommercialFilters): Measurement {
  const { days, currency, market, product, supplier } = filters;
  const key = JSON.stringify([uid, days, currency, market, product, supplier]);
  const [result, setResult] = useState<{ key: string; value: number | null }>();
  const supported = Boolean(uid) && !market && !supplier;

  useEffect(() => {
    if (!uid || market || supplier) return;
    let active = true;
    // Firestore timestamps and saleCurrency are the persisted order fields.
    // Region is a product attribute, and supplierOrderRef is a reference rather than a supplier ID.
    const cutoff = Timestamp.fromMillis(Date.now() - days * 86_400_000);
    const orders = query(
      collection(db, 'users', uid, 'orders'),
      where('ownerId', '==', uid),
      where('saleCurrency', '==', currency),
      where('createdAt', '>=', cutoff),
      ...(product ? [where('productName', '==', product)] : [])
    );
    void getCountFromServer(orders).then(
      (snapshot) => { if (active) setResult({ key, value: snapshot.data().count }); },
      () => { if (active) setResult({ key, value: null }); }
    );
    return () => { active = false; };
  }, [key, uid, days, currency, market, product, supplier]);

  if (!supported) return null;
  return result?.key === key ? result.value : 'loading';
}

export function useMerchantCardCount(uid: string | null): Measurement {
  const [result, setResult] = useState<{ uid: string; value: number | null }>();
  useEffect(() => {
    if (!uid) return;
    let active = true;
    const stock = query(
      collection(db, 'users', uid, 'walletCards'),
      where('ownerId', '==', uid),
      where('status', '==', 'ACTIF')
    );
    void getCountFromServer(stock).then(
      (snapshot) => { if (active) setResult({ uid, value: snapshot.data().count }); },
      () => { if (active) setResult({ uid, value: null }); }
    );
    return () => { active = false; };
  }, [uid]);
  if (!uid) return null;
  return result?.uid === uid ? result.value : 'loading';
}

export function useClientWalletBalance(uid: string | null, currency: MerchantCurrency): Measurement {
  const key = uid ? uid + ':' + currency : null;
  const [result, setResult] = useState<{ key: string; value: number | null }>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    const wallets = query(collection(db, 'clientWallets'), where('currency', '==', currency));
    // Existing rules allow this read to a verified administrator. No wallet documents are returned.
    void getAggregateFromServer(wallets, { balance: sum('balance') }).then(
      (snapshot) => {
        const balance = snapshot.data().balance;
        if (active) setResult({ key, value: Number.isFinite(balance) ? balance : null });
      },
      () => { if (active) setResult({ key, value: null }); }
    );
    return () => { active = false; };
  }, [key, currency]);
  if (!key) return null;
  return result?.key === key ? result.value : 'loading';
}
