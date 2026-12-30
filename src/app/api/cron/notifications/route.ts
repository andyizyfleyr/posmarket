import { NextRequest, NextResponse } from 'next/server';
import {
  processDueNotifications,
  checkSubscriptionExpirations,
  sendPendingReviewRequests,
} from '@/lib/notifications';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { runMarketingJobs } from '@/lib/marketing-server';
import { runDigitalMaintenance } from '@/lib/digital-fulfilment';
import { reconcilePendingStorePaymentsForProvider } from '@/lib/store-payments';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function handleCron(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const due = await processDueNotifications();
    const expirations = await checkSubscriptionExpirations();
    const reviewRequests = await sendPendingReviewRequests();
    /*
     * Le récap du jour et les rapports hebdomadaires ont leur propre cron
     * (`/api/cron/recap`, 20h Cotonou) : à 9h du matin, un « bilan du jour » ne
     * racontait que la matinée.
     */
    /*
     * Marketing vendeur (avis, relances, rappels d'abonnement, fermetures de
     * ventes flash et d'offres). Le job ne touche QUE les boutiques dont le
     * vendeur a activé le système concerné : couper un système suffit à
     * arrêter les envois, sans redéploiement.
     */
    const marketing = await runMarketingJobs();
    /*
     * Offres numériques : ouverture des précommandes arrivées à leur date de
     * sortie, fermeture des accès et locations échus. Aucun nouveau cron —
     * c'est le même passage de 8 h qui s'en charge.
     */
    const digital = await runDigitalMaintenance();
    /*
     * Paiements en ligne dont le webhook n'est jamais arrivé : le filet de
     * dernier recours. SasPay est le seul fournisseur qu'on puisse revérifier
     * sans référence (sa session est stockée) ; les autres exigent une
     * référence fournie par le widget, donc au moment du paiement.
     */
    const storePayments = await reconcilePendingStorePaymentsForProvider('saspay', 25).catch(
      () => 0,
    );
    // Chaque job est imbriqué sous son propre nom : un simple spread écrasait
    // les compteurs `sent` les uns par les autres (seul le dernier était lu).
    return NextResponse.json({
      ok: true,
      queue: due,
      subscriptions: expirations,
      reviewRequests,
      marketing,
      digital,
      storePayments,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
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