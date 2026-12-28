# Plan — Produits digitaux V2 : sortir du « fichier » unique

**Statut :** proposition, en attente de validation. Aucun code écrit.
**Portée :** verticale `digital` uniquement (`stores.business_type = 'digital'`). Les verticales `shopping` et `food` ne changent pas.
**Objectif :** qu'une boutique numérique puisse vendre autre chose qu'un fichier — un accès, une réservation, une licence, une communauté — et que le vendeur choisisse le **verbe** affiché sur la fiche (S'abonner, Acheter, Réserver, Louer, Rejoindre…).

---

## 1. Où on en est vraiment

Aujourd'hui le produit digital est un triplet figé : **un prix, un fichier, un lien**.

| Élément | État réel dans le code |
|---|---|
| Nature du produit | implicitement « fichier » ; aucune colonne ne la décrit |
| Fichier | une seule clé : `products.digital_file_key` (+ nom, taille, type) |
| Métadonnées | `digital_license` (texte 400 car.), `digital_version`, `digital_max_downloads` |
| Droit d'accès | `digital_entitlements` : 1 ligne par (commande × produit), jeton, quota, `expires_at` (expiration du **lien**), `revoked_at` |
| Décision d'accès | `resolveDigitalAccess()` — 9 états, source unique de vérité |
| CTA acheteur | `ProductDetailsView.tsx` : `Acheter` / `Obtenir` / `Télécharger` / `Bientôt disponible` / `Rupture` |
| Tunnel | feuille d'achat directe (`StorefrontView`) → `checkout.ts` (`fulfillment = DIGITAL`) → e-mail + page `/telechargement/<jeton>` |
| Abonnement acheteur | existe (`product_subscriptions` + `ProductMarketingActions`) mais **explicitement masqué pour le digital** (`!isDigital`) |
| Réservation, licence, communauté, location, précommande | inexistants |

Conséquence : un cours en ligne, un atelier daté, une clé de plugin ou un accès communauté ne peuvent se vendre qu'en se déguisant en « achat de fichier ».

---

## 2. Principe directeur

On sépare deux notions que le code confond aujourd'hui :

- **`digital_kind`** — *ce que l'acheteur reçoit* : `file`, `access`, `booking`, `event`, `preorder`, `rental`, `license`, `community`.
- **`digital_cta`** — *le verbe affiché* : `buy`, `get_free`, `pay_want`, `subscribe`, `book`, `register`, `preorder`, `rent`, `activate`, `join`.

Le `kind` détermine la mécanique serveur (ce qui est créé au paiement, ce que vérifie `resolveDigitalAccess`). Le `cta` ne détermine que le libellé et la feuille ouverte au clic — avec des combinaisons autorisées, sinon on autoriserait « Réserver » sur un produit sans créneaux.

**Tout repose ensuite sur une seule promesse conservée :** une commande payée crée exactement un **droit** (`digital_entitlements`), quel que soit le type. La page `/telechargement/<jeton>` devient la « page d'accès » universelle, dont le contenu s'adapte au type. Les e-mails déjà envoyés restent valides, l'URL ne change pas.

### Matrice type → CTA → tunnel

| `kind` | CTA autorisés | Ce que l'acheteur fait | Ce qui est créé au paiement |
|---|---|---|---|
| `file` | `buy`, `get_free`, `pay_want` | paie (ou montant libre, ou rien) | droit + accès aux fichiers déposés |
| `access` | `subscribe`, `buy` | choisit une durée (30/90/365 j) | droit avec `access_until = now + durée` |
| `booking` | `book` | choisit un créneau libre | droit + réservation `confirmed` sur le créneau |
| `event` | `register` | s'inscrit à une session datée | droit + place réservée + lien de session |
| `preorder` | `preorder` | paie avant la sortie (total ou acompte) | droit `pending` qui s'ouvre à `release_at` |
| `rental` | `rent` | choisit 24/48/72 h | droit avec `access_until` court |
| `license` | `activate` | paie, puis reçoit une clé | droit + clé tirée du stock |
| `community` | `join` | paie, puis reçoit l'invitation | droit + invitation (lien) + siège consommé |

---

## 3. Modèle de données

Huit migrations, numérotées à partir de `0075`, chacune enregistrée dans `scripts/apply-pending-migrations.mjs` (liste `MIGRATIONS`, sonde idempotente) **et** dans `drizzle/meta/_journal.json` — c'est l'occasion de résorber la dérive existante (14 fichiers 0060→0074 non journalisés, `npm run db:check` les signale).

### 3.1 `products` (0075)

```sql
alter table products add column digital_kind text not null default 'file';
alter table products add column digital_cta  text not null default 'buy';
alter table products add column digital_min_price numeric(12,2);      -- prix libre
alter table products add column digital_release_at timestamptz;        -- précommande
alter table products add column digital_deposit_pct integer;           -- acompte précommande (0-100)
alter table products add column digital_capacity integer;              -- places (event, community)
alter table products add column digital_join_url text;                 -- session / invitation
```
Rétro-remplissage : tout produit `business_type = 'digital'` existant prend `kind='file'`, `cta='buy'`. Aucun changement visible.

### 3.2 `digital_assets` (0076) — plusieurs fichiers par produit

```sql
create table digital_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  position integer not null default 0,
  r2_key text not null,
  file_name text not null,
  file_size bigint,
  file_type text,
  label text,                                   -- « Version imprimable », « Sources »
  created_at timestamptz not null default now()
);
```
Rétro-remplissage depuis `products.digital_file_key`. Les colonnes `products.digital_file_*` restent en lecture seule pendant un lot, puis sont supprimées (0079) — jamais dans la même livraison que la bascule.

### 3.3 `digital_entitlements` (0077) — le droit devient polymorphe

```sql
alter table digital_entitlements add column kind text not null default 'file';
alter table digital_entitlements add column status text not null default 'active';  -- active|pending|expired|revoked|consumed
alter table digital_entitlements add column access_until timestamptz;   -- fin d'accès (≠ expires_at = fin du lien)
alter table digital_entitlements add column plan_id uuid;               -- durée achetée
alter table digital_entitlements add column booking_id uuid;
alter table digital_entitlements add column license_key text;
alter table digital_entitlements add column seats integer not null default 1;
```
`expires_at` garde son sens actuel (validité du **lien**) : c'est ce qui permet de prolonger un accès sans réémettre un jeton.

### 3.4 `digital_plans` (0078) — durées vendues

```
id, store_id, product_id, label (« 1 mois »), duration_days (30/90/365),
price_override numeric null (sinon prix du produit), max_downloads int null,
seats int default 1, position, active bool
```

### 3.5 `digital_availability` + `digital_bookings` (0079)

```
digital_availability : id, product_id, weekday (0-6), start_time, end_time,
                       slot_minutes, capacity, active
digital_booking_blocks: id, product_id, starts_at, ends_at, reason     -- congés, exceptions
digital_bookings     : id, product_id, store_id, order_id, entitlement_id,
                       starts_at, ends_at, seats, buyer_name, buyer_phone,
                       status (held|confirmed|cancelled|no_show|done),
                       join_url, reminder_sent_at, cancelled_at, cancel_reason
```
La capacité est tenue par transaction : `select … for update` sur la ligne produit + comptage des réservations du créneau, plutôt qu'un index unique impossible avec capacité > 1.

### 3.6 `digital_license_keys` (0080)

```
id, product_id, key text unique, status (available|assigned|revoked),
entitlement_id, activations int default 0, max_activations int default 1,
created_at, assigned_at
```
Génération par lot côté vendeur (format `PM-XXXX-XXXX-XXXX`, `crypto.randomBytes`). Au paiement : tirage d'une clé libre avec `FOR UPDATE SKIP LOCKED` ; stock vide = commande marquée « clé en attente » et alerte vendeur, jamais un paiement encaissé sans livraison silencieuse.

### 3.7 `digital_memberships` (0081)

```
id, product_id, store_id, order_id, entitlement_id, email, phone,
status (invited|active|removed), invite_url, invited_at, joined_at, removed_at
```

### 3.8 Purge des colonnes historiques (0082)

Suppression de `products.digital_file_key/name/size/type` une fois `digital_assets` en production et l'export CSV adapté.

---

## 4. Le sélecteur de CTA côté vendeur

C'est le cœur de la demande. Une seule source de vérité, `src/lib/digital-cta.ts`, consommée par le formulaire produit, la fiche boutique, les e-mails et la page d'accès.

```ts
export type DigitalKind = 'file' | 'access' | 'booking' | 'event' | 'preorder' | 'rental' | 'license' | 'community'
export type DigitalCta  = 'buy' | 'get_free' | 'pay_want' | 'subscribe' | 'book' | 'register' | 'preorder' | 'rent' | 'activate' | 'join'

export const KIND_META: Record<DigitalKind, { label: string; verb: string; hint: string; cta: DigitalCta[] }>
export const CTA_META:  Record<DigitalCta,  { label: string; buyerHint: string; requires: string[] }>
export function resolveDigitalCta(product): DigitalCta   // override vendeur + garde-fous
export function ctaLabel(cta: DigitalCta, product): string
```

**Dans le formulaire produit** (remplace l'actuel « étape 2 : prix + fichier ») :

1. **Type d'offre** — huit tuiles compactes (icône + un mot), même gabarit que la page de création de boutique : Fichier, Accès, Rendez-vous, Session, Précommande, Location, Licence, Communauté.
2. **Bouton affiché** — liste déroulante limitée aux CTA compatibles, avec le libellé exact tel qu'il apparaîtra (« Acheter », « S'abonner », « Réserver »…), et un aperçu du bouton en clair.
3. **Configuration du type** — panneau conditionnel : fichiers à déposer / durées et prix / créneaux de disponibilité / date de sortie et acompte / stock de clés / lien d'invitation.

**Garde-fous serveur** (jamais seulement côté UI) :
- CTA hors matrice → refus à l'enregistrement ;
- `subscribe` sans aucun plan actif → refus ;
- `book` sans créneau ouvert → refus ;
- `activate` sans clé en stock → avertissement bloquant à la publication ;
- `preorder` sans date future → refus ;
- `pay_want` sans prix minimum → refus ;
- `join` sans lien d'invitation → refus.

Un produit déjà vendu ne peut pas changer de `kind` : on le duplique (le bouton « Dupliquer cette fiche » existe déjà). Le `cta`, lui, reste modifiable à tout moment.

---

## 5. Côté boutique : ce que voit l'acheteur

`ProductDetailsView.tsx` cesse de décider en dur et lit `ctaLabel(cta, product)` ; la feuille ouverte au clic dépend du `cta` :

| CTA | Feuille / écran |
|---|---|
| `buy`, `get_free`, `pay_want` | feuille d'achat actuelle, avec un champ « montant » pour le prix libre (minimum imposé) |
| `subscribe` | choix de la durée (cartes : 1 mois / 3 mois / 1 an, prix, quota), mention « sans prélèvement automatique » |
| `book` | calendrier de créneaux disponibles, fuseau et horaires du vendeur, confirmation immédiate |
| `register` | date et heure de la session, places restantes, lien envoyé après paiement |
| `preorder` | date de sortie, prix total ou acompte, mention « accès ouvert le … » |
| `rent` | durée (24/48/72 h), date de fin annoncée avant paiement |
| `activate` | achat simple ; la clé apparaît sur la page d'accès et par e-mail |
| `join` | achat simple ; l'invitation part immédiatement |

La page d'accès `/telechargement/<jeton>` devient générique : en-tête adapté (« Votre accès », « Votre rendez-vous », « Votre clé »), contenu adapté (liste des fichiers, compte à rebours, créneau et « Ajouter au calendrier », clé copiable, bouton « Rejoindre »), et bouton « Renouveler » quand `access_until` approche. `resolveDigitalAccess` gagne quatre états : `access-ended`, `upcoming` (précommande), `pending-key`, `cancelled-booking`.

---

## 6. Abonnements : ce qui est réellement possible

Constat à assumer dans le plan : **aucun prestataire branché (Kkiapay, FeeXPay, Mobile Money) ne propose de prélèvement récurrent tokenisé**. « S'abonner » signifie donc **l'achat d'une période**, pas un débit automatique.

- Le vendeur définit des durées (`digital_plans`) ; l'acheteur paie une période.
- `access_until` porte la fin d'accès ; le renouvellement ajoute une période au même droit (historique dans une table de renouvellements, pas un nouveau droit).
- Rappels : J-3 puis J-1 par e-mail/push, avec un bouton « Renouveler » qui rouvre le paiement de la période.
- À échéance : `access-ended`, page d'accès fermée mais lien conservé (le renouvellement réactive sans nouveau jeton).
- Le module `product_subscriptions` existant (rappel de réachat + remise) est réutilisé pour les fichiers vendus en packs mensuels ; il cesse d'être masqué pour le digital, mais uniquement sur ce cas.

Quand un PSP proposera la tokenisation, seul le mode de paiement changera — ni le modèle de données, ni les écrans.

---

## 7. Notifications à créer

Nouveaux `eventType` (dans `types.ts`, `email.ts`, `push-templates.ts`, `vertical-copy.ts`, avec `dedupe_key` comme pour les précédents) :

ACCES_SOON_EXPIRE (J-3), ACCES_EXPIRE, RENOUVELLEMENT_CONFIRME, RESERVATION_CONFIRMEE, RESERVATION_RAPPEL (J-1), RESERVATION_ANNULEE, CLE_LICENCE, INVITATION_COMMUNAUTE, PREVENTE_SORTIE, LOCATION_EXPIREE.

Les e-mails de livraison deviennent un seul gabarit `ACCES_FICHIER` enrichi, ou un gabarit par `kind` si la lisibilité l'exige — décision à prendre au lot 2, les deux coûts sont proches.

---

## 8. Console vendeur

- **Catalogue** : badge du type (Fichier / Accès / RDV / Licence…), filtre par type, et fin du bouton « Transférer » pour les fichiers (incohérence existante : `showTransfer: false` mais bouton visible dans la barre multi-sélection).
- **Commandes** : le tiroir « Accès numérique » devient un bloc par type — prolonger/réduire un accès, confirmer/annuler une réservation, révéler/révoquer une clé, retirer un membre, prolonger une location.
- **Tableau de bord** : les alertes existantes (lien jamais ouvert, fichier manquant, quota) reçoivent leurs équivalents — créneau non confirmé, stock de clés épuisé, accès expirant cette semaine, sièges de communauté pleins.
- **Réglages → « Numérique »** (renommage de l'onglet « Fichiers ») : trois sous-onglets — Fichiers (existant), Accès (durées proposées par défaut, rappels), Réservations (horaires d'ouverture, délai minimum, annulation). Le réglage global reste optionnel : chaque produit garde la main.

---

## 9. Lots de livraison

Chaque lot est autonome, testable, et livrable en production sans casser le précédent. Estimations en jours de travail effectif.

### Lot 0 — Socle & sélecteur de CTA (3 j)
Migrations 0075. `src/lib/digital-cta.ts`. Colonnes exposées dans `types.ts`, `db/api.ts`, `lightweight-product.ts`, `marketplace.ts`. Formulaire produit : tuiles de type + sélecteur de CTA + aperçu. Boutique : libellé piloté par `digital_cta` (streaming inchangé : tous les produits restent `file` → `buy`).
**Acceptation :** un produit existant s'affiche exactement comme avant ; passer un produit en `file` + `get_free` change le bouton en « Obtenir » et le tunnel en gratuité ; un CTA incompatible est refusé côté serveur.

### Lot 1 — Multi-fichiers + transparence (3 j)
Migration 0076 + rétro-remplissage. `digital_assets` (dépôt, remplacement, suppression, ordre). Page d'accès et e-mail : liste des fichiers, licence et version enfin affichées (aujourd'hui saisies mais invisibles). Export CSV adapté.
**Acceptation :** un produit peut livrer trois fichiers ; l'acheteur voit trois boutons ; la licence apparaît dans l'e-mail et sur la page.

### Lot 2 — Accès & abonnements (6 j)
Migration 0077 (partielle) + 0078. Plans, `access_until`, renouvellement, rappels, états `access-ended`, UI vendeur et acheteur, réglages « Accès ».
**Acceptation :** achat d'un accès 30 j → fermeture automatique à J+30 → e-mail J-3 → renouvellement qui rouvre le même lien.

### Lot 3 — Réservations & sessions (7 j)
Migration 0079. Disponibilités hebdomadaires + exceptions, génération de créneaux, verrou de capacité, confirmation, rappel J-1, annulation des deux côtés, fichier `.ics`, écran vendeur « Planning ».
**Acceptation :** deux acheteurs ne peuvent pas prendre le dernier créneau ; une annulation libère la place ; le rappel part une seule fois.

### Lot 4 — Licences (4 j)
Migration 0080. Génération de clés en lot, assignation transactionnelle, page d'activation, révocation, export des clés, alerte stock bas.
**Acceptation :** stock vide → commande bloquée avant paiement, pas après.

### Lot 5 — Location, précommande, prix libre (5 j)
CTA `rent`, `preorder`, `pay_want` sur le socle des lots 2 et 0. Accès temporaire, ouverture différée avec cron de sortie, montant libre borné (réutilisation du mécanisme d'offre acceptée de `product_offers`).
**Acceptation :** une location 48 h ferme l'accès à H+48 ; une précommande s'ouvre seule le jour de sortie ; un prix libre sous le minimum est refusé.

### Lot 6 — Communauté, réglages, documentation (4 j)
Migration 0081. Invitations, sièges, retrait d'un membre, page « Rejoindre ». Consolidation des réglages, du tableau de bord et des alertes. Suppression des colonnes historiques (0082). Documentation `docs/` + mise à jour des textes de la verticale.
**Acceptation :** sièges pleins → achat bloqué ; membre retiré → accès fermé ; `npm run db:check` repasse au vert.

**Total : 32 jours** environ, lots 0→6 dans cet ordre. Les lots 2 à 6 sont indépendants entre eux une fois le lot 0 livré : on peut réordonner selon la demande réelle des vendeurs.

---

## 10. Transverse (dans chaque lot, pas après)

- **Sécurité** : jeton inchangé (32 octets), toute décision d'accès dans `resolveDigitalAccess` uniquement, aucune confiance au client pour un plan, un créneau ou une clé ; capacité et clés tenues par transaction.
- **Cohérence** : les nouvelles colonnes passent par la même chaîne de lecture (`marketplace.ts`, `db/api.ts`, `types.ts`) ; le storefront reçoit le strict nécessaire, jamais une clé R2.
- **Textes** : tout nouveau libellé passe par `vertical-copy.ts` et `digital-cta.ts`, pas de littéral dans les composants.
- **Migration** : chaque migration est idempotente, journalisée, sondée dans `apply-pending-migrations.mjs`, et testée en `--dry-run` avant déploiement.
- **Compatibilité** : `/telechargement/<jeton>` reste l'URL des e-mails déjà envoyés ; aucune régression pour les achats en cours.

---

## 11. Hors périmètre assumé

Pas de lecteur vidéo ni d'espace membre avec progression (un cours reste un fichier ou un accès à un lien), pas de DRM ni de filigrane, pas de prélèvement récurrent automatique, pas de liens externes à la place d'un dépôt, pas de place de marché multi-vendeurs pour un même produit, pas de gestion de TVA spécifique au numérique.

---

## 12. Décisions à valider avant de coder

1. **Abonnement = période prépayée + rappels** (pas d'auto-débit) — confirmes-tu, ou faut-il d'abord chercher un PSP capable de récurrence ?
2. **Réservations** : disponibilités hebdomadaires récurrentes + exceptions, ou dates saisies à la main une par une ?
3. **Clés de licence** : générées par le vendeur en lot (contrôle total), ou générées automatiquement au paiement ?
4. **Communauté** : simple invitation (lien Discord/WhatsApp/Notion) avec compteur de sièges, ou gestion des membres avec retrait depuis la console ?
5. **Ordre des lots** : je propose Fichier → Accès → Réservation → Licence → Location/Précommande/Prix libre → Communauté. Un autre ordre te conviendrait mieux ?
6. **Prix libre** : montant minimum obligatoire, ou autorisé à zéro (don pur) ?

Réponds lot par lot ou en une phrase par point ; j'ajuste le plan, puis je commence le lot 0.

---

## 13. Exécution (état réel du dépôt)

Tout a été livré en **une seule migration** : le découpage `0075`→`0082` de la section 7 est fusionné dans `drizzle/0075_digital_offers.sql` (idempotent, rejouable). Les défauts de compatibilité (`kind='file'`, `cta='buy'`, `status='active'`, `seats=1`) garantissent qu'aucune fiche antérieure ne change de comportement.

**Socle**
- `src/lib/digital-cta.ts` : les huit natures, les dix verbes, la matrice d'autorisation, les libellés.
- `src/lib/digital-booking.ts` : créneaux calculés (horizon 21 jours, heure de Cotonou, 60 créneaux max, places comptées sur `held` + `confirmed`).
- `src/lib/digital-fulfilment.ts` : livraison idempotente au paiement (durée ouverte, clé tirée en `FOR UPDATE SKIP LOCKED`, place confirmée, invitation créée) + `runDigitalMaintenance()` branché sur le cron de 8 h (ouverture des précommandes, fermeture des accès échus).
- `src/lib/digital-access.ts` : quatre états supplémentaires (`upcoming`, `pending-key`, `cancelled-booking`, `access-ended`), et la règle « fichier requis » limitée aux natures qui livrent un fichier.

**Serveur**
- `src/app/actions/checkout.ts` : type relu en base, créneau revérifié, prix de formule pris en base (jamais dans le navigateur), montant libre borné par le minimum, acompte de précommande calculé, clés et capacité vérifiées **avant** l'encaissement, quantité ramenée à 1 hors fichier ; droits enrichis (`kind`, `status`, `context`) et rendez-vous créés en `held`.
- `src/app/actions/digital.ts` : `saveDigitalOfferConfigAction` (formules + disponibilités), `generateLicenseKeysAction`, `loadDigitalOfferOptionsAction` (options publiques de la feuille d'achat).
- `src/app/actions/inventory.ts` : le CTA hors matrice n'est jamais enregistré tel quel (repli sur le verbe par défaut de la nature).

**Vendeur**
- `src/views/InventoryView.tsx` + `src/components/inventory/DigitalOfferEditor.tsx` : les huit natures en tuiles, le verbe restreint à ceux autorisés, formules de durée, jours et horaires de rendez-vous, date de sortie, acompte, lien et places de communauté, génération de clés. La publication est bloquée si la nature exige une configuration absente.

**Acheteur**
- `src/views/storefront/ProductDetailsView.tsx` : bouton issu de `ctaLabel`, plus aucun « Bientôt disponible » sur une offre qui n'a pas de fichier.
- `src/views/StorefrontView.tsx` : la feuille d'achat direct affiche formule, créneau ou montant libre, et transmet un contexte `digital` (planId, créneau, montant) que le serveur revérifie.
- `src/app/telechargement/[token]/page.tsx` : la page d'accès montre la clé, le rendez-vous, l'invitation ou la date de sortie — le panneau de téléchargement n'apparaît que s'il y a un fichier.
- `src/lib/digital-delivery.ts` : l'e-mail prend le vocabulaire de la nature achetée et rappelle la clé et la date de fin.

**Reste volontairement hors de ce travail** : relances J-3/J-1 par notification (le cron existe, les gabarits ne sont pas écrits), console de retrait d'un membre de communauté, encaissement du solde d'une précommande depuis la commande. Ces trois points sont des suites, pas des trous de sécurité : rien n'est vendu qui ne puisse être livré.
