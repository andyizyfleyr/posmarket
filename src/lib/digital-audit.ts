import { normalizeDigitalKind } from './digital-cta'
import type { DigitalKind } from './digital-cta'

/**
 * Le diagnostic des droits numériques.
 *
 * Un droit est une promesse : « tu as payé, voici ce que tu as acheté ». Six
 * natures, six façons de tenir cette promesse — et six façons de la trahir.
 * Jusqu'ici, une clé jamais attribuée ne se voyait que sur la page de
 * l'acheteur, quand il venait se plaindre. Ce module compare ce que le droit
 * promet (`kind`, `status`) à ce qu'il contient vraiment (`file_key`, `links`,
 * `license_key`, créneau, dates) et nomme l'incohérence en français.
 *
 * Rien n'écrit ici : le diagnostic lit, nomme, et laisse le vendeur décider.
 */

/** Les colonnes dont le diagnostic a besoin, et rien d'autre. */
export type DigitalRightRow = {
  id: string
  kind: unknown
  status: string | null
  licenseKey: string | null
  fileKey: string | null
  /** `digital_links` est du JSON : le diagnostic tolère tout ce qui traîne. */
  links: unknown
  bookingStatus: string | null
  accessUntil: Date | string | null
  expiresAt: Date | string | null
  revokedAt: Date | string | null
  paymentStatus: string | null
  orderStatus: string | null
  /** Contexte d'affichage seulement : ce que le vendeur reconnaît. */
  productName?: string | null
  orderId?: string | null
}

export type DigitalRightIssueCode =
  | 'active-without-content'
  | 'license-active-without-key'
  | 'license-key-pending'
  | 'booking-without-slot'
  | 'booking-slot-passed'
  | 'revoked-flag-without-status'
  | 'active-past-date'
  | 'active-unpaid'
  | 'cancelled-order-active'

export type DigitalRightIssue = {
  id: string
  kind: DigitalKind
  code: DigitalRightIssueCode
  message: string
}

/**
 * Ce que chaque incohérence coûte à l'acheteur, et le geste qui la répare.
 * Une phrase, pas un paragraphe : le vendeur lit cette liste entre deux
 * commandes.
 */
export const DIGITAL_RIGHT_ISSUE: Record<
  DigitalRightIssueCode,
  { label: string; fix: string }
> = {
  'active-without-content': {
    label: 'Droit actif sans contenu',
    fix: 'Ajoutez le fichier ou le lien attendu par la nature vendue.',
  },
  'license-active-without-key': {
    label: 'Licence active sans clé',
    fix: 'Ajoutez des clés au stock : la prochaine livraison en attribuera une.',
  },
  'license-key-pending': {
    label: 'Clé attribuée mais droit en attente',
    fix: 'Passez le droit en « actif » : la clé est déjà entre les mains de l’acheteur.',
  },
  'booking-without-slot': {
    label: 'Rendez-vous sans créneau',
    fix: 'Recréez la réservation du créneau, sinon l’acheteur n’a ni date ni lien.',
  },
  'booking-slot-passed': {
    label: 'Créneau annulé, droit encore actif',
    fix: 'Révoquez le droit ou rouvrez un créneau : l’acheteur n’a plus de date.',
  },
  'revoked-flag-without-status': {
    label: 'Droit marqué révoqué sans l’être',
    fix: 'Alignez `status` sur `revoked_at`.',
  },
  'active-past-date': {
    label: 'Droit actif dont la date est passée',
    fix: 'Prolongez la date, ou laissez l’entretien quotidien le fermer.',
  },
  'active-unpaid': {
    label: 'Droit actif sur commande non payée',
    fix: 'Vérifiez le paiement avant de laisser l’accès ouvert.',
  },
  'cancelled-order-active': {
    label: 'Droit actif sur commande annulée',
    fix: 'Révoquez le droit : la commande n’existe plus.',
  },
}

const PAID = new Set(['PAID', 'SUCCEEDED', 'COMPLETED', 'CAPTURED'])
const CANCELLED = new Set([
  'CANCELLED',
  'CANCELED',
  'REFUNDED',
  'FAILED',
  'EXPIRED',
])

/** Un tableau de liens utiles, quelle que soit la forme du JSON stocké. */
function linkCount(links: unknown): number {
  if (Array.isArray(links)) {
    return links.filter((item) => {
      if (typeof item === 'string') return item.trim().length > 0
      if (item && typeof item === 'object') {
        const url = (item as { url?: unknown }).url
        return typeof url === 'string' && url.trim().length > 0
      }
      return false
    }).length
  }
  return 0
}

function time(value: Date | string | null | undefined): number | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}

/** Faut-il un contenu pour que cette nature soit servie ? */
function missingContent(
  kind: DigitalKind,
  row: DigitalRightRow,
): boolean {
  const hasFile = Boolean(row.fileKey)
  const hasLink = linkCount(row.links) > 0
  if (kind === 'file' || kind === 'preorder') return !hasFile
  if (kind === 'access' || kind === 'rental') return !hasFile && !hasLink
  return false
}

/**
 * Tous les problèmes d'un lot de droits. L'ordre de sortie suit les lignes
 * reçues, pour que le vendeur retrouve ses droits dans le même ordre que dans
 * son tableau de bord.
 */
export function auditDigitalRights(
  rows: DigitalRightRow[],
  now: Date | number = new Date(),
): DigitalRightIssue[] {
  const at = typeof now === 'number' ? now : now.getTime()
  const issues: DigitalRightIssue[] = []
  const add = (row: DigitalRightRow, kind: DigitalKind, code: DigitalRightIssueCode) =>
    issues.push({
      id: row.id,
      kind,
      code,
      message: DIGITAL_RIGHT_ISSUE[code].label,
    })

  for (const row of rows) {
    const kind = normalizeDigitalKind(row.kind)
    const status = String(row.status || '').toLowerCase()
    const payment = String(row.paymentStatus || '').toUpperCase()
    const order = String(row.orderStatus || '').toUpperCase()

    /* La révocation se lit à deux endroits : la date et le statut. */
    if (row.revokedAt && status !== 'revoked') {
      add(row, kind, 'revoked-flag-without-status')
    }

    if (status !== 'active') {
      /*
       * Une clé livrée sur un droit resté en attente est le cas le plus
       * fréquent après un réapprovisionnement : l'acheteur a sa clé, la page
       * lui dit encore « en préparation ».
       */
      if (kind === 'license' && row.licenseKey && status === 'pending') {
        add(row, kind, 'license-key-pending')
      }
      continue
    }

    if (CANCELLED.has(order)) {
      add(row, kind, 'cancelled-order-active')
      continue
    }
    if (!PAID.has(payment)) {
      add(row, kind, 'active-unpaid')
    }
    if (row.revokedAt) continue

    if (kind === 'license' && !row.licenseKey) {
      add(row, kind, 'license-active-without-key')
    } else if (missingContent(kind, row)) {
      add(row, kind, 'active-without-content')
    }

    if (kind === 'booking') {
      if (!row.bookingStatus) {
        add(row, kind, 'booking-without-slot')
      } else if (
        ['cancelled', 'no_show'].includes(String(row.bookingStatus).toLowerCase())
      ) {
        add(row, kind, 'booking-slot-passed')
      }
    }

    /* La date qui ferme le droit dépend de ce qui a été vendu. */
    const deadline =
      kind === 'access' || kind === 'rental'
        ? time(row.accessUntil)
        : kind === 'booking'
          ? null
          : time(row.expiresAt)
    if (deadline !== null && deadline < at) {
      add(row, kind, 'active-past-date')
    }
  }

  return issues
}

/** Regroupement par code, pour afficher un compte par cause avant le détail. */
export function summarizeDigitalIssues(
  issues: DigitalRightIssue[],
): Array<{ code: DigitalRightIssueCode; count: number }> {
  const counts = new Map<DigitalRightIssueCode, number>()
  for (const issue of issues) {
    counts.set(issue.code, (counts.get(issue.code) || 0) + 1)
  }
  return Array.from(counts, ([code, count]) => ({ code, count })).sort(
    (a, b) => b.count - a.count,
  )
}

/** Ce que le tableau de bord affiche : les causes d'abord, quelques cas ensuite. */
export type DigitalAuditReport = {
  /** Droits lus pour ce diagnostic (borné par la requête). */
  scanned: number
  /** Incohérences trouvées, toutes causes confondues. */
  total: number
  causes: Array<{
    code: DigitalRightIssueCode
    label: string
    fix: string
    count: number
  }>
  sample: Array<{
    id: string
    kind: DigitalKind
    code: DigitalRightIssueCode
    message: string
    fix: string
    productName: string | null
    orderId: string | null
  }>
}

/**
 * Le rapport du tableau de bord : un compte par cause, puis quelques cas
 * nommés. Le vendeur voit d'abord combien, puis qui — jamais l'inverse.
 */
export function buildDigitalAuditReport(
  rows: DigitalRightRow[],
  options: { sample?: number; now?: Date | number } = {},
): DigitalAuditReport {
  const issues = auditDigitalRights(rows, options.now ?? new Date())
  const byId = new Map(rows.map((row) => [row.id, row]))
  const limit = Math.max(0, Math.trunc(options.sample ?? 5))
  return {
    scanned: rows.length,
    total: issues.length,
    causes: summarizeDigitalIssues(issues).map(({ code, count }) => ({
      code,
      count,
      label: DIGITAL_RIGHT_ISSUE[code].label,
      fix: DIGITAL_RIGHT_ISSUE[code].fix,
    })),
    sample: issues.slice(0, limit).map((issue) => ({
      ...issue,
      fix: DIGITAL_RIGHT_ISSUE[issue.code].fix,
      productName: byId.get(issue.id)?.productName?.trim() || null,
      orderId: byId.get(issue.id)?.orderId || null,
    })),
  }
}
