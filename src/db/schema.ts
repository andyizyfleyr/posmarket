import { pgTable, uuid, text, timestamp, numeric, integer, bigint, boolean, jsonb, AnyPgColumn, index, uniqueIndex, primaryKey, date } from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

export const profiles = pgTable('profiles', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  fullName: text('full_name'),
  phone: text('phone'),
  companyName: text('company_name'),
  ninea: text('ninea'),
  avatarUrl: text('avatar_url'),
  isSuperAdmin: boolean('is_super_admin').default(false).notNull(),
  accountType: text('account_type').default('buyer'),
  emailVerified: timestamp('email_verified', { mode: 'date' }),
  subscriptionTier: text('subscription_tier'),
  subscriptionDuration: text('subscription_duration'),
  subscriptionStatus: text('subscription_status'),
  subscriptionStartDate: timestamp('subscription_start_date'),
  subscriptionEndDate: timestamp('subscription_end_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const verificationTokens = pgTable('verification_tokens', {
  identifier: text('identifier').notNull(),
  token: text('token').notNull(),
  expires: timestamp('expires', { mode: 'date' }).notNull(),
}, (t) => [{
  pk: { columns: [t.identifier, t.token], name: 'verification_tokens_pk' } as const,
}]);

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  type: text('type').notNull(),
  provider: text('provider').notNull(),
  providerAccountId: text('provider_account_id').notNull(),
  refreshToken: text('refresh_token'),
  accessToken: text('access_token'),
  expiresAt: integer('expires_at'),
  tokenType: text('token_type'),
  scope: text('scope'),
  idToken: text('id_token'),
  sessionState: text('session_state'),
}, (t) => [{
  providerIdx: { columns: [t.provider, t.providerAccountId], name: 'accounts_provider_provider_account_id_idx', unique: true } as const,
}]);

export const stores = pgTable('stores', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  email: text('email'),
  phone: text('phone'),
  address: text('address'),
  ninea: text('ninea'),
  description: text('description'),
  logo: text('logo'),
  theme: text('theme'),
  businessType: text('business_type').default('shopping').notNull(), // 'shopping' or 'food'
  status: text('status').default('APPROVED').notNull(),
  /** Date d'ouverture de la vitrine : base de la grâce Starter de 30 jours. */
  storefrontEnabledAt: timestamp('storefront_enabled_at', { withTimezone: true }).defaultNow(),
  views: integer('views').default(0).notNull(),
  // Part des vues apportée par le panneau admin : permet de « débooster »
  // sans jamais ramener le compteur sous la valeur réelle.
  boostedViews: integer('boosted_views').default(0).notNull(),
  settings: jsonb('settings').default({}),
  /**
   * Apparence de la vitrine choisie par le vendeur (couleur d'accent, gabarit
   * d'en-tête, cartes produit, blocs). Objet versionné, validé à l'écriture
   * par `normalizeAppearance` — voir `src/lib/storeAppearance.ts`.
   */
  appearance: jsonb('appearance').default({}).notNull(),
  /** Brouillon : ce que le vendeur prépare sans que les clients le voient. */
  appearanceDraft: jsonb('appearance_draft'),
  /** Sert de signature au cache client : un thème publié s'affiche aussitôt. */
  appearanceUpdatedAt: timestamp('appearance_updated_at', { withTimezone: true }),
  /** Publication programmée : le brouillon devient public à cette heure-là. */
  appearancePublishAt: timestamp('appearance_publish_at', { withTimezone: true }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  { userIdIdx: { columns: [t.userId], name: 'stores_user_id_idx' } as const },
  { storefrontEnabledAtIdx: { columns: [t.storefrontEnabledAt], name: 'stores_storefront_enabled_at_idx' } as const },
]);

export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Taxonomie produit globale, geree depuis /pam/categories.
 * `products.mainCategory` (texte) porte le nom d'une categorie parente et
 * `products.category` (texte) le nom d'une sous-categorie : le nom reste la
 * clef de rattachement pour rester compatible avec les produits existants.
 */
export const productCategories = pgTable('product_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  icon: text('icon'),
  parentId: uuid('parent_id').references((): AnyPgColumn => productCategories.id, { onDelete: 'set null' }),
  businessType: text('business_type').default('shopping').notNull(), // 'shopping' or 'food'
  position: integer('position').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  { parentIdx: { columns: [t.parentId], name: 'product_categories_parent_id_idx' } as const },
  { positionIdx: { columns: [t.position], name: 'product_categories_position_idx' } as const },
]);

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
  category: text('category'),
  name: text('name').notNull(),
  description: text('description'),
  price: numeric('price', { precision: 12, scale: 2 }).notNull(),
  originalPrice: numeric('original_price', { precision: 12, scale: 2 }),
  stock: integer('stock').default(0).notNull(),
  /** Seuil d'alerte stock bas propre au produit (sinon celui de la boutique). */
  lowStockThreshold: integer('low_stock_threshold'),
  /** Code-barres EAN/UPC/Code 128 — scannable au POS (douchette). */
  barcode: text('barcode'),
  image: text('image'),
  images: jsonb('images').default([]),
  unit: text('unit'),
  deliveryTime: text('delivery_time'),
  preparationTime: text('preparation_time'),
  isOnline: boolean('is_online').default(true).notNull(),
  views: integer('views').default(0).notNull(),
  boostedViews: integer('boosted_views').default(0).notNull(),
  wholesalePrice: numeric('wholesale_price', { precision: 12, scale: 2 }),
  wholesaleMinQty: integer('wholesale_min_qty'),
  wholesaleTiers: jsonb('wholesale_tiers').default([]),
  mainCategory: text('main_category'),
  businessType: text('business_type').default('shopping').notNull(), // 'shopping' | 'food' | 'digital'
  /**
   * Fichier du produit digital : clé R2 **privée** (le bucket public ne doit
   * jamais servir un fichier payant), plus les métadonnées affichées au client.
   */
  digitalFileKey: text('digital_file_key'),
  digitalFileName: text('digital_file_name'),
  digitalFileSize: bigint('digital_file_size', { mode: 'number' }),
  digitalFileType: text('digital_file_type'),
  /** Licence d'usage vendue avec le fichier (usage personnel, commercial…). */
  digitalLicense: text('digital_license'),
  /** Version du fichier : sert à annoncer une mise à jour aux acheteurs. */
  digitalVersion: text('digital_version'),
  /** Téléchargements autorisés par achat (null = illimité). */
  digitalMaxDownloads: integer('digital_max_downloads'),
  /**
   * Nature de l'offre numérique : 'file' | 'access' | 'booking' | 'event' |
   * 'preorder' | 'rental' | 'license' | 'community'. Les fiches antérieures
   * valent 'file' — c'est le comportement historique, inchangé.
   */
  digitalKind: text('digital_kind').default('file').notNull(),
  /** Verbe affiché sur la boutique : 'buy' | 'subscribe' | 'book'… (voir digital-cta.ts). */
  digitalCta: text('digital_cta').default('buy').notNull(),
  /** Prix plancher du « payer ce que je veux » (null = montant libre dès 0). */
  digitalMinPrice: numeric('digital_min_price', { precision: 12, scale: 2 }),
  /** Sortie d'une précommande ou d'une session (null = disponible tout de suite). */
  digitalReleaseAt: timestamp('digital_release_at', { withTimezone: true }),
  /** Part exigée à la précommande, en pourcentage du prix (null/0 = totalité). */
  digitalDepositPct: integer('digital_deposit_pct'),
  /** Places (session, communauté) ou sièges. Null = illimité. */
  digitalCapacity: integer('digital_capacity'),
  /** Lien de session ou d'invitation (webinaire, Discord, Notion…). */
  digitalJoinUrl: text('digital_join_url'),
  /** Contenu payant livré en liens : `{ label, url }[]`. Jamais public. */
  digitalLinks: jsonb('digital_links').default([]).notNull(),
  /** Questions posées à l'acheteur au moment de l'achat : `{ label, required }[]`. */
  digitalQuestions: jsonb('digital_questions').default([]).notNull(),
  /** Variantes de contenu : libellé, prix et fichier propres (jsonb). */
  digitalVariants: jsonb('digital_variants').default([]).notNull(),
  /** Nombre d'appareils sur lesquels une clé de licence peut être activée. */
  digitalMaxActivations: integer('digital_max_activations').default(1).notNull(),
  options: jsonb('options').default([]),
  variants: jsonb('variants').default([]),
  searchVector: text('search_vector').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/** Stockage relationnel des variantes (V2).
 *
 * `products.variants` (JSONB) reste la source de lecture pour le storefront,
 * mais chaque enregistrement produit synchronise ici une ligne par combinaison :
 * index SQL, contraintes et reporting sans devoir fouiller dans le JSON.
 */
export const productVariants = pgTable('product_variants', {
  // `id` = id de la variante telle que stockée dans `products.variants` (JSONB) :
  // c'est ce que porte `order_items.variant_id`. `text` et non `uuid` :
  // `newVariantId()` bascule sur un id non-uuid sans `crypto.randomUUID()`.
  // PK composite : deux produits peuvent porter le même id de variante.
  id: text('id').notNull(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name'),
  optionValues: jsonb('option_values').default({}),
  price: numeric('price', { precision: 12, scale: 2 }).default('0'),
  stock: integer('stock').default(0).notNull(),
  sku: text('sku'),
  image: text('image'),
  enabled: boolean('enabled').default(true).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [{
  pvPk: { columns: [t.productId, t.id], name: 'product_variants_pk' } as const,
}]);

/** Historique gelé de la matrice à chaque changement (V2).
 *
 * Permet de confronter une ancienne commande à la version de la matrice qui
 * existait au moment de la vente, sans dépendre du JSON vivant de `products`.
 */
export const productVariantSnapshots = pgTable('product_variant_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  options: jsonb('options').default([]),
  variants: jsonb('variants').default([]),
  reason: text('reason'),
  createdBy: text('created_by').default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [{
  pvsProductIdx: { columns: [t.productId], name: 'product_variant_snapshots_product_id_idx' } as const,
}]);

export const customers = pgTable('customers', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  totalSpent: numeric('total_spent', { precision: 12, scale: 2 }).default('0').notNull(),
  ordersCount: integer('orders_count').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  { storeCreatedIdx: { columns: [t.storeId, t.createdAt], name: 'customers_store_created_idx' } as const },
]);

export const buyerAddresses = pgTable('buyer_addresses', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  /**
   * Quartier / commune et point de repère (« derrière la station Total »).
   * Au Bénin, l'adresse postale ne suffit pas : c'est le repère qui permet au
   * livreur de trouver la porte.
   */
  district: text('district'),
  landmark: text('landmark'),
  isDefault: boolean('is_default').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Réglages de livraison d'une boutique.
 *
 * Une ligne par boutique, créée à la première ouverture de l'onglet Livraison.
 * Les valeurs par défaut sont volontairement **fermées** : la livraison
 * n'apparaît chez l'acheteur que si le vendeur l'a explicitement ouverte.
 */
export const storeDeliverySettings = pgTable('store_delivery_settings', {
  storeId: uuid('store_id').primaryKey().references(() => stores.id, { onDelete: 'cascade' }),
  pickupEnabled: boolean('pickup_enabled').default(true).notNull(),
  deliveryEnabled: boolean('delivery_enabled').default(false).notNull(),
  /** Réservé à la flotte de coursiers (V2) : une boutique peut s'y inscrire. */
  courierPoolEnabled: boolean('courier_pool_enabled').default(false).notNull(),
  /** Minutes de préparation ajoutées à chaque délai annoncé. */
  prepTimeMin: integer('prep_time_min').default(30).notNull(),
  /** Délai par défaut, si la zone n'en fixe pas. */
  etaMin: integer('eta_min'),
  etaMax: integer('eta_max'),
  /** Livraison offerte au-delà de ce sous-total remisé (null = jamais). */
  freeAbove: numeric('free_above', { precision: 12, scale: 2 }),
  codEnabled: boolean('cod_enabled').default(true).notNull(),
  /** Plafond du paiement à la livraison (FCFA) : au-delà, paiement en ligne. */
  codMax: numeric('cod_max', { precision: 12, scale: 2 }).default('100000').notNull(),
  /** Consignes affichées au livreur (« appeler à l'arrivée »…). */
  instructions: text('instructions'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Zone de livraison : une ville desservie et son tarif.
 *
 * Le quartier n'entre pas encore dans le calcul (il est saisi sur la commande
 * pour le livreur), mais la granularité est prévue : c'est la ville qui
 * détermine le prix, ce qui correspond à la pratique des vendeurs.
 */
export const deliveryZones = pgTable('delivery_zones', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  countryCode: text('country_code').default('BJ').notNull(),
  city: text('city').notNull(),
  fee: numeric('fee', { precision: 12, scale: 2 }).default('0').notNull(),
  /** Panier minimum pour livrer dans cette ville (null = pas de minimum). */
  minOrder: numeric('min_order', { precision: 12, scale: 2 }),
  etaMin: integer('eta_min'),
  etaMax: integer('eta_max'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { storeCityKey: uniqueIndex('delivery_zones_store_city_key').on(t.storeId, t.city) },
  { storeActiveIdx: index('delivery_zones_store_idx').on(t.storeId, t.isActive) },
]);

export const orders = pgTable('orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  buyerUserId: uuid('buyer_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  buyerEmail: text('buyer_email'),
  // Téléphone saisi au moment de la commande. Indispensable au suivi des
  // commandes invitées (push, WhatsApp, vérification du jeton push) : sans
  // cette colonne, la vérification par téléphone était silencieusement morte.
  buyerPhone: text('buyer_phone'),
  total: numeric('total', { precision: 12, scale: 2 }).notNull(),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0'),
  promoCode: text('promo_code'),
  paymentMethod: text('payment_method').notNull(),
  // Encaissement réel : 'PENDING' tant que le fournisseur n'a pas confirmé,
  // 'PAID' après vérification serveur, 'FAILED'/'CANCELLED' sinon.
  paymentStatus: text('payment_status').default('PENDING').notNull(),
  paymentReference: text('payment_reference'),
  paymentProvider: text('payment_provider'),
  status: text('status').default('PENDING').notNull(),
  type: text('type').default('IN_STORE').notNull(),
  date: timestamp('date').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  /**
   * Empreinte (SHA-256 salé) de l'adresse IP qui a passé la commande.
   *
   * Jamais l'IP en clair : on ne garde qu'un moyen de rapprochement. Sert à
   * reconnaître un acheteur invité qui revient depuis un autre appareil du
   * même réseau, quand le cookie d'appareil ne peut pas le faire.
   */
  buyerIpHash: text('buyer_ip_hash'),
  // Vrai = commande fabriquée par le panneau admin « Booster les statistiques » :
  // son stock n'a jamais été décrémenté, annulation/suppression ne doit donc
  // rien réintégrer (voir `updateOrderStatusAction` / `deleteOrderAction`).
  boosted: boolean('boosted').default(false).notNull(),

  /* --------------------------------------------------------------------- */
  /* Livraison — le statut commercial (`status`) reste séparé du suivi      */
  /* logistique (`deliveryStatus`) : filtres, exports et KPI existants      */
  /* continuent de fonctionner sans modification.                           */
  /* --------------------------------------------------------------------- */
  /** PICKUP | SELLER_DELIVERY | COURIER | DIGITAL */
  fulfillment: text('fulfillment').default('PICKUP').notNull(),
  /** Zone de tarif appliquée (traçabilité du prix payé). */
  deliveryZoneId: uuid('delivery_zone_id').references(() => deliveryZones.id, {
    onDelete: 'set null',
  }),
  /** Frais de livraison, inclus dans `total`. */
  deliveryFee: numeric('delivery_fee', { precision: 12, scale: 2 }).default('0').notNull(),
  /**
   * Adresse **figée** à la commande : destinataire, téléphone, ville,
   * quartier, complément, repère, consignes. Un changement d'adresse du client
   * plus tard ne réécrit pas l'historique.
   */
  deliveryAddress: jsonb('delivery_address'),
  deliveryEtaMin: integer('delivery_eta_min'),
  deliveryEtaMax: integer('delivery_eta_max'),
  /** PENDING | PREPARING | READY | ASSIGNED | PICKED_UP | IN_TRANSIT | DELIVERED | FAILED | RETURNED | CANCELLED */
  deliveryStatus: text('delivery_status').default('PENDING').notNull(),
  deliveryAttempts: integer('delivery_attempts').default(0).notNull(),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  /** Preuve de remise : code vérifié, réceptionnaire, photo éventuelle. */
  deliveryProof: jsonb('delivery_proof'),
  /**
   * Jeton du lien de suivi public `/suivi/<jeton>`. Opaque, non devinable, et
   * volontairement sans lien avec l'identifiant de commande : posséder l'URL
   * ne doit pas permettre de retrouver les autres commandes.
   */
  trackingToken: text('tracking_token'),
  /**
   * Livreur qui part avec le colis, saisi par le vendeur. Texte libre en V1
   * (le vendeur peut confier le colis à n'importe qui) : c'est ce que
   * l'acheteur voit sur sa page de suivi et ce qui reste en cas de litige.
   */
  deliveryCourierName: text('delivery_courier_name'),
  deliveryCourierPhone: text('delivery_courier_phone'),
}, (t) => [
  { storeDateIdx: { columns: [t.storeId, t.date], name: 'orders_store_date_idx' } as const },
  {
    deliveryQueueIdx: {
      columns: [t.deliveryStatus, t.date],
      name: 'orders_delivery_status_date_idx',
      where: sql`${t.fulfillment} IN ('SELLER_DELIVERY', 'COURIER')`,
    } as const,
  },
]);


/**
 * Chronologie d'une livraison.
 *
 * Chaque transition laisse une trace : qui (acheteur, vendeur, livreur,
 * système, admin), quand, avec quel motif et, si disponible, où. C'est la
 * pièce qu'on ouvre en cas de litige « je n'ai jamais reçu mon colis ».
 */
export const deliveryEvents = pgTable('delivery_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  status: text('status').notNull(),
  /** BUYER | SELLER | COURIER | SYSTEM | ADMIN */
  actorType: text('actor_type').default('SYSTEM').notNull(),
  actorId: uuid('actor_id'),
  note: text('note'),
  lat: numeric('lat', { precision: 9, scale: 6 }),
  lng: numeric('lng', { precision: 9, scale: 6 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { orderIdx: index('delivery_events_order_idx').on(t.orderId, t.createdAt) },
]);

/**
 * Droit de téléchargement d'un produit digital.
 *
 * Créé avec la commande, il porte le jeton opaque qui sert d'URL de
 * téléchargement. L'accès reste conditionné au paiement de la commande :
 * révoquer le droit ou annuler la commande ferme le lien immédiatement.
 */
export const digitalEntitlements = pgTable('digital_entitlements', {
  id: uuid('id').primaryKey().defaultRandom(),
  token: text('token').notNull().unique(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  downloadCount: integer('download_count').default(0).notNull(),
  lastDownloadAt: timestamp('last_download_at', { withTimezone: true }),
  /** Date au-delà de laquelle le lien ne sert plus (null = sans expiration). */
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  /** Accès coupé par le vendeur : la vente reste, le lien meurt. */
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  /** Preuve d'envoi de l'e-mail « vos fichiers sont prêts » (idempotence). */
  accessEmailSentAt: timestamp('access_email_sent_at', { withTimezone: true }),
  /** Relance « votre accès se termine » envoyée (une seule fois). */
  renewalRemindedAt: timestamp('renewal_reminded_at', { withTimezone: true }),
  /**
   * Quota propre à cet achat (null = celui du produit). Permet d'accorder
   * « 5 téléchargements de plus » au cas par cas, sans changer la règle de
   * tous les autres acheteurs du même fichier.
   */
  maxDownloads: integer('max_downloads'),
  /** Type d'offre acheté (recopié du produit au moment de la commande). */
  kind: text('kind').default('file').notNull(),
  /** 'pending' (précommande, clé manquante) → 'active' → 'expired' | 'revoked'. */
  status: text('status').default('active').notNull(),
  /** Fin de l'accès acheté — distincte de `expiresAt`, qui borne le lien. */
  accessUntil: timestamp('access_until', { withTimezone: true }),
  /** Formule achetée (durée) : `digital_plans.id`. */
  planId: uuid('plan_id'),
  /** Rendez-vous ou session réservés : `digital_bookings.id`. */
  bookingId: uuid('booking_id'),
  /** Clé de licence assignée (kind = 'license'). */
  licenseKey: text('license_key'),
  /** Nombre de sièges ouverts (communauté). */
  seats: integer('seats').default(1).notNull(),
  /**
   * Contexte choisi à l'achat (durée, créneau demandé, montant libre). Le
   * fulfilment le relit au paiement : la commande peut rester PENDING un
   * moment, la donnée ne doit pas dépendre du navigateur.
   */
  context: jsonb('context').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { orderProductIdx: { columns: [t.orderId, t.productId], name: 'digital_entitlements_order_product_key', unique: true } as const },
  { orderIdx: { columns: [t.orderId], name: 'digital_entitlements_order_idx' } as const },
]);

/**
 * Appareil reconnu comme acheteur, rattaché à une commande.
 *
 * Un invité n'a pas de compte : le seul lien durable entre lui et son achat,
 * c'est l'appareil qui a payé. Le cookie opaque `pm_visiteur` (180 jours) est
 * inscrit ici au moment de la commande, puis de nouveau à l'ouverture du lien
 * reçu par e-mail — c'est ce qui permet à la fiche produit de remplacer
 * « Acheter » par « Télécharger » au retour de l'acheteur.
 *
 * Plusieurs appareils peuvent être liés à une même commande (téléphone + ordi),
 * et une commande n'appartient jamais à un seul appareil.
 */
export const digitalBuyerDevices = pgTable('digital_buyer_devices', {
  visitorId: text('visitor_id').notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { visitorOrderIdx: { columns: [t.visitorId, t.orderId], name: 'digital_buyer_devices_visitor_order_key', unique: true } as const },
  { orderIdx: { columns: [t.orderId], name: 'digital_buyer_devices_order_idx' } as const },
]);

export const orderItems = pgTable('order_items', {  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  total: numeric('total', { precision: 12, scale: 2 }).notNull(),
  // Instantané de la ligne au moment de la commande : `products.variants` est un
  // JSONB living, on fige donc l'identité de la variante achetée.
  variantId: text('variant_id'),
  variantLabel: text('variant_label'),
  variantSku: text('variant_sku'),
  variantOptionValues: jsonb('variant_option_values').default({}),
  productName: text('product_name'),
  productUnit: text('product_unit'),
  productImage: text('product_image'),
}, (t) => [
  { orderIdx: { columns: [t.orderId], name: 'order_items_order_id_idx' } as const },
  { variantIdx: { columns: [t.variantId], name: 'order_items_variant_id_idx' } as const },
  { productIdx: { columns: [t.productId], name: 'order_items_product_id_idx' } as const },
]);

/** Moyens de paiement activés par une boutique (configuration publique). */
export const storePaymentMethods = pgTable('store_payment_methods', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** 'cod' | 'kkiapay' | 'fedapay' | 'feexpay' | 'saspay' | 'ussd' */
  provider: text('provider').notNull(),
  enabled: boolean('enabled').default(false).notNull(),
  config: jsonb('config').default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  uniqueIndex('store_payment_methods_store_provider_unique').on(t.storeId, t.provider),
  index('store_payment_methods_store_enabled_idx').on(t.storeId).where(sql`${t.enabled} = true`),
]);

/**
 * Secrets d'encaissement chiffrés (AES-256-GCM). Le payload n'est jamais
 * renvoyé au client : il est déchiffré uniquement pour appeler le fournisseur.
 */
export const storePaymentCredentials = pgTable('store_payment_credentials', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  provider: text('provider').notNull(),
  payload: text('payload').notNull(),
  keyHint: text('key_hint'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  uniqueIndex('store_payment_credentials_store_provider_unique').on(t.storeId, t.provider),
]);

/** Suivi d'encaissement d'une commande (un paiement par commande). */
export const orderPayments = pgTable('order_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  provider: text('provider').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  currency: text('currency').default('XOF').notNull(),
  /** 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED' */
  status: text('status').default('PENDING').notNull(),
  token: text('token').notNull(),
  reference: text('reference'),
  checkoutUrl: text('checkout_url'),
  providerCheckoutId: text('provider_checkout_id'),
  failureReason: text('failure_reason'),
  paidAt: timestamp('paid_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  uniqueIndex('order_payments_order_unique').on(t.orderId),
  uniqueIndex('order_payments_token_unique').on(t.token),
  uniqueIndex('order_payments_provider_checkout_unique').on(t.providerCheckoutId).where(sql`${t.providerCheckoutId} IS NOT NULL`),
  index('order_payments_pending_idx').on(t.provider, t.updatedAt).where(sql`${t.status} = 'PENDING'`),
]);

export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  invoiceNumber: text('invoice_number').notNull(),
  customerName: text('customer_name'),
  customerEmail: text('customer_email'),
  customerAddress: text('customer_address'),
  subtotal: numeric('subtotal', { precision: 12, scale: 2 }),
  total: numeric('total', { precision: 12, scale: 2 }).notNull(),
  status: text('status').default('DRAFT').notNull(),
  notes: text('notes'),
  date: timestamp('date').defaultNow(),
  dueDate: timestamp('due_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoiceItems = pgTable('invoice_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }).notNull(),
  description: text('description'),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  total: numeric('total', { precision: 12, scale: 2 }).notNull(),
});

/**
 * Clés d'idempotence des soumissions de commande.
 *
 * Le client génère une clé par tentative de paiement et la transmet à
 * l'action serveur, qui la réserve avant de créer les commandes : un rejeu
 * (double clic, retry réseau) retrouve les références existantes au lieu de
 * dupliquer la commande.
 */
export const checkoutIdempotency = pgTable('checkout_idempotency', {
  key: text('key').primaryKey(),
  /** NULL tant que la tentative est en cours. */
  orderIds: jsonb('order_ids'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').notNull(),
  discountPct: numeric('discount_pct', { precision: 5, scale: 2 }).default('0').notNull(),
  /**
   * Remise en FCFA (parrainage, geste commercial). S'ajoute au pourcentage :
   * 0 conserve exactement le comportement historique des coupons.
   */
  discountAmount: bigint('discount_amount', { mode: 'number' }).default(0).notNull(),
  active: boolean('active').default(true).notNull(),
  expiresAt: timestamp('expires_at'),
  /*
   * Coupon nominatif : lié à un client, éventuellement à usage unique.
   * `ownerPhone` vide = coupon public créé par le vendeur (comportement
   * historique inchangé).
   */
  ownerPhone: text('owner_phone'),
  ownerUserId: uuid('owner_user_id'),
  singleUse: boolean('single_use').default(false).notNull(),
  usedCount: integer('used_count').default(0).notNull(),
  maxUses: integer('max_uses').default(0).notNull(),
  minOrder: bigint('min_order', { mode: 'number' }).default(0).notNull(),
  /** Système émetteur (referral | reviews | vip | reactivation). */
  system: text('system'),
  label: text('label'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const productReviews = pgTable('product_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'set null' }),
  authorName: text('author_name').default('Anonyme').notNull(),
  // Photo de l'auteur (avis générés par le boost, ou profil plus tard).
  authorAvatar: text('author_avatar'),
  rating: integer('rating').notNull(),
  comment: text('comment'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  // Vrai = avis fabriqué par le panneau admin « Booster les statistiques ».
  boosted: boolean('boosted').default(false).notNull(),
  // Réponse du vendeur à l'avis (optionnelle, affichée sous le commentaire).
  sellerReply: text('seller_reply'),
});

/**
 * Pool d'auteurs fictifs (nom + photo) injecté par
 * `scripts/seed-review-authors.mjs` et consommé par `boostStoreReviewsAction`.
 * `id` reprend l'`id` du JSON source pour rendre le seed rejouable.
 */
export const reviewAuthors = pgTable('review_authors', {
  id: integer('id').primaryKey(),
  fullName: text('full_name').notNull(),
  gender: text('gender'),
  avatarUrl: text('avatar_url').notNull(),
});

/**
 * Journal d'audit du panneau « Booster les statistiques ».
 *
 * Chaque application (vues, commandes, avis, déboost) écrit une ligne : elle
 * sert à la fois d'historique consultable et de quota journalier (cf.
 * `boostQuotaLeftAction`).
 */
export const boostLogs = pgTable('boost_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** 'views' | 'orders' | 'reviews' | 'unboost' */
  action: text('action').notNull(),
  /** Quantité appliquée (vues, commandes ou avis) — 0 pour un déboost. */
  amount: integer('amount').default(0).notNull(),
  detail: jsonb('detail').default({}),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  // Vrai = journalisé mais annulé par un « Débooster » : conservé pour l'audit
  // mais exclu du calcul du quota 24 h (`boostQuotaLeft`).
  voided: boolean('voided').default(false).notNull(),
}, (t) => [
  { storeIdx: { columns: [t.storeId, t.createdAt], name: 'boost_logs_store_created_idx' } as const },
]);

/**
 * Vues programmées : un boost de vues peut être étalé sur une période au lieu
 * d'être crédité d'un coup. L'échéancier est appliqué à chaque ouverture du
 * panneau admin (`applyDueViewBoosts`) — il n'y a pas de cron.
 */
export const boostSchedules = pgTable('boost_schedules', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** 'store' = boutique, 'products' = réparti sur tous les produits, 'product' = un produit. */
  scope: text('scope').default('store').notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  total: integer('total').default(0).notNull(),
  applied: integer('applied').default(0).notNull(),
  startDate: timestamp('start_date').defaultNow().notNull(),
  endDate: timestamp('end_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  { storeIdx: { columns: [t.storeId], name: 'boost_schedules_store_idx' } as const },
]);


export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey().notNull(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionPayments = pgTable('subscription_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  tier: text('tier').notNull(),
  duration: text('duration').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').default('XOF').notNull(),
  transactionId: text('transaction_id').unique(),
  reference: text('reference'),
  status: text('status').default('PENDING').notNull(),
  // Identifiants propres au checkout hébergé SasPay, jamais fournis par le client.
  provider: text('provider'),
  saspayCheckoutId: text('saspay_checkout_id'),
  saspayPaymentId: text('saspay_payment_id'),
  saspayChargedAmount: numeric('saspay_charged_amount', { precision: 15, scale: 2 }),
  saspayNetAmount: numeric('saspay_net_amount', { precision: 15, scale: 2 }),
  saspayFeeChargeMode: text('saspay_fee_charge_mode'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  uniqueIndex('subscription_payments_saspay_checkout_unique').on(t.saspayCheckoutId).where(sql`${t.saspayCheckoutId} IS NOT NULL`),
  uniqueIndex('subscription_payments_saspay_payment_unique').on(t.saspayPaymentId).where(sql`${t.saspayPaymentId} IS NOT NULL`),
  index('subscription_payments_saspay_pending_idx').on(t.updatedAt).where(sql`${t.provider} = 'saspay' AND ${t.status} = 'PENDING'`),
]);

export const notificationPreferences = pgTable('notification_preferences', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }),
  phone: text('phone').notNull().default(''),
  email: text('email'),
  eventType: text('event_type').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  channel: text('channel').default('whatsapp').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pushTokens = pgTable('push_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  token: text('token').notNull().unique(),
  platform: text('platform').default('android').notNull(),
  deviceName: text('device_name'),
  enabled: boolean('enabled').default(true).notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  { userIdx: { columns: [t.userId], name: 'push_tokens_user_idx' } as const },
]);

export const guestPushTokens = pgTable('guest_push_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  email: text('email'),
  phone: text('phone'),
  token: text('token').notNull().unique(),
  platform: text('platform').default('android').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').default(sql`now() + interval '30 days'`).notNull(),
}, (t) => [
  { orderIdx: { columns: [t.orderId], name: 'guest_push_tokens_order_idx' } as const },
  { emailIdx: { columns: [t.email], name: 'guest_push_tokens_email_idx' } as const },
  { phoneIdx: { columns: [t.phone], name: 'guest_push_tokens_phone_idx' } as const },
]);

export const notificationOutbox = pgTable('notification_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipientUserId: uuid('recipient_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  recipientPhone: text('recipient_phone').notNull(),
  recipientEmail: text('recipient_email'),
  eventType: text('event_type').notNull(),
  title: text('title'),
  body: text('body').notNull(),
  provider: text('provider').default('whatsapp').notNull(),
  status: text('status').default('PENDING').notNull(), // PENDING | SENT | FAILED | SKIPPED | SCHEDULED
  messageId: text('message_id'),
  templateName: text('template_name'),
  params: jsonb('params').default({}),
  attempts: integer('attempts').default(0).notNull(),
  error: text('error'),
  scheduledAt: timestamp('scheduled_at'),
  sentAt: timestamp('sent_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  /**
   * Clé d'idempotence d'un envoi (événement + destinataire + objet daté).
   * Unique quand elle existe : la base refuse un second envoi du même message,
   * même si un job repasse demain. C'est ce qui empêchait les rappels
   * d'abonnement de partir chaque jour pendant des semaines.
   */
  dedupeKey: text('dedupe_key'),
}, (t) => ({
  dedupeKeyIdx: {
    columns: [t.dedupeKey],
    name: 'notification_outbox_dedupe_key_key',
    unique: true,
  },
}));

export const adminUsers = pgTable('admin_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  isRoot: boolean('is_root').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Historique des apparences publiées (10 dernières conservées par boutique).
 * Le document principal reste léger : une version est une copie du jsonb.
 */
export const storeAppearanceVersions = pgTable('store_appearance_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  appearance: jsonb('appearance').notNull(),
  label: text('label'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { storeIdx: { columns: [t.storeId, t.createdAt], name: 'store_appearance_versions_store_idx' } as const },
]);

export const storeStaff = pgTable('store_staff', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => profiles.id, { onDelete: 'cascade' }).notNull(),
  role: text('role').default('SELLER').notNull(),
  permissions: jsonb('permissions').default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const storeStats = pgTable('store_stats', {
  storeId: uuid('store_id').primaryKey().references(() => stores.id, { onDelete: 'cascade' }),
  averageRating: numeric('average_rating', { precision: 3, scale: 2 }).default('0').notNull(),
  totalReviews: integer('total_reviews').default(0).notNull(),
});

export const productStats = pgTable('product_stats', {
  productId: uuid('product_id').primaryKey().references(() => products.id, { onDelete: 'cascade' }),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  totalSales: integer('total_sales').default(0).notNull(),
  reviewCount: integer('review_count').default(0).notNull(),
  averageRating: numeric('average_rating', { precision: 3, scale: 2 }).default('0').notNull(),
});

// Relations
export const storesRelations = relations(stores, ({ one, many }) => ({
  owner: one(profiles, { fields: [stores.userId], references: [profiles.id] }),
  products: many(products),
  categories: many(categories),
  customers: many(customers),
  orders: many(orders),
  invoices: many(invoices),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  store: one(stores, { fields: [products.storeId], references: [stores.id] }),
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  orderItems: many(orderItems),
  stats: one(productStats, { fields: [products.id], references: [productStats.productId] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  store: one(stores, { fields: [orders.storeId], references: [stores.id] }),
  customer: one(customers, { fields: [orders.customerId], references: [customers.id] }),
  items: many(orderItems),
  invoices: many(invoices),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
}));

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  store: one(stores, { fields: [invoices.storeId], references: [stores.id] }),
  customer: one(customers, { fields: [invoices.customerId], references: [customers.id] }),
  items: many(invoiceItems),
}));

export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, { fields: [invoiceItems.invoiceId], references: [invoices.id] }),
}));

export const couponsRelations = relations(coupons, ({ one }) => ({
  store: one(stores, { fields: [coupons.storeId], references: [stores.id] }),
}));

export const productReviewsRelations = relations(productReviews, ({ one }) => ({
  store: one(stores, { fields: [productReviews.storeId], references: [stores.id] }),
  product: one(products, { fields: [productReviews.productId], references: [products.id] }),
}));

export const storeStaffRelations = relations(storeStaff, ({ one }) => ({
  store: one(stores, { fields: [storeStaff.storeId], references: [stores.id] }),
  user: one(profiles, { fields: [storeStaff.userId], references: [profiles.id] }),
}));

/**
 * Compteurs de limitation de débit partagés entre les instances.
 *
 * Le limiteur en mémoire (`src/lib/rate-limit.ts`) est rapide mais
 * undergraduel : sur Vercel chaque instance a sa propre mémoire, un
 * attaquant change d'instance pour repartir à zéro. Cette table sert aux
 * quotas stricts (connexion, encaissement, administration) : le compteur
 * survit au redéploiement et est partagé par toutes les instances.
 */
export const apiRateLimits = pgTable(
  'api_rate_limits',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull().default(0),
    resetAt: timestamp('reset_at', { mode: 'date' }).notNull(),
    updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('api_rate_limits_reset_at_idx').on(t.resetAt)],
);

export const storeStatsRelations = relations(storeStats, ({ one }) => ({
  store: one(stores, { fields: [storeStats.storeId], references: [stores.id] }),
}));
export const profilesRelations = relations(profiles, ({ many }) => ({
  stores: many(stores),
}));

export const categoriesRelations = relations(categories, ({ one }) => ({
  store: one(stores, { fields: [categories.storeId], references: [stores.id] }),
}));

export const productCategoriesRelations = relations(productCategories, ({ one, many }) => ({
  parent: one(productCategories, {
    fields: [productCategories.parentId],
    references: [productCategories.id],
    relationName: 'productCategoryChildren',
  }),
  children: many(productCategories, { relationName: 'productCategoryChildren' }),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  store: one(stores, { fields: [customers.storeId], references: [stores.id] }),
  orders: many(orders),
}));

export const buyerAddressesRelations = relations(buyerAddresses, ({ one }) => ({
  user: one(profiles, { fields: [buyerAddresses.userId], references: [profiles.id] }),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({ one }) => ({
  user: one(profiles, { fields: [notificationPreferences.userId], references: [profiles.id] }),
}));

export const notificationOutboxRelations = relations(notificationOutbox, ({ one }) => ({
  recipient: one(profiles, { fields: [notificationOutbox.recipientUserId], references: [profiles.id] }),
}));

/* ========================================================================== */
/* Marketing vendeur (dix systèmes activables)                               */
/* ========================================================================== */

/**
 * Réglages d'un système marketing pour une boutique.
 *
 * Un interrupteur (`enabled`) et une configuration libre (`config`) : ajouter
 * un système ne demande aucune migration, seulement une ligne de plus.
 */
export const storeMarketing = pgTable('store_marketing', {
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** referral | share | tiers | flash | bundle | offer | reactivation | reviews | vip | subscription */
  system: text('system').notNull(),
  enabled: boolean('enabled').default(false).notNull(),
  config: jsonb('config').default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.storeId, t.system] })]);

/** Journal des événements marketing : sert aux compteurs et aux plafonds d'envoi. */
export const marketingEvents = pgTable('marketing_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  system: text('system').notNull(),
  /** visit | order | message | invite | reward | scan | offer | subscribe */
  kind: text('kind').notNull(),
  channel: text('channel'),
  ref: text('ref'),
  amount: bigint('amount', { mode: 'number' }).default(0).notNull(),
  orderId: uuid('order_id'),
  recipient: text('recipient'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('marketing_events_store_idx').on(t.storeId, t.system, t.createdAt),
  index('marketing_events_recipient_idx').on(t.recipient, t.createdAt),
]);

/** Lien partageable tracé : QR, statut WhatsApp, flyer, lien simple. */
export const marketingLinks = pgTable('marketing_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').notNull().unique(),
  channel: text('channel').default('lien').notNull(),
  label: text('label'),
  visits: integer('visits').default(0).notNull(),
  orders: integer('orders').default(0).notNull(),
  revenue: bigint('revenue', { mode: 'number' }).default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastVisitAt: timestamp('last_visit_at', { withTimezone: true }),
}, (t) => [index('marketing_links_store_idx').on(t.storeId, t.createdAt)]);

/** Code de parrainage d'un client (un par client et par boutique). */
export const referralCodes = pgTable('referral_codes', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').notNull().unique(),
  ownerPhone: text('owner_phone'),
  ownerUserId: uuid('owner_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  ownerName: text('owner_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('referral_codes_owner_idx').on(t.storeId, t.ownerPhone)]);

/** Un filleul parrainé, et la remise qui en découle (émise en coupon, jamais en argent). */
export const referrals = pgTable('referrals', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  code: text('code').notNull(),
  referrerPhone: text('referrer_phone'),
  referrerUserId: uuid('referrer_user_id'),
  refereePhone: text('referee_phone'),
  refereeUserId: uuid('referee_user_id'),
  refereeEmail: text('referee_email'),
  /** PENDING | QUALIFIED | REWARDED */
  status: text('status').default('PENDING').notNull(),
  firstOrderId: uuid('first_order_id'),
  rewardReferrer: bigint('reward_referrer', { mode: 'number' }).default(0).notNull(),
  rewardReferee: bigint('reward_referee', { mode: 'number' }).default(0).notNull(),
  referrerCoupon: text('referrer_coupon'),
  refereeCoupon: text('referee_coupon'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  qualifiedAt: timestamp('qualified_at', { withTimezone: true }),
}, (t) => [
  index('referrals_store_status_idx').on(t.storeId, t.status, t.createdAt),
  uniqueIndex('referrals_referee_once_idx')
    .on(t.storeId, t.refereePhone)
    .where(sql`${t.refereePhone} IS NOT NULL`),
]);

/**
 * Panier abandonné mémorisé, pour que la relance 24 h / 72 h existe vraiment.
 *
 * Une ligne par couple (boutique, téléphone) : le client qui revient mettre des
 * articles à jour sa ligne au lieu d'en créer une deuxième, et la commande
 * payée la referme (`CONVERTED`). Aucun montant n'est calculé ici : le total
 * n'est qu'un repère pour le message.
 */
export const marketingCartTraps = pgTable('marketing_cart_traps', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  name: text('name'),
  items: jsonb('items').default([]).notNull(),
  itemCount: integer('item_count').default(0).notNull(),
  total: bigint('total', { mode: 'number' }).default(0).notNull(),
  /** OPEN | CONVERTED | STOPPED */
  status: text('status').default('OPEN').notNull(),
  reminded24hAt: timestamp('reminded_24h_at', { withTimezone: true }),
  reminded72hAt: timestamp('reminded_72h_at', { withTimezone: true }),
  couponCode: text('coupon_code'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('marketing_cart_traps_store_phone_key').on(t.storeId, t.phone),
  index('marketing_cart_traps_open_idx').on(t.storeId, t.status, t.updatedAt),
]);

/**
 * Droit de retrait : un client qui refuse les messages marketing n'en reçoit
 * plus aucun, chez aucun vendeur. Le jeton alimente le lien public de
 * désinscription (pas de connexion, pas de compte).
 */
export const marketingOptouts = pgTable('marketing_optouts', {
  id: uuid('id').primaryKey().defaultRandom(),
  token: text('token').notNull().unique(),
  phone: text('phone'),
  email: text('email'),
  /** Système concerné, ou 'all' pour un retrait global. */
  system: text('system').default('all').notNull(),
  /** false = lien préparé, pas encore confirmé : les envois continuent. */
  active: boolean('active').default(true).notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('marketing_optouts_phone_idx').on(t.phone),
  index('marketing_optouts_email_idx').on(t.email),
]);

/** Vente flash : une fenêtre horaire, une remise, un stock d'articles. */
export const flashSales = pgTable('flash_sales', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  title: text('title').notNull(),
  discountPct: numeric('discount_pct', { precision: 5, scale: 2 }).notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  /** 0 = pas de plafond d'articles. */
  maxItems: integer('max_items').default(0).notNull(),
  /** SCHEDULED | RUNNING | ENDED | CANCELLED */
  status: text('status').default('SCHEDULED').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('flash_sales_store_idx').on(t.storeId, t.startsAt),
  index('flash_sales_running_idx').on(t.status, t.startsAt, t.endsAt),
]);

export const flashSaleProducts = pgTable('flash_sale_products', {
  id: uuid('id').primaryKey().defaultRandom(),
  flashId: uuid('flash_id').references(() => flashSales.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
}, (t) => [uniqueIndex('flash_sale_products_pair_idx').on(t.flashId, t.productId)]);

/** Pack : plusieurs articles pour un prix unique. */
export const bundles = pgTable('bundles', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  price: bigint('price', { mode: 'number' }).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('bundles_store_idx').on(t.storeId, t.active)]);

export const bundleItems = pgTable('bundle_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  bundleId: uuid('bundle_id').references(() => bundles.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  quantity: integer('quantity').default(1).notNull(),
}, (t) => [uniqueIndex('bundle_items_pair_idx').on(t.bundleId, t.productId)]);

/** « Offre à faire » : proposition du client, réponse du vendeur. */
export const productOffers = pgTable('product_offers', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  buyerPhone: text('buyer_phone').notNull(),
  buyerUserId: uuid('buyer_user_id'),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  counterAmount: bigint('counter_amount', { mode: 'number' }),
  /** PENDING | ACCEPTED | COUNTERED | REFUSED | EXPIRED | USED */
  status: text('status').default('PENDING').notNull(),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  /** Commande qui a consommé le prix convenu : une offre ne sert qu'une fois. */
  usedOrderId: uuid('used_order_id'),
}, (t) => [
  index('product_offers_store_status_idx').on(t.storeId, t.status, t.createdAt),
  index('product_offers_token_idx').on(t.token),
]);

/** Abonnement produit : le client rachète à intervalle régulier, avec une remise. */
export const productSubscriptions = pgTable('product_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  buyerPhone: text('buyer_phone').notNull(),
  buyerUserId: uuid('buyer_user_id'),
  buyerName: text('buyer_name'),
  quantity: integer('quantity').default(1).notNull(),
  intervalDays: integer('interval_days').default(30).notNull(),
  discountPct: numeric('discount_pct', { precision: 5, scale: 2 }).default('5').notNull(),
  nextDate: date('next_date').notNull(),
  /** ACTIVE | PAUSED | CANCELLED */
  status: text('status').default('ACTIVE').notNull(),
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('product_subscriptions_store_idx').on(t.storeId, t.status, t.nextDate)]);

/* ────────────────────────────────────────────────────────────────────────── *
 * Produits numériques V2 — au-delà du simple fichier
 *
 * Un produit `digital` ne vend plus forcément un fichier : il peut vendre un
 * accès à durée, un rendez-vous, une place de session, une précommande, une
 * location, une clé de licence ou une invitation. Le droit (`digital_
 * entitlements`) reste l'objet central : une commande payée = un droit, quel
 * que soit le type.
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Fichiers livrés par un produit (un ou plusieurs).
 *
 * Remplace la colonne unique `products.digital_file_key` : un pack de trois
 * PDF, un ZIP + ses sources, une version imprimable et une version écran
 * deviennent possibles. Les clés R2 restent privées.
 */
export const digitalAssets = pgTable('digital_assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  position: integer('position').default(0).notNull(),
  r2Key: text('r2_key').notNull(),
  fileName: text('file_name').notNull(),
  fileSize: bigint('file_size', { mode: 'number' }),
  fileType: text('file_type'),
  /** Étiquette libre : « Version imprimable », « Sources », « Partie 1 »… */
  label: text('label'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('digital_assets_product_idx').on(t.productId, t.position)]);

/**
 * Formule de durée vendue pour un accès ou une location.
 *
 * `priceOverride` null = le prix du produit. Le serveur recalcule toujours le
 * prix depuis cette table : le montant envoyé par le navigateur n'est jamais
 * cru sur parole.
 */
export const digitalPlans = pgTable('digital_plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  label: text('label').notNull(),
  durationDays: integer('duration_days').notNull(),
  priceOverride: numeric('price_override', { precision: 12, scale: 2 }),
  maxDownloads: integer('max_downloads'),
  seats: integer('seats').default(1).notNull(),
  position: integer('position').default(0).notNull(),
  active: boolean('active').default(true).notNull(),
  /** Abonnement : la période se repaie d'avance, sans prélèvement automatique. */
  recurring: boolean('recurring').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('digital_plans_product_idx').on(t.productId, t.position)]);

/**
 * Disponibilités hebdomadaires du vendeur pour les rendez-vous.
 *
 * Une ligne = « mardi, de 9 h à 12 h, créneaux de 30 min, deux personnes à la
 * fois ». Les créneaux proposés à l'acheteur sont calculés à la volée, jamais
 * stockés : une disponibilité change sans laisser de créneaux orphelins.
 */
export const digitalAvailability = pgTable('digital_availability', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** 0 = dimanche … 6 = samedi (comme Date.getDay()). */
  weekday: integer('weekday').notNull(),
  /** « 09:00 » — heure locale de la boutique. */
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  slotMinutes: integer('slot_minutes').default(30).notNull(),
  capacity: integer('capacity').default(1).notNull(),
  active: boolean('active').default(true).notNull(),
}, (t) => [index('digital_availability_product_idx').on(t.productId, t.weekday)]);

/** Rendez-vous (booking) ou place de session (event) réservés par un acheteur. */
export const digitalBookings = pgTable('digital_bookings', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  entitlementId: uuid('entitlement_id'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  seats: integer('seats').default(1).notNull(),
  buyerName: text('buyer_name'),
  buyerPhone: text('buyer_phone'),
  buyerEmail: text('buyer_email'),
  /** held (panier ouvert) | confirmed | cancelled | no_show | done */
  status: text('status').default('held').notNull(),
  joinUrl: text('join_url'),
  reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('digital_bookings_slot_idx').on(t.productId, t.startsAt),
  index('digital_bookings_order_idx').on(t.orderId),
]);

/**
 * Stock de clés de licence d'un produit.
 *
 * Tirées au paiement (`FOR UPDATE SKIP LOCKED`) : deux acheteurs simultanés ne
 * peuvent pas recevoir la même clé. Stock vide = commande marquée « clé en
 * attente », jamais un paiement encaissé sans livraison.
 */
export const digitalLicenseKeys = pgTable('digital_license_keys', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  key: text('key').notNull().unique(),
  /** available | assigned | revoked */
  status: text('status').default('available').notNull(),
  entitlementId: uuid('entitlement_id'),
  activations: integer('activations').default(0).notNull(),
  maxActivations: integer('max_activations').default(1).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  assignedAt: timestamp('assigned_at', { withTimezone: true }),
}, (t) => [index('digital_license_keys_pool_idx').on(t.productId, t.status)]);

/**
 * Poste activé par une clé de licence. Une ligne = un appareil (`fingerprint`
 * fourni par le logiciel du vendeur). La contrainte d'unicité rend l'appel
 * idempotent : réactiver le même poste ne consomme pas de place.
 */
export const digitalActivations = pgTable('digital_activations', {
  id: uuid('id').primaryKey().defaultRandom(),
  keyId: uuid('key_id').references(() => digitalLicenseKeys.id, { onDelete: 'cascade' }).notNull(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  entitlementId: uuid('entitlement_id'),
  fingerprint: text('fingerprint').notNull(),
  label: text('label'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex('digital_activations_key_fingerprint_idx').on(t.keyId, t.fingerprint)]);

/** Invitation à une communauté (Discord, WhatsApp, Notion…) liée à un achat. */
export const digitalMemberships = pgTable('digital_memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  entitlementId: uuid('entitlement_id'),
  email: text('email'),
  phone: text('phone'),
  /** invited | active | removed */
  status: text('status').default('invited').notNull(),
  inviteUrl: text('invite_url'),
  invitedAt: timestamp('invited_at', { withTimezone: true }).defaultNow(),
  joinedAt: timestamp('joined_at', { withTimezone: true }),
  removedAt: timestamp('removed_at', { withTimezone: true }),
}, (t) => [index('digital_memberships_product_idx').on(t.productId, t.status)]);
