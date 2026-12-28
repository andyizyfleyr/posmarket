# La livraison — où on en est

Ce fichier explique **avec des mots simples** ce qui est déjà en place dans
l'application, ce que le vendeur voit, ce que l'acheteur voit, et ce qui reste à
faire. Le plan technique complet est dans `PLAN_LIVRAISON.md`.

---

## 1. La règle du jeu (décidée ensemble)

| Question | Réponse retenue |
|---|---|
| Qui livre le client ? | **Le vendeur** (lui-même ou son propre livreur). La flotte PosMarket viendra plus tard. |
| Qui empoche les frais de livraison ? | **Le vendeur.** PosMarket ne touche rien sur la livraison. |
| Comment le client paie-t-il ? | Comme aujourd'hui : **mobile money en ligne, ou espèces à la remise**. |

### Un exemple avec des vrais chiffres

Un client commande pour **5 000 F** d'articles dans une boutique qui livre à
Cotonou pour **1 000 F**.

| | Avant | Maintenant |
|---|---|---|
| Le client voit | 5 000 F | **5 000 F d'articles + 1 000 F de livraison = 6 000 F** |
| Le client paie | 5 000 F | **6 000 F** |
| Le vendeur encaisse | 5 000 F | **6 000 F** (5 000 F d'articles + 1 000 F de course) |
| Le chiffre d'affaires « boutique » | 5 000 F | **5 000 F** (les frais de course ne sont pas des articles vendus) |

Si la boutique dit « livraison offerte au-delà de 25 000 F », un panier de
27 000 F part **sans frais de livraison** : c'est le serveur qui le calcule, au
moment de la commande.

---

## 2. Ce que le vendeur peut faire maintenant

Dans **Réglages → Livraison** (nouvel onglet) :

1. **Choisir ses modes** : retrait en boutique et/ou livraison par ses soins.
   Par défaut, la livraison est **fermée** : rien ne change tant que le vendeur
   ne l'ouvre pas.
2. **Régler les délais** annoncés au client (temps de préparation, minimum et
   maximum en minutes).
3. **Offrir la livraison** au-delà d'un montant d'achat (facultatif).
4. **Ajouter ses villes livrées**, une par une, avec : le tarif, un panier
   minimum éventuel, un délai propre à la ville. Une ville se met en pause ou se
   supprime d'un clic.
5. **Écrire une consigne** pour le livreur (« appeler à l'arrivée »…).

Tant qu'aucune ville n'est ajoutée, le client ne voit que « retrait en
boutique » : impossible de promettre une livraison qu'on ne peut pas assurer.

## 3. Ce que l'acheteur voit

À l'étape « Réception » du tunnel d'achat :

- pour **chaque boutique** du panier, deux cases : **Retrait** (gratuit) ou
  **Livraison**, avec le tarif et le délai (« 1 000 F · 60–120 min ») ;
- les champs d'adresse : rue, **ville**, quartier et point de repère pour le
  livreur ;
- le récapitulatif affiche la ligne **Livraison** et le **total à payer** ;
- une note rappelle que les frais se règlent **directement au vendeur**.

Une boutique qui ne livre pas affiche simplement « Cette boutique ne propose que
le retrait en boutique. »

## 4. Ce que le vendeur voit sur ses commandes

- Dans la liste : un badge **Livraison** avec l'étape en cours (« À livrer »,
  « En route », « Livrée »).
- Dans le détail d'une commande : l'adresse complète (cliquable au téléphone),
  les frais à encaisser, le délai annoncé, et deux boutons :
  **l'étape suivante** (« En préparation » → « Prête » → « En cours de
  livraison » → « Livrée ») et **« Client absent / échec »**.
- Marquer « Livrée » termine la commande et enregistre le paiement à la
  livraison comme encaissé, exactement comme le bouton « Marquer livrée »
  d'avant.

## 5. Ce qui reste à faire (dans l'ordre)

Les six chantiers de cette liste sont **faits** (vague 2). Ce qui reste
vraiment ouvert est en fin de tableau.

| # | Chantier | État |
|---|---|---|
| 1 | **Prévenir le client** à chaque étape (notification + e-mail) | ✅ « en route » et « livraison non aboutie » partent d'eux-mêmes, avec le lien de suivi |
| 2 | **Page de suivi publique** `/suivi/<code>` | ✅ sans compte, protégée par un code opaque, aucune donnée d'une autre commande |
| 3 | **Bon de livraison imprimable** (A5) | ✅ bouton « Bon de livraison » sur la commande + bouton Imprimer |
| 4 | **Chiffre d'affaires hors frais de course** | ✅ ventes, panier moyen et courbe calculés sur la marchandise ; les frais apparaissent sur une ligne à part |
| 5 | **Livreur affecté** (flotte, étape 1) | ✅ nom + numéro du livreur sur la commande, visibles par le client ; comptes coursiers et ramassage groupé = V2 |
| 6 | **Paiement à la livraison plafonné** | ✅ réglable par le vendeur ; au-delà du plafond le client paie en ligne (contrôlé aussi côté serveur) |

Reste ouvert, hors de cette vague :

- **Comptes coursiers et ramassage groupé** (la flotte PosMarket elle-même :
  un coursier qui prend plusieurs colis d'un même quartier). Le champ livreur
  actuel est un texte libre, prêt à devenir un lien vers un compte.
- **Preuve de remise** : photo ou code à quatre chiffres signé par le client
  (la colonne `delivery_proof` existe, rien ne l'alimente encore).

---

## 6. Détails techniques (pour mémoire)

- Migration : `drizzle/0066_delivery.sql` — appliquée automatiquement au
  déploiement par `scripts/apply-pending-migrations.mjs`.
- Calcul des frais : `src/lib/delivery.ts` (fonctions pures) et
  `src/lib/delivery-server.ts` (lecture des règles). **Le prix est toujours
  calculé sur le serveur** ; le navigateur n'envoie qu'un souhait
  (`PICKUP` ou `DELIVERY`).
- Le devis d'affichage et la création de commande passent par **la même
  fonction** (`buildMarketplaceCheckout`), donc l'écran et la commande
  enregistrée ne peuvent pas diverger.
- Actions serveur : `src/app/actions/delivery.ts` (réglages vendeur + options
  publiques du panier) et `src/app/actions/orders.ts`
  (`setOrderDeliveryStatusAction`, `assignOrderCourierAction`).
- Migrations 0067 (`orders.tracking_token`) et 0068
  (`orders.delivery_courier_name`, `delivery_courier_phone`), jouées au
  déploiement par `scripts/apply-pending-migrations.mjs`.
- Notifications de livraison : `sendStatusNotifications` dans
  `src/app/actions/orders.ts` traduit un statut logistique en événement
  (`COMMANDE_EXPEDIEE`, `LIVRAISON_ECHEC`…) ; l'e-mail « en route » pointe sur
  la page de suivi, la notification push aussi.
- Contrainte : une commande de deux boutiques peut payer **deux livraisons** —
  c'est voulu, chaque boutique a sa ville et son tarif.
