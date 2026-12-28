# Marketing vendeur — Version 2

> Plan à valider avant toute ligne de code. Rien n'est implémenté à ce stade.
> Complète `PLAN_MARKETING_VENDEURS.md` (la V1, livrée et en production).

---

## 1. Où on en est (V1, en ligne)

Les dix systèmes existent, s'activent et se règlent depuis **Réglages → Marketing** :
parrainage, vitrine/QR, paliers, ventes flash, packs, offre à faire, relance, avis,
VIP, abonnement. Les remises sont calculées côté serveur, les récompenses sont des
**coupons** (jamais un solde), et couper un système arrête net ses effets.

Ce que la V1 fait **bien** : le socle. Un interrupteur, des bornes, un journal de
mesure, un calcul de commande honnête, et zéro dette monétaire.

### Les dettes de la V1, à dire franchement

Certains réglages sont aujourd'hui **enregistrés mais inertes** : l'écran les
affiche, le serveur ne les lit pas encore. Le code a été livré en priorité sur les
mécaniques de paiement ; ces réglages restent à brancher.

| Réglage V1 | Ce qu'il devrait faire | État réel |
| --- | --- | --- |
| Relance « panier 24 h » / « 72 h » | envoyer un rappel après un panier abandonné | **inerte** — la relance actuelle part d'un bouton côté acheteur, une seule fois, sans coupon |
| Remise du 2ᵉ rappel (%, validité) | joindre un coupon au 2ᵉ message | **inerte** |
| Flash « prévenir les clients » | notification au démarrage de la vente | **inerte** |
| Textes des messages | personnaliser WhatsApp / e-mail / push | **absent** (les textes sont codés en dur) |
| Coupons « personnels » | un coupon nominatif, à usage unique | **trou de sécurité** : le code est unique mais **utilisable par n'importe qui** qui le voit |

Trois promesses de la V1 ne sont pas encore visibles : **l'image de partage** (le
QR seul est là), la **vitrine de preuves** d'avis, et le **paiement en un tap** du
prix négocié.

**La V2 commence par ça.** Pas de nouvelle fonctionnalité tant que ces cinq points
ne sont pas vrais.

---

## 2. Le principe de la V2

Une seule règle guide chaque ajout : **le vendeur doit pouvoir répondre à « et
après ? »**. La V1 dit « vous pouvez activer un palier ». La V2 doit dire « voici
combien ce palier vous a rapporté, et voici le suivant à essayer ».

Trois axes, dans cet ordre :

1. **Rendre vrai ce qui est réglable** (dettes ci-dessus).
2. **Donner du relief** à chaque système : une variation utile, pas dix options.
3. **Mesurer et décider** : chaque système dit ce qu'il a coûté et ce qu'il a
   rapporté, et propose un réglage suivant.

Et une contrainte non négociable, héritée de la V1 : **aucun solde, aucun retrait,
aucune dette monétaire**. Tout ce qui récompense reste un coupon.

---

## 3. Lot 0 — Les dettes (2,5 jours)

À faire avant tout le reste. Aucun écran nouveau, mais la V1 devient honnête.

### 3.1 Coupons nominatifs (1 jour)

Aujourd'hui, un code de parrainage envoyé par e-mail peut être recopié et utilisé
par dix personnes. Correctif :

- `coupons.owner_phone` / `owner_user_id` : le coupon n'est valable que pour ce
  client (le tunnel compare le téléphone de la commande).
- `coupons.single_use`, `used_count`, `max_uses` : un coupon de parrainage ne sert
  qu'une fois.
- `coupons.min_order` : « −1 000 F dès 5 000 F d'achat », pour éviter le coupon qui
  vide un panier à 500 F.
- `coupons.system` + `coupons.label` : savoir d'où vient la remise (« parrainage »,
  « avis », « VIP »), donc la compter par système.
- Bloc **« Mes remises »** dans l'espace acheteur : le client voit ses coupons, leur
  expiration, et peut les copier.

*Exemple concret :* Awa parraine Fatou. Fatou paie 12 000 F. Awa reçoit un coupon
de 1 000 F **lié à son numéro**, valable 60 jours, utilisable une fois dès 5 000 F
d'achat. Si le code fuite, il ne sert à personne d'autre.

### 3.2 Relance panier réelle (1 jour)

- Détection serveur d'un panier abandonné (l'article est resté dans un panier
  identifié par téléphone, sans commande).
- Étape 1 : rappel sobre après ~24 h, **seulement si** l'article est toujours en
  stock et au même prix (pas de promesse fausse).
- Étape 2 : rappel à ~72 h **avec le coupon** réglé par le vendeur (%, validité),
  nominatif et à usage unique.
- On ne relance jamais un client qui a commandé entre-temps, ni deux fois le même
  panier.
- Plafond existant respecté : 3 messages par client et par mois, tous systèmes
  confondus.

*Note technique :* le cron actuel tourne une fois par jour. Les relances partent
donc par vagues quotidiennes (fin de matinée), pas à l'heure près. Si le plan
Vercel limite la fréquence, on déclenche le job au premier trafic de la journée
(« ordonnanceur paresseux ») — à vérifier au moment du lot, sans changer l'UX.

### 3.3 Notification de vente flash (0,5 jour)

Brancher `flash.notifyPush` : au démarrage d'une vente flash, un message aux
clients qui ont accepté les nouvelles, avec le compte à rebours. Un seul envoi par
vente, jamais de rappel.

---

## 4. Lot 1 — Textes et contrôle du vendeur (2 jours)

### 4.1 Textes personnalisables

Chaque système gagne un bloc « Messages » : objet + corps + variables
`{client}`, `{boutique}`, `{remise}`, `{lien}`, `{article}`. Aperçu WhatsApp et
e-mail côte à côte, avant activation. Textes par défaut fournis, jamais vides : un
vendeur qui n'y touche pas garde le message actuel.

*Pourquoi c'est structurant :* c'est la demande explicite « tous ses paramètres,
y compris les textes ». Et c'est ce qui fait la différence entre un message qui
ressemble à du spam et un message qui ressemble au vendeur.

### 4.2 Heures calmes et désinscription

- Plage d'envoi (par défaut 8 h – 21 h, réglable) : aucun message la nuit.
- Lien de désinscription en un tap sur chaque message marketing, respecté
  immédiatement et visible dans l'écran vendeur (« 3 clients ont demandé à ne plus
  recevoir de relances »).
- Compteur transparent : « ce client a reçu 2 messages ce mois-ci (plafond 3) ».

---

## 5. Lot 2 — Les dix systèmes, en relief (9 jours)

Pour chaque système : ce que la V1 fait, ce que la V2 ajoute, les nouveaux
réglages, un ordre de grandeur en FCFA, et le coût.

### 1. Parrainage — 1,5 jour

**V1 :** un lien par client, remise parrain/filleul, plafond mensuel, récompense au
paiement.
**V2 :**
- condition d'éligibilité : le filleul doit avoir commandé **au moins X F** (par
  défaut 5 000 F) — fini les parrainages à 500 F ;
- récompense **progressive** : 2ᵉ filleul = bonus, 5ᵉ = bonus (2 crans réglables) ;
- remise en F **ou** en % au choix du vendeur ;
- expiration de la récompense réglable (30/60/90 jours) ;
- **espace client « Mon parrainage »** : lien, nombre de filleuls, gains, statut.

*Exemple :* 1 000 F par filleul, +2 000 F au 5ᵉ. Cinq filleuls à 8 000 F de panier
moyen = 40 000 F de CA amené, 7 000 F de remises émises (17,5 %).

### 2. Vitrine & QR — 2 jours

**V1 :** QR de la boutique, liens tracés par canal, visites et ventes comptées.
**V2 :**
- **image de partage** générée serveur (1080 × 1080 : logo, nom, 3 articles, QR) —
  prête pour le statut WhatsApp, téléchargeable ;
- **aperçu de lien** (Open Graph dynamique par boutique) : partager donne une
  vignette, pas une URL nue ;
- **campagnes nommées** : « Flyer marché Dantokpa », « Statut du 12/12 », avec
  période et comparaison entre canaux ;
- message de partage prérempli (« Regarde ma boutique… »).

*Exemple :* un flyer imprimé à 40 exemplaires, 12 scans, 3 commandes à 6 000 F =
18 000 F. Le vendeur voit « flyer : 12 visites, 3 commandes, 18 000 F » et sait
s'il réimprime.

### 3. Paliers — 1,5 jour

**V1 :** 2-3 paliers sur le sous-total, + seuil de livraison offerte, jauge au panier.
**V2 :**
- paliers **conditionnels** : une catégorie, un premier achat, ou certains jours ;
- jusqu'à **5 paliers** ;
- palier **cadeau** (« dès 30 000 F, un savon offert ») à côté du palier remise ;
- jauge affichée aussi **sur la boutique**, pas seulement dans le panier ;
- texte du palier personnalisable (« Plus que 2 000 F pour la livraison offerte »).

*Exemple :* panier moyen 6 000 F. Palier 10 000 F → −5 % : 22 % des clients
ajoutent un article, +700 F par panier concerné. Coût de la remise : 500 F. Marge
nette positive dès que le panier ajouté dépasse la remise.

### 4. Ventes flash — 2 jours

**V1 :** titre, remise, fenêtre horaire, stock, arrêt manuel, compte à rebours fiche.
**V2 :**
- **récurrence** : « chaque samedi 18 h – 21 h » (une règle, pas trente ventes) ;
- **pré-vente VIP** : la vente flash démarre X heures avant pour les clients VIP,
  avec bandeau « réservé » pour les autres ;
- **prix flash sur les cartes produits** de la boutique (pas seulement la fiche) ;
- **liste d'attente** : « prévenez-moi au démarrage » ;
- stock par article (pas un stock global), et prolongation d'une heure en un tap.

*Exemple :* 3 heures le samedi, −20 % sur 8 articles, stock 30 : 30 ventes à
4 500 F = 135 000 F, remise consentie 27 000 F, vendu en 2 h 40.

### 5. Packs — 2 jours

**V1 :** un pack = 2+ articles à prix unique, meilleur pack appliqué, suggestions
textuelles.
**V2 :**
- **quantités** dans le pack (3 savons + 1 seau), pas seulement 1 de chaque ;
- **ajout groupé en un bouton** (« Ajouter le pack ») au lieu de composer à la main ;
- **image du pack** et prix conseillé automatique (−10 % avec la remise affichée) ;
- suggestion **dans le panier** (« il manque le pantalon pour profiter du pack ») ;
- pack « cadeau » (message et emballage mentionnés).

*Exemple :* chemise 7 000 F + pantalon 9 000 F = 16 000 F, pack à 13 500 F.
Marge sacrifiée 2 500 F, panier moyen +7 500 F sur les clients qui prennent le pack.

### 6. Offre à faire — 2,5 jours

**V1 :** le client propose, le vendeur accepte / refuse / contre-offre, prix convenu
appliqué au tunnel, expiration, une seule offre en attente.
**V2 :**
- **acceptation automatique** au-dessus d'un seuil (« j'accepte tout de suite dès
  80 % du prix ») : le vendeur ne traite que les offres basses ;
- **lien de paiement du prix convenu** : page publique, un tap, valable 24 h —
  aujourd'hui le client doit refaire tout le tunnel ;
- **négociation en 2 tours** : le client peut accepter la contre-offre en un tap ;
- **offre sur le panier** (volume) en plus de l'article seul ;
- **anti-abus** : après 3 refus, ce client ne peut plus proposer pendant 30 jours ;
- historique des offres avec taux d'acceptation.

*Exemple :* 10 offres à 8 000 F sur un article à 10 000 F. 4 acceptées
automatiquement, 2 négociées, 4 refusées. 6 ventes à 8 000 F = 48 000 F qui
n'auraient probablement pas eu lieu au prix plein.

### 7. Relance — 2 jours (après le Lot 0)

**V1 :** client dormant 30 j, plafond mensuel, et la relance panier une fois la
dette du Lot 0 corrigée.
**V2 :**
- séquences réglables : panier (24 h / 72 h), client dormant (30 j / 60 j),
  post-livraison (J+3) ;
- **conditions d'arrêt** : ne pas relancer si la commande est en cours, si le
  client a écrit au vendeur, ou s'il a déjà commandé ce mois-ci ;
- remise différente par étape (0 % au premier rappel, 5 % au second) ;
- **segment intelligent** : « ces 12 clients n'ont pas commandé depuis 45 jours,
  ils représentent 84 000 F de CA habituel » ;
- un bouton « ne plus relancer ce client » par client.

*Exemple :* 40 paniers abandonnés à 7 500 F, 22 % récupérés = 66 000 F, dont
8 250 F de remises. C'est le levier le plus rentable pour un petit vendeur.

### 8. Avis — 2,5 jours

**V1 :** demande après livraison (délai réglable), coupon de remerciement, gating
par le réglage du vendeur.
**V2 :**
- **avis avec photo** et **réponse du vendeur** (publique, une seule réponse) ;
- **vitrine de preuves** : bloc configurable sur la boutique (« 3 avis récents, note
  4,6 ») — la promesse V1 non livrée ;
- **avis vérifié** : badge automatique quand l'avis vient d'une commande payée ;
- **modération** : le vendeur peut masquer un avis injurieux (jamais un avis
  négatif argumenté), avec trace ;
- remerciement **uniquement si l'avis est publié** (aujourd'hui il part avec la
  demande — V2 corrige ce point) ;
- relance unique après 7 jours, puis arrêt.

*Exemple :* 60 commandes livrées, 14 avis, note moyenne 4,6. Le taux de conversion
de la fiche produit passe de 1,8 % à 2,6 % sur un mois (mesuré, pas promis).

### 9. VIP — 2 jours

**V1 :** liste calculée (nombre de commandes ou montant dépensé), accès anticipé aux
ventes flash.
**V2 :**
- **trois crans** (Bronze / Argent / Or) avec avantages distincts : accès anticipé,
  remise permanente, livraison offerte ;
- **coupon VIP nominatif** automatique à l'entrée dans un cran ;
- accès anticipé étendu aux **nouveautés** (articles publiés récemment) et aux packs ;
- **export de la liste** (CSV) et message d'invitation personnalisable ;
- écran « 8 clients VIP = 41 % de mon CA » pour que le vendeur comprenne l'enjeu.

*Exemple :* 8 clients VIP, 41 % du CA. Un accès anticipé de 48 h sur une vente
flash : 5 des 8 achètent avant tout le monde, 26 000 F avant l'ouverture publique.

### 10. Abonnement — 3 jours

**V1 :** abonnement créé depuis la fiche, remise d'engagement, rappel avant
échéance, pause/arrêt par le vendeur.
**V2 :**
- **activation par produit** : le vendeur coche « abonnement possible » sur les
  articles concernés (aujourd'hui le bouton apparaît partout) ;
- **le client gère son abonnement** : sauter une fois, mettre en pause, changer la
  quantité, arrêter — sans appeler le vendeur ;
- **relance intelligente** : rappel à J-2, puis relance à J+2 si rien, puis pause
  automatique après 2 échecs ;
- **remise dégressive** : −5 % au 2ᵉ cycle, −8 % au 4ᵉ (réglable) ;
- **prépaiement 3 cycles** (option) : le client paie d'avance, le vendeur livre à
  chaque échéance ;
- tableau de bord **CA récurrent** (revenu attendu le mois prochain).

*Exemple :* 40 abonnés à 6 000 F/mois = 240 000 F de revenu attendu, dont 12 000 F
de remises. C'est le seul levier qui rend le CA prévisible.

---

## 6. Lot 3 — Mesurer et décider (3 jours)

- **Graphes par système** sur 30 / 90 jours : visites, commandes, CA remisé, coût
  de la remise, panier moyen avec et sans le levier.
- **Verdict lisible**, sans statistique : « Paliers : +18 commandes, +12 600 F de
  CA, 3 400 F de remise. Rentable. » ou « Flash : 2 commandes, 900 F de remise,
  pas rentable cette semaine. »
- **Export CSV** par système (le vendeur veut souvent recopier dans son cahier).
- **Historique des réglages** : qui a changé quoi et quand (utile pour l'équipe).
- **Simulateur** (arithmétique seulement, aucune promesse inventée) : « si vous
  passez le palier de 10 000 F à 12 000 F, il vous faut X paniers de plus pour
  compenser la remise ».

---

## 7. Découpage et effort

| Lot | Contenu | Effort | Migration |
| --- | --- | --- | --- |
| **0** | Coupons nominatifs, relance panier réelle, notification flash | 2,5 j | `0072` |
| **1** | Textes personnalisables, heures calmes, désinscription | 2 j | `0072` |
| **2** | Les 10 systèmes en relief | 9 j | `0072` + `0073` |
| **3** | Mesures, verdicts, export, simulateur | 3 j | — |
| **Total** | | **~16,5 jours** | |

Ordre conseillé : **0 → 1 → 3 (partiel) → 2** ? Non. L'ordre que je recommande :

1. **Lot 0** (sinon on empile des fonctions sur des réglages faux).
2. **Lot 2 sur les trois leviers qui rapportent le plus** : relance, paliers,
   parrainage (≈ 5 j).
3. **Lot 1** (les textes), pour que ces trois leviers ressemblent au vendeur.
4. **Reste du Lot 2** (flash, packs, offres, avis, VIP, abonnement).
5. **Lot 3** à la fin, quand il y a des chiffres à montrer.

Alternative « tout d'un coup » : possible, mais on livre tard et on ne mesure rien
entre-temps. Je ne la recommande pas.

---

## 8. Garde-fous (inchangés, et renforcés)

- **Aucun solde, aucun retrait, aucune dette monétaire** : tout est coupon.
- **Coupons nominatifs** : fin du code partageable à l'infini.
- **Plafond de messages** : 3 par client et par mois, toutes marques confondues,
  heures calmes, désinscription en un tap.
- **Aucune promesse chiffrée inventée** dans les écrans : les montants affichés
  sont calculés, jamais estimés au doigt mouillé.
- **Le vendeur garde la main** : chaque ajout reste derrière son interrupteur, et
  couper un système arrête immédiatement ses jobs.
- **Une seule offre en attente**, prix plancher, anti auto-parrainage, plafond de
  parrainages : conservés.
- **Aucune réintroduction du portefeuille** ni d'un quelconque solde.

---

## 9. Ce que je ne propose pas (et pourquoi)

- **SMS payants** : coût par message, dépendance opérateur, hors du modèle
  économique d'un vendeur à 5 000 F de panier. WhatsApp/e-mail/push suffisent.
- **Envoi de masse à une liste importée** : c'est du spam et un risque juridique.
  Les relances ne parlent qu'à des clients qui ont déjà commandé ou laissé un panier.
- **Programme de fidélité à points** : c'est un solde déguisé — exclu par la règle
  « aucune dette monétaire ».
- **Prix dynamiques par client** : déloyal, illisible, et impossible à expliquer.
- **Notifications en continu** (« 3 personnes regardent cet article ») : pression
  artificielle, non vérifiable, à éviter.

---

## 9 bis. V1.5 — livré aujourd'hui (visibilité + correctif de sécurité)

Le reproche principal était juste : **les leviers existaient mais personne ne les
voyait**, et les liens créés ne servaient à rien. Corrigé et déployé.

| Ajout | Où | Effet |
| --- | --- | --- |
| Carte « Marketing » | Accueil vendeur, sous les indicateurs | X/10 leviers actifs, commandes et CA remisés, offres et abonnés à traiter, bouton « Activer un levier », lien de boutique copiable, partage WhatsApp, QR |
| Bandeau d'offres | Vitrine acheteur, juste sous l'en-tête | vente flash + compte à rebours, paliers, livraison offerte, boutons partager / copier / QR |
| Liens en clair | Réglages → Marketing → Vitrine | chaque lien affiche **son URL complète**, un bouton WhatsApp et le téléchargement du QR en PNG |
| Coupons nominatifs | Tunnel d'achat + émission | un coupon de parrainage/avis est lié au téléphone, à usage unique, avec panier minimum ; consommé **seulement après paiement** ; un code recopié est refusé avec un message clair |
| Migration | `0072_coupons_nominatifs.sql` | colonnes ajoutées sans toucher aux coupons existants (toujours publics) |

### Carte de visibilité — où chaque levier apparaît

| Levier | Côté vendeur | Côté acheteur |
| --- | --- | --- |
| Parrainage | carte Marketing, Réglages → Marketing (lien, filleuls) | bandeau vitrine (si activé), tunnel (remise bienvenue) |
| Vitrine / QR | carte Marketing (partager, QR), bloc Vitrine (URLs) | bandeau vitrine (partager, QR) |
| Paliers | carte Marketing + réglages | jauge au panier **et** bandeau vitrine |
| Flash | carte Marketing + réglages + liste des ventes | bandeau vitrine (compte à rebours) + fiche produit |
| Packs | carte Marketing + réglages | fiche produit (suggestions) + panier |
| Offre | carte Marketing (à traiter) + réglages | fiche produit (« proposer un prix ») |
| Relance | réglages + compteur d'envois | message e-mail / push / WhatsApp |
| Avis | réglages | e-mail de demande + coupon |
| VIP | carte Marketing + réglages | accès anticipé flash |
| Abonnement | carte Marketing (abonnés) + réglages | fiche produit (« chaque mois ») |

### Ce qui manque encore (inchangé, dans les lots ci-dessous)

- textes personnalisables et heures calmes (Lot 1) ;
- relance panier réellement envoyée (Lot 0) ;
- image de partage, campagnes nommées (Lot 2) ;
- prix flash sur les cartes produits, récurrence (Lot 2) ;
- paiement en un tap du prix négocié, acceptation auto (Lot 2) ;
- avis avec photo, réponse, vitrine de preuves (Lot 2) ;
- « Mes remises » côté acheteur, graphes et export (Lots 2-3).

## 9 ter. Livré — Lot 0 et Lot 1 (réponses du 16/12/2026)

Décisions prises : **tous les lots, dans l'ordre** ; canaux **e-mail + push + WhatsApp
en un clic** (le message part du WhatsApp du vendeur, aucun gabarit Meta, aucun
coût par conversation).

| Dette annoncée | État | Où cela se voit |
| --- | --- | --- |
| Relance panier 24 h | **livrée** — `marketing_cart_traps`, mémoire du panier dès que le client saisit son numéro au tunnel | Réglages → Marketing → Relance (« X paniers abandonnés en attente ») + carte de l'accueil |
| Second rappel 72 h avec remise | **livré** — coupon nominatif en %, validité réglée | même bloc + message WhatsApp prêt |
| `flash.notifyPush` inerte | **livré** — annonce envoyée à l'ouverture de la vente aux clients connus, opt-in respecté | Réglages → Flash |
| `share.printHint` inerte | **livré** — masque le conseil et le bouton « Imprimer la fiche » (QR + adresse) | Réglages → Vitrine |
| Textes non personnalisables | **livré** — objet + corps éditables pour parrainage, flash, relance (24 h, 72 h, dormant), avis, abonnement, avec variables `{client} {boutique} {remise} {code} {panier} {produit} {heure}` | Réglages → Marketing, champs texte par levier |
| Heures calmes | **livré** — aucun message marketing entre 21 h et 8 h (UTC+1) ; les fermetures de flash et expirations d'offres continuent | comportement serveur, `isQuietHour` |
| Désinscription | **livrée** — lien en pied de chaque message (`/desinscription/<jeton>`), jeton inactif jusqu'au clic, retrait global, possibilité de revenir en arrière | page publique + `marketing_optouts` |
| WhatsApp impossible en automatique | **contourné** — file d'envoi manuel : message prêt, bouton « Envoyer sur WhatsApp », marquage pour ne pas doubler l'envoi automatique | Réglages → Relance et → Avis |

Deux ajouts non prévus, faits parce qu'ils rendent les autres crédibles :

- le **filleul** est prévenu de sa remise de bienvenue (avant, elle existait sans qu'il
  le sache) et le parrain reçoit enfin le bon type de notification ;
- la **carte Marketing de l'accueil** montre les paniers abandonnés et une ligne
  d'action (« 3 paniers abandonnés — message prêt à envoyer sur WhatsApp »).

Reste des lots 2 et 3 : image de partage OG par boutique, prix flash sur les cartes
produits, paiement en un tap du prix négocié, avis avec photo et vitrine de preuves,
campagnes nommées, graphes, export CSV, simulateur de marge.

## 10. À valider

1. **Périmètre** : on garde les dix systèmes en V2 (avec les ajouts ci-dessus), ou on
   se limite aux trois leviers rentables (relance, paliers, parrainage) pour une
   première V2 ?
2. **Ordre** : Lot 0 → 3 leviers → textes → reste → mesures (ma recommandation), ou
   tout d'un coup ?
3. **Coupons nominatifs** : je considère que c'est un correctif de sécurité à faire
   tout de suite, même hors V2. Tu confirmes ?
4. **Messages** : WhatsApp + e-mail + push (comme aujourd'hui), ou e-mail + push
   seulement pour les messages marketing (WhatsApp réservé aux messages de commande) ?
5. **Abonnement** : on inclut le **prépaiement 3 cycles** (plus de revenu, plus de
   risque de litige) ou on le laisse de côté pour une V3 ?

Réponds « ok » tel quel, ou raye ce que tu ne veux pas : je découpe en lots et je
commence par le Lot 0.
