'use client';

import { useEffect, useState, useTransition } from 'react';
import { CalendarOff, Clock, Plus, Save, Trash2 } from 'lucide-react';
import {
  addServiceTimeOffAction,
  deleteServiceTimeOffAction,
  listServiceAvailabilityAction,
  saveServiceAvailabilityAction,
} from '@/app/actions/service-availability';
import { formatTimeOfDay } from '@/lib/services/slots';

const DAYS = [
  { weekday: 1, label: 'Lundi' },
  { weekday: 2, label: 'Mardi' },
  { weekday: 3, label: 'Mercredi' },
  { weekday: 4, label: 'Jeudi' },
  { weekday: 5, label: 'Vendredi' },
  { weekday: 6, label: 'Samedi' },
  { weekday: 0, label: 'Dimanche' },
] as const;

type DayForm = { open: boolean; start: string; end: string; buffer: string };
type TimeOff = { id: string; starts_at: string; ends_at: string; reason: string };

const fieldClass =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none';

const emptyDays = (): Record<number, DayForm> =>
  Object.fromEntries(DAYS.map((day) => [day.weekday, { open: false, start: '08:00', end: '18:00', buffer: '0' }]));

function toLocalInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Horaires d'ouverture et absences du prestataire.
 *
 * Sans horaires publiés, la vitrine retombe sur la date libre de la V1 : le
 * prestataire n'est jamais bloqué, il gagne seulement des créneaux précis
 * quand il les déclare.
 */
export default function AvailabilityPanel({ storeId }: { storeId: string }) {
  const [days, setDays] = useState<Record<number, DayForm>>(emptyDays);
  const [timeOff, setTimeOff] = useState<TimeOff[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [offReason, setOffReason] = useState('');
  const [pending, startTransition] = useTransition();

  function load() {
    startTransition(async () => {
      const result = await listServiceAvailabilityAction(storeId);
      if (result.success) {
        const next = emptyDays();
        for (const row of (result.availability || []) as unknown as {
          weekday: number;
          start_minute: number;
          end_minute: number;
          buffer_minutes: number;
        }[]) {
          next[row.weekday] = {
            open: true,
            start: formatTimeOfDay(row.start_minute),
            end: formatTimeOfDay(row.end_minute),
            buffer: String(row.buffer_minutes ?? 0),
          };
        }
        setDays(next);
        setTimeOff((result.timeOff || []) as unknown as TimeOff[]);
        setError('');
      } else {
        setError(result.error || 'Horaires indisponibles.');
      }
      setLoading(false);
    });
  }

  useEffect(() => {
    load();
    // Chargé une fois par boutique affichée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  function save() {
    setMessage('');
    setError('');
    const rows = DAYS.filter((day) => days[day.weekday].open).map((day) => ({
      weekday: day.weekday,
      start: days[day.weekday].start,
      end: days[day.weekday].end,
      bufferMinutes: Number(days[day.weekday].buffer) || 0,
    }));
    startTransition(async () => {
      const result = await saveServiceAvailabilityAction(storeId, rows);
      if (result.success) setMessage('Horaires enregistrés.');
      else setError(result.error || 'Enregistrement impossible.');
    });
  }

  function addTimeOff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError('');
    startTransition(async () => {
      const result = await addServiceTimeOffAction(storeId, {
        startsAt: new Date(startAt).toISOString(),
        endsAt: new Date(endAt).toISOString(),
        reason: offReason,
      });
      if (result.success) {
        setMessage('Absence enregistrée.');
        setStartAt('');
        setEndAt('');
        setOffReason('');
        load();
      } else setError(result.error || 'Absence non enregistrée.');
    });
  }

  function removeTimeOff(id: string) {
    setMessage('');
    setError('');
    startTransition(async () => {
      const result = await deleteServiceTimeOffAction(storeId, id);
      if (result.success) {
        setTimeOff((rows) => rows.filter((row) => row.id !== id));
        setMessage('Absence supprimée.');
      } else setError(result.error || 'Suppression impossible.');
    });
  }

  if (loading) {
    return (
      <div className="mt-4 space-y-2">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-12 animate-pulse rounded-xl border border-stone-200 bg-white" />
        ))}
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      {(message || error) && (
        <p
          role={error ? 'alert' : 'status'}
          className={`rounded-xl border px-3 py-2.5 text-xs font-semibold ${
            error ? 'border-red-200 bg-red-50 text-red-700' : 'border-stone-200 bg-white text-stone-700'
          }`}
        >
          {error || message}
        </p>
      )}

      <section className="rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Horaires de la semaine</h2>
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"
          >
            <Save size={13} /> Enregistrer
          </button>
        </div>
        <p className="mt-1 text-[11px] text-stone-500">
          Les créneaux sont calculés à partir de la durée de chaque prestation, puis du temps de battement.
          Sans horaires, le client propose une date libre comme aujourd’hui.
        </p>

        <ul className="mt-3 divide-y divide-stone-100">
          {DAYS.map((day) => {
            const value = days[day.weekday];
            return (
              <li key={day.weekday} className="py-2 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-700">
                    <input
                      type="checkbox"
                      checked={value.open}
                      onChange={(event) =>
                        setDays((prev) => ({ ...prev, [day.weekday]: { ...prev[day.weekday], open: event.target.checked } }))
                      }
                      className="h-4 w-4 rounded border-stone-300 text-orange-600 focus:ring-orange-500"
                    />
                    {day.label}
                  </label>
                  {value.open ? (
                    <span className="text-[11px] font-semibold text-stone-400">
                      {value.start} – {value.end}
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-stone-400">Fermé</span>
                  )}
                </div>

                {value.open && (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <label className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                      Ouverture
                      <input
                        type="time"
                        value={value.start}
                        onChange={(event) =>
                          setDays((prev) => ({ ...prev, [day.weekday]: { ...prev[day.weekday], start: event.target.value } }))
                        }
                        className={fieldClass}
                      />
                    </label>
                    <label className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                      Fermeture
                      <input
                        type="time"
                        value={value.end}
                        onChange={(event) =>
                          setDays((prev) => ({ ...prev, [day.weekday]: { ...prev[day.weekday], end: event.target.value } }))
                        }
                        className={fieldClass}
                      />
                    </label>
                    <label className="text-[10px] font-bold uppercase tracking-wide text-stone-400">
                      Battement
                      <select
                        value={value.buffer}
                        onChange={(event) =>
                          setDays((prev) => ({ ...prev, [day.weekday]: { ...prev[day.weekday], buffer: event.target.value } }))
                        }
                        className={fieldClass}
                      >
                        {[0, 5, 10, 15, 30, 45, 60].map((minutes) => (
                          <option key={minutes} value={minutes}>
                            {minutes === 0 ? 'Aucun' : `${minutes} min`}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
        <h2 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-stone-400">
          <CalendarOff size={13} /> Absences
        </h2>
        <p className="mt-1 text-[11px] text-stone-500">
          Un congé retire immédiatement ses créneaux de la vitrine. Les rendez-vous déjà confirmés ne sont pas annulés.
        </p>

        <form onSubmit={addTimeOff} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-[11px] font-bold text-stone-700">
            Début
            <input
              type="datetime-local"
              required
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="text-[11px] font-bold text-stone-700">
            Fin
            <input
              type="datetime-local"
              required
              value={endAt}
              min={startAt || undefined}
              onChange={(event) => setEndAt(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="text-[11px] font-bold text-stone-700 sm:col-span-2">
            Motif (facultatif)
            <input
              type="text"
              maxLength={200}
              value={offReason}
              onChange={(event) => setOffReason(event.target.value)}
              placeholder="Congé, formation, jour férié"
              className={fieldClass}
            />
          </label>
          <div className="sm:col-span-2">
            <button
              disabled={pending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"
            >
              <Plus size={13} /> Ajouter l’absence
            </button>
          </div>
        </form>

        {timeOff.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-stone-300 p-3 text-center text-[11px] font-semibold text-stone-500">
            Aucune absence à venir.
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {timeOff.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="break-words text-[11px] font-bold text-stone-800">
                    {new Date(row.starts_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                    {' → '}
                    {new Date(row.ends_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}
                  </p>
                  {row.reason && <p className="break-words text-[11px] text-stone-500">{row.reason}</p>}
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => removeTimeOff(row.id)}
                  aria-label="Supprimer cette absence"
                  className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:border-red-200 hover:text-red-700 disabled:opacity-50"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-stone-400">
          <Clock size={11} /> Heure locale : Africa/Porto-Novo (UTC+1)
        </p>
      </section>
    </div>
  );
}
