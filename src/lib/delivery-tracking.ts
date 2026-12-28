import { randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { orders } from '@/db/schema';

/**
 * Lien de suivi public d'une commande.
 *
 * Un jeton opaque, tiré au hasard, sans rapport avec l'identifiant de la
 * commande : posséder l'URL ne permet pas de deviner les autres, et le lien
 * survit à la déconnexion de l'acheteur — c'est ce qu'on peut envoyer par
 * WhatsApp ou par e-mail.
 */

/** 18 octets ≈ 24 caractères base64url : non devinable, court dans un SMS. */
export function createTrackingToken(): string {
  return randomBytes(18).toString('base64url');
}

/** Chemin public du suivi (relatif : le domaine change selon l'environnement). */
export function trackingPath(token: string | null | undefined): string | null {
  return token ? `/suivi/${token}` : null;
}

/**
 * Garantit qu'une commande possède un jeton, même si elle a été créée avant
 * cette fonctionnalité (ou par un chemin qui ne le fournissait pas).
 *
 * L'écriture est conditionnelle (`tracking_token IS NULL`) : deux appels
 * simultanés ne peuvent pas produire deux jetons différents.
 */
export async function ensureTrackingToken(orderId: string): Promise<string | null> {
  if (!orderId) return null;
  try {
    const [row] = await db
      .select({ token: orders.trackingToken })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!row) return null;
    if (row.token) return row.token;

    const token = createTrackingToken();
    await db
      .update(orders)
      .set({ trackingToken: token })
      .where(sql`${orders.id} = ${orderId} AND ${orders.trackingToken} IS NULL`);

    const [fresh] = await db
      .select({ token: orders.trackingToken })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    return fresh?.token ?? token;
  } catch (error) {
    console.error('[delivery] jeton de suivi:', error);
    return null;
  }
}
