import { notFound } from 'next/navigation';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { listPublicServiceOfferingsAction } from '@/app/actions/services';
import ServiceCatalog, { type PublicOffering } from '@/components/services/ServiceCatalog';

export const dynamic = 'force-dynamic';
export default async function ServiceCatalogPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await db.execute(sql`SELECT id, name FROM stores WHERE slug=${slug} AND business_type='service' AND status='APPROVED' LIMIT 1`);
  const store = result.rows[0] as { id: string; name: string } | undefined;
  if (!store) notFound();
  const data = await listPublicServiceOfferingsAction(store.id);
  return <ServiceCatalog storeName={store.name} offerings={(data.offerings || []) as unknown as PublicOffering[]} error={data.success ? undefined : data.error} />;
}
