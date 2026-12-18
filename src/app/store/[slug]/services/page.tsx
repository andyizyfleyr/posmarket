import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { listPublicServiceOfferingsAction } from '@/app/actions/services';
import ServiceCatalog, { type PublicOffering, type PublicStore } from '@/components/services/ServiceCatalog';

export const dynamic = 'force-dynamic';

type StoreRow = {
  id: string;
  name: string;
  description: string | null;
  logo: string | null;
  settings_logo: string | null;
  views: number;
  verified_at: string | null;
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await db.execute(sql`
    SELECT name, description FROM stores
    WHERE slug=${slug} AND business_type='service' AND status='APPROVED' LIMIT 1`);
  const store = result.rows[0] as { name: string; description: string | null } | undefined;
  if (!store) return { title: 'Boutique introuvable', robots: { index: false } };
  return {
    title: `${store.name} — Prestations et rendez-vous`,
    description: store.description?.slice(0, 155) || `Découvrez les prestations de ${store.name} sur PosMarket.`,
    alternates: { canonical: `/store/${slug}` },
  };
}

export default async function ServiceCatalogPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Même boutique publique que les autres types : on réutilise la fiche de la
  // boutique, seuls les éléments affichés changent (prestations au lieu de produits).
  const result = await db.execute(sql`
    SELECT id, name, description, logo, settings->>'logo' AS settings_logo, views, verified_at::text AS verified_at
    FROM stores
    WHERE slug=${slug} AND business_type='service' AND status='APPROVED'
    LIMIT 1`);
  const row = result.rows[0] as StoreRow | undefined;
  if (!row) notFound();
  const data = await listPublicServiceOfferingsAction(row.id);
  const store: PublicStore = {
    name: row.name,
    description: row.description,
    logo: row.settings_logo || row.logo,
    verified: Boolean(row.verified_at),
    views: Number(row.views) || 0,
  };
  return (
    <ServiceCatalog
      store={store}
      offerings={(data.offerings || []) as unknown as PublicOffering[]}
      error={data.success ? undefined : data.error}
    />
  );
}
