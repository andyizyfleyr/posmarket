# SasPay — paiements d'abonnement

SasPay est une passerelle d'encaissement d'abonnements, au même titre que Kkiapay, FedaPay et FeexPay. Le vendeur est redirigé vers le checkout hébergé SasPay ; le choix du réseau et la saisie du numéro ou de la carte se font sur cette page. L'intégration ne réalise ni retraits ni paiements softpay directs.

## Mise en service

1. Appliquer `drizzle/0025_saspay_subscriptions.sql` à la base avant de déployer le code, par exemple avec `npm run db:migrate` ou `node scripts/apply-migration.mjs drizzle/0025_saspay_subscriptions.sql`. La migration ajoute les identifiants SasPay et les champs de rapprochement à `subscription_payments`, sans modifier les anciennes factures.
2. Configurer `APP_URL` dans l'environnement serveur avec l'URL publique HTTPS exacte de PosMarket, sans chemin ni barre finale, par exemple `https://votre-domaine.com`. `NEXT_PUBLIC_SITE_URL` est utilisé à défaut. Cette URL est nécessaire pour le retour du checkout.
3. Dans le tableau de bord SasPay, créer une clé d'API ayant le droit d'encaissement (`PAYIN` ou `BOTH`). Utiliser d'abord une clé `sk_test_...`, puis une clé `sk_live_...` en production. Le mode est déterminé par la clé **et par l'URL** : `sk_test_…` vers `https://sandbox-api.saspay.me/api/v1`, `sk_live_…` vers `https://api.saspay.me/api/v1`. Ces deux environnements sont disjoints chez SasPay : envoyer une clé de test à l'API de production renvoie 401, et inversement.
4. Créer dans le tableau de bord SasPay un webhook vers `https://votre-domaine.com/api/saspay/webhook` et l'abonner au minimum à `transaction.success` et `webhook.test`. Copier son `signing_secret` lorsqu'il est affiché : il ne sera plus visible ensuite.
5. Dans **PAM → Paramètres système → Passerelle de paiement**, saisir la clé API et le secret du webhook, sélectionner **SasPay**, puis enregistrer. Les deux secrets sont nécessaires pour activer SasPay. Ils ne sont jamais réaffichés ; un champ laissé vide conserve la valeur existante. Ils sont stockés dans `system_settings` comme les autres paramètres de paiement : protéger l'accès à la base et aux sauvegardes.

En alternative à la saisie dans l'admin, on peut configurer `SASPAY_API_KEY` et `SASPAY_WEBHOOK_SECRET` dans l'environnement serveur. Une valeur saisie dans l'admin prévaut sur la variable correspondante. Aucun secret ne doit être commité, exposé dans le navigateur ou inclus dans les journaux.

Pour vérifier les variables d'environnement et tester **en lecture seule** les routes `/countries/` et `/pricing/my-rates/` :

```bash
node scripts/check-saspay.mjs
```

Cette commande ne lit pas les secrets enregistrés dans l'admin. Les anciens clients mobiles doivent être mis à jour pour utiliser le checkout SasPay.

## Environnements et erreurs

- **Base d'URL déduite de la clé.** `saspayApiBase()` choisit `sandbox-api.saspay.me` pour `sk_test_…`, `api.saspay.me` sinon. Le choix est fait à chaque requête, jamais figé au chargement du module : changer la clé dans l'admin suffit, sans redéploiement.
- **Sonde de session.** **PAM → Paramètres système → SasPay → « Tester une session de paiement »** crée une session de test (jamais payée, aucun débit) et rapporte l'hôte du guichet, le format d'identifiant et les champs reçus — de quoi diagnostiquer un refus d'adresse sans accès aux journaux.
- **Sonde de connexion.** **PAM → Paramètres système → SasPay → « Tester la connexion »** appelle en lecture seule `GET /checkout-sessions/?page=1&page_size=1` avec la clé saisie (ou, à défaut, la clé enregistrée). La réponse indique l'environnement réellement contacté et, si SasPay la fournit, la raison du refus. Aucune transaction n'est créée. L'écran affiche les deux endpoints (production et test) pour rendre le routage visible.
- **Erreurs métier traduites.** SasPay renvoie `{ message, code }` ; le code est stable, le message ne l'est pas. `SaspayApiError.code` le conserve et `saspayBusinessMessage()` traduit les cas documentés : `merchant_suspended` (compte suspendu — plus jamais présenté comme une panne), `invalid_api_key`, `insufficient_balance`, `prepayment_otp_missing` (code USSD à demander au client), `idempotency_conflict`, `rate_limited`, `checkout_expired`. Le statut HTTP ne sert que de repli (401/403/422/429). Les erreurs de validation (objet champ → messages) restent génériques et ne sont jamais renvoyées telles quelles au client.
- **Montants.** `saspayPaymentAmounts()` expose ensemble `requested_amount` (prix demandé), `charged`/`debited_amount` (ce que le client a payé) et `net_amount` (ce que le marchand reçoit), avec `fee_charge_mode` (`ADD_ON`/`DEDUCTED`). La vérification continue de porter sur le montant **demandé** ; un reversement se calcule sur le **net**.

## Quand un appel échoue

Chaque échec dit sa cause, et les journaux serveur portent désormais une ligne `[saspay]` exploitable (`[saspay] POST sandbox-api.saspay.me/checkout-sessions/ → HTTP 401 code=invalid_api_key`). L'identifiant de session y est masqué (`{id}`) et la clé n'y figure jamais.

| Symptôme affiché | Cause réelle | Ce qu'on fait |
|---|---|---|
| « Le guichet SasPay est injoignable… » | Notre serveur n'atteint pas `api.saspay.me` / `sandbox-api.saspay.me` (DNS, egress, délai) | Vérifier la connectivité sortante du serveur, puis relancer. Aucun débit. |
| « SasPay rencontre un incident de son côté (erreur serveur) » | 5xx renvoyé par SasPay | Attendre quelques minutes. Aucun débit. |
| « SasPay a redirigé la requête » | L'API répond 30x (adresse changée, slash final, http→https) | Corriger la base d'URL ; on ne suit pas la redirection, sinon la clé partirait vers l'hôte d'arrivée. |
| « La réponse du guichet SasPay n'est pas celle attendue » | Session créée mais adresse ou identifiant rejeté (hôte inconnu, `http://`, slug absent) | **PAM → SasPay → « Tester une session de paiement »** : la sonde affiche l'hôte reçu et les champs présents. |
| « SasPay a renvoyé une réponse inattendue » | Corps non JSON ou enveloppe invalide (souvent une page de maintenance proxifiée) | Réessayer ; si cela persiste, vérifier que rien ne réécrit la réponse (proxy, WAF). |
| « La clé API SasPay est invalide ou expirée » | 401 / `invalid_api_key` | Vérifier la clé **et son environnement** (une `sk_test_` sur l'API live renvoie 401). |
| « Le compte SasPay est suspendu » | `merchant_suspended` | Contacter SasPay ; rien à corriger côté code. |
| « Cette session de paiement n'existe plus » | 404/410 sur une session ancienne | Relancer le paiement ; ne pas changer de clé tant que des paiements sont en attente. |
| « Ce réseau mobile money exige un code USSD… » | `prepayment_otp_missing` | Demander le code au client (`GET /pricing/my-rates/` expose `otp_required`). |

Délais : 15 s pour une création de session ou une vérification (`/payments/{id}/verify/`), 8 s pour une lecture. Un délai trop court transformait une réponse lente de SasPay en « service indisponible ».

## Encaissement des boutiques

Les boutiques peuvent activer SasPay. Deux porteurs, choisis par la boutique dans **Paramètres → Moyens de paiement → SasPay → « Qui encaisse ? »** :

| Choix | Clé utilisée | Ce que la boutique saisit |
| --- | --- | --- |
| **Compte PosMarket** (défaut) | Clé de la plateforme (PAM → SasPay) | Rien |
| **Mon compte SasPay** | Clé `sk_…` de la boutique, chiffrée (AES-256-GCM) | Sa clé API ; le secret du webhook s'il en crée un |

En mode « compte PosMarket », la plateforme encaisse et reverse au vendeur ; la clé plateforme ne quitte jamais le serveur et n'est jamais envoyée au navigateur. En mode « mon compte », la session, la vérification et la signature du webhook utilisent la clé de la boutique (`resolveSaspayStoreKey`). Le mode `env` de la boutique (Production/Sandbox) doit correspondre au préfixe de la clé : une clé `sk_test_…` est refusée en production, une `sk_live_…` en Sandbox.

Un paiement boutique confirmé après vérification (`statut PAID`, transaction `SUCCESS`, montant demandé exact, devise XOF) met la commande à `PAID`. Si `net_amount` est inférieur au montant demandé (frais `DEDUCTED`), l'écart est tracé dans les journaux ; `order_payments` ne stocke pas encore ces colonnes (migration à prévoir pour un rapprochement comptable ligne à ligne).

## Paiement dans l'onglet, au premier clic

**SasPay interdit l'encadrement.** Ses deux guichets servent
`X-Frame-Options: DENY` (nginx) :

| Hôte | En-tête constaté |
|---|---|
| `checkout.saspay.me` | `X-Frame-Options: DENY` |
| `sandbox-checkout.saspay.me` | `X-Frame-Options: DENY` |

Aucune iframe ne peut donc afficher son guichet, quel que soit le réglage de
notre côté. Le parcours d'achat direct en tient compte :

1. **le premier « Payer » suffit** : il crée la commande et la session SasPay,
   puis ouvre la page de paiement dans **le même onglet**. Il n'y a ni écran
   « Paiement à finaliser », ni second bouton, ni écran « Le guichet ne
   s'affiche pas ici » ;
2. le guichet ramène l'acheteur sur `/api/store-payments/saspay/return?payment=…`,
   qui revérifie le paiement puis redirige vers `/suivi/<jeton>` — le fichier y
   apparaît dès que `PAID` est confirmé ;
3. si l'acheteur revient en arrière, la feuille affiche « Paiement en cours » et
   « Rouvrir le paiement » : la même session, pas une seconde commande.

Le suivi `refreshStorePaymentAction` (toutes les 4 s) reste actif au retour en
arrière : dès que le serveur confirme `PAID`, la feuille passe au succès et
récupère le jeton du fichier. Le webhook et la vérification serveur restent
seuls juges — l'affichage ne fait qu'informer.

## Confirmation sans webhook

Un paiement mobile money s'encaisse sur le téléphone de l'acheteur. Le webhook
du fournisseur n'arrive pas toujours (URL non déclarée chez lui, panne réseau,
redéploiement au mauvais moment), et le retour du guichet dépend du navigateur :
la commande restait alors `PENDING` alors que l'argent était encaissé. Trois
filets, du plus proche de l'acheteur au plus lointain :

| Moment | Qui vérifie | Effet |
|---|---|---|
| Ouverture de `/suivi/<jeton>` | `confirmStorePaymentByTrackingToken` (serveur, borné à 4 s) | la page relit la commande après confirmation, jamais « payez » à qui a payé |
| Page de suivi laissée ouverte | `PaymentConfirmationWatcher` (toutes les 5 s, 12 min max) | passe au vert toute seule, puis `router.refresh()` |
| Cron quotidien `/api/cron/notifications` | `reconcilePendingStorePaymentsForProvider('saspay', 25)` | rattrape les commandes que personne n'a rouvertes |

La page de suivi n'expose que le **jeton de suivi** de la commande : le jeton de
paiement (secret distinct) reste côté serveur. Une vérification ne peut jamais
marquer payé ce que SasPay ne confirme pas (session `PAID`, transaction
`SUCCESS`, montant et devise exacts).

## Rapprochement des webhooks

Le payload SasPay ne contient pas l'identifiant de session. La jointure se fait via `GET /checkout-sessions/?status=PAID&page=1&page_size=100`. Pour rester sous la limite de **300 requêtes/minute** sans jamais servir une liste périmée :

- les appels **simultanés** partagent une seule requête (déduplication en vol) ;
- une session **retrouvée** est mémorisée 10 minutes pour son paiement : une re-livraison du même événement ne rappelle pas l'API ;
- un paiement **inconnu** repart toujours d'une liste fraîche, afin que la réponse 503 « réessayez » reste valable quand le webhook précède la mise à jour côté SasPay.

## Page abonnement

Tant que SasPay n'est pas le fournisseur sélectionné, les formules **trimestrielle** et **annuelle** affichent le bouton « Contactez-nous » et ouvrent WhatsApp : seules les formules mensuelles sont payables en ligne.

Dès que **SasPay** est le fournisseur actif (**PAM → Paramètres système → Passerelle de paiement**, les deux secrets SasPay étant renseignés), la page `/subscription` (et l'écran abonnement de l'application mobile) bascule entièrement sur le paiement en ligne : les trois durées ouvrent directement le checkout SasPay via « Choisir … » / « Passer à … ». Le bouton « Contactez-nous » et la redirection WhatsApp ne sont plus proposés, et un bandeau « Paiement en ligne sécurisé avec SasPay » le signale. Le serveur applique le même montant que celui affiché (`SUBSCRIPTION_PLANS` : trimestriel et annuel).

Si un autre fournisseur (Kkiapay, FedaPay, FeexPay) est sélectionné alors que la clé SasPay est configurée, le comportement commercial précédent est conservé.

## Confirmation et reprise

- Le checkout est créé côté serveur ; son identifiant est conservé avec la facture. Le montant transmis est une chaîne décimale en XOF. L'adresse renvoyée doit être en **HTTPS, sur `saspay.me` ou un de ses sous-domaines** (`pay.saspay.me`, `checkout.saspay.me`, `sandbox-checkout.saspay.me`…) : le suffixe est vérifié sur une frontière de point, donc `saspay.me.evil.test` reste refusé. Aucun port, aucun identifiant dans l'URL. Une liste fermée de deux hôtes refusait les adresses que SasPay renvoie réellement selon l'environnement : la session était créée puis jetée avec « la réponse du guichet n'est pas celle attendue ».
- Le **format d'identifiant** de session n'est plus supposé UUID : SasPay documente un UUID et un `slug` base64. Les deux sont acceptés (l'identifiant part dans une URL encodée).
- Le champ d'adresse est lu dans `checkout_url`, puis `payment_link.url`, `checkoutUrl`, `payment_url`, `url` ; en dernier recours, l'adresse documentée est reconstruite depuis `slug` (`https://pay.saspay.me/checkout/<slug>`). Le champ réellement utilisé est journalisé, et la sonde d'administration l'affiche (« adresse lue dans … ») : c'est le premier indice quand un guichet ne s'ouvre pas.
- **Reprise d'un paiement bloqué.** Si la création de session échoue après l'enregistrement de la commande, le paiement part en `FAILED` sans URL. Rejouer la même clé d'idempotence ne renvoyait qu'un paiement mort : le tunnel rouvre maintenant la session SasPay d'un paiement resté sans adresse, et la ligne repasse en `PENDING`. L'acheteur peut donc réessayer sans changer de moyen ni perdre sa commande.
- Le retour du navigateur ou de l'application ne prouve pas le paiement. Le serveur interroge le statut de la session puis vérifie sa transaction via `/payments/{id}/verify/`. Il exige `SUCCESS`, l'identifiant de transaction associé à la session, le montant demandé exact et la devise de la facture.
- L'approbation de la facture et l'activation du profil sont atomiques. Un index unique et une transition conditionnelle empêchent qu'un même paiement ou un webhook répété active plusieurs fois un abonnement.
- Les webhooks vérifient HMAC-SHA256 sur les octets bruts et l'horodatage, avec une tolérance de cinq minutes. SasPay n'inclut pas l'ID du checkout dans le webhook : les sessions payées récentes sont consultées pour trouver la transaction (voir « Rapprochement des webhooks » pour la déduplication). Si elle n'est pas encore visible ou ne figure pas parmi les 100 premières sessions, le webhook répond 503 pour demander une nouvelle livraison ; le retour client, l'ouverture de la page abonnement ou le cron `/api/cron/subscriptions` revérifient également les factures dotées d'un identifiant de session. Le cron existant s'exécute une fois par jour et traite au plus 25 factures SasPay par passage ; vérifier qu'il est activé et que `CRON_SECRET` est configuré.
- Un échec de tentative ne ferme pas nécessairement la session SasPay : le client peut réessayer dans le même checkout. Une session expirée ou annulée est considérée comme non aboutie. Une erreur de vérification laisse la facture en attente.
- Pour le rapprochement comptable, `saspay_charged_amount` contient `debited_amount` (ce que le client a payé) et `saspay_net_amount` ce qui revient au marchand, lorsque ces valeurs sont fournies par SasPay. `saspay_fee_charge_mode` indique `ADD_ON` ou `DEDUCTED`. Le montant demandé de la facture n'est pas supposé égal au montant net.
- Ne pas changer de clé ou de compte SasPay tant que des paiements sont en attente : la nouvelle clé pourrait ne pas avoir accès aux anciennes sessions. Le checkout hébergé ne prend pas en charge `Idempotency-Key` ; l'application ne retente donc pas automatiquement sa création après un timeout. Si la réponse ou la sauvegarde de l'identifiant a été perdue, la facture reste en attente et un webhook récent peut la rattacher grâce aux métadonnées de la session. Si ce webhook est également manqué, il faut rapprocher manuellement cette facture dans le tableau de bord SasPay : le cron ne peut pas vérifier une facture dépourvue d'identifiant de session.

## Vérification avant production

Exécuter les tests automatisés locaux avec `npm run test:saspay` (réponses API simulées et PostgreSQL embarqué).

Avec une clé `sk_test_...`, tester un paiement réussi, un paiement en attente, une tentative échouée puis relancée, la fermeture du guichet sans retour automatique, le webhook `webhook.test`, une signature invalide ou trop ancienne et les livraisons répétées/concurrentes. Vérifier l'activation unique et le rapprochement des montants. Ensuite seulement, passer en `sk_live_...` et effectuer un premier paiement réel de faible montant.

**Statut de vérification :** les tests automatisés utilisent des réponses SasPay simulées et une base PostgreSQL locale de test. Aucun paiement sandbox ni webhook réel n'a été exécuté sans identifiants SasPay et URL publique configurée.
