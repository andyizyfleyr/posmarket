import React from 'react';

interface SkeletonProps {
  className?: string;
  variant?: 'text' | 'rect' | 'circle';
}

export const Skeleton: React.FC<SkeletonProps> = ({ className = '', variant = 'rect' }) => {
  // La classe `.skeleton` (globals.css) applique un dégradé gris clair animé
  // (shimmer). On évite volontairement `dark:*` : en mode sombre, les anciens
  // `dark:bg-slate-700` rendaient les blocs noirs et illisibles.
  const baseClasses = "skeleton";

  const variants = {
    text: "h-4 w-full rounded",
    rect: "h-32 w-full rounded-lg",
    circle: "h-12 w-12 rounded-full"
  };

  return (
    <div className={`${baseClasses} ${variants[variant]} ${className}`} />
  );
};

/**
 * Squelette de carte produit : c'est **la** tuile du site (`ProductTile`),
 * importée depuis le kit de squelettes. Une seule définition pour l'accueil,
 * le catalogue, une catégorie, une boutique et la recherche : aucune carte ne
 * bouge quand les données arrivent.
 */
export { ProductTileSkeleton as ProductSkeleton } from './skeletons/ProductTileSkeleton';
