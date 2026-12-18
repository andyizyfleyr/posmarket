import { redirect } from 'next/navigation';
import ServiceOfferingForm from '@/components/services/ServiceOfferingForm';
import { requireServiceStoreId } from '@/lib/services/seller-workspace';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

/**
 * Création d'une prestation, sur sa propre page — pendant de `/inventory/new`
 * côté boutique. La garde de verticale et la permission sont vérifiées ici,
 * avant tout rendu : le formulaire n'est jamais servi à qui ne peut pas écrire.
 */
export default async function NewServicePage() {
  const storeId = await requireServiceStoreId();
  const { permissions } = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  if (!permissions.canManageProducts) redirect('/services');
  return <ServiceOfferingForm storeId={storeId} />;
}
