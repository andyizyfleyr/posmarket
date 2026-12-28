# Plan d'intégration — système de livraison complet

> Analyse de l'application existante, options d'architecture, conception cible, découpage en lots.
> Rédigé pour être exécuté : chaque lot liste les fichiers touchés, la migration, et les critères d'acceptation.
> Dernière mise à jour : 28/12/2026 · branche `arena/bf1bbcb8-posmarket`.

---

## 0. Verdict en six lignes

1. **Aucune livraison n'existe aujourd'hui.** Le mot est partout (CGV, page `/beopen`, docs acheteur, e-mails `COMMANDE_EXPEDIE`/`COMMANDE_LIVREE`), mais le code ne transporte ni adresse, ni frais, ni livreur, ni suivi.
2. **Les frais de livraison sont figés à zéro**, dans le tunnel (`src/views/StorefrontView.tsx:2914`) comme au serveur (`src/app/actions/checkout.ts:660-663`, commentaire : *« Les frais de livraison ne sont pas encore configurables par boutique »*).
3. **La commande ne porte aucune adresse.** `orders` (`src/db/schema.ts:236`) n'a pas de colonne adresse ; le tunnel ne demande que **nom + téléphone** (`src/views/storefront/CartCheckoutView.tsx:712-790`). L'adresse pré-remplie depuis les adresses enregistrées (`StorefrontView.tsx:1373-1394`) n'est **ni affichée, ni éditable, ni enregistrée sur la commande** : elle ne finit que dans `customers.address`.
4. **L'onglet « Mes adresses » est masqué** (`src/views/BuyerView.tsx:142`), alors que le CRUD existe (`src/app/actions/marketplace.ts:1074-1160`) et que l'API mobile l'expose (`/api/marketplace/buyer/addresses`).
5. **Le cycle de vie s'arrête à trois états** : `PENDING → READY → COMPLETED` (+ `CANCELLED`), avec `type` limité à `IN_STORE | PICKUP` (`schema.ts:257`, `types.ts:139`). Rien pour « en route », « remis », « échec », « retour ».
6. **Tout le reste du socle nécessaire est déjà là** : paiement par boutique (dont `cod` = paiement à la livraison), notifications push/WhatsApp/e-mail, API mobile acheteur/vendeur, panier multi-boutiques éclaté en une commande par boutique, idempotence de commande, garde-fou pays par IP, migrations versionnées. Le chantier est donc **un ajout**, pas une refonte.

---

## 1. Analyse de l'existant, couche par couche

### 1.1 Données (ce qui existe et ce qui manque)

| Objet | État | Constat |
|---|---|---|
| `stores` (`schema.ts:48`) | adresse, téléphone, `settings` JSONB, `appearance` | pas de coordonnées, pas de zones, pas d'horaires, pas de mode de remise |
| `products` (`:116`) | `delivery_time`, `preparation_time` en **texte libre** | affiché sur la fiche produit (« Délai »), jamais agrégé, jamais utilisé pour estimer une commande |
| `customers` (`:210`) | `address` (texte), `phone`, `total_spent`, `orders_count` | une seule adresse par client-boutique, non structurée |
| `buyer_addresses` (`:224`) | libellé, nom, téléphone, **adresse, ville** | pas de quartier, pas de point de repère, pas de coordonnées ; onglet masqué |
| `orders` (`:236`) | `subtotal`, `discount_amount`, `total`, `status`, `type`, `payment_*` | **pas d'adresse, pas de frais, pas de créneau, pas de suivi** |
| `order_items` (`:331`) | instantané produit/variante | rien à changer |
| `order_payments` (`:384`) | un paiement par commande, montant, statut | le montant devra inclure les frais |
| `store_staff` (`:653`) | `SUPER_ADMIN / OWNER / SELLER` (`types.ts:299`) | **aucun rôle livreur** |
| `notification_outbox` / `preferences` / `push_tokens` | WhatsApp, e-mail, push, invités | prêt pour de nouveaux événements |
| `system_settings` | réglages plateforme | accueillera la config globale de livraison |

### 1.2 Tunnel d'achat

`src/views/StorefrontView.tsx` + `src/views/storefront/CartCheckoutView.tsx` :

- étapes : `cart → shipping → payment → success | blocked` ;
- l'étape « shipping » ne collecte **que** nom et téléphone (`CartCheckoutView.tsx:712-790`), sous le titre « Contact à livrer » ;
- totaux : `baseCartTotal`, `shippingCost = 0` (`StorefrontView.tsx:2914`), `cartTotal = base − remise + frais` ;
- répartition par boutique déjà prévue : `proportionalShipping` (`StorefrontView.tsx:3129-3134`) — la mécanique existe, elle vaut 0 ;
- récapitulatif : sous-total / gros / code promo / **Total** (`CartCheckoutView.tsx:1046-1084`).

**Conséquence directe** : brancher des frais réels ne demande pas de réinventer la répartition, seulement de la nourrir.

### 1.3 Serveur de commande

`src/app/actions/checkout.ts` (1 682 lignes) :

- `quoteCheckoutAction` (cotation avant paiement) et `submitCheckoutAction` partagent `buildMarketplaceCheckout` — **la même validation** ;
- `shipping = 0` (`:662`), `total = subtotal − discount + shipping` (`:663`) ;
- insertion : une commande **par boutique** (`storeCheckouts`), client réconcilié par téléphone (`:989-1000`), `customers.total_spent += total` (`:1239`) ;
- `order_payments` par commande, paiement en ligne vérifié **avant** écriture ;
- idempotence : `checkout_idempotency` ;
- garde-fou pays : `detectClientCountry()` + `isCountryAllowed` (`src/lib/geo.ts:14`), 9 pays (`src/constants/countries.ts`).

### 1.4 Statuts et cycle de vie

- `orders.status` : `PENDING | READY | COMPLETED` (+ `CANCELLED`/`ANNULEE` gérés) ;
- `updateOrderStatusAction` (`src/app/actions/orders.ts:300`) : met à jour le statut, encaisse le hors-ligne au `COMPLETED` (`markOfflineStorePaymentCollected`), **réintègre le stock** à l'annulation (`:317-328`), puis notifie (`sendStatusNotifications`) ;
- libellés : acheteur `Commandé / En cours / Livré / Annulé` (`accountUtils.tsx:22-56`), vendeur `Toutes / Commandées / En cours / Livrées` (`OrdersView.tsx:564`), admin `En attente / Prête / Validée` (`pam/(protected)/orders/[id]/page.tsx:18-22`).
- **Tous ces libellés sont dérivés de `orders.status`** : y ajouter des états logistiques casserait filtres, exports (`actions/export.ts:121`), badges et KPI. D'où la décision de conception du §4.3.

### 1.5 Notifications : le vocabulaire de livraison existe déjà, à moitié

| Événement | E-mail (`src/lib/email.ts`) | Push (`push-templates.ts`) | WhatsApp (`notifications.ts:34-38`) | Déclenché ? |
|---|---|---|---|---|
| `COMMANDE_PRET` | ✅ `:877` | ✅ | ✅ `order_ready` | oui (`READY`) |
| `COMMANDE_EXPEDIEE` | ✅ `:892` | partiel | ✅ `order_shipped` | **jamais** |
| `COMMANDE_LIVREE` | ✅ `:907` | ✅ | ✅ `order_delivered_v2` | oui (`COMPLETED`) |
| `COMMANDE_ANNULEE` | ✅ | — | ✅ | oui |
| `COMMANDE_A_PREPARER` | ✅ `:1009` | — | template `null` | oui (vendeur) |

Manquent : *en route*, *arrivée imminente*, *échec de livraison*, *reprogrammation*, *code de remise*, *course à prendre* (livreur), *COD encaissé*.

### 1.6 Espaces

- **Vendeur** : `/dashboard` (KPI = `sum(orders.total)`, `DashboardView.tsx:180-181`), `/orders` (liste + filtres statut), `/inventory`, `/customers`, `/settings` (onglets Boutique / Apparence / Profil / Équipe / Promotions / Paiements / Fichiers, `SettingsView.tsx:407-416`). **Aucun onglet Livraison.**
- **Acheteur** : `/mon-compte` (Aperçu / Commandes / Avis / Boutiques ; Adresses et Notifications masqués). **Aucune vue détaillée de commande** : cliquer une carte la met seulement en surbrillance (`BuyerView.tsx:423-433`).
- **Admin** : `/pam/{orders,stores,users,inventory,reviews,settings,invoices}`. Pas de vue livraisons.
- **Mobile** : `posmarket-mobile` (Expo) consomme `/api/marketplace/*`. Un livreur pourra être ajouté sans backend séparé.

### 1.7 Promesses déjà publiées (à honorer)

- **CGV `/cgv`**, art. 4 : « Les délais et frais de livraison sont définis par chaque Vendeur et **affichés avant validation de la commande** ».
- **`/beopen`** : « Commande en ligne reçue **avec adresse de livraison** » (`BeOpenClient.tsx:578`), « Livraison à domicile » (`:718`).
- **Docs acheteur** : « Espèces à la livraison », « Ajoutez vos adresses de livraison ».
- **Fiche produit** : ligne « Délai » = `product.deliveryTime` (texte libre).

Ces textes décrivent un produit qui n'existe pas encore. Le plan comble exactement cet écart — ou, si une partie n'est pas livrée, il faudra corriger les textes (voir §9).

### 1.8 Écarts / risques techniques identifiés

| # | Constat | Impact |
|---|---|---|
| C1 | `shipping` en dur à 0 (client **et** serveur) | aucun frais possible |
| C2 | `orders` sans adresse | impossible de livrer, de prouver, de rembourser |
| C3 | adresse saisie nulle part au checkout | l'acheteur croit avoir donné une adresse (les siennes sont auto-remplies dans un état invisible) |
| C4 | onglet Adresses masqué | l'acheteur ne peut pas corriger son adresse |
| C5 | 4 statuts seulement | pas de « en route », « remis », « échec » |
| C6 | `order.type = PICKUP` veut dire « en ligne » dans l'UI vendeur (`OrdersView.tsx:447`) | confusion pickup = retrait vs pickup = commande web |
| C7 | `customers.total_spent` inclut `orders.total` | si les frais entrent dans `total`, le CA client et vendeur gonfle |
| C8 | KPI dashboard = `sum(orders.total)` | idem |
| C9 | `deliveryTime` / `preparationTime` en texte libre | pas d'ETA calculable |
| C10 | Aucun référentiel ville/quartier | adresses non exploitables, pas de zones |
| C11 | `store_staff` sans rôle livreur | pas d'accès terrain |
| C12 | Aucun géocodage | pas de distance → tarif par zone uniquement |
| C13 | Templates WhatsApp approuvés côté Meta (délai) | dépendance externe à lancer tôt |
| C14 | Pas d'escrow : chaque boutique encaisse avec **ses** clés (`store_payment_credentials`) | la plateforme ne peut pas prélever de frais sur un paiement en ligne |
| C15 | Panier multi-boutiques = N commandes | N frais de livraison à afficher clairement |
| C16 | Migration appliquée au build via `scripts/apply-pending-migrations.mjs` (manifeste + `probe`) | toute table neuve doit y être déclarée **avant** le déploiement |

---

## 2. Périmètre fonctionnel cible

### 2.1 Modes de remise (un par commande)

| Mode | Code | Qui remet | Frais | Statuts |
|---|---|---|---|---|
| Retrait en boutique | `PICKUP` | l'acheteur | 0 | prêt → retiré |
| Livraison par le vendeur | `SELLER_DELIVERY` | vendeur / son employé | zone | prêt → en route → remis |
| Livraison par coursier PosMarket | `COURIER` *(V2)* | livreur de la flotte | zone + marge | assignée → récupérée → en route → remis |
| Numérique | `DIGITAL` | aucun | 0 | lien de téléchargement (existant) |

> V1 = `PICKUP` + `SELLER_DELIVERY` + `DIGITAL`. La V2 (`COURIER`) est **prévue dans le schéma dès la V1**, pour ne pas migrer deux fois.

### 2.2 Ce que chaque acteur doit pouvoir faire

- **Acheteur** : choisir le mode, saisir/choisir une adresse structurée (ville, quartier, point de repère, téléphone), voir les frais **et le délai** avant de payer, suivre sa commande, confirmer la réception (ou signaler un problème), reprogrammer.
- **Vendeur** : activer/désactiver chaque mode, définir ses zones et tarifs, ses délais de préparation, son seuil de gratuité, son plafond de paiement à la livraison ; traiter une file « à préparer / à livrer », affecter un livreur (V2), imprimer un bon de livraison, clôturer une livraison avec preuve.
- **Livreur (V2)** : recevoir des courses, accepter, appeler, naviguer, remettre avec code à 4 chiffres, encaisser le COD, clôturer sa caisse.
- **Admin** : superviser (volumétrie, retards, litiges), configurer la plateforme, gérer les livreurs et leurs reversements.

### 2.3 Hors périmètre V1 (assumé)

- Optimisation de tournée (TSP), suivi GPS temps réel continu, application native livreur (une PWA suffit).
- Livraison inter-villes (Cotonou ↔ Parakou) : V3, hors zone.
- Assurance colis, remboursement automatique, escrow : hors périmètre (la plateforme n'encaisse pas).
- Livraison au comptoir (POS) : on garde `IN_STORE`/`PICKUP` du POS tels quels.

---

## 3. Trois solutions possibles, comparées

### Option A — « Livraison par le vendeur » (V1)

Le vendeur livre lui-même (moto, employé, taxi). La plateforme fournit les **règles** (zones, tarifs, délais), la **collecte d'adresse**, le **suivi** et les **notifications**.

- **Pour** : livrable vite, zéro logistique à opérer, zéro risque financier, colle au terrain béninois (le vendeur livre déjà, souvent via WhatsApp).
- **Contre** : qualité hétérogène, pas de garantie de délai, la plateforme ne maîtrise pas l'expérience de bout en bout.

### Option B — « Flotte de coursiers PosMarket » (V2)

Des coursiers indépendants (ou salariés) prennent les courses dans une file. La plateforme dispatche, suit, et **encaisse le COD** pour le reverser aux vendeurs.

- **Pour** : différenciation forte, ETA crédible, revenus de livraison, meilleure expérience.
- **Contre** : opérations lourdes (recrutement, caisse, litiges), **problème d'encaissement** : la plateforme n'a pas d'escrow (C14) → le COD devient la seule source de flux centralisable, avec un risque de trésorerie et de fraude livreur.

### Option C — « Connecteur transporteur tiers »

Déléguer à un opérateur (API + webhooks), avec mapping de statuts. Utile pour l'inter-villes et les pics.

- **Pour** : montée en charge sans RH, couverture nationale.
- **Contre** : disponibilité et tarifs à valider commercialement au Bénin, dépendance externe, intégration *one-off*.

### Comparatif

| Critère | A (vendeur) | B (flotte) | C (tiers) |
|---|---|---|---|
| Délai de mise en service | **1–2 semaines de dev** | 4–6 semaines | 2–3 semaines + contrat |
| Risque opérationnel | faible | **élevé** | moyen |
| Risque financier | nul | COD + reversements | faible (facturation) |
| Qualité perçue | moyenne | **élevée** | élevée |
| Coût de structure | nul | livreurs, support | commissions |
| Réutilise l'existant | **à 95 %** | 80 % | 70 % |
| Réversible | oui | difficile | oui (par zone) |

### Recommandation

**A maintenant, B derrière un drapeau, C en option par zone.** Le schéma V1 contient déjà `courier_id`, `delivery_assignments`, `delivery_status` : passer à B sera **additif**, pas une réécriture. Je livre A en premier parce que c'est le seul chemin où la promesse « frais et délais affichés avant validation » (CGV art. 4) devient vraie sans engager d'opérations ni de trésorerie.

---

## 4. Architecture cible retenue

### 4.1 Acteurs et rôles

```
Acheteur ──commande──▶ [ Commande (1 par boutique) ] ──▶ Vendeur (prépare, remet)
                                    │
                                    ├─▶ Livreur (V2 : récupère, remet, encaisse COD)
                                    └─▶ Timeline d'événements ──▶ notifications (push / WhatsApp / e-mail)
Admin : supervision, zones globales, livreurs, litiges
```

Rôles techniques : on **n'ajoute pas** de rôle dans `store_staff` (qui reste `OWNER/SELLER`). Un livreur est une entité à part (`couriers`), rattachée à la plateforme, optionnellement à une boutique.

### 4.2 Modèle de données

#### a) Nouvelles colonnes sur `orders`

```ts
// src/db/schema.ts — orders
fulfillment: text('fulfillment').default('PICKUP').notNull(),      // PICKUP | SELLER_DELIVERY | COURIER | DIGITAL
deliveryZoneId: uuid('delivery_zone_id'),                          // zone appliquée (traçabilité du tarif)
deliveryFee: numeric('delivery_fee', { precision: 12, scale: 2 }).default('0').notNull(),
deliveryAddress: jsonb('delivery_address'),                        // {recipient, phone, city, district, line, landmark, lat, lng, instructions}
deliveryEtaMin: integer('delivery_eta_min'),                       // minutes
deliveryEtaMax: integer('delivery_eta_max'),
deliverySlotStart: timestamp('delivery_slot_start', { withTimezone: true }),
deliverySlotEnd: timestamp('delivery_slot_end', { withTimezone: true }),
deliveryStatus: text('delivery_status').default('PENDING').notNull(),
deliveryAttempts: integer('delivery_attempts').default(0).notNull(),
courierId: uuid('courier_id'),                                     // V2
courierName: text('courier_name'),                                 // dénormalisé : affichage sans jointure
courierPhone: text('courier_phone'),
codAmount: numeric('cod_amount', { precision: 12, scale: 2 }).default('0').notNull(),
deliveredAt: timestamp('delivered_at', { withTimezone: true }),
deliveryProof: jsonb('delivery_proof'),                            // { otpVerifiedAt, recipientName, photoKey, lat, lng }
```

`orders.type` (`IN_STORE|PICKUP`) reste **intact** : il décrit l'origine (caisse vs en ligne).

#### b) `store_delivery_settings` (1 ligne par boutique)

```ts
export const storeDeliverySettings = pgTable('store_delivery_settings', {
  storeId: uuid('store_id').primaryKey().references(() => stores.id, { onDelete: 'cascade' }),
  pickupEnabled: boolean('pickup_enabled').default(true).notNull(),
  deliveryEnabled: boolean('delivery_enabled').default(false).notNull(),
  courierPoolEnabled: boolean('courier_pool_enabled').default(false).notNull(),   // V2
  prepTimeMin: integer('prep_time_min').default(30).notNull(),
  etaMin: integer('eta_min').default(60),
  etaMax: integer('eta_max').default(180),
  freeAbove: numeric('free_above', { precision: 12, scale: 2 }),                  // gratuité au-delà de X (sous-total remisé)
  codEnabled: boolean('cod_enabled').default(true).notNull(),
  codMax: numeric('cod_max', { precision: 12, scale: 2 }).default('100000').notNull(),
  slotsEnabled: boolean('slots_enabled').default(false).notNull(),
  slotMinutes: integer('slot_minutes').default(120).notNull(),
  openTime: text('open_time').default('08:00'),                                   // "HH:MM"
  closeTime: text('close_time').default('20:00'),
  workingDays: jsonb('working_days').default([1, 2, 3, 4, 5, 6]),                  // 1 = lundi
  instructions: text('instructions'),                                             // « Appeler à l'arrivée »
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
```

#### c) `delivery_zones`

```ts
export const deliveryZones = pgTable('delivery_zones', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }),   // null = zone plateforme
  countryCode: text('country_code').default('BJ').notNull(),
  city: text('city').notNull(),                                                     // « Cotonou »
  districts: jsonb('districts').default([]).notNull(),                              // ["Fidjrossè","Haie Vive"] ; [] = toute la ville
  fee: numeric('fee', { precision: 12, scale: 2 }).default('0').notNull(),
  minOrder: numeric('min_order', { precision: 12, scale: 2 }),                       // panier minimum pour livrer ici
  etaMin: integer('eta_min'),
  etaMax: integer('eta_max'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('delivery_zones_store_city_idx').on(t.storeId, t.countryCode, t.city),
  index('delivery_zones_active_idx').on(t.isActive),
]);
```

#### d) `delivery_events` (la timeline, source de vérité du suivi)

```ts
export const deliveryEvents = pgTable('delivery_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  status: text('status').notNull(),                                    // valeur de delivery_status
  actorType: text('actor_type').default('SYSTEM').notNull(),           // BUYER | SELLER | COURIER | SYSTEM | ADMIN
  actorId: uuid('actor_id'),
  note: text('note'),
  lat: numeric('lat', { precision: 9, scale: 6 }),
  lng: numeric('lng', { precision: 9, scale: 6 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('delivery_events_order_idx').on(t.orderId, t.createdAt)]);
```

#### e) V2 (tables créées vides en V1, ou à la 2ᵉ migration)

```ts
couriers              // id, userId, fullName, phone, status, vehicle, zones jsonb, docs, rating, cashHeld, createdAt
deliveryAssignments   // id, orderId, courierId, assignedBy, assignedAt, acceptedAt, pickedUpAt, completedAt
courierPayouts        // id, courierId, periodStart/End, amount, cashCollected, status, reference, paidAt
```

#### f) Réglages plateforme

Pas de nouvelle table : `system_settings` (JSONB, déjà lu par l'admin) accueille `delivery: { countries: [...], courierCities: [...], codCap, serviceFeePct }`.

#### Diagramme

```
stores ─1:1─ store_delivery_settings
   │
   └─1:N─ delivery_zones ──┐
                           ▼
buyer_addresses      orders ──1:N── delivery_events
   │                    │
   └──(pré-remplissage)─┘ ├─1:1─ order_payments (montant = total, dont frais)
                           └─N:1─ couriers (V2)
```

### 4.3 Machine à états (deux niveaux, c'est la clé de la non-régression)

`orders.status` **reste** le statut commercial (ce que voient les filtres, exports, KPI, POS, admin). `orders.delivery_status` porte la logistique.

```
orders.status      : PENDING ─────────────▶ READY ─────────────▶ COMPLETED
                        │                      │                    ▲
                        └──── CANCELLED ◀──────┘                    │
                                                                     │
delivery_status    : PENDING → PREPARING → READY → ASSIGNED* → PICKED_UP* → IN_TRANSIT → DELIVERED
                                              │                                │
                                              └──────────▶ FAILED ─────────────┤ (nouvelle tentative → IN_TRANSIT)
                                                             RETURNED ◀─────────┘
   * ASSIGNED / PICKED_UP ne servent qu'au mode COURIER (V2).

Mapping affichage acheteur :
  PENDING/PREPARING      → « En préparation »
  READY (PICKUP)         → « Prête à retirer »
  READY (DELIVERY)       → « Prête, en attente de livreur »
  ASSIGNED/PICKED_UP     → « Livreur en route »
  IN_TRANSIT             → « En cours de livraison »
  DELIVERED              → « Livrée »
  FAILED                 → « Tentative échouée — on vous rappelle »
  RETURNED               → « Retour boutique »
```

Règles de transition (serveur, jamais le client) :

| Transition | Qui | Garde-fou |
|---|---|---|
| `PENDING → PREPARING` | vendeur | commande payée **ou** COD autorisé |
| `PREPARING → READY` | vendeur | — |
| `READY → ASSIGNED` | vendeur (V2 : plateforme) | mode `COURIER` |
| `ASSIGNED → PICKED_UP` | livreur assigné | OTP de prise en charge optionnel |
| `PICKED_UP → IN_TRANSIT` | livreur | — |
| `IN_TRANSIT → DELIVERED` | livreur **ou** vendeur | code à 4 chiffres + preuve ; passe `orders.status = COMPLETED`, encaisse le COD |
| `→ FAILED` | livreur/vendeur | motif obligatoire, `delivery_attempts += 1` |
| `→ CANCELLED` | acheteur (avant `PICKED_UP`), vendeur, admin | réutilise la logique stock existante |

**Rétrocompatibilité** : toute commande existante a `delivery_status` = `PENDING` par défaut ; aucune requête actuelle ne lit cette colonne, donc rien ne casse.

### 4.4 Calcul des frais et des délais (règles, serveur seul)

```
Pour chaque boutique du panier :
  1. sous-total remisé   = Σ lignes − remise coupon          (déjà calculé)
  2. zone                = match(store, pays, ville, quartier)
        quartier exact  >  ville entière  >  zone pays défaut
        aucune zone     → mode livraison refusé (« nous ne livrons pas encore à X »)
  3. frais               = zone.fee
        si freeAbove > 0 et sous-total remisé ≥ freeAbove → frais = 0
        si zone.minOrder et sous-total < minOrder → livraison refusée (message explicite)
        arrondi : nombre entier de FCFA (roundMoney déjà utilisé)
  4. ETA                 = prepTimeMin + zone.eta (ou store.etaMin/Max)
        créneau demandé (si slotsEnabled) → vérifier jour ouvré + heure + capacité
  5. total               = sous-total remisé + frais
```

Règles complémentaires :

- **Le client ne fixe jamais les frais.** Il envoie `{ city, district, mode, zoneId? }` ; le serveur recalcule et **écrase**. Toute divergence est journalisée (télémétrie anti-manipulation), comme pour les prix.
- **La cotation** (`quoteCheckoutAction`) et **la commande** (`submitCheckoutAction`) passent par la **même** fonction (`buildMarketplaceCheckout`) : un seul calcul, un seul comportement.
- **Les coupons** s'appliquent au sous-total, jamais aux frais (choix explicite, documenté dans l'UI).
- **Gratuité** : seuil sur le sous-total **remisé** (sinon un coupon offrirait la livraison par effet de bord).
- **Panier multi-boutiques** : N frais, affichés ligne par ligne dans le récap (« Livraison · Boutique A — 1 000 FCFA »). Un seul paiement en ligne par boutique (déjà le cas).
- **Numérique** : `DIGITAL`, frais 0, aucune adresse demandée.

### 4.5 Ce qui change dans les montants (et dans les compteurs)

| Élément | Aujourd'hui | Cible |
|---|---|---|
| `orders.subtotal` | lignes remisées | inchangé |
| `orders.delivery_fee` | — | nouveau, ≥ 0 |
| `orders.total` | sous-total + 0 | `subtotal + delivery_fee` (ce que paie l'acheteur) |
| `order_payments.amount` | `total` | `total` (dont frais) |
| `customers.total_spent` (`checkout.ts:1239`) | `+= total` | `+= subtotal` → **le CA client exclut la livraison** |
| KPI dashboard (`DashboardView.tsx:180`) | `Σ total` | `Σ (total − delivery_fee)` + nouvelle carte « dont livraison » |
| Facture (`invoices`) | lignes produits | + ligne « Livraison » (description, montant) |
| Export CSV commandes (`actions/export.ts`) | colonnes actuelles | + mode, ville, quartier, frais, statut livraison, livreur |

> Sans cette section, on gonfle le chiffre d'affaires de chaque boutique du montant des frais, et les vendeurs le verront immédiatement.

### 4.6 Notifications (matrice cible)

| Événement | Acheteur | Vendeur | Livreur | Canaux |
|---|---|---|---|---|
| Commande reçue | ✅ | ✅ | — | push + WhatsApp + e-mail (existant) |
| À préparer (SLA) | — | ✅ relance après X min | — | push |
| Prête à retirer | ✅ | — | — | push + WhatsApp (`order_ready`) |
| En attente de livreur | ✅ | ✅ | — | push |
| Livreur en route | ✅ | ✅ | — | push + WhatsApp *(nouveau template `order_out_for_delivery`)* |
| Arrivée imminente (5 min) | ✅ | — | — | push (gratuit) |
| Code de remise | ✅ | — | — | WhatsApp *(nouveau `order_delivery_code`)* |
| Livrée | ✅ (+ demande d'avis 15 min après) | ✅ | — | existant |
| Échec de livraison | ✅ motif + reprogrammer | ✅ | — | push + WhatsApp *(nouveau `order_delivery_failed`)* |
| Nouvelle course (V2) | — | — | ✅ | push (`courier_new_job`) |
| COD encaissé | ✅ reçu | ✅ | ✅ | e-mail (`RECU_PAIEMENT`) |

Contraintes : les *templates* WhatsApp doivent être **approuvés par Meta** (compter plusieurs jours) → à soumettre au lot 0, avec repli automatique push + e-mail en attendant (le code le fait déjà : `templateName: null` = push/e-mail seulement).

### 4.7 Paiement et paiement à la livraison (COD)

- Le mode `cod` existe déjà (`store_payment_methods.provider = 'cod'`), et `markOfflineStorePaymentCollected` encaisse à la clôture (`orders.ts:311`).
- En livraison, la clôture `DELIVERED` doit être **le** point d'encaissement : c'est le livreur/vendeur qui déclare l'espèce perçue ; on y branche `markOfflineStorePaymentCollected` + `RECU_PAIEMENT`.
- **Plafond COD** par commande (`codMax`, défaut 100 000 FCFA) refusé côté serveur au-delà ; au-delà du plafond, seuls les moyens en ligne sont proposés.
- **V1** : l'argent va directement au vendeur (aucun flux plateforme). **V2** : le livreur détient la caisse ; `couriers.cashHeld` augmenté à chaque remise, reversement via `courier_payouts`, blocage des courses si `cashHeld > seuil`.

### 4.8 API (web + mobile partagent la même logique)

Nouvelles routes (mêmes conventions que l'existant : `requireBuyerSpace`, garde boutique, Zod, `parseQuery`) :

```
GET    /api/marketplace/delivery/quote?storeId&city&district&subtotal   → { fee, etaMin, etaMax, deliverable }
GET    /api/marketplace/buyer/orders/:id/tracking                      → { status, events[], courier, eta }
POST   /api/marketplace/buyer/orders/:id/reschedule                    → { slotStart }
GET    /api/marketplace/seller/delivery/settings
POST   /api/marketplace/seller/delivery/settings
GET    /api/marketplace/seller/delivery/zones
POST   /api/marketplace/seller/delivery/zones        (upsert)
DELETE /api/marketplace/seller/delivery/zones/:id
GET    /api/marketplace/seller/delivery/orders?status=READY
POST   /api/marketplace/seller/delivery/orders/:id/status   { status, proof? }
# V2
POST   /api/marketplace/courier/auth/otp
GET    /api/marketplace/courier/jobs
POST   /api/marketplace/courier/jobs/:id/accept|pickup|deliver|fail
POST   /api/marketplace/courier/cash/close
```

Server Actions (web) : `saveDeliverySettingsAction`, `saveDeliveryZoneAction`, `quoteDeliveryAction`, `updateDeliveryStatusAction`, `confirmDeliveryAction` (code), `rescheduleDeliveryAction`.

### 4.9 Interfaces

**Acheteur — tunnel (étape 2 rénovée)**
`CartCheckoutView.tsx`, bloc « Livraison » :

1. **Mode** : deux tuiles « Retrait en boutique (gratuit) » / « Livraison (X FCFA) » ; `DIGITAL` masque tout.
2. **Adresse** : sélection d'une adresse enregistrée (nouveau composant `AddressPicker`) ou formulaire : destinataire, téléphone, ville (liste), quartier (liste de la zone), complément/point de repère (« derrière la station Total »), instructions. Bouton « Utiliser ma position » **optionnel** (`navigator.geolocation`, jamais bloquant).
3. **Créneau** (si activé) : aujourd'hui/demain, plages de 2 h, hors heures fermées grisées.
4. **Bloc frais** : zone, frais, gratuité éventuelle, ETA (« aujourd'hui entre 15 h et 17 h »).
5. **Erreurs explicites** : zone non desservie, panier sous le minimum, créneau expiré, plafond COD dépassé.

Fichiers : `CartCheckoutView.tsx` (étape), `StorefrontView.tsx` (état `fulfillment`, `deliveryQuote`, répartition), nouveaux `src/components/storefront/DeliveryModePicker.tsx`, `DeliveryAddressForm.tsx`, `DeliverySlotPicker.tsx`, `DeliverySummary.tsx`.

**Acheteur — suivi**
Nouvelle page `src/app/suivi/[token]/page.tsx` (jeton opaque, comme les liens de téléchargement) + section dans le compte. Timeline verticale, carte ETA, téléphone du livreur (masqué jusqu'à `ASSIGNED`), bouton « Confirmer la réception » (code), « Signaler un problème ».

**Acheteur — adresses**
Réactiver l'onglet (`BuyerView.tsx:142`) et enrichir `buyer_addresses` : `district`, `landmark`, `lat`, `lng`. Le CRUD existe, il faut les colonnes et le formulaire.

**Vendeur — réglages**
Nouvel onglet `delivery` dans `SettingsView.tsx` (après « Paiements ») : `DeliverySettingsPanel.tsx` (modes, préparation, ETA, gratuité, COD) + `DeliveryZonesEditor.tsx` (tableau pays/ville/quartiers/frais/minimum/délais, import rapide « copier une ville entière »).

**Vendeur — exploitation**
Dans `/orders` : filtre supplémentaire « À livrer », colonne mode/ville, bouton d'action contextuel (`Préparer → Prête → En route → Livrée`), `Bon de livraison` imprimable (A5 : destinataire, adresse, repère, articles, montant à encaisser, signature). Vue `Livraisons du jour` (regroupée par créneau) sur le tableau de bord.

**Admin**
`/pam/livraisons` : toutes les livraisons, retards (ETA dépassée), taux d'échec, top villes, réglages plateforme, gestion des livreurs (V2), litiges.

**Livreur (V2)** — `src/app/livreur/` (PWA) : connexion par téléphone + OTP, liste des courses à prendre, détail (adresse, repère, montant COD, bouton « Appeler »/« Itinéraire »), `Récupérée → En route → Remise (code)`, caisse de fin de journée.

### 4.10 Sécurité, données personnelles, anti-fraude

| Sujet | Décision |
|---|---|
| Accès à l'adresse | acheteur propriétaire, membres de la boutique concernée, livreur **assigné**, admin. Jamais dans une réponse publique (`/api/marketplace/catalog`, pages vitrine). |
| Téléphone du livreur | visible par l'acheteur seulement à partir de `ASSIGNED`, expiré après livraison (affichage conditionnel côté serveur). |
| Code de remise | 4 chiffres, valable 15 min, 3 tentatives, haché en base, à usage unique. |
| Preuve de remise | nom du réceptionnaire + horodatage + coordonnées optionnelles ; photo **opt-in** (R2, URL privée signée). |
| Géolocalisation | jamais continue ; uniquement `delivery_events` ponctuels ; purge des coordonnées à 90 jours (`cron` existant). |
| Adresses | conservées avec la commande (obligation comptable), anonymisables sur demande (remplacer par « adresse purgée », garder ville). |
| Anti-fraude COD | plafond par commande, blocage des nouvelles courses si caisse non reversée (V2), alerte admin au-delà de N échecs par acheteur. |
| Anti-manipulation tarifaire | frais recalculés côté serveur, écart journalisé, refus si zone absente. |
| Journal d'audit | `delivery_events` porte acteur + horodatage : c'est la pièce en cas de litige. |

Mise à jour de `/cgv` (§4), `/confidentialite` (adresse, coordonnées, durée) et `/docs/utilisation/acheteur` pour refléter le réel.

### 4.11 Performance et exploitation

- Index : `orders(delivery_status, date)`, `delivery_zones(store_id, city)`, `delivery_events(order_id, created_at)`.
- Zones lues à la demande (action dédiée, `cache()` par requête) : **on ne charge rien sur la vitrine publique** → l'ISR (`revalidate = 3600`) des pages boutique/catégorie reste intact.
- `quoteDeliveryAction` limité en débit (comme `quoteCheckoutAction`, 24/min/IP).
- Migrations : `drizzle/0066_delivery.sql` + entrée **en tête** de `MIGRATIONS` dans `scripts/apply-pending-migrations.mjs` avec un `probe` (ex. table `delivery_zones` **et** colonne `orders.fulfillment`) — sinon le build Vercel applique la migration sans la déclarer (C16).
- Feature flag : `storeDeliverySettings.deliveryEnabled` (défaut **false**) + variable d'environnement `DELIVERY_V1=1` pour allumer l'onglet acheteur boutique par boutique.

---

## 5. Découpage en lots

> Convention : un « lot » = une session de travail livrable, testée, déployable. Chaque lot est utilisable seul (pas de dépendance à un lot futur), sauf mention.

### Lot 0 — Socle, décisions, dépendances externes

**Objectif** : tout ce qui a un délai externe part en premier.

- Constantes et types : `src/constants/delivery.ts` (modes, statuts, libellés, couleurs), `src/types.ts` (`FulfillmentMode`, `DeliveryStatus`, `DeliveryAddress`, champs `Order`).
- `src/lib/delivery.ts` : résolution de zone, calcul de frais/ETA **purs** (aucune I/O) — testables.
- Templates WhatsApp : soumettre `order_out_for_delivery`, `order_delivery_code`, `order_delivery_failed` à Meta (déclaration dans `NOTIFICATION_EVENTS` avec `templateName` en attendant l'approbation).
- Documenter les décisions du §9 dans ce fichier.

**DoD** : types compilent, tests unitaires de `computeDeliveryFee` (10 cas), templates soumis.
**Charge** : 1 session courte.

### Lot 1 — Données, calcul serveur, commande

- Migration `0066_delivery.sql` (+ manifeste) : colonnes `orders`, tables `store_delivery_settings`, `delivery_zones`, `delivery_events` ; `buyer_addresses` + `district`, `landmark`, `lat`, `lng`.
- `src/db/schema.ts` à jour ; réplique dans `src/db/query.ts` si nécessaire.
- `buildMarketplaceCheckout` : accepte `fulfillment` + `deliveryAddress`, applique le calcul, écrit `delivery_fee`, `delivery_zone_id`, `delivery_status = 'PENDING'`, inclut les frais dans `total`/`order_payments`/`order_items`? (non : ligne de livraison seulement en facture).
- `orders.subtotal` inchangé ; `customers.total_spent += subtotal` (correction C7) ; `storeCheckouts[].shipping` réel.
- `quoteCheckoutAction` renvoie `fee`, `eta`, `deliverable`.
- Exports et page admin : colonnes livraison.
- Tests : cotation multi-boutiques, gratuité, minimum, zone absente, plafond COD.

**DoD** : une commande passée avec `fulfillment=SELLER_DELIVERY` stocke adresse + frais, total correct, aucune régression sur les commandes existantes (test de non-régression `PICKUP`).
**Charge** : 1 à 2 sessions.

### Lot 2 — Réglages vendeur

- Onglet `delivery` dans `SettingsView.tsx` (`?tab=delivery`), `DeliverySettingsPanel.tsx`, `DeliveryZonesEditor.tsx`.
- Actions serveur : `saveDeliverySettingsAction`, `saveDeliveryZoneAction`, `deleteDeliveryZoneAction` (Zod, garde boutique).
- Valeurs par défaut sûres : `deliveryEnabled = false`, `pickupEnabled = true`.
- Affichage vitrine : badge « Livraison disponible · Cotonou dès 1 000 FCFA » dans `StoreProfileHeader` (les badges `delivery` existent déjà dans `storeAppearance.ts`).

**DoD** : un vendeur active la livraison, crée 3 zones, la vitrine l'annonce ; rien ne change pour les boutiques non configurées.
**Charge** : 1 session.

### Lot 3 — Tunnel d'achat (le cœur)

- Étape « Livraison » : mode, adresse structurée, créneau, instructions, bloc frais/ETA.
- `AddressPicker` + réutilisation des adresses enregistrées ; formulaire invité complet.
- Répartition par boutique dans le récap ; message clair « 2 boutiques = 2 livraisons ».
- Validations : zone non desservie, minimum, plafond COD, créneau expiré ; recalcul serveur au submit (écart → rejet explicite).
- Réactivation de l'onglet « Adresses » acheteur + colonnes ajoutées (Lot 1).

**DoD** : deux parcours testés (connecté avec adresse par défaut, invité sans adresse) ; le total affiché = le total enregistré au franc près ; aucune commande possible sans ville desservie.
**Charge** : 2 sessions.

### Lot 4 — Suivi, statuts, notifications

- `delivery_events` alimenté à chaque transition ; `updateDeliveryStatusAction` avec garde-fous du §4.3.
- Page de suivi acheteur `/suivi/[token]` + section dans le compte, timeline, ETA, code de remise.
- Vendeur : actions `Préparer / Prête / En route / Livrée / Échec` dans `OrdersView` (mobile + desktop).
- Notifications : nouveaux événements, textes FR, `email.ts` + `push-templates.ts` + `notifications.ts` + `orderEmailProducts` inchangé.
- Clôture `DELIVERED` → `orders.status = COMPLETED` (une seule vérité), encaissement COD, demande d'avis.
- **Activer `COMMANDE_EXPEDIEE`** (template déjà prêt, jamais déclenché).

**DoD** : une commande vit son cycle complet, chaque étape produit un événement, un push et un e-mail ; l'acheteur peut confirmer la réception avec le code.
**Charge** : 1 à 2 sessions.

### Lot 5 — Exploitation vendeur

- Vue « Livraisons du jour » (créneaux, retards), filtres `Commandes` (À livrer / En route / Échecs), tri par créneau.
- Bon de livraison imprimable (A5) — HTML/CSS print, pas de génération PDF côté serveur.
- KPI : délai moyen constaté, taux de réussite, COD à encaisser, top quartiers ; carte « dont livraison » au tableau de bord (C8).
- Exports CSV enrichis.

**DoD** : le vendeur traite 20 livraisons sans quitter la page ; le bon imprimé contient tout ce qu'il faut sur le terrain.
**Charge** : 1 session.

### Lot 6 — Flotte de coursiers (V2)

- Tables `couriers`, `delivery_assignments`, `courier_payouts` ; attribution manuelle (admin/vendeur) puis automatique (zone + charge).
- PWA `/livreur` : file de courses, détail, navigation (`geo:`/Google Maps), prise en charge, remise avec code, encaissement COD, caisse du jour.
- Sécurité : OTP de connexion, `requireCourier`, blocage si caisse non reversée.
- Admin : `/pam/livreurs` (statut, zones, performance, reversements, suspension).

**DoD** : un livreur prend 3 courses, remet, encaisse, clôture sa caisse ; le vendeur voit le statut en temps réel ; l'admin peut suspendre un livreur en une action.
**Charge** : 4 à 6 sessions.

### Lot 7 — Transporteur externe (option)

- Interface `DeliveryProvider` (`quote`, `book`, `cancel`, `webhook`), implémentation d'un connecteur, mapping de statuts, zones « inter-villes ».
- Aucun impact sur le modèle : une commande garde son `fulfillment = COURIER` et un `provider`.

**Charge** : 2 à 3 sessions + contrat.

---

## 6. Ordre et jalons de mise en production

| Jalon | Contenu | Risque | Bascule |
|---|---|---|---|
| J1 (fin lot 1) | socle invisible, flag off | très faible | déploiement normal |
| J2 (fin lot 2) | un vendeur pilote configure ses zones | faible | `deliveryEnabled` sur 1 boutique |
| J3 (fin lot 3) | tunnel complet pour ce vendeur | moyen | communication au vendeur pilote |
| J4 (fin lot 4) | suivi + notifications | moyen (templates Meta) | ouverture à 5 boutiques |
| J5 (fin lot 5) | exploitation | faible | généralisation |
| J6 (lot 6) | flotte | élevé (opérations) | ville par ville |

Chaque jalon suit le processus habituel du dépôt : `npx tsc --noEmit`, `npx next build`, commit unique par lot, push sur la branche, `create_deployment`, attente `READY` (~6 min).

---

## 7. Décisions à trancher (avec ma recommandation)

| # | Question | Recommandation |
|---|---|---|
| D1 | Qui livre en V1 ? | **le vendeur** (Option A) ; flotte en V2 (lot 6, drapeau). |
| D2 | Les frais sont-ils payés au vendeur ? | **oui**, intégrés à son encaissement (`cod` ou en ligne). La plateforme ne prélève rien en V1 (pas d'escrow, C14). |
| D3 | Le COD couvre-t-il les frais ? | **oui** : un seul montant à encaisser, plafonné (`codMax`, défaut 100 000 FCFA). |
| D4 | Zones : ville seule ou ville + quartiers ? | **les deux** : une zone « ville entière » par défaut, des quartiers optionnels pour affiner le tarif. |
| D5 | Créneaux horaires dès la V1 ? | **optionnels, désactivés par défaut** (heures d'ouverture + ETA suffisent au départ). |
| D6 | Gratuité de livraison ? | **oui**, seuil par boutique sur le sous-total remisé. |
| D7 | Adresse : champ libre ou structurée ? | **structurée** (ville, quartier, repère) + texte libre ; pas de géocodage obligatoire (C12) — la position GPS est un bonus. |
| D8 | Inter-villes (Cotonou → Parakou) ? | **hors V1** ; lot 7 (transporteur) si la demande vient. |
| D9 | Le livreur voit-il le téléphone de l'acheteur ? | **oui, uniquement assigné**, journalisé, et retiré après livraison. |
| D10 | Que fait-on des commandes existantes ? | `fulfillment = PICKUP`, `delivery_status = PENDING`, `delivery_fee = 0` : aucune donnée à reprendre. |

---

## 8. Annexe A — cas limites du calcul

| Cas | Comportement attendu |
|---|---|
| Ville non desservie | livraison masquée, seule l'option retrait reste ; message « nous ne livrons pas encore à {ville} ». |
| Panier sous le minimum de la zone | livraison refusée, message avec le montant manquant. |
| `freeAbove` atteint après coupon | frais = 0 (seuil sur sous-total remisé). |
| Deux boutiques, une seule livre | la boutique non livrante propose le retrait ; paiement et frais séparés. |
| Cotation 10 min avant commande, tarif changé entre-temps | le serveur recalcule ; si écart, la commande est refusée avec le nouveau montant proposé (jamais de débit silencieux). |
| Créneau expiré entre sélection et validation | refus explicite + proposition du créneau suivant. |
| COD au-dessus du plafond | moyens en ligne seulement, message clair. |
| Acheteur absent (échec) | `FAILED` + motif, `delivery_attempts += 1`, proposition de reprogrammation, stock **non** réintégré (la commande vit). |
| Annulation après `READY` | stock réintégré (logique existante), livreur prévenu si assigné. |
| Produit numérique seul | `DIGITAL`, aucune adresse, aucun frais. |
| Panier mixte numérique + physique | commande par boutique : la boutique numérique reste `DIGITAL`, la physique `SELLER_DELIVERY`. |

## 9. Annexe B — textes de notification (à valider)

- **En route** (acheteur) : « Votre commande {ref} de {boutique} est en route. Le livreur vous appelle à son arrivée. »
- **Code de remise** : « Votre code de livraison {ref} : {code}. Ne le donnez qu'au livreur, au moment de la remise. »
- **Échec** : « Nous n'avons pas pu vous livrer {ref}. Motif : {motif}. Vous pouvez choisir un nouveau créneau depuis votre compte. »
- **Prête à retirer** : (existant) + adresse et horaires de la boutique.
- **Vendeur, nouvelle livraison** : « Commande {ref} à livrer à {quartier}, {ville} — {montant} à encaisser. »

## 10. Annexe C — checklists

**Avant chaque déploiement**
- [ ] `npx tsc --noEmit` et `npx next build` verts
- [ ] migration déclarée dans `scripts/apply-pending-migrations.mjs` avec `probe` correct
- [ ] aucune colonne publique ajoutée aux réponses catalogue/vitrine
- [ ] test manuel des 3 parcours : retrait, livraison payée en ligne, livraison COD
- [ ] vérification qu'une boutique non configurée est inchangée

**Recette fonctionnelle (lot 3)**
- [ ] invité sans compte, hors zone → message, pas de commande
- [ ] connecté, adresse par défaut, zone à 1 000 FCFA → total = sous-total + 1 000
- [ ] seuil de gratuité atteint → frais 0
- [ ] deux boutiques livrantes → deux frais, un seul paiement par boutique
- [ ] coupon + livraison → remise sur produits seulement
- [ ] commande enregistrée : adresse, zone, frais, ETA présents en base

**Conformité**
- [ ] `/cgv` art. 4 à jour (frais et délais affichés)
- [ ] `/confidentialite` : adresse, géolocalisation, durée de conservation
- [ ] docs acheteur et vendeur à jour

## 11. Annexe D — ce que ce plan ne fait pas

- Pas de suivi GPS continu, pas d'optimisation de tournée.
- Pas d'escrow ni de remboursement automatique.
- Pas de gestion des retours produits au-delà du statut `RETURNED`.
- Pas de livraison POS (le comptoir garde `IN_STORE`/`PICKUP`).
- Pas de modification du calcul des prix produits ni des coupons.

---

## 12. Traçabilité de l'analyse

Fichiers lus pour établir cet état des lieux :

```
src/db/schema.ts                       (stores, products, customers, buyer_addresses, orders,
                                        order_items, order_payments, invoices, store_staff,
                                        notification_*, digital_entitlements)
src/app/actions/checkout.ts            (cotation, création, idempotence, pays, customers.total_spent)
src/app/actions/orders.ts              (statuts, encaissement hors ligne, notifications)
src/app/actions/export.ts              (colonnes exportées)
src/views/StorefrontView.tsx           (shippingCost, répartition par boutique, auto-remplissage adresse)
src/views/storefront/CartCheckoutView.tsx  (étape « shipping » = nom + téléphone ; récap totaux)
src/views/storefront/ProductDetailsView.tsx (délai produit)
src/views/OrdersView.tsx               (filtres, libellés, actions de statut)
src/views/BuyerView.tsx                (onglets, dont « Adresses » masqué)
src/views/DashboardView.tsx            (KPI = Σ orders.total)
src/components/buyer/OrderCard.tsx, accountUtils.tsx (badges de statut)
src/components/store/StoreProfileHeader.tsx (badges, dont « delivery »)
src/lib/notifications.ts, email.ts, push-templates.ts (canaux et événements)
src/lib/geo.ts, src/constants/countries.ts (garde-fou pays)
src/lib/store-payments.ts              (providers, dont cod)
src/app/(app)/*/loading.tsx, src/components/skeletons/* (squelettes, pour les nouveaux écrans)
scripts/apply-pending-migrations.mjs   (manifeste des migrations)
docs/emails.md, PLAN_EMAIL.md          (socle e-mail)
src/app/cgv/page.tsx, src/app/beopen/BeOpenClient.tsx, src/app/docs/utilisation/* (promesses publiées)
```
