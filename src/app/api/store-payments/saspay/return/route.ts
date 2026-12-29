import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { orderPayments, orders } from '@/db/schema';
import { isSaspayId } from '@/lib/saspay';
import { confirmStorePayment } from '@/lib/store-payments';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Retour du guichet SasPay après paiement d'une commande boutique.
 * Le `payment` est l'identifiant local de `order_payments` (transmis dans le
 * metadata de session) : on revérifie auprès de SasPay puis on renvoie le
 * client sur le suivi de SA commande — c'est là que le fichier ou la clé
 * apparaît une fois le paiement confirmé. Rediriger vers l'accueil obligeait
 * l'acheteur à retrouver lui-même sa commande.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const paymentId = url.searchParams.get('payment') || '';
  const home = new URL('/', url.origin);

  if (!isSaspayId(paymentId)) {
    return NextResponse.redirect(home);
  }

  let destination = home;
  try {
    const [row] = await db
      .select({
        id: orderPayments.id,
        orderId: orderPayments.orderId,
        token: orderPayments.token,
        trackingToken: orders.trackingToken,
      })
      .from(orderPayments)
      .innerJoin(orders, eq(orders.id, orderPayments.orderId))
      .where(eq(orderPayments.id, paymentId))
      .limit(1);
    if (row) {
      await confirmStorePayment({ orderId: row.orderId, token: row.token });
      // Le jeton de suivi n'ouvre que cette commande : rien d'autre à exposer.
      if (row.trackingToken) {
        destination = new URL(`/suivi/${encodeURIComponent(row.trackingToken)}`, url.origin);
      }
    }
  } catch (error) {
    console.error('[store-payments] SasPay return reconciliation:', error);
  }

  return NextResponse.redirect(destination);
}
