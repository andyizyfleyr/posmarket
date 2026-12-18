import { NextResponse } from 'next/server';
import { listServiceAgendaAction } from '@/app/actions/services';
import { resolveCurrentStoreId, resolveCurrentStoreVertical } from '@/lib/current-store';

export const dynamic = 'force-dynamic';

/** Échappement iCalendar : la RFC 5545 interdit les retours à la ligne bruts. */
function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Agenda des rendez-vous confirmés, au format iCalendar.
 *
 * Le fichier est produit depuis la même action que l'écran Agenda : la
 * permission `canManageOrders` et l'appartenance à la boutique sont donc
 * vérifiées une seule fois, au même endroit. Une boutique Shop ou Resto ne
 * reçoit rien : l'export n'existe que pour les prestations.
 */
export async function GET() {
  const [storeId, vertical] = await Promise.all([resolveCurrentStoreId(), resolveCurrentStoreVertical()]);
  if (!storeId || vertical !== 'service') {
    return NextResponse.json({ error: 'Agenda indisponible.' }, { status: 403 });
  }

  const result = await listServiceAgendaAction(storeId);
  if (!result.success) {
    return NextResponse.json({ error: result.error || 'Agenda indisponible.' }, { status: 403 });
  }

  const stamp = toIcsDate(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PosMarket//Prestations//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:PosMarket - Rendez-vous',
  ];

  for (const appointment of (result.appointments || []) as unknown as {
    id: string;
    requested_at: string;
    customer_name: string | null;
    snapshot: { name?: string; durationMinutes?: number };
  }[]) {
    const start = new Date(appointment.requested_at);
    if (Number.isNaN(start.getTime())) continue;
    const minutes = Number(appointment.snapshot?.durationMinutes) || 30;
    const end = new Date(start.getTime() + Math.min(Math.max(minutes, 5), 1440) * 60_000);
    const title = appointment.snapshot?.name || 'Prestation';
    const description = `Client : ${appointment.customer_name || 'Client'} · Prestation : ${title}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${appointment.id}@posmarket`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${toIcsDate(start)}`,
      `DTEND:${toIcsDate(end)}`,
      `SUMMARY:${escapeIcs(title)}`,
      `DESCRIPTION:${escapeIcs(description)}`,
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');

  return new NextResponse(`${lines.join('\r\n')}\r\n`, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="posmarket-rendez-vous.ics"',
      'Cache-Control': 'no-store',
    },
  });
}
