import {createHash} from 'node:crypto';
import type {OrderRow} from './readOrders.ts';

export function minor(total:OrderRow['total']) {
  if (!total || typeof total.amount!=='string' || !/^\d{1,16}(?:\.\d{1,2})?$/.test(total.amount)) return null;
  const [major,fraction='']=total.amount.split('.');
  return (BigInt(major)*100n+BigInt(fraction.padEnd(2,'0'))).toString();
}

export function receiptCode(eventKey:string,orderId:string,version:string) {
  return createHash('sha256').update(JSON.stringify([eventKey,orderId,version])).digest('hex');
}
