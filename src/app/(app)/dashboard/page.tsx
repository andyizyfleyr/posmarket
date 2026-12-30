import DashboardView from '@/views/DashboardView';
import { fetchStoreData } from '@/app/actions/store';
import { loadOrdersForStore } from '@/lib/load-store-data';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { getAccountAccess, getSessionUser } from '@/lib/request-cache';
import NoStoreFound from '@/components/NoStoreFound';
import { Product, Order, StaffRole, StaffPermissions } from '@/types';
import { resolveCurrentStoreId, resolveStorePermissions } from '@/lib/current-store';
import { toClientOrders, toClientProducts } from '@/lib/product-image-url';
import { digitalDeliveryAlerts } from '@/lib/digital-delivery';
import { loadTrafficByCountry } from '@/lib/traffic';

export default async function DashboardPage() {
  // La boutique courante est dédupliquée par requête : le layout a déjà
  // chargé le profil et les boutiques, cette résolution ne requête plus la base.
  const storeId = await resolveCurrentStoreId();
  // Même requête, même cache : ces appels ne repaieront pas la base.
  const user = await getSessionUser();
  const access = user ? await getAccountAccess(user.id) : null;

  if (!storeId) return <NoStoreFound />;

  const [orders, storeData, trafficByCountry] = await Promise.all([
    loadOrdersForStore(storeId, null),
    fetchStoreData(storeId, undefined, { orders: false, customers: false, invoices: false }),
    /*
     * Trafic par pays : agrégé en base, une ligne par jour et par pays. La
     * période affichée (90 j par défaut) est choisie dans le navigateur, on
     * charge donc un an pour qu'elle puisse s'allonger sans nouvelle requête.
     */
    loadTrafficByCountry(storeId).catch(() => []),
  ]);
  const { products, store } = storeData;
  const { permissions, role } = await resolveStorePermissions(storeId, FULL_PERMISSIONS);

  /*
   * « À traiter maintenant » est calculé ici, pas dans la vue : c'est un état
   * absolu (une livraison cassée ne dépend pas de la période affichée), et il
   * demande des requêtes agrégées que le navigateur ne peut pas faire sur des
   * données déjà tronquées.
   *
   * Le diagnostic de cohérence (`db:audit:digital`) a quitté le tableau de
   * bord : une carte permanente à zéro ne servait à personne. Il reste
   * disponible en ligne de commande et sur `/sante-numerique`.
   */
  const digitalAlerts = store?.business_type === 'digital'
    ? await digitalDeliveryAlerts(storeId).catch(() => null)
    : null;

  // Les images base64 ne doivent jamais entrer dans le payload RSC : 141
  // produits représentaient 16,6 Mo de HTML. Les URLs servent les images à la
  // demande, et seules les vignettes réellement rendues sont téléchargées.
  const clientProducts = toClientProducts(products as unknown as Product[]);
  const clientOrders = toClientOrders(orders as unknown as Order[]);

  return (
    <DashboardView 
      products={clientProducts} 
      orders={clientOrders} 
      store={store ? (store as { id: string; name?: string; business_type?: 'shopping' | 'food' | 'digital'; views?: number; [key: string]: unknown }) : undefined}
      userName={store?.name || user?.email?.split('@')[0]}
      userAvatarUrl={access?.profile?.avatarUrl || user?.avatarUrl || undefined}
      userRole={role as unknown as StaffRole}
      permissions={permissions as unknown as StaffPermissions}
      digitalAlerts={digitalAlerts}
      trafficByCountry={trafficByCountry}
    />
  );
}
