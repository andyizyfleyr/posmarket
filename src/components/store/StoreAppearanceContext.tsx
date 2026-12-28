'use client';

import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import {
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  appearanceStyle,
  type StoreAppearance,
} from '@/lib/storeAppearance';

/**
 * Thème de la boutique courante.
 *
 * Le fournisseur pose les variables CSS sur son conteneur : tout ce qui est
 * « brand » à l'intérieur (boutons, pastilles, onglets, icônes) prend la
 * couleur d'accent choisie par le vendeur, sans qu'aucun composant n'ait à
 * connaître l'apparence.
 *
 * Hors boutique (accueil de la place de marché), aucune valeur n'est fournie :
 * `useStoreAppearance()` renvoie `null` et les cartes gardent leur rendu
 * d'origine.
 */
const StoreAppearanceContext = createContext<StoreAppearance | null>(null);

export function useStoreAppearance(): StoreAppearance | null {
  return useContext(StoreAppearanceContext);
}

export function StoreAppearanceProvider({
  value,
  className,
  as: Tag = 'div',
  children,
  ...rest
}: {
  value: unknown;
  className?: string;
  as?: 'div' | 'section';
  children: ReactNode;
  [key: string]: unknown;
}) {
  const appearance = normalizeAppearance(value ?? DEFAULT_APPEARANCE);
  const style = appearanceStyle(appearance) as CSSProperties;

  return (
    <StoreAppearanceContext.Provider value={appearance}>
      <Tag
        {...rest}
        className={`store-theme ${className ?? ''}`}
        data-surface={appearance.surface}
        data-radius={appearance.radius}
        data-density={appearance.density}
        data-type={appearance.type}
        data-template={appearance.header.template}
        data-columns={appearance.layout.desktopColumns}
        data-columns-mobile={appearance.layout.mobileColumns}
        style={style}
      >
        {children}
      </Tag>
    </StoreAppearanceContext.Provider>
  );
}

export default StoreAppearanceProvider;
