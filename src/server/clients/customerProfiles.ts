import type { Firestore } from 'firebase-admin/firestore';
import type { AppLanguage, AppTheme } from '../../types/client.ts';

export type CustomerProfile = {
  id: string;
  label: string;
  reference: string;
  status: 'active' | 'inactive';
};
export type CustomerPreferences = { language: AppLanguage; theme: AppTheme; revision: number };
export const supportReasons = ['account', 'order', 'other'] as const;
export type SupportReason = typeof supportReasons[number];
export type SupportCase = { id: string; reason: SupportReason; stage: 'open' | 'closed'; createdAt: string };

export const validProfileId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export const customerProfiles = (db: Firestore, scope: string) =>
  db.collection('customerReadPartitions').doc(scope).collection('profiles');
