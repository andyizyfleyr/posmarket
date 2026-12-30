import type { SocialLinks } from '@/lib/social-links';
import type { StoreAppearance } from '@/lib/storeAppearance';

export interface Review {
  id: string;
  author: string;
  /** Photo de l'auteur (R2) ; absent pour un avis anonyme. */
  avatarUrl?: string | null;
  rating: number;
  comment: string;
  date: string;
  productId?: string;
  /** Réponse du vendeur à l'avis (optionnelle), affichée sous le commentaire. */
  sellerReply?: string | null;
}

/**
 * Verticales de boutique.
 *
 * « digital » vend des fichiers (formations, templates, logiciels…) : mêmes
 * écrans et mêmes composants que les autres, mais sans stock, sans livraison
 * et avec un vocabulaire de téléchargement.
 */
export type BusinessVertical = 'shopping' | 'food' | 'digital';

export interface WholesaleTier {
  minQty: number;
  price: number;
  unitPrice?: number;
}

export interface Product {
  id: string;
  sku?: string;
  barcode?: string;
  /** Seuil d'alerte stock bas propre au produit (sinon réglage boutique, sinon 10). */
  lowStockThreshold?: number;
  name: string;
  price: number;
  originalPrice?: number;
  image: string;
  images?: string[];
  stock: number;
  category: string;
  mainCategory?: string;
  unit?: string;
  description?: string;
  isOnline?: boolean;
  reviews?: Review[];
  rating?: number; // Average rating
  reviewCount?: number;
  salesCount?: number;
  views?: number;
  wholesalePrice?: number;
  wholesaleMinQty?: number;
  wholesaleTiers?: WholesaleTier[];
  deliveryTime?: string;
  options?: ProductOption[];
  variants?: ProductVariant[];
  businessType?: BusinessVertical;
  /**
   * Produit digital : métadonnées du fichier livré. La clé R2 n'est JAMAIS
   * exposée au client, elle ne sert qu'au serveur au moment du téléchargement.
   */
  digitalFileName?: string | null;
  digitalFileSize?: number | null;
  digitalFileType?: string | null;
  /** Licence d'usage vendue avec le fichier (usage personnel, commercial…). */
  digitalLicense?: string | null;
  /** Version du fichier livré (ex. « 1.2 »), affichée à l'acheteur. */
  digitalVersion?: string | null;
  /** Téléchargements autorisés par achat (null / 0 = illimité). */
  digitalMaxDownloads?: number | null;
  /** Nature de l'offre numérique : file | access | booking | event | preorder | rental | license | community. */
  digitalKind?: string | null;
  /** Verbe affiché sur la boutique (buy, subscribe, book, rent, activate, join…). */
  digitalCta?: string | null;
  /** Prix plancher du « payer ce que je veux ». */
  digitalMinPrice?: number | null;
  /** Sortie d'une précommande / date d'une session (ISO). */
  digitalReleaseAt?: string | null;
  /** Acompte exigé à la précommande, en pourcentage. */
  digitalDepositPct?: number | null;
  /** Places disponibles (session, communauté). */
  digitalCapacity?: number | null;
  /** Lien de session ou d'invitation. */
  digitalJoinUrl?: string | null;
  /** Contenu payant livré en liens (`{ label, url }[]`), jamais public. */
  digitalLinks?: Array<{ label: string; url: string }> | null;
  /**
   * Le vendeur a-t-il déposé des liens ? Booléen seul : les URL payantes ne
   * sortent jamais vers la boutique publique.
   */
  digitalHasLinks?: boolean | null;
  /** Questions posées à l'acheteur : `{ label, required }[]`. */
  digitalQuestions?: Array<{ label: string; required: boolean }> | null;
  /** Appareils autorisés par clé de licence. */
  digitalMaxActivations?: number | null;
  /** Variantes de contenu (libellé, prix, fichier propres). */
  digitalVariants?: Array<{
    id: string;
    label: string;
    price: number | null;
    fileKey: string | null;
    fileName: string | null;
    fileSize: number | null;
  }> | null;
  preparationTime?: string;
  /** Date de publication ISO — sert au classement « Nouveautés ». */
  createdAt?: string;
  /** La boutique qui vend ce produit a été vérifiée par l'admin. */
  storeVerified?: boolean;
}

export interface ProductOption {
  id: string;
  name: string; // e.g., "Taille", "Couleur", "Format"
  values: string[]; // e.g., ["S", "M", "L"] or ["Rouge", "Bleu"]
}

export interface ProductVariant {
  id: string;
  name: string; // Combined name: "Rouge / XL"
  optionValues: Record<string, string>; // Maps optionId to value string: { 'opt1id': 'XL', 'opt2id': 'Rouge' }
  price: number;
  stock: number;
  sku?: string;
  image?: string;
  /** Variante masquée côté acheteur quand `false`. */
  enabled?: boolean;
}

export interface CartItem {
  id?: string;
  product: Product;
  quantity: number;
  variantId?: string | null;
  variantLabel?: string | null;
  variantSku?: string | null;
  variantOptionValues?: Record<string, string> | null;
  /**
   * Offre numérique choisie : durée, créneau, montant libre. Une intention
   * d'acheteur, revérifiée et facturée par le serveur.
   */
  digital?: {
    planId?: string | null;
    slotAt?: string | null;
    amount?: number;
    durationDays?: number;
    /** Location : date de début choisie par l'acheteur. */
    rentalStartAt?: string;
    /** Réponses aux questions du vendeur. */
    answers?: Array<{ label: string; answer: string }>;
    /** Version choisie parmi les variantes de contenu. */
    variantId?: string | null;
  } | null;
}

export interface Customer {
  id: string;
  name: string;
  email?: string;
  phone: string;
  address: string;
  totalSpent: number;
  ordersCount: number;
  lastOrderDate?: string;
}

export enum PaymentMethod {
  CASH = 'CASH',
  MOBILE_MONEY = 'MOBILE_MONEY',
  CARD = 'CARD',
  BANK_TRANSFER = 'BANK_TRANSFER',
  OTHER = 'OTHER'
}

export interface Order {
  id: string;
  date: string;
  items: CartItem[];
  subtotal: number;
  total: number;
  discountAmount?: number;
  promoCode?: string;
  paymentMethod: PaymentMethod;
  customer?: Customer;
  type?: 'IN_STORE' | 'PICKUP';
  status?: 'PENDING' | 'READY' | 'COMPLETED';
  /** Encaissement : PENDING (en attente), PAID (vérifié / collecté), FAILED (échoué). */
  paymentStatus?: string;
  /** Moyen encaissé : cod, kkiapay, fedapay, saspay, ussd (commandes en ligne). */
  paymentProvider?: string | null;
  /** Référence fournisseur (transaction Kkiapay/FedaPay, paiement SasPay). */
  paymentReference?: string | null;
  /** E-mail saisi par l'acheteur, même sans compte ni fiche client. */
  buyerEmail?: string | null;
  /** Téléphone saisi par l'acheteur (facultatif pour un fichier). */
  buyerPhone?: string | null;
  /** Droits de téléchargement rattachés à la commande (produits numériques). */
  digitalAccess?: DigitalAccess[];
  /* ── Livraison ─────────────────────────────────────────────────────── */
  /** Comment la commande est remise : retrait, livraison vendeur, fichier. */
  fulfillment?: 'PICKUP' | 'SELLER_DELIVERY' | 'COURIER' | 'DIGITAL';
  /** Axe logistique, indépendant du statut commercial `status`. */
  deliveryStatus?: string;
  /** Frais de livraison facturés (0 en retrait), encaissés par le vendeur. */
  deliveryFee?: number;
  /** Adresse figée au moment de la commande. */
  deliveryAddress?: {
    name?: string;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    district?: string | null;
    landmark?: string | null;
    instructions?: string | null;
    zip?: string | null;
  } | null;
  deliveryEtaMin?: number | null;
  deliveryEtaMax?: number | null;
  /** Jeton du lien de suivi public, à transmettre à l'acheteur. */
  trackingToken?: string | null;
  /** Livreur qui part avec le colis (texte libre saisi par le vendeur). */
  deliveryCourierName?: string | null;
  deliveryCourierPhone?: string | null;
}

/**
 * Droit de téléchargement d'un fichier acheté.
 *
 * `token` reste sur le serveur pour construire l'URL `/api/digital/<token>` :
 * il n'est affiché qu'au vendeur, qui peut le copier ou le renvoyer.
 */
export interface DigitalAccess {
  id: string;
  orderId: string;
  productId: string | null;
  productName: string;
  fileName: string | null;
  fileSize: number | null;
  token: string;
  downloadCount: number;
  lastDownloadAt?: string | null;
  /** Ouvertures du lien d'achat, distinctes des retraits (quota). */
  openCount?: number | null;
  lastOpenAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  accessEmailSentAt?: string | null;
  maxDownloads?: number | null;
  /** Nature du droit : fichier, accès, rendez-vous, licence, communauté… */
  kind?: string | null;
  status?: string | null;
  /** Fin de l'accès acheté (abonnement, location). */
  accessUntil?: string | null;
  licenseKey?: string | null;
  seats?: number | null;
  /** Créneau réservé (rendez-vous, session datée). */
  bookingStartsAt?: string | null;
  bookingStatus?: string | null;
}

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  date: string;
  dueDate: string;
  customer?: Customer;
  customerName?: string;
  customerEmail?: string;
  customerAddress?: string;
  items: InvoiceItem[];
  subtotal: number;
  total: number;
  status: 'DRAFT' | 'SENT' | 'PAID' | 'OVERDUE';
  notes?: string;
}

export type ViewType = 'dashboard' | 'pos' | 'orders' | 'inventory' | 'customers' | 'settings' | 'storefront' | 'subscription' | 'admin'; // Core application views

export interface StoreSettings {
   businessType?: BusinessVertical;
    name: string;
   email: string;
  phone: string;
  address: string;
  country?: string;
  ninea: string;
  logo?: string;
  /** Photo de couverture de la boutique (optionnelle). */
  coverImage?: string;
  socialLinks?: SocialLinks;
  currency?: string;
  language?: string;
  description?: string;
  wholesaleEnabled?: boolean;
  wholesaleMinOrderAmount?: number;
  /** Seuil d'alerte stock bas par défaut de la boutique (unités). */
  lowStockThreshold?: number;
  /** Durée de validité des liens de téléchargement (jours, 0/absent = sans expiration). */
  digitalLinkExpiryDays?: number;
  /** Licence proposée par défaut sur une nouvelle fiche de fichier. */
  digitalDefaultLicense?: string;
  /** Téléchargements autorisés par défaut (0/absent = illimité). */
  digitalMaxDownloads?: number;
  /** Poids maximal accepté pour un fichier (Mo, plafonné à 200 par l'infrastructure). */
  digitalMaxUploadMb?: number;
}

// GiftCard interface removed as the feature is being deleted

export interface StoreData {
  /** Badge « vérifiée » distribué par l'admin (/pam/stores). Absent/faux = jamais de badge. */
  isVerified?: boolean;
  /**
   * Apparence de la vitrine (couleur, en-tête, cartes, blocs).
   * Non normalisée ici : `StoreAppearanceProvider` la valide au rendu.
   */
  appearance?: StoreAppearance | null;
  /** Brouillon d'apparence (visible du seul vendeur). */
  appearanceDraft?: StoreAppearance | null;
  /** Date de dernière publication du thème (signature de cache). */
  appearanceUpdatedAt?: string | null;
  id: string;
  slug?: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  description?: string;
  settings: StoreSettings;
  products?: Product[];
  customers?: Customer[];
  orders?: Order[];
  invoices?: Invoice[];
  staff?: Staff[];
  ownerId?: string;
  subscription?: UserSubscription;
  views?: number;
  rating?: number;
  reviewCount?: number;
  user_id?: string;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED';
  business_type?: BusinessVertical;
  /** Date d'ouverture de la boutique (ISO), affichée sur le profil public. */
  createdAt?: string;
}

export type SubscriptionDuration = 'monthly' | 'quarterly' | 'annual';
export type SubscriptionTier = 'NONE' | 'STARTER' | 'PRO' | 'ENTERPRISE' | 'UNKNOWN';
export type SubscriptionTierStatus = 'ACTIVE' | 'EXPIRED' | 'CANCELLED' | 'NONE';

export interface SubscriptionFeatures {
  maxStores: number;
  maxProducts: number;
  enableStorefront: boolean;
}

export interface SubscriptionPlan {
  tier: SubscriptionTier;
  name: string;
  businessType?: BusinessVertical;
  description: string;
  priceMonthly: number;
  priceQuarterly: number;
  priceAnnual: number;
  features: SubscriptionFeatures;
}


export interface UserSubscription {
  tier: SubscriptionTier;
  duration: SubscriptionDuration;
  startDate: string;
  endDate: string;
  status: SubscriptionTierStatus;
}

export type StaffRole = 'SUPER_ADMIN' | 'OWNER' | 'SELLER';

export interface StaffPermissions {
  canManageInventory: boolean;
  canManageCustomers: boolean;
  canManageOrders: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
  canManageStaff: boolean;
}

export interface Staff {
  id: string;
  userId: string;
  storeId: string;
  role: StaffRole;
}

export interface UserProfile {
  id: string;
    name: string;
   email: string;
  fullName?: string;
  avatarUrl?: string;
  isSuperAdmin: boolean;
  subscriptionTier?: SubscriptionTier;
  subscriptionDuration?: SubscriptionDuration;
  subscriptionStartDate?: string;
  subscriptionEndDate?: string;
  subscriptionStatus?: SubscriptionTierStatus;
}

export type NotificationType = 'success' | 'error' | 'info' | 'warning';

export type NotificationEvent =
  | 'CONFIRMATION_COMMANDE'
  | 'COMMANDE_PRET'
  | 'COMMANDE_EXPEDIEE'
  | 'COMMANDE_LIVREE'
  | 'COMMANDE_ANNULEE'
  | 'RECU_PAIEMENT'
  | 'RELANCE_PANIER_ABANDONNE'
  | 'NOUVELLE_COMMANDE'
  | 'NOUVEAU_CLIENT'
  | 'ALERTE_STOCK_BAS'
  | 'RUPTURE_STOCK'
  | 'VENTE_POS'
  | 'FACTURE_PAYEE'
  | 'BIENVENUE'
  | 'ABONNEMENT_ACTIVE'
  | 'ABONNEMENT_EXPIRANT'
  | 'ABONNEMENT_EXPIRE'
  | 'BOUTIQUE_APPROUVEE'
  | 'BOUTIQUE_REJETEE'
  | 'NOUVELLE_INSCRIPTION'
  | 'COMMANDE_A_PREPARER'
  | 'DEMANDE_AVIS'
  | 'NOUVEL_AVIS'
  | 'BOUTIQUE_EN_ATTENTE'
  | 'RAPPORT_VENDEUR_HEBDO'
  | 'RAPPORT_ADMIN'
  | 'RECAP_VENTES_JOUR'
  | 'PAIEMENT_INCIDENT'
  | 'PAIEMENT_ECHOUE'
  | 'ACCES_FICHIER'
  | 'LIVRAISON_ECHEC'
  // Marketing vendeur (relances, avis, parrainage, offres, abonnements).
  | 'RELANCE_CLIENT_DORMANT'
  | 'PARRAINAGE_RECOMPENSE'
  | 'OFFRE_RECUE'
  | 'OFFRE_ACCEPTEE'
  | 'ABONNEMENT_RAPPEL'
  | 'VENTE_FLASH';

export interface NotificationPreference {
  id: string;
  userId?: string;
  phone: string;
  email?: string;
  eventType: NotificationEvent;
  enabled: boolean;
  channel: string;
  createdAt: string;
}

export interface NotificationOutboxItem {
  id: string;
  recipientUserId?: string;
  recipientPhone: string;
  recipientEmail?: string;
  eventType: NotificationEvent;
  title?: string;
  body: string;
  provider: string;
  status: 'PENDING' | 'SCHEDULED' | 'SENT' | 'FAILED' | 'SKIPPED';
  messageId?: string;
  templateName?: string;
  attempts: number;
  error?: string;
  scheduledAt?: string;
  sentAt?: string;
  createdAt: string;
}

export interface ToastNotification {
  id: string;
  message: string;
  type: NotificationType;
  title?: string;
}

export interface Coupon {
  id?: string;
  code: string;
  discount_pct: number;
  active: boolean;
  store_id: string;
  created_at?: string;
}


