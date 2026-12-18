import ServicesManager from '@/components/services/ServicesManager';
import { loadServiceWorkspace } from '@/lib/services/seller-workspace';

export const dynamic = 'force-dynamic';

/** Agenda des rendez-vous confirmés à venir. */
export default async function ServiceAgendaPage() {
  const workspace = await loadServiceWorkspace();
  return <ServicesManager section="agenda" {...workspace} />;
}
