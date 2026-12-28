/**
 * Marketing vendeur — calculs purs (aucune base, aucun réseau).
 *
 * Tout ce qui touche à l'argent d'une commande passe par ces fonctions, pour
 * que le panier affiché et la commande enregistrée sortent du **même** calcul.
 */

import { DEFAULT_CONFIG, type MarketingConfig, type TierConfig } from '@/constants/marketing'

export const roundMoney = (value: number): number => Math.round(Number(value) || 0)

export const clampMoney = (value: number, max: number): number =>
  Math.max(0, Math.min(roundMoney(value), roundMoney(max)))

export type CartLine = {
  productId: string
  unitPrice: number
  quantity: number
}

/** Palier atteint pour un sous-total, et le palier suivant à viser. */
export type TierOutcome = {
  applied: TierConfig | null
  next: TierConfig | null
  missingForNext: number
  amount: number
  freeDelivery: boolean
  missingForFreeDelivery: number
}

export function evaluateTiers(
  subtotal: number,
  config: Pick<MarketingConfig['tiers'], 'tiers' | 'freeDeliveryFrom'> | undefined,
): TierOutcome {
  const tiers = [...(config?.tiers || DEFAULT_CONFIG.tiers.tiers)].sort((a, b) => a.min - b.min)
  const freeDeliveryFrom = Math.max(0, Number(config?.freeDeliveryFrom) || 0)
  const total = roundMoney(subtotal)

  const reached = tiers.filter((tier) => total >= tier.min)
  const applied = reached.length > 0 ? reached[reached.length - 1] : null
  const next = tiers.find((tier) => total < tier.min) || null

  return {
    applied,
    next,
    missingForNext: next ? roundMoney(next.min - total) : 0,
    amount: applied ? clampMoney((total * applied.pct) / 100, total) : 0,
    freeDelivery: freeDeliveryFrom > 0 && total >= freeDeliveryFrom,
    missingForFreeDelivery: freeDeliveryFrom > 0 ? roundMoney(Math.max(0, freeDeliveryFrom - total)) : 0,
  }
}

/** Prix d'une ligne pendant une vente flash (remise appliquée au prix unitaire). */
export function flashUnitPrice(basePrice: number, discountPct: number): number {
  const pct = Math.min(50, Math.max(0, Number(discountPct) || 0))
  const price = roundMoney(basePrice * (1 - pct / 100))
  // Un produit ne descend jamais sous 1 F : un prix nul ouvrirait une vente gratuite.
  return Math.max(1, Math.min(roundMoney(basePrice), price))
}

export type BundleDefinition = {
  id: string
  name: string
  price: number
  items: Array<{ productId: string; quantity: number }>
}

/** Un pack « acceptable » : tous ses articles sont dans le panier, en quantité suffisante. */
export type BundleMatch = { bundle: BundleDefinition; discount: number; includedValue: number }

/**
 * Meilleur pack applicable au panier.
 *
 * On n'applique **qu'un seul** pack (le plus avantageux) : empiler deux packs
 * qui partagent un article reviendrait à vendre deux fois le même article.
 */
export function bestBundleMatch(
  lines: CartLine[],
  bundles: BundleDefinition[],
): BundleMatch | null {
  if (!bundles.length) return null
  const byProduct = new Map<string, number>()
  for (const line of lines) {
    byProduct.set(line.productId, (byProduct.get(line.productId) || 0) + Number(line.quantity || 0))
  }

  let best: BundleMatch | null = null
  for (const bundle of bundles) {
    const items = bundle.items || []
    if (items.length < 2) continue
    const complete = items.every((item) => (byProduct.get(item.productId) || 0) >= item.quantity)
    if (!complete) continue

    const includedValue = roundMoney(
      items.reduce((sum, item) => {
        const line = lines.find((candidate) => candidate.productId === item.productId)
        return sum + (line ? line.unitPrice * item.quantity : 0)
      }, 0),
    )
    const discount = clampMoney(includedValue - bundle.price, includedValue)
    if (discount <= 0) continue
    if (!best || discount > best.discount) {
      best = { bundle, discount, includedValue }
    }
  }
  return best
}

/**
 * Remise d'une offre acceptée : le client paie le prix convenu pour l'article.
 * Renvoie la remise en FCFA, jamais un prix à saisir.
 */
export function offerDiscount(
  lines: CartLine[],
  offer: { productId: string; amount: number } | null,
): number {
  if (!offer) return 0
  const line = lines.find((candidate) => candidate.productId === offer.productId)
  if (!line) return 0
  return clampMoney(line.unitPrice * line.quantity - offer.amount, line.unitPrice * line.quantity)
}

export type MarketingCartDiscount = {
  total: number
  labels: string[]
  freeDelivery: boolean
  tier: TierOutcome | null
  bundle: BundleMatch | null
  flashLines: number
  offer: number
  referral: number
}

/**
 * Assemble la remise marketing d'une commande, dans un ordre fixe :
 * flash (prix ligne, calculé avant) → paliers → pack → offre → parrainage.
 *
 * L'ordre compte : le palier porte sur le sous-total déjà remisé par les prix
 * flash, comme le seuil de livraison gratuite porte sur le panier remisé.
 */
export function computeMarketingDiscount(input: {
  lines: CartLine[]
  subtotal: number
  tierConfig?: Pick<MarketingConfig['tiers'], 'tiers' | 'freeDeliveryFrom'>
  bundles?: BundleDefinition[]
  offer?: { productId: string; amount: number } | null
  referralWelcome?: number
}): MarketingCartDiscount {
  const labels: string[] = []
  const subtotal = roundMoney(input.subtotal)

  const tier = input.tierConfig ? evaluateTiers(subtotal, input.tierConfig) : null
  let total = 0
  if (tier?.applied) {
    total += tier.amount
    labels.push(`Palier ${Math.round(tier.applied.pct)} % dès ${new Intl.NumberFormat('fr-FR').format(tier.applied.min)} F`)
  }

  const bundle = bestBundleMatch(input.lines, input.bundles || [])
  if (bundle) {
    total += bundle.discount
    labels.push(`Pack « ${bundle.bundle.name} »`)
  }

  const offer = offerDiscount(input.lines, input.offer || null)
  if (offer > 0) {
    total += offer
    labels.push('Prix convenu')
  }

  const referral = clampMoney(Number(input.referralWelcome) || 0, Math.max(0, subtotal - total))
  if (referral > 0) {
    total += referral
    labels.push('Remise de bienvenue parrainage')
  }

  return {
    total: clampMoney(total, subtotal),
    labels,
    freeDelivery: Boolean(tier?.freeDelivery),
    tier,
    bundle,
    flashLines: 0,
    offer,
    referral,
  }
}

/** Nombre de jours entiers entre deux dates (positif si `to` est après `from`). */
export function daysBetween(from: Date | string, to: Date | string): number {
  const start = new Date(from).getTime()
  const end = new Date(to).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  return Math.floor((end - start) / 86_400_000)
}

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 86_400_000)
}

/** Code court lisible : ni 0/O ni 1/I, pour qu'il se lise au téléphone. */
export function shortCode(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let index = 0; index < length; index += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return out
}

/* -------------------------------------------------------------------------- */
/* Messages rédigés par le vendeur                                            */
/* -------------------------------------------------------------------------- */

/**
 * Remplace les variables d'un message par leurs valeurs.
 *
 * Les variables sont écrites entre accolades (`{boutique}`, `{client}`,
 * `{remise}`, `{code}`, `{panier}`, `{produit}`, `{heure}`). Une variable
 * inconnue est laissée telle quelle : on préfère un message perfectible à un
 * message vide. Un texte vide retombe sur le défaut du système concerné, donc
 * couper un champ ne casse jamais un envoi.
 */
export function renderMessage(
  template: string | null | undefined,
  vars: Record<string, string | number | null | undefined>,
): string {
  const source = String(template || '').trim()
  if (!source) return ''
  return source.replace(/\{([a-z0-9_]+)\}/gi, (match, key: string) => {
    const value = vars[key]
    if (value === null || value === undefined) return match
    const text = String(value).trim()
    return text ? text : match
  })
}

/** Variables disponibles, dans l'ordre où elles sont proposées au vendeur. */
export const MESSAGE_VARIABLES = [
  { key: 'client', label: 'prénom / nom du client' },
  { key: 'boutique', label: 'nom de la boutique' },
  { key: 'remise', label: 'montant ou pourcentage de la remise' },
  { key: 'code', label: 'code du coupon' },
  { key: 'panier', label: 'nombre d’articles du panier' },
  { key: 'produit', label: 'nom du produit' },
  { key: 'heure', label: 'heure de fin de la vente flash' },
] as const
