import type {
  ClientDeposit,
  ClientDepositStatus,
  StoreSettings,
  StripePaymentConfig,
} from '../types/client.ts';
import type { StripeSettlementSnapshot, StripeTopupQuote } from '../utils/stripeTopup.ts';

export class StripeFirestorePermissionError extends Error {
  status = 503;
  code = 'firestore_permission_denied';

  constructor(message?: string) {
    super(
      message ||
        'Accès Firestore Admin refusé (IAM PERMISSION_DENIED sur le projet Firebase).'
    );
    this.name = 'StripeFirestorePermissionError';
  }
}

export function isFirestorePermissionError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof StripeFirestorePermissionError) return true;
  const e = err as { code?: unknown; message?: unknown; status?: unknown };
  if (e.code === 7 || e.code === 'permission-denied' || e.code === 'PERMISSION_DENIED') {
    return true;
  }
  const msg = typeof e.message === 'string' ? e.message : String(err);
  return /PERMISSION_DENIED|Missing or insufficient permissions/i.test(msg);
}

export interface CreateGatewayDepositInput {
  id: string;
  ownerUid: string;
  clientEmail: string;
  clientName: string;
  quote: StripeTopupQuote;
  adaptivePricingEnabled: boolean;
}

export type StripeWebhookAction =
  | 'credit'
  | 'pending'
  | 'fail'
  | 'expire'
  | 'refund'
  | 'dispute_created'
  | 'dispute_closed'
  | 'noop';

export interface StripeWebhookMutationInput {
  eventId: string;
  eventType: string;
  action: StripeWebhookAction;
  depositId?: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  stripeChargeId?: string;
  snapshot?: StripeSettlementSnapshot | null;
  disputeStatus?: string;
  failureReason?: string;
}

export interface StripeWebhookMutationResult {
  duplicate: boolean;
  alreadyCredited: boolean;
  depositFound: boolean;
  depositId?: string;
  status?: ClientDepositStatus;
}

export interface StripeStoreHealth {
  ok: boolean;
  permissionDenied: boolean;
  error: string | null;
}

export interface StripeWalletStore {
  probeHealth(): Promise<StripeStoreHealth>;
  getStoreSettings(): Promise<StoreSettings>;
  getPaymentConfig(): Promise<StripePaymentConfig>;
  savePaymentConfig(
    config: StripePaymentConfig,
    adminEmail: string
  ): Promise<StripePaymentConfig>;
  createGatewayDeposit(input: CreateGatewayDepositInput): Promise<ClientDeposit>;
  attachStripeSessionToDeposit(
    depositId: string,
    stripeSessionId: string,
    paymentRef: string
  ): Promise<void>;
  markGatewayDepositFailedCreation(depositId: string, reason: string): Promise<void>;
  markGatewayDepositCancelled(depositId: string, ownerUid: string): Promise<ClientDeposit | null>;
  getDepositByIdForUser(depositId: string, uid: string): Promise<ClientDeposit | null>;
  listRecentGatewayDepositsAdmin(limitCount?: number): Promise<ClientDeposit[]>;
  processStripeWebhookEventAtomic(
    input: StripeWebhookMutationInput
  ): Promise<StripeWebhookMutationResult>;
}
