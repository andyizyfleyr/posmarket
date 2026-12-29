# Moyens de paiement par boutique

Chaque boutique configure **ses** moyens d'encaissement, indépendamment des autres boutiques et de la passerelle d'abonnements de la plateforme. Les moyens disponibles sont : **COD** (paiement à la livraison), **Kkiapay**, **FedaPay**, **FeexPay** et **SasPay** (USSD reste retiré : aucune passerelle ne le confirme en ligne). SasPay se choisit par **porteur** : le compte SasPay de la plateforme (défaut, aucun secret à saisir) ou le compte SasPay de la boutique (sa propre clé `sk_…`, chiffrée). Les boutiques fonctionnent **en production par défaut** ; chaque boutique peut basculer ses moyens en ligne en **Sandbox** (tests) depuis sa popup de configuration — en Sandbox, seules les clés de test sont acceptées (les clés live sont refusées), le widget s'ouvre en mode sandbox et la vérification API utilise les hôtes de test (Kkiapay `api-sandbox.kkiapay.me`, FedaPay `sandbox-api.fedapay.com` ; FeexPay gère deux environnements **séparés** : production (`https://api-v2.feexpay.me` + dashboard `https://app-v2.feexpay.me`, clés `fp_…`) et sandbox (`https://sandbox-api.feexpay.me` + dashboard `https://sandbox-app.feexpay.me`, clés `test_key_…`, compte marchand de test créé à l'inscription avec une unique boutique). Les widgets et la vérification serveur suivent l'hôte de l'environnement choisi).

Une boutique sans configuration conserve le paiement à la livraison (mécanisme de repli pour ne pas bloquer les commandes).

## Mise en service

1. Appliquer `drizzle/0034_store_payments.sql` **et** `drizzle/0035_feexpay_provider.sql` à la base (`node scripts/apply-pending-migrations.mjs --dry-run` puis sans `--dry-run`, ou le workflow GitHub Actions `migrate.yml`). `0034` crée `store_payment_methods`, `store_payment_credentials`, `order_payments` et ajoute `payment_status`, `payment_reference`, `payment_provider` à `orders` ; `0035` élargit les `CHECK` provider des deux tables (`feexpay` inclus) — **sans elle, toute tentative d'activation FeexPay échoue** (SQLSTATE 23514, « Impossible d'enregistrer ce moyen de paiement. »). Idempotente, rejouable.
2. Configurer `PAYMENT_CREDENTIALS_KEY` dans l'environnement serveur (recommandé pour les secrets en ligne) : `node scripts/generate-payment-key.mjs` affiche une clé prête à l'emploi (64 caractères hexadécimaux). Sont aussi acceptés : 32 octets base64 ou une passphrase (dérivée en SHA-256). À défaut, l'application dérive une clé dédiée de `AUTH_SECRET` / `NEXTAUTH_SECRET` avec un contexte de dérivation propre (jamais la clé de session elle-même) et le consigne dans les logs ; sans aucun secret dans l'environnement, l'enregistrement est refusé plutôt que stocké en clair. Attention : si une clé dédiée était définie puis retirée de l'environnement, les secrets déjà chiffrés deviennent illisibles — la boutique doit alors ressaisir ses clés.
3. Chaque vendeur ouvre **Paramètres → Cartes & paiement / Moyens de paiement de la boutique**, active les moyens souhaités et saisit ses clés **live** (Kkiapay `pk_live_…`/`sk_live_…`, FedaPay `pk_live_…`/`sk_live_…`, FeexPay `fp_…` + **Identifiant boutique** « Shop ID »). Les secrets sont chiffrés en AES-256-GCM (format `v1:<iv>:<tag>:<ciphertext>`) ; seuls le hint (4 derniers caractères) et les clés publiques reviennent au navigateur.
4. Pour les paiements en ligne, configurer côté fournisseur les webhooks pointant vers les routes habituelles : `/api/kkiapay/webhook`, `/api/fedapay/webhook`, `/api/feexpay/webhook`, `/api/saspay/webhook`. Ces routes **distinguent désormais les commandes boutiques des abonnements plateforme** : le `partnerId` / jeton `order_payments` fait foi pour les commandes boutiques ; sans correspondance, le traitement historique d'abonnement s'applique.
5. **FeexPay — spécificités** : FeexPay ne fournit pas de signature vérifiable côté client ; le `callback_info` du guichet transporte le jeton d'idempotence du parcours. La route webhook boutique FeexPay vérifie le secret optionnel du vendeur (`x-feexpay-signature` : SHA-256 ou HMAC-SHA256 du corps, sinon le secret lui-même) ; sans secret configuré, la revérification serveur auprès de l'API FeexPay (`GET /api/transactions/public/single/status/{reference}` avec la clé API du vendeur, sur l'hôte de l'environnement — `api-v2.feexpay.me` ou `sandbox-api.feexpay.me`) fait foi — statut, montant exact et `callback_info`. **Le SDK officiel FeexPay reçoit la clé API côté navigateur** (flux documenté par FeexPay, identique à la passerelle d'abonnement de la plateforme) : c'est l'unique clé de boutique exposée au client, toujours chiffrée au repos et côté acheteur uniquement au moment du paiement (et jamais une fois la commande réglée). L'intégration utilise le **React SDK v2** (`react-sdk-feexpay`, composant `<FeexPay>`) monté hors écran et déclenché via l'événement `feexpay:trigger` : le SDK v2 choisit l'hôte **selon le mode** (`mode="SANDBOX"` → `https://sandbox-api.feexpay.me`, `mode="LIVE"` → `https://api-v2.feexpay.me`) pour la validation de la boutique, la modale, la collecte (`requesttopay`, avec `callback_info: { partnerId }`) et le suivi de statut (`GET /api/transactions/public/single/status/{reference}`). L'ancien script UMD (`feexpay-javascript-sdk/index.js`) a été abandonné : il cible toujours l'hôte de production (le mode ne change pas l'hôte côté UMD), ce qui rendait les boutiques sandbox inaccessibles.

   **Dépannage 404 / guichet qui ne s'ouvre pas** (console navigateur, `GET …/api/shop/<id>/get_shop`) : avec le React SDK v2, chaque hôte ne connaît que ses propres boutiques — une boutique créée dans le **sandbox** répond `200` sur `sandbox-api.feexpay.me` et `404` sur `api-v2.feexpay.me` (et réciproquement). Vérifier, dans l'ordre : (0) le mode sélectionné dans la popup (« Sandbox ») correspond au compte et aux clés utilisés ; l'app ouvre alors le guichet en mode SANDBOX.  (console navigateur, `GET /api/shop/<id>/get_shop`) : la doc FeexPay indique « identifiant de boutique erroné, ou boutique d'un autre compte ». Vérifier, dans l'ordre : (1) le **mode** de la boutique (Production/Sandbox) correspond aux clés collées — des clés du dashboard sandbox (`sandbox-app.feexpay.me`, `test_key_…`) ne peuvent ouvrir que la sandbox, et réciproquement ; (2) l'identifiant collé est bien la **Référence** de la boutique (menu **Boutiques** → colonne Référence) ou l'« Identifiant » (menu **Développeurs**) du **même compte** que la clé API — les deux identifiants ne visent pas forcément le même objet, essayez l'autre ; (3) la boutique existe et est **Active** dans le dashboard ; (4) en sandbox, l'inscription crée **une unique boutique** — son identifiant est dans le dashboard sandbox (`sandbox-app.feexpay.me`). Corriger la popup, aucun rechargement/redéploiement requis (l'app lit la config au moment du paiement).

## Environnements : production par défaut, Sandbox au choix

- Chaque moyen en ligne (Kkiapay, FedaPay, FeexPay) d'une boutique porte un **mode** `env` (`live` par défaut, `sandbox` au choix), réglé dans la popup de configuration (« Mode : Production / Sandbox ») et conservé tel quel en base.
- En **Production** (défaut) : les clés ressemblant à des clés de test — `pk_test_…`, `sk_test_…`, `sk_sandbox_…`, … ; pour FeexPay, toute clé `test_…` (dont `test_key_…`) — sont refusées, qu'elles soient saisies ou conservées d'un enregistrement antérieur (clé publique, clés privée/secrète, clé API FeexPay, secret webhook). Les widgets et la vérification API utilisent les hôtes de production (`api.kkiapay.me`, `api.fedapay.com`, `api-v2.feexpay.me`).
- En **Sandbox** : seules les clés de test sont acceptées — toute clé portant le marqueur `live` (`pk_live_…`, `sk_live_…`, `wh_live_…`) ou, pour FeexPay, toute clé `fp_…` est refusée afin qu'aucune vraie transaction ne parte par erreur. Les widgets s'ouvrent en mode sandbox (Kkiapay `sandbox: true`, FedaPay `environment: 'sandbox'`, FeexPay `mode: 'SANDBOX'`) et la vérification serveur utilise les hôtes de test (`api-sandbox.kkiapay.me`, `sandbox-api.fedapay.com/v1`, `sandbox-api.feexpay.me`).
- Le mode ne s'inverse pas tout seul : une clé incohérente avec le mode choisi est refusée à l'enregistrement avec un message clair. La boutique voit un badge « Sandbox » sur sa liste de moyens quand le mode test est actif.
- **SasPay** : le mode suit le préfixe de la clé qui encaisse — `sk_test_…` → `sandbox-api.saspay.me`, `sk_live_…` → `api.saspay.me` — et se déduit à chaque appel, sans redéploiement. Une clé incohérente avec le mode `env` de la boutique est refusée à l'enregistrement. En mode « compte PosMarket », c'est la clé de la plateforme qui encaisse : si elle est en test alors que la boutique est en production, la création de session est refusée avec un message explicite plutôt que d'envoyer un vrai client sur un guichet de test.
- **SasPay n'est pas dans le flux « preuve avant commande »** (`requiresPrepaidProof` = Kkiapay/FedaPay/FeexPay uniquement) : c'est un guichet hébergé, la session naît après la commande. L'y inclure ferait échouer tout panier contenant une boutique SasPay avec « Paiement manquant ».
- **USSD** : toujours retiré pour les nouvelles commandes (les commandes historiques restent supportées).

## Panier multi-boutiques

Le panier marketplace est découpé par boutique ; chaque boutique propose **ses propres** moyens activés. Moyens proposés : **COD, Kkiapay, FedaPay, FeexPay, SasPay** (USSD reste retiré — les commandes historiques, webhooks et réconciliations USSD restent supportés pour l'existant). Le client choisit un moyen **différent par boutique** au moment du paiement (sélection stockée par `storeId`). Le serveur revérifie à la commande :

1. le moyen demandé est normalisé (`normalizeStorePaymentProvider` gère les alias historiques `ESPECES`/`CASH`/… et rejette les valeurs inconnues) ;
2. le moyen doit appartenir à la liste des moyens **activés** pour cette boutique (`getEnabledStorePaymentMethods`) — sinon la commande est refusée avant toute décrémentation de stock.

## Cycle d'encaissement (commandes boutiques)

0. **Côté tunnel acheteur** (« paiement avant commande ») : dès qu'un moyen en ligne (Kkiapay/FedaPay/FeexPay) est sélectionné, le bouton de confirmation devient **« Payer »**. Au clic, **aucune commande n'est créée** : le navigateur appelle `quoteCheckoutAction` (devis lecture seule — montants canoniques calculés serveur, prix/coupon/livraison —, aucune écriture), ouvre le widget du fournisseur **par-dessus la page paiement** (plusieurs boutiques en ligne ⇒ widgets séquentiels), récupère les justificatifs (id de transaction Kkiapay, id/référence FedaPay, référence FeexPay), puis appelle `submitCheckoutAction(..., prepaidProofs)`. Le serveur **revérifie chaque preuve auprès du fournisseur avant la moindre écriture** (statut, montant exact arrondi, référence, `partnerId` = clé d'idempotence pour Kkiapay, `callback_info` = clé d'idempotence pour FeexPay quand le fournisseur le renvoie). Si une seule vérification échoue ou manque, **rien n'est enregistré** (ni commande, ni lignes, ni stock, ni compteurs) et le client reçoit un message invitant à contacter le support avec la référence si le montant a été débité. Les commandes 100 % COD partent directement, sans devis ni widget. La page **Commande réussie** s'affiche dès que les commandes sont enregistrées — elles sont créées directement en `PAID` pour les boutiques pré-payées. Aucun écran intermédiaire n'est affiché entre le clic sur « Payer » et le widget.

1. Après insertion des commandes (une par boutique), une ligne `order_payments` est créée par boutique (montant, devise XOF, statut `PENDING` — `PAID` + référence dès la création pour les boutiques réglées d'avance), `token` aléatoire non devinable, `provider_checkout_id` pour SasPay). Pour les boutiques réglées d'avance, la preuve fournie est re-vérifiée côté serveur AVANT le lot d'insertion ; l'initialisation fournisseur post-commit (étape 2) est ignorée pour elles.
2. Initialisation fournisseur :
   - **Kkiapay / FedaPay** : la clé **publique** revient au navigateur ; le widget s'ouvre côté client ; le secret ne quitte jamais le serveur.
   - **FeexPay** : le React SDK officiel v2 (`<FeexPay>`) reçoit la clé API de la boutique et son Shop ID — flux documenté par FeexPay (le « token » du guichet est la clé API elle-même). Elle reste chiffrée au repos et n'est renvoyée au navigateur que pour les paiements en ligne actifs ; après règlement, elle n'est plus exposée.
   - **COD** : aucune initialisation réseau ; le client paie en main propre (encaissement marqué à la validation vendeur).
   - **SasPay** : session créée côté serveur (`POST /checkout-sessions/`) avec la clé résolue par `resolveSaspayStoreKey` — clé de la plateforme par défaut, ou clé de la boutique si elle a choisi « mon compte ». L'URL du guichet (`checkout.saspay.me` / `pay.saspay.me` uniquement) revient au navigateur ; aucun secret n'est exposé. `POST /checkout-sessions/` n'accepte pas `Idempotency-Key` : aucune reprise automatique. Si l'ouverture du guichet échoue, la ligne `order_payments` part en `FAILED` sans URL : rejouer la commande (même clé d'idempotence) **rouvre** la session SasPay et la repasse en `PENDING`, au lieu de laisser un paiement mort. L'URL est conservée dans `order_payments.checkout_url` et reste cliquable : l'écran de succès l'affiche (« Paiement à finaliser ») et la page publique de suivi `/suivi/<jeton>` propose « Payer maintenant » tant que le paiement est `PENDING` — un acheteur qui ferme l'onglet garde donc un chemin vers le guichet. Seuls les hôtes `checkout.saspay.me` / `pay.saspay.me` sont rendus (pas de redirection ouverte depuis la base).
   - **USSD** : hors ligne, jamais de session en ligne (commandes historiques).
3. Confirmation :
   - le navigateur appelle `confirmStorePaymentAction(orderId, token, reference?)` **après** le widget ; le serveur revérifie la transaction auprès du fournisseur (statut `SUCCESS`/`approved`/`successful`, montant exact, `partnerId`/`callback_info`/jeton concordant) avant de marquer `orders.payment_status = 'PAID'` ;
   - webhooks : la route retrouve `order_payments` par jeton (`partnerId`), par `reference` ou par `provider_checkout_id` ; si la boutique a configuré un `webhookSecret`, la signature est vérifiée (sinon la vérification API fait foi) ; `order_payments` et `orders` passent à `PAID` et le tag `orders:<storeId>` est invalidé (la liste vendeur voit le badge sans attendre l'expiration des caches) ;
   - retour SasPay (`/api/store-payments/saspay/return`) : revérification côté serveur puis redirection vers l'accueil ; le webhook SasPay balaie aussi les sessions en attente correspondantes ;
   - échec fournisseur : `order_payments.status = 'FAILED'`, `orders.payment_status = 'FAILED'`, motif conservé (`failure_reason`).
4. **COD / USSD** : quand le vendeur marque la commande `COMPLETED`, le serveur passe le paiement boutique en `PAID` (encaissement main propre ; USSD ne concerne que les commandes historiques). Les paiements en ligne ne sont **jamais** marqués payés par cette transition — seul le fournisseur fait foi.
5. La commande est marquée payée **uniquement après vérification serveur**. Un rejeu de webhook est sans effet (transition conditionnelle sur `status = 'PENDING'`).

### Guichet hébergé : aucun succès avant l'encaissement

SasPay crée la commande **avant** le paiement. Trois écrans doivent donc dire « paiement à finaliser », jamais « payé » :

- **feuille d'achat direct** d'un fichier/clé : phase dédiée avec le bouton vers le guichet, et le suivi qui reste joignable ;
- **écran de succès du panier** : titre « Commande enregistrée », bloc « Paiement à finaliser », et **aucun lien de téléchargement** ;
- **serveur** : `submitCheckoutAction` ne renvoie un jeton de téléchargement que pour une commande `PAID` — la règle `/api/digital/<jeton>` (`unpaid`) s'applique aussi à la réponse de commande.

La décision vit dans `src/lib/store-payment-status.ts` (`unsettledStorePayments`, `isPaymentSettled`, `canRevealDigitalDownloads`), testée par `tests/security/digital-paid-gate.test.mjs`. Le retour SasPay redirige vers `/suivi/<jeton>` de la commande concernée.

## Une commande en attente n'est ni une vente, ni un e-mail

SasPay impose l'ordre inverse des autres moyens : la commande existe avant le
paiement. Cette ligne `PENDING` est indispensable (elle porte la session du
guichet), mais elle ne doit rien affirmer :

- **aucun e-mail de commande** ne part tant que le fournisseur n'a pas confirmé.
  L'annonce au vendeur et la confirmation à l'acheteur vivent dans
  `src/lib/order-notices.ts` (`notifyOrderPlaced`) et partent de
  `markStorePaymentPaid`, au retour du guichet. Le paiement à la livraison
  (`cod` / `ussd`) reste annoncé dès la commande : elle est réelle, l'argent
  arrive à la remise.
- **le chiffre d'affaires ne la compte pas**. `src/lib/sale-truth.ts`
  (`countsAsSale`) retient les commandes payées et celles à encaisser à la
  livraison, et écarte les paniers abandonnés sur un guichet. Le tableau de bord
  affiche séparément « N commandes en attente de paiement (… FCFA) — non
  comptées dans les ventes ». Sans cela, un panier abandonné gonflait le CA et le
  panier moyen avec de l'argent que le vendeur ne retrouvait pas sur son compte.
- **le total dépensé du client** (`customers.total_spent`, `orders_count`)
  n'augmente qu'à l'encaissement : à la création pour un panier offert/prépayé ou
  un paiement à la livraison, à la transition `PENDING → PAID` (atomique, avec
  `ne(payment_status, 'PAID')`) pour un paiement en ligne.

## Visibilité côté vendeur et acheteur

- **Vendeur** (`/orders`) : badge d'encaissement par commande en ligne (« À encaisser », « Payée », « Échec paiement ») sur la liste et dans le détail (mode, référence fournisseur, rappel de ne pas livrer avant confirmation).
- **Acheteur** (`/mon-compte`) : pastille de paiement sur chaque commande passée en ligne (« Paiement effectué », « Paiement en attente », « À régler à la livraison »…).

## Sécurité

- Les secrets vendeurs ne quittent jamais le serveur : ils sont chiffrés au repos, lus uniquement dans les fonctions serveur (`loadStorePaymentCredential`), jamais renvoyés par les actions publiques. La clé SasPay de la plateforme (mode « compte PosMarket ») reste exclusivement serveur : ni le navigateur du vendeur ni celui de l'acheteur ne la reçoit. (`fetchStorePaymentMethodsAction` ne renvoie que clés publiques / codes USSD / instructions / Shop ID FeexPay). Exception unique : la clé API **FeexPay**, nécessaire au React SDK officiel v2 côté navigateur (flux FeexPay, comme l'abonnement plateforme) — exposée uniquement au guichet de paiement et pour les paiements FeexPay encore `PENDING` (jamais une fois `PAID`).
- Le `token` `order_payments` autorise uniquement la consultation / confirmation de la commande à laquelle il est rattaché.
- Les montants sont vérifiés au centime près auprès du fournisseur ; toute divergence est rejetée.
- La complétion COD/USSD (`COMPLETED`) est la seule voie hors vérification fournisseur, et elle ne s'applique qu'aux paiements hors ligne.

## Vérification

```bash
npm run check   # journal migrations + rejeu SQL + tsc
npm test        # tests sécurité (dont tests/security/store-payments.test.mjs
                # et store-payments-migration.test.mjs, rejeu PGlite de 0034/0035) + tests saspay
```

Les tests `tests/security/store-payments.test.mjs` verrouillent la politique des environnements : clés de test refusées en production (défaut), clés live refusées en Sandbox, `env` conservé tel que choisi par la boutique, prérequis d'activation, confirmation en échec sans ligne en base, et le choix SasPay (compte plateforme par défaut sans secret ; « ma clé » exige une clé cohérente avec le mode ; `resolveSaspayStoreKey` privilégie la clé de la boutique quand elle existe). Les tests `tests/saspay/` couvrent le routage sandbox/production, la traduction des codes métier et les trois montants (demandé / débité / net).

**Statut de vérification :** aucune clé live n'a été utilisée et aucun paiement réel n'a été exécuté dans cet environnement. La mise en service exige les clés live du vendeur et la déclaration des webhooks chez les fournisseurs. FeexPay a été intégré à partir de la documentation publique (mirror quotidien du site officiel, octobre 2026) — une validation en Sandbox (`test_…`) chez FeexPay est recommandée avant activation en production.
