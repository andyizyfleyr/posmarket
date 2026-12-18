import ServicesManager from '@/components/services/ServicesManager';
import { loadServiceWorkspace } from '@/lib/services/seller-workspace';

export const dynamic = 'force-dynamic';

/** Horaires d'ouverture et absences : la source des créneaux de la vitrine. */
export default async function ServiceAvailabilityPage() {
  const workspace = await loadServiceWorkspace();
  return <ServicesManager section="disponibilites" {...workspace} />;
}
