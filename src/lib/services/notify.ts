/**
 * Notifications de prestation.
 *
 * Ce module est volontairement mince : il ne décide de rien, il traduit un
 * événement métier (demande reçue, décision, date proposée, rappel) en un
 * message lisible pour le bon destinataire. Les imports de `@/lib/notifications`
 * sont dynamiques pour deux raisons :
 *
 *   - une action serveur ne doit pas payer le chargement du moteur WhatsApp /
 *     e-mail quand elle échoue avant d'envoyer quoi que ce soit ;
 *   - aucun envoi ne doit être déclenché par le simple import du module.
 *
 * Toutes les dates sont affichées dans le fuseau de la clientèle
 * (`Africa/Porto-Novo`). Le serveur tourne en UTC : sans fuseau explicite, un
 * rendez-vous de 09:00 à Cotonou serait annoncé à 09:00 UTC, soit une heure de
 * décalage dans l'e-mail.
 */

export const SERVICE_TIME_ZONE = 'Africa/Porto-Novo';

type DateValue = string | Date | null | undefined;

/** « sam. 22 déc. 2026 à 09:00 » — chaîne vide si aucune date. */
export function serviceDateLabel(value: DateValue): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('fr-FR', {
    timeZone: SERVICE_TIME_ZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type CreatedInput = {
  storeId: string;
  customerId: string;
  customerName?: string | null;
  serviceName: string;
  requestedAt: DateValue;
  note?: string | null;
};

/** Prévient le prestataire qu'une demande vient d'arriver. */
export async function notifyServiceRequestCreated(input: CreatedInput): Promise<void> {
  const { getStoreContact, notify } = await import('@/lib/notifications');
  const contact = await getStoreContact(input.storeId).catch(() => null);
  if (!contact) return;
  const date = serviceDateLabel(input.requestedAt);
  const customer = input.customerName || 'Un client';
  await notify({
    userId: contact.ownerId,
    email: contact.email,
    phone: contact.phone,
    eventType: 'SERVICE_DEMANDE_RECUE',
    title: 'Nouvelle demande de prestation',
    body: `${customer} demande « ${input.serviceName} »${date ? ` le ${date}` : ''}. Ouvrez vos demandes pour confirmer ou proposer une autre date.`,
    emailData: {
      service: input.serviceName,
      customer,
      date,
      store: contact.name,
      note: input.note || '',
    },
  }).catch(() => {});
}

type DecisionInput = {
  storeId: string;
  customerId: string;
  serviceName: string;
  serviceLabel: string;
  requestedAt: DateValue;
  reason?: string | null;
  cancelledBy: 'client' | 'provider';
};

/**
 * Prévient la partie qui n'a pas agi.
 *
 * Le client reçoit la décision du prestataire (confirmée, refusée, terminée,
 * annulée) ; le prestataire reçoit l'annulation du client. Aucun message n'est
 * envoyé à l'auteur de l'action : il vient de la faire.
 */
export async function notifyServiceDecision(input: DecisionInput): Promise<void> {
  const { getStoreContact, getProfileEmail, getProfilePhone, notify } = await import('@/lib/notifications');
  const date = serviceDateLabel(input.requestedAt);
  const reason = (input.reason || '').trim();
  const suffix = reason ? ` Motif : ${reason}` : '';

  if (input.cancelledBy === 'client') {
    const contact = await getStoreContact(input.storeId).catch(() => null);
    if (!contact) return;
    await notify({
      userId: contact.ownerId,
      email: contact.email,
      phone: contact.phone,
      eventType: 'SERVICE_DEMANDE_MAJ',
      title: 'Demande annulée par le client',
      body: `Le client a annulé « ${input.serviceName} »${date ? ` prévu le ${date}` : ''}.${suffix}`,
      emailData: { service: input.serviceName, date, store: contact.name, status: input.serviceLabel, reason },
    }).catch(() => {});
    return;
  }

  const [email, phone] = await Promise.all([
    getProfileEmail(input.customerId).catch(() => ''),
    getProfilePhone(input.customerId).catch(() => ''),
  ]);
  await notify({
    userId: input.customerId,
    email,
    phone,
    eventType: 'SERVICE_DEMANDE_MAJ',
    title: `Demande ${input.serviceLabel.toLowerCase()}`,
    body: `« ${input.serviceName} » est ${input.serviceLabel.toLowerCase()}${date ? ` (rendez-vous le ${date})` : ''}.${suffix}`,
    emailData: { service: input.serviceName, date, status: input.serviceLabel, reason },
  }).catch(() => {});
}

type ProposalInput = {
  storeId: string;
  customerId: string;
  serviceName: string;
  proposedAt: DateValue;
  previousAt: DateValue;
};

/** Prévient le client qu'une autre date lui est proposée. */
export async function notifyServiceDateProposed(input: ProposalInput): Promise<void> {
  const { getStoreContact, getProfileEmail, getProfilePhone, notify } = await import('@/lib/notifications');
  const contact = await getStoreContact(input.storeId).catch(() => null);
  const [email, phone] = await Promise.all([
    getProfileEmail(input.customerId).catch(() => ''),
    getProfilePhone(input.customerId).catch(() => ''),
  ]);
  const proposed = serviceDateLabel(input.proposedAt);
  const previous = serviceDateLabel(input.previousAt);
  await notify({
    userId: input.customerId,
    email,
    phone,
    eventType: 'SERVICE_DATE_PROPOSEE',
    title: 'Une autre date vous est proposée',
    body: `${contact?.name || 'Le prestataire'} propose ${proposed} pour « ${input.serviceName} »${
      previous ? ` au lieu de ${previous}` : ''
    }. Acceptez ou refusez depuis la demande.`,
    emailData: {
      service: input.serviceName,
      date: proposed,
      previous,
      store: contact?.name || '',
    },
  }).catch(() => {});
}

type AcceptedInput = {
  storeId: string;
  serviceName: string;
  requestedAt: DateValue;
};

/** Prévient le prestataire que le client a accepté la nouvelle date. */
export async function notifyServiceDateAccepted(input: AcceptedInput): Promise<void> {
  const { getStoreContact, notify } = await import('@/lib/notifications');
  const contact = await getStoreContact(input.storeId).catch(() => null);
  if (!contact) return;
  const date = serviceDateLabel(input.requestedAt);
  await notify({
    userId: contact.ownerId,
    email: contact.email,
    phone: contact.phone,
    eventType: 'SERVICE_DEMANDE_MAJ',
    title: 'Date acceptée par le client',
    body: `Le client a accepté ${date} pour « ${input.serviceName} ». Confirmez la demande pour réserver le créneau.`,
    emailData: { service: input.serviceName, date, store: contact.name, status: 'Date acceptée' },
  }).catch(() => {});
}

type ReminderInput = {
  storeId: string;
  customerId: string;
  serviceName: string;
  requestedAt: DateValue;
};

/** Rappel J-1 envoyé au client et au prestataire, une seule fois par demande. */
export async function notifyServiceReminder(input: ReminderInput): Promise<void> {
  const { getStoreContact, getProfileEmail, getProfilePhone, notify } = await import('@/lib/notifications');
  const contact = await getStoreContact(input.storeId).catch(() => null);
  const date = serviceDateLabel(input.requestedAt);
  const [email, phone] = await Promise.all([
    getProfileEmail(input.customerId).catch(() => ''),
    getProfilePhone(input.customerId).catch(() => ''),
  ]);
  await notify({
    userId: input.customerId,
    email,
    phone,
    eventType: 'SERVICE_RAPPEL',
    title: 'Rappel de rendez-vous',
    body: `« ${input.serviceName} »${date ? ` le ${date}` : ''}${contact?.name ? ` avec ${contact.name}` : ''}.`,
    emailData: { service: input.serviceName, date, store: contact?.name || '' },
  }).catch(() => {});

  if (contact?.ownerId && contact.ownerId !== input.customerId) {
    await notify({
      userId: contact.ownerId,
      email: contact.email,
      phone: contact.phone,
      eventType: 'SERVICE_RAPPEL',
      title: 'Rappel de rendez-vous',
      body: `« ${input.serviceName} »${date ? ` le ${date}` : ''} avec un client.`,
      emailData: { service: input.serviceName, date, store: contact.name },
    }).catch(() => {});
  }
}
