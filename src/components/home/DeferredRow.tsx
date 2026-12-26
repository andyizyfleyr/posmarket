'use client';

import { startTransition, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface DeferredRowProps {
  children: ReactNode;
  /** Rangée visible d'emblée (haut de page) : montée avec le reste. */
  immediate?: boolean;
  /** Hauteur approximative d'une rangée, en pixels : réserve la place. */
  estimate?: number;
  className?: string;
}

/**
 * Rangée de l'accueil montée seulement quand elle approche de l'écran.
 *
 * Une page d'accueil de place de marché empile une dizaine de rangées de vingt
 * cartes : sur un téléphone, cela faisait près de deux cents cartes — donc deux
 * cents composants React à hydrater, autant d'images à décoder et des milliers
 * de nœuds à mettre en page **avant** que l'acheteur ait vu quoi que ce soit.
 * Le contenu reste le même ; il arrive simplement au moment utile.
 *
 * Trois garde-fous :
 *
 *   1. `rootMargin` de 1 200 px : la rangée est montée plus d'un écran avant
 *      d'être visible, elle n'apparaît donc jamais vide ;
 *   2. repli immédiat quand `IntersectionObserver` n'existe pas — une rangée
 *      qui ne se monte jamais serait pire que lente ;
 *   3. démontage propre de l'observateur : aucune rangée déjà montée ne garde
 *      un écouteur.
 *
 * Le bloc reste peint une fois monté (`content-visibility`), pour que le
 * défilement au-delà ne repaye pas la mise en page des rangées précédentes.
 */
export function DeferredRow({
  children,
  immediate = false,
  estimate = 340,
  className,
}: DeferredRowProps) {
  const [mounted, setMounted] = useState(immediate);
  const observerRef = useRef<IntersectionObserver | null>(null);

  /* Observateur posé au montage du nœud (ref de rappel) : pas d'effet, donc
     pas de second rendu inutile pour une rangée qui va rester en attente. */
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      if (!node || mounted) return;
      if (typeof IntersectionObserver === 'undefined') {
        setMounted(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer.disconnect();
          // Transition : le montage de vingt cartes n'a pas à couper le
          // défilement en cours, React peut l'interrompre si l'acheteur bouge.
          startTransition(() => setMounted(true));
        },
        { rootMargin: '1200px 0px' },
      );
      observer.observe(node);
      observerRef.current = observer;
    },
    [mounted],
  );

  useEffect(() => () => observerRef.current?.disconnect(), []);

  return (
    <div ref={attach} className={`defer-paint ${className ?? ''}`}>
      {mounted ? children : <div aria-hidden="true" style={{ minHeight: estimate }} />}
    </div>
  );
}

export default DeferredRow;
