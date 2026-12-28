import type { CSSProperties } from 'react';

/**
 * Briques communes des squelettes de page.
 *
 * Toutes les pages en attente de données dessinent la même matière : des blocs
 * gris qui prennent **exactement** la place du contenu réel. La classe
 * `.skeleton` (globals.css) fournit le dégradé animé ; chaque squelette ne
 * décrit que la géométrie — largeur, hauteur, rayon, espacement.
 */
export function Box({
  className = '',
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <div aria-hidden="true" className={`skeleton ${className}`} style={style} />;
}

/** Ligne de texte d'une hauteur donnée (par défaut 12 px, la taille courante). */
export function Line({
  className = '',
  width = 'w-full',
  height = 'h-3',
}: {
  className?: string;
  width?: string;
  height?: string;
}) {
  return <Box className={`${height} ${width} rounded ${className}`} />;
}
