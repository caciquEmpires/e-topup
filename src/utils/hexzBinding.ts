import { createHash } from 'node:crypto';

/**
 * Lie une commande HEXZ à son propriétaire (uid) et à sa commande Firestore.
 * La valeur est écrite dans le champ `note` de la commande HEXZ au moment de la
 * création (côté serveur) et revérifiée avant toute lecture des codes livrés.
 * Un client ne peut donc plus pointer `hexzOrderId` vers la commande d'un autre.
 */
export function buildHexzOrderNote(uid: string, orderId: string): string {
  const digest = createHash('sha256').update(`${uid}:${orderId}`).digest('hex').slice(0, 40);
  return `ETP-CLI:${digest}`;
}

export function isHexzOrderBoundTo(
  note: string | null | undefined,
  uid: string,
  orderId: string
): boolean {
  if (typeof note !== 'string' || !uid || !orderId) return false;
  return note.trim() === buildHexzOrderNote(uid, orderId);
}
