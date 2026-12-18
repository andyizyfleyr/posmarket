import type { ServiceRequestStatus } from '@/lib/services/domain';

/**
 * Libellés et formats partagés par l'espace prestataire.
 *
 * Le catalogue vendeur, les demandes et le tableau de bord Service affichent
 * les mêmes statuts, les mêmes durées et les mêmes prix : ces règles vivent ici
 * plutôt que d'être recopiées, sinon un écran finit par dire « 0 FCFA » là où un
 * autre dit « Gratuit ».
 */

export const statusLabels: Record<ServiceRequestStatus, string> = {
  pending: 'À confirmer',
  confirmed: 'Confirmée',
  declined: 'Refusée',
  cancelled_by_client: 'Annulée par le client',
  cancelled_by_provider: 'Annulée par le prestataire',
  completed: 'Terminée',
  disputed: 'Problème signalé',
};

export const statusTones: Record<ServiceRequestStatus, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  declined: 'border-red-200 bg-red-50 text-red-700',
  cancelled_by_client: 'border-stone-200 bg-stone-50 text-stone-500',
  cancelled_by_provider: 'border-stone-200 bg-stone-50 text-stone-500',
  completed: 'border-sky-200 bg-sky-50 text-sky-700',
  disputed: 'border-red-200 bg-red-50 text-red-700',
};

export type ServiceVenue = 'provider' | 'customer' | 'remote' | 'agreed';

export const venueLabels: Record<ServiceVenue, string> = {
  provider: 'Chez le prestataire',
  customer: 'À domicile',
  remote: 'À distance',
  agreed: 'Lieu à convenir',
};

/** `quote` = sur devis, prix nul = gratuit, sinon montant (éventuellement « dès »). */
export const priceLabel = (priceType: string, priceXof: number | null | undefined) => {
  if (priceType === 'quote') return 'Sur devis';
  if (!priceXof) return 'Gratuit';
  const amount = `${priceXof.toLocaleString('fr-FR')} FCFA`;
  return priceType === 'from' ? `dès ${amount}` : amount;
};

export const durationLabel = (minutes: number) => {
  if (!minutes) return 'Durée libre';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest}` : `${hours} h`;
};
