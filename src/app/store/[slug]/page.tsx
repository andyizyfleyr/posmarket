import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { isReservedRootSegment, storeUrl } from '@/lib/store-url';
import {
  buildStoreMetadata,
  StorePageRoute,
} from '@/views/storefront/StorePageRoute';

export const revalidate = 3600;
export const dynamicParams = true;

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ cat?: string }> };

/**
 * Ancienne adresse des boutiques : `/store/{slug}`.
 *
 * Les boutiques sont désormais servies à la racine (`/{slug}`). Cette route
 * n'existe plus que pour deux cas :
 * 1. rediriger en 308 (permanent, donc bénéfique pour le référencement) les
 *    anciens liens, e-mails et favoris vers la nouvelle adresse ;
 * 2. servir les slugs **réservés** (`/store/login`, `/store/product`…), qui ne
 *    peuvent pas vivre à la racine car une route applicative occupe déjà le
 *    segment. `storeUrl()` renvoie justement cette adresse pour eux, donc
 *    l'interface et le plan du site restent cohérents.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  if (!isReservedRootSegment(slug)) {
    // Page de redirection : rien à indexer.
    return { robots: { index: false, follow: true } };
  }
  return buildStoreMetadata(slug);
}

export default async function LegacyStorePage({ params, searchParams }: Props) {
  const { slug } = await params;

  if (!isReservedRootSegment(slug)) {
    const { cat } = await searchParams;
    const query = cat && cat !== 'all' ? `?cat=${encodeURIComponent(cat)}` : '';
    permanentRedirect(`${storeUrl(slug)}${query}`);
  }

  const { cat } = await searchParams;
  return <StorePageRoute slug={slug} cat={cat} />;
}
