import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { listPublicServiceOfferingsAction } from '@/app/actions/services';
import { listServiceReviewsAction } from '@/app/actions/service-reviews';
import ServiceCatalog, { type PublicOffering, type PublicStore, type ServiceReviewItem } from '@/components/services/ServiceCatalog';
import { storeProfileFields } from '@/lib/store-profile';

export const dynamic = 'force-dynamic';

type StoreRow = {
  id: string;
  name: string;
  description: string | null;
  settings_description: string | null;
  settings_country: string | null;
  address: string | null;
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
    alternates: { canonical: `/store/${slug}/services` },
  };
}

export default async function ServiceCatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const rawCategory = Array.isArray(query.categorie) ? query.categorie[0] : query.categorie;
  const activeCategory = (rawCategory || '').trim().slice(0, 60);
  // Même boutique publique que les autres types : on réutilise la fiche de la
  // boutique, seuls les éléments affichés changent (prestations au lieu de produits).
  const result = await db.execute(sql`
    SELECT id, name, description, logo, address, views, verified_at::text AS verified_at,
           settings->>'logo' AS settings_logo,
           settings->>'description' AS settings_description,
           settings->>'country' AS settings_country
    FROM stores
    WHERE slug=${slug} AND business_type='service' AND status='APPROVED'
    LIMIT 1`);
  const row = result.rows[0] as StoreRow | undefined;
  if (!row) notFound();
  const [data, reviews, categoryRows] = await Promise.all([
    listPublicServiceOfferingsAction(row.id),
    listServiceReviewsAction(row.id),
    // Les catégories sont celles de l'arbre global, filtrées sur celles que la
    // boutique emploie réellement : pas de puce qui ouvre une liste vide.
    db.execute(sql`
      SELECT DISTINCT c.id, c.slug, c.name, c.position
      FROM product_categories c
      JOIN service_offerings o ON o.category_id = c.id AND o.store_id = ${row.id} AND o.active
      WHERE c.is_active = true
      ORDER BY c.position, c.name LIMIT 24`).catch(() => ({ rows: [] as unknown[] })),
  ]);
  const categoryList = categoryRows.rows as { id: string; slug: string; name: string }[];
  const categories = categoryList.map((category) => ({ slug: category.slug, name: category.name }));
  const allOfferings = (data.offerings || []) as unknown as PublicOffering[];
  // Le filtre est appliqué ici, sur la liste déjà autorisée par l'action
  // serveur : aucune prestation hors boutique ne peut apparaître par ce chemin.
  const selectedCategoryId = categoryList.find((category) => category.slug === activeCategory)?.id;
  const offerings = selectedCategoryId
    ? allOfferings.filter((offering) => offering.category_id === selectedCategoryId)
    : allOfferings;
  // Mêmes champs de profil que la boutique publique (description et pays
  // enregistrés priment sur les anciennes colonnes).
  const profile = storeProfileFields(
    { description: row.settings_description, country: row.settings_country },
    { description: row.description, address: row.address },
  );
  const store: PublicStore = {
    id: row.id,
    slug,
    name: row.name,
    description: profile.description,
    country: profile.country,
    logo: row.settings_logo || row.logo,
    verified: Boolean(row.verified_at),
    views: Number(row.views) || 0,
  };
  return (
    <ServiceCatalog
      store={store}
      offerings={offerings}
      error={data.success ? undefined : data.error}
      categories={categories}
      activeCategory={activeCategory}
      reviews={{
        average: reviews.average,
        count: reviews.count,
        items: (reviews.reviews || []) as unknown as ServiceReviewItem[],
      }}
    />
  );
}
