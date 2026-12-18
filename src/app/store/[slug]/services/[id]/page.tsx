import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { serializeJsonLd } from '@/lib/json-ld';
import { listServiceReviewsAction } from '@/app/actions/service-reviews';
import ServiceDetail from '@/components/services/ServiceDetail';
import type { PublicOffering, PublicStore, ServiceReviewItem } from '@/components/services/ServiceCatalog';
import { storeProfileFields } from '@/lib/store-profile';

export const dynamic = 'force-dynamic';

type OfferingRow = {
  id: string;
  name: string;
  description: string;
  description_rich: string | null;
  included: string;
  excluded: string;
  duration_minutes: number;
  venue: PublicOffering['venue'];
  price_type: PublicOffering['price_type'];
  price_xof: number | null;
  cancellation_policy: string;
  terms_version: string;
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string; id: string }> }): Promise<Metadata> {
  const { slug, id } = await params;
  const result = await db.execute(sql`
    SELECT o.name, o.description, s.name AS store_name
    FROM service_offerings o JOIN stores s ON s.id = o.store_id
    WHERE o.id=${id} AND s.slug=${slug} AND s.business_type='service' AND s.status='APPROVED' AND o.active
    LIMIT 1`);
  const row = result.rows[0] as { name: string; description: string; store_name: string } | undefined;
  if (!row) return { title: 'Prestation introuvable', robots: { index: false } };
  return {
    title: `${row.name} — ${row.store_name}`,
    description: row.description.slice(0, 155),
    alternates: { canonical: `/store/${slug}/services/${id}` },
  };
}

export default async function ServiceDetailPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const result = await db.execute(sql`
    SELECT s.id AS store_id, s.name AS store_name, s.description AS store_description, s.logo AS store_logo,
           s.address AS store_address, s.views AS store_views, s.verified_at::text AS verified_at,
           s.settings->>'logo' AS settings_logo,
           s.settings->>'description' AS settings_description,
           s.settings->>'country' AS settings_country,
           o.id, o.name, o.description, o.description_rich, o.included, o.excluded, o.duration_minutes,
           o.venue, o.price_type, o.price_xof, o.cancellation_policy, o.booking_mode,
           md5(jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)::text) AS terms_version
    FROM service_offerings o JOIN stores s ON s.id = o.store_id
    WHERE o.id=${id} AND s.slug=${slug} AND s.business_type='service' AND s.status='APPROVED' AND o.active
    LIMIT 1`);
  const row = result.rows[0] as (OfferingRow & {
    store_id: string;
    store_name: string;
    store_description: string | null;
    store_logo: string | null;
    store_address: string | null;
    store_views: number;
    verified_at: string | null;
    settings_logo: string | null;
    settings_description: string | null;
    settings_country: string | null;
  }) | undefined;
  if (!row) notFound();

  const [others, reviews] = await Promise.all([
    db.execute(sql`
      SELECT o.id, o.name, o.description, o.description_rich, o.included, o.excluded, o.duration_minutes,
        o.booking_mode, o.venue, o.price_type, o.price_xof, o.cancellation_policy,
        md5(jsonb_build_object('name',o.name,'description',o.description,'included',o.included,'excluded',o.excluded,'durationMinutes',o.duration_minutes,'bookingMode',o.booking_mode,'venue',o.venue,'priceType',o.price_type,'priceXof',o.price_xof,'cancellationPolicy',o.cancellation_policy)::text) AS terms_version
      FROM service_offerings o
      WHERE o.store_id=${row.store_id} AND o.active AND o.id <> ${row.id}
      ORDER BY o.created_at DESC LIMIT 6`),
    listServiceReviewsAction(row.store_id),
  ]);

  const profile = storeProfileFields(
    { description: row.settings_description, country: row.settings_country },
    { description: row.store_description, address: row.store_address },
  );
  const store: PublicStore = {
    id: row.store_id,
    slug,
    name: row.store_name,
    description: profile.description,
    country: profile.country,
    logo: row.settings_logo || row.store_logo,
    verified: Boolean(row.verified_at),
    views: Number(row.store_views) || 0,
  };
  const offering: PublicOffering = {
    id: row.id,
    name: row.name,
    description: row.description,
    description_rich: row.description_rich,
    included: row.included,
    excluded: row.excluded,
    duration_minutes: row.duration_minutes,
    venue: row.venue,
    price_type: row.price_type,
    price_xof: row.price_xof,
    cancellation_policy: row.cancellation_policy,
    terms_version: row.terms_version,
  };

  // Le balisage Service/Offer est celui d'une page produit, appliqué à une prestation.
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://posmarket-eight.vercel.app';
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${site}/` },
        { '@type': 'ListItem', position: 2, name: row.store_name, item: `${site}/store/${slug}/services` },
        { '@type': 'ListItem', position: 3, name: row.name },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: row.name,
      description: row.description,
      serviceType: row.name,
      areaServed: profile.country || 'BJ',
      provider: { '@type': 'Organization', name: row.store_name, url: `${site}/store/${slug}/services` },
      ...(row.price_type !== 'quote' && row.price_xof
        ? {
            offers: {
              '@type': 'Offer',
              priceCurrency: 'XOF',
              price: row.price_xof,
              url: `${site}/store/${slug}/services/${row.id}`,
            },
          }
        : {}),
      ...(reviews.average !== null
        ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: reviews.average, reviewCount: reviews.count } }
        : {}),
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <ServiceDetail
        store={store}
        offering={offering}
        others={(others.rows || []) as unknown as PublicOffering[]}
        reviews={{ average: reviews.average, count: reviews.count, items: (reviews.reviews || []) as unknown as ServiceReviewItem[] }}
      />
    </>
  );
}
