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
  | 'preorder'
  | 'rental'
  | 'license';

/**
 * Anciennes natures, fusionnées dans « Accès ».
 *
 * `community` (invitation) et `event` (session datée) livrent exactement la
 * même chose qu'un accès : un lien révélé après paiement. Les garder comme
 * tuiles séparées obligeait le vendeur à choisir entre deux formulaires
 * identiques, et l'acheteur à lire deux vocabulaires pour un seul geste.
 * Elles restent reconnues en lecture : les fiches déjà enregistrées ne sont
 * pas perdues.
 */
export const DIGITAL_KIND_ALIASES: Record<string, DigitalKind> = {
  community: 'access',
  event: 'access',
  session: 'access',
};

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
  /* ── Vocabulaire : une seule source pour toute la boutique ───────────── */
  /** Bouton quand l'acheteur possède déjà l'offre. */
  ownedVerb: string;
  /** Ce que l'acheteur achète, en un mot (« fichier », « accès »…). */
  unit: string;
  /** Titre de la page de livraison. */
  headline: string;
  /** Onglet de la fiche produit qui décrit la livraison. */
  tabLabel: string;
  /** Phrase « ce que je reçois », affichée dans la feuille d'achat. */
  receive: string;
  /**
   * Ligne de réassurance de la fiche produit. « Accès immédiat après paiement »
   * était servi à tout le monde : faux pour un créneau, une sortie ou une clé.
   */
  reassurance: string;
  /* ── Formulaire vendeur : les trois textes de l'étape 3 ──────────────── */
  /** Ce que l'étape 3 demande de renseigner. */
  stepTitle: string;
  /** Une ligne, sous ce titre. */
  stepHint: string;
  /** Libellé court du fil d'étapes (« Prix et fichier »). */
  stepDetail: string;
  /** Titre du bloc d'options de la nature, dans l'étape 3. */
  optionsTitle: string;
  /** Phrase de ce bloc quand `requires` ne suffit pas à l'expliquer. */
  optionsHint?: string;
}

export const DIGITAL_KINDS: Record<DigitalKind, KindMeta> = {
  file: {
    label: 'Fichier',
    summary: 'Un contenu à télécharger après paiement.',
    icon: 'file',
    defaultCta: 'buy',
    /* Un verbe. « Gratuit » et « prix libre » sont des modes de prix, pas des
       boutons : ils changent le libellé, jamais l'action. */
    allowed: ['buy', 'pay_want'],
    requires: 'file',
    ownedVerb: 'Télécharger',
    unit: 'fichier',
    headline: 'Vos fichiers',
    tabLabel: 'Téléchargement',
    receive: 'Vos fichiers se téléchargent dès le paiement.',
    reassurance: 'Téléchargement immédiat après paiement',
    stepTitle: 'Le prix et le fichier',
    stepHint: 'Le prix, puis le fichier que l’acheteur téléchargera après paiement.',
    stepDetail: 'Prix et fichier',
    optionsTitle: 'Montant libre',
  },
  access: {
    /*
     * Accès réunit ce qui était « Accès », « Communauté » et « Session » : un
     * lien qui ouvre la porte (groupe, espace, visio). La durée, la date et
     * les places sont des options du même objet, pas des natures distinctes.
     */
    label: 'Accès',
    summary: 'Un lien qui ouvre votre groupe, votre espace ou votre session.',
    icon: 'access',
    defaultCta: 'join',
    /* Podia, Patreon, Whop : on rejoint un accès, on ne « s'abonne » pas à un
       paiement unique. Aucun prélèvement récurrent n'existe ici. */
    allowed: ['join'],
    requires: 'link',
    ownedVerb: 'Ouvrir mon accès',
    unit: 'accès',
    headline: 'Votre accès',
    tabLabel: 'Accès',
    receive: 'Le lien s’affiche dès le paiement.',
    reassurance: 'Lien d’accès dès le paiement',
    stepTitle: 'Le prix et le contenu de l’accès',
    stepHint: 'Le prix, le lien qui ouvre la porte, puis — si vous voulez — une date, des places et des durées.',
    stepDetail: 'Lien et options',
    optionsTitle: 'Options de l’accès',
    optionsHint: 'Tout est facultatif : sans date, l’accès reste permanent.',
  },
  booking: {
    label: 'Rendez-vous',
    summary: 'Un créneau réservé dans vos horaires de disponibilité.',
    icon: 'calendar',
    defaultCta: 'book',
    allowed: ['book'],
    requires: 'availability',
    ownedVerb: 'Voir mon rendez-vous',
    unit: 'rendez-vous',
    headline: 'Votre rendez-vous',
    tabLabel: 'Créneau',
    receive: 'Vous choisissez un créneau, puis vous recevez le lien de la rencontre.',
    reassurance: 'Créneau réservé au paiement',
    stepTitle: 'Le prix et vos disponibilités',
    stepHint: 'Le prix de la séance, puis vos jours et horaires de disponibilité.',
    stepDetail: 'Horaires',
    optionsTitle: 'Vos disponibilités',
  },
  preorder: {
    label: 'Précommande',
    summary: 'Un contenu vendu avant sa sortie, payable en totalité ou en acompte.',
    icon: 'clock',
    defaultCta: 'preorder',
    allowed: ['preorder'],
    requires: 'release',
    ownedVerb: 'Télécharger',
    unit: 'contenu',
    headline: 'Votre précommande',
    tabLabel: 'Sortie',
    receive: 'Le contenu s’ouvre à la date de sortie.',
    reassurance: 'Ouverture à la date de sortie',
    stepTitle: 'Le prix et la sortie',
    stepHint: 'Le prix, la date de sortie et le contenu livré à cette date.',
    stepDetail: 'Date',
    optionsTitle: 'Votre sortie',
  },
  rental: {
    label: 'Location',
    summary: 'Un accès temporaire : 24, 48 ou 72 heures.',
    icon: 'calendar-clock',
    defaultCta: 'rent',
    allowed: ['rent'],
    requires: 'plan',
    ownedVerb: 'Ouvrir ma location',
    unit: 'location',
    headline: 'Votre location',
    tabLabel: 'Location',
    receive: 'Le contenu s’ouvre à la date choisie, pour la durée louée.',
    reassurance: 'Ouverture à la date choisie',
    stepTitle: 'Le prix et le contenu de la location',
    stepHint: 'Le prix par période, le contenu livré, puis les durées de location.',
    stepDetail: 'Durées',
    optionsTitle: 'Vos durées de location',
  },
  license: {
    label: 'Licence',
    summary: 'Une clé de licence tirée d’un stock, activable par l’acheteur.',
    icon: 'key',
    defaultCta: 'activate',
    allowed: ['activate'],
    requires: 'keys',
    ownedVerb: 'Voir ma clé',
    unit: 'clé',
    headline: 'Votre clé de licence',
    tabLabel: 'Clé',
    receive: 'Votre clé s’affiche dès le paiement.',
    reassurance: 'Clé de licence dès le paiement',
    stepTitle: 'Le prix et les clés',
    stepHint: 'Le prix de la clé, puis les clés à distribuer.',
    stepDetail: 'Clés',
    optionsTitle: 'Vos clés de licence',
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
  /* Un accès ne dépose rien : il ouvre un lien. C'était l'erreur — on
     demandait un fichier à une offre qui n'en livre jamais. */
  access: ['link'],
  rental: ['file', 'link'],
  preorder: ['file', 'link'],
  booking: [],
  license: [],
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

/**
 * Manque-t-il encore de quoi livrer ?
 *
 * `content` dit ce que la fiche contient déjà. Une nature sans livraison
 * (rendez-vous, licence) répond toujours `false` : il n'y a rien à préparer.
 *
 * Les écrans recodaient cette règle à la main (`kind === 'file' || …`) et se
 * trompaient : un accès sans lien restait achetable, alors que le serveur
 * refusait la commande juste après.
 */
export function digitalDeliveryPending(
  kind: unknown,
  content: { file?: boolean | null; links?: boolean | null },
): boolean {
  const k = normalizeDigitalKind(kind);
  const media = DIGITAL_DELIVERY[k];
  if (media.length === 0) return false;
  return media.every((mode) => (mode === 'file' ? !content.file : !content.links));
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
  'preorder',
  'rental',
  'license',
];

/** Normalise ce qui vient de la base (colonne texte, minuscules, valeurs inconnues). */
export function normalizeDigitalKind(value: unknown): DigitalKind {
  const v = String(value ?? '').trim().toLowerCase();
  if (v in DIGITAL_KINDS) return v as DigitalKind;
  if (v in DIGITAL_KIND_ALIASES) return DIGITAL_KIND_ALIASES[v];
  return 'file';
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
  kind?: unknown;
  price?: number | null;
  owned?: boolean;
  unavailable?: string | null;
}): string {
  /* Possédé : le verbe dépend de ce que l'acheteur possède. « Télécharger »
     sur un rendez-vous était faux. */
  if (input.owned) return DIGITAL_KINDS[normalizeDigitalKind(input.kind)].ownedVerb;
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

/** Titre de la page d'accès, par type. */
export function accessHeadline(kind: unknown): string {
  return DIGITAL_KINDS[normalizeDigitalKind(kind)].headline;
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
  return normalizeDigitalKind(kind) === 'booking';
}

export function kindNeedsPlan(kind: unknown): boolean {
  const k = normalizeDigitalKind(kind);
  return k === 'access' || k === 'rental';
}

/**
 * Champs réellement utiles, par nature.
 *
 * Une seule liste, lue par le formulaire vendeur, par la validation serveur et
 * par la boutique. Un champ absent de la liste n'est pas seulement caché : il
 * est ignoré et vidé à l'enregistrement, donc il ne peut pas revenir par une
 * requête fabriquée à la main.
 */
export type DigitalField =
  | 'file'
  | 'variants'
  | 'fileConditions'
  | 'links'
  | 'plans'
  | 'release'
  | 'deposit'
  | 'schedule'
  | 'joinUrl'
  | 'capacity'
  | 'keys'
  | 'activations'
  | 'questions';

export const DIGITAL_FIELDS: Record<DigitalKind, DigitalField[]> = {
  /* Fichier : dépôt, versions, conditions d'usage. Rien d'autre. */
  file: ['file', 'variants', 'fileConditions'],
  /* Accès : le lien d'abord, puis — facultatif — une date (session), des
     places, une durée (abonnement) et les questions posées aux participants. */
  access: ['links', 'release', 'capacity', 'plans', 'questions'],
  booking: ['schedule', 'joinUrl', 'capacity', 'questions'],
  preorder: ['file', 'release', 'deposit', 'questions'],
  rental: ['links', 'file', 'plans'],
  license: ['keys', 'activations', 'questions'],
};

export function digitalFields(kind: unknown): DigitalField[] {
  return DIGITAL_FIELDS[normalizeDigitalKind(kind)];
}

export function digitalHasField(kind: unknown, field: DigitalField): boolean {
  return digitalFields(kind).includes(field);
}

/**
 * Questions à l'acheteur : seulement quand il y a quelque chose à préparer.
 * Un fichier n'a rien à demander ; un accès daté, si (liste des participants).
 */
export function digitalQuestionsAllowed(kind: unknown, dated = false): boolean {
  const k = normalizeDigitalKind(kind);
  if (!digitalHasField(k, 'questions')) return false;
  if (k === 'access') return dated;
  return true;
}

/**
 * Textes de la feuille d'achat, par nature.
 *
 * La feuille parlait de « fichier » à tout le monde : un rendez-vous annonçait
 * « E-mail pour recevoir le fichier » et « Le fichier se télécharge dès la
 * confirmation du paiement ». Une offre de créneau n'a rien à télécharger —
 * c'est exactement ce que la refonte devait supprimer, et l'écran d'achat y
 * avait échappé.
 */
export interface DigitalSheetCopy {
  /** Libellé du champ e-mail. */
  emailLabel: string;
  /** Ce qui part à cette adresse, avant la clause de temps. */
  emailLead: string;
  /** Ligne sous le bouton de paiement. */
  payNote: string;
  /** Bouton quand l'offre est offerte (prix à 0). */
  freeCta: string;
  /** Fin de phrase quand la boutique n'a pas de paiement en ligne. */
  unavailable: string;
}

const DIGITAL_SHEET: Record<DigitalKind, DigitalSheetCopy> = {
  file: {
    emailLabel: 'E-mail pour recevoir le fichier',
    emailLead: 'Votre lien de téléchargement y sera envoyé dès',
    payNote: 'Le fichier se télécharge dès la confirmation du paiement.',
    freeCta: 'Obtenir le fichier',
    unavailable: 'ce fichier ne peut pas être acheté pour le moment.',
  },
  access: {
    emailLabel: 'E-mail pour recevoir votre accès',
    emailLead: 'Votre lien d’accès y sera envoyé dès',
    payNote: 'Votre lien s’ouvre dès la confirmation du paiement.',
    freeCta: 'Rejoindre',
    unavailable: 'cet accès ne peut pas être acheté pour le moment.',
  },
  booking: {
    emailLabel: 'E-mail pour recevoir le rendez-vous',
    emailLead: 'La confirmation et le lien du rendez-vous y seront envoyés dès',
    payNote: 'Votre créneau est réservé dès le paiement.',
    freeCta: 'Réserver ma place',
    unavailable: 'ce rendez-vous ne peut pas être réservé pour le moment.',
  },
  preorder: {
    emailLabel: 'E-mail pour recevoir le contenu',
    emailLead: 'Votre lien y sera envoyé dès',
    payNote: 'Le contenu s’ouvre à la date de sortie.',
    freeCta: 'Précommander',
    unavailable: 'cette précommande ne peut pas être achetée pour le moment.',
  },
  rental: {
    emailLabel: 'E-mail pour recevoir la location',
    emailLead: 'Votre lien de location y sera envoyé dès',
    payNote: 'Votre location s’ouvre à la date choisie, pour la durée louée.',
    freeCta: 'Louer',
    unavailable: 'cette location ne peut pas être louée pour le moment.',
  },
  license: {
    emailLabel: 'E-mail pour recevoir la clé',
    emailLead: 'Votre clé y sera envoyée dès',
    payNote: 'Votre clé s’affiche dès la confirmation du paiement.',
    freeCta: 'Obtenir ma clé',
    unavailable: 'cette licence ne peut pas être achetée pour le moment.',
  },
};

export function digitalSheetCopy(kind: unknown): DigitalSheetCopy {
  return DIGITAL_SHEET[normalizeDigitalKind(kind)];
}

/* -------------------------------------------------------------------------- */
/* Alertes du vendeur : le mot dépend de la nature                             */
/* -------------------------------------------------------------------------- */

/*
 * Ces six alertes parlaient « fichier » à tout le monde : un vendeur de
 * rendez-vous lisait « Fichier manquant » et « téléchargements épuisés » pour
 * une offre qui n'en a jamais eu. Les tables vivent ici, avec les autres
 * libellés, pour qu'une seule décision serve le tableau de bord, l'export CSV
 * et les tests.
 */

/** Ce que l'acheteur aurait dû recevoir et n'a pas reçu. */
export const DIGITAL_MISSING_NOUN: Record<DigitalKind, string> = {
  file: 'lien de téléchargement',
  access: 'lien d’accès',
  booking: 'confirmation de rendez-vous',
  preorder: 'lien de retrait',
  rental: 'lien de location',
  license: 'clé de licence',
};

/** « Commande payée, … » : ce qui n'a pas été créé au paiement. */
export const DIGITAL_NOT_CREATED: Record<DigitalKind, string> = {
  file: 'aucun lien de téléchargement',
  access: 'aucun accès ouvert',
  booking: 'aucun créneau réservé',
  preorder: 'aucun lien de retrait',
  rental: 'aucune location ouverte',
  license: 'aucune clé attribuée',
};

/** Pourquoi le clic de l'acheteur ne donne plus rien. */
export const DIGITAL_EXPIRED_LABEL: Record<DigitalKind, string> = {
  file: 'lien de téléchargement expiré',
  access: 'durée d’accès terminée',
  booking: 'créneau passé',
  preorder: 'lien de retrait expiré',
  rental: 'location terminée',
  license: 'clé expirée',
};

/** Ce qui manque sur une fiche en ligne : le titre et la raison. */
export const DIGITAL_MISSING_DELIVERY: Record<DigitalKind, { title: string; detail: string }> = {
  file: {
    title: 'fiche en ligne sans fichier',
    detail: 'La page produit est achetable mais le téléchargement renverrait une erreur.',
  },
  preorder: {
    title: 'précommande sans fichier',
    detail: 'La page vend une sortie future, mais aucun fichier n’est déposé.',
  },
  access: {
    title: 'accès en ligne sans lien',
    detail: 'La page vend un accès, mais aucun lien n’est livré après paiement.',
  },
  rental: {
    title: 'location en ligne sans lien',
    detail: 'La page loue un contenu, mais aucun lien n’est livré après paiement.',
  },
  license: {
    title: 'plus aucune clé en stock',
    detail: 'Un acheteur paierait sans recevoir de clé : ajoutez des clés avant de vendre.',
  },
  booking: {
    title: 'rendez-vous impossible à réserver',
    detail: 'La page vend un rendez-vous mais aucun créneau n’est réservable.',
  },
};

/** Verbe du bouton pour compléter une fiche dont la livraison manque. */
export const DIGITAL_MISSING_DELIVERY_ACTION: Record<DigitalKind, string> = {
  file: 'Ajouter le fichier',
  access: 'Ajouter le lien',
  booking: 'Configurer les créneaux',
  preorder: 'Déposer le fichier',
  rental: 'Ajouter le lien',
  license: 'Ajouter des clés',
};

/** Verbe du bouton quand rien n'a été créé au paiement. */
export const DIGITAL_NOT_CREATED_ACTION: Record<DigitalKind, string> = {
  file: 'Créer le lien',
  access: 'Ouvrir l’accès',
  booking: 'Réserver le créneau',
  preorder: 'Préparer le retrait',
  rental: 'Ouvrir la location',
  license: 'Attribuer une clé',
};

/** Verbe du bouton quand l'échéance est dépassée. */
export const DIGITAL_EXPIRED_ACTION: Record<DigitalKind, string> = {
  file: 'Retrait + 30 j',
  access: 'Prolonger 30 j',
  booking: 'Ouvrir',
  preorder: 'Retrait + 30 j',
  rental: 'Prolonger 30 j',
  license: 'Prolonger 30 j',
};

/** Une nature qui délivre un fichier : elle seule peut en manquer un. */
export const DIGITAL_DELIVERS_FILE: DigitalKind[] = ['file', 'preorder'];

/**
 * Comment annoncer la fin d'un droit, selon ce qui a été vendu.
 *
 * Le rappel J-7 s'appelait « Votre accès … se termine » pour tout le monde :
 * une location de 48 h recevait le mot d'un abonnement. `{produit}` est
 * remplacé par le nom de l'offre.
 */
export interface DigitalEndCopy {
  /** Objet de l'e-mail. */
  subject: string;
  /** Début de phrase : ce qui se termine, et de quoi. */
  holder: string;
  /** Bouton de l'e-mail. */
  cta: string;
  /** Sujet de la phrase « … s'arrête à la date indiquée ». */
  stop: string;
}

export const DIGITAL_END: Record<DigitalKind, DigitalEndCopy> = {
  file: {
    subject: 'Votre lien de téléchargement pour « {produit} » ferme bientôt',
    holder: 'Votre lien de téléchargement pour',
    cta: 'Rouvrir mon fichier',
    stop: 'le lien',
  },
  access: {
    subject: 'Votre accès à « {produit} » se termine bientôt',
    holder: 'Votre accès à',
    cta: 'Voir mon accès',
    stop: 'l’accès',
  },
  booking: {
    subject: 'Votre rendez-vous « {produit} » approche',
    holder: 'Votre rendez-vous',
    cta: 'Voir mon rendez-vous',
    stop: 'le rendez-vous',
  },
  preorder: {
    subject: 'Votre retrait de « {produit} » ferme bientôt',
    holder: 'Votre retrait de',
    cta: 'Voir ma précommande',
    stop: 'le retrait',
  },
  rental: {
    subject: 'Votre location de « {produit} » se termine bientôt',
    holder: 'Votre location de',
    cta: 'Voir ma location',
    stop: 'la location',
  },
  license: {
    subject: 'Votre licence « {produit} » arrive à échéance',
    holder: 'Votre licence',
    cta: 'Voir ma clé',
    stop: 'la licence',
  },
};

/** Remplit `{produit}` dans une phrase de fin de droit. */
export function digitalEndCopy(kind: unknown, product: string): DigitalEndCopy {
  const copy = DIGITAL_END[normalizeDigitalKind(kind)];
  const name = product || 'votre achat';
  return {
    subject: copy.subject.replace('{produit}', name),
    holder: copy.holder,
    cta: copy.cta,
    stop: copy.stop,
  };
}

/**
 * Comment compter les consultations d'un droit.
 *
 * « 3 téléchargements » n'a aucun sens pour un rendez-vous ou une clé de
 * licence : le compteur existe pour toutes les natures, le mot change.
 */
export function digitalUsageLabel(kind: unknown, count: number): string {
  const k = normalizeDigitalKind(kind);
  const n = Math.max(0, Number(count) || 0);
  if (k === 'file' || k === 'preorder') return `${n} téléchargement${n > 1 ? 's' : ''}`;
  if (k === 'license') return `${n} consultation${n > 1 ? 's' : ''}`;
  return `${n} ouverture${n > 1 ? 's' : ''}`;
}

/**
 * Le mot de l'échéance atteinte, par nature.
 *
 * « Lien expiré » sur une licence ou une location est faux : ce qui s'est
 * arrêté n'est pas un lien. La bibliothèque de l'acheteur et le tiroir
 * commandes lisaient chacun leur version — ils lisent maintenant celle-ci.
 */
export const DIGITAL_DEADLINE_REACHED: Record<DigitalKind, string> = {
  file: 'Lien expiré',
  access: 'Accès terminé',
  booking: 'Créneau passé',
  preorder: 'Retrait expiré',
  rental: 'Location terminée',
  license: 'Licence expirée',
};

/** Comment annoncer la date qui ferme le droit (« lien valable jusqu'au »…). */
export function digitalDeadlineLabel(kind: unknown): string {
  const k = normalizeDigitalKind(kind);
  if (k === 'preorder') return 'retrait possible jusqu’au';
  if (k === 'license') return 'licence valable jusqu’au';
  if (k === 'access' || k === 'rental') return 'accès jusqu’au';
  if (k === 'booking') return 'créneau';
  return 'lien valable jusqu’au';
}

/**
 * Le total d'ouvertures d'une bibliothèque, groupé par mot juste.
 *
 * Additionner des retraits et des consultations donnerait « 12 téléchargements »
 * à un acheteur qui n'a acheté qu'un rendez-vous et une licence. Chaque famille
 * garde son compteur, et l'ordre suit le poids de ce qui a été acheté.
 */
export function digitalUsageSummary(
  entries: Array<{ kind: unknown; count: number }>,
): string {
  const groups = { file: 0, open: 0, license: 0 };
  for (const entry of entries) {
    const count = Math.max(0, Number(entry.count) || 0);
    if (!count) continue;
    const kind = normalizeDigitalKind(entry.kind);
    if (kind === 'file' || kind === 'preorder') groups.file += count;
    else if (kind === 'license') groups.license += count;
    else groups.open += count;
  }
  return [
    groups.file ? digitalUsageLabel('file', groups.file) : '',
    groups.open ? digitalUsageLabel('access', groups.open) : '',
    groups.license ? digitalUsageLabel('license', groups.license) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Ce que le vendeur lit dans son propre dos, par nature.
 *
 * Le service après-vente d'un achat numérique parle au vendeur : « renvoyer le
 * lien », « le fichier a été retiré ». Ces phrases étaient les mêmes pour un
 * rendez-vous, une location ou une licence — le vendeur cherchait un lien
 * là où il n'y en avait pas, ou un fichier qui n'existait pas. Ici, chaque
 * nature donne son mot : ce qu'on renvoie, ce qui manque, et le geste.
 */
export interface DigitalSellerCopy {
  /** Bouton d'action dans la commande (« Renvoyer le lien »…). */
  resendCta: string;
  /** Ce que le vendeur lit après un envoi réussi. */
  resent: string;
  /** Ce qui manque pour servir ce droit — fragment de phrase, minuscule. */
  missing: string;
  /** Le geste qui répare, à l'infinitif court (« ajoutez-le de nouveau »). */
  addAction: string;
}

export const DIGITAL_SELLER: Record<DigitalKind, DigitalSellerCopy> = {
  file: {
    resendCta: 'Renvoyer le lien',
    resent: 'Lien de téléchargement renvoyé par e-mail.',
    missing: 'le fichier a été retiré du produit',
    addAction: 'ajoutez-le de nouveau',
  },
  access: {
    resendCta: "Renvoyer l'accès",
    resent: "Lien d'accès renvoyé par e-mail.",
    missing: 'le lien a été retiré du produit',
    addAction: 'ajoutez-le de nouveau',
  },
  booking: {
    resendCta: 'Renvoyer le rendez-vous',
    resent: 'Rendez-vous renvoyé par e-mail.',
    missing: 'le lien de session a été retiré',
    addAction: 'ajoutez-le de nouveau',
  },
  preorder: {
    resendCta: 'Renvoyer le lien',
    resent: 'Lien de retrait renvoyé par e-mail.',
    missing: 'le fichier a été retiré du produit',
    addAction: 'ajoutez-le de nouveau',
  },
  rental: {
    resendCta: "Renvoyer l'accès",
    resent: 'Lien de location renvoyé par e-mail.',
    missing: 'le lien a été retiré du produit',
    addAction: 'ajoutez-le de nouveau',
  },
  license: {
    resendCta: 'Renvoyer la clé',
    resent: 'Clé renvoyée par e-mail.',
    missing: 'aucune clé n’est disponible en stock',
    addAction: 'ajoutez des clés au stock',
  },
};

/** Les mots du vendeur pour une nature, sans se soucier des vieilles valeurs. */
export function digitalSellerCopy(kind: unknown): DigitalSellerCopy {
  return DIGITAL_SELLER[normalizeDigitalKind(kind)];
}

/**
 * Ce que la page de suivi publique annonce, par nature.
 *
 * Elle affichait « Téléchargement · Fichiers disponibles » à un acheteur de
 * rendez-vous, de licence ou d'accès. Le titre dépend de ce qui a été vendu.
 *
 * Le titre seul, sans phrase d'explication : la page a été allégée le 16/12 —
 * « le fichier s'ouvre dès que le paiement est confirmé » répétait ce que
 * l'écran montrait déjà (un fichier présent, un paiement daté).
 */
export interface DigitalTrackingCopy {
  /** Titre quand le paiement est confirmé. */
  ready: string;
  /** Titre quand le paiement n'est pas encore confirmé. */
  waiting: string;
}

export const DIGITAL_TRACKING: Record<DigitalKind, DigitalTrackingCopy> = {
  file: {
    ready: 'Fichier disponible',
    waiting: 'Fichier en attente de paiement',
  },
  access: {
    ready: 'Accès ouvert',
    waiting: 'Accès en attente de paiement',
  },
  booking: {
    ready: 'Rendez-vous réservé',
    waiting: 'Rendez-vous en attente de paiement',
  },
  preorder: {
    ready: 'Précommande confirmée',
    waiting: 'Précommande en attente de paiement',
  },
  rental: {
    ready: 'Location ouverte',
    waiting: 'Location en attente de paiement',
  },
  license: {
    ready: 'Licence délivrée',
    waiting: 'Licence en attente de paiement',
  },
};

/**
 * Ouvertures affichables d'un droit.
 *
 * Le compteur d'ouvertures est né le 30/12 : les visites d'avant n'ont jamais
 * été enregistrées. Un acheteur qui a déjà retiré son fichier prouve pourtant
 * qu'il est venu — le tableau de bord ne peut pas afficher « 0 ouverture » à
 * côté d'un taux de récupération à 67 %. On ne compte donc jamais moins que ce
 * que le retrait établit (une ouverture), sans inventer les visites qui l'ont
 * précédé.
 */
export function displayedOpens(entry: {
  openCount?: number | null;
  downloadCount?: number | null;
}): number {
  const opens = Number(entry?.openCount) || 0;
  const downloaded = Number(entry?.downloadCount) > 0;
  return Math.max(opens, downloaded ? 1 : 0);
}

export function digitalTrackingCopy(kind: unknown): DigitalTrackingCopy {
  return DIGITAL_TRACKING[normalizeDigitalKind(kind)];
}

/**
 * Texte de l'e-mail « votre achat est prêt », par nature.
 *
 * Le gabarit s'appelait `ACCES_FICHIER` et parlait de fichiers à tout le monde :
 * un acheteur de rendez-vous ou de licence recevait « Vos fichiers sont prêts,
 * téléchargez-les ». La notification push, elle, était déjà juste — d'où deux
 * versions du même message dans la même journée.
 */
export interface DigitalMailCopy {
  /** Titre de l'e-mail et de la notification. */
  title: string;
  /** Première phrase, après « Paiement reçu ». */
  intro: string;
  /** Note de pied de message. */
  note: string;
}

const DIGITAL_MAIL: Record<DigitalKind, DigitalMailCopy> = {
  file: {
    title: 'Vos fichiers sont prêts',
    intro: 'Téléchargez vos fichiers autant de fois que votre quota le permet.',
    note: 'Ces liens sont personnels : ne les partagez pas. Conservez cet e-mail pour retélécharger plus tard.',
  },
  access: {
    title: 'Votre accès est ouvert',
    intro: 'Votre lien d’accès est disponible dès maintenant.',
    note: 'Ce lien est personnel : il ouvre votre accès. Conservez cet e-mail pour le retrouver.',
  },
  booking: {
    title: 'Votre rendez-vous est confirmé',
    intro: 'Votre créneau est réservé : l’heure et le lien de la rencontre sont ci-dessous.',
    note: 'Conservez cet e-mail : il contient votre créneau.',
  },
  preorder: {
    title: 'Votre précommande est enregistrée',
    intro: 'Le contenu s’ouvrira à la date de sortie : un e-mail vous préviendra ce jour-là.',
    note: 'Conservez cet e-mail : il ouvre votre précommande le jour de la sortie.',
  },
  rental: {
    title: 'Votre location est réservée',
    intro: 'Votre location s’ouvre à la date choisie, pour la durée louée.',
    note: 'Conservez cet e-mail : il ouvre votre location aux dates prévues.',
  },
  license: {
    title: 'Votre clé de licence est prête',
    intro: 'Votre clé est disponible ci-dessous.',
    note: 'Conservez cet e-mail : il garde votre clé. Les appareils autorisés sont fixés par la boutique.',
  },
};

export function digitalMailCopy(kind: unknown): DigitalMailCopy {
  return DIGITAL_MAIL[normalizeDigitalKind(kind)];
}
