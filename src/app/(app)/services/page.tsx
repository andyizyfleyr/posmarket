import { redirect } from 'next/navigation';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { resolveCurrentStoreId } from '@/lib/current-store';
import {
  listManagedServiceOfferingsAction,
  listStoreServiceRequestsAction,
  listServiceAgendaAction,
} from '@/app/actions/services';
import ServicesManager, {
  type ManagedOffering,
  type ManagedRequest,
  type Appointment,
} from '@/components/services/ServicesManager';

export const dynamic = 'force-dynamic';

export default async function ServicesPage() {
  const storeId = await resolveCurrentStoreId();
  if (!storeId) redirect('/dashboard');
  const store = await db.execute(sql`SELECT business_type FROM stores WHERE id=${storeId} LIMIT 1`);
  // Cet espace n'a de sens que pour une boutique Services : ailleurs, on
  // renvoie vers le tableau de bord plutôt que d'afficher une impasse.
  if ((store.rows[0] as { business_type?: string } | undefined)?.business_type !== 'service') {
    redirect('/dashboard');
  }
  const [offerings, requests, agenda] = await Promise.all([
    listManagedServiceOfferingsAction(storeId),
    listStoreServiceRequestsAction(storeId),
    listServiceAgendaAction(storeId),
  ]);
  return (
    <ServicesManager
      agenda={(agenda.appointments || []) as unknown as Appointment[]}
      agendaError={agenda.success ? undefined : agenda.error}
      agendaHasMore={agenda.hasMore || false}
      storeId={storeId}
      offerings={(offerings.offerings || []) as unknown as ManagedOffering[]}
      requests={(requests.requests || []) as unknown as ManagedRequest[]}
      offeringsError={offerings.success ? undefined : offerings.error}
      requestsError={requests.success ? undefined : requests.error}
    />
  );
}
