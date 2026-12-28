# Personnalisation de la boutique — version 2

> **Statut : implémenté (lots L0 → L9).** La v1 reste lisible : tout document
> enregistré avant la v2 est traduit à la lecture (`normalizeAppearance`), sans
> migration de données. L'état livré et les règles de maintenance sont décrits
> dans `docs/APPARENCE.md`.
>
> Document de décision, pas une liste de fonctionnalités : chaque option est
> accompagnée de son coût, de son garde-fou et de ce qu'elle remplace.

---

## 1. Où en est la v1, et pourquoi elle ne peut pas juste « grossir »

La v1 est un **gabarit unique avec neuf réglages** : accent, fond, typographie,
angles, densité, en-tête, grille, cartes, blocs. Le vendeur choisit une
combinaison ; la structure de la page ne change pas.

C'est le bon modèle pour 9 réglages. Il ne tient pas pour 60.

| Contrainte mesurée aujourd'hui | Ce qu'elle bloque |
| --- | --- |
| Éditeur = un formulaire de **783 lignes** | Ajouter 50 options donne 3 000 lignes de formulaire, illisible sur téléphone |
| `StorefrontView.tsx` = **5 916 lignes** | L'accueil de boutique est un gabarit codé en dur : aucune section ne peut être déplacée, ajoutée, masquée |
| `blocks` = 4 types, position fixe | Un vendeur ne peut pas dire « mes best-sellers d'abord, mon histoire ensuite » |
| Aucune donnée de page produit dans le thème | La fiche produit, là où l'argent se fait, reste identique pour tous |
| Pas d'historique | Un vendeur qui casse sa vitrine n'a aucun retour arrière |

**Le saut de la v2 n'est donc pas « plus d'options ». C'est passer d'un gabarit
paramétrable à une boutique composable :** des sections ordonnables et
typées, un contenu qui appartient au vendeur, deux pages réellement
personnalisables (boutique et fiche produit), et une gouvernance (brouillon,
historique, retour arrière).

C'est aussi la condition pour que « beaucoup plus de personnalisations » ne
devienne pas « beaucoup plus de bugs » : tant que la structure est codée en dur,
chaque nouvelle option est un nouveau cas particulier dans un fichier de
6 000 lignes.

---

## 2. Cinq principes non négociables

1. **Des presets, jamais du CSS libre.** Une couleur libre, un dégradé, une
   police, un `border-radius` en pixels : tout passe par un preset dessiné et
   validé. C'est ce qui garantit qu'aucune boutique ne peut être illisible,
   lente ou cassée sur un téléphone à 60 000 FCFA.
   *Seule exception v2 : accent libre, mais recalculé côté serveur jusqu'à
   atteindre 4,5:1.*
2. **Une source unique.** `normalizeAppearance` reste le seul juge, et il ne
   jette jamais. Toute option ajoutée doit avoir une valeur par défaut qui
   reproduit **exactement** le rendu existant : une boutique qui ne touche à
   rien ne doit pas voir un pixel bouger.
3. **Le thème est une donnée, pas du code.** Un objet `appearance` publié,
   lu en une requête, traduit en variables CSS. Aucune feuille de style générée
   par boutique, aucun HTML arbitraire, aucune requête supplémentaire au rendu.
4. **Budget de performance explicite.** Une boutique personnalisée ne doit pas
   coûter plus cher qu'aujourd'hui : ≤ 15 Ko de JS supplémentaire, ≤ 2 Mo
   d'images au premier écran, aucun blocage du rendu, CLS < 0,1.
5. **Réversible.** Brouillon, aperçu, historique, retour arrière. Une
   personnalisation qu'on ne peut pas défaire est une personnalisation qu'on
   n'ose pas utiliser.

---

## 3. Modèle de données v2

`stores.appearance` reste le document publié, `appearance_draft` le brouillon.
La v2 ajoute une **version** et une **arborescence de sections** :

```ts
StoreAppearance {
  v: 2

  identity: {
    accent: 16 presets | 'custom'
    customAccent?: '#RRGGBB'      // recalculé serveur (contraste)
    surface: 'white' | 'paper' | 'mist' | 'stone'
    type: 'compact' | 'regular' | 'ample'   // échelle, pas graisse seule
    font: 'sans' | 'serif' | 'compact'
    radius: 'soft' | 'sharp' | 'square' | 'pill'
    density: 'compact' | 'comfortable' | 'airy'
    motion: 'off' | 'subtle'
  }

  header: {
    template: 6 gabarits            // profile, banner, editorial, minimal, split, showcase
    coverHeight, coverOverlay, logoShape
    tagline, announcement            // bandeau d'annonce, 1 ligne
    badges[], menu[]                 // menu boutique : liens + ancres internes
  }

  layout: {
    showAbout, showStats, showSocials
    desktopColumns 3-6, mobileColumns 1-2
    catalogue: 'grid' | 'list'
    stickyBuyBar: boolean
  }

  card: { ratio, cta, strikePrice, meta, stockBadge, badgeStyle }

  sections: StoreSection[]           // 12 maximum, ordonnées, visibles
  productPage: { gallery, stickyCta, trustBlock, related, descriptionPosition }

  trust:   { whatsapp, delivery, delay, returns, hours, payments[], mapUrl }
  social:  { testimonials[], pressLogos[] }
  seo:     { title, description, ogImage }

  pages:   { about, faq }            // contenus courts, réutilisés par les sections
}
```

`StoreSection` = `{ id, type, visible, payload }`. Douze types :

| Type | Contenu | Remplace en v1 |
| --- | --- | --- |
| `hero` | 1 à 5 visuels, titre, CTA | — (nouveau) |
| `selection` | 12 produits choisis, titre, 2-6 colonnes | — |
| `categories` | grille des catégories réellement vendues | — |
| `text` | titre + paragraphe (400 car.) | `text` |
| `image` | visuel 16:9 + légende | `image` |
| `gallery` | 3 à 6 visuels | `gallery` |
| `promo` | bandeau + compte à rebours facultatif | `promo` |
| `testimonials` | 3 avis choisis parmi les vrais avis | — |
| `faq` | 5 questions/réponses | — |
| `payments` | moyens de paiement acceptés | — |
| `hoursMap` | horaires + lien carte | — |
| `whatsappCta` | bouton de contact large | — |

**Compatibilité.** `normalizeAppearance` accepte `v:1` et le traduit : `blocks`
devient `sections`, les quatre types existants gardent leur charge utile, header,
layout et card sont renommés sans perte. Aucune migration de données : la
traduction se fait à la lecture **et** à l'écriture (le document est réécrit en
v2 dès la première publication).

**Pourquoi du jsonb et pas des tables.** Un document fait ~8 Ko, se lit avec la
boutique, se publie atomiquement et se versionne par copie. Une table de
sections imposerait 4 requêtes et des états intermédiaires incohérents pour un
gain nul à cette échelle. La question se posera le jour où un vendeur voudra une
**page collection partageable** : ce sera une table, pas une extension du jsonb.

**Historique.** Nouvelle table `store_appearance_versions` (`store_id`,
`appearance`, `label`, `created_by`, `created_at`), 10 versions conservées,
purgées au-delà. Le document principal reste léger ; un retour arrière est un
`UPDATE` depuis la version choisie.

---

## 4. Catalogue complet des personnalisations

Légende : **P** = PRO et ENTERPRISE · **E** = ENTERPRISE seulement ·
◆ = existe en v1 et évolue.

### 4.1 Identité

| Option | v1 | v2 | Plan |
| --- | --- | --- | --- |
| Accents | ◆ 8 | **16** (+6 neutres profonds, +2 chauds sobres) | P |
| Accent libre | — | sélecteur, recalculé jusqu'à 4,5:1, refus si impossible | E |
| Fonds | ◆ 3 | **4** (+ `stone`, gris chaud) | P |
| Typographie | ◆ 2 graisses | **3 échelles** : compacte / régulière / ample (tailles de base 15/16/17 px) | P |
| Police | — | 3 piles : sans (par défaut), serif, compacte — **aucun téléchargement** | E |
| Angles | ◆ 3 | **4** (+ `pill`, tout en capsule) | P |
| Densité | ◆ 2 | **3** (+ aérée) | P |
| Animations | — | sobre (défaut) / aucune — respecte `prefers-reduced-motion` | P |

### 4.2 En-tête et navigation

| Option | v2 | Plan |
| --- | --- | --- |
| Gabarits | ◆ 4 → **6** : `split` (logo à gauche, accroche à droite) et `showcase` (grand visuel plein cadre, texte en surimpression) | P |
| Hauteurs de couverture | 3 → **4** | P |
| Voile sur couverture | aucun / léger / dense (lisibilité du texte) | P |
| Forme du logo | rond / arrondi / carré | P |
| Bandeau d'annonce | 1 ligne, fond accent ou encre, fermable | P |
| Menu de boutique | jusqu'à 5 entrées : sections internes, catégories, WhatsApp, page à propos | P |
| Bio, compteurs, réseaux | ◆ affichage indépendant | P |
| Badges de réassurance | ◆ 5 → **8** (dont « Paiement sécurisé », « Retrait en boutique », « Sur commande ») + 2 personnalisables (16 car.) | P |

### 4.3 Sections (le cœur de la v2)

| Option | v2 | Plan |
| --- | --- | --- |
| Nombre de sections | 12 | P |
| Ordre | glisser-déposer + flèches clavier | P |
| Visibilité | œil (masquer sans supprimer) | P |
| Duplication | oui | P |
| Types | 12 (cf. §3) | P / `hero` E |
| Sélections de produits | 12 produits choisis, recherche, réordonnancement | P |
| Compte à rebours | 1 par boutique, date + fuseau, dégrade en texte neutre une fois passé | P |
| Images de sections | dépôt direct, compression client, quota 20 images | P |

### 4.4 Catalogue

| Option | v2 | Plan |
| --- | --- | --- |
| Grille / liste | liste = 1 colonne avec description courte | P |
| Colonnes | ◆ 1-2 mobile, 3-5 → **3-6** desktop | P |
| Ratio de carte | ◆ 3 → **4** (+ `2:3` mode portrait boutiques de mode) | P |
| CTA carte | ◆ 3 | P |
| Badge de stock | « Plus que X », « Épuisé », aucun | P |
| Prix barré, méta | ◆ | P |
| Filtres visibles | catégories en pastilles, tri (prix, nouveautés, populaires) | P |
| Infini / pagination | « Voir plus » (par défaut) ou pagination | P |

### 4.5 Fiche produit (nouveau terrain)

| Option | v2 | Plan |
| --- | --- | --- |
| Galerie | empilée (défaut) / carrousel plein écran | P |
| Barre d'achat | collante en bas sur mobile (recommandé) ou statique | P |
| Bloc de réassurance | livraison, retour, WhatsApp sous le prix | P |
| Description | onglets (Description / Livraison / Avis) ou empilée | P |
| Produits liés | même catégorie, même boutique, ou sélection manuelle | P |
| Thème appliqué | identité de la boutique sur `/product/{slug}` | P |

### 4.6 Confiance et preuve sociale

| Option | v2 | Plan |
| --- | --- | --- |
| WhatsApp | ◆ lien `wa.me` | P |
| Livraison / délai | ◆ textes libres | P |
| Politique de retour | ◆ affichée dans l'en-tête | P |
| Horaires | 7 lignes + « ouvert maintenant » calculé côté client | P |
| Moyens de paiement | cases à cocher (Mobile Money, espèces, carte, virement) | P |
| Carte | lien Maps (pas d'iframe : poids et cookies) | P |
| Avis en vedette | 3 avis réels choisis, jamais inventés | P |
| Logos presse | 4 visuels maximum | E |

### 4.7 SEO et partage

| Option | v2 | Plan |
| --- | --- | --- |
| Titre et description meta | 60 / 155 caractères, préremplis | P |
| Image de partage | générée depuis la couverture + logo + nom (`opengraph-image` par boutique) | P |
| Aperçu | rendu WhatsApp/Facebook dans l'éditeur | P |
| Données structurées | `Store` + `AggregateRating` déjà présents → inchangés | — |

### 4.8 Gouvernance

| Option | v2 | Plan |
| --- | --- | --- |
| Brouillon | ◆ | P |
| Aperçu partagé | lien signé, 7 jours, lecture seule | P |
| Historique | 10 versions, restauration en un clic | P |
| Publication programmée | date + heure (Black Friday, rentrée) via le cron existant | E |
| Permission équipe | `APPEARANCE_MANAGE` (propriétaire + membres autorisés) | P |
| Journal | qui a publié quoi, quand | P |

**Total : ~70 options réglables, 12 types de sections, 3 pages thémées.**

---

## 5. L'éditeur v2 (réécriture, pas extension)

Le formulaire actuel ne peut pas absorber 70 options. La v2 passe à un éditeur
à trois zones, le modèle des constructeurs de sites, mais sans la complexité :

```
┌──────────────┬──────────────────────────┬─────────────────┐
│ Sections     │  Aperçu réel             │  Réglages du    │
│              │  [Boutique][Produit]     │  bloc choisi    │
│ ▸ Identité   │  [Mobile][Ordinateur]    │                 │
│ ▸ En-tête    │                          │  Gabarit        │
│ ▸ Sections   │  (composants réels,      │  Hauteur        │
│   · Hero   ⇅ │   pas une maquette)      │  Voile          │
│   · Sélection│                          │                 │
│   · Avis   👁 │                          │                 │
└──────────────┴──────────────────────────┴─────────────────┘
  ● Brouillon enregistré   ↶ ↷   [Publier · 3 changements]
```

- **Arborescence** à gauche : identité, en-tête, sections ordonnables,
  catalogue, fiche produit, confiance, SEO. Rien d'autre.
- **Inspecteur** à droite : uniquement les réglages du bloc sélectionné. C'est
  ce qui permet 70 options sans jamais afficher 70 champs.
- **Aperçu** au centre : les vrais composants, deux pages, deux tailles.
  Cliquer un élément de l'aperçu sélectionne le bloc correspondant.
- **Auto-enregistrement du brouillon** (800 ms d'inactivité), état visible.
  « Publier » n'enregistre pas un formulaire : il publie un document.
- **Annuler / rétablir** local (20 pas, ⌘Z / Ctrl+Z) et **diff de publication** :
  « accent Forêt, 2 sections déplacées, 1 FAQ ajoutée ».
- **Garde-fous en direct** : contraste insuffisant, image > 2 Mo, 6 sections
  au-dessus de la ligne de flottaison, aucun visuel de couverture.
- **Reprise** : le brouillon existant est rouvert tel quel, jamais écrasé par
  l'apparence publiée.

---

## 6. Garde-fous techniques

| Risque | Mesure |
| --- | --- |
| Boutique illisible | Contraste AA recalculé côté serveur à chaque écriture, pas seulement dans l'éditeur |
| Injection | Aucun HTML interprété ; textes plafonnés ; URL `http(s)` ou chemin interne ; SVG refusé au dépôt (XSS) ; `srcset` servi par `/api/image` |
| Images lourdes | Compression client à 1 600 px, WebP, quota 20 images/boutique, purge des objets orphelins au retrait d'un bloc |
| Vitrine lente | Sections sous la ligne de flottaison montées en différé ; un seul carrousel ; `sizes` correct ; budget JS +15 Ko vérifié au build |
| Données périmées | `appearance_updated_at` + `revalidatePath('/{slug}')` + tag `marketplace` + version de cache client (v4) |
| Produit supprimé dans une sélection | Résolution à l'affichage, l'identifiant manquant est ignoré, jamais d'erreur |
| Accessibilité | Cibles tactiles ≥ 44 px, focus visible, `alt` obligatoire pour les visuels de section, animations coupées si `prefers-reduced-motion` |
| Abus | Publication limitée (10/heure/boutique), journal des publications |

---

## 7. Lots, dans l'ordre

| Lot | Contenu | Dépend de | Charge |
| --- | --- | --- | --- |
| **L0** | Socle : `v:2`, migration v1→v2, tokens étendus, thème branché sur **fiche produit** et panier | — | 3 j |
| **L1** | Éditeur v2 : arborescence, inspecteur, aperçu deux pages, autosave, undo, diff | L0 | 6 j |
| **L2** | Identité 2 : 16 accents, accent libre (E), 4 fonds, 3 échelles, 3 polices, `pill`, 3 densités, animations | L1 | 3 j |
| **L3** | En-tête 2 : 6 gabarits, voile, formes de logo, bandeau d'annonce, menu, 8 badges | L1 | 4 j |
| **L4** | Sections : 12 types, ordre, visibilité, duplication, sélections de produits, dépôt d'images R2 | L1 | 7 j |
| **L5** | Catalogue et fiche produit : grille/liste, filtres, galerie, barre collante, produits liés | L0, L4 | 5 j |
| **L6** | Confiance : horaires, moyens de paiement, carte, avis en vedette, FAQ | L4 | 4 j |
| **L7** | SEO et partage : meta, OG par boutique, aperçu réseaux | L3 | 2 j |
| **L8** | Gouvernance : versions, restauration, publication programmée (E), permission équipe, journal | L0, L1 | 4 j |
| **L9** | Finition : a11y, budget de perf, tests, `docs/APPARENCE.md` v2, plan de retour arrière | tous | 3 j |

**≈ 41 jours de travail**, soit 8 semaines à temps partiel. Livrable utile dès
**L4** (boutique composable) ; L5 est le lot qui rapporte le plus de
conversions.

Chaque lot est déployable seul et laisse la vitrine dans un état cohérent.

---

## 8. Décisions à valider

1. **Accent libre (sélecteur de couleur) ou palette de 16 seulement ?**
   *Recommandation : palette pour tous, sélecteur libre réservé ENTERPRISE, avec
   recalcul serveur jusqu'au contraste AA.* Une couleur libre non contrôlée est
   la première cause de boutique illisible.
2. **Trois piles de polices sans téléchargement, ou une seule famille ?**
   *Recommandation : trois piles système (sans / serif / compacte), zéro octet
   ajouté.* Télécharger une police coûte 40 à 120 Ko et un FOUT visible.
3. **Plafond de 12 sections et 20 images.** *Recommandation : oui.* Au-delà, la
   page devient un catalogue imprimé et le budget de performance saute.
4. **Sélections de produits dans l'apparence (jsonb) ou table dédiée ?**
   *Recommandation : jsonb en v2.* Table dédiée seulement si vous voulez des
   **pages collection partageables** (`/{slug}/c/{collection}`) — c'est un
   chantier séparé.
5. **Publication programmée ?** *Recommandation : oui, ENTERPRISE, via le cron
   déjà en place.* C'est peu de code et beaucoup de valeur commerciale
   (Black Friday, rentrée).
6. **Réécrire l'éditeur ou l'étendre ?** *Recommandation : réécrire.* Le
   formulaire actuel est à 783 lignes pour 9 domaines ; il en faudrait 3 000
   pour 70 options. ~40 % du budget du lot L1 est là, et c'est ce qui rend la
   suite possible.

---

## 9. Hors périmètre v2 (et pourquoi)

- **CSS/HTML libre** : XSS, exfiltration de session, boutiques cassées. Refusé
  définitivement, pas reporté.
- **Thème sombre de boutique** : doubler chaque couleur, chaque état, chaque
  image ; coût de maintenance supérieur au bénéfice, tant que la v2 n'a pas
  stabilisé ses composants.
- **Constructeur de pages libre (placement x/y)** : incompatible avec le mobile
  d'abord et avec un budget de performance.
- **Domaine personnalisé** : certificat et DNS par boutique ; sujet
  d'infrastructure, pas de personnalisation.
- **A/B testing de thème** : prématuré sans volume de trafic suffisant par
  boutique ; à revoir quand les boutiques dépasseront quelques milliers de
  visites/mois.

---

## 10. Ce qui dira si la v2 a réussi

| Indicateur | Aujourd'hui | Cible à 3 mois |
| --- | --- | --- |
| Boutiques ayant publié une apparence | à mesurer (v1 récente) | ≥ 40 % des boutiques actives |
| Sections utilisées par boutique | 0 (blocs fixes) | ≥ 3 |
| Taux de conversion des boutiques personnalisées | référence | ≥ +10 % vs non personnalisées |
| Temps de chargement boutique (LCP mobile, 4G) | référence | pas de dégradation > 5 % |
| Retours « je ne retrouve plus mon réglage » | — | 0 |

---

## 11. Prochaine étape

Valider (ou amender) les six décisions du §8. Dès validation, j'exécute **L0 et
L1** en premier — socle et éditeur — parce que tout le reste s'y branche, et je
livre L4 (boutique composable) avant les finitions.
