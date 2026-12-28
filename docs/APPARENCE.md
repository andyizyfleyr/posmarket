# Apparence de boutique

Chaque vendeur peut maintenant régler l'aspect de sa vitrine depuis
**Réglages → Apparence** (`/settings?tab=appearance`), sans toucher au code ni
au CSS. Ce document décrit ce qui est réglable, ce qui ne l'est pas, et où
chaque décision est appliquée.

## 1. Ce que le vendeur peut régler

| Bloc | Options | Effet |
| --- | --- | --- |
| **Recettes** | 5 combinaisons prêtes | Applique couleur + fond + typo + angles + cartes d'un coup, sans écraser textes ni blocs |
| **Identité** | 8 accents (Encre, Ardoise, Forêt, Bordeaux, Marine, Prune, Terracotta, Sable), 3 fonds (blanc, papier, brume), 2 typographies (claire 600 / douce 500), 3 jeux d'angles (16/8/0 px), 2 densités | Redéfinit `--color-brand*` localement : boutons, pastilles, onglets et étoiles de la boutique suivent |
| **En-tête** | 4 gabarits (`profil`, `bannière`, `éditorial`, `minimal`), hauteur de couverture (basse/moyenne/haute), accroche 60 car., 3 badges de réassurance, affichage bio / compteurs / réseaux | `StoreProfileHeader.tsx` |
| **Grille** | 1 ou 2 colonnes sur téléphone, 3 à 5 sur ordinateur | `[data-store-grid]` + variables de colonnes |
| **Cartes** | ratio (carré, 4/5, 4/3), bouton d'ajout (toujours / au survol / jamais), prix barré, note et ventes | `ProductCard` via `ProductTile` |
| **Confiance** | WhatsApp, zone de livraison, délai, politique de retour | Lien `wa.me` + ligne de réassurance dans l'en-tête |
| **Blocs** | texte, image, galerie, bandeau — 6 maximum | `StoreBlocks.tsx`, rendus **au-dessus** du catalogue |

## 2. Ce qui n'est pas réglable (et pourquoi)

- **CSS libre / HTML libre** : une boutique est un document public ; accepter du
  CSS arbitraire ouvrirait le vol de session d'un acheteur (exfiltration par
  `url()`), et du HTML ouvrirait le XSS stocké. Les blocs n'acceptent que du
  texte, et les images que des URL `http(s)` ou des chemins internes.
- **Polices au choix** : une police téléchargée par le vendeur coûte 50 à 300 ko
  par boutique ; on reste sur deux graisses de la police de l'application.
- **Thème sombre de boutique** : il faudrait doubler chaque couleur de l'interface
  (contraste, images, états) ; le coût de maintenance dépasse le bénéfice.
- **Suppression du panier, positionnement libre, domaine personnalisé** : hors
  périmètre de la vitrine, et le domaine personnalisé suppose un certificat par
  boutique.

## 3. Le moteur

`src/lib/storeAppearance.ts` est la **source unique** :

- `normalizeAppearance(raw)` ne jette jamais : toute valeur inconnue ou d'une
  ancienne version retombe sur le défaut. Une option ajoutée demain ne casse
  donc aucune boutique existante.
- `appearanceStyle(appearance)` traduit les presets en variables CSS
  (`--color-brand`, `--store-surface`, `--store-radius`, `--store-gap`,
  `--store-heading-weight`…). Aucune feuille de style n'est générée par
  boutique : le coût d'exécution est nul.
- `appearanceIsReadable(appearance)` calcule le contraste WCAG AA accent/fond
  (seuil 4,5:1) et l'éditeur prévient avant publication.
- `applyRecipe(current, recipe)` conserve les contenus (accroche, blocs,
  WhatsApp, bio) : une recette ne touche qu'à la forme.

## 4. Publication et cache

`stores.appearance` est **l'objet publié**, `stores.appearance_draft` le
brouillon (visible du seul vendeur), `stores.appearance_updated_at` la signature
de publication.

Publier appelle `publishStoreAppearanceAction`, qui :

1. revalide `/{slug}` et `/` (`revalidatePath`),
2. invalide le tag `marketplace` (lecture serveur),
3. change `appearance_updated_at`, ce qui périme le cache local de 12 h côté
   client (`MARKETPLACE_CACHE_VERSION`, passé à 3).

Sans les trois, un vendeur publierait un thème et ne le verrait pas — le défaut
le plus fréquent de ce genre de fonctionnalité.

## 5. Règles d'écriture

- Toute lecture client passe par `StoreAppearanceProvider` (contexte) ; hors
  boutique, `useStoreAppearance()` renvoie `null` et les composants gardent leur
  rendu d'origine. Aucune duplication de logique.
- Le serveur revalide toujours avant écriture (`normalizeAppearance`), jamais
  confiance au client.
- Ajouter une option = ajouter un preset dans `storeAppearance.ts`, un champ
  dans `normalizeAppearance`, un contrôle dans `StoreAppearanceEditor`, et
  l'usage dans la vue. Quatre endroits, pas plus.
