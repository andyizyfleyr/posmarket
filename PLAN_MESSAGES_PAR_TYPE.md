# Plan — messages cohérents par type de boutique (`shopping` / `food` / `digital`)

**Statut : proposition à valider. Aucune ligne de code applicatif n'a été écrite pour ce plan.**
Document préparé le 16/12/2026 sur la branche `arena/d4b1f3cd-posmarket` (base `2d36150`).

---

## 0. Ce que dit le code aujourd'hui (constat vérifié)

| Fait | Preuve |
|---|---|
| Le type de boutique existe déjà : `'shopping' \| 'food' \| 'digital'` | `src/db/schema.ts:60, 106, 142` — `BusinessVertical` dans `src/types.ts:24` |
| Il est utilisé **48 fois** dans `src/` | `grep -rn BusinessVertical` |
| Il n'est **jamais** utilisé dans `src/lib/email.ts` (0 occurrence) | les 32 gabarits sont identiques pour un plat, un colis et un fichier |
| La remise réelle est portée par la **commande**, pas la boutique : `fulfillment = PICKUP \| SELLER_DELIVERY \| COURIER \| DIGITAL` | `src/types.ts:154` |
| Les délais par type existent déjà : `preparationTime`, `prepTimeMin`, `deliveryEtaMin` | `src/db/schema.ts:134, 257` ; `src/types.ts:74` |
| Le vocabulaire « colis » est codé en dur dans 25 endroits de `src/` | `grep -rn "colis"` |

Conséquence : rien à migrer côté base pour personnaliser les textes. Le travail est **du texte, une couche de résolution, et des boutons**.

---

## 1. Partie A — Ce qui part chaque jour, et d'où vient le « 09h37 »

### 1.1 Les 4 crons déclarés (`vercel.json`)

| Route | `schedule` (UTC) | Heure Cotonou | Rôle |
|---|---|---|---|
| `/api/cron/service-payments` | `0 6 * * *` | 07:00 | paiements de service |
| `/api/cron/schema-check` | `0 7 * * *` | 08:00 | vérification de schéma |
| `/api/cron/notifications` | `0 8 * * *` | **09:00** | e-mails destinés aux vendeurs/acheteurs + relances |
| `/api/cron/subscriptions` | `0 9 * * *` | 10:00 | synchronisation des abonnements (Kkiapay/SasPay) |

**Aucun cron n'est déclaré à `:37`.** Le 09h37 ne vient donc pas d'une planification écrite : il vient de l'exécution (voir 1.3).

### 1.2 Déroulé exact du cron de 08:00 UTC (`/api/cron/notifications`)

Dans l'ordre, dans le même appel :

1. `processDueNotifications()` — vide les lignes `PENDING`/`SCHEDULED` échues de `notification_outbox` ;
2. `sendPendingReviewRequests()` — **`DEMANDE_AVIS`** pour les commandes à J+2, sauf boutiques ayant le système d'avis activé ;
3. `sendStaffDailyRecap()` — **`RECAP_VENTES_JOUR`**, une fois pour le propriétaire **et une fois par membre du staff** ;
4. `sendWeeklyVendorReports()` — **`RAPPORT_VENDEUR_HEBDO`** (lundi uniquement) ;
5. `sendWeeklyAdminReport()` — **`RAPPORT_ADMIN`** (lundi uniquement, toi) ;
6. `runMarketingJobs()` — relances commerciales (`RELANCE_PANIER_ABANDONNE`, `RELANCE_CLIENT_DORMANT`, `RAPPEL_EXPIRATION`, `OFFRE_FLASH`).

### 1.3 Pourquoi 09h37 et pas 09h00 — 3 causes, par ordre de probabilité

**a) Le plan Vercel ne garantit pas la minute.** Sur un projet Hobby, un cron `0 8 * * *` est déclenché *dans l'heure* 08:00–08:59 UTC, pas à la minute. 08:37 UTC = **09h37 Cotonou**. C'est l'explication la plus probable, et elle explique aussi pourquoi l'heure change selon les jours.
→ Vérification : Vercel → Projet → *Cron Jobs* → historique d'invocations (heure exacte du `GET /api/cron/notifications`).

**b) L'envoi est séquentiel.** Chaque e-mail est rendu puis remis un par un (une requête SMTP par destinataire, plus les lectures en base avant chaque envoi). Sur une trentaine de boutiques × (1 propriétaire + N staff), les derniers messages d'un même lot partent **20 à 40 minutes après le début du cron**.

**c) Une ligne `scheduledAt` dans l'outbox.** `notify()` accepte une date future ; ces lignes sont servies au premier passage après l'échéance.

→ Vérification objective, une seule requête (à lancer sur la base de prod) :

```sql
select event_type,
       date_trunc('minute', sent_at) as minute,
       count(*)
from notification_outbox
where provider = 'email' and sent_at > now() - interval '4 days'
group by 1, 2 order by 2 desc;
```

Cette requête te donne, minute par minute, **quels e-mails sont réellement partis à 09h37** — c'est la preuve définitive, meilleure que toute déduction.

### 1.4 La liste exacte des e-mails quotidiens

| E-mail | Destinataire | Fréquence | Texte actuel (extrait) |
|---|---|---|---|
| `RECAP_VENTES_JOUR` | propriétaire **+ chaque membre du staff** | tous les jours, 09h00 → 09h40 | « Récap des ventes — {boutique} » / « Ventes du jour chez {boutique} : N commande(s) pour X FCFA. » |
| `DEMANDE_AVIS` | acheteur | tous les jours, commandes à J+2 | « Votre avis sur {boutique} » |
| `RAPPORT_VENDEUR_HEBDO` | vendeur | **lundi** seulement | « Votre rapport hebdomadaire — {boutique} » |
| `RAPPORT_ADMIN` | toi | **lundi** seulement | « Rapport hebdomadaire PosMarket » |
| `RELANCE_PANIER_ABANDONNE` | acheteur | tous les jours (24h / 72h après panier) | « Votre panier vous attend » |
| `RELANCE_CLIENT_DORMANT` | acheteur | tous les jours (seuil ~20 j) | « {boutique} a des nouveautés » |
| `RAPPEL_EXPIRATION` | vendeur | tous les jours (~20 j avant) | rappel d'abonnement |
| `OFFRE_FLASH` | abonné opt-in | quand le vendeur en programme une | promo |

Et à **10h00 Cotonou** (cron `subscriptions`), uniquement lorsqu'un paiement est détecté : `ABONNEMENT_ACTIVE`, `FACTURE_PAIEE`.

**En résumé : 1 à 2 e-mails par jour et par boutique, plus le staff ; le lundi s'y ajoute le rapport.**

### 1.5 Le cas le plus gênant : le récap part à 09h du matin

À 09h00, la requête compte les commandes depuis **minuit** (`today.setHours(0,0,0,0)`). Le vendeur reçoit donc un « récap du jour » quasi vide — 0 à 3 commandes — **et ce n'est pas un récap de la journée**. C'est l'e-mail que le vendeur perçoit comme spam, et c'est aussi celui qui arrive à 09h37.

---

## 2. Partie B — Envois abusifs : inventaire, cause racine, correctif

| # | Envoi | Ce qui se passe réellement | Cause racine (fichier) | Correctif proposé |
|---|---|---|---|---|
| 1 | **`ABONNEMENT_EXPIRANT`** | 1 e-mail **par jour pendant 7 jours** (fenêtre d'expiration), + WhatsApp + notification interne | `checkSubscriptionExpirations()` (`notifications.ts:630-677`) n'utilise **ni `marker` ni `alreadyNotified`** | 2 envois seulement : **J-7** et **J-1**, avec marqueur `expiring-{dateFin}-{storeId}` ; WhatsApp uniquement à J-3 |
| 2 | **`ABONNEMENT_EXPIRE`** | 1 e-mail **par jour, indéfiniment**, tant que `subscriptionStatus` reste `ACTIVE` alors que la date est passée | même fonction ; le statut n'est pas repassé à `EXPIRED` | marqueur `expired-{dateFin}` → **1 seul envoi** + le cron de 10h solde le statut |
| 3 | **`RECAP_VENTES_JOUR`** | **1 e-mail par personne** (propriétaire + chaque membre du staff) **chaque jour**, à 09h, avec un contenu quasi vide | `sendStaffDailyRecap()` ligne par ligne sur `getStaffEmails()` | **1 seul e-mail par boutique** (propriétaire ; staff en copie cachée s'il y a lieu), **à 20h00 Cotonou**, et seulement si `count > 0` |
| 4 | **`DEMANDE_AVIS`** | 1 demande **par commande** ; un client qui commande 5 fois reçoit 5 demandes | `sendPendingReviewRequests()`, cutoff J+2, pas de plafond par client | max **1 demande par client et par mois** (marqueur `review-{client}-{AAAA-MM}`) |
| 5 | **Relances marketing** | panier 24h **et** 72h ; dormant relancé dès que le seuil est franchi ; cumul possible de 3 à 4 messages/mois | `runMarketingJobs()` (`marketing-server.ts`) | plafond dur **4 e-mails commerciaux/mois et par client**, toutes campagnes confondues ; un client qui a commandé entre-temps n'est plus relancé |
| 6 | **Triple trace `inapp` + `whatsapp` + `email`** | un même événement crée jusqu'à **3 lignes** d'outbox → le fil de notifications et l'historique semblent triplés | `notify()` (`notifications.ts:214-390`) | conserver l'e-mail et 1 ligne d'historique ; ne créer la ligne WhatsApp **que si WhatsApp est configuré et le client opt-in** |
| 7 | **Lignes WhatsApp jamais délivrées** | si le jeton WhatsApp est absent, les lignes restent `PENDING` et sont re-testées chaque jour ; accumulation invisible | `deliverOutboxRow()` | marquer `SKIPPED` immédiatement (« canal non configuré ») ; ne plus retenter |
| 8 | **Retentatives sans plafond de temps** | une ligne `FAILED` (3 tentatives) repart à chaque exécution dans certaines boucles | `processDueNotifications()` | verrou `attempts >= 3` définitif + backoff, jamais de rejeu d'un e-mail déjà accepté par le serveur SMTP |

### Correctif transversal (la vraie racine)

Le dédoublonnage actuel repose sur une **recherche textuelle** : `alreadyNotified()` fait un `LIKE '%marqueur%'` sur la colonne `params`. C'est approximatif, ça ne couvre pas le canal WhatsApp, et un appelant qui oublie le marqueur renvoie chaque jour.

Proposition : colonne `dedupe_key` sur `notification_outbox` **avec index unique**, alimentée par `notify()` à partir de l'événement + de l'objet (commande, client, date de fin d'abonnement, jour). Une seconde insertion avec la même clé est ignorée par la base. Cela rend les 8 cas ci-dessus impossibles **par construction**, même si un futur appelant oublie le marqueur.

---

## 3. Partie C — Personnalisation par type de boutique

### 3.1 Le principe (3 niveaux, dans cet ordre)

1. **`order.fulfillment`** quand il existe — c'est la vérité de la commande : `DIGITAL` = fichier, `PICKUP` = retrait, sinon livraison.
2. **`store.businessType`** (`food` / `digital` / `shopping`) — pour tout ce qui n'est pas une commande (stock, récap, avis, bienvenue) et comme secours.
3. **Repli legacy** : boutiques sans `businessType` → détection par catégorie principale (`"Restauration & Livraison Rapide"` existe déjà dans `ProductDetailsView.tsx:775`), défaut `shopping`.

Un seul fichier de vérité : **`src/lib/vertical-copy.ts`** — `verticalOf(store)` + `copy(eventKey, vertical)` renvoyant les chaînes. Les 32 renderers de `email.ts` lisent ce catalogue au lieu de leurs littéraux. Zéro duplication, et un seul endroit à relire pour toi.

`notify()` résout le vertical une fois et le glisse dans `emailData.vertical` (déjà transporté jusqu'au rendu, `params.d`) → **aucun appelant à modifier**, y compris pour les e-mails programmés.

### 3.2 Matrice des textes — événement × type

| Événement | `shopping` | `food` | `digital` |
|---|---|---|---|
| `CONFIRMATION_COMMANDE` (acheteur) | « Nous préparons votre colis. » · CTA **Suivre ma commande** | « La cuisine prépare votre commande. Prête dans ~{prepTimeMin} min. » · CTA **Suivre ma commande** | « Votre paiement est confirmé. Vos fichiers sont disponibles. » · CTA **Télécharger mes fichiers** |
| `NOUVELLE_COMMANDE` (vendeur) | « Nouvelle commande — à emballer puis à remettre au livreur. » | « Nouvelle commande — à lancer en cuisine. Prép. {prepTimeMin} min. » | « Nouvelle commande — vérifiez le paiement, le fichier se débloque seul. » |
| `COMMANDE_PRET` | « Votre colis est prêt. Retrait en boutique ou livraison. » | *retrait* : « Votre commande est prête, présentez votre référence au comptoir. » · *livraison* : « Votre repas est prêt, le livreur part. » | **jamais envoyé** (rien à préparer) |
| `COMMANDE_EXPEDIEE` | « Votre colis est parti. » (texte actuel, correct) | « Votre commande a quitté la cuisine. {livreur} arrive. » | **jamais envoyé** — remplacé par `ACCES_FICHIER` |
| `COMMANDE_LIVREE` | « Votre colis a été livré. » | « Votre commande vous a été remise. Bon appétit ! » CTA **Commander à nouveau** | **jamais envoyé** (déjà couvert par `ACCES_FICHIER`) |
| `ACCES_FICHIER` | — | — | « Vos fichiers sont prêts » + avertissement « ce lien expire le … » (déjà bon) |
| `LIVRAISON_ECHEC` | « Le livreur n'a pas pu remettre le colis. » | « La livraison n'a pas abouti : la boutique vous rappelle pour un nouveau passage. » | **jamais envoyé** |
| `COMMANDE_ANNULEE` | « Votre commande a été annulée. » | idem + « aucun montant n'a été débité » si paiement en ligne | idem |
| `RUPTURE_STOCK` / `ALERTE_STOCK_BAS` | « Stock restant : N. Les clients ne peuvent plus commander ce produit. » | « Portions restantes : N. Pensez à retirer le plat du menu. » | **jamais envoyé** (stock non applicable) |
| `RECAP_VENTES_JOUR` | « N commande(s), X FCFA, Z colis à expédier. » | « N commande(s) servies, panier moyen Y FCFA, plat le plus vendu : … » | « N vente(s), X FCFA, Y téléchargement(s). » |
| `RAPPORT_VENDEUR_HEBDO` / `RAPPORT_ADMIN` | CA + commandes (inchangé) | CA + commandes + **ticket moyen** | CA + ventes |
| `DEMANDE_AVIS` | « Comment s'est passée votre commande ? » | « Comment était votre repas ? » | « Le fichier était-il conforme à vos attentes ? » |
| `RELANCE_PANIER_ABANDONNE` | « Votre panier vous attend. » | « Votre panier vous attend — la cuisine est ouverte. » | « Votre panier vous attend, téléchargement immédiat après paiement. » |
| `BIENVENUE` | « Bienvenue sur {boutique}. » | « Bienvenue chez {boutique}, commandez en 2 minutes. » | « Bienvenue sur {boutique}, livraison immédiate par téléchargement. » |

### 3.3 Ce qu'il faut **retirer**, pas réécrire

- `digital` : les trois e-mails de transport (`COMMANDE_EXPEDIEE`, `COMMANDE_LIVREE`, `LIVRAISON_ECHEC`) et les deux alertes de stock **ne doivent jamais être émis**. La page de suivi n'affiche pas de chronologie de livraison.
- `food` : plus aucune occurrence du mot « colis » (25 dans `src/`) → « commande », « plat », « course ».
- `shopping` : les textes actuels restent (ils sont justes) — seul le CTA « Suivre ma commande » est conservé.

### 3.4 Les autres surfaces incohérentes (le vendeur et l'acheteur les voient)

| Surface | Ce qui s'affiche aujourd'hui | Correction |
|---|---|---|
| `src/app/suivi/[token]/page.tsx:173,194` | `isPickup = PICKUP \|\| DIGITAL` → un fichier acheté affiche **« Retrait en boutique »** | `DIGITAL` → **« Téléchargement »** + bouton « Télécharger mes fichiers » ; timeline de livraison masquée |
| `src/views/OrdersView.tsx:415-419` + bouton l.1124 | libellés « Prête / En route / À livrer », bouton unique **« Passer en cours » → « Marquer livrée »** | `food` : **« En cuisine »** → **« Prête »** → **« Remise au livreur »** → **« Livrée »** ; `digital` : **« Accès envoyé »**, colonne logistique masquée ; `shopping` : inchangé |
| `src/lib/push-templates.ts:111` | « Commande expédiée — Votre commande a été expédiée par {boutique} » | même matrice que 3.2 pour le push |
| `src/app/actions/orders.ts:117-125` | WhatsApp/SMS : « …est prête. Présentez votre référence lors du retrait. » même pour une livraison | message WhatsApp par variante de `fulfillment` |
| `src/views/storefront/ProductDetailsView.tsx:657` | onglet **« Livraison »** sur un produit digital | « Téléchargement » ; en `food`, « Livraison » → « Prêt en {prepTimeMin} min » |
| `src/lib/email.ts:1031-1035` (gabarit `COMMANDE_A_PREPARER`, jamais envoyé) | « Le colis attend d'être emballé » + bouton « Préparer le colis » | soit branché en `food` (« commande reçue en cuisine »), soit supprimé — voir Partie D |

### 3.5 Ce que le vendeur voit dans ses réglages

Aucune nouvelle case à cocher : le vertical est déduit automatiquement. Un bandeau discret dans *Réglages → Boutique* (« Vos messages sont adaptés à un restaurant ») suffit, pour qu'il sache pourquoi les textes diffèrent d'un confrère.

---

## 4. Partie D — Gabarits morts (à décider)

Quatre gabarits sont visibles dans la galerie de test (`EMAIL_TEST_EVENTS`, `email.ts:1308-1334`) mais **ne sont jamais émis par aucun flux réel** :

| Gabarit | Références d'envoi | Décision proposée |
|---|---|---|
| `COMMANDE_A_PREPARER` | 0 | brancher en `food`/`shopping` (vendeur), avec les textes de 3.2 — sinon le supprimer |
| `RECU_PAIEMENT` | 0 | brancher à l'encaissement (acheteur) avec variante par type |
| `JALON_MILESTONE` | 0 | supprimer (aucun flux ne calcule de jalon) |
| `VERIFICATION_COMPTE_OK` | 0 | brancher après vérification d'e-mail, ou supprimer |
| `ALERTE_TECHNIQUE` | 0 | supprimer |

Aujourd'hui le vendeur ouvre « Tester un e-mail », voit ces modèles et croit qu'ils partent : c'est une incohérence en soi.

---

## 5. Partie E — Découpage proposé (charge et fichiers)

| Lot | Contenu | Fichiers principaux | Charge |
|---|---|---|---|
| **1** | Textes par vertical : e-mails, push, WhatsApp | `src/lib/vertical-copy.ts` (nouveau), `src/lib/email.ts`, `src/lib/notifications.ts`, `src/lib/push-templates.ts`, `src/app/actions/orders.ts` | ~1,5 j |
| **2** | Dashboard vendeur + page de suivi | `src/views/OrdersView.tsx`, `src/app/suivi/[token]/page.tsx`, `src/views/storefront/ProductDetailsView.tsx` | ~1 j |
| **3** | Anti-abus : dédoublonnage, plafonds, WhatsApp `SKIPPED` | `src/lib/notifications.ts`, `src/lib/marketing-server.ts`, migration `dedupe_key` + index unique | ~1 j |
| **4** | Nettoyage des gabarits morts + galerie de test | `src/lib/email.ts` | ~0,5 j |

**Total ≈ 4 jours.** Règles conservées : un lot complet avant tout déploiement en prod, tout passe par une PR mergée sur `main`, `npx tsc --noEmit` puis `next build` avant chaque livraison.

**Recette par lot** (à exécuter avant merge) : 4 commandes témoins — `shopping` + colis, `food` + retrait, `food` + livraison, `digital` + fichier — puis vérifier : l'e-mail reçu, la notification push, le message WhatsApp, la page `/suivi/{token}`, les boutons du dashboard, et l'absence de doublon dans `notification_outbox` sur 48 h.

**Risques et parades** :
- boutiques anciennes sans `businessType` → repli par catégorie, défaut `shopping` (aucune régression visible) ;
- e-mails déjà programmés au moment du déploiement → ils ont `emailData` figé, donc l'ancien texte ; fenêtre de quelques heures, acceptable ;
- index unique `dedupe_key` sur une table existante → migration en deux temps (colonne nullable, remplissage, puis index) pour ne bloquer aucun envoi en cours.

---

## 6. Décisions validées (16/12/2026)

| Question | Décision retenue |
|---|---|
| Récap quotidien | **20h00 Cotonou** (`0 19 * * *`), **un seul e-mail par boutique**, et **rien du tout s'il n'y a eu aucune vente** |
| Produits digitaux | **couper** les e-mails de transport et de stock ; seul l'accès au fichier reste |
| Gabarits morts | **brancher** `COMMANDE_A_PREPARER` et `RECU_PAIEMENT`, **supprimer** `JALON_MILESTONE`, `VERIFICATION_COMPTE_OK`, `ALERTE_TECHNIQUE` |
| Ordre | **tout livré d'un seul coup** (lots 1 à 4), pas de livraison partielle |

---

## 7. Ce qui a été livré dans cette passe

**Textes par type de boutique**

- `src/lib/vertical-copy.ts` (nouveau) : catalogue unique des textes `shopping` / `food` / `digital`, résolution du type (y compris fiches anciennes sans `businessType`, repli sur la catégorie), et liste des événements **impossibles** pour un fichier (`COMMANDE_EXPEDIEE`, `COMMANDE_LIVREE`, `LIVRAISON_ECHEC`, `COMMANDE_PRET`, `RUPTURE_STOCK`, `ALERTE_STOCK_BAS`).
- `notify()` résout le type **une fois** (cache 5 min sur le `storeSlug` déjà présent dans les `emailData`) et le transmet au rendu : aucun appelant n'a eu à changer.
- E-mails personnalisés : confirmation, commande prête, en route, livrée, nouvelle commande, commande à préparer, reçu, rupture / stock bas, demande d'avis, récap, rapport. Plus une seule occurrence de « colis » pour un restaurant ou un fichier.
- Push et WhatsApp alignés sur les mêmes textes.
- Page `/suivi/{token}` : un achat de fichier affiche **« Téléchargement »**, sans chronologie de transport, sans adresse, sans livreur.
- Dashboard vendeur : bouton d'étape (`Lancer la préparation` / `Remise au client` / `Vérifier le paiement`), libellés logistiques (`À préparer`, `En cuisine`, `À débloquer`).
- Fiche produit : onglet **« Téléchargement »** pour un fichier, plus de ligne « Livraison ».

**Anti-abus**

- `dedupe_key` + index unique sur `notification_outbox` (migration `0074`, idempotente) : un même message ne peut plus partir deux fois, même si un job repasse.
- `ABONNEMENT_EXPIRANT` : **J-7 et J-1** seulement (au lieu de 7 jours de suite).
- `ABONNEMENT_EXPIRE` : **un seul envoi** par échéance.
- `DEMANDE_AVIS` : **une par client et par mois** (au lieu d'une par commande).
- Relances marketing : plafond dur de **4 messages / mois / client**, toutes campagnes confondues.
- `RECAP_VENTES_JOUR` : 20h, un seul destinataire, aucune vente = aucun e-mail.
- Stock : plus aucune alerte pour une boutique de fichiers.
- Nouveau cron `/api/cron/recap` (`0 19 * * *`) ; le cron de 9h ne garde que la file, les avis et les relances.

**Gabarits**

- `COMMANDE_A_PREPARER` devient le mail de travail du vendeur en `shopping`/`food` (emballer / lancer en cuisine) ; en `digital`, c'est `NOUVELLE_COMMANDE` qui part (rien à préparer).
- `RECU_PAIEMENT` part à l'encaissement, une seule fois par commande, sur tous les canaux de paiement.
- `JALON_MILESTONE`, `VERIFICATION_COMPTE_OK`, `ALERTE_TECHNIQUE` supprimés partout (types, registre, rendu, push, galerie de test).

**Vérifications passées** : `npx tsc --noEmit` sans erreur, `npm run build` complet, contrôles unitaires du catalogue (aucun « colis » en `food`/`digital`, filtres d'événements, libellés d'étapes).

**Ce qui reste à observer en production** : le volume réel d'e-mails sur 48 h (`notification_outbox` : une ligne `email` par événement, plus de doublon), et l'heure effective du cron de 20h dans les journaux Vercel.
