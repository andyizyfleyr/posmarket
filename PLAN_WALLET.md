# Plan — Portefeuille (wallet) PosMarket

> **Date** : 16 décembre 2026 · **Statut** : plan validé, prêt à coder (aucune ligne de code écrite)
> **Objet** : ajouter un portefeuille à l'application — pour les vendeurs, les acheteurs, et plus tard les livreurs.
> **Lecture** : les sections 0 à 4 suffisent pour comprendre. Les sections 5 à 15 sont la partie technique.

---

## Décisions actées le 16 décembre 2026

| # | Question | Ce qui a été décidé |
|---|---|---|
| **D1** | Par quoi commence-t-on ? | **Tout, dans l'ordre** : relevé vendeur → avoirs → caisse (grand livre) préparée **sans activer les retraits**. |
| **D2** | Qui détient l'argent des ventes ? | **Au choix, boutique par boutique** : `direct` (comme aujourd'hui, défaut) ou `platform` (encaissé par PosMarket) sur demande du vendeur. |
| **D3** | Commission PosMarket ? | **0 %** pour l'instant. Le mécanisme est écrit et paramétrable, mais désactivé. Le modèle reste l'abonnement. |
| **D4** | Remboursement d'un litige ? | **Les deux, au choix du client** : avoir immédiat (code utilisable), ou espèces **traitées par le vendeur** et **enregistrées** dans le dossier de remboursement. |

Conséquences directes de ces quatre choix :

1. On ne bascule personne : la vague 2 s'active boutique par boutique, et une boutique qui n'a rien demandé continue exactement comme aujourd'hui.
2. Aucun revenu nouveau n'est promis : la commission existe dans le code mais vaut 0.
3. Le remboursement en espèces n'est pas de l'argent qui sort de PosMarket : c'est un **dossier** que le vendeur instruite, avec preuve, et qui apparaît dans son relevé (le portefeuille n'invente pas un remboursement qu'il ne peut pas payer).
4. Les quatre décisions restantes (D5 à D8) sont des **réglages**, pas des architectures : elles peuvent être prises au moment du lot concerné.

---

## 0. L'essentiel, en deux minutes

### Ce qui se passe aujourd'hui

Quand un client paie en ligne sur PosMarket, **l'argent ne passe pas par PosMarket.**

Chaque boutique a branché son **propre** compte de paiement (KKiaPay, FedaPay, FeexPay ou SasPay : les clés de la boutique sont enregistrées, chiffrées, dans la table `store_payment_credentials`). Le client paie, l'argent atterrit chez le vendeur, et PosMarket ne voit passer qu'un **reçu** (`order_payments` : « cette commande a été payée »).

Conséquence directe : **on ne peut pas afficher un solde d'argent qu'on ne détient pas.** Un « portefeuille » qui afficherait « 250 000 F disponibles » alors que l'argent est déjà sur le compte KKiaPay du vendeur serait un mensonge — et un mensonge dangereux, parce que le vendeur demanderait un retrait.

### Les deux façons d'avoir un vrai portefeuille

| | **A. Portefeuille-relevé** (l'argent reste chez le vendeur) | **B. Portefeuille-caisse** (l'argent passe par PosMarket) |
|---|---|---|
| Qui encaisse le client | le compte de paiement **du vendeur** (comme aujourd'hui) | le compte marchand **de PosMarket** |
| Ce que montre le portefeuille | un **relevé** : ce qui est arrivé, ce qui reste à encaisser en espèces, ce qui est dû à PosMarket | un **vrai solde**, retirable, avec commission et virements |
| Retrait vers mobile money | non — l'argent est déjà chez le vendeur | oui — PosMarket paie le vendeur (FedaPay payouts) |
| Commission PosMarket | impossible (on ne touche pas l'argent) | possible (2 % par exemple) |
| Risque juridique | **nul** : on n'héberge pas l'argent d'autrui | **réel** : détenir l'argent de tiers = activité réglementée (BCEAO), il faut un partenariat PSP et de la comptabilité |
| Délai | ~2 semaines | ~2 à 3 mois, dont démarches |

**Recommandation : faire A d'abord (valeur immédiate, zéro risque), poser les fondations du grand livre, puis basculer vers B quand le volume le justifie.**

### Exemple chiffré (le même que dans la livraison)

Un client achète pour **5 000 F** de marchandise et **1 000 F** de livraison : il paie **6 000 F**.

| | Aujourd'hui | Portefeuille-relevé (vague 0) | Portefeuille-caisse (vague 2) |
|---|---|---|---|
| Où est l'argent | compte KKiaPay du vendeur | idem | compte marchand PosMarket |
| Ce que voit le vendeur | rien de consolidé | « 6 000 F encaissés en ligne · 1 000 F de livraison · 0 F dû à PosMarket » | « 6 000 F en attente » puis « 6 000 F disponibles » |
| Commission 2 % | 0 F | 0 F | 120 F pour PosMarket, 5 880 F pour le vendeur |
| Retrait | — | — | virement mobile money de 5 880 F |

**Un point à ne jamais oublier** : les frais de livraison (1 000 F) ne sont **pas** du chiffre d'affaires. Même règle que celle déjà appliquée aux indicateurs : le portefeuille sépare toujours **ventes**, **livraison**, **espèces** et **dû à PosMarket**.

---

## 1. Petit lexique (à garder sous la main)

| Mot | Ce que ça veut dire ici |
|---|---|
| **Portefeuille** | Un compte par personne (vendeur, acheteur, livreur) où l'on inscrit chaque entrée et chaque sortie d'argent. |
| **Grand livre (ledger)** | Le cahier : une ligne par mouvement, jamais modifiée, jamais effacée. Un chiffre faux se corrige par une **nouvelle** ligne inverse. |
| **Écriture / mouvement** | « +6 000 F sur le compte du vendeur, venant de la vente #A45 ». |
| **En attente** | Argent reçu mais pas encore retirable (livraison non faite, délai de réclamation). |
| **Disponible** | Argent que le vendeur peut demander à retirer. |
| **Reversement** | Le virement du solde vers le mobile money du vendeur. |
| **Commission** | La part que PosMarket garde sur une vente. |
| **Avoir / bon d'achat** | Un crédit donné à un client, utilisable sur une prochaine commande, pas retirable en espèces. |
| **Flottant (float)** | Le total d'argent que PosMarket détient et **doit** à des tiers. C'est le chiffre le plus surveillé d'un portefeuille. |
| **Rapprochement** | Comparer, chaque jour, ce que dit le PSP (le prestataire de paiement) et ce que dit notre grand livre. |
| **PSP** | Prestataire de paiement : KKiaPay, FedaPay, FeexPay, SasPay. |
| **Idempotence** | Rejouer deux fois le même événement (webhook en double) ne doit créditer qu'une seule fois. |

---

## 2. Audit : ce que l'application sait déjà faire (et ce qui manque)

### Ce qui existe et qu'on réutilise

| # | Élément | Où | Utilité pour le portefeuille |
|---|---|---|---|
| C1 | Encaissement par boutique, clés chiffrées AES-256-GCM | `store_payment_methods`, `store_payment_credentials`, `src/lib/store-payments.ts` | **L'argent va chez le vendeur.** C'est le point de bascule de la vague 2. |
| C2 | Suivi de paiement par commande (`PENDING/PAID/FAILED`) | `order_payments` | Source de vérité pour créditer : « ce paiement est réellement passé ». |
| C3 | Vérification serveur avant commande (`prepaidProofs`) | `src/app/actions/checkout.ts` (~l. 1016) | Le portefeuille s'insère dans le même contrôle, avant écriture. |
| C4 | Paiement à la livraison + plafond COD | `orders.payment_provider`, tâche 78 | Les espèces **ne passent pas** par le portefeuille : on les affiche à part. |
| C5 | Frais de livraison au vendeur, `orders.delivery_fee` | tâche 78 | À isoler dans le relevé (pas du CA). |
| C6 | Abonnements 12 000 / 15 000 / 20 000 F/mois | `subscription_payments`, `src/lib/subscription.ts` | Le vendeur doit de l'argent à PosMarket : c'est une ligne du portefeuille. |
| C7 | Multi-boutiques : un paiement **par boutique** | `checkout.ts` | Un portefeuille **par boutique**, jamais un pot commun. |
| C8 | Panneau admin `/pam/(protected)/…` | stores, users, orders, invoices | Accueillera la page « Portefeuilles » (validation des reversements). |
| C9 | Notifications (e-mail, push, WhatsApp) + outbox | `src/lib/notifications.ts`, `email.ts`, `push-templates.ts` | Prévenir : « 6 000 F reçus », « reversement envoyé ». |
| C10 | Crons Vercel (`/api/cron/*`) | `vercel.json` | Reversements hebdomadaires, rapprochement nocturne. |
| C11 | Devise | tout en FCFA ; `currency` existe sur `order_payments` | Mono-devise XOF pour démarrer (Ghana/Nigeria ne sont pas encore gérés). |
| C12 | Garde d'accès serveur | `requireStoreAccess`, `requireOrderAccess` | Aucune action d'argent sans cette garde. |

### Ce qui n'existe pas du tout (à créer)

- Aucune table de solde, aucune écriture comptable, aucun historique de reversement.
- Aucune commission : le modèle économique est **l'abonnement uniquement**.
- Aucun remboursement : le texte d'e-mail dit « la boutique le rembourse », et rien ne l'organise.
- Aucun avoir, aucun crédit client.
- Aucun moyen de savoir combien PosMarket **doit** globalement.

---

## 3. Les trois portefeuilles possibles (et à qui ils servent)

Un portefeuille n'est pas un objet unique : il y a trois besoins différents, qu'il ne faut pas mélanger.

### 3.1 Portefeuille vendeur — le plus utile

**Besoin** : « Combien j'ai gagné ? Combien il me reste à encaisser en espèces ? Combien je dois à PosMarket ? »

Aujourd'hui le vendeur doit additionner à la main : son tableau de bord (CA), son compte KKiaPay (argent reçu), ses commandes COD (espèces en poche), sa facture d'abonnement. Personne ne fait ça correctement.

**Valeur immédiate, même sans détenir un franc.**

### 3.2 Portefeuille acheteur — le plus délicat

**Besoin** : « On m'a promis un remboursement », « j'ai un bon d'achat », « je veux payer plus vite la prochaine fois ».

Trois niveaux, du plus sage au plus lourd :

1. **Avoir (bon d'achat)** : un code de X F, utilisable une fois, avec expiration. C'est une remise, pas de la monnaie. **Retenu pour la vague 1**, avec en plus le remboursement en espèces instruit par le vendeur (décision D4).
2. **Crédit rechargeable par mobile money** : le client verse 10 000 F chez PosMarket et paie avec. Là, on **détient** l'argent d'un client → cadre réglementaire et comptable. **Pas maintenant** (vague 2 minimum).
3. **Cashback** : un pourcentage reversé en avoir après achat. Sympa, mais c'est PosMarket qui paie : à budgéter. **Plus tard**, en lot séparé.

### 3.3 Portefeuille livreur — plus tard

**Besoin** : payer les courses des livreurs (flotte PosMarket, V2 de la livraison).

Même mécanique que le vendeur (solde, reversement, commission), avec un rythme différent (paiement à la journée). À faire **après** la flotte, pas avant.

---

## 4. Recommandation : trois vagues, dans cet ordre

### Vague 0 — « Relevé boutique » (≈ 2 semaines, risque nul)

**Ce qu'on livre** : une page **Portefeuille** côté vendeur, calculée à partir des données existantes. Aucun argent stocké, aucune écriture, donc **aucun risque**.

Quatre chiffres, et c'est tout :

| Carte | Ce qu'elle dit | D'où ça vient |
|---|---|---|
| **Encaissé en ligne** | l'argent arrivé sur le compte de paiement du vendeur | `order_payments` (statut `PAID`) |
| **Espèces à recevoir** | les commandes livrées/payables en espèces non encore marquées payées | `orders.payment_status = 'PENDING'` |
| **Frais de livraison perçus** | la part livraison, **hors ventes** | `orders.delivery_fee` |
| **Dû à PosMarket** | abonnement en cours / en retard | `profiles.subscription_*`, `subscription_payments` |

Plus : un **relevé mensuel** (liste des mouvements, filtre par période, export CSV) et un lien vers la facture.

**Pourquoi commencer par là** : c'est la seule chose qu'on peut faire **honnêtement** aujourd'hui, elle règle un vrai problème (personne ne sait où il en est), et elle ne dépend d'aucune décision juridique.

### Vague 1 — « Avoirs et remboursements » (≈ 2 semaines et demie)

**Ce qu'on livre** : deux façons de dédommager un client, **au choix du client**, et un dossier qui garde la trace de tout.

**A. L'avoir (immédiat, sans argent qui sort)**

Des avoirs émis par PosMarket ou par le vendeur, utilisables au moment de payer, avec expiration, plafond et journal.

- un avoir **ne se retire jamais en espèces** ;
- un avoir a une **date d'expiration** (90 jours par défaut) ;
- un avoir est **plafonné** (ex. 25 000 F par geste, budget mensuel global) ;
- chaque émission est **tracée** : qui, pourquoi, sur quelle commande.

**B. Les espèces (traitées par le vendeur, enregistrées par PosMarket)**

Ici PosMarket **ne paie rien** : c'est le vendeur qui rend l'argent, parce que c'est lui qui l'a reçu sur son compte de paiement. PosMarket organise et garde la preuve :

1. le client ouvre une demande depuis sa commande (« je demande un remboursement »), avec un motif et, si possible, une photo ;
2. le vendeur reçoit la demande, l'accepte ou la refuse **avec un motif** ;
3. s'il accepte en espèces, il rend l'argent par mobile money et **colle la référence** de l'opération dans le dossier ;
4. le dossier passe à « remboursé », l'acheteur reçoit une confirmation, et la ligne apparaît dans le relevé du vendeur ;
5. si le vendeur ne répond pas sous 48 h, la demande remonte au support PosMarket.

**Ce que ce dossier n'est pas** : un mouvement d'argent chez PosMarket. C'est un **constat** (« le vendeur a remboursé X F le 12/01, référence MTN 88 41 22 »). C'est la seule façon honnête de traiter des espèces tant que PosMarket n'encaisse pas lui-même.

**Comment le client choisit** : au moment de la demande, deux boutons — « Avoir immédiat de 6 000 F, valable 90 jours » (réglé en quelques secondes) ou « Remboursement en espèces par la boutique » (délai annoncé : 48 h). Le premier est proposé en premier, car il ne dépend de personne.

**Attention (à expliquer clairement au vendeur)** : un avoir émis par **PosMarket**, c'est **PosMarket qui paie** la marchandise au vendeur. Ce n'est donc pas un remboursement du vendeur : c'est un geste commercial de la plateforme. Un avoir émis **par le vendeur** est, lui, à sa charge — et devient automatiquement une dette dans son relevé (vague 2).

### Vague 2 — « Caisse et reversements » (≈ 2 à 3 mois, avec démarches)

**Ce qu'on livre** : le vrai portefeuille.

- PosMarket devient **marchand** : les paiements en ligne des boutiques qui l'acceptent arrivent sur **un compte marchand PosMarket** (FedaPay, qui expose une API de reversement) ;
- **la bascule est un choix de boutique** (`stores.settings.walletMode`) : `direct` = rien ne change, l'argent continue d'arriver chez le vendeur ; `platform` = PosMarket encaisse et reverse. Défaut : `direct` ;
- chaque vente crédite le vendeur **en attente**, puis **disponible** après la livraison + 48 h (fenêtre de réclamation) ;
- **commission à 0 %** (décision D3) : le code sait la calculer, le réglage est à zéro, et l'écran ne la mentionne pas ;
- reversement hebdomadaire automatique vers le mobile money du vendeur, avec minimum (ex. 5 000 F) ;
- rapprochement quotidien PSP ↔ grand livre, écarts signalés ;
- page admin « Portefeuilles » : total dû (flottant), reversements à valider, ajustements manuels motivés.

**Prérequis non techniques** — c'est là que le projet prend du temps :

1. compte marchand FedaPay **avec les payouts activés** (option à demander au support) ;
2. société immatriculée, KYC à jour, coordonnées bancaires ;
3. conditions générales mises à jour (CGV + conditions du portefeuille) ;
4. cadre comptable : séparation des fonds clients, rapprochement, conservation 10 ans ;
5. validation juridique : **détenir l'argent de tiers est une activité réglementée** (BCEAO) ; on exerce en tant que marchand avec reversement, pas en tant qu'établissement de monnaie électronique. À faire confirmer par un juriste avant d'ouvrir les reversements.

**Choix technique utile** : FedaPay expose `POST /v1/payouts` puis `PUT /v1/payouts/start` (Mobile Money : `mtn_open`, `moov`, `sbin`…), avec statuts `pending → started → processing → sent / failed`. KKiaPay, lui, gère les reversements par configuration de tableau de bord (période / palier ≥ 50 000 F / instantané pour les comptes Pro ≤ 300 000 F/semaine), ce qui se prête mal à un reversement déclenché par notre application. D'où : **paiements par le PSP existant, reversements via FedaPay**.

### Vague 3 — « Livreurs » (après la flotte)

Même moteur, compte différent : solde journalier, reversement quotidien, commission par course.

### Vague 4 — « Points de fidélité » (1 semaine, quand on veut)

Des points **non monétaires** (100 points = 1 000 F d'avoir, par exemple), qui ne se retirent jamais et n'entrent pas dans le grand livre : ils vivent dans leur propre table. À ne pas mélanger avec l'argent, sinon la comptabilité devient illisible.

---

## 5. Modèle de données (vague 2, à poser dès maintenant pour ne pas se peindre dans un coin)

> Règle d'or : **aucune table ne stocke « le solde » comme source de vérité.** Le solde est la somme des écritures ; un champ `balance` existe seulement comme cache, recalculé chaque nuit et comparé.

### 5.1 Les tables

```sql
-- Un compte par propriétaire, par usage et par devise.
CREATE TABLE wallet_accounts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type   text NOT NULL,              -- STORE | USER | PLATFORM
  owner_id     uuid,                       -- stores.id, profiles.id, NULL pour la plateforme
  purpose      text NOT NULL,              -- PENDING | AVAILABLE | CREDIT | CASH_DUE | REVENUE
  currency     text NOT NULL DEFAULT 'XOF',
  balance      bigint NOT NULL DEFAULT 0,  -- cache, en FCFA entiers
  status       text NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | FROZEN | CLOSED
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_type, owner_id, purpose, currency)
);

-- Le journal. Une ligne = un côté d'un mouvement. Jamais d'UPDATE, jamais de DELETE.
CREATE TABLE wallet_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id     uuid NOT NULL,           -- regroupe les 2 (ou 3) lignes d'un même mouvement
  account_id      uuid NOT NULL REFERENCES wallet_accounts(id),
  side            text NOT NULL,           -- DEBIT | CREDIT
  amount          bigint NOT NULL CHECK (amount > 0),
  kind            text NOT NULL,           -- SALE | DELIVERY | PLATFORM_FEE | REFUND | GOODWILL
                                           -- | SUBSCRIPTION | PAYOUT | PAYOUT_FEE | ADJUSTMENT
  source_type     text NOT NULL,           -- ORDER | PAYMENT | PAYOUT | SUBSCRIPTION | MANUAL
  source_id       text NOT NULL,
  idempotency_key text NOT NULL,           -- ex: 'order:<uuid>:sale'
  available_at    timestamptz,             -- NULL = tout de suite ; sinon, date de déblocage
  memo            text,
  created_by      uuid,                    -- admin, pour les ajustements
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (idempotency_key, account_id)
);
CREATE INDEX wallet_entries_account_created_idx ON wallet_entries (account_id, created_at DESC);
CREATE INDEX wallet_entries_source_idx ON wallet_entries (source_type, source_id);

-- Demande de reversement (une ligne = un virement).
CREATE TABLE wallet_payouts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id           uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  amount             bigint NOT NULL CHECK (amount > 0),
  fee                bigint NOT NULL DEFAULT 0,
  destination_type   text NOT NULL,        -- MOMO | BANK
  destination_number text NOT NULL,
  destination_name   text,
  operator           text,                 -- mtn_open | moov | sbin | ...
  status             text NOT NULL DEFAULT 'REQUESTED',
                     -- REQUESTED | APPROVED | SENT | FAILED | CANCELLED
  provider           text,                 -- fedapay
  provider_ref       text,
  idempotency_key    text NOT NULL UNIQUE,
  requested_by       uuid,
  approved_by        uuid,
  sent_at            timestamptz,
  failure_reason     text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- Destination enregistrée par le vendeur (numéro vérifié par code SMS).
CREATE TABLE wallet_destinations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  type          text NOT NULL,             -- MOMO | BANK
  operator      text,
  number        text NOT NULL,
  holder_name   text,
  verified_at   timestamptz,               -- vérifié par code
  is_default    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Avoirs / bons d'achat (vague 1) : hors grand livre, ce sont des promesses.
CREATE TABLE vouchers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,       -- PM-8F3K-2L9Q
  amount       bigint NOT NULL CHECK (amount > 0),
  remaining    bigint NOT NULL,
  currency     text NOT NULL DEFAULT 'XOF',
  owner_type   text NOT NULL,              -- USER | PHONE | ANONYM
  owner_id     text,                       -- profiles.id ou numéro E.164
  store_id     uuid REFERENCES stores(id) ON DELETE SET NULL, -- NULL = toutes les boutiques
  issuer_type  text NOT NULL DEFAULT 'PLATFORM', -- PLATFORM (PosMarket paie) | STORE (le vendeur paie)
  issuer_id    uuid,                       -- stores.id quand issuer_type = STORE
  source       text NOT NULL,              -- GOODWILL | REFUND | CAMPAIGN
  reason       text,
  expires_at   timestamptz,
  status       text NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | USED | EXPIRED | CANCELLED
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Dossier de remboursement (vague 1) : deux issues, jamais d'argent qui sort de PosMarket.
CREATE TABLE refund_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  store_id        uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  buyer_user_id   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  buyer_phone     text,
  amount          bigint NOT NULL CHECK (amount > 0),
  currency        text NOT NULL DEFAULT 'XOF',
  reason          text NOT NULL,           -- texte libre du client
  photo_url       text,
  channel         text NOT NULL,           -- CREDIT | CASH
  status          text NOT NULL DEFAULT 'REQUESTED',
                  -- REQUESTED | ACCEPTED | REFUSED | REFUNDED | ESCALATED | CANCELLED
  -- Volet « espèces » (channel = CASH) : preuve fournie par le vendeur.
  provider_ref    text,                    -- référence de l'opération mobile money
  proof_url       text,
  refunded_at     timestamptz,
  -- Volet « avoir » (channel = CREDIT) : le bon émis en règlement.
  voucher_id      uuid REFERENCES vouchers(id) ON DELETE SET NULL,
  seller_note     text,                    -- motif d'acceptation ou de refus
  handled_by      uuid,
  escalated_at    timestamptz,             -- 48 h sans réponse = support
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refund_requests_store_status_idx ON refund_requests (store_id, status, created_at DESC);
CREATE INDEX refund_requests_order_idx ON refund_requests (order_id);

-- Relevés mensuels figés (le vendeur peut télécharger, l'admin peut auditer).
CREATE TABLE wallet_statements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  period      text NOT NULL,               -- '2027-01'
  opening     bigint NOT NULL,
  closing     bigint NOT NULL,
  entries     integer NOT NULL,
  UNIQUE (store_id, period)
);
```

### 5.2 Les invariants (ce qui ne doit jamais arriver)

| # | Invariant | Comment on le garantit | Comment on le vérifie |
|---|---|---|---|
| I1 | `solde = somme des écritures` | une seule fonction écrit le solde, dans la même transaction | recalcul nocturne + alerte |
| I2 | Somme des débits = somme des crédits par `transfer_id` | insertion des lignes d'un mouvement en une transaction | requête de contrôle quotidienne |
| I3 | Un solde de vendeur/acheteur ne passe jamais sous 0 | `UPDATE … SET balance = balance - X WHERE balance >= X` | contrainte + test |
| I4 | Rejouer un webhook ne crédite pas deux fois | `idempotency_key` unique | test automatisé (3 webhooks identiques → 1 écriture) |
| I5 | Aucune écriture modifiée ni supprimée | pas de `UPDATE/DELETE` sur `wallet_entries` | revue de code + droits SQL |
| I6 | Un montant ne vient jamais du navigateur | recalcul serveur depuis `orders` / `order_payments` | revue de code |
| I7 | Les fonds dus sont isolés du compte d'exploitation | compte marchand PSP dédié | rapprochement mensuel |

---

## 6. Règles comptables et scénarios chiffrés

Convention de lecture (une fois, et on n'en parle plus) :

> **Débit** = ce qui entre dans le compte. **Crédit** = ce qui sort du compte.
> Sur un compte de **vendeur** (argent qu'on lui doit), un **crédit** veut dire « on lui doit davantage ».

### Scénario 1 — Vente en ligne 6 000 F (5 000 marchandise + 1 000 livraison)

| Compte | Débit | Crédit |
|---|---|---|
| Caisse PSP PosMarket (actif) | 6 000 | |
| Dû vendeur — ventes, en attente | | 5 000 |
| Dû vendeur — livraison | | 1 000 |

Clés d'idempotence : `order:<id>:sale` et `order:<id>:delivery`.

### Scénario 2 — Livraison confirmée, 48 h plus tard

Aucun argent ne bouge, seulement un reclassement :

| Compte | Débit | Crédit |
|---|---|---|
| Dû vendeur — en attente | 6 000 | |
| Dû vendeur — disponible | | 6 000 |

### Scénario 3 — Commission 2 % (si activée)

| Compte | Débit | Crédit |
|---|---|---|
| Dû vendeur — disponible | 120 | |
| Produit PosMarket — commissions | | 120 |

### Scénario 4 — Reversement de 6 000 F vers MTN MoMo (frais PSP 0 F)

| Compte | Débit | Crédit |
|---|---|---|
| Dû vendeur — disponible | 6 000 | |
| Caisse PSP PosMarket | | 6 000 |

Le solde vendeur revient à 0, la caisse PSP baisse de 6 000 : le flottant diminue d'autant. C'est **le** contrôle quotidien.

### Scénario 5 — Remboursement en avoir (vague 1)

**5a. Avoir émis par PosMarket** (geste commercial de 6 000 F sur une commande déjà payée) :

| Compte | Débit | Crédit |
|---|---|---|
| Charge — geste commercial | 6 000 | |
| Avoirs clients (passif) | | 6 000 |

Puis utilisation sur une nouvelle commande de 6 000 F : « Avoirs clients » débité, « Dû vendeur » crédité. **Le vendeur est payé normalement, c'est PosMarket qui a payé le client.**

**5b. Avoir émis par le vendeur** (il préfère un bon à un virement) :

| Compte | Débit | Crédit |
|---|---|---|
| Dû vendeur — disponible | 6 000 | |
| Avoirs clients (passif) | | 6 000 |

Ici **c'est le vendeur qui paie** : son solde baisse de 6 000 F, le client reçoit un bon. En mode `direct` (vague 0/1, avant le grand livre), cette écriture n'existe pas encore : on inscrit une **dette** dans le relevé vendeur (« avoir émis : 6 000 F à déduire de tes prochaines ventes »).

### Scénario 5 bis — Remboursement en espèces par le vendeur

**Aucune écriture d'argent chez PosMarket.** L'argent part du compte du vendeur vers le client. On garde :

- le dossier `refund_requests` (motif, accord, référence de l'opération, date) ;
- une ligne **informative** dans le relevé vendeur : « 6 000 F remboursés au client le 12/01 — MTN 88 41 22 » ;
- une notification à l'acheteur avec la référence, qu'il peut présenter à sa banque mobile en cas de litige.

Si le vendeur est en mode `platform` (vague 2), le remboursement espèces devient un **débit réel** sur son solde, et c'est PosMarket qui peut l'exécuter (virement retour). C'est le seul cas où le portefeuille paie vraiment.

### Scénario 6 — Espèces (paiement à la livraison)

**Aucune écriture.** L'argent ne passe jamais par PosMarket. Le relevé affiche une ligne **hors bilan** : « 6 000 F encaissés en espèces par le livreur ». C'est une information, pas un solde. Mélanger les deux ferait croire au vendeur qu'il peut retirer des espèces qu'il a déjà en poche.

### Scénario 7 — Abonnement payé depuis le solde (vague 2)

| Compte | Débit | Crédit |
|---|---|---|
| Dû vendeur — disponible | 12 000 | |
| Produit PosMarket — abonnements | | 12 000 |

### Scénario 8 — Litige après reversement

Le client conteste une commande déjà payée au vendeur : on écrit un **débit** sur son compte. Le solde peut devenir négatif (c'est une dette), mais **le retrait est bloqué** jusqu'à compensation. Aucune écriture n'est effacée.

---

## 7. Sécurité, intégrité, anti-fraude

| Risque | Parade |
|---|---|
| Client qui bricole le montant dans le navigateur | montant recalculé côté serveur depuis `orders` (jamais depuis la requête) |
| Webhook rejoué | `idempotency_key` unique ; la fonction de crédit ne fait qu'un `INSERT … ON CONFLICT DO NOTHING` |
| Deux crédits simultanés (course) | `UPDATE wallet_accounts SET balance = balance ± X WHERE … balance >= X` (atomique) + transaction |
| Reversement vers un numéro volé | numéro **vérifié par code SMS**, délai de **24 h** avant premier paiement, e-mail + push au vendeur à chaque changement |
| Reversement massif frauduleux | plafond journalier, double validation admin au-delà d'un seuil (ex. 500 000 F), alerte sur 3 demandes < 10 min |
| Admin malveillant | ajustement manuel **motivé**, tracé (`created_by`, `memo`), visible dans le journal, jamais supprimable |
| Fuite de données | aucune écriture lue côté client ; API serveur uniquement ; pas de PAN de carte (jamais stocké, jamais transmis) |
| Bug de calcul | recalcul nocturne du solde depuis les écritures, alerte si écart, page admin « Écarts » |
| Argent mélangé | compte marchand PSP dédié aux fonds clients, séparé du compte d'exploitation |

**Règle de sécurité non négociable** : toute fonction qui touche à l'argent est un module **serveur pur** (`src/lib/wallet/*`), sans import côté client, avec une seule porte d'écriture (`postTransfer`), testée.

---

## 8. Écrans et parcours

### 8.1 Vendeur — « Portefeuille » (nouvel élément du menu, à côté de « Commandes »)

**Onglet Résumé** (vague 0, calculé, sans grand livre)

```
┌────────────────────────────────────────────────────────────┐
│  Portefeuille · Boutique Chez Koffi                        │
│                                                            │
│  Encaissé en ligne      Espèces à recevoir                 │
│  246 000 F              18 000 F                           │
│  (sur ton compte KKiaPay)                                  │
│                                                            │
│  Dont frais de livraison   Dû à PosMarket                  │
│  12 000 F                  15 000 F (abonnement Pro)       │
│                                                            │
│  Avoirs émis aux clients   Remboursements en espèces      │
│  6 000 F (à déduire)       6 000 F (12/01, MTN 88 41 22)   │
│                                                            │
│  [ Relevé de décembre ]  [ Exporter en CSV ]               │
└────────────────────────────────────────────────────────────┘
```

**Onglet Mouvements** (vague 2) : liste chronologique, filtres (ventes / livraison / reversements / abonnements), chaque ligne pointe vers la commande.

**Onglet Reversements** (vague 2) : solde disponible, bouton « Retirer », destination enregistrée, historique avec statut (`demandé → envoyé → échoué`).

### 8.2 Acheteur — « Mes avoirs » et « Demander un remboursement »

Dans `/mon-compte` :

- **Mes avoirs** : liste des bons (montant, expiration, boutiques concernées), code à copier. Au paiement, le champ « J'ai un code » existe déjà pour les promos : les avoirs passent par le même endroit, avec une règle différente (un avoir se consomme, un promo se calcule).
- **Demander un remboursement**, depuis la commande concernée :

```
┌───────────────────────────────────────────────────────────┐
│  Commande #A45 · 6 000 F payés                            │
│  Un problème avec cette commande ?                        │
│                                                           │
│  ( ) Avoir immédiat de 6 000 F                            │
│      Utilisable tout de suite, valable 90 jours.          │
│      Aucune attente, aucune démarche.                     │
│                                                           │
│  ( ) Remboursement en espèces par la boutique             │
│      La boutique vous répond sous 48 h.                   │
│      Sinon, PosMarket prend le relais.                    │
│                                                           │
│  Motif : [ article non conforme            ]              │
│  Photo (facultatif) : [ Choisir une image ]               │
│                        [ Envoyer la demande ]             │
└───────────────────────────────────────────────────────────┘
```

- Suivi de la demande : « envoyée → acceptée → remboursée (référence MTN 88 41 22) », ou « refusée : motif ».

### 8.3 Admin — « Portefeuilles » (`/pam/(protected)/portefeuilles`)

- **Flottant total** : combien PosMarket doit à tout le monde, aujourd'hui.
- **Par boutique** : disponible, en attente, dettes.
- **File de reversements** : à approuver / envoyés / échoués, avec le motif d'échec.
- **Écarts de rapprochement** : la liste des mouvements PSP sans écriture et inversement.
- **Ajustements** : créditer / débiter avec motif obligatoire (geste commercial, correction).
- **Remboursements** : file des demandes (à traiter, en retard > 48 h, escaladées), avec la référence fournie par le vendeur et l'accès au dossier complet.

### 8.4 Notifications à ajouter

| Événement | Canal | Texte (court) |
|---|---|---|
| `PORTEFEUILLE_CREDITE` | push + e-mail vendeur | « 6 000 F reçus pour la commande #A45 (dont 1 000 F de livraison). » |
| `REVERSEMENT_ENVOYE` | push + e-mail | « 6 000 F envoyés sur ton MTN MoMo. Référence … » |
| `REVERSEMENT_ECHOUE` | push + e-mail | « Le reversement a échoué (numéro invalide). Vérifie ton numéro. » |
| `AVOIR_RECU` | e-mail acheteur | « Un avoir de 6 000 F t'attend, valable 90 jours. » |
| `REMBOURSEMENT_DEMANDE` | push + e-mail vendeur | « Un client demande un remboursement de 6 000 F sur #A45. Réponds sous 48 h. » |
| `REMBOURSEMENT_EFFECTUE` | e-mail acheteur | « La boutique a remboursé 6 000 F. Référence MTN 88 41 22. » |
| `SOLDE_NEGATIF` | e-mail vendeur | « Ton solde est négatif de 1 200 F : il sera déduit du prochain reversement. » |

---

## 9. Lots de mise en œuvre

| Lot | Contenu | Durée | Fichiers principaux | Critères d'acceptation |
|---|---|---|---|---|
| **W0.1** | Relevé vendeur (4 cartes) | 4 j | `src/views/WalletView.tsx`, `src/app/actions/wallet.ts`, `Sidebar.tsx`, `MainLayout.tsx`, `types.ts` | les 4 montants sont justes sur 3 commandes de test (en ligne, COD, livraison) ; aucun montant envoyé par le client |
| **W0.2** | Relevé mensuel + CSV | 2 j | `wallet.ts`, `src/utils/csv-download.ts` | export identique à l'écran, une ligne par commande, colonnes ventes/livraison/espèces |
| **W0.3** | Dû à PosMarket | 2 j | `src/lib/subscription.ts`, `wallet.ts` | un abonnement en retard apparaît ; un abonnement payé disparaît |
| **W0.4** | Tests + libellés | 2 j | tests | 0 régression sur `tsc`/`eslint`/`build` |
| **W1.1** | Table `vouchers` + émission admin | 3 j | `drizzle/0069_wallet.sql`, `schema.ts`, `admin.ts`, `src/app/pam/(protected)/avoirs/page.tsx` | un avoir émis est visible par l'acheteur et expiré à la bonne date |
| **W1.2** | Utilisation au paiement | 3 j | `checkout.ts`, `CartCheckoutView.tsx`, `marketplace.ts` | un avoir de 6 000 F sur un panier de 6 000 F → total 0, jamais négatif, non réutilisable |
| **W1.3** | Plafonds + journal | 2 j | `admin.ts` | budget mensuel respecté, chaque émission tracée |
| **W1.4** | Dossier de remboursement (avoir **ou** espèces) | 5 j | `drizzle/0070_refunds.sql`, `refund_requests`, `src/app/actions/refunds.ts`, `src/components/buyer/RefundRequest.tsx`, `/pam/(protected)/remboursements` | le client choisit son mode ; le vendeur accepte en collant une référence ; sans réponse à 48 h la demande est marquée « escaladée » ; aucune demande ne peut dépasser le montant payé |
| **W1.5** | Dette d'avoir dans le relevé vendeur | 2 j | `wallet.ts` | un avoir émis par le vendeur apparaît en « à déduire » et ne disparaît jamais sans trace |
| **W2.1** | Grand livre (`wallet_accounts`, `wallet_entries`, `postTransfer`) | 5 j | `src/lib/wallet/ledger.ts` (pur), `src/lib/wallet/server.ts` | 3 webhooks identiques → une écriture ; solde = somme des écritures ; aucun solde négatif |
| **W2.2** | Bascule encaissement **par boutique** (drapeau, défaut `direct`) | 5 j | `store-payments.ts`, `checkout.ts`, `settings` | une boutique en mode « direct » continue comme avant ; une boutique en mode « PosMarket » crédite le grand livre ; le changement de mode exige une confirmation écrite et ne s'applique qu'aux nouvelles commandes |
| **W2.3** | En attente → disponible (livraison + 48 h) | 3 j | `orders.ts`, cron | une commande livrée débloque à J+2, une commande annulée ne débloque jamais |
| **W2.4** | Commission paramétrable (**0 % actif**) | 2 j | `ledger.ts`, `admin.ts` | réglée à 0, aucune ligne de commission n'apparaît ; passer à 2 % en test donne 100 F sur 5 000 F, arrondi au franc |
| **W2.5** | Rapprochement nocturne | 3 j | `src/app/api/cron/wallet-reconcile/page.tsx`, `admin` | un paiement PSP sans écriture apparaît dans « Écarts » en moins de 24 h |
| **W3.1** | Destinations + vérification SMS | 3 j | `wallet_destinations`, `settings`, notif | un numéro non vérifié ne peut pas recevoir de reversement |
| **W3.2** | Reversement manuel (admin) | 3 j | `src/app/actions/payouts.ts`, `/pam/portefeuilles` | demande → validation → envoyé, avec écritures correspondantes |
| **W3.3** | Reversement automatique FedaPay | 5 j | `src/lib/wallet/payouts.ts`, cron hebdo | échec PSP → recrédit automatique + e-mail ; succès → solde à 0 |
| **W3.4** | Relevés mensuels figés | 2 j | `wallet_statements`, cron | ouverture + mouvements = clôture, au franc près |
| **W4** | Portefeuille livreur | 8 j | après flotte | identique au vendeur, rythme quotidien |
| **W5** | Points de fidélité | 5 j | table séparée | les points ne sont jamais convertibles en espèces |

**Total indicatif** : vague 0 ≈ 2 semaines · vague 1 ≈ 2 semaines et demie (avoirs + dossier de remboursement) · vague 2 ≈ 4 semaines de code + 4 à 8 semaines de démarches · vague 3 ≈ 3 semaines.

**Ordre d'exécution retenu (D1)** : W0.1 → W0.4 → W1.1 → W1.5 → W2.1 (grand livre) → W2.2 en mode ombre, **sans ouvrir les retraits** (W3.1 à W3.4 n'ont de sens qu'une fois le compte marchand FedaPay actif).

---

## 10. Migration et amorçage (sans casser l'existant)

1. **Aucune donnée historique n'est réécrite.** La vague 0 ne fait que **lire** les tables existantes.
2. Pour la vague 2, la bascule se fait **boutique par boutique**, via un drapeau `stores.settings.walletMode = 'direct' | 'platform'`. Par défaut : `direct` (rien ne change).
3. **Mode ombre** : on calcule le grand livre pendant 2 semaines **sans** l'afficher comme un solde retirable ; on compare avec `order_payments`. Si l'écart est nul sur 14 jours, on ouvre les retraits.
4. **Amorçage** : on ne recrée pas le passé. Le grand livre démarre à la date de bascule (`opening balance = 0`), avec une ligne « reprise » documentée.
5. **Retour arrière** : repasser une boutique en `direct` ne supprime aucune écriture ; on gèle simplement les retraits et on solde.
6. **Migrations** : `drizzle/0069_wallet.sql`, ajoutée en tête de `MIGRATIONS` dans `scripts/apply-pending-migrations.mjs` (comme 0066 → 0068), donc jouée automatiquement au déploiement.

---

## 11. Exploitation au quotidien

| Fréquence | Tâche | Alerte si… |
|---|---|---|
| Chaque heure | récupération des paiements PSP en attente | un paiement `PENDING` > 2 h |
| Chaque nuit | recalcul des soldes + rapprochement | écart ≠ 0 |
| Chaque nuit | détection des reversements bloqués | `REQUESTED` > 48 h |
| Chaque lundi 9 h | lot de reversements | flottant > seuil (ex. 5 000 000 F) |
| Chaque mois | relevés figés + e-mail aux vendeurs | relevé non généré |
| À la demande | ajustement manuel motivé | plus de 3 ajustements par mois |

**Indicateurs à suivre** (page admin) : flottant total, délai moyen de reversement, taux d'échec PSP, nombre d'écarts, montant des avoirs en circulation, coût des gestes commerciaux.

---

## 12. Risques et parades

| Risque | Gravité | Parade |
|---|---|---|
| **Qualification réglementaire** : détenir l'argent de tiers sans agrément | élevée | rester « marchand qui reverse » adossé à un PSP agréé ; validation juridique avant la vague 2 ; ne jamais proposer de recharge libre d'un solde acheteur sans cadre |
| **Flottant mal surveillé** (on doit plus qu'on ne détient) | élevée | compte dédié, rapprochement quotidien, alerte de seuil, interdiction de reverser sans couverture |
| **Double crédit** (webhook rejoué) | moyenne | idempotence par clé métier + test automatisé |
| **Fraude au reversement** (compte piraté) | moyenne | numéro vérifié, délai 24 h, double validation, plafonds |
| **Solde négatif ingérable** | moyenne | autorisé mais retrait bloqué ; compensation automatique sur les ventes suivantes |
| **Complexité pour le vendeur** (« pourquoi je ne peux pas retirer ? ») | moyenne | en attente vs disponible expliqué en une phrase, avec la date de déblocage |
| **Frais PSP qui mangent la marge** | faible | frais affichés avant validation ; reversements groupés (un par semaine, pas un par vente) |
| **Multi-devise** (Ghana, Nigeria) | faible aujourd'hui | un compte par devise, refus des écritures hors XOF tant que non traité |
| **Dérive du périmètre** (fidélité, cashback, crédit conso) | moyenne | chaque ajout = un lot séparé, jamais mélangé au grand livre |

---

## 13. Décisions : ce qui est tranché, ce qui reste à régler

### 13.1 Tranché le 16 décembre 2026

| # | Question | Décision | Ce que ça change concrètement |
|---|---|---|---|
| **D1** | Par quoi commence-t-on ? | **Tout, dans l'ordre** : relevé → avoirs/remboursements → caisse préparée sans retraits | on enchaîne W0, W1, puis W2 en mode ombre (le grand livre calcule, personne ne retire) |
| **D2** | Qui détient l'argent ? | **Au choix de la boutique** (`direct` par défaut) | aucun vendeur n'est migré de force ; la bascule est un réglage, réversible, et ne vaut que pour les nouvelles commandes |
| **D3** | Commission ? | **0 %** | le paramètre existe, vaut 0, et l'interface n'en parle pas ; aucun revenu promis |
| **D4** | Remboursement ? | **Les deux, au choix du client** | avoir immédiat (PosMarket ou vendeur selon qui paie) **ou** espèces traitées par le vendeur avec référence et dossier |

### 13.2 Reste à régler, au moment du lot concerné (pas bloquant)

| # | Question | Recommandation | Quand |
|---|---|---|---|
| **D5** | Qui paie les frais de reversement mobile money ? | **le vendeur**, affiché avant validation (0 F sur mobile money chez KKiaPay, ~1 % via Wave, 7 000 F par virement bancaire) | lot W3.1 |
| **D6** | Fréquence et minimum | **hebdomadaire automatique, minimum 5 000 F** ; retrait à la demande au-delà de 100 000 F | lot W3.3 |
| **D7** | Délai avant « disponible » | **livraison + 48 h** ; produits digitaux : immédiat (pas d'expédition) | lot W2.3 |
| **D8** | Frais de livraison dans le solde | **crédités au vendeur, affichés à part** (même règle que le CA de la tâche 78) | lot W2.1 |
| **D9** | Plafond des avoirs plateforme | **25 000 F par geste, 200 000 F par mois** au niveau global, alerte à 80 % | lot W1.3 |
| **D10** | Délai avant escalade d'un remboursement | **48 h** ouvrées, puis support PosMarket | lot W1.4 |

---

## 14. Ce que je ne recommande pas

1. **Afficher un solde retirable alors que l'argent est chez le vendeur.** C'est le piège n°1 : le vendeur clique « retirer », il n'y a rien à envoyer.
2. **Ouvrir une recharge de crédit acheteur par mobile money** avant d'avoir un cadre (PSP + CGV + comptabilité) : c'est de la monnaie électronique.
3. **Mélanger points de fidélité et argent** dans le même grand livre.
4. **Un pot commun multi-boutiques** : chaque boutique a son compte, comme elle a son compte de paiement.
5. **Payer en temps réel à chaque vente** : trop de frais PSP, aucun délai de réclamation. Un lot hebdomadaire suffit.
6. **Forcer une boutique à passer en encaissement PosMarket** : c'est un choix du vendeur (D2), jamais une migration subie.

---

## 15. Résumé en une page

- **Aujourd'hui** : l'argent des ventes va directement sur le compte de paiement du vendeur. PosMarket ne détient rien, ne prend aucune commission, et ne peut rien rembourser.
- **Ce qui manque vraiment** : un endroit unique où le vendeur voit ce qu'il a gagné, ce qu'il doit encore encaisser en espèces, les frais de livraison et ce qu'il doit à PosMarket.
- **On commence par ça** (2 semaines, risque nul) : le relevé, calculé sur les données existantes — aucun argent stocké.
- **Puis les remboursements** (2 semaines et demie) : le client choisit entre un **avoir immédiat** et un **remboursement en espèces par la boutique**, avec un dossier qui garde la preuve et une escalade automatique après 48 h.
- **Puis la caisse, en mode ombre** : grand livre en partie double, prêt pour le jour où une boutique choisit l'encaissement PosMarket. On calcule et on compare pendant deux semaines avant d'ouvrir le moindre retrait.
- **Ce qu'on ne fait pas** : promettre un retrait sans argent détenu, détenir l'argent d'un client, toucher une commission (0 %, décision D3), ou forcer une boutique à changer de mode.

**Exemple à retenir** : panier 5 000 F + livraison 1 000 F = 6 000 F payés. Le relevé affiche **5 000 F de ventes** et **1 000 F de livraison à part**. Un litige ? Le client prend un **avoir de 6 000 F** (immédiat) ou demande les **espèces** : la boutique a 48 h pour rendre l'argent et coller la référence MTN. Aucune commission n'est prélevée : le vendeur garde **6 000 F**, et PosMarket gagne son abonnement — comme aujourd'hui.

---

## 16. État livré (16/12/2026)

Tout le lot est en place, en un seul passage : rien n'est à moitié branché.

| Brique | Où | État |
|---|---|---|
| Migration (7 tables, index partiels) | `drizzle/0069_wallet.sql` | écrite, jouée au déploiement par `scripts/apply-pending-migrations.mjs` |
| Grand livre (partie double, idempotence, refus de solde négatif) | `src/lib/wallet-server.ts` | fait |
| Relevé vendeur (ventes, livraison, espèces à encaisser, abonnement) | `WalletView` onglet « Résumé » | fait |
| Remboursements (avoir immédiat **ou** espèces + référence) | `WalletView` onglet « Remboursements » + `/suivi/<jeton>` | fait |
| Avoirs : plafond 25 000 F, budget 200 000 F/mois, expiration 90 j | `src/lib/wallet.ts`, `server.ts` | fait |
| Utilisation d'un avoir au paiement | tunnel panier (« J'ai un avoir ») + `checkout.ts` | fait |
| Bascule d'encaissement par boutique (`direct` par défaut) | `/wallet` (propriétaire) et `/pam/portefeuilles` (admin) | fait |
| Vente créditée au vendeur en mode `platform` | `markStorePaymentPaid`, `markOfflineStorePaymentCollected` | fait |
| Notifications (demande, décision, avoir) | e-mail + push | fait |
| Admin : anomalies, dossiers, avoirs | `/pam/portefeuilles` | fait |
| Retraits | bloqués (`WALLET_PAYOUTS_ENABLED` absent = `0`) | conforme à D1 |

Ce qui n'est **pas** ouvert, et pourquoi :

- **Aucun retrait** : le compte n'est pas encore alimenté par un PSP qui sache payer par API (FedaPay le sait mais l'option est à activer auprès de leur support). Tant que ce n'est pas fait, la caisse reste un miroir : on compte, on n'envoie rien.
- **Aucune commission** : le paramètre existe, il vaut 0 (D3).
- **Aucune boutique basculée** : le défaut reste `direct`. Une boutique en `direct` ne voit jamais d'écriture de grand livre, seulement son relevé.
