import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm'

import { db } from '@/db'
import { digitalAvailability, digitalBookings } from '@/db/schema'

/**
 * Créneaux de rendez-vous : calcul et contrôle.
 *
 * Les disponibilités du vendeur sont hebdomadaires (« mardi 9 h–12 h, créneaux
 * de 30 min, 2 personnes ») ; les créneaux proposés à l'acheteur sont calculés
 * à la volée, jamais stockés. Une disponibilité modifiée ne laisse donc aucun
 * créneau orphelin, et une réservation déjà prise reste lisible dans
 * `digital_bookings`.
 *
 * Fuseau : la boutique raisonne en heure locale d'Afrique de l'Ouest (UTC+1,
 * sans heure d'été). On évite ainsi de faire dépendre un rendez-vous du fuseau
 * du serveur ou du navigateur de l'acheteur — cause classique d'un rendez-vous
 * décalé d'une heure.
 */

export const STORE_UTC_OFFSET_MINUTES = 60
const SLOT_HORIZON_DAYS = 21
const MAX_SLOTS = 60

export type BookableSlot = {
  /** ISO absolu (UTC) — la valeur à renvoyer telle quelle au serveur. */
  startsAt: string
  /** ISO absolu de fin. */
  endsAt: string
  /** « mardi 24 décembre · 09:30 » en heure de la boutique. */
  label: string
  remaining: number
}

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
]

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** « 09:30 » → 570 minutes. */
function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim())
  if (!m) return NaN
  const h = Number(m[1])
  const min = Number(m[2])
  if (!Number.isFinite(h) || !Number.isFinite(min) || h > 23 || min > 59) return NaN
  return h * 60 + min
}

/**
 * Construit la date absolue d'un créneau.
 *
 * `dayOffset` part de la date locale de la boutique : on prend l'horodatage
 * « local » (UTC+1) puis on retire le décalage pour obtenir l'instant UTC réel.
 */
function slotInstant(baseUtcMidnight: number, dayOffset: number, minutes: number): Date {
  return new Date(baseUtcMidnight + dayOffset * 86_400_000 + (minutes - STORE_UTC_OFFSET_MINUTES) * 60_000)
}

function formatSlot(date: Date): string {
  const local = new Date(date.getTime() + STORE_UTC_OFFSET_MINUTES * 60_000)
  return `${WEEKDAYS[local.getUTCDay()]} ${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} · ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
}

/** Début de la journée locale de la boutique, exprimé en instant UTC. */
function localDayStartUtc(now: Date): number {
  const shifted = new Date(now.getTime() + STORE_UTC_OFFSET_MINUTES * 60_000)
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate())
}

type AvailabilityRow = {
  weekday: number
  startTime: string
  endTime: string
  slotMinutes: number
  capacity: number
}

/** Nombre de places déjà prises sur un créneau précis. */
export async function bookedSeats(productId: string, startsAt: Date): Promise<number> {
  const [row] = await db
    .select({ seats: sql<number>`COALESCE(SUM(${digitalBookings.seats}), 0)` })
    .from(digitalBookings)
    .where(
      and(
        eq(digitalBookings.productId, productId),
        eq(digitalBookings.startsAt, startsAt),
        inArray(digitalBookings.status, ['held', 'confirmed']),
      ),
    )
    .catch(() => [{ seats: 0 }])
  return Number(row?.seats) || 0
}

/** Créneaux libres des trois prochaines semaines. */
export async function listBookableSlots(productId: string, limit = 24): Promise<BookableSlot[]> {
  const rows = await db
    .select({
      weekday: digitalAvailability.weekday,
      startTime: digitalAvailability.startTime,
      endTime: digitalAvailability.endTime,
      slotMinutes: digitalAvailability.slotMinutes,
      capacity: digitalAvailability.capacity,
    })
    .from(digitalAvailability)
    .where(and(eq(digitalAvailability.productId, productId), eq(digitalAvailability.active, true)))
    .catch(() => [] as AvailabilityRow[])

  if (rows.length === 0) return []

  const now = new Date()
  const dayStart = localDayStartUtc(now)
  const taken = await db
    .select({ startsAt: digitalBookings.startsAt, seats: sql<number>`SUM(${digitalBookings.seats})` })
    .from(digitalBookings)
    .where(
      and(
        eq(digitalBookings.productId, productId),
        gte(digitalBookings.startsAt, now),
        lt(digitalBookings.startsAt, new Date(dayStart + SLOT_HORIZON_DAYS * 86_400_000)),
        inArray(digitalBookings.status, ['held', 'confirmed']),
      ),
    )
    .groupBy(digitalBookings.startsAt)
    .catch(() => [] as Array<{ startsAt: Date; seats: number }>)

  const takenByInstant = new Map<number, number>()
  for (const row of taken) {
    takenByInstant.set(new Date(row.startsAt).getTime(), Number(row.seats) || 0)
  }

  const slots: BookableSlot[] = []
  for (let day = 0; day < SLOT_HORIZON_DAYS && slots.length < Math.min(limit, MAX_SLOTS); day += 1) {
    const localWeekday = new Date(dayStart + day * 86_400_000 + STORE_UTC_OFFSET_MINUTES * 60_000).getUTCDay()
    for (const rule of rows.filter((r) => Number(r.weekday) === localWeekday)) {
      const start = toMinutes(rule.startTime)
      const end = toMinutes(rule.endTime)
      const step = Math.max(5, Number(rule.slotMinutes) || 30)
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
      for (let minutes = start; minutes + step <= end; minutes += step) {
        const startsAt = slotInstant(dayStart, day, minutes)
        if (startsAt.getTime() <= now.getTime() + 30 * 60_000) continue
        const capacity = Math.max(1, Number(rule.capacity) || 1)
        const remaining = capacity - (takenByInstant.get(startsAt.getTime()) || 0)
        if (remaining <= 0) continue
        slots.push({
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + step * 60_000).toISOString(),
          label: formatSlot(startsAt),
          remaining,
        })
        if (slots.length >= Math.min(limit, MAX_SLOTS)) break
      }
      if (slots.length >= Math.min(limit, MAX_SLOTS)) break
    }
  }
  return slots
}

export type SlotCheck =
  | { ok: true; startsAt: Date; endsAt: Date; capacity: number; taken: number }
  | { ok: false; error: string }

/**
 * Vérifie qu'un créneau demandé existe réellement et qu'il reste de la place.
 *
 * Appelé au moment du paiement : une place ne peut pas être vendue deux fois
 * par simple oubli de contrôle côté navigateur.
 */
export async function validateBookingSlot(productId: string, iso: string): Promise<SlotCheck> {
  const startsAt = new Date(String(iso || ''))
  if (Number.isNaN(startsAt.getTime())) {
    return { ok: false, error: 'Choisissez un créneau pour continuer.' }
  }
  if (startsAt.getTime() <= Date.now()) {
    return { ok: false, error: 'Ce créneau est déjà passé. Choisissez-en un autre.' }
  }

  const rows = await db
    .select({
      weekday: digitalAvailability.weekday,
      startTime: digitalAvailability.startTime,
      endTime: digitalAvailability.endTime,
      slotMinutes: digitalAvailability.slotMinutes,
      capacity: digitalAvailability.capacity,
    })
    .from(digitalAvailability)
    .where(and(eq(digitalAvailability.productId, productId), eq(digitalAvailability.active, true)))
    .catch(() => [] as AvailabilityRow[])

  const local = new Date(startsAt.getTime() + STORE_UTC_OFFSET_MINUTES * 60_000)
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes()
  const rule = rows.find((r) => {
    if (Number(r.weekday) !== local.getUTCDay()) return false
    const start = toMinutes(r.startTime)
    const end = toMinutes(r.endTime)
    return Number.isFinite(start) && Number.isFinite(end) && minutes >= start && minutes < end
  })
  if (!rule) {
    return { ok: false, error: 'Ce créneau n’est pas proposé par la boutique.' }
  }

  const capacity = Math.max(1, Number(rule.capacity) || 1)
  const taken = await bookedSeats(productId, startsAt)
  if (taken >= capacity) {
    return { ok: false, error: 'Ce créneau vient d’être pris. Choisissez-en un autre.' }
  }

  return {
    ok: true,
    startsAt,
    endsAt: new Date(startsAt.getTime() + Math.max(5, Number(rule.slotMinutes) || 30) * 60_000),
    capacity,
    taken,
  }
}
