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
 * Squelette de carte produit : mêmes proportions et même écrin que la tuile
 * réelle (`ProductTile`), pour qu'aucune carte ne bouge à l'arrivée des
 * données — sur l'accueil comme sur le catalogue, une catégorie, une boutique
 * ou une recherche.
 */
export const ProductSkeleton = () => (
  <div className="h-full rounded-xl border border-[#efefef] bg-white p-1.5" aria-hidden="true">
    <div className="aspect-square w-full animate-pulse rounded-lg bg-[#f0f0f0] md:rounded-xl" />
    <div className="space-y-[6px] px-[1px] pb-[1px] pt-[6px]">
      <div className="h-3 w-4/5 animate-pulse rounded bg-[#f0f0f0]" />
      <div className="h-2.5 w-2/5 animate-pulse rounded bg-[#f0f0f0]" />
      <div className="h-3.5 w-1/2 animate-pulse rounded bg-[#f0f0f0]" />
    </div>
  </div>
);

export const TableRowSkeleton = () => (
  <div className="flex items-center space-x-4 py-4 px-2 border-b border-slate-50">
    <Skeleton variant="rect" className="h-10 w-10 rounded-md" />
    <div className="flex-1 space-y-2">
      <Skeleton variant="text" className="w-1/3" />
      <Skeleton variant="text" className="w-1/4 h-3" />
    </div>
    <Skeleton variant="text" className="w-16 h-6 rounded-full" />
  </div>
);
