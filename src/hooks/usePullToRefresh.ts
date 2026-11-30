'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Pull-to-refresh natif : tire vers le bas en haut de page pour rafraîchir.
 * Retourne la distance de pull (px) pour l'indicateur visuel + état refreshing.
 */
export function usePullToRefresh(
  enabled: boolean,
  onRefresh: () => void,
  threshold = 70,
) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullRef = useRef(0);
  const startY = useRef(0);
  const startX = useRef(0);
  const gesture = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    const atTop = () =>
      (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;

    // Un geste qui démarre dans une surcouche (bottom sheet, modale) ne doit
    // jamais déclencher le pull-to-refresh : c'était la cause des rechargements
    // surprises qui refermaient le pop-up pendant qu'on le faisait glisser.
    const insideOverlay = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest(
        '[data-no-pull-refresh], [role="dialog"], [aria-modal="true"]',
      );

    const reset = () => {
      gesture.current = false;
      pullRef.current = 0;
      setPull(0);
    };

    const onTouchStart = (e: TouchEvent) => {
      // Un geste interrompu (touchcancel, navigation, changement d'onglet)
      // pouvait laisser `gesture` à true avec un `startY` périmé. Le geste
      // suivant était alors mesuré depuis cette ancienne position et pouvait
      // déclencher un pull-to-refresh — donc un rechargement complet — sans
      // que l'utilisateur ait réellement tiré la page.
      reset();
      if (refreshing || !atTop() || insideOverlay(e.target)) return;
      startY.current = e.touches[0].clientY;
      startX.current = e.touches[0].clientX;
      gesture.current = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!gesture.current || refreshing) return;
      const dy = e.touches[0].clientY - startY.current;
      const dx = e.touches[0].clientX - startX.current;
      // Intention verticale uniquement + résistance élastique
      if (dy <= 0 || dy < Math.abs(dx)) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      // Empêche le geste de partir au navigateur (double déclenchement avec
      // le pull-to-refresh natif). On n'empêche jamais le scroll vers le bas.
      if (e.cancelable) e.preventDefault();
      const d = Math.min(110, Math.round(dy * 0.45));
      pullRef.current = d;
      setPull(d);
    };

    const onTouchEnd = () => {
      if (!gesture.current) return;
      gesture.current = false;
      if (pullRef.current >= threshold) {
        setRefreshing(true);
        setPull(threshold);
        window.setTimeout(() => {
          onRefresh();
        }, 300);
      } else {
        pullRef.current = 0;
        setPull(0);
      }
    };

    // Le navigateur peut annuler le geste (scroll repris par le navigateur,
    // navigation, appel entrant…). Sans ce reset, l'état restait bloqué.
    const onTouchCancel = () => reset();

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    // Non-passif : nécessaire pour preventDefault ci-dessus (anti double déclenchement).
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [enabled, refreshing, onRefresh, threshold]);

  return { pull, refreshing, done: () => setRefreshing(false) };
}
