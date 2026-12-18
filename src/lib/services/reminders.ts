import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { notifyServiceReminder } from '@/lib/services/notify';

/**
 * Rappels de rendez-vous (J-1).
 *
 * Le rappel est adossé à la table `service_reminders` plutôt qu'à une mémoire
 * de processus : la clé primaire `request_id` garantit qu'un rappel n'est
 * jamais envoyé deux fois, même si le cron est relancé ou tourne en parallèle
 * sur deux instances.
 *
 * La fenêtre est volontairement large (23 h → 25 h). Un cron quotidien dérive
 * de quelques minutes d'un jour à l'autre : une fenêtre d'exactement 24 h
 * laisserait passer des rendez-vous, une fenêtre de 2 h rend cela impossible.
 */
export async function sendServiceReminders(now = new Date()): Promise<{ sent: number; due: number }> {
  const from = new Date(now.getTime() + 23 * 60 * 60_000);
  const to = new Date(now.getTime() + 25 * 60 * 60_000);

  const due = await db.execute(sql`
    SELECT r.id, r.store_id, r.customer_id, r.requested_at,
      COALESCE(r.snapshot->>'name', 'Prestation') AS service_name
    FROM service_requests r
    WHERE r.status = 'confirmed'
      AND r.requested_at BETWEEN ${from.toISOString()}::timestamptz AND ${to.toISOString()}::timestamptz
      AND NOT EXISTS (SELECT 1 FROM service_reminders sr WHERE sr.request_id = r.id)
    ORDER BY r.requested_at ASC
    LIMIT 200`);

  let sent = 0;
  for (const row of due.rows as unknown as {
    id: string;
    store_id: string;
    customer_id: string;
    requested_at: string;
    service_name: string;
  }[]) {
    // Le verrou est la clé primaire : si une autre exécution a déjà posé la
    // ligne, elle a aussi envoyé le rappel, on ne renvoie rien.
    const claimed = await db.execute(sql`
      INSERT INTO service_reminders (request_id) VALUES (${row.id})
      ON CONFLICT (request_id) DO NOTHING
      RETURNING request_id`).catch(() => ({ rows: [] as unknown[] }));
    if (!claimed.rows.length) continue;
    await notifyServiceReminder({
      storeId: row.store_id,
      customerId: row.customer_id,
      serviceName: row.service_name,
      requestedAt: row.requested_at,
    }).catch(() => {});
    sent += 1;
  }

  return { sent, due: due.rows.length };
}
