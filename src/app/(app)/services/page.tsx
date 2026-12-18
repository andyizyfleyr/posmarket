import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { resolveCurrentStoreId } from '@/lib/current-store';
import { listManagedServiceOfferingsAction, listStoreServiceRequestsAction, listServiceAgendaAction } from '@/app/actions/services';
import ServicesManager, { type ManagedOffering, type ManagedRequest, type Appointment } from '@/components/services/ServicesManager';

export default async function ServicesPage() {
  const storeId = await resolveCurrentStoreId();
  if (!storeId) return <div className="p-6">Aucune boutique accessible.</div>;
  const store = await db.execute(sql`SELECT business_type FROM stores WHERE id=${storeId} LIMIT 1`);
  if (store.rows[0]?.business_type !== 'service') return <div className="p-6">Cet espace est réservé aux boutiques Services.</div>;
  const [offerings, requests, agenda] = await Promise.all([listManagedServiceOfferingsAction(storeId), listStoreServiceRequestsAction(storeId), listServiceAgendaAction(storeId)]);
  return <ServicesManager agenda={(agenda.appointments || []) as unknown as Appointment[]} agendaError={agenda.success ? undefined : agenda.error} agendaHasMore={agenda.hasMore || false} storeId={storeId} offerings={(offerings.offerings || []) as unknown as ManagedOffering[]} requests={(requests.requests || []) as unknown as ManagedRequest[]} offeringsError={offerings.success ? undefined : offerings.error} requestsError={requests.success ? undefined : requests.error} />;
}
