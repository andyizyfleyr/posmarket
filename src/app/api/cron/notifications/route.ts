import { NextRequest, NextResponse } from 'next/server';
import {
  processDueNotifications,
  checkSubscriptionExpirations,
  sendPendingReviewRequests,
  sendStaffDailyRecap,
  sendWeeklyVendorReports,
  sendWeeklyAdminReport,
} from '@/lib/notifications';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { runMarketingJobs } from '@/lib/marketing-server';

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
    const staffRecap = await sendStaffDailyRecap();
    const vendorReports = await sendWeeklyVendorReports();
    const adminReport = await sendWeeklyAdminReport();
    /*
     * Marketing vendeur (avis, relances, rappels d'abonnement, fermetures de
     * ventes flash et d'offres). Le job ne touche QUE les boutiques dont le
     * vendeur a activé le système concerné : couper un système suffit à
     * arrêter les envois, sans redéploiement.
     */
    const marketing = await runMarketingJobs();
    // Chaque job est imbriqué sous son propre nom : un simple spread écrasait
    // les compteurs `sent` les uns par les autres (seul le dernier était lu).
    return NextResponse.json({
      ok: true,
      queue: due,
      subscriptions: expirations,
      reviewRequests,
      staffRecap,
      vendorReports,
      adminReport,
      marketing,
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