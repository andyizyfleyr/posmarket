import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotsForDate,
  formatTimeOfDay,
  groupBusyMinutes,
  localMinuteToInstant,
  localWeekday,
  parseTimeOfDay,
} from '../../src/lib/services/slots';

const iso = (date: Date) => date.toISOString();

test('créneaux : jour de semaine et conversion heure locale', () => {
  assert.equal(localWeekday('2026-12-22'), 2); // mardi
  assert.equal(localWeekday('2026-12-20'), 0); // dimanche
  assert.equal(localWeekday('22/12/2026'), null);
  assert.equal(iso(localMinuteToInstant('2026-12-22', 540)!), '2026-12-22T08:00:00.000Z'); // 09:00 à Cotonou
  assert.equal(formatTimeOfDay(parseTimeOfDay('09:30')!), '09:30');
  assert.equal(parseTimeOfDay('24:00'), null);
});

test('créneaux : aucune proposition un jour fermé ou sans horaires', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const slots = buildSlotsForDate({
    localDate: '2026-12-21', // lundi, non ouvert
    availability: [{ weekday: 2, start_minute: 480, end_minute: 720, buffer_minutes: 0 }],
    busy: [],
    durationMinutes: 60,
    now,
  });
  assert.deepEqual(slots, []);
});

test('créneaux : durée et battement respectés, jamais au-delà de la fermeture', () => {
  const now = new Date('2026-12-21T00:00:00.000Z');
  const slots = buildSlotsForDate({
    localDate: '2026-12-22',
    availability: [{ weekday: 2, start_minute: 540, end_minute: 720, buffer_minutes: 30 }],
    busy: [],
    durationMinutes: 60,
    now,
    leadMinutes: 0,
  });
  // 09:00–10:00 puis 10:30–11:30 : le battement de 30 min est inclus.
  assert.deepEqual(slots.map((slot) => iso(slot.start)), [
    '2026-12-22T08:00:00.000Z',
    '2026-12-22T09:30:00.000Z',
  ]);
  assert.equal(iso(slots[0].end), '2026-12-22T09:00:00.000Z');
});

test('créneaux : un rendez-vous déjà réservé est retiré, pas décalé', () => {
  const now = new Date('2026-12-21T00:00:00.000Z');
  const busy = [{ start: new Date('2026-12-22T08:00:00.000Z'), end: new Date('2026-12-22T09:00:00.000Z') }];
  const slots = buildSlotsForDate({
    localDate: '2026-12-22',
    availability: [{ weekday: 2, start_minute: 540, end_minute: 720, buffer_minutes: 0 }],
    busy,
    durationMinutes: 60,
    now,
    leadMinutes: 0,
  });
  assert.deepEqual(slots.map((slot) => iso(slot.start)), [
    '2026-12-22T09:00:00.000Z',
    '2026-12-22T10:00:00.000Z',
  ]);
});

test('créneaux : les créneaux trop proches de maintenant ne sont pas proposés', () => {
  const now = new Date('2026-12-22T08:20:00.000Z'); // 09:20 locale
  const slots = buildSlotsForDate({
    localDate: '2026-12-22',
    availability: [{ weekday: 2, start_minute: 540, end_minute: 720, buffer_minutes: 0 }],
    busy: [],
    durationMinutes: 60,
    now,
    leadMinutes: 30,
  });
  assert.deepEqual(slots.map((slot) => iso(slot.start)), [
    '2026-12-22T09:00:00.000Z',
    '2026-12-22T10:00:00.000Z',
  ]);
});

test('créneaux : les minutes consécutives forment un seul bloc occupé', () => {
  const intervals = groupBusyMinutes([
    new Date('2026-12-22T08:01:00.000Z'),
    new Date('2026-12-22T08:00:00.000Z'),
    new Date('2026-12-22T08:02:00.000Z'),
    new Date('2026-12-22T08:30:00.000Z'),
  ]);
  assert.equal(intervals.length, 2);
  assert.equal(iso(intervals[0].start), '2026-12-22T08:00:00.000Z');
  assert.equal(iso(intervals[0].end), '2026-12-22T08:03:00.000Z');
});
