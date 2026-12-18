import type { Metadata } from 'next';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { serializeJsonLd } from '@/lib/json-ld';
import ServicesDirectory, {
  type DirectoryFilters,
  type DirectoryOffering,
} from '@/components/services/ServicesDirectory';

export const dynamic = 'force-dynamic';

/** Bornes appliquées aux filtres lus dans l'URL, avant toute requête. */
const priceBounds = new Set(['5000', '15000', '50000']);
const durationBounds = new Set(['30', '60', '120']);
const ratingBounds = new Set(['3', '4']);

function normalize(raw: Record<string, string | string[] | undefined>): DirectoryFilters {
  const pick = (key: string, max: number) => {
    const value = raw[key];
    const single = Array.isArray(value) ? value[0] : value;
    return (single || '').trim().slice(0, max);
  };
  const prix = pick('prix', 10);
  const duree = pick('duree', 10);
  const note = pick('note', 10);
  return {
    q: pick('q', 80),
    lieu: pick('lieu', 80),
    prix: priceBounds.has(prix) ? prix : '',
    duree: durationBounds.has(duree) ? duree : '',
    note: ratingBounds.has(note) ? note : '',
    categorie: pick('categorie', 60),
  };
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const filters = normalize(await searchParams);
  const filtered = Boolean(filters.q || filters.lieu || filters.prix || filters.duree || filters.note || filters.categorie);
  return {
    title: 'Prestations — annuaire des prestataires PosMarket',
    description:
      'Trouvez une prestation près de chez vous : recherche par lieu, budget, durée et note, puis demande de rendez-vous directement au prestataire.',
    alternates: { canonical: '/prestations' },
    // Une combinaison de filtres n'a pas à être indexée : seule la page nue l'est.
    robots: filtered ? { index: false, follow: true } : { index: true, follow: true },
  };
}

export default async function ServicesDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = normalize(await searchParams);
  const price = Number(filters.prix) || 0;
  const duration = Number(filters.duree) || 0;
  const minRating = Number(filters.note) || 0;
  const withRating = minRating > 0;

  // `rating` n'est publié qu'à partir de trois avis, comme sur la fiche d'une
  // prestation : un avis unique ne doit pas devenir une note commerciale.
  const result = await db.execute(sql`
    SELECT o.id, o.name, o.price_type, o.price_xof, o.duration_minutes, o.venue, o.image_url, o.deposit_pct,
      s.slug AS store_slug, s.name AS store_name, (s.verified_at IS NOT NULL) AS store_verified,
      nullif(btrim(coalesce(s.settings->>'country', s.address, '')), '') AS place,
      c.slug AS category_slug, c.name AS category_name,
      CASE WHEN count(r.rating) >= 3 THEN round(avg(r.rating)::numeric, 1)::float8 END AS rating,
      count(r.rating)::int AS review_count
    FROM service_offerings o
    JOIN stores s ON s.id = o.store_id
    LEFT JOIN product_categories c ON c.id = o.category_id
    LEFT JOIN service_requests req ON req.service_id = o.id
    LEFT JOIN service_reviews r ON r.request_id = req.id
    WHERE o.active = true AND s.business_type = 'service' AND s.status = 'APPROVED'
      AND (${filters.q} = '' OR o.name ILIKE '%' || ${filters.q} || '%' OR o.description ILIKE '%' || ${filters.q} || '%')
      AND (
        ${filters.lieu} = ''
        OR coalesce(s.address, '') ILIKE '%' || ${filters.lieu} || '%'
        OR coalesce(s.settings->>'country', '') ILIKE '%' || ${filters.lieu} || '%'
      )
      AND (${price} = 0 OR (o.price_xof IS NOT NULL AND o.price_xof <= ${price}))
      AND (${duration} = 0 OR o.duration_minutes <= ${duration})
      AND (${filters.categorie} = '' OR c.slug = ${filters.categorie})
    GROUP BY o.id, s.slug, s.name, s.verified_at, s.address, s.settings, c.slug, c.name
    HAVING (${withRating} = false OR (count(r.rating) >= 3 AND avg(r.rating) >= ${minRating}))
    ORDER BY rating DESC NULLS LAST, o.created_at DESC
    LIMIT 60`);

  const offerings = result.rows as unknown as DirectoryOffering[];

  // Les catégories proposées sont celles réellement utilisées par une
  // prestation publiée : un filtre qui ne renvoie jamais rien n'aide personne.
  const categoryRows = await db.execute(sql`
    SELECT DISTINCT c.slug, c.name, c.position
    FROM product_categories c
    JOIN service_offerings o ON o.category_id = c.id AND o.active
    JOIN stores s ON s.id = o.store_id AND s.business_type = 'service' AND s.status = 'APPROVED'
    WHERE c.is_active = true
    ORDER BY c.position, c.name
    LIMIT 24`).catch(() => ({ rows: [] as unknown[] }));
  const categories = (categoryRows.rows as { slug: string; name: string }[]).map((row) => ({
    slug: row.slug,
    name: row.name,
  }));

  const totalRow = await db.execute(sql`
    SELECT count(*)::int AS total FROM service_offerings o JOIN stores s ON s.id = o.store_id
    WHERE o.active = true AND s.business_type = 'service' AND s.status = 'APPROVED'`).catch(() => ({ rows: [] as unknown[] }));
  const total = Number((totalRow.rows[0] as { total?: number } | undefined)?.total) || offerings.length;

  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://posmarket-eight.vercel.app';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Prestations PosMarket',
    numberOfItems: offerings.length,
    itemListElement: offerings.slice(0, 20).map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: `${site}/store/${item.store_slug}/services/${item.id}`,
      name: item.name,
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <ServicesDirectory offerings={offerings} filters={filters} categories={categories} total={total} />
    </>
  );
}
