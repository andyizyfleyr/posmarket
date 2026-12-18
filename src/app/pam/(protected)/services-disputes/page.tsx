import { db } from '@/db';
import { getAdminSession } from '@/app/actions/admin-auth';
import { redirect } from 'next/navigation';
import { sql } from 'drizzle-orm';
import DisputeList, { type Dispute } from '@/components/admin/ServiceDisputes';

export const dynamic = 'force-dynamic';
export default async function ServiceDisputesPage() {
  if (!(await getAdminSession())) redirect('/pam/login');
  const result = await db.execute(sql`
      SELECT r.id,r.created_at,r.snapshot,s.name AS store_name,p.full_name AS customer_name,
        e.reason,e.created_at AS reported_at,d.decision,d.created_at AS resolved_at
      FROM service_requests r JOIN stores s ON s.id=r.store_id JOIN profiles p ON p.id=r.customer_id
      JOIN LATERAL (SELECT reason,created_at FROM service_request_events WHERE request_id=r.id AND to_status='disputed' ORDER BY created_at DESC LIMIT 1) e ON true
      LEFT JOIN service_dispute_resolutions d ON d.request_id=r.id
      WHERE r.status='disputed' ORDER BY (d.request_id IS NOT NULL),e.created_at DESC LIMIT 200`).catch(() => null);
  if (!result) return <p role="alert" className="p-6 text-red-700">Impossible de charger les litiges.</p>;
  return <DisputeList disputes={result.rows as unknown as Dispute[]} />;
}
