'use server';

import { after } from 'next/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { getAuthUserId, requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { rateLimitShared } from '@/lib/rate-limit-db';
import { notify } from '@/lib/notifications';
import { getStoreContact } from '@/lib/notifications';

const uuid = z.string().uuid();

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000),
}).strict();

async function sellerPermission(storeId: string, permission: 'canManageOrders' | 'canManageProducts') {
  if (!uuid.safeParse(storeId).success) return false;
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return false;
  const result = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  return result.permissions[permission] === true;
}

/**
 * Avis du client, une seule fois, et seulement après une prestation terminée.
 *
 * Le statut, l'appartenance de la demande et l'unicité sont vérifiés dans la
 * même instruction : un client ne peut ni noter une demande qui n'est pas la
 * sienne, ni noter un rendez-vous à venir, ni déposer deux avis.
 */
export async function createServiceReviewAction(requestId: string, input: unknown) {
  const userId = await getAuthUserId();
  const parsed = reviewSchema.safeParse(input);
  if (!userId || !uuid.safeParse(requestId).success || !parsed.success) {
    return { success: false, error: 'Avis invalide ou session expirée.' };
  }
  if (!(await rateLimitShared(`service-review:${userId}`, 10, 60 * 60_000)).ok) {
    return { success: false, error: 'Trop d’avis envoyés. Réessayez plus tard.' };
  }
  try {
    const result = await db.execute(sql`
      INSERT INTO service_reviews (request_id,store_id,customer_id,rating,comment)
      SELECT r.id,r.store_id,r.customer_id,${parsed.data.rating},${parsed.data.comment}
      FROM service_requests r
      WHERE r.id=${requestId} AND r.customer_id=${userId} AND r.status='completed'
      RETURNING store_id, rating`);
    if (!result.rows.length) {
      const existing = await db.execute(sql`SELECT 1 FROM service_reviews WHERE request_id=${requestId} LIMIT 1`);
      return {
        success: false,
        error: existing.rows.length
          ? 'Vous avez déjà laissé un avis pour cette prestation.'
          : 'Seule une prestation terminée peut être notée.',
      };
    }
    const row = result.rows[0] as { store_id: string; rating: number };
    after(async () => {
      const contact = await getStoreContact(row.store_id).catch(() => null);
      if (!contact) return;
      await notify({
        userId: contact.ownerId,
        email: contact.email,
        phone: contact.phone,
        eventType: 'NOUVEL_AVIS',
        title: 'Nouvel avis reçu',
        body: `Un client a noté une prestation ${row.rating}/5. Vous pouvez répondre publiquement depuis vos demandes.`,
        emailData: { rating: row.rating, store: contact.name },
      }).catch(() => {});
    });
    return { success: true };
  } catch {
    return { success: false, error: 'Impossible d’enregistrer cet avis.' };
  }
}

/** Réponse publique du prestataire, une seule fois par avis. */
export async function replyServiceReviewAction(storeId: string, requestId: string, reply: unknown) {
  const parsed = z.string().trim().min(2).max(2000).safeParse(reply);
  if (!uuid.safeParse(requestId).success || !parsed.success || !(await sellerPermission(storeId, 'canManageOrders'))) {
    return { success: false, error: 'Réponse invalide ou accès refusé.' };
  }
  try {
    const result = await db.execute(sql`
      UPDATE service_reviews SET provider_reply=${parsed.data}, replied_at=now(), updated_at=now()
      WHERE request_id=${requestId} AND store_id=${storeId} AND provider_reply IS NULL
      RETURNING request_id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Avis introuvable ou déjà commenté.' };
  } catch {
    return { success: false, error: 'Impossible d’enregistrer cette réponse.' };
  }
}

/**
 * Avis publics d'une boutique Service.
 *
 * La moyenne n'est publiée qu'à partir de trois avis : en dessous, une note
 * unique raconte plus la mauvaise humeur d'un client qu'une qualité réelle.
 */
export async function listServiceReviewsAction(storeId: string) {
  if (!uuid.safeParse(storeId).success) return { success: false, error: 'Boutique introuvable.', reviews: [], average: null, count: 0 };
  try {
    const [summary, rows] = await Promise.all([
      db.execute(sql`
        SELECT count(*)::int AS count, round(avg(rating)::numeric, 1) AS average
        FROM service_reviews WHERE store_id=${storeId}`),
      db.execute(sql`
        SELECT r.request_id, r.rating, r.comment, r.provider_reply, r.replied_at, r.created_at,
          split_part(p.full_name, ' ', 1) AS customer_name,
          sr.snapshot->>'name' AS service_name
        FROM service_reviews r
        JOIN profiles p ON p.id=r.customer_id
        JOIN service_requests sr ON sr.id=r.request_id
        WHERE r.store_id=${storeId}
        ORDER BY r.created_at DESC LIMIT 20`),
    ]);
    const summaryRow = summary.rows[0] as { count: number; average: string | null } | undefined;
    const count = Number(summaryRow?.count || 0);
    const average = count >= 3 && summaryRow?.average ? Number(summaryRow.average) : null;
    return { success: true, reviews: rows.rows, average, count };
  } catch {
    return { success: false, error: 'Avis indisponibles.', reviews: [], average: null, count: 0 };
  }
}
