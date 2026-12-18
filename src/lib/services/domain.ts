/**
 * Règles métier de la future boutique de services.
 * Ce module ne réalise ni authentification, ni écriture, ni paiement : ces
 * contrôles restent obligatoires dans les opérations serveur qui l'appellent.
 */
import { z } from 'zod';

const amount = z.number().int().min(0).max(100_000_000);
const shortText = (max: number) => z.string().trim().min(1).max(max);

export const serviceOfferingSchema = z.object({
  name: shortText(120),
  description: shortText(4000),
  included: shortText(4000),
  excluded: z.string().trim().max(4000),
  durationMinutes: z.number().int().min(5).max(1440),
  bookingMode: z.enum(['request', 'quote']),
  venue: z.enum(['provider', 'customer', 'remote', 'agreed']),
  priceType: z.enum(['fixed', 'from', 'quote']),
  // Montants exprimés en FCFA entiers ; jamais une valeur flottante du client.
  priceXof: amount.nullable(),
  cancellationPolicy: shortText(4000),
  // Blocs éditoriaux validés par `validateDescriptionBlocks` dans l'action :
  // la forme reste libre ici, sinon un bloc image ferait échouer tout le
  // formulaire alors que le texte, lui, est correct.
  descriptionBlocks: z.array(z.unknown()).max(40).nullable().optional(),
  // Visuel de la prestation : une URL HTTPS publique (R2), jamais un data-URI —
  // l'action téléverse d'abord, exactement comme pour un produit.
  imageUrl: z.string().trim().url().max(2048).refine((value) => value.startsWith('https://'), {
    message: 'L’image doit être servie en HTTPS.',
  }).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  // Acompte en pourcentage entier. 0 ou null : tout se règle sur place.
  depositPct: z.number().int().min(0).max(100).nullable().optional(),
  active: z.boolean(),
}).strict().superRefine((offering, ctx) => {
  if (offering.priceType === 'quote' && offering.priceXof !== null) {
    ctx.addIssue({ code: 'custom', path: ['priceXof'], message: 'Un devis ne doit pas annoncer de prix fixe.' });
  }
  if (offering.priceType !== 'quote' && offering.priceXof === null) {
    ctx.addIssue({ code: 'custom', path: ['priceXof'], message: 'Renseignez le prix annoncé.' });
  }
  if (offering.priceType === 'quote' && offering.bookingMode !== 'quote') {
    ctx.addIssue({ code: 'custom', path: ['bookingMode'], message: 'Une prestation sur devis nécessite une demande de devis.' });
  }
});
export type ServiceOffering = z.infer<typeof serviceOfferingSchema>;

/** Montant du visuel accepté par l'éditeur (5 Mo), avant téléversement R2. */
export const SERVICE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const serviceRequestSchema = z.object({
  serviceId: z.string().uuid(),
  termsVersion: z.string().regex(/^[a-f0-9]{32}$/),
  // Une date avec fuseau explicite ; le serveur applique ses propres limites temporelles.
  requestedAt: z.string().datetime({ offset: true }).nullable(),
  note: z.string().trim().max(2000),
}).strict();

export type ServiceRequestStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled_by_client' | 'cancelled_by_provider' | 'completed' | 'disputed';
export type ServiceActor = 'client' | 'provider';

const transitions: Record<ServiceRequestStatus, Partial<Record<ServiceRequestStatus, readonly ServiceActor[]>>> = {
  pending: { confirmed: ['provider'], declined: ['provider'], cancelled_by_client: ['client'] },
  confirmed: { completed: ['provider'], cancelled_by_client: ['client'], cancelled_by_provider: ['provider'], disputed: ['client', 'provider'] },
  completed: { disputed: ['client', 'provider'] },
  declined: {},
  cancelled_by_client: {},
  cancelled_by_provider: {},
  disputed: {},
};

/** L'appelant doit vérifier séparément que l'acteur appartient à cette réservation. */
export function canTransitionServiceRequest(from: ServiceRequestStatus, to: ServiceRequestStatus, actor: ServiceActor): boolean {
  return transitions[from]?.[to]?.includes(actor) ?? false;
}

/** Fige les conditions au moment de la demande, indépendamment des futures modifications. */
export function createServiceSnapshot(input: unknown): Readonly<ServiceOffering> {
  const parsed = serviceOfferingSchema.parse(input);
  if (!parsed.active) throw new Error('Cette prestation est indisponible.');
  return Object.freeze(parsed);
}

/** Ce contrôle ne réserve pas de créneau et ne remplace pas une contrainte atomique en base. */
export function validateRequestedDate(requestedAt: string | null, now: Date): boolean {
  if (requestedAt === null) return true;
  if (!serviceRequestSchema.shape.requestedAt.safeParse(requestedAt).success) return false;
  const time = Date.parse(requestedAt);
  return Number.isFinite(time) && Number.isFinite(now.getTime()) && time > now.getTime();
}
