import { NextRequest, NextResponse } from 'next/server';
import {
  sendStaffDailyRecap,
  sendWeeklyVendorReports,
  sendWeeklyAdminReport,
} from '@/lib/notifications';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Bilan de fin de journée — 20h00 à Cotonou (`0 19 * * *` en UTC).
 *
 * Ces trois envois vivaient dans le cron de 9h du matin, avec deux défauts :
 * le « récap du jour » ne contenait que la matinée, et il partait une fois par
 * personne (propriétaire + chaque membre du staff). Le soir, la journée est
 * terminée, et un seul e-mail par boutique suffit — et seulement s'il y a eu
 * une vente.
 *
 * Le rapport hebdomadaire (lundi) reste ici : il clos la semaine au même
 * moment, plutôt qu'à 9h le lundi matin.
 */
async function handleCron(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const staffRecap = await sendStaffDailyRecap();
    const vendorReports = await sendWeeklyVendorReports();
    const adminReport = await sendWeeklyAdminReport();
    return NextResponse.json({ ok: true, staffRecap, vendorReports, adminReport });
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
