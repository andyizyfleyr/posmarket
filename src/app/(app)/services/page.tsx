import ServicesManager from '@/components/services/ServicesManager';
import { loadServiceWorkspace } from '@/lib/services/seller-workspace';

export const dynamic = 'force-dynamic';

/**
 * Catalogue des prestations d'une boutique Services.
 *
 * L'espace prestataire est découpé en trois écrans (`/services`,
 * `/services/demandes`, `/services/agenda`) pour que la navigation vendeur ne
 * parle que de prestations : plus de « Stocks » ni de « Ventes » à gérer.
 * La garde de verticale vit dans `loadServiceWorkspace` : une boutique Shop ou
 * Resto repart vers son propre tableau de bord, inchangé.
 */
export default async function ServicesPage() {
  const workspace = await loadServiceWorkspace();
  return <ServicesManager section="catalogue" {...workspace} />;
}
