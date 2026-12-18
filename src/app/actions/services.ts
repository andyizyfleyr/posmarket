'use server';

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { getAuthUserId, requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { rateLimitShared } from '@/lib/rate-limit-db';
import { canTransitionServiceRequest, serviceOfferingSchema, serviceRequestSchema, validateRequestedDate, type ServiceRequestStatus } from '@/lib/services/domain';

const uuid = z.string().uuid();
const status = z.enum(['pending', 'confirmed', 'declined', 'cancelled_by_client', 'cancelled_by_provider', 'completed', 'disputed']);

async function sellerPermission(storeId: string, permission: 'canManageProducts' | 'canManageOrders') {
  if (!uuid.safeParse(storeId).success) return false;
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return false;
  const result = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  return result.permissions[permission] === true;
}

/** Réservé aux boutiques Services ; ne modifie jamais les boutiques existantes. */
export async function createServiceOfferingAction(storeId: string, input: unknown) {
  const parsed = serviceOfferingSchema.safeParse(input);
  if (!parsed.success || !(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Données invalides ou accès refusé.' };
  const v = parsed.data;
  try {
    const result = await db.execute(sql`
      INSERT INTO service_offerings (store_id,name,description,included,excluded,duration_minutes,booking_mode,venue,price_type,price_xof,cancellation_policy,active)
      SELECT id,${v.name},${v.description},${v.included},${v.excluded},${v.durationMinutes},${v.bookingMode},${v.venue},${v.priceType},${v.priceXof},${v.cancellationPolicy},${v.active}
      FROM stores WHERE id=${storeId} AND business_type='service' AND status='APPROVED'
      RETURNING id`);
    if (!result.rows.length) return { success: false, error: 'Boutique Services indisponible.' };
    return { success: true };
  } catch { return { success: false, error: 'Impossible de créer cette prestation.' }; }
}

/** La prestation et son prix sont lus depuis la base, jamais acceptés du client. */
export async function createServiceRequestAction(input: unknown) {
  const userId = await getAuthUserId();
  const parsed = serviceRequestSchema.safeParse(input);
  if (!userId || !parsed.success || !validateRequestedDate(parsed.data.requestedAt, new Date())) return { success: false, error: 'Demande invalide ou session expirée.' };
  if (!(await rateLimitShared(`service-request:${userId}`, 15, 60 * 60_000)).ok) return { success: false, error: 'Trop de demandes. Réessayez plus tard.' };
  const { serviceId, requestedAt, note } = parsed.data;
  try {
    const result = await db.execute(sql`
      WITH inserted AS (
        INSERT INTO service_requests (store_id,service_id,customer_id,requested_at,note,snapshot)
        SELECT o.store_id,o.id,${userId},${requestedAt}::timestamptz,${note},
          jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)
        FROM service_offerings o JOIN stores s ON s.id=o.store_id JOIN profiles p ON p.id=${userId}
        WHERE o.id=${serviceId} AND o.active AND s.business_type='service' AND s.status='APPROVED'
          AND p.email_verified IS NOT NULL AND (${requestedAt}::timestamptz IS NULL OR ${requestedAt}::timestamptz > now())
        RETURNING id
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,to_status)
        SELECT id,${userId},'pending' FROM inserted RETURNING request_id
      ) SELECT request_id FROM logged`);
    return result.rows.length ? { success: true } : { success: false, error: 'Prestation indisponible ou adresse email non vérifiée.' };
  } catch { return { success: false, error: 'Impossible d’envoyer la demande.' }; }
}

/** Mise à jour optimiste : changement et historique partagent une seule requête atomique. */
export async function transitionServiceRequestAction(requestId: string, expected: string, next: string) {
  const userId = await getAuthUserId();
  const previous = status.safeParse(expected), target = status.safeParse(next);
  if (!userId || !uuid.safeParse(requestId).success || !previous.success || !target.success) return { success: false, error: 'Demande invalide ou session expirée.' };
  try {
    const result = await db.execute(sql`SELECT store_id, customer_id FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = result.rows[0] as { store_id: string; customer_id: string } | undefined;
    if (!row) return { success: false, error: 'Demande introuvable ou accès refusé.' };
    const client = row.customer_id === userId && canTransitionServiceRequest(previous.data as ServiceRequestStatus, target.data as ServiceRequestStatus, 'client');
    const provider = !client && canTransitionServiceRequest(previous.data as ServiceRequestStatus, target.data as ServiceRequestStatus, 'provider') && await sellerPermission(row.store_id, 'canManageOrders');
    if (!client && !provider) return { success: false, error: 'Action non autorisée.' };
    const updated = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET status=${target.data}, updated_at=now()
        WHERE id=${requestId} AND store_id=${row.store_id} AND customer_id=${row.customer_id} AND status=${previous.data}
        RETURNING id
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status)
        SELECT id,${userId},${previous.data},${target.data} FROM changed RETURNING request_id
      ) SELECT request_id FROM logged`);
    return updated.rows.length ? { success: true } : { success: false, error: 'La demande a changé. Actualisez la page.' };
  } catch { return { success: false, error: 'Impossible de modifier la demande.' }; }
}
