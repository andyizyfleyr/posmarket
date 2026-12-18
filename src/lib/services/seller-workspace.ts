import 'server-only';

import { redirect } from 'next/navigation';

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
 * Charge l'espace prestataire de la boutique courante.
 *
 * Trois écrans (catalogue, demandes, agenda) partagent exactement les mêmes
 * données : elles sont demandées une fois ici plutôt que recopiées dans chaque
 * page. La garde de verticale est dedans — une boutique Shop ou Resto qui
 * ouvrirait `/services/demandes` repart vers son tableau de bord au lieu de
 * tomber sur un écran vide.
 */
export async function loadServiceWorkspace(): Promise<ServiceWorkspace> {
  const [storeId, vertical] = await Promise.all([
    resolveCurrentStoreId(),
    resolveCurrentStoreVertical(),
  ]);

  if (!storeId || vertical !== 'service') redirect('/dashboard');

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
