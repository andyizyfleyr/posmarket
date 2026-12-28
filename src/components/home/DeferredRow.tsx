'use client';

import { startTransition, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface DeferredRowProps {
  children: ReactNode;
  /** Rangée visible d'emblée (haut de page) : montée avec le reste. */
  immediate?: boolean;
  /** Hauteur approximative d'une rangée, en pixels : réserve la place. */
  estimate?: number;
  /** Position dans la page : sert à étaler le pré-montage. */
  index?: number;
  className?: string;
}

/** Avance sur l'écran : la rangée est prête bien avant d'être visible. */
const AHEAD_PX = 2400;

/**
 * Rangée de l'accueil montée seulement quand elle approche de l'écran.
 *
 * Une page d'accueil de place de marché empile une dizaine de rangées de vingt
 * cartes : sur un téléphone, cela faisait près de deux cents cartes — donc deux
 * cents composants React à hydrater, autant d'images à décoder et des milliers
 * de nœuds à mettre en page **avant** que l'acheteur ait vu quoi que ce soit.
 * Le contenu reste le même ; il arrive simplement au moment utile.
 *
 * Deux déclencheurs, parce qu'un seul ne suffit pas :
 *
 *   1. **l'approche** — `IntersectionObserver` avec 2 400 px d'avance : même
 *      un défilement rapide trouve la rangée déjà montée ;
 *   2. **le temps mort** — après le premier rendu, chaque rangée se monte
 *      pendant une période d'inactivité du navigateur, étalée selon sa
 *      position. Un doigt très rapide (un flick qui traverse 3 000 px en
 *      300 ms) dépasse n'importe quelle marge ; le pré-montage, lui, a déjà
 *      préparé la suite pendant que la page était immobile.
 *
 * Le squelette affiché en attendant n'est pas vide : il reprend la forme de la
 * rangée (titre + deux cartes), pour qu'un éventuel retard ressemble à un
 * chargement et non à un trou blanc.
 */
export function DeferredRow({
  children,
  immediate = false,
  estimate = 340,
  index = 0,
  className,
}: DeferredRowProps) {
  const [mounted, setMounted] = useState(immediate);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const cancelIdleRef = useRef<(() => void) | null>(null);

  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      cancelIdleRef.current?.();
      cancelIdleRef.current = null;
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
        { rootMargin: `${AHEAD_PX}px 0px` },
      );
      observer.observe(node);
      observerRef.current = observer;

      /*
       * Pré-montage étalé. `requestIdleCallback` attend que le navigateur soit
       * libre ; le `timeout` garantit qu'on monte quand même si la page ne
       * devient jamais inactive. Chaque rangée attend un peu plus que la
       * précédente : la page se remplit de haut en bas, dans l'ordre de
       * lecture, sans rafale de rendus sur le thread principal.
       */
      let cancelled = false;
      const run = () => {
        if (cancelled) return;
        startTransition(() => setMounted(true));
      };
      const idle = typeof window.requestIdleCallback === 'function';
      if (idle) {
        const id = window.requestIdleCallback(run, { timeout: 450 + index * 140 });
        cancelIdleRef.current = () => {
          cancelled = true;
          window.cancelIdleCallback(id);
        };
      } else {
        const id = window.setTimeout(run, 180 + index * 110);
        cancelIdleRef.current = () => {
          cancelled = true;
          window.clearTimeout(id);
        };
      }
    },
    [mounted, index],
  );

  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      cancelIdleRef.current?.();
    },
    [],
  );

  return (
    <div ref={attach} className={`defer-paint ${className ?? ''}`}>
      {mounted ? (
        children
      ) : (
        <div aria-hidden="true" style={{ minHeight: estimate }} className="pt-3.5 lg:pt-6">
          {/* Même silhouette qu'une rangée : titre, puis deux cartes. */}
          <div className="mb-2.5 h-4 w-32 rounded bg-[#eeeeee] lg:h-5 lg:w-48" />
          <div className="flex gap-2">
            <div className="h-[148px] w-[47%] shrink-0 rounded-xl border border-[#efefef] bg-white" />
            <div className="h-[148px] w-[47%] shrink-0 rounded-xl border border-[#efefef] bg-white" />
          </div>
        </div>
      )}
    </div>
  );
}

export default DeferredRow;
