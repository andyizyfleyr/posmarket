import { pgTable, uuid, text, timestamp, numeric, integer, bigint, boolean, jsonb, AnyPgColumn, index, uniqueIndex } from 'drizzle-orm/pg-core';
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
  /**
   * Quota propre à cet achat (null = celui du produit). Permet d'accorder
   * « 5 téléchargements de plus » au cas par cas, sans changer la règle de
   * tous les autres acheteurs du même fichier.
   */
  maxDownloads: integer('max_downloads'),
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
  active: boolean('active').default(true).notNull(),
  expiresAt: timestamp('expires_at'),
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
});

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
/* Portefeuille                                                              */
/* ========================================================================== */

/**
 * Compte de portefeuille.
 *
 * Le solde affiché (`balance`) n'est qu'un **cache** : la vérité est la somme
 * des écritures de `wallet_entries`. Un recalcul nocturne compare les deux et
 * alerte en cas d'écart — c'est le seul garde-fou qui attrape un bug d'argent.
 */
export const walletAccounts = pgTable('wallet_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** STORE | USER | PLATFORM */
  ownerType: text('owner_type').notNull(),
  ownerId: uuid('owner_id'),
  /** BALANCE | CREDIT | REVENUE */
  purpose: text('purpose').default('BALANCE').notNull(),
  currency: text('currency').default('XOF').notNull(),
  /** Cache du solde, en FCFA entiers. */
  balance: bigint('balance', { mode: 'number' }).default(0).notNull(),
  /** Seul le compte plateforme peut passer sous zéro (miroir de l'argent PSP). */
  allowNegative: boolean('allow_negative').default(false).notNull(),
  status: text('status').default('ACTIVE').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  /*
   * `COALESCE(owner_id, 0…)` et non `owner_id` seul : le compte plateforme n'a
   * pas de propriétaire, et Postgres considère deux NULL comme distincts.
   * Sans cette expression, deux comptes plateforme pourraient être créés et
   * fausser tous les totaux (voir `drizzle/0069_wallet.sql`).
   */
  uniqueIndex('wallet_accounts_owner_purpose_key').on(
    t.ownerType,
    sql`COALESCE(${t.ownerId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    t.purpose,
    t.currency,
  ),
]);

/**
 * Écriture du journal. **Immuable** : jamais d'UPDATE, jamais de DELETE.
 *
 * Deux lignes (au moins) partagent le même `transferId` : la somme des débits
 * égale la somme des crédits. `availableAt` porte la fenêtre de réclamation :
 * avant cette date, la somme n'est pas retirable.
 */
export const walletEntries = pgTable('wallet_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  transferId: uuid('transfer_id').notNull(),
  accountId: uuid('account_id').references(() => walletAccounts.id, { onDelete: 'restrict' }).notNull(),
  /** DEBIT | CREDIT */
  side: text('side').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  kind: text('kind').notNull(),
  /** ORDER | PAYMENT | PAYOUT | VOUCHER | REFUND | SUBSCRIPTION | MANUAL */
  sourceType: text('source_type').notNull(),
  sourceId: text('source_id').notNull(),
  /** Rejouer le même événement ne crédite qu'une fois. */
  idempotencyKey: text('idempotency_key').notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }),
  memo: text('memo'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { idempotency: { columns: [t.idempotencyKey, t.accountId], name: 'wallet_entries_idempotency_unique', unique: true } as const },
  { accountCreatedIdx: index('wallet_entries_account_created_idx').on(t.accountId, t.createdAt) },
  { sourceIdx: index('wallet_entries_source_idx').on(t.sourceType, t.sourceId) },
  { transferIdx: index('wallet_entries_transfer_idx').on(t.transferId) },
]);

/**
 * Avoir (bon d'achat). Une promesse, jamais de la monnaie : pas de retrait.
 *
 * `issuerType = 'PLATFORM'` : c'est PosMarket qui paie la marchandise au
 * vendeur. `issuerType = 'STORE'` : c'est le vendeur qui paie — l'avoir devient
 * une dette dans son relevé.
 */
export const vouchers = pgTable('vouchers', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  remaining: bigint('remaining', { mode: 'number' }).notNull(),
  currency: text('currency').default('XOF').notNull(),
  /** USER | PHONE | ANONYM */
  ownerType: text('owner_type').default('PHONE').notNull(),
  ownerId: text('owner_id'),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'set null' }),
  /** PLATFORM | STORE */
  issuerType: text('issuer_type').default('PLATFORM').notNull(),
  issuerId: uuid('issuer_id'),
  /** GOODWILL | REFUND | CAMPAIGN */
  source: text('source').default('GOODWILL').notNull(),
  reason: text('reason'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  /** ACTIVE | USED | EXPIRED | CANCELLED */
  status: text('status').default('ACTIVE').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { ownerIdx: index('vouchers_owner_idx').on(t.ownerType, t.ownerId, t.status) },
  { storeIdx: index('vouchers_store_idx').on(t.storeId, t.status) },
]);

/** Journal d'utilisation d'un avoir (traçabilité : quel avoir, quelle commande, combien). */
export const voucherUses = pgTable('voucher_uses', {
  id: uuid('id').primaryKey().defaultRandom(),
  voucherId: uuid('voucher_id').references(() => vouchers.id, { onDelete: 'cascade' }).notNull(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { voucherIdx: index('voucher_uses_voucher_idx').on(t.voucherId, t.createdAt) },
]);

/**
 * Dossier de remboursement.
 *
 * `channel = 'CREDIT'` : avoir immédiat, réglé en quelques secondes.
 * `channel = 'CASH'` : le vendeur rend l'argent depuis son propre compte de
 * paiement et saisit la référence — PosMarket ne paie rien, il garde la preuve.
 */
export const refundRequests = pgTable('refund_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }).notNull(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  buyerUserId: uuid('buyer_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  buyerPhone: text('buyer_phone'),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  currency: text('currency').default('XOF').notNull(),
  reason: text('reason').notNull(),
  /** CREDIT | CASH */
  channel: text('channel').notNull(),
  /** REQUESTED | ACCEPTED | REFUSED | REFUNDED | ESCALATED | CANCELLED */
  status: text('status').default('REQUESTED').notNull(),
  providerRef: text('provider_ref'),
  refundedAt: timestamp('refunded_at', { withTimezone: true }),
  voucherId: uuid('voucher_id').references(() => vouchers.id, { onDelete: 'set null' }),
  sellerNote: text('seller_note'),
  handledBy: uuid('handled_by'),
  escalatedAt: timestamp('escalated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { storeStatusIdx: index('refund_requests_store_status_idx').on(t.storeId, t.status, t.createdAt) },
  { orderIdx: index('refund_requests_order_idx').on(t.orderId) },
  {
    openIdx: index('refund_requests_open_idx')
      .on(t.status, t.createdAt)
      .where(sql`${t.status} IN ('REQUESTED', 'ACCEPTED', 'ESCALATED')`),
  },
  /* Un seul dossier ouvert par commande (deux onglets ouverts ≠ deux dossiers). */
  uniqueIndex('refund_requests_one_open_per_order_idx')
    .on(t.orderId)
    .where(sql`${t.status} IN ('REQUESTED', 'ACCEPTED', 'ESCALATED')`),
]);

/** Destination de reversement (numéro mobile money vérifié par code). */
export const walletDestinations = pgTable('wallet_destinations', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  /** MOMO | BANK */
  type: text('type').default('MOMO').notNull(),
  operator: text('operator'),
  number: text('number').notNull(),
  holderName: text('holder_name'),
  /** NULL = non vérifié : aucun reversement ne part vers un numéro non vérifié. */
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  isDefault: boolean('is_default').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { storeIdx: index('wallet_destinations_store_idx').on(t.storeId, t.isDefault) },
]);

/** Demande de reversement du solde vendeur (vague 3, désactivée par défaut). */
export const walletPayouts = pgTable('wallet_payouts', {
  id: uuid('id').primaryKey().defaultRandom(),
  storeId: uuid('store_id').references(() => stores.id, { onDelete: 'cascade' }).notNull(),
  accountId: uuid('account_id').references(() => walletAccounts.id, { onDelete: 'set null' }),
  destinationId: uuid('destination_id').references(() => walletDestinations.id, { onDelete: 'set null' }),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  fee: bigint('fee', { mode: 'number' }).default(0).notNull(),
  /** REQUESTED | APPROVED | SENT | FAILED | CANCELLED */
  status: text('status').default('REQUESTED').notNull(),
  provider: text('provider'),
  providerRef: text('provider_ref'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  requestedBy: uuid('requested_by'),
  approvedBy: uuid('approved_by'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  { storeIdx: index('wallet_payouts_store_idx').on(t.storeId, t.createdAt) },
  {
    openIdx: index('wallet_payouts_open_idx')
      .on(t.status, t.createdAt)
      .where(sql`${t.status} IN ('REQUESTED', 'APPROVED')`),
  },
]);
