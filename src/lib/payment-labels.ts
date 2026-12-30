/**
 * Libellés de moyen de paiement — une seule table, sans dépendance.
 *
 * Deux familles de valeurs circulent dans la base et dans les messages :
 *
 * - le **fournisseur** (`saspay`, `cod`, `ussd`…) qui dit *comment* l'argent
 *   arrive ;
 * - le **libellé machine** historiquement écrit dans `orders.payment_method`
 *   (`MOBILE_MONEY`, `ESPECES`) qui dit seulement la *famille*.
 *
 * Les deux finissaient tels quels dans les e-mails : un vendeur recevait
 * « MOBILE_MONEY » en majuscules avec un souligné, et « ESPECES » dans le
 * récapitulatif d'une vente au comptoir. Ce module est le seul endroit qui
 * traduit ces jetons en français lisible ; il n'importe rien pour rester
 * testable sans base de données.
 */

export const PAYMENT_PROVIDER_LABELS = {
  cod: 'Paiement à la livraison',
  kkiapay: 'Kkiapay',
  fedapay: 'FedaPay',
  feexpay: 'FeexPay',
  saspay: 'SasPay (Mobile Money)',
  ussd: 'Paiement USSD',
} as const;

/** Jetons écrits en base par `orderPaymentMethodLabel`, et leurs cousins. */
const MACHINE_LABELS: Record<string, string> = {
  MOBILE_MONEY: 'Mobile money',
  MOBILEMONEY: 'Mobile money',
  MOBILE: 'Mobile money',
  ESPECES: 'Espèces',
  ESPECE: 'Espèces',
  CASH: 'Espèces',
  CARTE: 'Carte bancaire',
  CARD: 'Carte bancaire',
  CARTEBANCAIRE: 'Carte bancaire',
  VIREMENT: 'Virement',
  TRANSFER: 'Virement',
};

/** Libellé d'un fournisseur connu, sinon la valeur telle quelle. */
export function paymentProviderLabel(provider: string | null | undefined): string {
  const key = String(provider || '').trim().toLowerCase();
  if (!key) return '';
  return (PAYMENT_PROVIDER_LABELS as Record<string, string>)[key] || key;
}

/**
 * Le mot qu'un humain lit.
 *
 * Le fournisseur précise la famille quand il est connu (« SasPay (Mobile
 * Money) » plutôt que « Mobile money ») : c'est ce que l'acheteur a réellement
 * utilisé, et ce que le vendeur retrouvera sur son relevé.
 */
export function humanPaymentMethod(
  value: string | null | undefined,
  provider?: string | null,
): string {
  const raw = String(value || '').trim();
  const providerKey = String(provider || '').trim().toLowerCase();
  const knownProvider = Boolean(
    providerKey && (PAYMENT_PROVIDER_LABELS as Record<string, string>)[providerKey],
  );

  const machine = raw ? MACHINE_LABELS[raw.toUpperCase()] : undefined;
  if (machine) return knownProvider ? paymentProviderLabel(providerKey) : machine;
  if (raw) return raw;
  return knownProvider ? paymentProviderLabel(providerKey) : 'Paiement';
}
