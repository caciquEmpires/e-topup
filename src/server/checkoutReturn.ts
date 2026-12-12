import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { StripeTransactionFlow } from '../types/client.ts';

type Mode = 'test' | 'live';
const lifetime = 60 * 60 * 1000;
const path = '/api/stripe/return-status';

// A distinct cookie per tab's checkout, without putting the session ID in its name.
function cookieName(id: string) {
  return '__Secure-etp-' + createHash('sha256').update(id).digest('hex').slice(0, 32);
}

function sign(secret: string, mode: Mode, session: string, ref: string, payload: string) {
  const key = hkdfSync('sha256', secret, '', 'etopup/checkout-return/v1', 32);
  return createHmac('sha256', Buffer.from(key)).update(JSON.stringify([mode, session, ref, payload])).digest();
}

export function issueCheckoutReturn(
  res: Response, secret: string, mode: Mode, session: string, ref: string, flow: StripeTransactionFlow
) {
  const payload = flow + '.' + (Date.now() + lifetime);
  const mac = sign(secret, mode, session, ref, payload).toString('base64url');
  res.set('Cache-Control', 'private, no-store');
  res.cookie(cookieName(session), payload + '.' + mac, {
    httpOnly: true, secure: true, sameSite: 'lax', path, maxAge: lifetime,
  });
}

export function readCheckoutReturn(
  req: Request, secret: string, mode: Mode, session: string, ref: string
): StripeTransactionFlow | null {
  if (!secret || !ref || ref.length > 64 || !session.startsWith('cs_' + mode + '_') ||
      !/^cs_(test|live)_[a-zA-Z0-9_-]{1,150}$/.test(session)) return null;
  const prefix = cookieName(session) + '=';
  const matches = (req.headers.cookie ?? '').split(';').map(s => s.trim()).filter(s => s.startsWith(prefix));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(prefix.length);
  const match = /^(guest_product|client_product|wallet_topup)\.(\d{13})\.([a-zA-Z0-9_-]{43})$/.exec(value);
  if (!match) return null;
  const [, flow, expiry, encoded] = match;
  const remaining = Number(expiry) - Date.now();
  if (remaining <= 0 || remaining > lifetime) return null;
  const expected = sign(secret, mode, session, ref, flow + '.' + expiry).toString('base64url');
  return timingSafeEqual(Buffer.from(expected), Buffer.from(encoded)) ? flow as StripeTransactionFlow : null;
}
