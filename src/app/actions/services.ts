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
  const { serviceId, requestedAt, note, termsVersion } = parsed.data;
  try {
    const result = await db.execute(sql`
      WITH inserted AS (
        INSERT INTO service_requests (store_id,service_id,customer_id,requested_at,note,snapshot)
        SELECT o.store_id,o.id,${userId},${requestedAt}::timestamptz,${note},
          jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)
        FROM service_offerings o JOIN stores s ON s.id=o.store_id JOIN profiles p ON p.id=${userId}
        WHERE o.id=${serviceId} AND o.active AND s.business_type='service' AND s.status='APPROVED'
          AND p.email_verified IS NOT NULL AND (${requestedAt}::timestamptz IS NULL OR ${requestedAt}::timestamptz > now())
          AND md5(jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)::text) = ${termsVersion}
        RETURNING id
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,to_status)
        SELECT id,${userId},'pending' FROM inserted RETURNING request_id
      ) SELECT request_id FROM logged`);
    return result.rows.length ? { success: true } : { success: false, error: 'Prestation indisponible, conditions modifiées ou adresse email non vérifiée. Actualisez la page.' };
  } catch { return { success: false, error: 'Impossible d’envoyer la demande.' }; }
}

/** Mise à jour optimiste : changement et historique partagent une seule requête atomique. */
export async function transitionServiceRequestAction(requestId: string, expected: string, next: string) {
  const userId = await getAuthUserId();
  const previous = status.safeParse(expected), target = status.safeParse(next);
  if (!userId || !uuid.safeParse(requestId).success || !previous.success || !target.success) return { success: false, error: 'Demande invalide ou session expirée.' };
  if (target.data === 'disputed') return { success: false, error: 'Un motif est requis pour signaler un problème.' };
  try {
    const result = await db.execute(sql`SELECT store_id, customer_id FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = result.rows[0] as { store_id: string; customer_id: string } | undefined;
    if (!row) return { success: false, error: 'Demande introuvable ou accès refusé.' };
    const client = row.customer_id === userId && canTransitionServiceRequest(previous.data as ServiceRequestStatus, target.data as ServiceRequestStatus, 'client');
    const provider = !client && canTransitionServiceRequest(previous.data as ServiceRequestStatus, target.data as ServiceRequestStatus, 'provider') && await sellerPermission(row.store_id, 'canManageOrders');
    if (!client && !provider) return { success: false, error: 'Action non autorisée.' };
    // Annuler une prestation déjà payée laisserait de l'argent encaissé sans
    // contrepartie : le remboursement n'existe pas, on renvoie donc au litige.
    // Pour un paiement simplement ouvert, la ligne est libérée en même temps
    // que le statut change, afin qu'aucun lien payable ne reste vivant.
    const cancelling = ['cancelled_by_client', 'cancelled_by_provider', 'declined'].includes(target.data);
    const guard = cancelling ? sql`AND NOT EXISTS (SELECT 1 FROM service_payments sp WHERE sp.request_id=${requestId} AND sp.status='paid')` : sql``;
    const release = cancelling ? sql`released AS (
        UPDATE service_payments SET status='cancelled', updated_at=now()
        WHERE request_id=${requestId} AND status IN ('creating','pending') AND EXISTS (SELECT 1 FROM changed)
        RETURNING request_id
      ),` : sql``;
    const updated = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET status=${target.data}, updated_at=now()
        WHERE id=${requestId} AND store_id=${row.store_id} AND customer_id=${row.customer_id} AND status=${previous.data}
          ${guard}
        RETURNING id
      ), ${release} logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status)
        SELECT id,${userId},${previous.data},${target.data} FROM changed RETURNING request_id
      ) SELECT request_id FROM logged`);
    if (updated.rows.length) return { success: true };
    if (cancelling) {
      const paid = await db.execute(sql`SELECT 1 FROM service_payments WHERE request_id=${requestId} AND status='paid' LIMIT 1`);
      if (paid.rows.length) return { success: false, error: 'Prestation déjà payée : signalez un litige, l’annulation et le remboursement se traitent avec l’administration.' };
    }
    return { success: false, error: 'La demande a changé. Actualisez la page.' };
  } catch { return { success: false, error: 'Impossible de modifier la demande : le créneau est peut-être déjà pris ou dépassé.' }; }
}

/** Catalogue public limité aux prestations actives des boutiques Services approuvées. */
export async function listPublicServiceOfferingsAction(storeId: string) {
  if (!uuid.safeParse(storeId).success) return { success: false, error: 'Boutique introuvable.' };
  try {
    const result = await db.execute(sql`
      SELECT o.id, o.name, o.description, o.included, o.excluded, o.duration_minutes,
        o.booking_mode, o.venue, o.price_type, o.price_xof, o.cancellation_policy,
        md5(jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)::text) AS terms_version
      FROM service_offerings o JOIN stores s ON s.id = o.store_id
      WHERE o.store_id = ${storeId} AND o.active = true AND s.business_type = 'service' AND s.status = 'APPROVED'
      ORDER BY o.created_at DESC LIMIT 100`);
    return { success: true, offerings: result.rows };
  } catch { return { success: false, error: 'Catalogue indisponible.' }; }
}

/** Les données client ne sortent jamais sans contrôle de boutique et de permission. */
export async function listStoreServiceRequestsAction(storeId: string) {
  if (!(await sellerPermission(storeId, 'canManageOrders'))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      SELECT r.id, r.service_id, r.customer_id, p.full_name AS customer_name, r.requested_at, r.note, r.snapshot, r.status, r.created_at, r.updated_at, sp.status AS payment_status
      FROM service_requests r LEFT JOIN service_payments sp ON sp.request_id=r.id JOIN profiles p ON p.id = r.customer_id
      WHERE r.store_id = ${storeId} ORDER BY r.created_at DESC LIMIT 100`);
    return { success: true, requests: result.rows };
  } catch { return { success: false, error: 'Demandes indisponibles.' }; }
}

/** Un client ne peut lire que ses propres demandes. */
export async function listMyServiceRequestsAction() {
  const userId = await getAuthUserId();
  if (!userId) return { success: false, error: 'Session expirée.' };
  try {
    const result = await db.execute(sql`
      SELECT r.id, r.store_id, s.name AS store_name, r.service_id, r.requested_at, r.note, r.snapshot, r.status, r.created_at, r.updated_at, sp.status AS payment_status
      FROM service_requests r LEFT JOIN service_payments sp ON sp.request_id=r.id JOIN stores s ON s.id = r.store_id
      WHERE r.customer_id = ${userId} ORDER BY r.created_at DESC LIMIT 100`);
    return { success: true, requests: result.rows };
  } catch { return { success: false, error: 'Demandes indisponibles.' }; }
}

export async function listManagedServiceOfferingsAction(storeId: string) {
  if (!(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      SELECT id, name, description, included, excluded, duration_minutes, booking_mode, venue, price_type, price_xof, cancellation_policy, active, created_at
      FROM service_offerings WHERE store_id = ${storeId} ORDER BY created_at DESC LIMIT 100`);
    return { success: true, offerings: result.rows };
  } catch { return { success: false, error: 'Prestations indisponibles.' }; }
}

/** Désactivation sans suppression : les conditions des demandes restent conservées. */
export async function setServiceOfferingActiveAction(storeId: string, serviceId: string, active: unknown) {
  if (!uuid.safeParse(serviceId).success || typeof active !== 'boolean' || !(await sellerPermission(storeId, 'canManageProducts'))) {
    return { success: false, error: 'Données invalides ou accès refusé.' };
  }
  try {
    const result = await db.execute(sql`
      UPDATE service_offerings SET active = ${active}, updated_at = now()
      WHERE id = ${serviceId} AND store_id = ${storeId} RETURNING id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Prestation introuvable.' };
  } catch { return { success: false, error: 'Impossible de modifier la prestation.' }; }
}

/** Les réservations existantes conservent leur copie des conditions d'origine. */
export async function updateServiceOfferingAction(storeId: string, serviceId: string, input: unknown) {
  const parsed = serviceOfferingSchema.safeParse(input);
  if (!uuid.safeParse(serviceId).success || !parsed.success || !(await sellerPermission(storeId, 'canManageProducts'))) {
    return { success: false, error: 'Données invalides ou accès refusé.' };
  }
  const v = parsed.data;
  try {
    const result = await db.execute(sql`
      UPDATE service_offerings SET name=${v.name}, description=${v.description}, included=${v.included}, excluded=${v.excluded},
        duration_minutes=${v.durationMinutes}, booking_mode=${v.bookingMode}, venue=${v.venue}, price_type=${v.priceType},
        price_xof=${v.priceXof}, cancellation_policy=${v.cancellationPolicy}, active=${v.active}, updated_at=now()
      WHERE id=${serviceId} AND store_id=${storeId} RETURNING id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Prestation introuvable.' };
  } catch { return { success: false, error: 'Impossible de modifier cette prestation.' }; }
}

/** Signalement motivé et horodaté, réservé aux participants de la demande. */
export async function reportServiceDisputeAction(requestId: string, expected: string, reason: unknown) {
  const userId = await getAuthUserId();
  const parsed = z.string().trim().min(10).max(2000).safeParse(reason);
  if (!userId || !uuid.safeParse(requestId).success || !parsed.success || !['confirmed', 'completed'].includes(expected)) return { success: false, error: 'Informations invalides ou session expirée.' };
  if (!(await rateLimitShared(`service-dispute:${userId}`, 10, 60 * 60_000)).ok) return { success: false, error: 'Trop de signalements. Réessayez plus tard.' };
  try {
    const result = await db.execute(sql`SELECT store_id,customer_id FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = result.rows[0] as { store_id: string; customer_id: string } | undefined;
    if (!row || (row.customer_id !== userId && !(await sellerPermission(row.store_id, 'canManageOrders')))) return { success: false, error: 'Demande introuvable ou accès refusé.' };
    const updated = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET status='disputed', updated_at=now()
        WHERE id=${requestId} AND store_id=${row.store_id} AND customer_id=${row.customer_id} AND status=${expected}
        RETURNING id
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status,reason)
        SELECT id,${userId},${expected},'disputed',${parsed.data} FROM changed RETURNING request_id
      ) SELECT request_id FROM logged`);
    return updated.rows.length ? { success: true } : { success: false, error: 'La demande a changé. Actualisez la page.' };
  } catch { return { success: false, error: 'Impossible d’envoyer le signalement.' }; }
}

/** Historique accessible uniquement au client concerné ou à un vendeur habilité. */
export async function getServiceRequestHistoryAction(requestId: string) {
  const userId = await getAuthUserId();
  if (!userId || !uuid.safeParse(requestId).success) return { success: false, error: 'Session expirée ou demande invalide.' };
  try {
    const lookup = await db.execute(sql`SELECT store_id,customer_id FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = lookup.rows[0] as { store_id: string; customer_id: string } | undefined;
    if (!row || (row.customer_id !== userId && !(await sellerPermission(row.store_id, 'canManageOrders')))) return { success: false, error: 'Demande introuvable ou accès refusé.' };
    const events = await db.execute(sql`
      SELECT from_status,to_status,reason,created_at,
        CASE WHEN actor_id=${row.customer_id} THEN 'client' ELSE 'prestataire' END AS actor
      FROM service_request_events WHERE request_id=${requestId} ORDER BY created_at ASC,id ASC LIMIT 100`);
    const resolution = await db.execute(sql`SELECT decision,created_at FROM service_dispute_resolutions WHERE request_id=${requestId}`);
    return { success: true, events: events.rows, resolution: resolution.rows[0] || null };
  } catch { return { success: false, error: 'Historique indisponible.' }; }
}

/** Agenda futur, distinct de la liste des 100 demandes les plus récentes. */
export async function listServiceAgendaAction(storeId: string) {
  if (!(await sellerPermission(storeId, 'canManageOrders'))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      SELECT r.id,r.requested_at,r.status,r.snapshot,p.full_name AS customer_name
      FROM service_requests r JOIN profiles p ON p.id=r.customer_id
      WHERE r.store_id=${storeId} AND r.status='confirmed' AND r.requested_at >= now()
      ORDER BY r.requested_at ASC,r.id ASC LIMIT 501`);
    return { success: true, appointments: result.rows.slice(0, 500), hasMore: result.rows.length > 500 };
  } catch { return { success: false, error: 'Agenda indisponible.' }; }
}
