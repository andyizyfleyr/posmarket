'use client';

import { useEffect } from 'react';
import { linkDeviceToPurchaseAction } from '@/app/actions/digital';

/**
 * Mémorise cet appareil comme acheteur du fichier.
 *
 * Beaucoup d'acheteurs paient sur un appareil et ouvrent le lien reçu par
 * e-mail sur un autre. Sans ce rattachement, la fiche produit du second
 * appareil continuerait de proposer « Acheter » à quelqu'un qui a déjà payé —
 * et ne le reconnaîtrait qu'approximativement, par l'adresse IP.
 *
 * Ouvrir un jeton valide prouve la possession de l'achat : c'est donc le bon
 * moment pour inscrire l'appareil. Le composant ne rend rien et n'échoue
 * jamais visiblement : au pire, l'acheteur garde son lien e-mail.
 */
export default function RememberDevice({ token }: { token: string }) {
  useEffect(() => {
    if (!token) return;
    let alive = true;
    linkDeviceToPurchaseAction(token)
      .then(() => {
        // Rien à afficher : le seul effet attendu est côté serveur.
        if (alive) return;
      })
      .catch(() => {
        // Sans conséquence pour l'acheteur.
      });
    return () => {
      alive = false;
    };
  }, [token]);

  return null;
}
