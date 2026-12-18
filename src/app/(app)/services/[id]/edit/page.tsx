import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import ServiceOfferingForm from '@/components/services/ServiceOfferingForm';
import { loadManagedOffering, requireServiceStoreId } from '@/lib/services/seller-workspace';
import { resolveStorePermissions } from '@/lib/current-store';
import { FULL_PERMISSIONS } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

/**
 * Édition d'une prestation, à son adresse propre — pendant de
 * `/inventory/<id>/edit` côté boutique. L'identifiant est validé avant la
 * requête, et une prestation d'une autre boutique est un 404, pas un refus
 * silencieux.
 */
export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();

  const storeId = await requireServiceStoreId();
  const { permissions } = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  if (!permissions.canManageProducts) redirect('/services');

  const offering = await loadManagedOffering(storeId, id);
  if (!offering) notFound();

  return <ServiceOfferingForm storeId={storeId} offering={offering} />;
}
