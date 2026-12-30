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
| `/suivi/<jeton>` | Titre tiré de `DIGITAL_TRACKING` (nature lue en base), sans phrase d'explication |
| Tunnel panier | « Vos achats », réassurance de la nature, jamais « Téléchargement » |
| Menu, Réglages, tableau de bord | « Catalogue », « Contenus », « Offres vendues », « Ouvertures » |

### La page de suivi : une seule colonne, un seul verdict

`/suivi/<jeton>` est lue dans de mauvaises conditions — écran de 360 px, une
main, forfait lent — et le plus souvent juste après un paiement mobile money.
La mise en page suit donc trois règles, verrouillées par
`tests/security/tracking-page-design.test.mjs` :

| Règle | Pourquoi |
|---|---|
| **Un seul bouton plein**, dans le bloc de tête : payer ou ouvrir le fichier | deux boutons noirs de même poids obligent à choisir, donc à hésiter |
| **Aucune couleur en dur** : les tons d'état viennent du thème (`paid`, `wait`, `moving`, `failed`) | la page reste accordée à la marque au premier changement de palette |
| **Aucune carte vide** : une section sans contenu ne se rend pas | c'est ce défaut qui laissait une pilule blanche sous le titre |
| **Rien à lire en plus du verdict** | la page a été allégée le 16/12 : ni wordmark de la plateforme, ni chronologie de jalons, ni phrase de mode d'emploi — le bloc de tête dit déjà où en est la commande, et une chronologie de trois lignes ne faisait que répéter l'heure du paiement |

L'ordre est fixe : contexte (boutique · commande), **verdict** (état + action),
récapitulatif (montants, moyen, référence copiable), adresse/livreur, articles,
puis deux actions discrètes (appeler, voir la boutique). Le même allègement
s'applique à la page de téléchargement (`/telechargement/<jeton>`), qui ne
porte plus le wordmark en tête.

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

## 11. La couche qui décide

Une seule fonction dit ce qu'un acheteur a le droit d'ouvrir, et pourquoi pas :
`resolveDigitalAccess(token)`. Elle rend un état (`DigitalAccessReason`) et la
nature lue en base ; l'écran n'a plus le droit d'inventer le mot.

### L'ordre des états

L'ordre n'est pas décoratif : le premier état vrai gagne, donc le plus grave
passe devant le plus anodin, et le plus spécifique devant le plus général.

| # | État | Ce qu'il regarde |
|---|---|---|
| 1 | `invalid` / `not-found` | le jeton |
| 2 | `cancelled` | commande annulée ou remboursée |
| 3 | `unpaid` | paiement non `PAID` |
| 4 | `revoked` | `revoked_at`, ou `status = revoked` |
| 5 | `upcoming` | précommande ou accès daté encore `pending` |
| 6 | `rental-upcoming` | location réservée pour plus tard |
| 7 | `cancelled-booking` | créneau annulé ou acheteur absent |
| 8 | `expired` | `expires_at` dépassé — **hors accès, location et rendez-vous** |
| 9 | `access-ended` | `access_until` dépassé |
| 10 | `booking-passed` | fin du créneau dépassée (ou son début si pas de fin) |
| 11 | `quota` | retraits épuisés — **fichier et précommande seulement** |
| 12 | `pending-key` | licence sans clé |
| 13 | `no-file` | contenu attendu, absent |
| 14 | `ready` | tout est ouvert |

Trois corrections de fond sont sorties de cet ordre :

- **Une date ne se lit plus n'importe où.** `expires_at` borne un lien de
  fichier ; l'appliquer à un accès tuait au bout de 30 jours un accès vendu
  comme permanent. Désormais `access_until` ferme accès et location,
  `expires_at` ferme fichier, précommande et licence, un rendez-vous n'a que
  son créneau.
- **Un rendez-vous passé n'est pas un « lien expiré ».** Nouvel état
  `booking-passed` (HTTP 410) : le créneau a eu lieu, l'achat reste lisible.
- **Les quotas ne concernent que ce qui se retire.** Un accès ou une licence
  ne s'épuise pas en ouvertures.

### Le mot suit la nature, pas seulement la cause

`digitalAccessMessage(reason, kind)` remplace la lecture directe de la table :
même cause, phrase différente. Les six natures reçoivent leur propre phrase
pour `unpaid`, et `expired`, `no-file`, `upcoming`, `booking-passed` changent de
mot selon ce qui a été vendu.

| État | Fichier | Accès | Location | Précommande | Rendez-vous | Licence |
|---|---|---|---|---|---|---|
| `unpaid` | « le fichier s'ouvrira » | « votre accès s'ouvrira » | « votre location s'ouvrira » | « votre précommande s'ouvrira » | « votre créneau sera réservé » | « votre clé s'affichera » |
| `expired` | « Lien expiré » | — (voir `access-ended`) | — | « Lien de retrait expiré » | — | « Licence expirée » |
| `no-file` | « Fichier pas encore déposé » | « Lien pas encore ajouté » | « Contenu pas encore ajouté » | « Fichier pas encore déposé » | — | — |

La page `/telechargement/<jeton>` et le flux `/api/digital/<jeton>` lisent la
même fonction : les deux ne peuvent plus se contredire. Un acheteur d'accès ne
lit jamais « téléchargement » ; c'est vérifié par un test pour chaque paire
état × nature réellement atteignable.

### Un achat n'est « confirmé » qu'une fois encaissé

Le guichet SasPay est **hébergé** : la commande naît avant le paiement, la
ligne `order_payments` part en `PENDING` et l'acheteur est redirigé. La feuille
d'achat direct ouvrait alors « Paiement confirmé » — et proposait le
téléchargement — sans qu'un franc soit débité. Trois verrous désormais :

| Endroit | Règle |
|---|---|
| `src/lib/store-payment-status.ts` | `unsettledStorePayments` / `isPaymentSettled` / `canRevealDigitalDownloads` : une seule vérité, partagée par les écrans |
| Feuille d'achat direct | le premier « Payer » crée la commande **et** ouvre le guichet dans la foulée (phase `gateway`, aucun second bouton) ; le succès, le son et le jeton « acheté » n'arrivent qu'après un `PAID` confirmé par le serveur |
| `submitCheckoutAction` | `downloads` ne contient que les droits de commandes déjà `PAID` — le serveur ne donne plus de jeton d'avance |

**Le paiement se fait en un seul geste.** Le clic sur « Payer » crée la
commande et la session SasPay, puis ouvre la page de paiement dans le même
onglet : SasPay sert `X-Frame-Options: DENY` sur `checkout.saspay.me` comme sur
`sandbox-checkout.saspay.me`, donc son guichet ne peut pas vivre dans une
iframe. L'encadrement a été retiré plutôt que présenté comme une excuse à
cliquer. Le retour du guichet (`/api/store-payments/saspay/return`) redirige
vers `/suivi/<jeton>`, où le fichier apparaît dès que le serveur confirme
`PAID`. Un retour en arrière retrouve la même session (« Rouvrir le
paiement »), jamais une seconde commande.

Le guichet reste rejoignable après coup : écran de succès du panier
(« Paiement à finaliser »), page `/suivi/<jeton>`, et retour SasPay qui
redirige maintenant vers le suivi de la commande plutôt que vers l'accueil.
Rouvrir la feuille pour un produit dont le guichet est encore ouvert propose
de reprendre ce paiement au lieu de créer une seconde commande.

### « J'ai payé, la page dit encore de payer »

Constaté le 30/12 : SasPay affiche « Ce paiement a déjà été réglé » et la page
de suivi annonce toujours « Fichier en attente de paiement / Payer maintenant ».
La page lisait la base, jamais le fournisseur, et le webhook n'était pas arrivé.
Désormais : la page de suivi fait confirmer le paiement par SasPay à
l'ouverture, un veilleur léger la rafraîchit toutes les 5 secondes tant que
rien n'est confirmé, et le cron quotidien rattrape les commandes que personne
ne rouvre. Le fichier acheté y gagne aussi son lien direct
(`/telechargement/<jeton>`) : la page annonçait « disponible » sans l'ouvrir.

### Ce que le paiement écrit

Deux natures naissent `pending`, pour deux raisons distinctes :

| Nature | Statut à la création | Qui le passe à `active` |
|---|---|---|
| Précommande | `pending` | la sortie atteinte (entretien quotidien) ou le paiement si déjà sortie |
| Licence | `pending` | une clé attribuée au paiement (`fulfilDigitalOrder`), ou l'entretien quotidien si le stock s'est rempli après coup |
| Fichier, Accès, Location, Rendez-vous | `active` | — (le contenu, lui, peut manquer : c'est `no-file`) |

Une licence née `active` sans clé annonçait « votre licence » à un acheteur qui
n'en avait pas encore : c'est exactement l'écart que le diagnostic ci-dessous
signale. `seats` reste à 1 : une place par achat, aucun multi-siège vendu.

### Le diagnostic des droits

`npm run db:audit:digital` parcourt les droits et nomme les incohérences, avec
le geste qui répare.

```
npm run db:audit:digital
npm run db:audit:digital -- --store <uuid> --limit 500
npm run db:audit:digital -- --json          # lisible par un outil
```

Code de sortie : `0` cohérent, `1` incohérence trouvée, `2` base injoignable.
Un cron ou une CI peut donc l'appeler tel quel. Neuf causes sont couvertes :

| Code | Ce qu'il voit |
|---|---|
| `active-without-content` | droit actif sans le contenu attendu par sa nature |
| `license-active-without-key` | licence active sans clé |
| `license-key-pending` | clé attribuée, droit resté `pending` |
| `booking-without-slot` | rendez-vous sans réservation |
| `booking-slot-passed` | créneau annulé, droit encore actif |
| `revoked-flag-without-status` | `revoked_at` posé, `status` non aligné |
| `active-past-date` | date de fermeture dépassée, droit encore actif |
| `active-unpaid` | droit actif sur commande non payée |
| `cancelled-order-active` | droit actif sur commande annulée ou remboursée |

La logique vit dans `src/lib/digital-audit.ts` (fonction pure, testée sans
base) ; le script ne fait que lire et afficher. Un droit légitimement en
attente — précommande non sortie, licence sans clé, rendez-vous honoré — ne
produit aucun bruit.

## 12. Le vendeur aussi

Le vocabulaire de l'acheteur était propre ; côté vendeur, le service
après-vente parlait encore fichier pour tout le monde. Trois phrases et un
bouton, dans `DIGITAL_SELLER` (`src/lib/digital-cta.ts`) :

| Nature | Bouton | Après l'envoi | Ce qui manque | Le geste |
|---|---|---|---|---|
| Fichier | Renvoyer le lien | Lien de téléchargement renvoyé | le fichier a été retiré du produit | ajoutez-le de nouveau |
| Accès | Renvoyer l'accès | Lien d'accès renvoyé | le lien a été retiré du produit | ajoutez-le de nouveau |
| Location | Renvoyer l'accès | Lien de location renvoyé | le lien a été retiré du produit | ajoutez-le de nouveau |
| Précommande | Renvoyer le lien | Lien de retrait renvoyé | le fichier a été retiré du produit | ajoutez-le de nouveau |
| Rendez-vous | Renvoyer le rendez-vous | Rendez-vous renvoyé | le lien de session a été retiré | ajoutez-le de nouveau |
| Licence | Renvoyer la clé | Clé renvoyée | aucune clé n'est disponible en stock | ajoutez des clés au stock |

Ce que ça change concrètement :

- **Le bouton du tiroir commande** dit ce qu'il renvoie : « Renvoyer la clé »
  sur une licence, « Renvoyer le rendez-vous » sur un créneau. Il était écrit
  « Renvoyer le lien » pour les six natures.
- **Le refus d'envoi** nomme ce que le vendeur doit aller ajouter — et pas un
  fichier sur une offre qui n'en a jamais eu.
- **« +5 retraits »** parle le compteur de la nature (`digitalUsageLabel`) :
  ouvertures pour un accès, consultations pour une licence.
- **Les droits réparés** (« Créer les droits manquants ») recopient la nature
  de la fiche. Ils étaient insérés sans `kind`, donc en **fichier** par défaut :
  réparer un rendez-vous créait un droit qui s'annonçait comme un
  téléchargement, et la page d'accès refusait ensuite un contenu qui n'en était
  pas un. Une date de retrait n'est plus posée que sur un fichier ou une
  précommande, et une précommande ou une licence réparée naît `pending`.

### Deux compteurs, deux questions

Le tableau de bord affichait « Ouvertures » en sommant `download_count`, qui
n'augmente qu'à la fin d'un transfert de fichier. Deux conséquences, toutes
deux constatées en production :

- un acheteur d'**accès**, de **licence** ou de **rendez-vous** n'a aucun octet
  à transférer : sa visite ne comptait jamais, la carte restait à zéro et le
  **taux de récupération** figé ;
- même pour un fichier, l'incrément était lancé sans être attendu, après la fin
  du flux : la réponse était déjà partie, l'écriture pouvait ne jamais arriver.

Depuis, la page `/telechargement/<jeton>` compte une **ouverture** à chaque
visite réelle (droit vérifié, ni préchargement de Next ni aperçu de lien de
messagerie), et le compteur de retraits reste ce qu'il était — il porte le
quota, il ne doit pas bouger sur une simple visite.

| Mesure | Où elle vit | Ce qu'elle répond |
|---|---|---|
| `download_count` | colonne du droit | « combien de retraits reste-t-il ? » (quota) |
| `context->>'opens'` | sac `context` du droit | « combien de fois l'acheteur est-il venu ? » (statistiques) |

Le compteur d'ouvertures vit dans `context` **sans migration** : la base de
production n'est migrée que sur demande, et un `SELECT` sur une colonne absente
casserait la page de l'acheteur au déploiement suivant. L'incrément est
atomique (`jsonb_set` + `||`), ne touche pas les autres clés du contexte
(durée, créneau, montant libre), et il est rejoué par un test dans un
PostgreSQL jetable — `tests/security/digital-opens-sql.test.mjs`.

Ce que ça change à l'écran :

- **« Ouvertures »** somme les ouvertures sur la période ; **« Taux de
  récupération »** compte un acheteur récupéré s'il a ouvert son lien **ou**
  retiré son fichier (les achats antérieurs au compteur restent comptés).
- **La couture est assumée** (`displayedOpens`) : les visites d'avant le 30/12
  ne sont pas en base, mais un retrait prouve au moins une ouverture. Sans
  cette règle, la carte affichait « Ouvertures 0 » à côté d'un taux de
  récupération à 67 % — deux chiffres vrais, une impression de panne.
- **La fiche de commande** affiche « Ouvertures » et « Dernier accès » sur le
  compteur d'ouvertures ; le badge reste précis par nature — un fichier est
  « Téléchargé » seulement s'il a été retiré.
- **La relance « lien reçu, jamais ouvert »** ne vise plus un acheteur d'accès
  déjà venu.
- **Le cache des commandes** (`unstable_cache`, 60 s) est invalidé à chaque
  ouverture et à chaque retrait, et le tableau de bord redemande ses données
  au retour sur l'onglet.

## 13. La bibliothèque de l'acheteur

Dernière surface qui parlait fichier à tout le monde : l'onglet « Mes achats »
du compte (`src/components/buyer/FilesTab.tsx`). Le titre était déjà neutre,
mais trois choses restaient au vocabulaire du fichier.

| Ce qui s'affichait | Ce qui s'affiche |
|---|---|
| « 3 achats · 12 téléchargements » (somme de tout) | Un compteur par famille : « 4 téléchargements · 3 ouvertures · 4 consultations » |
| « lien valable jusqu'au 12 mars » sur une licence | « licence valable jusqu'au », « retrait possible jusqu'au » pour une précommande |
| « Lien expiré » sur une location ou une licence | Le mot de ce qui s'est arrêté : « Location terminée », « Licence expirée », « Créneau passé » |
| « Vos fichiers sont momentanément indisponibles » | « Vos achats sont momentanément indisponibles » |

Les trois tables vivent dans `src/lib/digital-cta.ts`, à côté des autres :

- **`digitalUsageSummary`** — additionne par famille (fichier, accès, licence)
  et laisse `digitalUsageLabel` décider du mot. Des retraits et des
  consultations ne s'additionnent pas : un acheteur qui n'a qu'un rendez-vous
  et une licence ne lit jamais « téléchargements ».
- **`DIGITAL_DEADLINE_REACHED`** — le mot de l'échéance atteinte, par nature.
  Le tiroir commandes l'utilise aussi : « Échéance dépassée » a disparu, les
  deux écrans disent désormais le même mot.
- **`digitalDeadlineLabel`** — comment annoncer la date qui ferme le droit.

Un créneau passé est maintenant traité comme une échéance dans la
bibliothèque : le rendez-vous n'affichait plus rien à ouvrir, mais son état
restait « Créneau confirmé ».

## État de la refonte (P0 → P7)

| Lot | Ce qu'il a réglé |
|---|---|
| P0 | Le noyau : six natures, un mot par nature (`digital-cta.ts`) |
| P1 | Le formulaire vendeur et la feuille d'achat, même source |
| P2 | Les alertes du vendeur et l'export CSV |
| P3 | Les écrans vendeur (commandes, suivi, tableau de bord) |
| P4 | Les messages qui partent après l'achat (reçu, push, rappel J-7) |
| P5 | La couche qui décide : états du droit, création, clés, diagnostic |
| P6 | Les actions vendeur : renvoyer, réparer, compter |
| P7 | La bibliothèque de l'acheteur |

Ce qui n'a **pas** changé et ne doit pas être promis : voir §6. Aucune de ces
phases n'ajoute de fonctionnalité — elles changent les mots pour qu'ils
disent la vérité de ce qui est vendu.

## 14. Le diagnostic, hors du tableau de bord

Le script `db:audit:digital` disait la vérité, mais seulement à qui savait le
lancer. Une carte **Cohérence des droits** l'a un temps porté dans le tableau
de bord ; elle a été **retirée** : sur une base saine elle affichait « aucune
incohérence » à la première place, sans rien apprendre. Le diagnostic reste
disponible en ligne de commande et sur la page `/sante-numerique`.

Ce qui suit décrit ce que la carte offrait, et reste la cible de la page de
santé numérique.

| Ce que le vendeur voit | Ce qu'il fait |
|---|---|
| Un compte par cause, la plus fréquente d'abord (« 3 × Licence active sans clé ») | Il reconnaît la panne sans lire un journal |
| Le geste qui répare, sous chaque cause (« Ajoutez des clés au stock ») | Il sait quoi faire, pas seulement ce qui casse |
| Jusqu'à cinq cas nommés (produit + nature) | Il retrouve l'acheteur concerné |
| Un bouton **Ouvrir la commande** | Il répare là où l'action existe déjà |
| « N autres cas — npm run db:audit:digital » | Il sait que la carte est un échantillon, pas un total trompeur |

Deux questions distinctes, deux cartes, aucun recouvrement de sens :

- **« À traiter maintenant »** (les alertes, §8) : on ne *peut pas* servir —
  e-mail jamais parti, contenu absent, paiement en attente.
- **le diagnostic** (désormais sur `/sante-numerique`) : on a servi, mais le
  droit ne correspond pas à ce qui a été vendu — licence active sans clé,
  créneau annulé, révocation à moitié faite.

Un diagnostic en panne ne casse pas le tableau de bord : la carte disparaît et
l'erreur reste dans les journaux. La lecture est bornée à 500 droits par
boutique, et le calcul se fait en mémoire sur ces lignes — aucun N+1.

### Une seule vérité, trois affichages

`buildDigitalAuditReport` produit le rapport (compte par cause + échantillon) ;
la page de santé numérique et le script l'affichent chacun à leur manière, et
`loadDigitalAudit` ne fait que lire les droits d'une boutique. Aucune règle
n'est recopiée : ajouter une cause dans `DIGITAL_RIGHT_ISSUE` la fait
apparaître partout.

## 15. La page « Santé numérique »

Adresse : `/sante-numerique` (boutiques numériques uniquement). Elle déplie ce
que les cartes du tableau de bord montraient en échantillon, et **ne réinvente
aucune action** : chaque ligne mène à l'écran où l'action existe depuis P5–P6.

| Section | La question à laquelle elle répond |
|---|---|
| Trois chiffres | Combien de droits lus, combien de livraisons bloquées, combien de droits incohérents |
| Livraisons bloquées | L'acheteur a payé et ne peut rien ouvrir — groupé par cause (`DIGITAL_ALERT_LABEL`) |
| Droits incohérents | Servi, mais pas comme annoncé — compte par cause et cas nommés |
| Acheteurs à relancer | Envoi reçu, jamais ouvert après 48 h |

Chaque ligne mène à `/orders?order=<id>`, ou à `/inventory/<id>/edit` quand il
manque le contenu de l'offre. Les libellés de cause et de bouton viennent de
`DIGITAL_ALERT_LABEL` et `DIGITAL_ALERT_ACTION_LABEL` (une seule table, utilisée
aussi par le tableau de bord).

La carte du tableau de bord s'affiche maintenant **même quand tout est
cohérent** (« Aucune incohérence ») : c'est le seul chemin permanent vers la
page, et un diagnostic qui disparaît quand il va bien est un diagnostic qu'on
oublie.

## 16. Trente rayons de plus

`CATEGORY_MAPPING` (`src/constants.ts`) gagne **30 sous-catégories**, chacune
rattachée à une catégorie parente déjà existante :

| Rayon | Ajouts |
|---|---|
| Cosmétique & Emballage | Flacons & Pots · Étiquettes & Stickers · Sacs Kraft & Emballage |
| Électronique & High-Tech | Accessoires Téléphone · Informatique · Énergie & Solaire |
| Mode & Accessoires | Bijoux & Fantaisie · Pagnes & Tissus · Lunettes |
| Épicerie & Supermarché | Produits Locaux · Épices & Condiments · Céréales & Légumineuses · Huiles & Corps Gras · Hygiène & Entretien · Bébé & Couches |
| Restauration & Livraison Rapide | Grillades & Braisés · Poisson & Fruits de Mer · Jus & Cocktails · Pâtisserie |
| Mobilier & Décoration | Cuisine & Vaisselle · Linge de Maison |
| Beauté, Santé & Bien-être | Soins Capillaires · Parfums · Compléments Alimentaires |
| Auto & Moto | Pièces Détachées · Lubrifiants & Huiles Moteur |
| Sport & Loisirs | Équipement Sportif · Vélos & Trottinettes |
| Bricolage & Jardin | Peinture & Revêtement |
| Livres & Papeterie | Fournitures Scolaires |

La migration **0082_product_categories_more.sql** pose les mêmes lignes en base
(mêmes libellés, mêmes slugs, mêmes parents), de façon idempotente
(`ON CONFLICT (name) DO NOTHING`). Le formulaire lit la taxonomie live quand
elle existe et retombe sur le code sinon : les deux sources doivent rester
identiques, et un test le vérifie ligne à ligne.

## 17. Le formulaire produit sans filigrane

Sur `/inventory/new?type=store`, les trois étapes de champs ne portent plus
**aucun `placeholder`** : ni les exemples de nom, de description, de prix, de
code-barres ou de conditionnement, ni les classes `placeholder:text-…`
devenues inutiles. Le champ de recherche de la liste garde le sien — il
n'appartient pas au formulaire.

Les libellés de champ restent en place : retirer une suggestion ne doit jamais
retirer le nom du champ pour un lecteur d'écran.
