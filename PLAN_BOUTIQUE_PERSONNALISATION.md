# Personnalisation de la boutique — plan avant exécution
> **Statut : implémenté** (commit `2f3983c`, 28/12/2026). Toutes les options
> décrites ci-dessous sont en production. Référence d'implémentation :
> `src/lib/storeAppearance.ts` (moteur), `src/components/store/StoreProfileHeader.tsx`
> (4 gabarits), `src/components/settings/StoreAppearanceEditor.tsx` (éditeur),
> `docs/APPARENCE.md` (guide).


Document de décision. **Rien dans l'application n'est modifié** tant que ce plan
n'est pas validé.

---

## 1. Le problème, posé franchement

Aujourd'hui, toutes les boutiques sont **la même boutique** : même en-tête, mêmes
onglets, même grille, même carte produit. Seuls changent le nom, le logo, la
couverture, la description et les réseaux sociaux (`StoreProfileHeader`, 224 lignes,
alimenté par `stores.settings`). La colonne `stores.theme` existe en base mais
n'est lue par personne.

Un vendeur de cosmétiques et un restaurant de quartier ont donc exactement la
même vitrine. C'est le vrai manque : **aucune différenciation visuelle**, alors
que c'est précisément ce que le vendeur vient chercher quand il paie un abonnement.

Mais la personnalisation est aussi le chantier le plus dangereux d'une place de
marché. Trois façons connues de le rater :

1. **Trop de liberté** — l'éditeur CSS. Les vendeurs produisent des boutiques
   illisibles, cassées sur mobile, et le support hérite de tout.
2. **Trop peu de choix** — trois couleurs et un logo. Aucun effet perçu, la
   fonctionnalité ne sert à rien.
3. **Une base trop rigide** — `StorefrontView.tsx` fait **5 892 lignes** et sert
   à la fois la place de marché, la vitrine, la fiche produit et le panier.
   Ajouter des variantes sans découper d'abord multiplierait les branches dans
   un fichier déjà monolithique.

La doctrine proposée tient en une phrase : **un cadre, pas un éditeur**.

Le vendeur choisit parmi des options conçues, bornées et vérifiées ; il compose
sa page à partir de briques ; il ne peut pas casser la lisibilité, la vitesse ni
le mobile.

---

## 2. Ce que le vendeur doit pouvoir décider — les 7 axes

Chaque option est notée : **défaut**, **valeurs possibles**, **contrainte**,
**coût**, **risque**.

### Axe A — Identité (le socle, faible risque)

| Option | Valeurs | Défaut | Contrainte |
|---|---|---|---|
| Couleur d'accent | 8 presets : Encre · Ardoise · Forêt · Bordeaux · Marine · Prune · Terracotta · Sable | Encre `#111111` | hex libres **refusés** : chaque preset garantit un contraste AA (≥ 4,5:1) sur blanc et sur son fond doux |
| Ambiance de fond | Blanc · Papier `#faf9f7` · Gris froid `#f5f5f6` | Blanc | pas de fond sombre en v1 (voir axe G) |
| Style typographique | **Léger** (recommandé) · **Compact** | Léger | les deux sont dans la nouvelle échelle allégée, aucun retour aux graisses 800/900 |
| Arrondis | Doux (16 px) · Net (8 px) · Plein (0) | Doux | appliqué via un token, jamais élément par élément |
| Densité | Confortable · Compacte | Confortable | modifie espacements et nombre de colonnes, pas les tailles de texte |

**Pourquoi des presets et pas un sélecteur de couleur libre** : un hex libre
produit une boutique sur deux illisible (jaune sur blanc, gris clair sur blanc).
Les 8 presets sont des valeurs dessinées, et le serveur recalcule le contraste
de chaque paire avant d'enregistrer.

### Axe B — En-tête de boutique (fort impact visuel, risque moyen)

| Option | Valeurs | Défaut |
|---|---|---|
| Gabarit d'en-tête | **Profil** (couverture + logo rond, l'actuel) · **Bannière** (grande image, texte posé dessus) · **Éditorial** (pas de couverture, nom en grand, accroche) · **Minimal** (logo + nom, 64 px de haut) | Profil |
| Hauteur de couverture | Basse · Moyenne · Haute | Moyenne |
| Accroche | une ligne de 60 caractères max, sous le nom | vide |
| Badges de réassurance | jusqu'à 3 parmi : Livraison rapide · Paiement à la livraison · Retour 7 jours · Contact WhatsApp · Boutique vérifiée | aucun |
| Statistiques visibles | Produits / Vues / Avis (chacune activable) | les trois |

Le composant `StoreProfileHeader` est déjà isolé : c'est le point d'accroche
naturel des quatre gabarits, sans toucher au reste de la page.

### Axe C — Structure de la page (risque moyen, fort effet perçu)

| Option | Valeurs | Défaut |
|---|---|---|
| Sections activables | Catalogue · À propos · Avis · Catégories · Boutiques partenaires · Moyens de paiement | Catalogue + À propos + Avis |
| Ordre des sections | glisser-déposer dans une liste de 6 | ordre actuel |
| Position de la description | Sous le nom · Onglet « À propos » · Masquée | Sous le nom |
| Onglets visibles | Produits / Avis (chacun masquable) | les deux |
| Catalogue à l'ouverture | Tous · Première catégorie | Tous |
| Nombre de colonnes (desktop) | 3 · 4 · 5 | 4 |
| Nombre de colonnes (mobile) | 2 · 1 | 2 |

Contrainte : si le vendeur active la colonne unique sur mobile, on affiche un
avertissement (« vos clients verront un produit par écran ») et l'option reste
disponible — c'est un choix légitime pour du haut de gamme, pas une erreur.

### Axe D — Carte produit (le levier de conversion, risque moyen)

La carte est partagée entre la place de marché et la vitrine. Elle accepte déjà
des props de présentation (`ProductImageMode`, `priceLabel`, `secondaryLine`,
`mediaOverlay`) : il reste à ajouter une prop `appearance` qui transporte le
choix de la boutique.

| Option | Valeurs | Défaut |
|---|---|---|
| Ratio d'image | Carré 1:1 · Portrait 4:5 · Paysage 4:3 | Carré |
| Cadrage | Automatique (détourage respecté) · Remplir · Contenir | Automatique |
| Infos affichées | Titre + prix · + note et ventes · + catégorie | Titre + prix + note |
| Bouton d'ajout | Toujours visible · Au survol (desktop) · Masqué (clic sur la fiche) | Toujours visible |
| Prix barré (promo) | Affiché · Masqué | Affiché |
| Badges produit | Nouveau · Promo · Stock faible (chacun activable) | Promo |

### Axe E — Contenus éditoriaux (risque élevé, réservé au plan Enterprise)

Le vendeur ajoute des blocs entre les sections, **maximum 6**, chacun typé et
borné :

| Bloc | Champs | Bornes |
|---|---|---|
| Texte | titre + corps | 400 caractères |
| Image | 1 image + légende | 1 image, ratio imposé |
| Galerie | 3 à 6 images | 6 |
| Bandeau promo | 1 ligne + lien | 80 caractères |
| FAQ | 3 à 8 questions/réponses | 8 |
| Horaires / contact | jours + heures, téléphone, WhatsApp | — |
| Vidéo | lien YouTube/Vimeo (lecture au clic) | 1 |

Contraintes : pas de HTML, pas de script, pas de couleur par bloc, texte en
Markdown minimal. Chaque bloc est un composant indépendant ; un bloc inconnu
est ignoré (compatibilité ascendante quand on en ajoutera).

### Axe F — Confiance et contact (faible risque, fort effet)

| Option | Valeurs | Défaut |
|---|---|---|
| Bouton WhatsApp | visible dans l'en-tête et la barre mobile | off |
| Zone de livraison affichée | texte libre 80 caractères | vide |
| Délai de livraison | texte 40 caractères | vide |
| Moyens de paiement affichés | logos des fournisseurs actifs | auto |
| Politique de retour | texte 300 caractères, section dédiée | vide |

### Axe G — Ce qui n'est **pas** personnalisable en v1, et pourquoi

| Refusé | Raison |
|---|---|
| CSS libre / HTML | casse le mobile, la lisibilité et la vitesse ; trou de sécurité |
| Polices au choix du vendeur | +1 requête et +30 à 120 Ko par boutique, et un texte illisible si mal choisie |
| Thème sombre de boutique | les images produits (souvent des détourages sur fond blanc) deviennent des carrés blancs ; à traiter avec un mode « galerie » dédié, en lot séparé |
| Suppression du panier ou du prix | le tunnel d'achat reste le même partout — sinon, la comptabilité et les commandes divergent |
| Position / taille des éléments libres | un canevas libre est un éditeur graphique : autre métier, autre support |
| Nom de domaine personnalisé | sujet d'infrastructure, indépendant |

---

## 3. Architecture technique

### 3.1 Modèle de données

Nouvelle colonne dédiée plutôt que d'entasser dans `settings` :

```sql
ALTER TABLE stores ADD COLUMN appearance jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE stores ADD COLUMN appearance_draft jsonb;
ALTER TABLE stores ADD COLUMN appearance_updated_at timestamptz;
```

Pourquoi séparer : `settings` porte des données métier (paiement, webhook, SMTP).
Un objet d'apparence a son propre cycle de vie (brouillon → publié), sa propre
validation et sa propre invalidation de cache.

Migration à la main dans `drizzle/`, appliquée par
`node scripts/apply-pending-migrations.mjs` (jamais `npm run db:migrate`).

Forme de l'objet, versionnée :

```jsonc
{
  "v": 1,
  "identity": {
    "accent": "ink",          // ink | slate | forest | wine | navy | plum | terracotta | sand
    "surface": "white",       // white | paper | mist
    "type": "light",          // light | compact
    "radius": "soft",         // soft | sharp | square
    "density": "comfortable"  // comfortable | compact
  },
  "header": {
    "template": "profile",    // profile | banner | editorial | minimal
    "coverHeight": "medium",  // low | medium | high
    "tagline": "Cosmétiques naturels, faits à Cotonou",
    "badges": ["delivery", "whatsapp"],
    "stats": { "products": true, "views": true, "reviews": true }
  },
  "layout": {
    "sections": [
      { "id": "catalogue", "visible": true },
      { "id": "about", "visible": true },
      { "id": "reviews", "visible": true }
    ],
    "tab": "products",
    "grid": { "desktop": 4, "mobile": 2 }
  },
  "card": {
    "ratio": "square",        // square | portrait | landscape
    "fit": "auto",            // auto | cover | contain
    "meta": "rating",         // price | rating | category
    "cta": "always",          // always | hover | none
    "strikePrice": true,
    "badges": ["promo"]
  },
  "blocks": [],               // axe E, plan Enterprise
  "trust": { "whatsapp": false, "delivery": "", "delay": "", "returns": "" }
}
```

Validation par un schéma unique partagé client/serveur : **toute valeur hors
énumération est remplacée par le défaut**, jamais rejetée en erreur — un ancien
objet doit continuer à s'afficher après une mise à jour du schéma.

### 3.2 Rendu : des tokens, pas du CSS par boutique

Aucune feuille de style générée, aucune classe dynamique : on pose des
**variables CSS** sur le conteneur de la boutique.

```tsx
<div style={{
  '--store-accent': '#111111',
  '--store-accent-soft': '#f5f5f5',
  '--store-on-accent': '#ffffff',
  '--store-surface': '#ffffff',
  '--store-radius': '16px',
  '--store-gap': '12px',
} as React.CSSProperties}>
```

Bénéfices : rendu serveur identique au client (pas de flash), zéro requête,
zéro kilo-octet de plus, changement instantané en prévisualisation, et un seul
endroit à corriger si un preset est mauvais.

Les composants consomment `var(--store-accent)` — y compris une petite centaine
de classes actuelles qui passent aujourd'hui par `--color-brand`. Pour la
vitrine, ces classes devront lire le token de boutique ; c'est le travail de
fond du lot 1 (mécanique, sans effet visuel).

### 3.3 Découpage préalable — le prérequis caché

`StorefrontView.tsx` : 5 892 lignes. Ajouter des gabarits d'en-tête, des
variantes de cartes et un ordre de sections dans ce fichier produirait un
enchevêtrement de conditions impossible à maintenir.

Avant toute option, extraction en composants :

```
views/storefront/
  StorefrontShell.tsx        (état, données, panier, navigation)
  StoreProfile.tsx           (en-tête, gabarits)
  StoreCatalogue.tsx         (grille, filtres, pagination)
  StoreSections.tsx          (ordre et visibilité des sections)
  StoreBlocks.tsx            (blocs éditoriaux, axe E)
  storeAppearance.ts         (schéma, presets, tokens, contraste)
```

Cette extraction est un **refactoring sans changement visuel**, vérifiable à
l'identique : même HTML, même rendu. C'est le seul moyen de rendre la suite
sûre. C'est aussi l'occasion de réduire le fichier, qui pèse aujourd'hui sur la
vitesse de compilation et sur la lisibilité du code.

### 3.4 Éditeur et prévisualisation

- **Entrée** : Réglages → nouvel onglet **« Apparence »**, plus un bouton
  « Personnaliser ma boutique » sur le tableau de bord (là où le vendeur se
  trouve quand il constate que sa vitrine est triste).
- **Écran** : deux panneaux. À gauche les options, à droite **la vraie boutique**
  rendue avec ses vrais produits, pas une maquette. Bascule mobile/desktop,
  mobile par défaut (c'est là que passent la majorité des acheteurs).
- **Brouillon** : chaque changement modifie `appearance_draft`. Rien n'est
  visible des clients avant **Publier**. Bouton **Réinitialiser** qui remet le
  thème par défaut.
- **Publication** : action serveur → validation → écriture dans `appearance` →
  `revalidatePath('/{slug}')` → bump du cache client (voir 3.5).
- **Recettes** : 5 combinaisons prêtes à l'emploi (« Épicerie de quartier »,
  « Boutique premium », « Restaurant », « Éditorial », « Minimal ») qui posent
  d'un coup un ensemble cohérent. C'est la réponse au problème de la page
  blanche : la majorité des vendeurs ne veulent pas décider, ils veulent un
  résultat correct.

### 3.5 Cache — le piège à ne pas manquer

Aujourd'hui : ISR `revalidate = 3600` sur `/{slug}`, **et** un cache client de
12 h (`MARKETPLACE_CACHE_VERSION = 2`, `localStorage`). Un vendeur qui publie
un thème et ne voit rien pendant une heure conclura que c'est cassé.

Correctifs prévus :

1. Après publication : `revalidatePath('/' + slug)` dans l'action serveur.
2. `appearance_updated_at` entre dans la signature du cache client ; si elle
   change, le cache local de cette boutique est ignoré.
3. La prévisualisation du propriétaire passe par un paramètre de requête
   (`?apercu=1`) lu à la volée, jamais mis en cache.

### 3.6 Garde-fous automatiques

| Garde-fou | Mise en œuvre |
|---|---|
| Contraste | calcul du ratio WCAG à l'enregistrement ; sous 4,5:1, la paire est refusée et l'éditeur propose la variante la plus proche |
| Une seule couleur d'accent | le schéma n'a qu'un champ |
| Pas de dérive mobile | les tokens sont plafonnés (`--store-radius ≤ 24px`, densité bornée) |
| Poids | les presets typographiques ne chargent aucune police supplémentaire en v1 |
| Accessibilité | anneau de focus conservé sur le fond choisi, `prefers-reduced-motion` respecté, images avec texte alternatif obligatoire |
| Images | ratios imposés (évite le décalage de mise en page), formats déjà optimisés par `next/image` |
| Budget | l'apparence ajoute ≤ 2 Ko au HTML, 0 requête, 0 police |

### 3.7 Gouvernance

- **Interrupteur admin** : `appearance.enabled` global dans les réglages PAM ; en
  cas d'incident, tout le monde revient au thème par défaut sans déploiement.
- **Version** : `v` dans l'objet. Une montée de version migrate à la lecture
  (fonction pure), jamais en masse en base.
- **Réversibilité** : le thème par défaut est un preset comme un autre. Le
  supprimer du code, c'est supprimer la possibilité de revenir en arrière.
- **Plans** : voir §5.

---

## 4. Typographie : rendre les titres et les textes légers

Chantier distinct, mais il conditionne le rendu de toutes les boutiques.

### 4.1 Le diagnostic, chiffré

| Poids | Usages actuels |
|---|---|
| `font-black` (900) | 10 |
| `font-extrabold` (800) | 63 |
| `font-bold` (700) | **989** |
| `font-semibold` (600) | 639 |
| `font-medium` (500) | 158 |
| `font-normal` (400) | 162 |

Et les tailles : 156 textes en **9 px**, 44 en **8 px**, 398 en 10 px, 254 en
11 px — souvent en gras. Une étiquette de 9 px en gras n'est pas « lisible »,
elle est « dense » : c'est exactement ce qui donne cette impression de lourdeur.

Le problème n'est donc pas la police (Inter est un bon choix), c'est
l'empilement **graisse 700–900 + très petites tailles + interlignage serré**.

### 4.2 L'échelle cible

| Rôle | Aujourd'hui | Proposé |
|---|---|---|
| Titre de page | 24-32 px / 700-800 / tracking serré | **26-28 px / 600 / -0,01em / interligne 1,2** |
| Titre de section | 18-20 px / 700 | **17-18 px / 600 / 1,3** |
| Titre de carte | 13-14 px / 700 | **13,5 px / 500 / 1,35** |
| Prix | 15-16 px / 800 | **15 px / 600, chiffres tabulaires** |
| Corps de texte | 13 px / 400 / gris foncé | **14 px / 400 / `#555` / interligne 1,5** |
| Libellé, méta | 10-11 px / 700 | **11,5-12 px / 500 / `#767676`** |
| Bouton | 13 px / 700 | **13-14 px / 500** |

Trois règles simples :

1. **Trois graisses maximum** : 600 (titres), 500 (libellés), 400 (texte).
   `extrabold` et `black` disparaissent du projet.
2. **Plancher à 12 px** pour tout texte porteur de sens ; en dessous, seuls les
   badges purement décoratifs.
3. **La hiérarchie passe par la taille, la couleur et l'espace**, plus par la
   graisse. Un titre à 600 avec de l'air autour pèse plus qu'un titre à 800 collé
   à son contenu.

Gain attendu : hiérarchie plus nette, pages plus calmes, meilleure lisibilité
mobile, et un rendu qui met les photos produits en avant plutôt que les
étiquettes.

### 4.3 Méthode

- **Étape 1** — les trois écrans qui comptent (accueil, fiche produit, tableau de
  bord), réglés à la main, pour valider le rendu avant d'y toucher partout.
- **Étape 2** — balayage mécanique du reste (989 `font-bold` → `600`), puis
  revue des écrans où le gras portait une information (montants, alertes).
- **Étape 3** — relèvement des tailles sous 12 px, avec vérification de la place
  disponible (barres d'onglets, tableaux, badges).

Risque principal : faire disparaître une hiérarchie qui reposait uniquement sur
la graisse. Mitigation : l'étape 1 sert de référence visuelle, et la hiérarchie
est reconstruite par la taille et l'espace au même moment.

---

## 5. Découpage par plans

La vitrine est déjà réservée aux plans PRO et Enterprise (`enableStorefront`).
La personnalisation suit cette logique, sans créer un palier artificiel :

| Plan | Accès |
|---|---|
| STARTER (période de grâce) | Identité seule : accent, typo, arrondis, densité |
| PRO | + En-tête (4 gabarits), structure, cartes produit, confiance & contact |
| ENTERPRISE | + blocs éditoriaux, bandeau promo, FAQ, horaires |

Objectif commercial assumé : donner au vendeur PRO une raison visible de passer
à Enterprise, sans lui vendre une boutique cassée au palier inférieur.

---

## 6. Séquence de livraison

| Lot | Contenu | Risque | Sortie vérifiable |
|---|---|---|---|
| **0** | Extraction de `StorefrontView` en 5 composants, **sans changement visuel** | moyen | rendu identique au pixel, `tsc`/`eslint`/`build` |
| **1** | Colonne `appearance`, schéma, presets, tokens, thème par défaut = rendu actuel | faible | une boutique sans réglage s'affiche exactement comme avant |
| **2** | Éditeur : écran Apparence, brouillon, publier, réinitialiser, recettes | moyen | un vendeur publie, voit le changement immédiatement sur son téléphone |
| **3** | Identité + typographie légère (défaut « Léger ») | faible | les 8 accents passent le contraste AA |
| **4** | En-tête : 4 gabarits + badges | moyen | chaque gabarit tient de 320 à 1440 px |
| **5** | Structure : sections, ordre, colonnes | moyen | aucun ordre ne casse la navigation ni le panier |
| **6** | Cartes produit : ratio, densité, CTA | moyen | grille 1/2/3/4/5 colonnes sans débordement |
| **7** | Confiance & contact + SEO de la boutique | faible | métadonnées correctes par boutique |
| **8** | Blocs éditoriaux (Enterprise) | élevé | 6 blocs max, aucun HTML, images bornées |

Chaque lot se termine par : `npx tsc --noEmit`, `npx eslint`, `npx next build`,
et un déploiement de vérification.

Le chantier typographique (§4) s'insère entre 1 et 3 : il touche toute l'app,
il vaut mieux le faire quand les tokens existent déjà.

---

## 7. Ce qu'on mesure après livraison

| Indicateur | Pourquoi |
|---|---|
| Taux d'usage de l'éditeur (vendeurs ayant publié un thème) | mesure l'intérêt réel de la fonctionnalité |
| Nombre de boutiques par recette | si tout le monde choisit la même, les gabarits ne servent à rien |
| Conversion boutique (vues → commandes) par thème | un gabarit qui convertit moins doit être corrigé ou retiré |
| Temps de chargement mobile (LCP) des boutiques personnalisées | garde-fou de performance |
| Tickets support liés à l'apparence | garde-fou de complexité |

---

## 8. Risques, et comment ils sont traités

| Risque | Traitement |
|---|---|
| Boutiques illisibles | presets à contraste vérifié, pas de hex libre |
| Mobile cassé | tokens plafonnés, aperçu mobile par défaut, tests à 320 px |
| Lenteur | aucune police ni image en plus, ratios imposés, 6 blocs maximum |
| Cache qui ment | `revalidatePath` + signature de cache + prévisualisation hors cache |
| Fichier monolithique | lot 0 obligatoire avant toute option |
| Support | 4 gabarits, 8 accents, 3 ratios : un nombre fini de combinaisons à documenter |
| Régression SEO | une seule URL par boutique, mêmes balises, seule la présentation change |

---

## 9. Décisions à valider avant que je code

1. **Périmètre v1** : identité + en-tête + structure + cartes produit (lots 1 à 6),
   en repoussant les blocs éditoriaux (lot 8) à une seconde vague ?
2. **Typographie légère** : j'applique l'échelle du §4 **d'abord sur trois écrans**
   (accueil, fiche produit, tableau de bord) pour que tu juges, ou directement
   partout ?
3. **Palier** : la personnalisation complète pour PRO, ou réservée à Enterprise
   comme argument de montée en gamme ?
4. **Recettes** : tu veux les 5 recettes prêtes à l'emploi, ou seulement les
   réglages manuels au départ ?

Tant que ces quatre points ne sont pas tranchés, je ne touche à aucun fichier
de l'application.
