/**
 * Textes propres à chaque type de boutique — source unique.
 *
 * Constat : `stores.businessType` existe depuis le début (`'shopping'`,
 * `'food'`, `'digital'`), mais aucun texte ne le lisait. Un restaurant recevait
 * « votre colis est parti », une boutique de fichiers « présentez votre numéro
 * de commande au retrait », et le même e-mail de rupture de stock partait pour
 * un produit numérique, qui n'a pas de stock.
 *
 * Ce module ne fait aucune requête : il traduit un type de boutique et une
 * remise en phrases. Les appelants (e-mails, push, WhatsApp, dashboard) y
 * puisent au lieu d'écrire leurs littéraux, pour qu'une correction de
 * vocabulaire n'ait qu'un seul endroit à toucher.
 */

import type { NotificationEvent } from '@/types';

export type Vertical = 'shopping' | 'food' | 'digital';

/** Normalise ce qui vient de la base (`business_type` historique, minuscules…). */
export function normalizeVertical(value: unknown): Vertical | null {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'food' || v === 'digital' || v === 'shopping') return v;
  return null;
}

/**
 * Type d'une boutique, y compris les fiches anciennes sans `businessType` :
 * on retombe alors sur la catégorie principale, puis sur `shopping`, qui est le
 * comportement historique (aucune régression visible pour ces boutiques).
 */
export function verticalFromStore(
  store?: {
    businessType?: string | null;
    business_type?: string | null;
    mainCategory?: string | null;
    category?: string | null;
  } | null,
): Vertical {
  if (!store) return 'shopping';
  const direct = normalizeVertical(store.businessType ?? store.business_type);
  if (direct) return direct;
  const main = String(store.mainCategory || store.category || '').toLowerCase();
  if (main.includes('restauration') || main.includes('livraison rapide')) return 'food';
  if (main.includes('numérique') || main.includes('numerique') || main.includes('digital')) return 'digital';
  return 'shopping';
}

/**
 * La remise réelle d'une commande prime sur le type de boutique : une boutique
 * « shopping » peut vendre un fichier, une boutique « digital » peut envoyer un
 * lien. `DIGITAL` l'emporte, `PICKUP` garde le type de la boutique (un plat à
 * retirer reste un plat).
 */
export function verticalFromFulfillment(
  fulfillment?: string | null,
  fallback: Vertical = 'shopping',
): Vertical {
  return String(fulfillment || '').toUpperCase() === 'DIGITAL' ? 'digital' : fallback;
}

/**
 * Un produit numérique n'a ni transport ni stock. Ces événements ne doivent
 * donc jamais partir pour lui : ils annonceraient une expédition inexistante,
 * ou une rupture sur un fichier qui ne s'épuise pas.
 */
const DIGITAL_IMPOSSIBLE: ReadonlySet<NotificationEvent> = new Set<NotificationEvent>([
  'COMMANDE_EXPEDIEE',
  'COMMANDE_LIVREE',
  'LIVRAISON_ECHEC',
  'COMMANDE_PRET',
  'RUPTURE_STOCK',
  'ALERTE_STOCK_BAS',
]);

export function eventAppliesToVertical(event: NotificationEvent, vertical: Vertical): boolean {
  if (vertical !== 'digital') return true;
  return !DIGITAL_IMPOSSIBLE.has(event);
}

/* -------------------------------------------------------------------------- */
/* Catalogue                                                                   */
/* -------------------------------------------------------------------------- */

export interface VerticalCopy {
  /** Vocabulaire de base, réutilisé par les écrans. */
  orderWord: string;
  shipmentWord: string;
  /** Confirmation de commande (acheteur). */
  confirmTitle: string;
  confirmIntro: (store: string) => string;
  confirmPreheader: (total: string, store: string) => string;
  confirmCta: string;
  /** Commande prête (acheteur). */
  readyTitle: string;
  readyStatus: string;
  readyIntro: string;
  readyPreheader: string;
  readyNote: string;
  readyCta: string;
  /** Commande en route (acheteur). */
  shippedTitle: string;
  shippedStatus: string;
  shippedIntro: string;
  shippedPreheader: string;
  shippedNote: string;
  /** Commande livrée / remise (acheteur). */
  deliveredTitle: string;
  deliveredIntro: string;
  deliveredPreheader: string;
  deliveredNote: string;
  /** Nouvelle commande (vendeur). */
  sellerTitle: string;
  sellerIntro: string;
  sellerCta: string;
  sellerTotalLabel: string;
  /** Commande à préparer (vendeur). */
  prepTitle: string;
  prepIntro: string;
  prepPreheader: string;
  prepCta: string;
  /** Reçu de paiement (acheteur). */
  receiptIntro: string;
  receiptNote: string;
  /** Stock (vendeur). */
  stockOutTitle: string;
  stockOutIntro: (product: string) => string;
  stockOutPreheader: string;
  stockOutNote: string;
  stockLowTitle: string;
  stockLowIntro: (product: string) => string;
  stockLowPreheader: (stock: string) => string;
  stockLabel: string;
  /** Avis (acheteur). */
  reviewIntro: string;
  reviewPreheader: string;
  /** Récap du jour (vendeur). */
  recapTitle: string;
  recapIntro: string;
  recapTotalLabel: string;
  /** Rapport hebdomadaire (vendeur). */
  weeklyIntro: string;
}

export const VERTICAL_COPY: Record<Vertical, VerticalCopy> = {
  shopping: {
    orderWord: 'commande',
    shipmentWord: 'colis',
    confirmTitle: 'Commande confirmée',
    confirmIntro: (store) => `Merci ! ${store || 'La boutique'} a bien enregistré votre commande.`,
    confirmPreheader: (total, store) =>
      [total, store ? `chez ${store}` : '', 'Nous vous prévenons dès qu’elle est prête.']
        .filter(Boolean)
        .join(' · '),
    confirmCta: 'Suivre ma commande',
    readyTitle: 'Commande prête',
    readyStatus: 'À récupérer',
    readyIntro: 'Vous pouvez venir la retirer dès maintenant.',
    readyPreheader: 'Vous pouvez venir la chercher. Présentez votre numéro de commande.',
    readyNote: 'Présentez votre numéro de commande au retrait.',
    readyCta: 'Voir ma commande',
    shippedTitle: 'Commande expédiée',
    shippedStatus: 'En route',
    shippedIntro: 'Votre colis est parti.',
    shippedPreheader: 'Votre colis est en route. Vous serez prévenu à la livraison.',
    shippedNote: 'Vous recevrez un e-mail le jour de la livraison.',
    deliveredTitle: 'Commande livrée',
    deliveredIntro: 'Votre commande a été livrée. Merci pour votre achat !',
    deliveredPreheader: 'Tout est arrivé. Dites-nous ce que vous en pensez.',
    deliveredNote: 'Un problème avec la commande ? Répondez à cet e-mail : il arrive chez la boutique.',
    sellerTitle: 'Nouvelle commande',
    sellerIntro: 'Une commande vient d’arriver. Préparez-la puis prévenez le client.',
    sellerCta: 'Préparer la commande',
    sellerTotalLabel: 'À encaisser',
    prepTitle: 'Commande à préparer',
    prepIntro: 'La commande attend d’être emballée, puis le client doit être prévenu.',
    prepPreheader: 'La commande attend d’être emballée, puis le client doit être prévenu.',
    prepCta: 'Préparer la commande',
    receiptIntro: 'Votre paiement est encaissé.',
    receiptNote: 'Ce message vaut reçu de paiement.',
    stockOutTitle: 'Rupture de stock',
    stockOutIntro: (product) =>
      product ? `« ${product} » n’a plus de stock disponible.` : 'Un produit n’a plus de stock.',
    stockOutPreheader: 'Le produit n’est plus commandable. Réapprovisionnez-le pour le remettre en vente.',
    stockOutNote: 'Les clients ne peuvent plus commander ce produit.',
    stockLowTitle: 'Stock bas',
    stockLowIntro: (product) =>
      product ? `« ${product} » arrive à épuisement.` : 'Un produit arrive à épuisement.',
    stockLowPreheader: (stock) =>
      `Il reste ${stock} unité(s). Commandez de la marchandise avant la rupture.`,
    stockLabel: 'Stock restant',
    reviewIntro: 'Une minute suffit : notez les produits que vous avez reçus.',
    reviewPreheader: 'Deux clics, et la boutique sait ce qui va et ce qui ne va pas.',
    recapTitle: 'Ventes du jour',
    recapIntro: 'Le bilan de la journée.',
    recapTotalLabel: 'Chiffre d’affaires',
    weeklyIntro: 'Le récapitulatif de votre activité.',
  },

  food: {
    orderWord: 'commande',
    shipmentWord: 'course',
    confirmTitle: 'Commande confirmée',
    confirmIntro: (store) =>
      `Merci ! ${store || 'Le restaurant'} a reçu votre commande et lance la préparation.`,
    confirmPreheader: (total, store) =>
      [total, store ? `chez ${store}` : '', 'Nous vous prévenons dès que c’est prêt.']
        .filter(Boolean)
        .join(' · '),
    confirmCta: 'Suivre ma commande',
    readyTitle: 'Commande prête',
    readyStatus: 'Prête',
    readyIntro: 'Votre plat sort de la cuisine, il vous attend.',
    readyPreheader: 'Votre commande est prête. Présentez votre numéro au comptoir.',
    readyNote: 'Présentez votre numéro de commande au comptoir : c’est prêt.',
    readyCta: 'Voir ma commande',
    shippedTitle: 'Commande en route',
    shippedStatus: 'En route',
    shippedIntro: 'Votre repas est prêt : le livreur part maintenant.',
    shippedPreheader: 'Votre repas est en route. Le livreur vous appelle à l’arrivée.',
    shippedNote: 'Gardez votre téléphone à portée : le livreur vous appelle.',
    deliveredTitle: 'Commande remise',
    deliveredIntro: 'Votre commande vous a été remise. Bon appétit !',
    deliveredPreheader: 'Votre repas est arrivé. Dites-nous ce que vous en avez pensé.',
    deliveredNote: 'Un souci avec la commande ? Répondez à cet e-mail : il arrive au restaurant.',
    sellerTitle: 'Nouvelle commande',
    sellerIntro: 'Une commande vient d’arriver. Lancez la préparation, puis prévenez le client.',
    sellerCta: 'Ouvrir les commandes',
    sellerTotalLabel: 'À encaisser',
    prepTitle: 'Commande à préparer',
    prepIntro: 'La commande attend d’être préparée en cuisine, puis le client doit être prévenu.',
    prepPreheader: 'Une commande attend en cuisine. Le client est prévenu dès que c’est prêt.',
    prepCta: 'Voir la commande',
    receiptIntro: 'Votre paiement est encaissé.',
    receiptNote: 'Ce message vaut reçu de paiement.',
    stockOutTitle: 'Plat épuisé',
    stockOutIntro: (product) =>
      product ? `« ${product} » n’a plus de portion disponible.` : 'Un plat n’a plus de portion disponible.',
    stockOutPreheader: 'Le plat n’est plus commandable. Retirez-le du menu ou relancez la production.',
    stockOutNote: 'Les clients ne peuvent plus commander ce plat.',
    stockLowTitle: 'Portions bientôt épuisées',
    stockLowIntro: (product) =>
      product ? `Il reste peu de portions de « ${product} ».` : 'Un plat arrive à épuisement.',
    stockLowPreheader: (stock) => `Il reste ${stock} portion(s). Prévoyez la suite avant la rupture.`,
    stockLabel: 'Portions restantes',
    reviewIntro: 'Une minute suffit : dites-nous comment était le repas.',
    reviewPreheader: 'Deux clics, et le restaurant sait ce qui va et ce qui ne va pas.',
    recapTitle: 'Ventes du jour',
    recapIntro: 'Le bilan de la journée en cuisine.',
    recapTotalLabel: 'Encaissé',
    weeklyIntro: 'Le récapitulatif de votre semaine.',
  },

  digital: {
    /*
     * Vocabulaire neutre : la boutique numérique ne vend pas seulement des
     * fichiers. Un accès, une session ou une clé n'ont rien à télécharger —
     * les e-mails ne doivent donc plus promettre un téléchargement.
     */
    orderWord: 'commande',
    shipmentWord: 'contenu',
    confirmTitle: 'Commande confirmée',
    confirmIntro: (store) =>
      `Merci ! ${store || 'La boutique'} a bien enregistré votre commande. Votre contenu s’ouvre dès le paiement.`,
    confirmPreheader: (total, store) =>
      [total, store ? `chez ${store}` : '', 'Disponible dès le paiement.']
        .filter(Boolean)
        .join(' · '),
    confirmCta: 'Voir mon achat',
    readyTitle: 'Votre achat est prêt',
    readyStatus: 'Disponible',
    readyIntro: 'Votre achat est disponible.',
    readyPreheader: 'Votre achat est disponible. Lien personnel.',
    readyNote: 'Conservez cet e-mail pour rouvrir votre achat plus tard.',
    readyCta: 'Voir mon achat',
    shippedTitle: 'Votre achat est prêt',
    shippedStatus: 'Disponible',
    shippedIntro: 'Rien n’est expédié : votre achat s’ouvre immédiatement.',
    shippedPreheader: 'Disponible immédiatement après paiement.',
    shippedNote: 'Le lien est personnel : ne le partagez pas.',
    deliveredTitle: 'Achat disponible',
    deliveredIntro: 'Votre achat est disponible dans votre compte.',
    deliveredPreheader: 'Votre achat vous attend dans votre compte.',
    deliveredNote: 'Retrouvez tous vos achats dans votre compte, à tout moment.',
    sellerTitle: 'Nouvelle commande',
    sellerIntro: 'Commande reçue. Le contenu se débloque automatiquement dès le paiement.',
    sellerCta: 'Ouvrir les commandes',
    sellerTotalLabel: 'Montant',
    prepTitle: 'Commande numérique',
    prepIntro: 'Rien à emballer : vérifiez le paiement, l’accès part seul.',
    prepPreheader: 'Le contenu se débloque au paiement.',
    prepCta: 'Voir la commande',
    receiptIntro: 'Votre paiement est encaissé.',
    receiptNote: 'Ce message vaut reçu de paiement.',
    stockOutTitle: 'Produit retiré',
    stockOutIntro: (product) => (product ? `« ${product} » n’est plus proposé.` : 'Un produit a été retiré.'),
    stockOutPreheader: 'Un produit numérique n’a pas de stock : aucune rupture à gérer.',
    stockOutNote: 'Aucune action de stock n’est nécessaire.',
    stockLowTitle: 'Produit numérique',
    stockLowIntro: (product) => (product ? `« ${product} » est un contenu numérique : pas de stock.` : 'Produit numérique.'),
    stockLowPreheader: () => 'Pas de stock à surveiller pour un contenu numérique.',
    stockLabel: 'Disponibilité',
    reviewIntro: 'Une minute suffit : le contenu était-il conforme à vos attentes ?',
    reviewPreheader: 'Deux clics, et la boutique sait ce qui va et ce qui ne va pas.',
    recapTitle: 'Ventes du jour',
    recapIntro: 'Le bilan de la journée.',
    recapTotalLabel: 'Encaissé',
    weeklyIntro: 'Le récapitulatif de votre semaine.',
  },
};

/**
 * Un fichier ne se stocke pas : il se télécharge indéfiniment. Toute l'interface
 * vendeur (quantité, seuil d'alerte, transfert entre boutiques, caisse) doit
 * donc disparaître pour une boutique numérique, et pas seulement les alertes.
 */
export function isStockless(vertical: Vertical): boolean {
  return vertical === 'digital';
}

/** Vocabulaire de l'écran catalogue, selon le métier. */
export interface InventoryCopy {
  title: string;
  subtitle: string;
  addLabel: string;
  /** Transfert de stock entre boutiques : sans objet pour des fichiers. */
  showTransfer: boolean;
  /** La caisse au comptoir : sans objet pour des fichiers. */
  showPos: boolean;
  /** Filtre « caisse / en ligne » : sans objet sans caisse. */
  showChannelFilter: boolean;
  searchPlaceholder: string;
  emptyTitle: string;
}

export const INVENTORY_COPY: Record<Vertical, InventoryCopy> = {
  shopping: {
    title: 'Inventaire',
    subtitle: 'Tous vos produits et vos stocks, au même endroit.',
    addLabel: 'Ajouter un produit',
    showTransfer: true,
    showPos: true,
    showChannelFilter: true,
    searchPlaceholder: 'Rechercher un produit...',
    emptyTitle: 'Aucun produit trouvé',
  },
  food: {
    title: 'Carte & plats',
    subtitle: 'Vos plats, leurs prix et leurs portions restantes.',
    addLabel: 'Ajouter un plat',
    showTransfer: false,
    showPos: true,
    showChannelFilter: true,
    searchPlaceholder: 'Rechercher un plat...',
    emptyTitle: 'Aucun plat trouvé',
  },
  digital: {
    /* Une boutique numérique ne vend pas que des fichiers : accès, locations,
     * rendez-vous, licences. Le catalogue parle donc d'« offres ». */
    title: 'Mon catalogue',
    subtitle: 'Vos offres numériques et leurs prix. Vente illimitée : aucun stock à tenir.',
    addLabel: 'Ajouter une offre',
    showTransfer: false,
    showPos: false,
    showChannelFilter: false,
    searchPlaceholder: 'Rechercher une offre...',
    emptyTitle: 'Aucune offre trouvée',
  },
};

/** Raccourci : le catalogue d'un type, quel que soit ce qu'on lui passe. */
export function copyFor(value: unknown): VerticalCopy {
  return VERTICAL_COPY[normalizeVertical(value) ?? 'shopping'];
}

/* -------------------------------------------------------------------------- */
/* Écrans (dashboard vendeur, page de suivi)                                   */
/* -------------------------------------------------------------------------- */

/** Étapes proposées au vendeur, dans l'ordre où il les fait vraiment. */
export interface SellerStepLabels {
  /** Statut PENDING → étape suivante. */
  start: string;
  /** Statut READY → étape suivante. */
  finish: string;
  /** Statut déjà terminé (bouton inactif). */
  done: string;
  /** Avancement logistique inconnu. */
  idle: string;
  /** Colonne « avancement » : à livrer, à préparer, à débloquer. */
  trackingLabel: string;
}

export const SELLER_STEPS: Record<Vertical, SellerStepLabels> = {
  shopping: {
    start: 'Passer en cours',
    finish: 'Marquer livrée',
    done: 'Livrée',
    idle: 'À livrer',
    trackingLabel: 'Livraison',
  },
  food: {
    start: 'Lancer la préparation',
    finish: 'Remise au client',
    done: 'Remise',
    idle: 'À préparer',
    trackingLabel: 'Service',
  },
  digital: {
    start: 'Vérifier le paiement',
    finish: 'Marquer traitée',
    done: 'Traitée',
    idle: 'À débloquer',
    trackingLabel: 'Accès',
  },
};

/** Remise d'une commande, du point de vue de l'acheteur. */
export function fulfillmentHeadline(
  fulfillment: string | null | undefined,
  vertical: Vertical,
): string {
  const f = String(fulfillment || '').toUpperCase();
  if (f === 'DIGITAL' || vertical === 'digital') return 'Téléchargement';
  if (f === 'PICKUP') return vertical === 'food' ? 'Retrait au comptoir' : 'Retrait en boutique';
  return vertical === 'food' ? 'Livraison à domicile' : 'Livraison';
}
