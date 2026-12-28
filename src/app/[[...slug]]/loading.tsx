'use client';

import { usePathname } from 'next/navigation';
import HomePageSkeleton from '@/components/skeletons/HomePageSkeleton';
import StorePageSkeleton from '@/components/skeletons/StorePageSkeleton';

/**
 * Squelette de la place de marché.
 *
 * Le segment `[[...slug]]` sert deux écrans très différents : l'accueil (`/`) et
 * une vitrine de boutique (`/{boutique}`). On choisit donc le squelette d'après
 * le chemin — sinon une boutique s'ouvrait sur une page d'accueil fantôme, avec
 * bandeau, allées et boutiques partenaires qui disparaissaient ensuite.
 */
export default function Loading() {
  const pathname = usePathname();
  const isHome = !pathname || pathname === '/';

  return isHome ? <HomePageSkeleton /> : <StorePageSkeleton />;
}
