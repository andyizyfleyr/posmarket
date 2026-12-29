import { and, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import InventoryView from '@/views/InventoryView';
import NoStoreFound from '@/components/NoStoreFound';
import { fetchStoreData } from '@/app/actions/store';
import { db } from '@/db';
import { products } from '@/db/schema';
import { lightweightProductFields } from '@/db/lightweight-product';
import { resolveCurrentStoreId, resolveStorePermissions } from '@/lib/current-store';
import { toClientProduct } from '@/lib/product-image-url';
import { FULL_PERMISSIONS } from '@/utils/permissions';
import { normalizeOptions, normalizeVariants, sanitizeOptions, sanitizeVariants, sanitizeStringArray, sanitizeWholesaleTiers } from '@/utils/variants';
import type { BusinessVertical, Product, StaffPermissions, StaffRole } from '@/types';

export default async function ProductFormPage({ id, type }: { id?: string; type?: 'pos' | 'store' }) {
  const storeId = await resolveCurrentStoreId();
  if (!storeId) return <NoStoreFound />;
  const { permissions, role } = await resolveStorePermissions(storeId, FULL_PERMISSIONS);
  if (!permissions.canManageInventory) redirect('/inventory');

  const { store, subscription, productsTotal } = await fetchStoreData(storeId, undefined, { orders: false, customers: false, invoices: false, productsLimit: 1 });
  if (!store) return <NoStoreFound />;
  let product: Product | undefined;
  if (id) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
    // `digital_links` n'est pas dans le payload public : on l'ajoute ici, pour
    // le vendeur seul, afin qu'il retrouve ses liens en rouvrant la fiche.
    const [p] = await db
      .select({
        ...lightweightProductFields,
        digitalLinks: products.digitalLinks,
        digitalQuestions: products.digitalQuestions,
        digitalMaxActivations: products.digitalMaxActivations,
        digitalVariants: products.digitalVariants,
      })
      .from(products).where(and(eq(products.id, id), eq(products.storeId, storeId))).limit(1);
    if (!p) notFound();
    const options = normalizeOptions(p.options);
    product = toClientProduct({
      ...p, price: parseFloat(p.price ?? '') || 0,
      originalPrice: p.originalPrice ? parseFloat(p.originalPrice) : undefined,
      wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : undefined,
      options: sanitizeOptions(options), variants: options.length ? sanitizeVariants(normalizeVariants(p.variants, options)) : [],
      images: sanitizeStringArray(p.images), wholesaleTiers: sanitizeWholesaleTiers(p.wholesaleTiers),
      createdAt: p.createdAt?.toISOString(),
    }) as unknown as Product;
  }
  return <InventoryView key={`${storeId}:${id || type || 'new'}`} products={[]} permissions={permissions as unknown as StaffPermissions} userRole={role as StaffRole}
    currentStoreId={storeId} subscription={subscription || undefined} businessType={store.business_type as BusinessVertical | undefined}
    storeName={store.name} totalProducts={productsTotal} formPage={{ product, type }} />;
}
