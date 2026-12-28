# Apparence de boutique (v2)

Une boutique n'est plus un gabarit à paramétrer : c'est une **page composable**.
Le vendeur choisit son identité, sa mise en page, ses sections, ses cartes, sa
fiche produit et son référencement, puis publie. Tout se règle dans
**Réglages → Apparence** (`/settings?tab=appearance`).

Le plan de référence est `PLAN_BOUTIQUE_V2.md` ; ce document décrit l'état
livré et les règles à respecter pour y toucher.

## 1. Ce que le vendeur règle

| Zone | Options | Appliqué par |
| --- | --- | --- |
| **Recettes** | 6 combinaisons prêtes (Ink, Éditorial, Marché, Minimal, Nuit douce, Sable) | `applyRecipe` : forme seulement, contenus conservés |
| **Identité** | 16 accents + accent libre (assombri jusqu'à 4,5:1), 4 fonds, 3 échelles typographiques, 3 piles de polices système, 4 rayons, 3 densités, 3 intensités de mouvement | `appearanceStyle` → variables CSS |
| **En-tête** | 6 gabarits (`profil`, `bannière`, `éditorial`, `minimal`, `vitrine`, `compact`), 4 hauteurs de couverture, accroche, 3 badges, bio, compteurs, réseaux, horaires (`ouvert`/`fermé` calculé côté client), menu 5 liens | `StoreProfileHeader.tsx` |
| **Couverture** | photo dédiée, téléversée sur R2 en 2 400 px (Réglages → Infos boutique) | bande de l'en-tête |

La couverture n'est **jamais** empruntée à une photo de fiche ou au logo : une
image carrée de 500 px étirée sur 1 152 px de large donnait une bannière floue.
Sans photo de couverture, l'en-tête affiche un **dégradé chaud flou** (orange
dominant, relevé d'ambre, de rose ou de prune selon un hachage du nom de la
boutique) : deux à trois nappes de couleur passées au flou gaussien CSS, plus un
voile sombre en bas pour que le nom en blanc reste lisible. Aucun fichier, donc
aucun coût réseau. La bande est
rendue par un `<img>` simple, **jamais agrandi** : si l'image est plus étroite
que la bande, elle s'affiche à sa taille naturelle sur fond neutre (nette) au
lieu d'être étirée (floue). Une couverture se dépose depuis
**Réglages → Apparence → En-tête** ou **Réglages → Infos boutique**, en 2 400 px
de large pour remplir la bande sur ordinateur.

**Dimensions exigées** (`src/lib/cover-image.ts`) : paysage **3:1**, tolérance
± 8 %, minimum **1 200 × 400 px**, conseillé **2 400 × 800 px**. Le fichier est
mesuré dans le navigateur **avant** l'envoi : hors format, rien ne part sur R2 et
le vendeur reçoit un message qui donne ses dimensions réelles. Le serveur
revalide toute couverture transmise en base64 (`src/lib/cover-server.ts`) pour
qu'un appel direct d'action ne puisse pas contourner la règle.
| **Sections** | 12 types : hero, sélection, catégories, texte, image, galerie, promo/countdown, avis, FAQ, paiements, horaires + carte, CTA WhatsApp — **ordonnables**, zone haut ou bas | `StoreSections.tsx` |
| **Catalogue** | 1-2 colonnes sur téléphone, 3-6 sur ordinateur, grille ou liste, filtres catégories, tri, panier collant, produit(s) épinglé(s) | `StorefrontView.tsx` + `[data-store-grid]` |
| **Cartes** | ratio (carré, 4/5, 4/3, 3/4), bouton d'ajout (toujours / survol / jamais), prix barré, note et ventes, pastille de stock (`none` / `low` / `all`) | `ProductTile` → `ProductCard` |
| **Fiche produit** | galerie (grille/vignettes), onglets ou description dépliée, produits liés, CTA collant, réassurance | `ProductDetailsView.tsx` |
| ~~**Confiance**~~ | panneau retiré de l’éditeur (tâche 73) ; les valeurs déjà enregistrées restent affichées dans l’en-tête et la fiche produit | en-tête + fiche produit |
| **SEO** | titre de partage, description, image Open Graph générée | `buildStoreMetadata` + `opengraph-image.tsx` |

## 1 bis. Ce que l'éditeur ne propose plus (tâche 73)

Panneaux et contrôles retirés de **Réglages → Apparence**, à la demande du
vendeur :

- champs **Accroche**, **Bandeau d'annonce** et **Badges de réassurance** (onglet
  *En-tête*) ;
- bouton **Ajouter une section** — les sections existantes restent listées,
  réordonnables, masquables et modifiables ;
- panneaux **Confiance** (WhatsApp, livraison, délai, retours, paiements,
  horaires, carte) et **Historique** (publication programmée, versions) ;
- bloc **Partir d'une base** (recettes) ;
- panneaux **Sections** et **Fiche produit** (tâche 74), ainsi que la bascule
  d'aperçu « Boutique / Fiche produit » : l'éditeur ne règle plus que
  l'identité (accent, fond, typographie, angles, densité), l'en-tête, le
  catalogue et le partage.

Les valeurs déjà enregistrées ne sont pas effacées. L'accroche reste affichée
dans l'en-tête et la réassurance sous le prix de la fiche produit ; en revanche
les **sections ne sont plus rendues sur la vitrine** (tâche 75) — voir
« Sections en sommeil » plus bas. `applyRecipe`, `STORE_RECIPES` et les actions de version restent exposés
côté moteur, simplement plus branchés à l'interface.

### Sections en sommeil (tâche 75)

`StorefrontView` n'appelle plus `StoreSections` : ni au-dessus, ni au-dessous du
catalogue, et l'aperçu de l'éditeur suit la même règle.

Le panneau **Confiance** ayant disparu, ses valeurs ne sont plus affichées nulle
part : ni le bouton WhatsApp ni la ligne « livraison / délai / retours » de
l'en-tête de boutique (`StoreProfileHeader`), ni les lignes correspondantes de
l'onglet « Livraison » de la fiche produit (`ProductPageTabs`), qui ne garde que
le délai saisi sur le produit. Motif : des textes d'essai restaient visibles
sans aucun moyen de les corriger. Le composant et les
données (`appearance.sections`, douze types, zones `top`/`bottom`) restent
intacts : réactiver l'affichage revient à réintroduire l'import et les deux
appels (et, si besoin, le panneau d'édition). Aucune migration n'est nécessaire.

## 2. Ce qui n'est pas réglable (et pourquoi)

- **CSS / HTML libres** : une vitrine est un document public ; du CSS arbitraire
  ouvre l'exfiltration de session par `url()`, du HTML ouvre le XSS stocké. Les
  sections n'acceptent que du texte, une FAQ, des URL `http(s)` ou internes.
- **Polices téléchargées** : 50 à 300 ko par boutique pour un gain incertain ; on
  reste sur trois piles système (héritée, Georgia, Helvetica).
- **Thème sombre de boutique** : double chaque couleur de l'interface (états,
  images, contrastes) ; coût de maintenance supérieur au bénéfice.
- **Placement libre, panier supprimé, domaine personnalisé** : hors périmètre —
  le domaine personnalisé suppose un certificat par boutique.

## 3. Le moteur

`src/lib/storeAppearance.ts` est la **source unique** (`APPEARANCE_VERSION = 2`) :

- `normalizeAppearance(raw)` ne jette jamais : valeur inconnue → défaut,
  `v1` → `v2` (`blocks` → `sections`, `light` → `regular`, `subtle` → `compact`),
  plafonds appliqués (12 sections, 6 images, 5 slides, 5 items FAQ, 5 liens de
  menu, 12 produits/sélection, 3 avis). Aucune boutique existante ne casse.
- Les utilitaires Tailwind compilent en `var(--color-brand)` (et non en valeur
  littérale) : `globals.css` déclare `@theme` **sans** `inline`. Avec `inline`,
  chaque `bg-brand` figeait `#111` et l'accent du vendeur ne pouvait pas être
  appliqué — c'était le défaut « les couleurs ne changent pas ».
- `appearanceStyle(appearance)` traduit les presets en variables CSS
  (`--store-accent*`, `--store-on-accent`, `--store-surface`, `--store-radius`,
  `--store-gap`, `--store-heading-weight`, `--store-font`…). Aucune feuille de
  style n'est générée par boutique : coût d'exécution nul.
- `accentOf` garde la **teinte exacte** choisie (aucun assombrissement de
  l'aplat) et choisit l'encre d'aplat la plus contrastée ; `accentTextOf` /
  `ensureReadableAccent` fournissent la déclinaison lisible pour le **texte**
  (`--store-accent-text`), repli `#2e3236`.
- `appearanceIsReadable` alimente l'avertissement de l'éditeur avant publication.
- `applyRecipe` et `normalizeSection` : une recette ne touche qu'à la forme, une
  section garde une **forme unique** (`{id, type, zone, visible, …}`) pour les
  douze types — ajouter un type ne demande aucune migration.

## 4. Publication et cache

`stores.appearance` = **objet publié** ; `stores.appearance_draft` = brouillon
(vendeur seul) ; `stores.appearance_updated_at` = signature de publication ;
`stores.appearance_publish_at` = publication programmée.

`publishStoreAppearanceAction(storeId, appearance?, { publishAt, label })` :

1. archive la version courante (`store_appearance_versions`, 10 conservées),
2. normalise et écrit `appearance` (ou programme si `publishAt > +60 s`),
3. revalide `/{slug}` et `/`, invalide `marketplace` et `store:{id}`,
4. change `appearance_updated_at` (périme le cache client,
   `MARKETPLACE_CACHE_VERSION`).

Une publication programmée est promue au rendu ISR par
`promoteScheduledAppearances()` (`src/lib/appearance-schedule.ts`, appelé dans
`src/app/[[...slug]]/page.tsx`). Sans ces quatre étapes, le vendeur publierait
un thème sans le voir — le défaut le plus fréquent de ce type de fonctionnalité.

## 5. Garde-fous

- **Compatibilité** : une apparence `v1` reste lisible ; jamais de rejet d'écriture
  pour cause de version.
- **Perf** : +15 ko de JS maximum, CLS < 0,1 (couverture et visuels ont des
  ratios fixes), `motion: off` et `prefers-reduced-motion` coupent transitions.
- **Accessibilité** : contraste vérifié, cibles tactiles ≥ 44 px, sections
  décoratives `aria-hidden`, menu fermable au clavier.
- **Contenu vide** : une section sans produit, sans avis ou sans question
  n'affiche rien au lieu d'un cadre vide ; les ids inconnus sont filtrés côté
  serveur (`fetchAppearanceProductsAction`, `fetchAppearanceReviewsAction`).
- **Sécurité** : images limitées à `/api/image/…` et `http(s)`, texte brut
  échappé par React, aucune injection de balise.
- **Accès** : `canManageAppearance(tier, status)` — brouillon pour Pro+,
  publication réservée aux formules actives.

## 6. Règles d'écriture

- Toute lecture client passe par `StoreAppearanceProvider` et
  `useStoreAppearance()` ; hors boutique la valeur est `null` et les composants
  gardent leur rendu d'origine.
- Le serveur normalise toujours avant écriture ; le client n'est jamais cru.
- L'éditeur ne normalise pas à la frappe (`commit` fusionne brut) : la
  validation est serveur, sinon une saisie intermédiaire serait perdue.
- Ajouter une option = un preset dans `storeAppearance.ts`, un champ dans
  `normalizeAppearance`, un contrôle dans `StoreAppearanceEditor`, un usage dans
  la vue. Quatre endroits, jamais plus.
- Migrations à la main (`drizzle/0065_store_appearance_v2.sql`, appliquée par
  `scripts/apply-pending-migrations.mjs`), jamais `npm run db:migrate`.

## Onglets et recherche de la vitrine

Les onglets **Produits / Avis** et la barre de **recherche dans la boutique**
suivent eux aussi la couleur choisie par le vendeur (tâche 69) :

| Élément | Avant | Après |
|---|---|---|
| Onglet actif | filet et libellé `#111` | filet `var(--store-accent)` (teinte exacte) ; libellé `var(--store-accent-text)` (déclinaison lisible) |
| Barre de recherche | bordure `#111` | bordure `var(--color-brand)` |
| Bouton « Rechercher » | aplat `#111`, texte blanc | aplat `var(--color-brand)`, texte `--store-on-accent` |
| Boutons « Acheter » / panier | texte blanc | texte `--store-on-accent` |
| Survol d'un aplat | `#000` (plus sombre) | `var(--color-brand-hover)` |

Le texte posé sur un aplat est écrit **en utilitaire Tailwind**,
`text-[color:var(--store-on-accent,#fff)]`, et non via une classe maison : une
règle `.on-accent` déclarée à part ne s'appliquait pas dans le build déployé
(le texte héritait de l'encre et devenait noir sur bordeaux — contraste 1,2:1).
L'utilitaire, lui, est généré en même temps que les classes qui le portent.

`--store-on-accent` est calculé par `appearanceStyle` : blanc quand l'accent est
sombre, encre quand il est clair (jaune, sable). Un accent clair ne produit donc
jamais de texte blanc illisible.

## La couleur publiée s'applique vraiment (tâche 72)

Trois verrous faisaient qu'une couleur publiée pouvait ne jamais apparaître :

1. **L'aplat était assombri.** Un accent libre (`customAccent`) était corrigé
   par `ensureReadableAccent` avant d'être affiché : un jaune vif devenait un
   moutarde sombre, donc « ma couleur ne change rien ». Désormais l'aplat garde
   la **teinte exacte** choisie ; seule la variante texte (`--store-accent-text`)
   est assombrie par pas jusqu'au seuil AA.
2. **La publication pouvait être refusée.** `appearanceIsReadable` comparait
   l'aplat au fond : un accent clair bloquait le bouton « Publier » avec un
   simple avertissement. Le critère porte maintenant sur la variante texte,
   toujours lisible — donc toute couleur est publiable.
3. **La vitrine lisait l'apparence du catalogue.** Celui-ci sortait d'un cache
   d'une heure (`unstable_cache`, tag `marketplace`) et le client gardait en plus
   douze heures de données dans `localStorage`. La page boutique passe désormais
   l'apparence **de la fiche de la boutique** (`getStoreSeo`, purgée à chaque
   publication) — prioritaire sur le catalogue — et la version du cache client
   est incrémentée à chaque changement de forme du payload.

Reste la purge serveur : `publishStoreAppearanceAction` écrit `appearance`,
`appearanceDraft`, `appearanceUpdatedAt` puis `revalidatePath('/')`,
`revalidatePath('/{slug}')`, `refreshTag('marketplace')` et
`refreshTag('store:{id}')`. Un visiteur qui n'a rien publié peut encore voir la
page ISR jusqu'à cinq minutes (`revalidate = 300`) ; le vendeur, lui, voit sa
publication tout de suite.

Rappel : si la boutique n'a jamais publié d'apparence, l'accent est le
**Graphite** par défaut — les onglets et la recherche restent donc sombres.
C'est le choix enregistré dans Apparence → Couleur d'accent qui les colore.
