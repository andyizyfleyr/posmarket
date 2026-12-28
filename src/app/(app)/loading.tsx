import { AppPageSkeleton } from '@/components/skeletons/VendorSkeletons';

/**
 * Squelette par défaut de l'espace vendeur.
 *
 * Il ne sert qu'aux pages sans `loading.tsx` dédié (réglages, abonnement,
 * création de boutique). Auparavant, elles recevaient le tableau de bord :
 * quatre cartes de statistiques fantômes s'affichaient avant un formulaire.
 * `/pos`, `/inventory`, `/orders`, `/customers` et `/dashboard` ont le leur,
 * calqué sur leur vraie mise en page.
 */
export default function Loading() {
  return <AppPageSkeleton />;
}
