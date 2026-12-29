# Offres numériques : champs exacts et parcours client

Document de référence. Décrit le formulaire vendeur tel qu'il est aujourd'hui
(`/inventory/new?type=store`), la nature par nature, puis ce que l'acheteur
voit et ce que le serveur fait.

Fichiers de vérité :

| Sujet | Fichier |
|---|---|
| Natures, verbes, moyens de livraison | `src/lib/digital-cta.ts` |
| Liens livrés (assainissement) | `src/lib/digital-links.ts` |
| Formulaire vendeur | `src/views/InventoryView.tsx`, `src/components/inventory/DigitalOfferEditor.tsx` |
| Fiche boutique | `src/views/storefront/ProductDetailsView.tsx` |
| Feuille d'achat | `src/views/StorefrontView.tsx` |
| Prix et contrôles au paiement | `src/app/actions/checkout.ts` |
| Livraison après paiement | `src/lib/digital-fulfilment.ts`, `src/lib/digital-delivery.ts` |
| Page de l'acheteur | `src/lib/digital-access.ts`, `src/app/telechargement/[token]/page.tsx` |

---

## 1. Le formulaire : trois étapes, pour toutes les natures

| Étape | Titre | Contenu |
|---|---|---|
| 1 | Ce que vous vendez | Les huit natures. Une seule décision. |
| 2 | Présentez votre offre | Nom, catégorie, description, photos. |
| 3 | *titre selon la nature* | Prix, bouton, contenu livré, réglages de la nature. |

La gravité est fixe : la nature d'abord. Aucun champ de livraison n'apparaît
avant elle.

---

## 2. Étape 2 — « Présentez votre offre » (identique pour les huit natures)

| Champ | Type | Obligatoire | Détail |
|---|---|---|---|
| Nom du produit | texte | **oui** | Badge « Requis ». Bloque le passage à l'étape 3. |
| Catégorie & Rayon | liste | non | Numérique : Formations & E-books (défaut), Templates & Design, Logiciels & Outils, Photo & Vidéo, Audio & Musique, Services numériques. |
| Description détaillée | texte long | non | Badge « Recommandé pour la boutique ». Bouton « Créer une présentation avec images ». |
| Photos du produit | 0 à 8 images | non | Badge « 1 photo », badge « PRINCIPALE » sur la première. Aide : « La première photo est l'image principale de l'offre. » |

Ce qui **n'apparaît pas** : stock, code-barres, unité de vente, seuil de stock
bas, délai de livraison, bascule « Boutique / Caisse ». Une offre numérique est
toujours publiée en ligne, jamais encaissée en caisse.

---

## 3. Étape 3 — le contenu, nature par nature

### 3.1 Ce qui est toujours là

| Champ | Type | Détail |
|---|---|---|
| Prix de vente | nombre | **Obligatoire.** 0 accepté. Bouton « Rendre gratuit » qui bascule entre 0 et vide. |
| Prix libre | bascule | Uniquement pour **Fichier** : l'acheteur choisit son montant au-dessus d'un minimum. C'est un mode de prix, pas un second bouton. |
| Verbe | fixé | Un seul par nature (voir §4). Aucun choix à faire : la nature le décide. |
| Aperçu | colonne de droite | Photo, nom, catégorie, prix (« dès X » si une formule est moins chère), visibilité « Boutique en ligne », nature · verbe. |

### 3.2 Les champs propres à chaque nature

Légende : **●** = affiché, — = absent.

| | Fichier | Accès | Location | Précommande | Rendez-vous | Session | Licence | Communauté |
|---|---|---|---|---|---|---|---|---|
| Verbe (imposé) | Acheter | Rejoindre | Louer | Précommander | Réserver | S’inscrire | Acheter la licence | Rejoindre |
| Liens livrés (1 à 5) | — | **●** | **●** | **●** | — | — | — | — |
| Dépôt de fichier | **●** | **●** | **●** | **●** | — | — | — | — |
| Conditions du fichier | **●** | **●** | **●** | **●** | — | — | — | — |
| Formules / durées | — | **●** | **●** | — | — | — | — | — |
| Montant libre | ● (si « Prix libre ») | — | — | — | — | — | — | — |
| Date de sortie / de session | — | — | — | **●** | — | **●** | — | — |
| Acompte | — | — | — | **●** | — | — | — | — |
| Jours + horaires | — | — | — | — | **●** | — | — | — |
| Lien de session / d’invitation | — | — | — | — | — | **●** | — | **●** |
| Places | — | — | — | — | ● (par créneau) | **●** | — | **●** |
| Stock de clés | — | — | — | — | — | — | **●** | — |

### 3.3 Détail des cartes

**Liens livrés après paiement** (Accès, Location, Précommande)
Ligne = libellé (48 car.) + URL. Bouton « Ajouter un lien » jusqu'à 5. Une URL
invalide est signalée en rouge sous le champ (« elle commence par http:// ou
https:// »). Les liens ne sont **jamais** publiés sur la fiche : ils partent
avec l'achat.

**Fichier du produit** (Fichier, Accès, Location, Précommande)
Dépôt unique, 200 Mo maximum (PDF, ZIP, vidéo, audio). Le fichier part après
l'enregistrement du produit, d'où la mention « à envoyer à l'enregistrement ».
Tant qu'il n'y a ni fichier ni lien, un encadré rouge prévient : « Aucun contenu
livré ». Dès qu'un lien existe, l'encadré devient une note grise : le fichier
est facultatif.

**Conditions du fichier** (les quatre natures qui livrent un fichier)
Version (40 car.), Téléchargements autorisés (vide ou 0 = illimité), Licence
d'utilisation (400 car., affichée sur la fiche).

**Vos formules d’accès / Vos durées de location** (Accès, Location)
Lignes « jours + prix ». Durée par défaut : 30 jours (accès), 2 jours
(location). Prix vide = prix du produit. Au moins une formule, sinon l'achat est
refusé. Pré-remplies à la première sélection : 1 mois / 3 mois / 1 an.

**Montant libre** (Fichier + « Payer ce que je veux »)
Montant minimum en FCFA. « 0 = montant libre dès 1 FCFA ». Sans minimum, le
serveur refuse tout montant inférieur à 1.

**Votre sortie** (Précommande)
Date de sortie (date + heure), Acompte en % (0 à 99 ; 0 = paiement total). Le
solde est réclamé par le vendeur à la sortie, pas débité automatiquement.

**Vos disponibilités** (Rendez-vous)
Jours cochés (Lun → Dim), Ouverture, Fermeture, Durée d'un créneau (5 à 480
min), Places par créneau, Lien de la réunion (facultatif — Meet, Zoom, ou rien
si vous appelez l'acheteur). Créneaux calculés à l'heure de Cotonou, sur 21
jours côté vendeur (24 côté acheteur). Sans jour coché, aucune réservation
possible.

**Votre session** (Session)
Date et heure de la session, Lien de la session, Places disponibles (vide =
illimité).

**Vos clés de licence** (Licence)
Compteur de clés disponibles (inconnu avant le premier enregistrement), bouton
« Générer 10 clés » — désactivé tant que le produit n'existe pas. Sans clé
libre, la vente est refusée avant encaissement.

**Votre invitation** (Communauté)
Lien d’invitation, Places disponibles (vide = illimité).

---

## 4. Les boutons affichés sur la boutique

### 4.1 Le libellé

Le libellé dépend du verbe choisi et du prix affiché (`ctaLabel`) :

| Nature | Bouton (prix > 0) | Bouton (prix = 0) |
|---|---|---|
| Fichier | Acheter | Obtenir |
| Fichier + prix libre | Acheter | — (le montant est saisi) |
| Accès | Rejoindre | Rejoindre |
| Location | Louer | Louer |
| Précommande | Précommander | Précommander |
| Rendez-vous | Réserver | Réserver |
| Session | S’inscrire | S’inscrire |
| Licence | Acheter la licence | Obtenir une clé |
| Communauté | Rejoindre | Rejoindre |

Deux états écrasent le libellé :

- **Achat déjà payé sur cet appareil** → « **Télécharger** » (ouvre directement
  `/telechargement/<jeton>?telecharger=1`).
- **Contenu livrable absent** (fichier requis, aucun lien) → « **Bientôt
  disponible** », bouton grisé, et la vente est refusée par le serveur.

### 4.2 La ligne d'état, sous le bouton

`Vos fichiers` · `Votre accès` · `Votre rendez-vous` · `Votre session` ·
`Votre précommande` · `Votre location` · `Votre clé de licence` ·
`Votre invitation`.

Variantes :
- « Téléchargement immédiat » + nom et poids du fichier (nature à fichier) ;
- « Contenu livré après paiement » (accès / location / précommande livrés par
  liens, sans fichier) ;
- « Fichier en préparation — bientôt téléchargeable » (rien de livrable).

---

## 5. Côté client : le déroulé du deal

### 5.1 Le clic

Toutes les natures passent par **une seule feuille d'achat directe** : pas de
panier, pas de page de coordonnées, pas d'écran récapitulatif.

En-tête : « Achat direct », nom de l'offre, prix + nature
(`Votre accès`, `Votre rendez-vous`…).

### 5.2 Ce que la feuille demande, selon la nature

| Nature | Champs demandés avant l'e-mail |
|---|---|
| Fichier | rien (ou Montant, si prix libre) |
| Accès | choix de la **formule** (libellé + durée + prix) |
| Location | choix de la **durée** |
| Précommande | note : « Sortie le <date> · acompte de X % encaissé aujourd’hui » |
| Rendez-vous | choix du **créneau** (liste horizontale ; « Aucun créneau libre pour le moment » sinon) |
| Session | note : « Session le <date> · N places » |
| Licence | note : « Une clé vous est attribuée dès le paiement » / « Aucune clé disponible pour le moment » |
| Communauté | note : « Vous recevez l’invitation dès le paiement » |

Puis, pour toutes :

1. **E-mail de livraison** (obligatoire, pré-rempli avec le dernier utilisé sur
   cet appareil). C'est là que part le lien d'accès.
2. **Moyen de paiement** — uniquement si le prix est supérieur à 0. Offert
   (prix = 0) : aucun moyen de paiement n'est demandé.
3. Un bouton de paiement. Si le prix est 0 : validation directe, sans
   encaissement.

Le bouton reste inactif tant que : e-mail invalide, créneau non choisi
(rendez-vous), montant sous le minimum (prix libre), formule absente, aucune
clé, ou aucun moyen de paiement quand il y a un prix.

### 5.3 Ce que le serveur revérifie (jamais le navigateur)

| Contrôle | Règle |
|---|---|
| Quantité | forcée à 1 pour toute nature ≠ fichier (un droit par commande) |
| Contenu livrable | fichier requis pour « Fichier » ; fichier **ou** liens pour accès / location / précommande |
| Formule | doit exister, appartenir au produit, être active ; **prix recalculé en base** |
| Créneau | dans les horaires cochés, futur, places restantes > 0 |
| Session | date connue, future, places restantes > 0 |
| Clé | stock > 0, sinon refus avant encaissement |
| Communauté | places restantes > 0 |
| Prix libre | montant ≥ minimum du produit |
| Précommande | acompte : `prix × pourcentage`, arrondi ; le solde n'est pas débité |
| Double clic | clé d'idempotence, aucune commande en double |

### 5.4 Après paiement

1. Un **droit** est créé (`digital_entitlements`) : nature, jeton personnel,
   contexte d'achat (formule, créneau, montant).
   Précommande → statut `pending` jusqu'à la sortie ; les autres → `active`.
2. Un **rendez-vous** est enregistré (rendez-vous et session) : `held` d'abord,
   `confirmed` dès le paiement confirmé.
3. Une **invitation** est créée (communauté), une **clé** est attribuée
   (licence), une **fin d'accès** est calculée (accès = durée de la formule,
   location = durée choisie).
4. L'**e-mail** part au passage à « payé », avec un titre propre à la nature :

| Nature | Titre de l'e-mail |
|---|---|
| Fichier | Vos fichiers sont prêts |
| Accès | Votre accès est ouvert |
| Location | Votre location commence |
| Rendez-vous | Votre rendez-vous est confirmé |
| Session | Votre place est confirmée |
| Précommande | Votre précommande est enregistrée |
| Licence | Votre clé de licence est prête |
| Communauté | Votre invitation est prête |

Le corps contient la clé et la date de fin d'accès quand elles existent : pas
besoin d'ouvrir un lien pour savoir ce qu'on a acheté.

5. La feuille d'achat affiche « Paiement confirmé » (ou « Fichier obtenu » /
   « C’est confirmé » si c'était gratuit), l'adresse e-mail, et un raccourci
   vers chaque page d'accès.

### 5.5 La page d'accès `/telechargement/<jeton>`

Titre selon la nature : Vos fichiers · Votre accès · Votre rendez-vous ·
Votre session · Votre précommande · Votre location · Votre clé de licence ·
Votre invitation.

Contenu affiché selon ce qui a été acheté :

| Élément | Quand | Ce qui s'affiche |
|---|---|---|
| Liens | accès, location, précommande | un bouton par lien, libellé par le vendeur |
| Fichier | nature à fichier | bouton de téléchargement, quota, date d'expiration du lien |
| Clé | licence | la clé, en clair et copiable |
| Rendez-vous | rendez-vous, session | date et heure, statut, bouton « Rejoindre » si un lien existe |
| Invitation | communauté | bouton « Ouvrir l’invitation » |
| Fin d'accès | accès, location | « Accès ouvert jusqu’au <date> » |
| Sortie | précommande | « Sortie prévue le <date> » |

Les liens sont lus **à l'ouverture** de la page, pas recopiés dans le droit :
si le vendeur corrige son lien d'espace membre, tous ses acheteurs suivent.

### 5.6 Les refus, et ce que l'acheteur lit

| Situation | Message |
|---|---|
| Lien mal copié | Lien incomplet |
| Jeton inconnu | Lien introuvable |
| Commande annulée / remboursée | Commande annulée |
| Paiement pas encore confirmé | Paiement non confirmé |
| Accès révoqué par le vendeur | Accès fermé |
| Lien de téléchargement expiré | Lien expiré |
| Quota de téléchargements atteint | Téléchargements épuisés |
| Rien de livrable côté vendeur | Contenu en préparation |
| Accès acheté terminé | Accès terminé |
| Précommande avant la sortie | Disponible le <date> |
| Licence sans clé libre | Clé en préparation |
| Rendez-vous annulé par la boutique | Rendez-vous annulé |

### 5.7 Dans le temps

| Événement | Ce qui se passe | Quand |
|---|---|---|
| Précommande arrive à sa date de sortie | le droit passe `active`, l'accès s'ouvre | tâche quotidienne de 8 h |
| Accès / location dépassent leur durée | l'accès se ferme (`access-ended`) | à l'ouverture de la page |
| Quota de téléchargements atteint | le téléchargement se ferme (`quota`) | au clic |
| Clé épuisée en stock | la vente est refusée avant paiement | à l'achat |
| Places de session / communauté pleines | la vente est refusée | à l'achat |

---

## 6. Ce qui n'existe pas (à ne pas promettre)

- Pas de lecteur vidéo intégré, pas de progression, pas de DRM.
- Pas de compteur de vues sur un lien, pas d'expiration automatique d'un lien
  saisi par le vendeur (c'est lui qui le gère).
- Pas de débit automatique du solde d'une précommande.
- Pas de TVA numérique, pas de facture spécifique.
- Pas de multi-vendeurs, pas de retrait automatique d'un membre.
- Un seul emplacement de dépôt de fichier par offre (plusieurs liens, oui).
- Une offre numérique ne passe jamais en caisse (`cod` indisponible).
