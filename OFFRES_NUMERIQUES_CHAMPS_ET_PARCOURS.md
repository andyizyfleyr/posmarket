# Offres numériques : champs exacts et parcours client

Document de référence. Décrit le formulaire vendeur tel qu'il est aujourd'hui
(`/inventory/new?type=store`), nature par nature, puis ce que l'acheteur voit
et ce que le serveur fait.

Fichiers de vérité :

| Sujet | Fichier |
|---|---|
| Natures, verbes, champs, vocabulaire | `src/lib/digital-cta.ts` |
| Liens livrés (assainissement) | `src/lib/digital-links.ts` |
| Versions du contenu | `src/lib/digital-variants.ts` |
| Questions à l'acheteur | `src/lib/digital-questions.ts` |
| Formulaire vendeur | `src/views/InventoryView.tsx`, `src/components/inventory/DigitalOfferEditor.tsx` |
| Fiche boutique | `src/views/storefront/ProductDetailsView.tsx` |
| Feuille d'achat | `src/views/StorefrontView.tsx` |
| Prix et contrôles au paiement | `src/app/actions/checkout.ts` |
| Livraison après paiement | `src/lib/digital-fulfilment.ts` |
| Page de l'acheteur | `src/lib/digital-access.ts`, `src/app/telechargement/[token]/page.tsx` |

---

## 1. Le formulaire : trois étapes, six natures

| Étape | Titre | Contenu |
|---|---|---|
| 1 | Ce que vous vendez | Les **six natures**. Une seule décision, et tous les champs en découlent. |
| 2 | Présentez votre offre | Nom, photos, description, prix, promo. Identique pour toutes les natures. |
| 3 | Le contenu, nature par nature | Les cartes du tableau ci-dessous, plus la bascule **Publié / Brouillon**. |

Accès, Communauté et Session étaient trois tuiles pour un seul geste : un lien
révélé après paiement. Elles forment désormais **Accès**, qui garde leurs
options (date, places, durée).

## 2. Étape 3 — les champs, nature par nature

Légende : **●** = affiché, — = absent. Un champ absent est refusé **et vidé**
par le serveur, pas seulement caché.

| | Fichier | Accès | Location | Précommande | Rendez-vous | Licence |
|---|---|---|---|---|---|---|
| Verbe imposé | Acheter | Rejoindre | Louer | Précommander | Réserver | Acheter la licence |
| Liens livrés (1 à 5) | — | **● obligatoire** | ● | ● | — | — |
| Dépôt de fichier | **● obligatoire** | — | ● | ● | — | — |
| Versions du contenu | **●** | — | — | — | — | — |
| Conditions du fichier (version, quota, licence d'usage) | **●** | — | — | ● | — | — |
| Formules / durées | — | ● (facultatif) | **● obligatoire** | — | — | — |
| Abonnement (se renouvelle) | — | ● | — | — | — | — |
| Date (session ou sortie) | — | ● facultatif | — | **● obligatoire** | — | — |
| Acompte | — | — | — | **●** | — | — |
| Jours + horaires | — | — | — | — | **● obligatoire** | — |
| Lien de réunion | — | — | — | — | ● | — |
| Places | — | ● | — | — | ● (par créneau) | — |
| Stock de clés | — | — | — | — | — | **●** |
| Appareils par clé | — | — | — | — | — | **●** |
| Questions à l'acheteur (0–3) | — | ● si daté | — | ● | ● | ● |
| Prix libre | ● (bascule) | — | — | — | — | — |

Pourquoi ces absences :

- **Accès** livre un lien, jamais un fichier : demander un dépôt était l'erreur
  d'origine. Ses conditions de fichier n'existent pas non plus.
- **Fichier** n'a rien à demander à l'acheteur : pas de questions.
- **Rendez-vous** et **Licence** n'ont aucun contenu à déposer.

## 3. Les boutons affichés sur la boutique

### 3.1 Le libellé

| Nature | Prix > 0 | Gratuit | Déjà payé |
|---|---|---|---|
| Fichier | Acheter | Obtenir | **Télécharger** |
| Accès | Rejoindre | Rejoindre | **Ouvrir mon accès** |
| Location | Louer | Louer | **Ouvrir ma location** |
| Précommande | Précommander | Précommander | **Télécharger** (après sortie) |
| Rendez-vous | Réserver | Réserver | **Voir mon rendez-vous** |
| Licence | Acheter la licence | Obtenir une clé | **Voir ma clé** |

États qui écrasent le libellé : « Bientôt disponible » (contenu manquant),
« Rupture » (stock ou créneau épuisé).

### 3.2 La rangée d'état, sous le bouton

| Nature | Rangée |
|---|---|
| Fichier | « Téléchargement immédiat · <nom du fichier> · version · N téléchargements » |
| Accès | « Le lien s'affiche dès le paiement » (ou « Session le <date> · N places ») |
| Location | « Le contenu s'ouvre à la date choisie, pour la durée louée » |
| Précommande | « Le contenu s'ouvre à la date de sortie » |
| Rendez-vous | « Vous choisissez un créneau, puis vous recevez le lien » |
| Licence | « Votre clé s'affiche dès le paiement » |

## 4. Côté client : le déroulé

### 4.1 Ce que la feuille d'achat demande, selon la nature

| Nature | Champs |
|---|---|
| Fichier | version (si plusieurs), e-mail, paiement |
| Accès | formule (si durées proposées), e-mail, paiement ; date si session |
| Location | durée, **date de début**, e-mail, paiement |
| Précommande | e-mail, paiement (acompte éventuel) |
| Rendez-vous | créneau, e-mail, paiement |
| Licence | e-mail, paiement |

Les questions du vendeur s'affichent juste avant l'e-mail, et seulement si la
nature en autorise.

### 4.2 Ce que le serveur revérifie

1. La nature existe et le contenu est livrable : fichier pour un fichier, lien
   pour un accès, clé en stock pour une licence.
2. Le prix : formule, version ou montant libre, toujours relu en base.
3. La place : créneau libre, places restantes (droits actifs seulement).
4. La location : date valide, pas dans le passé, pas de chevauchement.
5. Les réponses : les questions obligatoires sont remplies, le reste est ignoré.

### 4.3 Après paiement

Le droit est créé, puis la livraison s'applique : fichier à télécharger, lien
d'accès, clé de licence, créneau confirmé. Un accès daté réserve aussi sa place.

### 4.4 La page `/telechargement/<jeton>`

Même jeton, même vérité que la fiche : titre, rangée et bouton suivent la
nature (`DIGITAL_KINDS`). Une location pas encore commencée annonce « Location
réservée — ouvre le <date> » ; un accès daté affiche sa session.

## 5. Dans le temps

| Nature | Ce qui évolue |
|---|---|
| Accès, Location | `access_until` ; rappel J-7 avant la fin, statut `expired` ensuite |
| Précommande | statut `pending` jusqu'à la date de sortie, puis `active` |
| Licence | clé attribuée au paiement ; activations comptées par poste |
| Rendez-vous | réservation `held` puis `confirmed` |

## 6. Ce qui n'existe pas (à ne pas promettre)

- Pas de lecteur vidéo intégré, pas de DRM.
- Pas de compteur de vues sur un lien, pas d'expiration automatique d'un lien
  saisi par le vendeur.
- Pas de débit automatique du solde d'une précommande ni d'un abonnement.
- Pas de TVA numérique, pas de facture spécifique.
- Une offre numérique ne passe jamais en caisse (`cod` indisponible).

## 7. Les écrans qui parlent de l'achat

Même règle partout : **la nature vendue décide du mot**. Un achat de
rendez-vous ne « se télécharge » pas, une licence ne se « prolonge » pas comme
un fichier.

| Surface | Ce qu'elle affiche désormais |
|---|---|
| Commandes (tiroir) | Nature lue dans `DIGITAL_KINDS` ; compteurs de retrait réservés aux fichiers et précommandes ; créneau pour un rendez-vous ; clé et postes pour une licence ; « Prolonger 90 j » agit sur `access_until` |
| Pastille de liste | Le ou les libellés de nature, plus « N fichiers » |
| `/suivi/<jeton>` | Titre et note tirés de `DIGITAL_TRACKING` (nature lue en base) |
| Tunnel panier | « Vos achats », réassurance de la nature, jamais « Téléchargement » |
| Menu, Réglages, tableau de bord | « Catalogue », « Contenus », « Offres vendues », « Ouvertures » |

Le compteur d'un droit change aussi de mot (`digitalUsageLabel`) :
téléchargements pour un fichier, ouvertures pour un accès ou un rendez-vous,
consultations pour une licence.

Deux dates coexistent et ne se confondent pas : `access_until` (durée vendue
d'un accès ou d'une location) et `expires_at` (fenêtre de retrait d'un fichier
ou d'une précommande). Prolonger écrit dans la bonne.

## 8. Les alertes du vendeur

Le tableau de bord signale six blocages. Chacun se nomme avec les mots de la
nature vendue — un seul endroit les décide (`src/lib/digital-cta.ts`) :

| Alerte | Ce qu'elle regarde | Exemple selon la nature |
|---|---|---|
| `email-pending` | Droit payé, e-mail jamais parti | « rien n'a été envoyé » · « ni e-mail ni clé de licence » |
| `no-rights` | Commande payée sans droit créé | « aucun accès ouvert », « aucun créneau réservé », « aucune clé attribuée » |
| `missing-delivery` | Fiche en ligne dont la livraison manque | fichier déposé, lien livré, ou clés disponibles selon la nature |
| `expired` | Échéance dépassée | `expires_at` d'un fichier, `access_until` d'un accès, créneau d'un rendez-vous |
| `quota` | Retraits épuisés | uniquement fichier et précommande |
| `unpaid` | Paiement en attente > 24 h | « contenu toujours fermé » |

Chaque alerte porte son propre verbe : « Ajouter le fichier », « Ajouter le
lien », « Ajouter des clés », « Ouvrir l'accès », « Retrait + 30 j »,
« Prolonger 30 j ». Un créneau passé ne se prolonge pas : l'action rouvre la
commande.

L'export CSV des ventes numériques suit la même règle : colonne **Nature**,
colonne **Échéance** (date de retrait, fin d'accès ou créneau), statut par
nature (« Téléchargé » / « Ouvert » / « Créneau passé »), clé réellement
attribuée.

## 9. Le formulaire vendeur et la fiche, même source

Chaque nature porte désormais ses quatre textes d'étape dans `DIGITAL_KINDS` —
`stepTitle`, `stepHint`, `stepDetail` (fil d'étapes), `optionsTitle` (+
`optionsHint`) pour le bloc d'options. Quatre `switch` séparés vivaient dans
`InventoryView` ; ils sont supprimés. L'aperçu de l'offre annonce la
`reassurance` de la nature, plus une promesse recopiée.

La règle de livraison est unique elle aussi : `digitalDeliveryPending(kind,
{ file, links })` répond « il manque de quoi livrer ». Elle remplace les listes
de natures recopiées dans la fiche produit et dans la boutique — et corrige un
vrai trou : **un accès sans lien restait achetable** côté boutique alors que le
serveur refusait la commande.

| Nature | Ce qui manque | Bloc d'options |
|---|---|---|
| Fichier | le fichier | Montant libre |
| Accès | au moins un lien | Options de l'accès |
| Location | un lien ou un fichier | Vos durées de location |
| Précommande | un fichier ou un lien | Votre sortie |
| Rendez-vous | rien | Vos disponibilités |
| Licence | rien (le stock de clés est une autre alerte) | Vos clés de licence |

Dupliquer une offre recopie toute la configuration (nature, liens, questions,
variantes, date, places, clés d'activation) sauf l'état de publication ; les
clés déjà générées ne sont pas dupliquées — le stock se remplit par offre.

## 10. Les messages qui partent après l'achat

| Message | Ce qui change |
|---|---|
| Reçu de commande | Le bouton de chaque ligne suit la nature (`ownedVerb`) : « Télécharger », « Ouvrir mon accès », « Voir mon rendez-vous », « Voir ma clé ». Il était écrit « Télécharger » pour tout le monde. |
| E-mail « votre achat est prêt » | Déjà par nature (`digitalMailCopy`), sujet et preheader compris. |
| Notification push de confirmation | « Votre achat s'ouvre au paiement » au lieu de « Vos fichiers s'ouvrent » ; la phrase de travail du vendeur dit « le contenu ». |
| Rappel de fin d'accès | `DIGITAL_END` par nature : un accès n'annonce pas la fin d'une location, et la dernière phrase nomme ce qui s'arrête (« la location s'arrête »). |

Le rappel J-7 ne part plus avant **la moitié de la durée vendue** : une location
de 48 h recevait « renouvelez maintenant » quelques heures après l'achat. La
fenêtre est `min(7 jours, durée / 2)`, et un échec d'envoi ne marque plus le
droit comme rappelé (il repasse le lendemain).
