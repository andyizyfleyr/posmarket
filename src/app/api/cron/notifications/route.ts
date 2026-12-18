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
import { sendServiceReminders } from '@/lib/services/reminders';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handleCron(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const due = await processDueNotifications();
    // Rappels de prestations : adossés à `service_reminders`, donc idempotents.
    const serviceReminders = await sendServiceReminders();
    const expirations = await checkSubscriptionExpirations();
    const reviewRequests = await sendPendingReviewRequests();
    const staffRecap = await sendStaffDailyRecap();
    const vendorReports = await sendWeeklyVendorReports();
    const adminReport = await sendWeeklyAdminReport();
    // Chaque job est imbriqué sous son propre nom : un simple spread écrasait
    // les compteurs `sent` les uns par les autres (seul le dernier était lu).
    return NextResponse.json({
      ok: true,
      queue: due,
      serviceReminders,
      subscriptions: expirations,
      reviewRequests,
      staffRecap,
      vendorReports,
      adminReport,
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