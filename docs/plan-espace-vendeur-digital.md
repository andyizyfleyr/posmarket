# Espace vendeur — boutique de produits digitaux

Deux plans, construits sur l'inventaire réel du code (routes `(app)/*`, `src/views/*`, `src/db/schema.ts`, `src/app/actions/checkout.ts`, `src/app/api/digital/[token]/route.ts`).

- **Plan A — fonctionnel** : ce qui manque pour que l'espace vendeur *fasse le travail* d'une boutique de fichiers.
- **Plan B — affichage** : ce qui doit être montré (et ce qui doit disparaître) sur les écrans.

Rien n'est codé à ce stade : c'est une proposition à valider.

---

## 0. Ce qui marche déjà (à ne pas refaire)

| Brique | État | Preuve |
|---|---|---|
| Création d'un produit numérique (2 étapes, sans stock ni variantes) | OK | `InventoryView.tsx` — `digitalForm`, `lastStep = 2` |
| Upload direct navigateur → R2 (URL présignée, ≤ 200 Mo, découpage si CORS absent) | OK | `actions/digital.ts`, `api/seller/digital/*` |
| Remplacement / suppression du fichier | OK | `clearDigitalFileAction` |
| Achat direct d'un fichier (feuille unique, e-mail obligatoire, paiement immédiat) | OK | `StorefrontView.confirmDigitalBuy` |
| Droit de téléchargement créé avec la commande, lié au paiement | OK | `checkout.ts` → `digitalEntitlements` |
| Lien signé `/api/digital/<token>`, refus si non payé / annulé, compteur incrémenté | OK | `api/digital/[token]/route.ts` |
| Lien de téléchargement présent dans l'e-mail de confirmation | OK | `lib/email.ts` — `downloadUrl` |

Ce socle est solide. Ce qui manque est **la boucle de service après-vente** et **la cohérence de l'espace vendeur** (l'interface reste celle d'un commerce physique).

---

# PLAN A — Rendre l'espace vendeur entièrement fonctionnel

## A0. Quatre trous bloquants (P0)

Ces quatre points font échouer le métier, pas le confort. Ils passent avant tout le reste.

### A0.1 — Le vendeur ne voit pas qui a acheté son fichier

**Constat.** `getOrdersForStore` (`src/db/api.ts`, l. 367-425) construit `customer` uniquement si `orders.customer_id` existe. Or l'achat direct d'un fichier passe un téléphone vide (`confirmDigitalBuy`, `phone: ""`), donc `customer_id` reste `NULL` : la jointure `LEFT JOIN customers` ne renvoie rien et `formatOrder` met `customer: undefined`.

Résultat dans `OrdersView` (l. 431-440) : pastille « ? », nom « Client de passage », e-mail « Sans email ».

**Le paradoxe** : l'e-mail *est* enregistré sur la commande (`orders.buyer_email`, écrit par `checkout.ts` l. ~1130), mais il n'est **jamais lu** par la requête des commandes. Le vendeur possède donc l'information sans pouvoir l'afficher — alors que c'est précisément ce qu'il lui faut pour renvoyer un lien.

**Correctif.** Ajouter `buyerEmail` / `buyerPhone` au `select` de `getOrdersForStore`, et dans `formatOrder` faire de `customer` un objet toujours défini : `name: customers.name ?? buyer_email ?? "Acheteur invité"`, `email: customers.email ?? orders.buyer_email`, `phone: customers.phone ?? orders.buyer_phone`. L'`Order.customer` devient optionnel uniquement pour les vieilles commandes sans aucune coordonnée.

- Fichiers : `src/db/api.ts` (select + `formatOrder`), `src/types.ts` (`Order.customer`), `src/views/OrdersView.tsx`.
- Taille : **S**. Aucune migration.
- Critère : une commande de fichier achetée en invité affiche nom + e-mail dans le détail de commande.

### A0.2 — Aucun écran de livraison : impossible de renvoyer, vérifier ou couper un accès

**Constat.** `OrdersView.tsx` n'a aucune action numérique (grep `digital|download|renvoyer` : seul `Download` sert à l'export CSV). Le compteur `digital_entitlements.download_count` et `last_download_at` sont alimentés mais **affichés nulle part** (seule occurrence du champ : la route de téléchargement).

Conséquences concrètes du quotidien :
- un acheteur perd son e-mail → le vendeur ne peut pas renvoyer le lien ;
- un acheteur dit « ça ne marche pas » → le vendeur ne peut pas voir si le fichier a déjà été téléchargé ;
- remboursement / litige → impossible de révoquer l'accès (il faudrait supprimer la ligne en base à la main).

**Correctif.** Une section « Accès numérique » dans le panneau de détail de commande, visible seulement si la commande contient un fichier :

| Information | Source |
|---|---|
| Produit + nom du fichier + poids | `products` |
| E-mail destinataire | `orders.buyer_email` |
| Téléchargements | `download_count` |
| Dernier accès | `last_download_at` |
| Statut | payé / en attente / annulé / révoqué |

Actions : **Copier le lien**, **Renvoyer l'e-mail**, **Révoquer** (nouveau), **Régénérer le lien** (nouveau).

- Nouvelles actions serveur dans `src/app/actions/digital.ts` :
  - `resendDigitalAccessAction(entitlementId)` → reconstruit l'e-mail (voir A0.3) ;
  - `revokeDigitalAccessAction(entitlementId)` → supprime la ligne (le lien meurt immédiatement) ; la commande reste, l'argent aussi ;
  - `rotateDigitalTokenAction(entitlementId)` → nouveau jeton, l'ancien lien meurt.
- Requête : `SELECT` des droits par `order_id`, exposée par `formatOrder` (`digitalAccess`) pour éviter un aller-retour côté client.
- Taille : **M**. Aucune migration (révocation = suppression, expiration = plus tard).
- Critère : depuis une commande, on peut copier le lien, le renvoyer, et constater le nombre de téléchargements.

### A0.3 — L'e-mail part à la commande, pas au paiement (et n'est jamais renvoyé)

**Constat.** `checkout.ts` envoie `CONFIRMATION_COMMANDE` **à la création de la commande** (l. 1329), avec le lien du fichier. Mais `markStorePaymentPaid` (`src/lib/store-payments.ts`, l. 804-826) se contente de passer `payment_status = 'PAID'` : aucun e-mail, aucune notification. Le modèle `RECU_PAIEMENT` existe dans `lib/email.ts` (l. 584) mais **rien ne l'envoie** (grep : aucune occurrence hors des définitions).

Scénario réel avec Mobile Money : la commande part, le mail arrive avec un bouton « Télécharger » qui répond **402 — pas encore réglé**, l'acheteur paie 40 secondes plus tard… et ne reçoit plus jamais rien. Sur un fichier, c'est 100 % de la valeur perdue.

**Correctif.**
1. Nouvel événement `ACCES_FICHIER` (audience : acheteur) : « Votre fichier est prêt », un bouton par fichier, poids, date d'achat, phrase « lien personnel, ne le partagez pas ».
2. Déclenchement **sur passage à `PAID`**, dans `markStorePaymentPaid` (donc pour Kkiapay, FedaPay, FeexPay, SasPay et les webhooks d'un coup) : idempotent (ne pas renvoyer si déjà envoyé → colonne `access_email_sent_at`, cf. migration ci-dessous).
3. `CONFIRMATION_COMMANDE` garde le lien (utile), mais son texte doit dire « le téléchargement s'ouvre dès la confirmation du paiement » quand `payment_status !== 'PAID'`.

- Migration `drizzle/0061_digital_delivery.sql` (+ déclaration dans `scripts/apply-pending-migrations.mjs`) : `digital_entitlements.expires_at timestamptz`, `revoked_at timestamptz`, `access_email_sent_at timestamptz`. Trois colonnes nullables, aucun risque sur l'existant.
- Fichiers : `src/lib/email.ts` (renderer + `EMAIL_EVENTS` sample), `src/types.ts` (`NotificationEvent`), `src/lib/store-payments.ts`, `src/lib/notifications.ts`.
- Taille : **M**. C'est le correctif le plus rentable de tout le plan.
- Critère : une commande payée 30 s après sa création envoie exactement un e-mail « fichier prêt », et un webhook rejoué n'en envoie pas un second.

### A0.4 — La caisse peut vendre un fichier sans créer de droit

**Constat.** `POSView` appelle `createOrderAction` (`src/app/actions/orders.ts`), qui ne contient **aucune** référence au digital (grep : 0 occurrence). Un fichier ajouté à une vente au comptoir produit donc une commande, un chiffre d'affaires… et **aucun jeton**. L'acheteur ne peut jamais télécharger, et rien ne le signale.

**Correctif (deux couches).**
- Masquer entièrement la caisse pour une boutique `business_type = 'digital'` (cf. A2.1) : le cas ne devrait pas exister ;
- Dans `createOrderAction`, refuser explicitement une ligne digitale (`throw new Error("Un produit numérique se vend en ligne : il faut l'e-mail de l'acheteur.")`) — filet de sécurité pour les boutiques mixtes.

- Fichiers : `src/app/actions/orders.ts`, `src/components/Sidebar.tsx`, `src/components/BottomNav.tsx`.
- Taille : **S**.

---

## A1. La boucle de service après-vente complète (P1)

Une fois A0 posé, l'onglet **Commandes** devient l'écran de travail principal d'un vendeur de fichiers. Il lui faut encore :

1. **Filtre « Fichiers »** dans la barre de filtres (aujourd'hui : statut, paiement, recherche). Un clic doit montrer « tout ce qui contient un fichier », payé ou non.
2. **État de livraison** en badge de liste : `En attente de paiement` · `À télécharger (jamais ouvert)` · `Téléchargé (n fois)` · `Révoqué`. Le badge « jamais ouvert » est le seul qui déclenche une action commerciale (relance).
3. **Expiration du lien** (facultatif, par boutique) : `expires_at` alimenté à la création, message dédié dans la route `/api/digital/[token]` (« Ce lien a expiré, demandez-en un nouveau à la boutique ») et bouton **Prolonger** côté vendeur.
4. **Export CSV des droits** (produit, e-mail, date, téléchargements, dernier accès) — la version actuelle n'exporte que les commandes.
5. **Limite de téléchargements** par produit (facultatif) : stockée dans le JSONB `products.settings` (`maxDownloads`, 0 = illimité) pour éviter une colonne, vérifiée dans la route `/api/digital/[token]`. À faire seulement si la limite est réellement demandée : elle crée du support.

---

## A2. Rendre l'espace vendeur *cohérent* avec un catalogue de fichiers (P1)

### A2.1 — Navigation adaptée au type de boutique

Aujourd'hui `Sidebar.tsx` et `BottomNav.tsx` sont figés : **Accueil · Vente (caisse) · Commandes · Stocks · Clients · Abonnement · Réglages**, sans même recevoir `businessType` en props.

Pour un digital pur :
- **retirer « Vente »** (caisse inutilisable, cf. A0.4) ;
- renommer **« Stocks » → « Produits »** (aucun stock, seulement des fichiers) ;
- libellé de section : « Catalogue numérique ».

Implémentation : prop `businessType` depuis `MainLayout` → `Sidebar` / `BottomNav`, un tableau d'entrées filtré. Même traitement pour la visite guidée (`tour-sidebar-pos`).

- Taille : **S**. Effet perçu : énorme (« on ne me propose plus une caisse dont je n'ai pas besoin »).

### A2.2 — Le troisième panneau du tableau de bord est vide de sens

`DashboardView` affiche « Catalogue numérique / Vente sans stock »… mais utilise la liste `lowStock`, qui **exclut** explicitement les produits digitaux (`product.businessType === 'digital' ? false`). Le panneau affiche donc toujours « Vos fichiers se vendent sans limite : rien à réapprovisionner » — un panneau mort.

Ce qu'il devrait contenir, dans l'ordre d'utilité : **fichiers sans fichier** (produit publié, upload oublié → badge « Fichier manquant » existe déjà dans l'inventaire, il suffit de le remonter), puis **fichiers sans aucune vente depuis 30 j**, puis **fichiers jamais vus**.

- Fichiers : `src/views/DashboardView.tsx` (calcul `data` + panneau), `src/app/(app)/dashboard/page.tsx` (nouvelles données, cf. Plan B).
- Taille : **S/M**.

### A2.3 — Fiche produit numérique : les champs qui manquent

Le formulaire digital s'arrête à *nom, catégorie, description, visuel, prix, fichier*. Pour vendre un fichier, il manque :

| Champ | Pourquoi | Coût |
|---|---|---|
| **Licence / conditions d'usage** (texte court ou select : usage personnel, commercial, extension) | la première question d'un acheteur de fichier | S (colonne ou `products.settings`) |
| **Version + date de mise à jour** | justifie un rachat / une mise à jour gratuite | S |
| **Remplacement de fichier = nouvelle version** | aujourd'hui `clearDigitalFileAction` puis re-upload casse le lien perdu de vue | M |
| **Aperçu** (image ou PDF de 2 pages) | convertit, sans donner le fichier | M |
| **Nombre de téléchargements autorisés** | cf. A1.5 | S |
| **Poids + format affichés** | rassure avant l'achat (déjà calculé : `formatFileSize`) | S |

- Fichiers : `InventoryView.tsx` (étape 2), `actions/digital.ts`, `types.ts`, `ProductDetailsView.tsx` (affichage).

### A2.4 — Réglages : un onglet « Fichiers & livraison »

`SettingsView` a 5 onglets (`store`, `user`, `staff`, `promos`, `payments`) et **aucune** option fichier. Il faut y ajouter :

- poids maximal accepté (constante 200 Mo aujourd'hui en dur dans `actions/digital.ts` → réglable, plafonnée par l'infrastructure) ;
- licence par défaut appliquée aux nouveaux produits ;
- expiration des liens (jamais / 7 j / 30 j / 90 j) ;
- e-mail expéditeur des liens (aujourd'hui l'e-mail global de la boutique) ;
- quotas de stockage utilisés (lisible depuis R2 ou une somme des `digital_file_size`).

### A2.5 — Clients : les acheteurs de fichiers n'y sont pas

`CustomersView` lit la table `customers` (créée à partir d'un **téléphone**). Un acheteur de fichier laisse un **e-mail** : il n'apparaît donc jamais dans « Clients », et son `total_spent` n'est jamais mis à jour (`checkout.ts` ne fait l'`UPDATE customers` que si `phone`).

Deux options, par ordre de simplicité :
1. **Vue « Acheteurs »** dans `CustomersView` : agrégation depuis `orders.buyer_email` (nom, e-mail, nb de commandes, total, dernier achat, fichiers possédés) — aucune migration, lecture seule.
2. Créer une ligne `customers` pour les acheteurs e-mail (colonne `email` déjà présente) → réutilise totalement l'existant, mais impose `phone` nullable.

Recommandation : **option 1**, puis basculer si l'on veut relancer par e-mail.

- Taille : **M**.

---

## A3. Confort (P2)

- Recherche par e-mail dans les commandes (aujourd'hui : recherche par n° / nom).
- Filtre « Numérique » dans l'inventaire + colonne « Téléchargements ».
- Duplication d'un produit numérique (créer 5 packs à partir d'un modèle).
- Assistant de partage : lien de la boutique + lien du produit + QR (le bouton « Voir la boutique » existe dans `Navbar`, il manque « Copier le lien »).
- Page « Mes fichiers » côté acheteur (`/mon-compte`) : retrouver un achat sans l'e-mail. Point sensible : c'est aussi ce qui limite les demandes de renvoi.

## A4. Options de croissance (P3, hors périmètre « fonctionnel »)

Codes promo appliqués aux fichiers (le moteur `promos` existe et ignore le digital), packs/bundles, prix libre, abonnement à un catalogue, avis clients sur les fichiers, pages de vente dédiées.

---

# PLAN B — Ce qu'il est le plus utile d'afficher

## B0. Le problème actuel, en une phrase

Le tableau de bord d'un vendeur de fichiers affiche **Ventes · Commandes · Panier moyen · Vues globales** + *Évolution des ventes* + *Meilleures ventes* + *Produits les plus vus* + *Catalogue numérique*.

Trois défauts :
1. **Il ne montre jamais le fichier** : ni téléchargements, ni taux de conversion, ni fichiers dormants. Les deux seules choses qui comptent pour un vendeur de digital (est-ce que mes fichiers se vendent, est-ce que mes acheteurs les récupèrent) sont absentes.
2. **La carte « Vues globales » mélange tout** : `store.views + Σ products.views`, **cumulé depuis toujours**, sans tendance, alors qu'elle est affichée à côté d'un sélecteur « 7 / 30 / 90 jours ». Chiffre faux dans son contexte.
3. **Un panneau mort** (« Catalogue numérique » toujours vide, cf. A2.2) et des concepts sans objet (panier moyen d'un achat unique, alertes de stock).

## B1. Les quatre cartes (remplacement)

| Carte proposée | Définition | Source | Pourquoi celle-là |
|---|---|---|---|
| **Revenus fichiers** | Σ `orders.total` des commandes payées contenant ≥ 1 fichier, sur la période | `orders`, `order_items` | la seule ligne qui compte |
| **Fichiers vendus** | Σ quantités des lignes digitales payées | `order_items` | le volume, distinct du CA (prix hétérogènes) |
| **Téléchargements** | Σ `digital_entitlements.download_count` des droits créés sur la période | `digital_entitlements` | mesure la livraison réelle : un achat non téléchargé = un remboursement/une réclamation en puissance |
| **Taux de récupération** | droits avec ≥ 1 téléchargement ÷ droits créés | `digital_entitlements` | l'indicateur propre au digital : « mes acheteurs arrivent-ils à ouvrir leur fichier ? » — 70 % = problème d'e-mail, pas de produit |

Chacune avec la flèche de tendance déjà implémentée (`trend()` existe) sauf les deux dernières si l'historique manque (le compteur est cumulé : la tendance demande la date, disponible via `created_at` / `last_download_at`).

Variante si l'on veut garder un repère commercial : remplacer « Taux de récupération » par **« Panier moyen »** — mais pour un catalogue où 1 commande = 1 fichier, c'est un chiffre creux. Mieux : **« CA par acheteur »** (commandes / acheteurs distincts par e-mail), qui dit si l'on vend à nouveau aux mêmes personnes.

## B2. Les panneaux (sous les cartes)

Ordre recommandé, du plus actionnable au plus contemplatif :

1. **À traiter maintenant** (nouveau, en haut, pleine largeur, seulement s'il y a quelque chose dedans) :
   - fichiers **payés mais jamais téléchargés** (bouton *Renvoyer le lien*) ;
   - fichiers **sans fichier** (upload oublié) ;
   - commandes **en attente de paiement > 24 h** sur un fichier.
   C'est la seule zone du tableau de bord qui fait *faire* quelque chose.

2. **Évolution des ventes** — conservée telle quelle (elle fonctionne bien), mais avec un second tracé possible : ventes vs téléchargements. À ne faire que si le premier tracé est déjà lu.

3. **Fichiers qui rapportent** (remplace « Meilleures ventes ») : classement par **chiffre d'affaires**, pas par quantité — sur des fichiers à 2 000 et 25 000 FCFA, le classement par unités est trompeur. Colonnes : CA · ventes · vues · **conversion** (ventes ÷ vues). Le nombre de vues existe déjà (`products.views`, cumulé).

4. **Les plus vus** — classement par vues, mais **un fichier qui a déjà vendu garde sa ligne** même si son
   compteur est à zéro (compteur réparé récemment, boutique qui démarre) : sans cela le panneau n'affichait
   qu'un fichier alors que la boutique en vendait trois. Chaque ligne porte ses ventes de la période et ses
   vues cumulées. Les cartes n'ont pas de sous-titre : le titre dit déjà la métrique.

5. ~~**Fichiers dormants**~~ — **retiré le 30/12 à la demande du produit.** Le panneau occupait une
   troisième colonne pour un classement que le vendeur ne pouvait pas actionner : il montrait ce qui ne se
   vend pas, sans geste au bout. Le calcul (`dormant`, filtre « aucune vente payée depuis 30 j ») est partis
   avec lui, pas seulement l'affichage : le tableau de bord n'a plus à parcourir toutes les commandes pour
   une carte que personne ne lisait.

## Compteurs de vues : écriture immédiate

Les incréments de vues étaient accumulés dans une `Map` de module puis écrits par un flush « fire and
forget ». Sur Vercel, l'instance est gelée dès la réponse rendue : le tampon disparaissait avec elle et les
compteurs restaient à zéro — d'où un panneau « Les plus vus » presque vide (et, à l'époque, un panneau
« Fichiers dormants » toujours vide, depuis retiré). Chaque vue unique par session déclenche désormais un
`UPDATE` sur une ligne (clé primaire), attendu avant la réponse : une requête par vue, et la donnée survit
à l'instance.

## B3. Fiche produit / inventaire : les colonnes utiles

Dans la liste des produits, pour un digital, remplacer `Stock` par :

`Fichier (nom + poids)` · `Téléchargements` · `CA` · `Vues` · `Conversion` · `Statut` (en ligne / fichier manquant)

Aujourd'hui la ligne affiche « Sans stock » (utile une fois, inutile ensuite) et le badge « Fichier manquant ».

## B4. Ce qu'il faut retirer ou masquer

| À retirer | Où | Pourquoi |
|---|---|---|
| Entrée **Vente / caisse** | `Sidebar`, `BottomNav`, visite guidée | sans objet, et dangereuse (A0.4) |
| **Alertes de stock**, seuils, variantes, tarifs de gros | Dashboard, `InventoryView` | déjà masqué dans le formulaire, encore visible comme vocabulaire |
| **Vues globales** telle quelle | Dashboard | cumulée, sans période, mélange boutique + produits |
| Mention **« Panier moyen »** | Dashboard | n'a de sens qu'avec un panier |
| Badge **`Shop`** dans le panneau de période quand la boutique est numérique | `DashboardView` (l. ~186 : `selectedVertical !== 'all' ? (selectedVertical === 'food' ? 'Resto' : 'Shop')`) | bug d'affichage : une boutique digitale est étiquetée « Shop » |

## B5. Anatomie de l'écran cible

```
┌ Vue d'ensemble ─────────────────────────────── Période : 30 jours ┐
│ Revenus fichiers   Fichiers vendus   Téléchargements   Récupération│
│ 412 000 FCFA ↗12%        31             27               87 %      │
├────────────────────────────────────────────────────────────────────┤
│ ⚠ À traiter maintenant                                             │
│   • « Pack logo » payé il y a 2 j, jamais téléchargé  [Renvoyer]   │
│   • « Guide 2026 » en ligne sans fichier              [Ajouter]    │
├────────────────────────────────────────────────────────────────────┤
│ Évolution des ventes            (graphe existant)                  │
├───────────────┬────────────────┬───────────────────────────────────┤
│ Fichiers qui  │ Les plus vus   │ Fichiers dormants                 │
│ rapportent    │                │                                   │
│ CA · ventes   │ 340 vues · 2   │ 0 vente sur 30 j                  │
└───────────────┴────────────────┴───────────────────────────────────┘
```

Un seul écran, quatre nombres, une liste d'actions, trois classements. Rien d'autre.

## B6. Ce qu'il faut construire côté données pour l'afficher

| Besoin | Aujourd'hui | Travail |
|---|---|---|
| Droits + compteurs par boutique | table `digital_entitlements` existe | requête agrégée par `store_id` + période |
| Ventes digitales | `order_items` + `products.business_type` | filtre dans la requête des commandes |
| Vues par période | **impossible** (compteur cumulé) | soit afficher un ratio cumulé et l'annoncer, soit table d'événements `product_views` (M, à ne faire que si l'on veut la conversion par période) |
| Fichier manquant | `products.digital_file_name IS NULL` | trivial |
| Jamais téléchargé | `digital_entitlements.download_count = 0 AND payé` | trivial |

Point d'honnêteté : **la conversion « par période » exige une table d'événements**. Sans elle, on affiche « ventes ÷ vues cumulées » — correct mais non comparable d'un mois à l'autre. À trancher (voir §5).

---

## 4. Ordre de livraison recommandé

**Vague 1 — réparer (1 à 2 sessions)**
A0.1 (acheteur visible) · A0.3 (e-mail au paiement) · A0.4 (caisse) · B4 (retirer le bruit) · A2.1 (navigation).
Après cette vague, un vendeur peut identifier ses acheteurs, l'acheteur reçoit son fichier au bon moment, et l'interface ne ment plus.

**Vague 2 — servir (2 à 3 sessions)**
A0.2 (panneau « Accès numérique » : copier / renvoyer / révoquer / compteurs) · B1 + B2 (nouvelles cartes et panneaux) · A2.2 (panneau mort remplacé).

**Vague 3 — vendre mieux (2 à 4 sessions)**
A2.3 (licence, version, aperçu) · A2.5 (acheteurs) · A3 (recherche e-mail, partage) · A2.4 (réglages fichiers) · A1.3/A1.5 (expiration, limite).

## 5. Décisions à prendre avant de coder

1. **Expiration des liens** : jamais, ou paramétrable par boutique ? (impacte la migration `0061` et le message de la route `/api/digital`).
2. **Révocation** : suppression du droit (simple, le lien meurt) ou statut `REVOKED` conservé pour l'historique (plus propre, un champ de plus) ?
3. **Conversion** : ratio cumulé assumé, ou table d'événements `product_views` pour un vrai suivi par période ?
4. **Acheteurs** : vue agrégée depuis `orders.buyer_email` (rapide) ou création de lignes `customers` avec `phone` nullable (plus lourd, réutilise relances et segmentation) ?
5. **Caisse** : masquée pour tout `business_type = 'digital'`, ou seulement si aucun produit physique n'existe ?

---

## 6. État d'implémentation (appliqué)

Tout le plan A et B est en production, sauf trois éléments explicitement laissés de côté (voir plus bas).

| Élément | État | Où |
| --- | --- | --- |
| A0.1 acheteur visible sur la commande | livré | `src/db/api.ts`, `src/app/actions/orders.ts`, `OrdersView.tsx` |
| A0.2 panneau « Accès numérique » (copier / renvoyer / révoquer / compteurs) | livré | `OrdersView.tsx`, `src/app/actions/digital.ts` |
| A0.3 e-mail du lien au paiement (+ idempotence) | livré | `src/lib/digital-delivery.ts`, `store-payments.ts`, `checkout.ts` |
| A0.4 caisse masquée et `/pos` fermé pour une boutique numérique | livré | `Sidebar.tsx`, `BottomNav.tsx`, `src/app/(app)/pos/page.tsx` |
| A1 métadonnées fichier + réglages boutique | livré | `inventory.ts`, `InventoryView.tsx`, `SettingsView.tsx` |
| A2.1 navigation numérique (Commandes / Clients / Fichiers) | livré | `Sidebar.tsx`, `BottomNav.tsx`, onglet « Fichiers » |
| A2.2–A2.4 fiche fichier côté acheteur (licence, version, quota) | livré | `ProductDetailsView.tsx`, `marketplace.ts`, `lightweight-product.ts` |
| A2.5 acheteurs agrégés par e-mail | livré | `loadDigitalBuyersAction`, `CustomersView.tsx` |
| A3 recherche par e-mail, export CSV des droits, expiration paramétrable | livré | `orders.ts`, `export.ts`, `checkout.ts`, `[token]/route.ts` |
| A3 duplication d'une fiche fichier + copie du lien public | livré | `inventory.ts` (`duplicateProductAction`), `InventoryView.tsx` |
| A3 « Mes fichiers » côté acheteur (compte, e-mail perdu) | livré | `loadMyFilesAction`, `src/components/buyer/FilesTab.tsx` |
| B1–B2 cartes et panneaux numériques | livré | `DashboardView.tsx` |
| B3–B5 bruit retiré (stock, caisse, libellés) | livré | `DashboardView.tsx`, `Sidebar.tsx` |
| B6 vue « fichiers » de la liste produits | livré | `InventoryView.tsx` |

### Écarts assumés

- **Aperçu PDF** (A2.3) : non fait. Il suppose un rendu des premières pages côté serveur ; le nom, le poids et le type du fichier suffisent déjà à rassurer.
- **Packs de fichiers** (B6) : non fait — aucune notion de lot dans le modèle de données, cela demande une table dédiée.
- **Prix libre / prix suggéré** : non fait, hors périmètre du plan initial.

### Décisions tranchées (§5)

1. **Expiration** : paramétrable par boutique (`stores.settings.digitalLinkExpiryDays`, 0 = jamais) ; la colonne `expires_at` reste nulle par défaut.
2. **Révocation** : réversible, via `revoked_at` posé ou effacé — la ligne de droit est conservée pour l'historique.
3. **Conversion** : ratio cumulé « ventes ÷ vues », sans table d'événements `product_views`.
4. **Acheteurs** : vue agrégée depuis `orders.buyer_email` (aucune ligne `customers` créée).
5. **Caisse** : masquée dès que `business_type = 'digital'`, quel que soit le catalogue.

---

## 7. Téléchargement côté acheteur & fiabilité des alertes

### Une page, pas un flux

Les liens envoyés (e-mail, WhatsApp, SMS, « copier le lien » du vendeur) pointent désormais vers
`/telechargement/<jeton>` — une page HTTPS qui s'ouvre dans le navigateur, rappelle le produit, la
boutique et la date d'achat, puis propose un bouton avec **barre de progression réelle** (pourcentage
et octets reçus).

- `src/lib/digital-link.ts` : construction unique des adresses (page + flux de repli).
- `src/lib/digital-access.ts` : validité du lien décidée à un seul endroit (payé, annulé, révoqué,
  expiré, quota, fichier absent) et partagée par la page et le flux — les deux ne peuvent plus se
  contredire.
- `src/app/api/digital/[token]/route.ts` : `?stream=1` relaie les octets avec `content-length`
  (le bucket R2 n'expose pas de CORS, une redirection ne donnerait aucun octet à observer) ;
  le compteur n'est incrémenté qu'à la fin du flux, donc un transfert interrompu ne consomme pas
  un téléchargement.
- `src/components/digital/DownloadPanel.tsx` : aucun octet ne part sans clic — un aperçu de lien ou
  un antispam qui ouvre la page ne consomme pas le quota.
- L'e-mail de confirmation ne montre plus de bouton « Télécharger » avant paiement : le lien est
  ajouté par l'e-mail de livraison, au passage à « payé ».

### Une page sobre, calquée sur les pages d'accès des plateformes établies

La première version expliquait trop : garanties, avertissements de fermeture, webview, deux boutons,
deux phrases par état. La refonte ne garde qu'une hiérarchie de trois lignes — **quel fichier**, **le
bouton**, **le droit d'accès** (quota + expiration) en gris — et s'appuie sur quatre règles
observées ailleurs :

- **Un écran, une action.** Comme la page `/d/<token>` de Gumroad ou l'écran post-achat de Lemon
  Squeezy : le produit, un bouton, le reste en second plan. Le bouton unique est en encre (`#002f34`),
  l'orange de marque ne sert plus qu'à l'accent (icône, tuile de fichier).
- **Pas de barre pour un transfert instantané.** NN/g : un indicateur en pourcentage se justifie
  au-delà de ~10 s, une animation courte entre 2 et 9 s, rien en dessous. La barre n'apparaît donc
  qu'après 550 ms, avec un état « Préparation… » de la même hauteur (aucun saut de mise en page) ;
  un fichier de 40 Ko affiche directement « Enregistré ».
- **Un moyen d'arrêter.** « Annuler » reste à côté de la barre (NN/g : un pourcentage sans issue
  enferme l'utilisateur).
- **Des sorties discrètes.** Une seule ligne grise en bas (« Lien personnel · Écrire à la boutique ·
  Mes fichiers ») au lieu du paragraphe de sécurité, du bouton secondaire et du pied de page de
  marque. Les états bloqués tiennent en un titre de trois mots, une phrase, un bouton.

Les messages d'erreur (`DIGITAL_ACCESS_MESSAGE`) suivent la même contrainte — titre court + une
phrase d'action — et restent partagés par la page et le flux de repli, qui ne peuvent donc pas
diverger.

### « À traiter maintenant », recalculé

La carte n'existe que tant qu'il reste un blocage : dès que le dernier cas est réglé, elle disparaît
du tableau de bord au lieu d'y rester en vert (« tout va bien »). Un bandeau de réussite permanent
occupe la place des chiffres et finit par ne plus être lu ; seule la confirmation de l'action qui
vient d'être faite reste affichée, le temps de la session.

L'ancien bloc était faux : il filtrait sur la période affichée, comptait « payé, jamais téléchargé »
comme un blocage (un acheteur qui a reçu son lien il y a dix minutes n'est pas bloqué), lisait des
commandes déjà tronquées côté client, et n'offrait aucune action de réparation.

Il est maintenant calculé côté serveur (`digitalDeliveryAlerts`), indépendamment de la période, avec
le total exact (`count(*) over ()`) et un échantillon borné :

| Cause réelle | Requête | Action proposée |
| --- | --- | --- |
| Commande payée sans aucun droit | EXISTS fichier + NOT EXISTS droit | **Créer le lien** (`grantMissingDigitalAccessAction`) |
| Droit payé, e-mail jamais parti | `access_email_sent_at IS NULL` | **Envoyer le lien** |
| Fiche en ligne sans fichier | `digital_file_key` vide | **Ajouter le fichier** |
| Lien expiré | `expires_at < now()` | **Prolonger 30 j** |
| Quota épuisé | `download_count >= max` | **5 de plus** (`max_downloads` par achat) |
| Paiement en attente > 24 h | non payé, non annulé | **Ouvrir** (lien profond `?order=`) |

« Lien reçu, jamais ouvert après 48 h » sort du blocage et devient une section commerciale
« Acheteurs à relancer », avec renvoi en un clic.

Nouvelle migration `0062_digital_entitlement_quota.sql` : `digital_entitlements.max_downloads`
(quota propre à un achat, sinon celui du produit).
