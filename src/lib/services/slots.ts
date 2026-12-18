/**
 * Calcul des créneaux proposés au client.
 *
 * Ce module est volontairement pur : pas de base, pas d'horloge implicite, pas
 * de fuseau deviné. Il reçoit une date locale, les horaires du prestataire et
 * les minutes déjà occupées, et rend les créneaux libres. C'est la seule façon
 * de tester sérieusement une règle de réservation.
 *
 * Fuseau : `Africa/Porto-Novo` est à UTC+1 toute l'année (pas d'heure d'été).
 * Un décalage constant suffit donc, et il évite d'introduire une dépendance
 * horaire dans une fonction appelée à chaque affichage de la vitrine.
 */

export const LOCAL_UTC_OFFSET_MINUTES = 60;
export const SLOT_STEP_MAX_MINUTES = 480;

export type AvailabilityRow = {
  weekday: number;
  start_minute: number;
  end_minute: number;
  buffer_minutes: number;
};

export type BusyInterval = { start: Date; end: Date };

export type Slot = { start: Date; end: Date };

/** Jour de la semaine d'une date locale `YYYY-MM-DD` (0 = dimanche). */
export function localWeekday(localDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) return null;
  const [, year, month, day] = match;
  const utc = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(utc);
  if (Number.isNaN(date.getTime())) return null;
  // Le jour de semaine d'une date « locale » est le même que celui de la même
  // date à midi UTC : on évite ainsi tout décalage de bord.
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12)).getUTCDay();
}

/** Instant UTC correspondant à une minute locale d'une date locale. */
export function localMinuteToInstant(localDate: string, minuteOfDay: number): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) return null;
  const [, year, month, day] = match;
  const utcMs = Date.UTC(Number(year), Number(month) - 1, Number(day), 0, 0, 0);
  return new Date(utcMs + (minuteOfDay - LOCAL_UTC_OFFSET_MINUTES) * 60_000);
}

function overlaps(slotStart: Date, slotEnd: Date, busy: BusyInterval[]): boolean {
  return busy.some((interval) => slotStart < interval.end && slotEnd > interval.start);
}

/**
 * Créneaux libres d'une journée, du plus tôt au plus tard.
 *
 * Un créneau dure `durationMinutes`, puis le tampon du prestataire est ajouté
 * avant le suivant. Un créneau est retiré s'il chevauche une minute réservée ou
 * une absence. Les créneaux déjà commencés (ou à moins de `leadMinutes`) ne
 * sont jamais proposés : le trigger de confirmation les refuserait de toute
 * façon, autant ne pas laisser cliquer dessus.
 */
export function buildSlotsForDate(input: {
  localDate: string;
  availability: AvailabilityRow[];
  busy: BusyInterval[];
  durationMinutes: number;
  now: Date;
  leadMinutes?: number;
  limit?: number;
}): Slot[] {
  const weekday = localWeekday(input.localDate);
  if (weekday === null) return [];
  const day = input.availability.find((row) => row.weekday === weekday);
  if (!day) return [];

  const duration = Math.min(Math.max(Math.trunc(input.durationMinutes), 5), 1440);
  const buffer = Math.min(Math.max(Math.trunc(day.buffer_minutes) || 0, 0), 240);
  const step = Math.min(duration + buffer, SLOT_STEP_MAX_MINUTES);
  const lead = Math.max(Math.trunc(input.leadMinutes ?? 30), 0);
  const notBefore = new Date(input.now.getTime() + lead * 60_000);
  const limit = Math.max(Math.trunc(input.limit ?? 40), 1);

  const dayStart = localMinuteToInstant(input.localDate, day.start_minute);
  const dayEnd = localMinuteToInstant(input.localDate, day.end_minute);
  if (!dayStart || !dayEnd) return [];

  const slots: Slot[] = [];
  for (let startMs = dayStart.getTime(); startMs + duration * 60_000 <= dayEnd.getTime(); startMs += step * 60_000) {
    const start = new Date(startMs);
    const end = new Date(startMs + duration * 60_000);
    if (start < notBefore) continue;
    if (overlaps(start, end, input.busy)) continue;
    slots.push({ start, end });
    if (slots.length >= limit) break;
  }
  return slots;
}

/**
 * Regroupe une liste d'instants occupés (une minute réservée par ligne) en
 * intervalles continus, pour que deux rendez-vous voisins ne comptent que pour
 * un seul bloc.
 */
export function groupBusyMinutes(minutes: Date[]): BusyInterval[] {
  const sorted = [...minutes].sort((a, b) => a.getTime() - b.getTime());
  const intervals: BusyInterval[] = [];
  for (const minute of sorted) {
    const start = minute.getTime();
    const end = start + 60_000;
    const last = intervals[intervals.length - 1];
    if (last && start <= last.end.getTime()) {
      if (end > last.end.getTime()) last.end = new Date(end);
      continue;
    }
    intervals.push({ start: new Date(start), end: new Date(end) });
  }
  return intervals;
}

/** `HH:MM` → minutes depuis minuit, `null` si le format ne correspond pas. */
export function parseTimeOfDay(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes depuis minuit → `HH:MM`. */
export function formatTimeOfDay(minuteOfDay: number): string {
  const minutes = Math.min(Math.max(Math.trunc(minuteOfDay), 0), 1440);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours === 24 ? 0 : hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
