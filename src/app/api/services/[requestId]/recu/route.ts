import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { getAuthUserId } from '@/lib/authorization';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { depositAmount } from '@/lib/services/terms';
import { renderServiceReceiptPdf } from '@/lib/services/receipt-pdf';

export const dynamic = 'force-dynamic';

const uuid = z.string().uuid();

type ReceiptRow = {
  customer_id: string;
  store_id: string;
  store_name: string;
  store_user_id: string;
  customer_name: string;
  requested_at: string | null;
  snapshot: { name?: string; priceXof?: number | null; depositPct?: number | null; durationMinutes?: number };
  amount_xof: number;
  environment: 'sandbox' | 'live';
  paid_at: string;
  provider_transaction_id: string;
};

/**
 * Reçu d'un paiement de prestation.
 *
 * Deux lecteurs légitimes : le client qui a payé, et la boutique qui a encaissé
 * (avec la permission de gérer les commandes). Toute autre session reçoit un
 * refus, sans indice sur l'existence de la demande.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ requestId: string }> },
) {
  const { requestId } = await params;
  const userId = await getAuthUserId();
  if (!userId || !uuid.safeParse(requestId).success) {
    return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 });
  }

  const result = await db.execute(sql`
    SELECT r.customer_id, r.store_id, r.requested_at, r.snapshot, st.name AS store_name, st.user_id AS store_user_id,
           p.full_name AS customer_name,
           sp.amount_xof, sp.environment, sp.paid_at::text AS paid_at, sp.provider_transaction_id
    FROM service_requests r
    JOIN stores st ON st.id = r.store_id
    JOIN profiles p ON p.id = r.customer_id
    JOIN service_payments sp ON sp.request_id = r.id
    WHERE r.id = ${requestId} AND sp.status = 'paid'
    LIMIT 1`);
  const row = result.rows[0] as ReceiptRow | undefined;
  if (!row) return NextResponse.json({ error: 'Reçu introuvable.' }, { status: 404 });

  let allowed = row.customer_id === userId;
  if (!allowed) {
    const permissions = await resolveStorePermissions(row.store_id, FULL_PERMISSIONS).catch(() => null);
    allowed = permissions?.permissions.canManageOrders === true;
  }
  if (!allowed) return NextResponse.json({ error: 'Accès refusé.' }, { status: 403 });

  const total = Number.isInteger(row.snapshot.priceXof) ? (row.snapshot.priceXof as number) : null;
  const expected = total === null ? row.amount_xof : depositAmount(total, row.snapshot.depositPct);
  const pdf = renderServiceReceiptPdf({
    reference: row.provider_transaction_id,
    paidAt: new Date(row.paid_at),
    storeName: row.store_name,
    serviceName: row.snapshot.name || 'Prestation',
    serviceDate: row.requested_at ? new Date(row.requested_at) : null,
    durationMinutes: Number(row.snapshot.durationMinutes) || 0,
    amountXof: row.amount_xof,
    totalXof: total,
    balanceXof: total === null ? null : Math.max(0, total - expected),
    customerName: row.customer_name,
    environment: row.environment,
  });

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="recu-prestation-${requestId.slice(0, 8)}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
