import ServicesManager from '@/components/services/ServicesManager';
import { loadServiceWorkspace } from '@/lib/services/seller-workspace';

export const dynamic = 'force-dynamic';

/** Demandes de prestations reçues : confirmer, refuser, terminer, signaler. */
export default async function ServiceRequestsPage() {
  const workspace = await loadServiceWorkspace();
  return <ServicesManager section="demandes" {...workspace} />;
}
