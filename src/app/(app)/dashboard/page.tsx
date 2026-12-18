import DashboardView from '@/views/DashboardView';
import ServiceDashboardView from '@/views/ServiceDashboardView';
import { fetchStoreData } from '@/app/actions/store';
import { loadOrdersForStore } from '@/lib/load-store-data';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { getAccountAccess, getSessionUser } from '@/lib/request-cache';
import NoStoreFound from '@/components/NoStoreFound';
import { Product, Order, StaffRole, StaffPermissions } from '@/types';
import { resolveCurrentStoreId, resolveCurrentStoreVertical, resolveStorePermissions } from '@/lib/current-store';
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
import { toClientOrders, toClientProducts } from '@/lib/product-image-url';

export default async function DashboardPage() {
  // La boutique courante est dédupliquée par requête : le layout a déjà
  // chargé le profil et les boutiques, cette résolution ne requête plus la base.
  const storeId = await resolveCurrentStoreId();
  // Même requête, même cache : ces appels ne repaieront pas la base.
  const user = await getSessionUser();
  const access = user ? await getAccountAccess(user.id) : null;

  if (!storeId) return <NoStoreFound />;

  // Une boutique Services n'a ni panier, ni stock, ni panier moyen : elle a des
  // demandes et des rendez-vous. Le tableau de bord Shop / Resto ci-dessous
  // reste inchangé, cet écran ne s'affiche que pour `business_type = service`.
  if ((await resolveCurrentStoreVertical()) === 'service') {
    const [serviceData, offerings, requests, agenda] = await Promise.all([
      fetchStoreData(storeId, undefined, { orders: false, customers: false, invoices: false, productStats: false }),
      listManagedServiceOfferingsAction(storeId),
      listStoreServiceRequestsAction(storeId),
      listServiceAgendaAction(storeId),
    ]);
    const serviceStore = serviceData.store as
      | { name?: string | null; slug?: string | null; views?: number | null }
      | null
      | undefined;
    return (
      <ServiceDashboardView
        storeName={serviceStore?.name || undefined}
        storeSlug={serviceStore?.slug || undefined}
        storeViews={serviceStore?.views || 0}
        offerings={(offerings.offerings || []) as unknown as ManagedOffering[]}
        requests={(requests.requests || []) as unknown as ManagedRequest[]}
        agenda={(agenda.appointments || []) as unknown as Appointment[]}
      />
    );
  }
  
  const [orders, storeData] = await Promise.all([
    loadOrdersForStore(storeId, null),
    fetchStoreData(storeId, undefined, { orders: false, customers: false, invoices: false })
  ]);
  const { products, store } = storeData;
  const { permissions, role } = await resolveStorePermissions(storeId, FULL_PERMISSIONS);

  // Les images base64 ne doivent jamais entrer dans le payload RSC : 141
  // produits représentaient 16,6 Mo de HTML. Les URLs servent les images à la
  // demande, et seules les vignettes réellement rendues sont téléchargées.
  const clientProducts = toClientProducts(products as unknown as Product[]);
  const clientOrders = toClientOrders(orders as unknown as Order[]);

  return (
    <DashboardView 
      products={clientProducts} 
      orders={clientOrders} 
      store={store ? (store as { id: string; name?: string; business_type?: 'shopping' | 'food'; views?: number; [key: string]: unknown }) : undefined}
      userName={store?.name || user?.email?.split('@')[0]}
      userAvatarUrl={access?.profile?.avatarUrl || user?.avatarUrl || undefined}
      userRole={role as unknown as StaffRole}
      permissions={permissions as unknown as StaffPermissions}
    />
  );
}
