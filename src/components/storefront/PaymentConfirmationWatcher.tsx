'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { refreshTrackingPaymentAction } from '@/app/actions/storePayments';

/**
 * Suit un paiement mobile money depuis la page publique de suivi.
 *
 * Pourquoi ici : le paiement se valide sur le téléphone de l'acheteur, dans
 * une autre application. Quand le webhook du fournisseur n'arrive pas — URL
 * non déclarée chez lui, panne réseau, redéploiement au mauvais moment — la
 * commande restait « en attente » alors que l'argent était déjà encaissé, et
 * l'acheteur relisait « Payer maintenant » après avoir payé. C'est le pire
 * message qu'on puisse lui envoyer.
 *
 * Le composant redemande donc l'état réel au serveur (qui interroge SasPay),
 * sans que l'acheteur ait à recharger la page. Dès que la réponse est `PAID`,
 * il rafraîchit la page : le titre, le total et les fichiers changent ensemble.
 *
 * Il ne s'arrête jamais sur une erreur réseau : un guichet lent ou une
 * connexion qui hoquette ne doivent pas transformer l'attente en échec.
 *
 * Après douze minutes, il rend la main : une vérification toutes les cinq
 * secondes pendant une heure épuiserait la batterie pour rien. Le bouton
 * « Vérifier » reste disponible, et un rechargement relance la boucle.
 */
const POLL_MS = 5_000;
const GIVE_UP_MS = 12 * 60_000;

export default function PaymentConfirmationWatcher({
  orderId,
  trackingToken,
}: {
  orderId: string;
  trackingToken: string;
}) {
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [paused, setPaused] = useState(false);
  const stopped = useRef(false);
  const startedAt = useRef(0);

  const check = useCallback(
    async (manual = false) => {
      if (paid) return;
      if (manual) {
        setChecking(true);
        stopped.current = false;
        startedAt.current = Date.now();
        setPaused(false);
      } else if (stopped.current) {
        return;
      }

      try {
        const result = await refreshTrackingPaymentAction(orderId, trackingToken);
        if (String(result.status || '').toUpperCase() === 'PAID') {
          stopped.current = true;
          setPaid(true);
          router.refresh();
          return;
        }
        /*
         * « Paiement en attente de confirmation » : on continue. Toute autre
         * réponse (« aucun paiement en attente », « commande introuvable ») dit
         * qu'il n'y a plus rien à vérifier — insister ne changerait rien.
         */
        if (!result.success && !/en attente de confirmation/i.test(result.error || '')) {
          stopped.current = true;
        }
      } catch {
        // Réseau capricieux : la boucle suivante réessaiera.
      } finally {
        setChecking(false);
      }
    },
    [orderId, trackingToken, router, paid],
  );

  useEffect(() => {
    if (!orderId || !trackingToken) return;
    stopped.current = false;
    startedAt.current = Date.now();
    // Premier essai rapide : souvent le paiement vient d'aboutir.
    const first = setTimeout(() => void check(), 800);
    const timer = setInterval(() => {
      if (stopped.current) return;
      if (Date.now() - startedAt.current > GIVE_UP_MS) {
        stopped.current = true;
        setPaused(true);
        return;
      }
      void check();
    }, POLL_MS);
    return () => {
      stopped.current = true;
      clearTimeout(first);
      clearInterval(timer);
    };
    // `check` change d'identité à chaque rendu : le monter relancerait la boucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, trackingToken]);

  return (
    <div
      className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#f8f7ff] px-3 py-2"
      role="status"
      aria-live="polite"
    >
      <p className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold leading-4 text-[#4b3b8f]">
        {paid ? (
          <CheckCircle2 size={13} className="shrink-0 text-emerald-600" aria-hidden="true" />
        ) : (
          <Loader2 size={13} className="shrink-0 animate-spin spinner-always" aria-hidden="true" />
        )}
        <span className="truncate">
          {paid
            ? 'Paiement confirmé'
            : paused
              ? 'Vérification en pause'
              : 'Vérification du paiement en cours…'}
        </span>
      </p>
      <button
        type="button"
        onClick={() => void check(true)}
        disabled={checking || paid}
        className="shrink-0 text-[11px] font-semibold text-[#4b3b8f] underline decoration-[#c9c2ea] underline-offset-2 disabled:opacity-50"
      >
        {checking ? 'Vérification…' : 'Vérifier'}
      </button>
    </div>
  );
}
