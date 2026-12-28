# Couleurs — de l'orange à l'encre

**Appliqué le 16/12/2026.** Cet audit décrit l'état *avant* la bascule ; la
section 9 dit ce qui a été fait et ce qui reste volontairement coloré.

État audité : commit `7094044`, branche `arena/bf1bbcb8-posmarket`.

## 1. Le volume, en chiffres

L'orange n'est pas un détail de finition : il structure toute l'interface.

| Couche | Mesure |
|---|---|
| Classes Tailwind `orange-*` | **575** usages dans 70 fichiers |
| Classes Tailwind `amber-*` (souvent des alertes) | **193** usages |
| Utilitaires `*-brand` (`text-brand`, `bg-brand`, `border-brand`…) | **840** usages dans 77 fichiers |
| Couleurs chaudes écrites en dur (`#d64000`, `#f56b2a`, `#fff4ef`…) | **296** occurrences dans 57 fichiers |
| **Total** | **~1 900 usages, 104 fichiers** |

Autrement dit : environ **un fichier d'interface sur deux** est concerné. Ce n'est pas une retouche, c'est un changement de palette.

### Les rôles (usages de classe, une ligne peut en contenir plusieurs)

| Rôle | Volume | Fichiers |
|---|---|---|
| Texte, icône, libellé coloré | 460 | 80 |
| Bordure d'accent (élément actif, champ en focus) | 245 | 60 |
| Surface douce (`bg-orange-50`, `bg-brand-soft`) | 221 | 60 |
| Fond plein (bouton, pastille, barre) | 213 | 57 |
| Halo de focus (`ring-orange-*`) | 109 | 38 |
| Ombre colorée (`shadow-orange-*`) | 101 | 39 |
| Dégradé | 79 | 25 |
| Curseur de case / bouton radio | 6 | 3 |

## 2. Les trois couches à traiter

```
globals.css  --color-brand #f56b2a  --color-market #d64000  --color-market-soft #fff4ef …
                    ↓
              utilitaires text-brand / bg-brand / ring-brand (840 usages)  ← couche la plus large
                    ↓
classes Tailwind directes orange-* / amber-* (768) + 296 couleurs écrites en dur
```

Conséquence pratique : changer les **variables** de `globals.css` fait basculer d'un coup les 840 utilitaires `*-brand` et les animations. Les 575 classes `orange-*` et les 296 valeurs écrites en dur, elles, demandent un passage fichier par fichier.

## 3. Où exactement, zone par zone

### A. Accueil de la marketplace — 130 usages

| Fichier | Ce que l'orange y fait |
|---|---|
| `components/home/HomeHeader.tsx` (44 valeurs écrites en dur) | survol et focus de tous les liens de nav, pastille du panier, encart « nouveau vendeur » (`bg-[#fff4ef]`), prise focus des boutons, barre de chargement |
| `components/home/HomeSearchBar.tsx` (13) | **pilule de recherche bordée d'orange**, bouton loupe en fond plein `#d64000`, suggestion active, mot surligné, loupe décorative |
| `components/home/ProductListPage.tsx` (22) | bouton « Trier », filtres actifs (`border-[#d64000] bg-[#fff4ef]`), bouton de réinitialisation, pastille de vérification |
| `components/home/hero-illustrations.tsx` (43) | **illustrations SVG du hero** : cercles, traits, objets en orange/crème/sable |
| `components/home/HomeHero.tsx` (8) | accents du hero |
| `components/home/MarketplaceFooter.tsx` (9) | liens et icônes de pied de page |
| `components/ProductCard.tsx`, `HomeFloor.tsx`, `HomeTopBar.tsx` | bouton panier `bg-brand`, badge « ajouté », puces |
| `components/home/AllStoresPage.tsx` (10) | badges et filtres |

### B. Vitrine marchande (parcours d'achat) — 160 usages

| Fichier | Ce que l'orange y fait |
|---|---|
| `views/storefront/ProductDetailsView.tsx` (8 orange + 35 brand + 7 en dur) | variante sélectionnée (`border-brand ring-orange-100`), bouton d'ajout `bg-brand`, barre de quantité, filet du panneau, **CTA plein** l. 2224-2234 |
| `views/StorefrontView.tsx` (12 + 49 + 8) | **bannière dégradé `from-orange-500 via-brand to-amber-600`** l. 4398 avec bouton blanc-texte-orange, pastilles de catégorie, filets de titres, indicateurs de chargement, bordure de la barre de recherche |
| `views/storefront/CartCheckoutView.tsx` (13 + 25) | étapes du tunnel, bouton de validation, badges |
| `components/storefront/ProductDescription.tsx`, `DescriptionBlocksEditor.tsx` (20) | éditeur de blocs de description : boutons, icônes, blocs sélectionnés |
| `components/storefront/StorePaymentPanel.tsx`, `BulkOrderModal.tsx`, `ProductRail.tsx` | accents et boutons |
| `components/digital/DownloadPanel.tsx` | accent du panneau de téléchargement |

> Le bouton **Télécharger** en état « acheté » est déjà en émeraude (`bg-emerald-600`, `StorefrontView.tsx` l. 2099) : ce vert-là est une information d'état, pas une décoration — à conserver.

### C. Espace vendeur (back-office) — 640 usages, la plus grosse concentration

| Fichier | Volumes (orange / brand) | Ce que l'orange y fait |
|---|---|---|
| `views/InventoryView.tsx` | 63 / 54 | le plus gros foyer de l'app : onglets actifs, tri, lignes sélectionnées, alertes de stock, boutons d'action, cases à cocher (`accent-orange-600`) |
| `views/POSView.tsx` | 30 / 53 | ticket en cours, catégories actives, bouton d'encaissement, sélection de produits |
| `views/SettingsView.tsx` | 20 / 50 | sections actives, interrupteurs, liens, boutons d'enregistrement |
| `views/OrdersView.tsx` | 32 / 15 | statuts, filtres, boutons, ombres colorées |
| `views/CustomersView.tsx` | 19 / 4 | avatars, badges |
| `views/DashboardView.tsx` (23 en dur) | — | encart « À traiter maintenant » (`#e55a1b`, bordure `#f3c9ac`, texte `#8a4b12`) + montants de revenus en orange |
| `views/BuyerView.tsx`, `OfflineView.tsx`, `views/storefront/*` | 5-9 / 15 | accents divers |
| `components/MainLayout.tsx` | 9 / 21 | **barre de progression**, anneau d'attente `animate-pulse-orange`, étapes du tunnel d'inscription, boutons |
| `components/Navbar.tsx` (18 classes) | — | avatars `bg-orange-50`, icônes de boutique, pastille d'abonnement |
| `components/inventory/*` (6 fichiers) | ~50 | `VariantMatrixEditor`, `ImportProductsModal`, `BulkEditProductsModal`, exports, transferts : boutons et encadrés d'aide |
| `components/TransactionResultModal.tsx` (17) | — | **anneaux ambre/orange de l'attente de paiement** |
| `components/Toast.tsx`, `ConfirmationModal.tsx` | — | variantes « avertissement » en ambre |

### D. Administration PAM — 180 usages

| Fichier | Particularité |
|---|---|
| `components/admin/AdminShell.tsx` | **barre latérale sur fond noir `#0a0a0c`, accents orange** : bordure, logo, item actif, indicateur de gauche. Ici un accent noir serait invisible — il faut du blanc. |
| `app/pam/(protected)/{categories,stores,users,settings,orders,accueil}` | boutons, badges de statut, KPI colorés |
| `components/admin/StoreBoostPanel.tsx`, `UserAccountEditor.tsx` | accents de panneaux |
| `components/ImpersonationBanner.tsx` (14) | bandeau d'usurpation d'identité, entièrement orange |

### E. Pages système et méta

| Fichier | Détail |
|---|---|
| `app/not-found.tsx` | « 404 » en **dégradé `from-orange-200 via-orange-300 to-orange-400`** |
| `app/error.tsx`, `app/global-error.tsx`, `app/product/[slug]/not-found.tsx`, `app/auth/error/page.tsx` | icônes et boutons d'accent |
| `app/layout.tsx` l. 90-98 | barre de progression des navigations (`NextTopLoader`, `#f56b2a` + ombre) |
| `app/opengraph-image.tsx` | fond et mot-symbole de l'aperçu social |
| `src/lib/email.ts` l. 265 | `accent: '#d64000'` → 31 gabarits d'e-mail + `docs/previews/emails.html` |
| `public/icon-192.png`, `icon-512.png`, `apple-icon.png` | **images bitmap** : non modifiables en CSS, il faut régénérer les fichiers |

## 4. Les huit rôles à défaire

1. **Action primaire** (bouton plein orange) — la couleur sert de signal de clic. La remplacer par du noir la rend *plus* forte, pas moins.
2. **État sélectionné** (onglet, filtre, variante, ligne) — orange + bordure + halo.
3. **Survol et focus** — quasi tous les liens de nav passent à l'orange au survol ; l'anneau de focus est orange partout.
4. **Pastille / badge** de comptage (panier, notifications, étapes).
5. **Texte d'accent** (prix, montants, liens, titres de section).
6. **Surface teintée** `#fff4ef` (encarts, blocs d'aide) et `#ffe2d3` (surbrillance).
7. **Ombre colorée** `shadow-orange-*` sous les boutons — visible et datée.
8. **Décoration** : illustrations du hero, dégradés de bandeaux, anneaux d'attente, « 404 ».

## 5. Ce qui ne devrait pas devenir gris

| Couleur | Sens | Exemples |
|---|---|---|
| Rouge | erreur, échec, suppression | `TransactionResultModal`, `Toast` error, `ConfirmationModal` |
| Émeraude | succès, **fichier débloqué après paiement** | bouton « Télécharger », paiement confirmé |
| Ambre | **avertissement en cours** (paiement en attente, stock faible, configuration incomplète) | `DashboardView` « À traiter maintenant », badges `PENDING` |

Si l'on grise ces trois-là, l'acheteur ne distingue plus « c'est en attente » de « c'est fait ». Ce sont des signaux, pas de la décoration.

## 6. Palette cible proposée

| Rôle | Aujourd'hui | Proposé |
|---|---|---|
| Action primaire (fond) | `#d64000` / `#f56b2a` | `#111111` — survol `#000000` |
| Texte principal | `#222` (déjà) | inchangé |
| Texte d'accent, icône | `#d64000` | `#111111` |
| Texte secondaire | `#666` (déjà) | inchangé |
| Bordure d'accent / élément actif | `#d64000` | `#111111`, fond `#f5f5f5` |
| Surface douce | `#fff4ef` | `#f5f5f5` |
| Surbrillance | `#ffe2d3` | `#ececec` |
| Bordure neutre | `#e2e5e9` (déjà) | inchangé |
| Halo de focus | `ring-orange-100` | `ring-black/10` (ou `#111` à 15 %) |
| Ombre sous bouton | `shadow-orange-100/200/500` | `shadow-black/10` |
| Sur fond sombre (admin) | `text-brand` orange | `#ffffff` / `#a1a1aa` |

Palette d'arrivée : **noir `#111`, graphite `#333`, gris `#666` / `#8a8a8a`, surfaces `#f5f5f5` / `#ececec`**. Rien d'autre sur les icônes, textes et boutons.

## 7. Les pièges repérés (à traiter à la main, pas au sed)

1. **`AdminShell`** : fond noir, accents orange. Passer `text-brand` en noir rendrait l'item actif invisible → blanc.
2. **Badges posés sur des photos** (`ProductCard`, cartes de produit) : un badge noir sur une photo sombre disparaît → besoin d'un contour ou d'un fond blanc translucide.
3. **Bannière dégradé** `from-orange-500 via-brand to-amber-600` (`StorefrontView` l. 4398) avec bouton blanc/texte orange et texte `text-orange-100` : le dégradé se refait en graphite, le bouton devient noir sur blanc.
4. **Bouton « Télécharger »** déjà émeraude : ne pas le confondre avec un accent de marque.
5. **Encart « À traiter maintenant »** (`#e55a1b` + `#f3c9ac` + `#8a4b12`) : c'est une alerte, pas de la décoration.
6. **`DashboardView` l. 561** : montants de revenus en `#e55a1b` — couleur porteuse de sens (argent) à trancher.
7. **Images bitmap** (`icon-192`, `icon-512`, `apple-icon`, `logo.png`) : à régénérer, aucun CSS ne les corrigera.
8. **E-mails** : `src/lib/email.ts` + les 31 gabarits documentés dans `docs/emails.md` et prévisualisés dans `docs/previews/emails.html` — un changement là-bas se voit chez les clients pour toujours.

## 8. Plan d'exécution proposé

| Lot | Contenu | Volume | Risque |
|---|---|---|---|
| 1 | Variables de `globals.css` (brand, market, animations, focus) → graphite | 1 fichier, effet sur 840 usages | faible, réversible |
| 2 | Accueil marketplace (header, recherche, filtres, cartes, hero, illustrations, pied de page) | ~15 fichiers, ~130 usages | moyen (illustrations à redessiner) |
| 3 | Vitrine et tunnel d'achat | ~10 fichiers, ~160 usages | moyen (bannière dégradé) |
| 4 | Back-office vendeur (stock, POS, commandes, réglages, clients, tableau de bord) | ~20 fichiers, ~640 usages | moyen |
| 5 | Administration PAM + pages système | ~15 fichiers, ~180 usages | faible, sauf `AdminShell` |
| 6 | Méta : barre de progression, aperçu social, e-mails, icônes bitmap | ~8 fichiers | faible mais visible à l'extérieur |

Vérifications après chaque lot : `npx tsc --noEmit`, `npx eslint`, `npx next build`, puis déploiement.

---

## 9. Ce qui a été appliqué

### Palette finale

| Rôle | Valeur | Où |
|---|---|---|
| Action primaire | `#111111`, survol `#000000` | boutons pleins, onglets actifs, pastilles |
| Encre de texte | `#111111` / `#333333` / `#666666` / `#8a8a8a` | titres, accents, légendes |
| Surface douce | `#f5f5f5` | encarts, blocs d'aide, survols |
| Surbrillance | `#e5e5e5` | mots surlignés, séparateurs |
| Bordures | `#f0f0f0` → `#d4d4d4` | champs, cartes |
| Halo de focus | `ring-black/10`, `#111111` | champs, boutons |
| Ombres | `black/5` → `black/40` | sous les boutons |

Variables de `globals.css` : `--color-brand` et `--color-market` sont désormais
`#111111` (survol `#000000`, douces `#f5f5f5` / `#ececec`). Les 840 utilitaires
`text-brand` / `bg-brand` / `border-brand` / `ring-brand` suivent d'eux-mêmes :
un seul point de vérité.

### Volumes traités

| Couche | Avant | Après |
|---|---|---|
| Classes `orange-*` | 575 | 1 (palette de variantes de produit, volontaire) |
| Valeurs écrites en dur | 296 | 2 (couleur de produit réelle, volontaire) |
| Utilitaires `*-brand` | 840 | 840, mais rendus en encre |
| **Fichiers touchés** | — | **88** |

### Les exceptions, assumées

| Reste coloré | Pourquoi |
|---|---|
| **Ambre** — alertes, `PENDING`, stock faible, paiement en attente | ce sont des états, pas de la décoration |
| **Rouge** — échec, suppression, révocation | idem |
| **Émeraude** — succès, fichier débloqué après paiement | idem |
| **Ambre des étoiles de notation** | une note n'est pas un accent |
| `VARIANT_COLORS` (`VariantMatrixEditor`) | palette qui sert à distinguer les variantes entre elles |
| `COLOR_HEX.orange` (`ProductDetailsView`) | couleur de produit réelle choisie par le vendeur |
| Dégradé Instagram (`SocialIcon`) | marque tierce |
| Badges `food` / `yellow` (`TransferProductsModal`) | code de type de boutique |

### Cas traités à la main (pas au remplacement mécanique)

1. `AdminShell` — barre latérale noire : les accents deviennent **blancs**, sinon invisibles.
2. `ImpersonationBanner` — fond slate-950 : accents **blancs**.
3. `app/pam/login` — page sombre : bouton primaire **blanc sur fond noir** (inversé), grille de points et halos en blanc translucide.
4. `StorefrontView` — bannière « vente en gros » : dégradé graphite `#111111 → #222222 → #3a3a3a`.
5. `DashboardView` — encart « À traiter maintenant » : basculé sur l'ambre Tailwind, la même famille que tous les autres avertissements.
6. `hero-illustrations.tsx` — deux tons conservés : masses `#111111`, volumes secondaires `#3a3a3a`.
7. `app/not-found.tsx` — « 404 » en dégradé d'encre.
8. `opengraph-image.tsx`, `layout.tsx` (barre de progression) — mêmes valeurs que l'interface.

### Ce que le CSS ne peut pas changer

`public/logo-trimmed.png`, `public/icon-192.png`, `public/icon-512.png`,
`public/apple-icon.png` sont des **images bitmap** : le logo reste orange tant
que les fichiers ne sont pas régénérés.

### Vérifications

`npx tsc --noEmit` — 0 erreur. `npx eslint` sur les fichiers modifiés — 0 erreur
(9 avertissements préexistants : `img`, `buzz`). `npx next build` — OK.

---

## 10. Adoucissement : du noir au graphite (16/12/2026, même jour)

Retour d'usage sur la bascule du § 9 : « le noir utilisé partout est abusé et
c'est trop noir ». Le noir pur n'était pas seulement fréquent, il était aussi
**trop profond** (L\* ≈ 5) et **empirait au survol** (`hover:bg-[#000000]`).

### Nouvelle échelle

| Rôle | Avant | Après |
|---|---|---|
| Action primaire | `#111111` | **`#2e3236`** (graphite) |
| Survol d'une action | `#000000` (plus sombre) | **`#454b52`** (plus **clair**) |
| Texte principal / titres | `#111` / `#101828` | **`#2b2f33`** |
| Texte secondaire | `#333` | `#4a4f54` |
| Surface douce | `#f5f5f5` | `#f1f2f3` |
| Surbrillance | `#ececec` | `#e6e8ea` |
| Surfaces sombres (barres) | `slate-900` `#0f172b` | `#262b2f` |
| Commentaire de code / extraits | `#0a0a0c` | `#1f2226` |

### Ce qui a changé, et comment

- `globals.css` : `--color-brand`, `--color-market`, `--color-ink`,
  `--color-foreground` et les teintes douces passent au graphite. Les 840
  utilitaires `*-brand` suivent d'eux-mêmes.
- **Un seul point de vérité pour les gris de Tailwind** : un bloc `:root` hors
  couche ramène `--color-gray-900`, `--color-gray-950`, `--color-slate-900`,
  `--color-slate-950` au graphite. Les 312 `text-gray-900` et les barres
  `bg-slate-900` s'adoucissent sans être réécrits (les utilitaires compilent en
  `var(--color-gray-900)`, la déclaration hors couche gagne sur la couche
  `theme`).
- Valeurs écrites en dur : 368 `#2e3236`, 86 `#454b52`, 44 `#2b2f33` dans 78
  fichiers (`#111111`, `#000000`, `#222222`, `#050505`, `#201c18`, `#002f34`,
  `hover:bg-black`).
- Accents de boutique : le preset `ink` s'appelle désormais **Graphite**
  (`#2e3236`, survol `#454b52`) ; l'ancien preset `graphite` (`#374151`) devient
  **Anthracite** pour éviter deux entrées du même nom.
- `Button` variante `secondary` : `bg-gray-900 text-white` → pastille claire
  (`#eef0f2` sur texte graphite), une grosse surface sombre en moins.

### Volontairement inchangé

| Reste sombre | Pourquoi |
|---|---|
| Voiles de modale (`bg-black/40…/65`) | ce sont des masques, pas des surfaces |
| `#0c1222` (connexion admin PAM) | page sombre assumée, avec accents blancs |
| E-mails (`#0d2b2f`, `#0f1416`…) | identité des gabarits, changement visible chez les clients |
| Rouge / émeraude / ambre | couleurs d'état, jamais décoratives |
| Logo et icônes bitmap | images, aucun CSS ne les corrige |

Vérifications : `npx tsc --noEmit` 0 erreur · `npx eslint src` 0 erreur
(16 avertissements préexistants) · `npx next build` OK.
