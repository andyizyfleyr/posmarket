'use server';

import { after } from 'next/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { getAuthUserId, requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { rateLimitShared } from '@/lib/rate-limit-db';
import { canTransitionServiceRequest, serviceOfferingSchema, serviceRequestSchema, validateRequestedDate, type ServiceRequestStatus } from '@/lib/services/domain';
import { statusLabels } from '@/lib/services/ui';
import { encodeDescription, validateDescriptionBlocks } from '@/lib/product-description-blocks';
import { serviceSnapshotSql, serviceTermsVersionSql } from '@/lib/services/terms';
import { uploadDataUriToR2 } from '@/lib/r2';
import {
  notifyServiceDateAccepted,
  notifyServiceDecision,
  notifyServiceDateProposed,
  notifyServiceRequestCreated,
  serviceDateLabel,
} from '@/lib/services/notify';

const uuid = z.string().uuid();
const status = z.enum(['pending', 'confirmed', 'declined', 'cancelled_by_client', 'cancelled_by_provider', 'completed', 'disputed']);
/** Un motif est du texte libre borné ; il finit dans l'historique public. */
const reasonSchema = z.string().trim().min(5).max(2000);
const isoDate = z.string().datetime({ offset: true });

async function sellerPermission(storeId: string, permission: 'canManageProducts' | 'canManageOrders') {
  if (!uuid.safeParse(storeId).success) return false;
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return false;
  const result = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  return result.permissions[permission] === true;
}

/**
 * Encode les blocs éditoriaux dans le même format que les produits.
 *
 * Le rendu public réutilise ainsi `ProductDescription` sans le modifier, et
 * une prestation sans blocs garde exactement son ancien comportement.
 */
async function encodeServiceDescription(
  blocks: unknown[] | null | undefined,
): Promise<{ value: string | null; error?: string }> {
  if (!blocks || blocks.length === 0) return { value: null };
  // Les images choisies dans l'éditeur arrivent en `data:` : elles sont
  // téléversées avant validation, exactement comme pour un produit. Sans cela
  // un bloc image ferait échouer l'enregistrement de toute la prestation.
  const draft = validateDescriptionBlocks(blocks, true);
  if (draft.error) return { value: null, error: draft.error };
  const resolved: unknown[] = [];
  for (const block of draft.blocks) {
    if (block.type === 'image' && block.src.startsWith('data:')) {
      const uploaded = await uploadDataUriToR2(block.src, 'services').catch(() => null);
      if (!uploaded) {
        return {
          value: null,
          error: 'Impossible de téléverser une image de description. Vérifiez le stockage ou utilisez une URL HTTPS.',
        };
      }
      resolved.push({ ...block, src: uploaded });
    } else {
      resolved.push(block);
    }
  }
  const checked = validateDescriptionBlocks(resolved);
  if (checked.error) return { value: null, error: checked.error };
  return { value: encodeDescription(checked.blocks) };
}

/** Réservé aux boutiques Services ; ne modifie jamais les boutiques existantes. */
export async function createServiceOfferingAction(storeId: string, input: unknown) {
  const parsed = serviceOfferingSchema.safeParse(input);
  if (!parsed.success || !(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Données invalides ou accès refusé.' };
  const v = parsed.data;
  const rich = await encodeServiceDescription(v.descriptionBlocks);
  if (rich.error) return { success: false, error: rich.error };
  try {
    const result = await db.execute(sql`
      INSERT INTO service_offerings (store_id,name,description,description_rich,included,excluded,duration_minutes,booking_mode,venue,price_type,price_xof,cancellation_policy,active,image_url,category_id,deposit_pct)
      SELECT id,${v.name},${v.description},${rich.value},${v.included},${v.excluded},${v.durationMinutes},${v.bookingMode},${v.venue},${v.priceType},${v.priceXof},${v.cancellationPolicy},${v.active},
        ${v.imageUrl ?? null},${v.categoryId ?? null},${v.depositPct ? v.depositPct : null}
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
  // Quota partagé volontairement bas : une demande est un engagement, pas un
  // clic exploratoire. Le doublon par prestation (24 h) est vérifié plus bas.
  if (!(await rateLimitShared(`service-request:${userId}`, 6, 60 * 60_000)).ok) return { success: false, error: 'Trop de demandes. Réessayez plus tard.' };
  const { serviceId, requestedAt, note, termsVersion } = parsed.data;
  try {
    const result = await db.execute(sql`
      WITH inserted AS (
        INSERT INTO service_requests (store_id,service_id,customer_id,requested_at,note,snapshot)
        SELECT o.store_id,o.id,${userId},${requestedAt}::timestamptz,${note},
          ${serviceSnapshotSql()}
        FROM service_offerings o JOIN stores s ON s.id=o.store_id JOIN profiles p ON p.id=${userId}
        WHERE o.id=${serviceId} AND o.active AND s.business_type='service' AND s.status='APPROVED'
          AND p.email_verified IS NOT NULL AND (${requestedAt}::timestamptz IS NULL OR ${requestedAt}::timestamptz > now())
          AND ${serviceTermsVersionSql()} = ${termsVersion}
          AND NOT EXISTS (
            SELECT 1 FROM service_requests dup
            WHERE dup.customer_id = ${userId} AND dup.service_id = o.id
              AND dup.created_at > now() - interval '24 hours'
          )
        RETURNING id, store_id, requested_at, snapshot
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,to_status)
        SELECT id,${userId},'pending' FROM inserted RETURNING request_id
      )
      SELECT l.request_id, i.store_id, i.requested_at, i.snapshot->>'name' AS service_name, p.full_name AS customer_name
      FROM logged l JOIN inserted i ON i.id = l.request_id JOIN profiles p ON p.id = ${userId}`);

    const row = result.rows[0] as
      | { request_id: string; store_id: string; requested_at: string | null; service_name: string; customer_name: string | null }
      | undefined;
    if (!row) {
      // Distinguer le doublon du reste évite un message faux : la demande
      // existe déjà, il n'y a rien à « actualiser ».
      const duplicate = await db.execute(sql`
        SELECT 1 FROM service_requests
        WHERE customer_id = ${userId} AND service_id = ${serviceId}
          AND created_at > now() - interval '24 hours'
        LIMIT 1`).catch(() => ({ rows: [] as unknown[] }));
      return {
        success: false,
        error: duplicate.rows.length
          ? 'Vous avez déjà une demande en cours pour cette prestation. Suivez-la depuis « Mes prestations ».'
          : 'Prestation indisponible, conditions modifiées ou adresse email non vérifiée. Actualisez la page.',
      };
    }

    // Le prestataire doit l'apprendre sans ouvrir son espace : la notification
    // part après la réponse, une demande enregistrée ne dépend pas de l'e-mail.
    after(async () => {
      await notifyServiceRequestCreated({
        storeId: row.store_id,
        customerId: userId,
        customerName: row.customer_name,
        serviceName: row.service_name,
        requestedAt: row.requested_at,
        note,
      });
    });
    return { success: true };
  } catch { return { success: false, error: 'Impossible d’envoyer la demande.' }; }
}

/**
 * Mise à jour optimiste : changement et historique partagent une seule requête atomique.
 *
 * `reason` est le motif d'annulation ou de refus. Il est obligatoire quand le
 * prestataire refuse ou annule (le client a droit à une explication) et
 * facultatif quand le client annule : la contrainte de base exige simplement
 * qu'un motif enregistré fasse au moins 5 caractères.
 */
export async function transitionServiceRequestAction(requestId: string, expected: string, next: string, reason?: string) {
  const userId = await getAuthUserId();
  const previous = status.safeParse(expected), target = status.safeParse(next);
  if (!userId || !uuid.safeParse(requestId).success || !previous.success || !target.success) return { success: false, error: 'Demande invalide ou session expirée.' };
  if (target.data === 'disputed') return { success: false, error: 'Un motif est requis pour signaler un problème.' };

  const parsedReason = typeof reason === 'string' && reason.trim() ? reasonSchema.safeParse(reason) : null;
  if (parsedReason && !parsedReason.success) return { success: false, error: 'Le motif doit contenir au moins 5 caractères.' };
  const reasonText = parsedReason?.success ? parsedReason.data : null;
  const providerMustExplain = target.data === 'declined' || target.data === 'cancelled_by_provider';
  if (providerMustExplain && !reasonText) return { success: false, error: 'Indiquez un motif : le client doit savoir pourquoi.' };

  try {
    const result = await db.execute(sql`SELECT store_id, customer_id, snapshot, requested_at FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = result.rows[0] as { store_id: string; customer_id: string; snapshot: Record<string, unknown>; requested_at: string | null } | undefined;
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
    const storedReason = cancelling && reasonText ? sql`, cancellation_reason=${reasonText}` : sql``;
    const eventKind = cancelling ? 'cancel' : 'status';
    const release = cancelling ? sql`released AS (
        UPDATE service_payments SET status='cancelled', updated_at=now()
        WHERE request_id=${requestId} AND status IN ('creating','pending') AND EXISTS (SELECT 1 FROM changed)
        RETURNING request_id
      ),` : sql``;
    const updated = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET status=${target.data}${storedReason}, updated_at=now()
        WHERE id=${requestId} AND store_id=${row.store_id} AND customer_id=${row.customer_id} AND status=${previous.data}
          ${guard}
        RETURNING id
      ), ${release} logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status,reason,kind)
        SELECT id,${userId},${previous.data},${target.data},${reasonText},${eventKind} FROM changed RETURNING request_id
      ) SELECT request_id FROM logged`);
    if (updated.rows.length) {
      const serviceName = String(row.snapshot?.name || 'Prestation');
      after(async () => {
        await notifyServiceDecision({
          storeId: row.store_id,
          customerId: row.customer_id,
          serviceName,
          serviceLabel: statusLabels[target.data as ServiceRequestStatus],
          requestedAt: row.requested_at,
          reason: reasonText,
          cancelledBy: client ? 'client' : 'provider',
        });
      });
      return { success: true };
    }
    if (cancelling) {
      const paid = await db.execute(sql`SELECT 1 FROM service_payments WHERE request_id=${requestId} AND status='paid' LIMIT 1`);
      if (paid.rows.length) return { success: false, error: 'Prestation déjà payée : signalez un litige, l’annulation et le remboursement se traitent avec l’administration.' };
    }
    return { success: false, error: 'La demande a changé. Actualisez la page.' };
  } catch { return { success: false, error: 'Impossible de modifier la demande : le créneau est peut-être déjà pris ou dépassé.' }; }
}

/**
 * Le prestataire propose une autre date, sans confirmer.
 *
 * Le statut ne change pas : la demande reste « à confirmer ». Seule la date
 * proposée s'ajoute. Le client l'accepte ensuite (la date demandée est alors
 * remplacée) ou la refuse en annulant la demande. Cette séparation évite de
 * réserver des minutes d'agenda sur une date que personne n'a acceptée.
 */
export async function proposeServiceDateAction(requestId: string, expected: string, proposedAt: unknown) {
  const userId = await getAuthUserId();
  const date = isoDate.safeParse(proposedAt);
  if (!userId || !uuid.safeParse(requestId).success || expected !== 'pending' || !date.success || !validateRequestedDate(date.data, new Date())) {
    return { success: false, error: 'Date invalide ou session expirée.' };
  }
  if (!(await rateLimitShared(`service-proposal:${userId}`, 30, 60 * 60_000)).ok) {
    return { success: false, error: 'Trop de propositions. Réessayez plus tard.' };
  }
  try {
    const lookup = await db.execute(sql`SELECT store_id, customer_id FROM service_requests WHERE id=${requestId} LIMIT 1`);
    const row = lookup.rows[0] as { store_id: string; customer_id: string } | undefined;
    if (!row || !(await sellerPermission(row.store_id, 'canManageOrders'))) return { success: false, error: 'Demande introuvable ou accès refusé.' };
    const proposalReason = `Nouvelle date proposée : ${serviceDateLabel(date.data)}`;
    const result = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET proposed_at=${date.data}::timestamptz, updated_at=now()
        WHERE id=${requestId} AND status='pending' AND ${date.data}::timestamptz > now()
        RETURNING id, store_id, customer_id, requested_at, snapshot
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status,reason,kind)
        SELECT id,${userId},'pending','pending',${proposalReason},'proposal' FROM changed RETURNING request_id
      )
      SELECT l.request_id, c.store_id, c.customer_id, c.requested_at, c.snapshot->>'name' AS service_name
      FROM logged l JOIN changed c ON c.id=l.request_id`);
    const updated = result.rows[0] as
      | { request_id: string; store_id: string; customer_id: string; requested_at: string | null; service_name: string }
      | undefined;
    if (!updated) return { success: false, error: 'La demande a changé ou la date est déjà passée. Actualisez la page.' };
    after(async () => {
      await notifyServiceDateProposed({
        storeId: updated.store_id,
        customerId: updated.customer_id,
        serviceName: updated.service_name,
        proposedAt: date.data,
        previousAt: updated.requested_at,
      });
    });
    return { success: true };
  } catch { return { success: false, error: 'Impossible de proposer cette date.' }; }
}

/**
 * Le client accepte la date proposée : elle devient la date demandée.
 *
 * Le prestataire doit encore confirmer, comme pour une demande initiale. La
 * proposition est effacée dans la même requête pour qu'elle ne puisse pas être
 * rejouée ni affichée deux fois.
 */
export async function acceptProposedDateAction(requestId: string) {
  const userId = await getAuthUserId();
  if (!userId || !uuid.safeParse(requestId).success) return { success: false, error: 'Demande invalide ou session expirée.' };
  try {
    const acceptedReason = 'Date proposée acceptée par le client';
    const result = await db.execute(sql`
      WITH changed AS (
        UPDATE service_requests SET requested_at=proposed_at, proposed_at=NULL, updated_at=now()
        WHERE id=${requestId} AND customer_id=${userId} AND status='pending'
          AND proposed_at IS NOT NULL AND proposed_at > now()
        RETURNING id, store_id, customer_id, requested_at, snapshot
      ), logged AS (
        INSERT INTO service_request_events (request_id,actor_id,from_status,to_status,reason,kind)
        SELECT id,${userId},'pending','pending',${acceptedReason},'proposal_accepted' FROM changed RETURNING request_id
      )
      SELECT l.request_id, c.store_id, c.customer_id, c.requested_at, c.snapshot->>'name' AS service_name
      FROM logged l JOIN changed c ON c.id=l.request_id`);
    const updated = result.rows[0] as
      | { request_id: string; store_id: string; customer_id: string; requested_at: string | null; service_name: string }
      | undefined;
    if (!updated) return { success: false, error: 'Cette date n’est plus proposée ou la demande a changé.' };
    after(async () => {
      await notifyServiceDateAccepted({
        storeId: updated.store_id,
        serviceName: updated.service_name,
        requestedAt: updated.requested_at,
      });
    });
    return { success: true };
  } catch { return { success: false, error: 'Impossible d’accepter cette date.' }; }
}

/** Catalogue public limité aux prestations actives des boutiques Services approuvées. */
export async function listPublicServiceOfferingsAction(storeId: string) {
  if (!uuid.safeParse(storeId).success) return { success: false, error: 'Boutique introuvable.' };
  try {
    const result = await db.execute(sql`
      SELECT o.id, o.name, o.description, o.description_rich, o.included, o.excluded, o.duration_minutes,
        o.booking_mode, o.venue, o.price_type, o.price_xof, o.cancellation_policy,
        o.image_url, o.category_id, o.deposit_pct,
        ${serviceTermsVersionSql()} AS terms_version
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
      SELECT r.id, r.service_id, r.customer_id, p.full_name AS customer_name, r.requested_at, r.proposed_at, r.cancellation_reason, r.note, r.snapshot, r.status, r.created_at, r.updated_at, sp.status AS payment_status,
        r.staff_id, st.name AS staff_name,
        rev.rating AS review_rating, rev.comment AS review_comment, rev.provider_reply AS review_reply
      FROM service_requests r LEFT JOIN service_payments sp ON sp.request_id=r.id
        LEFT JOIN service_reviews rev ON rev.request_id=r.id
        LEFT JOIN service_staff st ON st.id = r.staff_id
        JOIN profiles p ON p.id = r.customer_id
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
      SELECT r.id, r.store_id, s.name AS store_name, r.service_id, r.requested_at, r.proposed_at, r.cancellation_reason, r.note, r.snapshot, r.status, r.created_at, r.updated_at, sp.status AS payment_status,
        rev.rating AS my_rating, rev.comment AS my_comment
      FROM service_requests r LEFT JOIN service_payments sp ON sp.request_id=r.id
        LEFT JOIN service_reviews rev ON rev.request_id=r.id
        JOIN stores s ON s.id = r.store_id
      WHERE r.customer_id = ${userId} ORDER BY r.created_at DESC LIMIT 100`);
    return { success: true, requests: result.rows };
  } catch { return { success: false, error: 'Demandes indisponibles.' }; }
}

export async function listManagedServiceOfferingsAction(storeId: string) {
  if (!(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      SELECT id, name, description, description_rich, included, excluded, duration_minutes, booking_mode, venue, price_type, price_xof, cancellation_policy, active, created_at,
        image_url, category_id, deposit_pct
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
  const rich = await encodeServiceDescription(v.descriptionBlocks);
  if (rich.error) return { success: false, error: rich.error };
  try {
    const result = await db.execute(sql`
      UPDATE service_offerings SET name=${v.name}, description=${v.description}, description_rich=${rich.value}, included=${v.included}, excluded=${v.excluded},
        duration_minutes=${v.durationMinutes}, booking_mode=${v.bookingMode}, venue=${v.venue}, price_type=${v.priceType},
        price_xof=${v.priceXof}, cancellation_policy=${v.cancellationPolicy}, active=${v.active},
        image_url=${v.imageUrl ?? null}, category_id=${v.categoryId ?? null}, deposit_pct=${v.depositPct ? v.depositPct : null}, updated_at=now()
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
      SELECT from_status,to_status,reason,kind,created_at,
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
      SELECT r.id,r.requested_at,r.status,r.snapshot,p.full_name AS customer_name,
        r.staff_id, st.name AS staff_name
      FROM service_requests r JOIN profiles p ON p.id=r.customer_id
        LEFT JOIN service_staff st ON st.id = r.staff_id
      WHERE r.store_id=${storeId} AND r.status='confirmed' AND r.requested_at >= now()
      ORDER BY r.requested_at ASC,r.id ASC LIMIT 501`);
    return { success: true, appointments: result.rows.slice(0, 500), hasMore: result.rows.length > 500 };
  } catch { return { success: false, error: 'Agenda indisponible.' }; }
}

/**
 * Visuel d'une prestation : téléversé sur R2 avant l'enregistrement.
 *
 * L'image reste facultative. Le contrôle de taille est fait sur les octets
 * réellement reçus (5 Mo), pas sur la chaîne base64 — sinon la limite
 * annoncée serait dépassable d'un tiers.
 */
export async function uploadServiceImageAction(storeId: string, dataUri: unknown) {
  if (!uuid.safeParse(storeId).success || typeof dataUri !== 'string') return { success: false, error: 'Image invalide.' };
  if (!(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Accès refusé.' };
  if (dataUri.length > 8_000_000) return { success: false, error: 'Image trop lourde (5 Mo maximum).' };
  if (!(await rateLimitShared(`service-image:${storeId}`, 30, 3600_000)).ok) return { success: false, error: 'Trop d’envois. Réessayez plus tard.' };
  const match = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([\s\S]+)$/.exec(dataUri);
  if (!match) return { success: false, error: 'Formats acceptés : PNG, JPEG, WebP ou GIF.' };
  const bytes = Buffer.byteLength(match[2], 'base64');
  if (bytes > 5 * 1024 * 1024) return { success: false, error: 'Image trop lourde (5 Mo maximum).' };
  try {
    const url = await uploadDataUriToR2(dataUri, 'services');
    if (!url) return { success: false, error: 'Stockage indisponible : réessayez plus tard.' };
    return { success: true, url };
  } catch { return { success: false, error: 'Téléversement impossible.' }; }
}

/** Catégories de l'arbre global, pour le sélecteur de la prestation. */
export async function listServiceCategoryOptionsAction(storeId: string) {
  if (!uuid.safeParse(storeId).success) return { success: false, error: 'Boutique introuvable.' };
  try {
    const result = await db.execute(sql`
      SELECT id, name, slug FROM product_categories
      WHERE is_active = true ORDER BY position, name LIMIT 40`);
    return { success: true, categories: result.rows as { id: string; name: string; slug: string }[] };
  } catch { return { success: false, error: 'Catégories indisponibles.' }; }
}
