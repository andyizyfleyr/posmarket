'use server';

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { rateLimitShared } from '@/lib/rate-limit-db';

/**
 * Collaborateurs de l'agenda d'une boutique de services.
 *
 * Un collaborateur n'est pas un compte : aucun mot de passe, aucun accès. Il
 * sert à savoir qui tient un rendez-vous et à garder des agendas distincts.
 * Sans collaborateur déclaré, la boutique reste une ressource unique — le
 * comportement d'avant est conservé à l'identique.
 */

const uuid = z.string().uuid();
const staffName = z.string().trim().min(1).max(60);

async function canManage(storeId: string, permission: 'canManageOrders' | 'canManageProducts' = 'canManageOrders') {
  if (!uuid.safeParse(storeId).success) return false;
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return false;
  const result = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  return result.permissions[permission] === true;
}

export type ServiceStaff = { id: string; name: string; active: boolean; appointments: number };

export async function listServiceStaffAction(storeId: string) {
  if (!(await canManage(storeId))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      SELECT st.id, st.name, st.active,
        (SELECT count(*)::int FROM service_requests r
          WHERE r.staff_id = st.id AND r.status = 'confirmed' AND r.requested_at >= now()) AS appointments
      FROM service_staff st
      WHERE st.store_id = ${storeId}
      ORDER BY st.active DESC, st.created_at ASC
      LIMIT 50`);
    return { success: true, staff: result.rows as ServiceStaff[] };
  } catch {
    return { success: false, error: 'Équipe indisponible.' };
  }
}

export async function createServiceStaffAction(storeId: string, name: unknown) {
  const parsed = staffName.safeParse(name);
  if (!parsed.success || !(await canManage(storeId))) return { success: false, error: 'Nom invalide ou accès refusé.' };
  if (!(await rateLimitShared(`service-staff:${storeId}`, 20, 3600_000)).ok) {
    return { success: false, error: 'Trop de modifications. Réessayez plus tard.' };
  }
  try {
    const result = await db.execute(sql`
      INSERT INTO service_staff (store_id, name)
      SELECT id, ${parsed.data} FROM stores WHERE id = ${storeId} AND business_type = 'service'
      RETURNING id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Boutique Services introuvable.' };
  } catch {
    return { success: false, error: 'Impossible d’ajouter ce collaborateur.' };
  }
}

export async function setServiceStaffActiveAction(storeId: string, staffId: string, active: boolean) {
  if (!uuid.safeParse(staffId).success || !(await canManage(storeId))) return { success: false, error: 'Accès refusé.' };
  try {
    const result = await db.execute(sql`
      UPDATE service_staff SET active = ${Boolean(active)}, updated_at = now()
      WHERE id = ${staffId} AND store_id = ${storeId} RETURNING id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Collaborateur introuvable.' };
  } catch {
    return { success: false, error: 'Impossible de modifier ce collaborateur.' };
  }
}

/**
 * Assignation d'un rendez-vous.
 *
 * Le collaborateur doit appartenir à la boutique : la clé étrangère
 * `(staff_id, store_id)` le garantit déjà en base, la vérification ici évite
 * simplement une erreur SQL peu lisible côté écran.
 */
export async function assignServiceStaffAction(storeId: string, requestId: string, staffId: string | null) {
  if (!uuid.safeParse(requestId).success || !(await canManage(storeId))) return { success: false, error: 'Accès refusé.' };
  if (staffId !== null && !uuid.safeParse(staffId).success) return { success: false, error: 'Collaborateur invalide.' };
  try {
    const result = await db.execute(sql`
      UPDATE service_requests r SET staff_id = ${staffId}, updated_at = now()
      WHERE r.id = ${requestId} AND r.store_id = ${storeId}
        AND (${staffId}::uuid IS NULL OR EXISTS (
          SELECT 1 FROM service_staff st WHERE st.id = ${staffId}::uuid AND st.store_id = ${storeId} AND st.active
        ))
      RETURNING r.id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Assignation refusée.' };
  } catch {
    return { success: false, error: 'Impossible d’assigner ce rendez-vous.' };
  }
}
