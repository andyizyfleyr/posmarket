# Plan — formulaire produit de `/inventory/new?type=store`

## 0. Ce que j'ai pu regarder, et comment

La page est derrière l'authentification : pour un visiteur non connecté, `https://posmarket-eight.vercel.app/inventory/new?type=store` renvoie `/login?next=%2Finventory%2Fnew`. Je n'ai donc pas ton écran avec tes données. J'ai analysé **le rendu réel de cette route** dans le code qui la compose — `src/app/(app)/inventory/new/page.tsx` → `ProductFormPage` → `InventoryView` — c'est exactement l'arbre affiché. L'inventaire ci-dessous est donc celui que tu as sous les yeux, ligne par ligne, pour une boutique **Numérique** (2 étapes).

---

## 1. Inventaire de l'écran, tel qu'il apparaît aujourd'hui

### Barre d'étapes
`01 Offre — Nature et identité` · `02 Contenu — Prix et fichier` (le fil d'étapes reste cliquable et le libellé du détail suit la nature : « Formules », « Horaires », « Clés »…).

### Étape 1 — « Ce que vous vendez »
1. **Carte « Ce que vous vendez »** : 8 tuiles (Fichier, Accès, Rendez-vous, Session, Précommande, Location, Licence, Communauté), puis « Bouton affiché sur la boutique » (2 à 3 chips), puis une ligne de promesse.
2. **Nom du Produit** (badge « Requis »).
3. **Catégorie & Rayon** (liste dépendante de la verticale, défaut « Formations & E-books »).
4. **Description** + bouton « Créer une présentation avec images » + « Voir l'aperçu ».
5. **Photos du Produit** (jusqu'à 8).
6. **Fichier du produit** — seulement pour Fichier / Accès / Location / Précommande : dépôt, nom, taille, « Remplacer », avertissement « l'acheteur paierait sans rien pouvoir télécharger ».

### Étape 2 — « Contenu » (titre variable selon la nature)
1. **Prix de Vente** (XOF, obligatoire) + « Rendre gratuit » / « Gratuit ✓ ».
2. *(masqués pour le numérique : stock, code-barres, seuil de stock bas, unité de vente, tarifs de gros, canal de vente, délais de livraison.)*
3. **Bloc de la nature** : formules de durée / jours et horaires + créneau + places / date de sortie + acompte / lien d'invitation + places / stock de clés / montant minimum.
4. **Conditions du fichier** — pour les natures qui livrent un fichier : version, téléchargements autorisés, licence d'utilisation.

### Colonne de droite (desktop)
- **Aperçu avant enregistrement** : vignette, nom, `catégorie • En ligne`, prix, puis `Téléchargement immédiat`.
- **Carte récapitulative** : `Visibilité — Boutique et caisse`, prix.
- **« Un conseil »** : « une description précise et de belles photos… ».

### Pied
`Retour` · `Continuer` (étape 1) / `Enregistrer le produit` (étape 2), plus la barre de progression de téléversement.

---

## 2. Ce qui ne va pas, par gravité

### P0 — ce qui est faux ou promet ce qui n'arrivera pas

| # | Constat | Pourquoi ça compte |
|---|---|---|
| 1 | La carte de droite affiche **« Visibilité — Boutique et caisse »** | Une offre numérique n'est jamais en caisse (elle est forcée en ligne). Le vendeur croit avoir un réglage qui n'existe pas. |
| 2 | L'aperçu affiche **« Téléchargement immédiat »** pour **toutes** les natures | Sur un rendez-vous, une licence ou une communauté, c'est une promesse fausse, au même endroit que le prix. |
| 3 | L'aperçu ne montre **ni le bouton réel ni le prix « à partir de »** | Le vendeur ne voit jamais ce que l'acheteur verra ; avec des formules à 5 000 / 12 000 F, l'aperçu affiche un prix unique trompeur. |
| 4 | **Changer la nature d'un produit déjà vendu n'est pas bloqué** | Écart avec la règle annoncée : la fiche pourrait passer de « fichier » à « rendez-vous » et désorienter les acheteurs suivants (les droits déjà vendus, eux, restent intacts). |

### P1 — friction réelle sur le parcours

| # | Constat | Effet |
|---|---|---|
| 5 | **« Prix de Vente » est ambigu** | Base des formules pour un Accès, montant suggéré pour un prix libre, prix de la séance pour un rendez-vous. Un seul libellé pour trois sens. |
| 6 | **« Rendre gratuit » s'affiche même quand un minimum de prix libre est exigé** | Deux messages contradictoires à l'écran. |
| 7 | Le **fichier se dépose à l'étape 1**, ses **conditions sont à l'étape 2** | Le même sujet est coupé en deux, et le dépôt arrive avant qu'on ait annoncé le prix. |
| 8 | Les **clés de licence** ne peuvent être générées qu'après un premier enregistrement | Il faut enregistrer, rouvrir, générer : deux allers-retours pour une offre simple. |
| 9 | Les 8 tuiles + chips **restent dépliées** après le choix | Écran dense avant même le nom ; on ne voit pas d'un coup d'œil ce qui a été choisi. |
| 10 | L'aperçu ne reprend **pas la nature** ni le verbe | « Rendez-vous · Réserver » n'apparaît nulle part dans la colonne de droite. |

### P2 — finitions

11. Catégorie par défaut « Formations & E-books » imposée à toutes les natures (une location de matériel n'y a pas sa place).
12. « Un conseil » générique (photos/description) — inutile pour un rendez-vous.
13. Aucun état **brouillon / publié** : toute offre numérique est publiée dès l'enregistrement, même incomplète.
14. Deux écritures successives (produit, puis formules/horaires) : si la seconde échoue, le produit existe déjà. L'erreur arrive après coup.

---

## 3. Cible proposée

### Étape 1 — « Votre offre »
- **Nature** : tuiles en 4 colonnes, texte court ; une fois choisie, la carte **se replie** en une ligne `Rendez-vous · Réserver` + `Modifier`, pour laisser la place au nom.
- Nom, catégorie, description, photos.
- **Plus de dépôt de fichier ici** : il part à l'étape 2.

### Étape 2 — titre selon la nature (inchangé : « Vos formules », « Vos disponibilités »…)
- **Prix** avec libellé contextuel : « Prix de la séance », « Prix de la clé », « Prix de base des formules », « Montant suggéré »… et « Rendre gratuit » **masqué** quand un minimum de prix libre existe.
- **Bloc de la nature** (inchangé dans son contenu, déjà conforme).
- **Contenu livré** : dépôt du fichier **et** conditions (version, quota, licence) au même endroit ; pour une licence, champ « générer N clés maintenant » à la création.
- Récapitulatif d'enregistrement : une seule action, avec les trois écritures annoncées (« produit enregistré », « fichier envoyé », « formules enregistrées »).

### Colonne de droite
- Aperçu **fidèle** : nature + verbe (« Rendez-vous · Réserver »), prix réel (fourchette si formules), et la ligne de promesse correspondante (« Créneau à choisir », « Clé livrée après paiement », « Accès 30 jours », « Invitation immédiate »).
- **Visibilité** : « Boutique en ligne » (pas de caisse, pas de choix).
- Conseil contextualisé selon la nature.

---

## 4. Lots de travail

| Lot | Contenu | Fichiers | Poids |
|---|---|---|---|
| **A** | Vérité de l'aperçu et de la visibilité : nature + verbe, prix « à partir de », promesse par nature, « Boutique en ligne » | `InventoryView.tsx` (`previewCard`, aside) | S |
| **B** | Prix contextuel + « Rendre gratuit » conditionnel | `InventoryView.tsx` | S |
| **C** | Fichier déplacé en étape 2 avec ses conditions ; champ « générer N clés » à la création | `InventoryView.tsx`, `DigitalOfferEditor.tsx`, `actions/digital.ts` | M |
| **D** | Repli de la carte « nature » après sélection | `DigitalOfferEditor.tsx` | S |
| **E** | Garde serveur : nature figée après la première vente (duplication) | `actions/inventory.ts` | S |
| **F** | État brouillon/publié pour une offre numérique | schéma + `inventory.ts` + UI | M |
| **G** | Récapitulatif d'enregistrement en trois temps (produit → fichier → formules) | `InventoryView.tsx` | S |

**Ordre conseillé** : A, B, E d'abord (vérité et sécurité, une heure de travail), puis C et D (parcours), F et G si tu les veux.

### Critères d'acceptation
- Sur un rendez-vous, l'aperçu dit « Rendez-vous · Réserver » et « Créneau à choisir » ; aucune mention de téléchargement.
- La visibilité affiche « Boutique en ligne » uniquement.
- Une formule à 12 000 F sur un produit à 5 000 F donne « à partir de 5 000 F » dans l'aperçu.
- Aucun bouton « Rendre gratuit » sur un produit à montant minimum > 0.
- Le dépôt de fichier et ses conditions sont dans la même étape.
- Une fiche vendue au moins une fois ne peut pas changer de nature (message clair, pas d'échec silencieux).
- `npx tsc --noEmit` et `npx next build` propres.

---

## 5. Hors périmètre de ce plan
Refonte visuelle du formulaire, refonte du parcours de photos, gestion des variantes, internationalisation. Et un constat à vérifier séparément : la page de connexion renvoie un titre « leboncoin » dans son en-tête — probablement le nom d'une boutique injecté dans le gabarit, à confirmer.
