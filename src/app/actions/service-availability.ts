'use server';

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { requireStoreAccess } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { rateLimitShared } from '@/lib/rate-limit-db';
import {
  buildSlotsForDate,
  groupBusyMinutes,
  localMinuteToInstant,
  parseTimeOfDay,
  type AvailabilityRow,
} from '@/lib/services/slots';

const uuid = z.string().uuid();
const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeOffSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().max(200),
}).strict();

async function sellerPermission(storeId: string, permission: 'canManageProducts' | 'canManageOrders') {
  if (!uuid.safeParse(storeId).success) return false;
  const access = await requireStoreAccess(storeId);
  if (!access.ok) return false;
  const result = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  return result.permissions[permission] === true;
}

const availabilityInput = z.array(z.object({
  weekday: z.number().int().min(0).max(6),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/),
  bufferMinutes: z.number().int().min(0).max(240).default(0),
}).strict()).max(7);

/** Horaires d'ouverture et absences à venir, pour l'espace prestataire. */
export async function listServiceAvailabilityAction(storeId: string) {
  if (!(await sellerPermission(storeId, 'canManageProducts'))) return { success: false, error: 'Accès refusé.' };
  try {
    const [availability, timeOff] = await Promise.all([
      db.execute(sql`
        SELECT weekday, start_minute, end_minute, buffer_minutes
        FROM service_availability WHERE store_id=${storeId} ORDER BY weekday ASC`),
      db.execute(sql`
        SELECT id, starts_at, ends_at, reason
        FROM service_time_off WHERE store_id=${storeId} AND ends_at > now()
        ORDER BY starts_at ASC LIMIT 60`),
    ]);
    return { success: true, availability: availability.rows, timeOff: timeOff.rows };
  } catch {
    return { success: false, error: 'Horaires indisponibles.' };
  }
}

/**
 * Remplace les horaires de la semaine.
 *
 * Les jours absents du formulaire sont supprimés : un prestataire qui décoche
 * le dimanche doit voir le dimanche disparaître de sa vitrine, pas rester
 * ouvert parce que la ligne existait déjà.
 */
export async function saveServiceAvailabilityAction(storeId: string, input: unknown) {
  const parsed = availabilityInput.safeParse(input);
  if (!parsed.success || !(await sellerPermission(storeId, 'canManageProducts'))) {
    return { success: false, error: 'Données invalides ou accès refusé.' };
  }
  const rows = parsed.data.map((row) => {
    const startMinute = parseTimeOfDay(row.start);
    const endMinute = row.end === '24:00' ? 1440 : parseTimeOfDay(row.end);
    return { weekday: row.weekday, startMinute, endMinute, bufferMinutes: row.bufferMinutes };
  });
  if (rows.some((row) => row.startMinute === null || row.endMinute === null)) {
    return { success: false, error: 'Heures invalides.' };
  }
  if (new Set(rows.map((row) => row.weekday)).size !== rows.length) {
    return { success: false, error: 'Un jour ne peut apparaître qu’une fois.' };
  }
  for (const row of rows) {
    if ((row.endMinute as number) < (row.startMinute as number) + 15) {
      return { success: false, error: 'Chaque plage doit durer au moins 15 minutes.' };
    }
  }

  try {
    if (rows.length > 0) {
      const values = rows.map((row) => sql`(${storeId}::uuid,${row.weekday}::smallint,${row.startMinute}::smallint,${row.endMinute}::smallint,${row.bufferMinutes}::smallint)`);
      await db.execute(sql`
        INSERT INTO service_availability (store_id,weekday,start_minute,end_minute,buffer_minutes)
        VALUES ${sql.join(values, sql`, `)}
        ON CONFLICT (store_id,weekday) DO UPDATE SET
          start_minute=EXCLUDED.start_minute,
          end_minute=EXCLUDED.end_minute,
          buffer_minutes=EXCLUDED.buffer_minutes,
          updated_at=now()`);
      const weekdays = rows.map((row) => sql`${row.weekday}::smallint`);
      await db.execute(sql`
        DELETE FROM service_availability WHERE store_id=${storeId}
          AND weekday NOT IN (${sql.join(weekdays, sql`, `)})`);
    } else {
      await db.execute(sql`DELETE FROM service_availability WHERE store_id=${storeId}`);
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Impossible d’enregistrer ces horaires.' };
  }
}

/** Ajoute une absence (congé, formation, jour férié). */
export async function addServiceTimeOffAction(storeId: string, input: unknown) {
  const parsed = timeOffSchema.safeParse(input);
  if (!parsed.success || !(await sellerPermission(storeId, 'canManageOrders'))) {
    return { success: false, error: 'Données invalides ou accès refusé.' };
  }
  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  if (!(endsAt > startsAt)) return { success: false, error: 'La fin doit suivre le début.' };
  try {
    await db.execute(sql`
      INSERT INTO service_time_off (store_id,starts_at,ends_at,reason)
      VALUES (${storeId}::uuid,${startsAt.toISOString()}::timestamptz,${endsAt.toISOString()}::timestamptz,${parsed.data.reason})`);
    return { success: true };
  } catch {
    return { success: false, error: 'Impossible d’enregistrer cette absence.' };
  }
}

export async function deleteServiceTimeOffAction(storeId: string, timeOffId: string) {
  if (!uuid.safeParse(timeOffId).success || !(await sellerPermission(storeId, 'canManageOrders'))) {
    return { success: false, error: 'Accès refusé.' };
  }
  try {
    const result = await db.execute(sql`
      DELETE FROM service_time_off WHERE id=${timeOffId} AND store_id=${storeId} RETURNING id`);
    return result.rows.length ? { success: true } : { success: false, error: 'Absence introuvable.' };
  } catch {
    return { success: false, error: 'Impossible de supprimer cette absence.' };
  }
}

/**
 * Créneaux libres d'une prestation pour une journée précise.
 *
 * Public : la vitrine n'a pas besoin de session pour afficher des horaires. La
 * durée vient de la prestation en base, jamais du navigateur, et la journée est
 * bornée au fuseau local du prestataire.
 */
export async function listServiceSlotsAction(serviceId: string, localDate: string) {
  if (!uuid.safeParse(serviceId).success || !localDateSchema.safeParse(localDate).success) {
    return { success: false, error: 'Date invalide.', slots: [], hasAvailability: false };
  }
  // Un visiteur peut demander beaucoup de journées pour cartographier un
  // agenda : le quota partagé reste large pour un usage normal (30 par heure).
  if (!(await rateLimitShared(`service-slots:${localDate}`, 600, 60 * 60_000)).ok) {
    return { success: false, error: 'Trop de demandes de créneaux.', slots: [], hasAvailability: false };
  }
  try {
    const offering = await db.execute(sql`
      SELECT o.id, o.store_id, o.duration_minutes, o.active, s.business_type, s.status
      FROM service_offerings o JOIN stores s ON s.id=o.store_id
      WHERE o.id=${serviceId} LIMIT 1`);
    const row = offering.rows[0] as
      | { store_id: string; duration_minutes: number; active: boolean; business_type: string; status: string }
      | undefined;
    if (!row || !row.active || row.business_type !== 'service' || row.status !== 'APPROVED') {
      return { success: false, error: 'Prestation indisponible.', slots: [], hasAvailability: false };
    }

    const dayStart = localMinuteToInstant(localDate, 0);
    const dayEnd = localMinuteToInstant(localDate, 1440);
    if (!dayStart || !dayEnd) return { success: false, error: 'Date invalide.', slots: [], hasAvailability: false };

    const [availability, reserved, timeOff] = await Promise.all([
      db.execute(sql`
        SELECT weekday, start_minute, end_minute, buffer_minutes
        FROM service_availability WHERE store_id=${row.store_id} ORDER BY weekday ASC`),
      db.execute(sql`
        SELECT minute_at FROM service_reserved_minutes
        WHERE store_id=${row.store_id}
          AND minute_at >= ${dayStart.toISOString()}::timestamptz
          AND minute_at < ${dayEnd.toISOString()}::timestamptz`),
      db.execute(sql`
        SELECT starts_at, ends_at FROM service_time_off
        WHERE store_id=${row.store_id}
          AND ends_at > ${dayStart.toISOString()}::timestamptz
          AND starts_at < ${dayEnd.toISOString()}::timestamptz`),
    ]);

    const availabilityRows = availability.rows as unknown as AvailabilityRow[];
    if (availabilityRows.length === 0) {
      return { success: true, slots: [], hasAvailability: false };
    }

    const busy = [
      ...groupBusyMinutes((reserved.rows as unknown as { minute_at: string }[]).map((r) => new Date(r.minute_at))),
      ...(timeOff.rows as unknown as { starts_at: string; ends_at: string }[]).map((r) => ({
        start: new Date(r.starts_at),
        end: new Date(r.ends_at),
      })),
    ];

    const slots = buildSlotsForDate({
      localDate,
      availability: availabilityRows,
      busy,
      durationMinutes: Number(row.duration_minutes),
      now: new Date(),
    });

    return {
      success: true,
      hasAvailability: true,
      slots: slots.map((slot) => ({ start: slot.start.toISOString(), end: slot.end.toISOString() })),
    };
  } catch {
    return { success: false, error: 'Créneaux indisponibles.', slots: [], hasAvailability: false };
  }
}
