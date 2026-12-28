'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Home, RotateCcw } from 'lucide-react';

/**
 * Filet de sécurité de l'espace vendeur (boutique, inventaire, commandes…).
 *
 * Un rendu serveur échoué arrive ici sous la forme « Minified React error
 * #441 » : le message est volontairement vide en production, seul le `digest`
 * (journalisé côté serveur) permet de retrouver la cause. Le cas réel le plus
 * fréquent est une lecture en échec au moment du rendu — une coupure passagère
 * de la base suffit, et un simple réessai suffit aussi.
 *
 * D'où le comportement : un réessai automatique unique, puis seulement, si
 * l'échec persiste, un écran explicite avec le bouton « Réessayer ».
 */
export default function SellerSpaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [retrying, setRetrying] = useState(false);
  // Un seul réessai automatique : sans ce garde-fou, une erreur durable
  // produirait une boucle de rechargement invisible.
  const autoTried = useRef(false);

  useEffect(() => {
    console.error('[espace vendeur] rendu en échec', error, error?.digest);
  }, [error]);

  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    // Réessai silencieux : pas de setState ici, l'écran n'a pas à clignoter.
    const timer = window.setTimeout(() => {
      try {
        reset();
      } catch {
        /* le bouton manuel reste disponible */
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [reset]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-[#eef0f2] bg-white p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f5f5]">
          <AlertCircle size={22} className="text-[#2e3236]" />
        </div>

        <h1 className="mt-4 text-base font-semibold tracking-tight text-[#2b2f33]">
          Cet écran n’a pas pu s’afficher
        </h1>
        <p className="mt-1.5 text-xs font-semibold leading-relaxed text-gray-500">
          La connexion à vos données a échoué un instant. Rien n’a été perdu&nbsp;:
          réessayez.
        </p>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setRetrying(true);
              try {
                reset();
              } catch {
                window.location.reload();
              }
              window.setTimeout(() => setRetrying(false), 1200);
            }}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2e3236] text-sm font-semibold text-white transition-colors hover:bg-[#454b52] active:brightness-95"
          >
            <RotateCcw size={15} strokeWidth={2.4} className={retrying ? 'animate-spin' : ''} />
            Réessayer
          </button>
          <Link
            href="/dashboard"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#eef0f2] text-sm font-semibold text-[#2b2f33] transition-colors hover:bg-gray-50"
          >
            <Home size={15} strokeWidth={2.2} />
            Retour au tableau de bord
          </Link>
        </div>

        {error?.digest && (
          <p className="mt-4 text-[10px] font-semibold uppercase tracking-wider text-gray-300">
            Référence {error.digest}
          </p>
        )}
      </div>
    </div>
  );
}
