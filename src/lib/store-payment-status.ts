/**
 * Ce qu'un paiement boutique autorise à afficher.
 *
 * Un guichet hébergé (SasPay) crée la commande **avant** le paiement : la
 * ligne `order_payments` revient alors en `PENDING` avec une URL de guichet.
 * L'acheteur n'a rien payé, mais la commande existe — et c'est exactement là
 * qu'un écran de succès mentait : « Paiement confirmé » et un bouton de
 * téléchargement pour une somme jamais débitée.
 *
 * Toute décision « payé ou pas » passe donc par ce module, pour que l'achat
 * direct d'un fichier et le tunnel du panier ne puissent pas se contredire.
 * Aucun import serveur ici : ce fichier est utilisé par des composants client.
 */

export type StorePaymentStatusLike = {
  status?: string | null;
  checkoutUrl?: string | null;
  error?: string | null;
  providerLabel?: string;
  provider?: string;
};

function isSettled(payment: StorePaymentStatusLike): boolean {
  return String(payment?.status || '').trim().toUpperCase() === 'PAID';
}

/** Paiements dont l'encaissement n'est pas confirmé (PENDING, FAILED…). */
export function unsettledStorePayments<T extends StorePaymentStatusLike>(
  payments: ReadonlyArray<T> | null | undefined,
): T[] {
  if (!Array.isArray(payments)) return [];
  return payments.filter((payment) => payment && !isSettled(payment));
}

/**
 * Guichets encore ouverts : le client peut reprendre le paiement.
 * Un paiement en échec n'a pas d'URL et ne doit pas être proposé.
 */
export function pendingGatewayPayments<T extends StorePaymentStatusLike>(
  payments: ReadonlyArray<T> | null | undefined,
): T[] {
  return unsettledStorePayments(payments).filter((payment) => Boolean(payment.checkoutUrl));
}

/** Un achat n'est « confirmé » que si tout ce qui devait être payé l'est. */
export function isPaymentSettled(
  payments: ReadonlyArray<StorePaymentStatusLike> | null | undefined,
): boolean {
  return unsettledStorePayments(payments).length === 0;
}

/**
 * Un lien de téléchargement ne s'affiche que pour une commande encaissée.
 * Le serveur applique déjà la règle (`/api/digital/<jeton>` répond `unpaid`) ;
 * l'écran doit dire la même chose au lieu de promettre un fichier fermé.
 */
export function canRevealDigitalDownloads(
  payments: ReadonlyArray<StorePaymentStatusLike> | null | undefined,
  downloads: ReadonlyArray<unknown> | null | undefined,
): boolean {
  return Array.isArray(downloads) && downloads.length > 0 && isPaymentSettled(payments);
}
