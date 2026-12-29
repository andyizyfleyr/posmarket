/**
 * Le diagnostic des droits, côté tableau de bord.
 *
 * `digital-audit.ts` ne sait rien de la base : il compare des lignes et nomme
 * ce qu'il voit. Ce module fait la seule chose qui manquait — lire les droits
 * d'une boutique — puis délègue. Le script `db:audit:digital` lit la même
 * requête sur toute la base, sans dupliquer une règle.
 */
import { eq } from 'drizzle-orm'

import { db } from '@/db'
import { digitalBookings, digitalEntitlements, orders, products } from '@/db/schema'
import { buildDigitalAuditReport, type DigitalAuditReport } from '@/lib/digital-audit'

/** Borne la lecture : un diagnostic n'a pas besoin de tous les droits. */
const DEFAULT_LIMIT = 500

export async function loadDigitalAudit(
  storeId: string,
  options: { limit?: number; sample?: number } = {},
): Promise<DigitalAuditReport | null> {
  if (!storeId) return null

  try {
    const rows = await db
      .select({
        id: digitalEntitlements.id,
        kind: digitalEntitlements.kind,
        status: digitalEntitlements.status,
        licenseKey: digitalEntitlements.licenseKey,
        fileKey: products.digitalFileKey,
        links: products.digitalLinks,
        bookingStatus: digitalBookings.status,
        accessUntil: digitalEntitlements.accessUntil,
        expiresAt: digitalEntitlements.expiresAt,
        revokedAt: digitalEntitlements.revokedAt,
        paymentStatus: orders.paymentStatus,
        orderStatus: orders.status,
        orderId: orders.id,
        productName: products.name,
      })
      .from(digitalEntitlements)
      .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
      .leftJoin(products, eq(products.id, digitalEntitlements.productId))
      .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
      .where(eq(digitalEntitlements.storeId, storeId))
      .limit(Math.min(1000, Math.max(1, options.limit ?? DEFAULT_LIMIT)))

    return buildDigitalAuditReport(rows, { sample: options.sample })
  } catch (error) {
    /*
     * Un diagnostic cassé ne doit pas casser le tableau de bord : la carte
     * disparaît, et l'erreur reste dans les journaux du serveur.
     */
    console.error('[digital] diagnostic des droits impossible', error)
    return null
  }
}
