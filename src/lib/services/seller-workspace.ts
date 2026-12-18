import 'server-only';

import { redirect } from 'next/navigation';
import { sql } from 'drizzle-orm';

import { db } from '@/db';
import { resolveCurrentStoreId, resolveCurrentStoreVertical } from '@/lib/current-store';
import {
  listManagedServiceOfferingsAction,
  listStoreServiceRequestsAction,
  listServiceAgendaAction,
} from '@/app/actions/services';
import type {
  Appointment,
  ManagedOffering,
  ManagedRequest,
} from '@/components/services/ServicesManager';

export type ServiceWorkspace = {
  storeId: string;
  offerings: ManagedOffering[];
  requests: ManagedRequest[];
  agenda: Appointment[];
  offeringsError?: string;
  requestsError?: string;
  agendaError?: string;
  agendaHasMore: boolean;
};

/**
 * Boutique Services courante, ou redirection.
 *
 * Les écrans du catalogue et le formulaire dédié n'ont pas besoin des demandes
 * ni de l'agenda : cette garde évite de payer trois requêtes pour afficher un
 * formulaire. Une boutique Shop ou Resto repart vers son tableau de bord.
 */
export async function requireServiceStoreId(): Promise<string> {
  const [storeId, vertical] = await Promise.all([
    resolveCurrentStoreId(),
    resolveCurrentStoreVertical(),
  ]);

  if (!storeId || vertical !== 'service') redirect('/dashboard');
  return storeId;
}

/** Une prestation de la boutique courante, telle que l'écran d'édition la lit. */
export async function loadManagedOffering(storeId: string, id: string): Promise<ManagedOffering | null> {
  const result = await db.execute(sql`
    SELECT id, name, description, description_rich, included, excluded, duration_minutes,
           booking_mode, venue, price_type, price_xof, cancellation_policy, image_url,
           category_id, deposit_pct, active
    FROM service_offerings
    WHERE id = ${id} AND store_id = ${storeId}
    LIMIT 1`);
  const row = result.rows[0] as
    | (Omit<ManagedOffering, 'price_xof' | 'deposit_pct'> & { price_xof: string | number | null; deposit_pct: number | null })
    | undefined;
  if (!row) return null;
  return {
    ...row,
    price_xof: row.price_xof === null ? null : Number(row.price_xof),
    deposit_pct: row.deposit_pct === null ? null : Number(row.deposit_pct),
  };
}

/**
 * Charge l'espace prestataire de la boutique courante.
 *
 * Trois écrans (catalogue, demandes, agenda) partagent exactement les mêmes
 * données : elles sont demandées une fois ici plutôt que recopiées dans chaque
 * page. La garde de verticale est dedans — une boutique Shop ou Resto qui
 * ouvrirait `/services/demandes` repart vers son tableau de bord au lieu de
 * tomber sur un écran vide.
 */
export async function loadServiceWorkspace(): Promise<ServiceWorkspace> {
  const storeId = await requireServiceStoreId();

  const [offerings, requests, agenda] = await Promise.all([
    listManagedServiceOfferingsAction(storeId),
    listStoreServiceRequestsAction(storeId),
    listServiceAgendaAction(storeId),
  ]);

  return {
    storeId,
    offerings: (offerings.offerings || []) as unknown as ManagedOffering[],
    requests: (requests.requests || []) as unknown as ManagedRequest[],
    agenda: (agenda.appointments || []) as unknown as Appointment[],
    offeringsError: offerings.success ? undefined : offerings.error,
    requestsError: requests.success ? undefined : requests.error,
    agendaError: agenda.success ? undefined : agenda.error,
    agendaHasMore: agenda.hasMore || false,
  };
}
