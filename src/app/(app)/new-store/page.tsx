import type { Metadata } from 'next';
import NoStoreFound from '@/components/NoStoreFound';

/* Titre court : l'onglet affichait jusqu'ici le slogan complet, faute de métadonnée. */
export const metadata: Metadata = {
  title: 'Créer une boutique',
};

export default function NewStorePage() {
  return <NoStoreFound />;
}
