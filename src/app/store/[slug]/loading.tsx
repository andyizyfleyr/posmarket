import StorePageSkeleton from '@/components/skeletons/StorePageSkeleton';

/**
 * Ancienne adresse des boutiques (`/store/{slug}`) : même vitrine, donc même
 * squelette que `/{boutique}`.
 */
export default function Loading() {
  return <StorePageSkeleton />;
}
