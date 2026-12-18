'use server';

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';

/**
 * Chiffres de l'espace prestataire.
 *
 * Rien n'est inventé : les statuts de demande n'ont pas de « non-présent »,
 * donc on affiche le taux d'annulation par le client et non un taux de no-show
 * que la base ne sait pas mesurer. Les revenus ne sont comptés que sur des
 * paiements réellement marqués `paid`.
 */
const periodSchema = z.union([z.literal(30), z.literal(90)]);

export type ServicePerformance = {
  days: 30 | 90;
  requests: number;
  confirmed: number;
  completed: number;
  cancelledByClient: number;
  confirmationRate: number | null;
  cancellationRate: number | null;
  revenueXof: number;
  paidCount: number;
  views: number;
  conversionRate: number | null;
};

export async function servicePerformanceAction(
  storeId: string,
  days: unknown = 30,
): Promise<{ success: boolean; error?: string; performance?: ServicePerformance }> {
  const period = periodSchema.safeParse(Number(days));
  if (!period.success || !z.string().uuid().safeParse(storeId).success) {
    return { success: false, error: 'Période invalide.' };
  }
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return { success: false, error: 'Accès refusé.' };
  const permissions = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  if (permissions.permissions.canManageOrders !== true) return { success: false, error: 'Accès refusé.' };

  const window = period.data;
  try {
    const result = await db.execute(sql`
      WITH scope AS (SELECT now() - (${window}::int * interval '1 day') AS since)
      SELECT
        (SELECT count(*)::int FROM service_requests r, scope s WHERE r.store_id = ${storeId} AND r.created_at >= s.since) AS requests,
        (SELECT count(*)::int FROM service_requests r, scope s WHERE r.store_id = ${storeId} AND r.created_at >= s.since
           AND r.status IN ('confirmed','completed','disputed')) AS confirmed,
        (SELECT count(*)::int FROM service_requests r, scope s WHERE r.store_id = ${storeId} AND r.created_at >= s.since
           AND r.status = 'completed') AS completed,
        (SELECT count(*)::int FROM service_requests r, scope s WHERE r.store_id = ${storeId} AND r.created_at >= s.since
           AND r.status = 'cancelled_by_client') AS cancelled_by_client,
        (SELECT coalesce(sum(sp.amount_xof), 0)::int FROM service_payments sp, scope s
           WHERE sp.store_id = ${storeId} AND sp.status = 'paid' AND sp.paid_at >= s.since) AS revenue_xof,
        (SELECT count(*)::int FROM service_payments sp, scope s
           WHERE sp.store_id = ${storeId} AND sp.status = 'paid' AND sp.paid_at >= s.since) AS paid_count,
        (SELECT coalesce(views, 0)::int FROM stores WHERE id = ${storeId}) AS views`);
    const row = result.rows[0] as
      | {
          requests: number;
          confirmed: number;
          completed: number;
          cancelled_by_client: number;
          revenue_xof: number;
          paid_count: number;
          views: number;
        }
      | undefined;
    if (!row) return { success: false, error: 'Statistiques indisponibles.' };

    // Les vues d'une boutique sont cumulées depuis toujours : le ratio
    // « vues → demandes » reste un ordre de grandeur, jamais une conversion
    // exacte sur la période. Le libellé de l'écran le dit.
    const requests = Number(row.requests) || 0;
    const confirmed = Number(row.confirmed) || 0;
    const cancelled = Number(row.cancelled_by_client) || 0;
    const views = Number(row.views) || 0;
    const performance: ServicePerformance = {
      days: window,
      requests,
      confirmed,
      completed: Number(row.completed) || 0,
      cancelledByClient: cancelled,
      confirmationRate: requests ? Math.round((confirmed / requests) * 100) : null,
      cancellationRate: requests ? Math.round((cancelled / requests) * 100) : null,
      revenueXof: Number(row.revenue_xof) || 0,
      paidCount: Number(row.paid_count) || 0,
      views,
      conversionRate: views && requests ? Math.round((requests / views) * 1000) / 10 : null,
    };
    return { success: true, performance };
  } catch {
    return { success: false, error: 'Statistiques indisponibles.' };
  }
}
