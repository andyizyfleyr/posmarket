/**
 * Types d'offres numériques et verbes d'action — source unique.
 *
 * Constat : pendant longtemps un produit `digital` n'a pu être qu'un fichier,
 * avec un seul bouton (« Acheter »). Or un vendeur numérique vend aussi un
 * accès d'un mois, un rendez-vous, une place de webinaire, une précommande,
 * une location de 48 h, une clé de licence ou une entrée dans une communauté.
 *
 * Deux notions distinctes, qu'il ne faut jamais confondre :
 *
 *   - `DigitalKind` : **ce que l'acheteur reçoit**. C'est la mécanique serveur
 *     (ce qui est créé au paiement, ce que vérifie `resolveDigitalAccess`).
 *   - `DigitalCta` : **le verbe affiché**. Il ne décide que du libellé et de la
 *     feuille ouverte au clic.
 *
 * Ce module ne fait aucune requête : il traduit, et il arbitre les
 * combinaisons autorisées. Côté serveur on l'utilise aussi pour refuser un CTA
 * incohérent (jamais seulement dans l'interface).
 */

export type DigitalKind =
  | 'file'
  | 'access'
  | 'booking'
  | 'event'
  | 'preorder'
  | 'rental'
  | 'license'
  | 'community';

export type DigitalCta =
  | 'buy'
  | 'get_free'
  | 'pay_want'
  | 'subscribe'
  | 'book'
  | 'register'
  | 'preorder'
  | 'rent'
  | 'activate'
  | 'join';

export interface CtaMeta {
  /** Libellé exact du bouton principal sur la boutique. */
  label: string;
  /** Que promet ce bouton à l'acheteur (une ligne, affichée dans le formulaire vendeur). */
  promise: string;
}

export interface KindMeta {
  /** Libellé de la tuile (un mot, tient sur trois colonnes en mobile). */
  label: string;
  /** Ce que le vendeur vend, en une ligne. */
  summary: string;
  icon: 'file' | 'access' | 'calendar' | 'event' | 'clock' | 'key' | 'users' | 'calendar-clock';
  /** CTA proposé par défaut à la création. */
  defaultCta: DigitalCta;
  /** CTA acceptés pour ce type. */
  allowed: DigitalCta[];
  /** Configuration sans laquelle la publication est bloquée. */
  requires: string;
}

export const DIGITAL_KINDS: Record<DigitalKind, KindMeta> = {
  file: {
    label: 'Fichier',
    summary: 'Un ou plusieurs fichiers téléchargeables après paiement.',
    icon: 'file',
    defaultCta: 'buy',
    /* Un verbe. « Gratuit » et « prix libre » sont des modes de prix, pas des
       boutons : ils changent le libellé, jamais l'action. */
    allowed: ['buy', 'pay_want'],
    requires: 'file',
  },
  access: {
    label: 'Accès',
    summary: 'Un accès à durée : 30 jours, 3 mois, 1 an.',
    icon: 'access',
    defaultCta: 'join',
    /* Podia, Patreon, Whop : on rejoint un accès, on ne « s'abonne » pas à un
       paiement unique. Aucun prélèvement récurrent n'existe ici. */
    allowed: ['join'],
    requires: 'plan',
  },
  booking: {
    label: 'Rendez-vous',
    summary: 'Un créneau réservé dans vos horaires de disponibilité.',
    icon: 'calendar',
    defaultCta: 'book',
    allowed: ['book'],
    requires: 'availability',
  },
  event: {
    label: 'Session',
    summary: 'Une session datée : atelier, webinaire, cours en direct.',
    icon: 'event',
    defaultCta: 'register',
    allowed: ['register'],
    requires: 'release',
  },
  preorder: {
    label: 'Précommande',
    summary: 'Un contenu vendu avant sa sortie, payable en totalité ou en acompte.',
    icon: 'clock',
    defaultCta: 'preorder',
    allowed: ['preorder'],
    requires: 'release',
  },
  rental: {
    label: 'Location',
    summary: 'Un accès temporaire : 24, 48 ou 72 heures.',
    icon: 'calendar-clock',
    defaultCta: 'rent',
    allowed: ['rent'],
    requires: 'plan',
  },
  license: {
    label: 'Licence',
    summary: 'Une clé de licence tirée d’un stock, activable par l’acheteur.',
    icon: 'key',
    defaultCta: 'activate',
    allowed: ['activate'],
    requires: 'keys',
  },
  community: {
    label: 'Communauté',
    summary: 'Une invitation dans un espace privé, avec un nombre de places.',
    icon: 'users',
    defaultCta: 'join',
    allowed: ['join'],
    requires: 'join',
  },
};

/**
 * Moyens de livraison autorisés, par nature.
 *
 * C'est la seule table qui décide des champs affichés dans le formulaire :
 *
 *   - `file`  : un dépôt de fichier ;
 *   - `link`  : une ou plusieurs URL révélées après paiement.
 *
 * Un rendez-vous (`booking`) n'apparaît pas : il n'y a rien à livrer, seulement
 * un créneau. Une licence non plus (les clés ont leur propre stock), et une
 * session garde son lien unique `digitalJoinUrl`, déjà branché sur les
 * réservations.
 */
export type DigitalDelivery = 'file' | 'link';

export const DIGITAL_DELIVERY: Record<DigitalKind, DigitalDelivery[]> = {
  file: ['file'],
  access: ['file', 'link'],
  rental: ['file', 'link'],
  preorder: ['file', 'link'],
  booking: [],
  event: ['link'],
  license: [],
  community: ['link'],
};

/** Ce qu'il faut déposer pour que l'offre soit vendable. */
export function digitalDelivery(kind: unknown): DigitalDelivery[] {
  return DIGITAL_DELIVERY[normalizeDigitalKind(kind)];
}

export function digitalDeliveryTakesFile(kind: unknown): boolean {
  return digitalDelivery(kind).includes('file');
}

export function digitalDeliveryTakesLink(kind: unknown): boolean {
  return digitalDelivery(kind).includes('link');
}

/** Message unique quand il manque la livraison, côté écran comme côté serveur. */
export function digitalDeliveryMissing(kind: unknown): string {
  const k = normalizeDigitalKind(kind);
  const media = DIGITAL_DELIVERY[k];
  if (media.length === 0) return '';
  if (media.length === 2) {
    return `${DIGITAL_KINDS[k].label} : ajoutez un lien ou un fichier — sans contenu, l’acheteur paierait pour rien.`;
  }
  if (media[0] === 'link') {
    return `${DIGITAL_KINDS[k].label} : ajoutez le lien — sans lui, l’acheteur ne peut pas entrer.`;
  }
  return `${DIGITAL_KINDS[k].label} : déposez le fichier — sans lui, l’acheteur paierait pour rien.`;
}

export const DIGITAL_CTAS: Record<DigitalCta, CtaMeta> = {
  buy: { label: 'Acheter', promise: 'Paiement unique, contenu immédiat.' },
  get_free: { label: 'Obtenir', promise: 'Gratuit, le contenu reste accessible.' },
  pay_want: { label: 'Payer ce que je veux', promise: 'L’acheteur choisit son montant, au-dessus d’un minimum.' },
  subscribe: { label: 'S’abonner', promise: 'Une période payée d’avance, sans prélèvement automatique.' },

  book: { label: 'Réserver', promise: 'Un créneau choisi dans vos disponibilités.' },
  register: { label: 'S’inscrire', promise: 'Une place sur une session datée.' },
  preorder: { label: 'Précommander', promise: 'Un paiement maintenant, un accès à la sortie.' },
  rent: { label: 'Louer', promise: 'Un accès limité à quelques heures.' },
  activate: { label: 'Acheter la licence', promise: 'Une clé d’activation livrée après paiement.' },
  join: { label: 'Rejoindre', promise: 'Une invitation envoyée dès le paiement.' },
};

export const DIGITAL_KIND_ORDER: DigitalKind[] = [
  'file',
  'access',
  'booking',
  'event',
  'preorder',
  'rental',
  'license',
  'community',
];

/** Normalise ce qui vient de la base (colonne texte, minuscules, valeurs inconnues). */
export function normalizeDigitalKind(value: unknown): DigitalKind {
  const v = String(value ?? '').trim().toLowerCase();
  return v in DIGITAL_KINDS ? (v as DigitalKind) : 'file';
}

export function normalizeDigitalCta(value: unknown): DigitalCta | null {
  const v = String(value ?? '').trim().toLowerCase();
  return v in DIGITAL_CTAS ? (v as DigitalCta) : null;
}

/**
 * Le CTA réellement affiché : celui du produit s'il est autorisé pour son type,
 * sinon celui du type. Un produit qui basculerait de type garde ainsi un
 * libellé cohérent, au lieu d'afficher « Réserver » sur un simple fichier.
 */
export function resolveDigitalCta(product?: {
  digitalCta?: string | null;
  digitalKind?: string | null;
} | null): DigitalCta {
  const kind = normalizeDigitalKind(product?.digitalKind);
  const meta = DIGITAL_KINDS[kind];
  const asked = normalizeDigitalCta(product?.digitalCta);
  if (asked && meta.allowed.includes(asked)) return asked;
  return meta.defaultCta;
}

export function ctaAllowed(kind: unknown, cta: unknown): boolean {
  const k = normalizeDigitalKind(kind);
  const c = normalizeDigitalCta(cta);
  return !!c && DIGITAL_KINDS[k].allowed.includes(c);
}

/**
 * Libellé du bouton principal.
 *
 * `owned` : l'acheteur a déjà payé — on ne lui propose plus d'acheter.
 * `unavailable` : le contenu n'est pas encore livrable (fichier manquant,
 * clés épuisées, précommande fermée).
 */
export function ctaLabel(input: {
  cta: DigitalCta;
  price?: number | null;
  owned?: boolean;
  unavailable?: string | null;
}): string {
  if (input.owned) return 'Télécharger';
  if (input.unavailable) return input.unavailable;
  const price = Number(input.price ?? 0);
  const free = Number.isFinite(price) ? price <= 0 : true;
  if (free) {
    switch (input.cta) {
      case 'subscribe':
        return 'S’abonner';
      case 'book':
        return 'Réserver';
      case 'register':
        return 'S’inscrire';
      case 'preorder':
        return 'Précommander';
      case 'rent':
        return 'Louer';
      case 'activate':
        return 'Obtenir une clé';
      case 'join':
        return 'Rejoindre';
      case 'pay_want':
        return 'Obtenir';
      default:
        return 'Obtenir';
    }
  }
  return DIGITAL_CTAS[input.cta].label;
}

/** Action secondaire (bouton discret à côté du principal). */
export function secondaryCtaLabel(cta: DigitalCta): string {
  switch (cta) {
    case 'subscribe':
      return 'Voir les formules';
    case 'book':
      return 'Voir les créneaux';
    case 'register':
      return 'Voir la session';
    case 'preorder':
      return 'Voir la date de sortie';
    case 'rent':
      return 'Voir les durées';
    case 'activate':
      return 'Voir la licence';
    case 'join':
      return 'Voir l’accès';
    default:
      return 'Acheter';
  }
}

/** Titre de la page d'accès, par type. */
export function accessHeadline(kind: unknown): string {
  switch (normalizeDigitalKind(kind)) {
    case 'access':
      return 'Votre accès';
    case 'booking':
      return 'Votre rendez-vous';
    case 'event':
      return 'Votre session';
    case 'preorder':
      return 'Votre précommande';
    case 'rental':
      return 'Votre location';
    case 'license':
      return 'Votre clé de licence';
    case 'community':
      return 'Votre invitation';
    default:
      return 'Vos fichiers';
  }
}

/** Durée lisible : 30 → « 30 jours », 365 → « 1 an ». */
export function durationLabel(days: number): string {
  const n = Math.max(0, Math.round(Number(days) || 0));
  if (n === 0) return 'sans limite';
  if (n === 1) return '24 h';
  if (n === 7) return '7 jours';
  if (n === 30) return '1 mois';
  if (n === 90) return '3 mois';
  if (n === 180) return '6 mois';
  if (n === 365) return '1 an';
  if (n % 30 === 0) return `${n / 30} mois`;
  return `${n} jours`;
}

/** Durées proposées par défaut, en jours. */
export const DEFAULT_PLAN_DAYS = [30, 90, 365];
export const DEFAULT_RENTAL_DAYS = [1, 2, 3];

/**
 * Le type décide de ce que l'acheteur reçoit ; ce tableau sert au serveur pour
 * refuser une commande qui prétendrait acheter une réservation sur un fichier.
 */
export function kindNeedsSchedule(kind: unknown): boolean {
  const k = normalizeDigitalKind(kind);
  return k === 'booking' || k === 'event';
}

export function kindNeedsPlan(kind: unknown): boolean {
  const k = normalizeDigitalKind(kind);
  return k === 'access' || k === 'rental';
}
