import type { DigitalAlertAction, DigitalAlertKind } from './digital-delivery'

/**
 * Le nom de chaque blocage, et le verbe de son bouton.
 *
 * Ce module ne contient que des mots : il est lu par des composants client
 * (tableau de bord, page « Santé numérique »). Il vit à part de
 * `digital-delivery.ts`, qui parle à la base et à la messagerie — importer ce
 * dernier depuis un écran client embarquerait le serveur de mail dans le
 * navigateur.
 */

export const DIGITAL_ALERT_LABEL: Record<DigitalAlertKind, string> = {
  'email-pending': 'E-mail jamais parti',
  'no-rights': 'Droit jamais créé',
  'missing-delivery': 'Livraison incomplète',
  expired: 'Échéance dépassée',
  quota: 'Retraits épuisés',
  unpaid: 'Paiement en attente',
}

export const DIGITAL_ALERT_ACTION_LABEL: Record<DigitalAlertAction, string> = {
  resend: 'Envoyer le lien',
  grant: 'Créer le lien',
  upload: 'Compléter l’offre',
  extend: 'Prolonger 30 j',
  quota: '5 retraits de plus',
  order: 'Ouvrir',
}

/** Le nom d'une cause, même si la valeur en base est inconnue du code. */
export function digitalAlertLabel(kind: string): string {
  return DIGITAL_ALERT_LABEL[kind as DigitalAlertKind] || kind
}
