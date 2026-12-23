import { permanentRedirect } from 'next/navigation';

/**
 * `/store` sans nom de boutique.
 *
 * Ce chemin n'a jamais été une page : il n'existait que comme préfixe des
 * adresses de boutique (`/store/{slug}`), désormais remplacées par la racine
 * du domaine. Sans cette route, `/store` — encore présent dans quelques liens
 * et favoris — répondait par la page 404. Il renvoie maintenant vers le
 * répertoire des boutiques, à la même place.
 */
export default function StoreIndexPage() {
  permanentRedirect('/boutiques');
}
