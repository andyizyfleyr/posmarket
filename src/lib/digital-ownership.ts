import { db } from '@/db'
import { digitalEntitlements, orders } from '@/db/schema'
import { and, desc, eq, gt, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { getAuthUserId } from '@/lib/authorization'
import { buyerIpHash, ipRecognitionEnabled, readVisitorId } from '@/lib/visitor'

/**
 * « Cet acheteur a-t-il déjà payé ce fichier ? »
 *
 * La fiche produit affiche « Télécharger » au lieu de « Acheter » quand la
 * réponse est oui — c'est la seule chose que ce module décide.
 *
 * Trois preuves, dans cet ordre de fiabilité :
 *
 *   1. **le compte** — l'utilisateur connecté qui a commandé (`buyer_user_id`) ;
 *   2. **l'appareil** — le cookie `pm_visiteur` inscrit au paiement. Aucun faux
 *      positif possible : c'est la même machine qui a payé ;
 *   3. **l'IP** — même empreinte IP qu'une commande récente. Filet pour un
 *      acheteur qui change d'appareil sur le même réseau, mais approximatif :
 *      deux inconnus derrière le même routeur mobile partagent une IP publique.
 *      D'où une fenêtre courte, et l'interrupteur `DIGITAL_IP_RECOGNITION=off`.
 *
 * Ce module ne fait que **retrouver un jeton existant** : il n'ouvre aucun
 * droit. La validité du lien (paiement, révocation, expiration, quota) reste
 * décidée par `resolveDigitalAccess`, au moment du téléchargement.
 */

/** Au-delà, l'IP n'est plus une preuve : les réseaux mobiles la réattribuent. */
export const IP_RECOGNITION_DAYS = 7;

const MAX_PRODUCTS = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OwnedDigitalVia = 'compte' | 'appareil' | 'ip';

export type OwnedDigital = {
  token: string;
  orderId: string;
  purchasedAt: string | null;
  via: OwnedDigitalVia;
};

/**
 * Jetons d'accès déjà payés, par identifiant de produit.
 *
 * Ne renvoie que des produits payés, non révoqués, non expirés — sinon la fiche
 * afficherait « Télécharger » pour ouvrir un lien mort.
 */
export async function resolveOwnedDigital(productIds: string[]): Promise<Record<string, OwnedDigital>> {
  const ids = Array.from(
    new Set((productIds || []).map((id) => String(id || '').trim()).filter((id) => UUID_RE.test(id))),
  ).slice(0, MAX_PRODUCTS);
  if (ids.length === 0) return {};

  try {
    const [userId, visitorId, ipHash] = await Promise.all([
      getAuthUserId(),
      readVisitorId(),
      ipRecognitionEnabled() ? buyerIpHash() : Promise.resolve(null),
    ]);

    const cutoff = new Date(Date.now() - IP_RECOGNITION_DAYS * 86_400_000);

    const proofs = [
      userId ? eq(orders.buyerUserId, userId) : undefined,
      visitorId
        ? sql`EXISTS (
              SELECT 1 FROM digital_buyer_devices d
               WHERE d.order_id = ${orders.id} AND d.visitor_id = ${visitorId}
            )`
        : undefined,
      ipHash ? and(eq(orders.buyerIpHash, ipHash), gte(orders.date, cutoff)) : undefined,
    ].filter(Boolean);

    if (proofs.length === 0) return {};

    const rows = await db
      .select({
        productId: digitalEntitlements.productId,
        token: digitalEntitlements.token,
        orderId: digitalEntitlements.orderId,
        purchasedAt: orders.date,
        byAccount: userId ? eq(orders.buyerUserId, userId) : sql<boolean>`false`,
        byIp: ipHash ? eq(orders.buyerIpHash, ipHash) : sql<boolean>`false`,
      })
      .from(digitalEntitlements)
      .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
      .where(
        and(
          inArray(digitalEntitlements.productId, ids),
          sql`UPPER(COALESCE(${orders.paymentStatus}, '')) = 'PAID'`,
          isNull(digitalEntitlements.revokedAt),
          or(isNull(digitalEntitlements.expiresAt), gt(digitalEntitlements.expiresAt, new Date())),
          or(...proofs),
        ),
      )
      .orderBy(desc(orders.date))
      .limit(200);

    const owned: Record<string, OwnedDigital> = {};
    for (const row of rows) {
      const productId = row.productId ? String(row.productId) : '';
      // Le premier trouvé gagne : les lignes sont déjà triées du plus récent au
      // plus ancien, donc un rachat récent pointe vers son propre jeton.
      if (!productId || owned[productId]) continue;
      owned[productId] = {
        token: row.token,
        orderId: row.orderId,
        purchasedAt: row.purchasedAt ? new Date(row.purchasedAt).toISOString() : null,
        via: row.byAccount ? 'compte' : row.byIp ? 'ip' : 'appareil',
      };
    }
    return owned;
  } catch (error) {
    // Un catalogue ne doit jamais tomber parce qu'un rapprochement a échoué :
    // au pire l'acheteur revoit « Acheter », il retrouvera son lien par e-mail.
    console.error('[digital] rapprochement acheteur impossible', error);
    return {};
  }
}
