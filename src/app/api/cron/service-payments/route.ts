import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import {
  escalateStaleServicePayments,
  listOpenServicePayments,
  settleServicePayment,
} from '@/lib/services/payment-settlement';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Réconciliation des paiements de prestation (toutes les 15 minutes).
 *
 * Un client peut payer puis fermer l'onglet avant le retour : sans ce balayage,
 * la demande resterait « en attente de paiement » alors que l'argent est arrivé.
 * Chaque transaction ouverte est donc revérifiée auprès du fournisseur, et
 * celles qui restent ouvertes après 24 h sont escaladées à l'équipe.
 */
async function handleCron(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const open = await listOpenServicePayments(5, 40);
    const outcomes: Record<string, number> = { paid: 0, pending: 0, mismatch: 0, unconfigured: 0, error: 0 };
    for (const payment of open) {
      const outcome = await settleServicePayment(payment);
      outcomes[outcome] += 1;
    }
    const escalated = await escalateStaleServicePayments();
    return NextResponse.json({ ok: true, checked: open.length, outcomes, escalated: escalated.escalated });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  return handleCron(request);
}

export async function POST(request: NextRequest) {
  return handleCron(request);
}
