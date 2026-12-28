'use client'

/**
 * Panneau « Marketing » du vendeur.
 *
 * Dix systèmes, chacun avec **son interrupteur** et **ses paramètres**. Rien ne
 * s'active tout seul : un système désactivé n'est jamais calculé dans une
 * commande, et le vendeur peut couper à tout moment.
 *
 * L'écran ne calcule aucun montant : il envoie des règles (seuils, pourcentages,
 * délais) au serveur, qui les borne et les applique.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarClock,
  Check,
  Clock,
  Copy,
  Gift,
  Link2,
  Loader2,
  MessageCircle,
  Megaphone,
  Package,
  QrCode,
  Repeat,
  Share2,
  Sparkles,
  Star,
  Store as StoreIcon,
  Tag,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react'
import {
  MARKETING_SYSTEMS,
  SYSTEM_META,
  formatFcfa,
  type MarketingConfig,
  type MarketingSystem,
} from '@/constants/marketing'
import type { MarketingSnapshot, OutboxItem } from '@/lib/marketing-server'
import { parsePhoneNumber } from '@/constants/countries'
import {
  answerOfferAction,
  createBundleAction,
  createFlashSaleAction,
  createReferralLinkAction,
  createShareLinkAction,
  getMarketingProductsAction,
  getMarketingSnapshotAction,
  getManualOutboxAction,
  getShareQrAction,
  markOutboxSentAction,
  saveMarketingSystemAction,
  setSubscriptionStatusAction,
  stopFlashSaleAction,
  toggleBundleAction,
} from '@/app/actions/marketing'

/* -------------------------------------------------------------------------- */
/* Description des champs, par système                                        */
/* -------------------------------------------------------------------------- */

type NumberField = {
  kind: 'number'
  key: string
  label: string
  suffix?: string
  min?: number
  max?: number
  step?: number
  help?: string
}

type BoolField = { kind: 'bool'; key: string; label: string; help?: string }

/** Texte rédigé par le vendeur (objet ou corps d'un message). */
type TextField = { kind: 'text'; key: string; label: string; long?: boolean; help?: string }

type Field = NumberField | BoolField | TextField

const FIELDS: Record<MarketingSystem, Field[]> = {
  referral: [
    {
      kind: 'number',
      key: 'rewardReferrer',
      label: 'Le parrain reçoit',
      suffix: 'F de remise',
      max: 20_000,
      step: 500,
      help: 'Versée en coupon, seulement quand le filleul a réellement payé.',
    },
    {
      kind: 'number',
      key: 'rewardReferee',
      label: 'Le filleul reçoit',
      suffix: 'F de remise',
      max: 20_000,
      step: 500,
      help: 'Déduite de sa première commande sur la boutique.',
    },
    {
      kind: 'number',
      key: 'maxPerMonth',
      label: 'Plafond de parrainages',
      suffix: 'par mois',
      min: 1,
      max: 50,
    },
    { kind: 'text', key: 'message.title', label: 'Objet du message au parrain' },
    {
      kind: 'text',
      key: 'message.body',
      label: 'Message au parrain',
      long: true,
      help: 'Variables : {client}, {boutique}, {remise}, {code}.',
    },
  ],
  share: [
    {
      kind: 'bool',
      key: 'printHint',
      label: 'Conseil d’impression et bouton « Imprimer la fiche »',
      help: 'Affiche la consigne flyer/comptoir et permet d’imprimer le QR avec l’adresse de la boutique.',
    },
  ],
  tiers: [
    {
      kind: 'number',
      key: 'freeDeliveryFrom',
      label: 'Livraison offerte à partir de',
      suffix: 'F (0 = jamais)',
      max: 5_000_000,
      step: 1_000,
      help: 'Un avantage qui se voit tout de suite et qui coûte peu.',
    },
  ],
  flash: [
    {
      kind: 'bool',
      key: 'notifyPush',
      label: 'Prévenir les clients au démarrage',
      help: 'Une notification par vente flash, aux clients qui ont accepté les nouvelles.',
    },
    { kind: 'text', key: 'message.title', label: 'Objet de l’annonce' },
    {
      kind: 'text',
      key: 'message.body',
      label: 'Annonce de la vente flash',
      long: true,
      help: 'Variables : {produit}, {remise}, {boutique}, {heure}.',
    },
  ],
  bundle: [
    {
      kind: 'number',
      key: 'maxSuggestions',
      label: 'Suggestions « souvent achetés ensemble »',
      suffix: 'articles',
      min: 1,
      max: 6,
    },
  ],
  offer: [
    {
      kind: 'number',
      key: 'minAmount',
      label: 'Négociation ouverte dès',
      suffix: 'F d’article',
      min: 1_000,
      max: 1_000_000,
      step: 1_000,
      help: 'En dessous, le marchandage coûte plus qu’il ne rapporte.',
    },
    {
      kind: 'number',
      key: 'minPctOfPrice',
      label: 'Offre minimale acceptée',
      suffix: '% du prix',
      min: 30,
      max: 100,
      help: 'Un client ne peut pas proposer moins que ce plancher.',
    },
    {
      kind: 'number',
      key: 'maxDiscountPct',
      label: 'Remise maximale consentie',
      suffix: '%',
      min: 5,
      max: 50,
    },
    {
      kind: 'number',
      key: 'expiresHours',
      label: 'Délai de réponse',
      suffix: 'heures',
      min: 2,
      max: 168,
      help: 'Passé ce délai, l’offre expire toute seule.',
    },
  ],
  reactivation: [
    { kind: 'bool', key: 'abandoned24h', label: 'Rappel 24 h après un panier abandonné' },
    {
      kind: 'bool',
      key: 'abandoned72h',
      label: 'Second rappel 72 h après, avec remise',
    },
    {
      kind: 'number',
      key: 'couponPct',
      label: 'Remise du second rappel',
      suffix: '%',
      min: 0,
      max: 20,
    },
    {
      kind: 'number',
      key: 'couponHours',
      label: 'Validité de cette remise',
      suffix: 'heures',
      min: 1,
      max: 168,
    },
    {
      kind: 'number',
      key: 'dormantDays',
      label: 'Client considéré dormant après',
      suffix: 'jours',
      min: 7,
      max: 365,
    },
    {
      kind: 'number',
      key: 'maxPerMonth',
      label: 'Messages maximum par client',
      suffix: 'par mois',
      min: 1,
      max: 10,
      help: 'Le plafond compte tous les systèmes confondus. On ne harcèle pas.',
    },
    { kind: 'text', key: 'message24h.title', label: 'Objet du rappel 24 h' },
    {
      kind: 'text',
      key: 'message24h.body',
      label: 'Rappel 24 h (sans remise)',
      long: true,
      help: 'Variables : {client}, {panier}, {boutique}.',
    },
    { kind: 'text', key: 'message72h.title', label: 'Objet du second rappel' },
    {
      kind: 'text',
      key: 'message72h.body',
      label: 'Second rappel 72 h (avec remise)',
      long: true,
      help: 'Variables : {client}, {remise}, {code}, {boutique}.',
    },
    { kind: 'text', key: 'messageDormant.title', label: 'Objet de la relance client dormant' },
    {
      kind: 'text',
      key: 'messageDormant.body',
      label: 'Relance client dormant',
      long: true,
      help: 'Variables : {boutique}.',
    },
  ],
  reviews: [
    {
      kind: 'number',
      key: 'delayDays',
      label: 'Demande d’avis',
      suffix: 'jours après livraison',
      min: 0,
      max: 30,
    },
    {
      kind: 'number',
      key: 'rewardAmount',
      label: 'Remerciement',
      suffix: 'F de remise',
      max: 10_000,
      step: 500,
      help: '0 = pas de récompense. Toujours un coupon, jamais d’espèces.',
    },
    {
      kind: 'number',
      key: 'rewardExpiresDays',
      label: 'Validité du remerciement',
      suffix: 'jours',
      min: 7,
      max: 365,
    },
    { kind: 'text', key: 'message.title', label: 'Objet de la demande d’avis' },
    {
      kind: 'text',
      key: 'message.body',
      label: 'Demande d’avis',
      long: true,
      help: 'Variables : {client}, {boutique}, {remise}, {code}.',
    },
  ],
  vip: [
    {
      kind: 'number',
      key: 'minOrders',
      label: 'Client VIP dès',
      suffix: 'commandes payées',
      min: 1,
      max: 50,
    },
    {
      kind: 'number',
      key: 'minSpent',
      label: '… ou dès',
      suffix: 'F dépensés',
      max: 10_000_000,
      step: 5_000,
    },
    {
      kind: 'number',
      key: 'earlyAccessHours',
      label: 'Accès anticipé aux ventes flash',
      suffix: 'heures avant les autres',
      max: 168,
    },
  ],
  subscription: [
    {
      kind: 'number',
      key: 'discountPct',
      label: 'Remise d’engagement',
      suffix: '%',
      min: 0,
      max: 20,
      help: 'Appliquée automatiquement à chaque réachat.',
    },
    {
      kind: 'number',
      key: 'defaultInterval',
      label: 'Rythme par défaut',
      suffix: 'jours',
      min: 7,
      max: 90,
    },
    { kind: 'text', key: 'message.title', label: 'Objet du rappel d’abonnement' },
    {
      kind: 'text',
      key: 'message.body',
      label: 'Rappel d’abonnement',
      long: true,
      help: 'Variables : {produit}, {boutique}.',
    },
  ],
}

const SYSTEM_ICONS: Record<MarketingSystem, typeof Gift> = {
  referral: Gift,
  share: Share2,
  tiers: TrendingUp,
  flash: Clock,
  bundle: Package,
  offer: Tag,
  reactivation: Megaphone,
  reviews: Star,
  vip: Trophy,
  subscription: Repeat,
}

/* -------------------------------------------------------------------------- */
/* Petits éléments d'interface                                                */
/* -------------------------------------------------------------------------- */

function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
        checked ? 'bg-emerald-600' : 'bg-stone-300'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
          checked ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-stone-50 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-stone-400">{label}</p>
      <p className="text-sm font-semibold text-stone-900">{value}</p>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Panneau                                                                    */
/* -------------------------------------------------------------------------- */

export default function MarketingPanel({ storeId }: { storeId: string }) {
  const [snapshot, setSnapshot] = useState<MarketingSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<MarketingSystem | null>(null)
  const [saved, setSaved] = useState<MarketingSystem | null>(null)
  const [drafts, setDrafts] = useState<Record<string, unknown>>({})

  /*
   * Aucun état n'est posé avant le premier `await` : le chargement initial
   * part avec `loading = true`, et les rechargements (après un enregistrement)
   * se contentent de remplacer les données sans clignotement.
   */
  const load = useCallback(async () => {
    const result = await getMarketingSnapshotAction(storeId)
    if (result.success) {
      setSnapshot(result.snapshot)
      setDrafts({})
      setError(null)
    } else {
      setError(result.error)
    }
    setLoading(false)
  }, [storeId])

  useEffect(() => {
    // Le premier chargement sort du corps de l'effet (une frame plus tard) :
    // aucun état n'est posé pendant le rendu de montage.
    const frame = requestAnimationFrame(() => {
      void load()
    })
    return () => cancelAnimationFrame(frame)
  }, [load])

  const value = useCallback(
    (system: MarketingSystem, key: string): unknown => {
      const draft = drafts[`${system}.${key}`]
      if (draft !== undefined) return draft
      const config = snapshot?.settings[system].config as unknown as Record<string, unknown> | undefined
      // Les clés de message sont imbriquées (`message.body`) : on les lit dans
      // l'objet plutôt que de les chercher à la racine.
      if (!key.includes('.')) return config?.[key]
      const [group, field] = key.split('.')
      const nested = config?.[group] as Record<string, unknown> | undefined
      return nested?.[field]
    },
    [drafts, snapshot],
  )

  const setValue = (system: MarketingSystem, key: string, next: unknown) => {
    setDrafts((current) => ({ ...current, [`${system}.${key}`]: next }))
  }

  const save = async (system: MarketingSystem, enabledOverride?: boolean) => {
    if (!snapshot) return
    setSaving(system)
    setSaved(null)
    setError(null)

    const config: Record<string, unknown> = {
      ...(snapshot.settings[system].config as unknown as Record<string, unknown>),
    }
    for (const field of FIELDS[system]) {
      const next = value(system, field.key)
      if (next === undefined) continue
      if (!field.key.includes('.')) {
        config[field.key] = next
        continue
      }
      const [group, key] = field.key.split('.')
      const nested = {
        ...((config[group] as Record<string, unknown> | undefined) || {}),
      }
      nested[key] = next
      config[group] = nested
    }

    const result = await saveMarketingSystemAction({
      storeId,
      system,
      enabled: enabledOverride ?? snapshot.settings[system].enabled,
      config,
    })
    setSaving(null)
    if (result.success) {
      setSaved(system)
      await load()
      setTimeout(() => setSaved(null), 2000)
    } else {
      setError(result.error)
    }
  }

  const activeCount = useMemo(
    () =>
      snapshot
        ? Object.values(snapshot.settings).filter((state) => state.enabled).length
        : 0,
    [snapshot],
  )

  if (loading && !snapshot) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-500">
        <Loader2 size={16} className="animate-spin spinner-always" />
        Chargement de vos réglages marketing…
      </div>
    )
  }

  if (!snapshot) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error || 'Impossible de charger les réglages marketing.'}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Bandeau d'ensemble */}
      <div className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900">
              <Sparkles size={18} className="text-emerald-600" />
              Marketing
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              {activeCount} système{activeCount > 1 ? 's' : ''} actif{activeCount > 1 ? 's' : ''} sur 10.
              Chacun se coupe d’un tap, et rien ne part sans votre accord.
            </p>
          </div>
          {snapshot.storeSlug ? (
            <a
              href={`/store/${snapshot.storeSlug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <StoreIcon size={14} /> Voir ma boutique
            </a>
          ) : null}
        </div>
        {error ? <p className="mt-3 text-xs font-medium text-red-600">{error}</p> : null}
      </div>

      {/* Les dix systèmes */}
      <div className="grid gap-4 lg:grid-cols-2">
        {MARKETING_SYSTEMS.map((systemId) => SYSTEM_META[systemId]).map((meta) => {
          const state = snapshot.settings[meta.id]
          const stats = snapshot.stats[meta.id]
          const Icon = SYSTEM_ICONS[meta.id]
          const fields = FIELDS[meta.id]
          const isSaving = saving === meta.id

          return (
            <section
              key={meta.id}
              className={`rounded-2xl border bg-white p-4 shadow-sm transition sm:p-5 ${
                state.enabled ? 'border-emerald-200' : 'border-stone-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-0.5 rounded-lg p-1.5 ${
                      state.enabled ? 'bg-emerald-50 text-emerald-600' : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    <Icon size={16} />
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                      {meta.order}. {meta.lever}
                    </p>
                    <h3 className="text-sm font-semibold text-stone-900">{meta.title}</h3>
                    <p className="mt-0.5 text-xs text-stone-500">{meta.tagline}</p>
                  </div>
                </div>
                <Switch
                  checked={state.enabled}
                  label={`Activer ${meta.title}`}
                  disabled={isSaving}
                  onChange={(next) => {
                    setSnapshot((current) =>
                      current
                        ? {
                            ...current,
                            settings: {
                              ...current.settings,
                              [meta.id]: { ...current.settings[meta.id], enabled: next },
                            },
                          }
                        : current,
                    )
                    void save(meta.id, next)
                  }}
                />
              </div>

              <p className="mt-3 text-xs leading-relaxed text-stone-600">{meta.benefit}</p>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <Stat label="Visites" value={stats.visits} />
                <Stat label="Commandes" value={stats.orders} />
                <Stat label="CA remisé" value={formatFcfa(stats.revenue)} />
              </div>

              <div className="mt-3 space-y-2.5">
                {fields.map((field) => {
                  if (field.kind === 'bool') {
                    const checked = Boolean(value(meta.id, field.key))
                    return (
                      <label key={field.key} className="flex items-start justify-between gap-3 text-xs">
                        <span>
                          <span className="font-medium text-stone-700">{field.label}</span>
                          {field.help ? (
                            <span className="block text-[11px] text-stone-400">{field.help}</span>
                          ) : null}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => setValue(meta.id, field.key, event.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-stone-300 text-emerald-600"
                        />
                      </label>
                    )
                  }
                  if (field.kind === 'text') {
                    const text = String(value(meta.id, field.key) ?? '')
                    return (
                      <label key={field.key} className="block text-xs">
                        <span className="font-medium text-stone-700">{field.label}</span>
                        {field.long ? (
                          <textarea
                            value={text}
                            rows={3}
                            maxLength={400}
                            onChange={(event) => setValue(meta.id, field.key, event.target.value)}
                            className="mt-1 w-full resize-y rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm leading-relaxed text-stone-900 focus:border-stone-400 focus:outline-none"
                          />
                        ) : (
                          <input
                            type="text"
                            value={text}
                            maxLength={90}
                            onChange={(event) => setValue(meta.id, field.key, event.target.value)}
                            className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm text-stone-900 focus:border-stone-400 focus:outline-none"
                          />
                        )}
                        {field.help ? (
                          <span className="mt-0.5 block text-[11px] text-stone-400">{field.help}</span>
                        ) : null}
                      </label>
                    )
                  }

                  const raw = value(meta.id, field.key)
                  return (
                    <label key={field.key} className="block text-xs">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-stone-700">{field.label}</span>
                        {field.suffix ? (
                          <span className="text-[11px] text-stone-400">{field.suffix}</span>
                        ) : null}
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={RawValue(raw)}
                        min={field.min}
                        max={field.max}
                        step={field.step || 1}
                        onChange={(event) =>
                          setValue(meta.id, field.key, Number(event.target.value || 0))
                        }
                        className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-sm text-stone-900 focus:border-stone-400 focus:outline-none"
                      />
                      {field.help ? (
                        <span className="mt-0.5 block text-[11px] text-stone-400">{field.help}</span>
                      ) : null}
                    </label>
                  )
                })}

                {meta.id === 'reactivation' ? (
                  <div className="rounded-xl bg-stone-50 px-3 py-2 text-[11px] leading-relaxed text-stone-600">
                    <span className="font-semibold text-stone-900">
                      {snapshot.cartTraps.open} panier{snapshot.cartTraps.open > 1 ? 's' : ''}
                    </span>{' '}
                    abandonné{snapshot.cartTraps.open > 1 ? 's' : ''} en attente ·{' '}
                    {snapshot.cartTraps.reminded} rappel{snapshot.cartTraps.reminded > 1 ? 's' : ''} envoyé
                    {snapshot.cartTraps.reminded > 1 ? 's' : ''} · {snapshot.cartTraps.converted} récupéré
                    {snapshot.cartTraps.converted > 1 ? 's' : ''}.
                    <span className="mt-0.5 block text-stone-400">
                      Un panier est mémorisé dès qu’un client saisit son numéro au tunnel de commande.
                    </span>
                  </div>
                ) : null}

                {meta.id === 'reactivation' ? (
                  <OutboxBlock storeId={storeId} kinds={['cart', 'dormant']} />
                ) : null}

                {meta.id === 'tiers' ? (
                  <TierEditor
                    tiers={(snapshot.settings.tiers.config as MarketingConfig['tiers']).tiers}
                    draftKeyPrefix="tiers.tier"
                    drafts={drafts}
                    onChange={(next) => {
                      setDrafts((current) => ({ ...current, 'tiers.tiers': next }))
                    }}
                  />
                ) : null}

                {meta.id === 'share' ? (
                  <ShareBlock
                    storeSlug={snapshot.storeSlug}
                    links={snapshot.links}
                    printHint={Boolean(
                      (snapshot.settings.share.config as MarketingConfig['share']).printHint,
                    )}
                    onDone={load}
                  />
                ) : null}

                {meta.id === 'referral' ? (
                  <ReferralBlock
                    storeSlug={snapshot.storeSlug}
                    referrals={snapshot.referrals}
                    onDone={load}
                  />
                ) : null}

                {meta.id === 'flash' ? (
                  <FlashBlock
                    storeId={storeId}
                    sales={snapshot.flashSales}
                    onDone={load}
                  />
                ) : null}

                {meta.id === 'bundle' ? (
                  <BundleBlock storeId={storeId} bundles={snapshot.bundles} onDone={load} />
                ) : null}

                {meta.id === 'offer' ? (
                  <OfferBlock offers={snapshot.offers} onDone={load} />
                ) : null}

                {meta.id === 'subscription' ? (
                  <SubscriptionBlock subscriptions={snapshot.subscriptions} onDone={load} />
                ) : null}

                {meta.id === 'reviews' ? (
                  <OutboxBlock storeId={storeId} kinds={['review']} />
                ) : null}

                {meta.id === 'vip' ? <VipBlock customers={snapshot.vip} /> : null}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-stone-400">
                  {state.enabled ? 'Actif — appliqué dès la prochaine commande.' : 'Inactif : rien n’est calculé.'}
                </span>
                <button
                  type="button"
                  onClick={() => void save(meta.id)}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2e3236] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#454b52] disabled:opacity-60"
                >
                  {isSaving ? (
                    <Loader2 size={13} className="animate-spin spinner-always" />
                  ) : saved === meta.id ? (
                    <Check size={13} />
                  ) : null}
                  {isSaving ? 'Enregistrement…' : saved === meta.id ? 'Enregistré' : 'Enregistrer'}
                </button>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

/** Un champ vide (0) doit rester saisissable : on affiche 0, jamais « NaN ». */
function RawValue(raw: unknown): number | string {
  if (raw === null || raw === undefined || raw === '') return 0
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

/* -------------------------------------------------------------------------- */
/* Paliers                                                                    */
/* -------------------------------------------------------------------------- */

function TierEditor({
  tiers,
  drafts,
  onChange,
}: {
  tiers: Array<{ min: number; pct: number }>
  draftKeyPrefix: string
  drafts: Record<string, unknown>
  onChange: (next: Array<{ min: number; pct: number }>) => void
}) {
  const draft = drafts['tiers.tiers'] as Array<{ min: number; pct: number }> | undefined
  const rows = draft || tiers || []

  const update = (index: number, patch: Partial<{ min: number; pct: number }>) => {
    const next = rows.map((row, position) => (position === index ? { ...row, ...patch } : row))
    onChange(next)
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
        Paliers du panier
      </p>
      <div className="space-y-1.5">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <span className="w-8 text-[11px] text-stone-400">#{index + 1}</span>
            <input
              type="number"
              value={row.min}
              min={1000}
              step={1000}
              onChange={(event) => update(index, { min: Number(event.target.value || 0) })}
              className="w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
              aria-label={`Seuil du palier ${index + 1}`}
            />
            <span className="text-[11px] text-stone-400">F →</span>
            <input
              type="number"
              value={row.pct}
              min={0}
              max={30}
              onChange={(event) => update(index, { pct: Number(event.target.value || 0) })}
              className="w-16 rounded-lg border border-stone-200 px-2 py-1 text-xs"
              aria-label={`Remise du palier ${index + 1}`}
            />
            <span className="text-[11px] text-stone-400">%</span>
            {rows.length > 1 ? (
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, position) => position !== index))}
                className="rounded p-1 text-stone-400 hover:text-red-600"
                aria-label="Retirer ce palier"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {rows.length < 3 ? (
        <button
          type="button"
          onClick={() => onChange([...rows, { min: 30_000, pct: 15 }])}
          className="mt-1.5 text-[11px] font-semibold text-emerald-700 hover:underline"
        >
          + Ajouter un palier
        </button>
      ) : null}
      <p className="mt-1 text-[11px] text-stone-400">
        Seuils sur le sous-total du panier, remises appliquées côté serveur.
      </p>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Vitrine et QR                                                              */
/* -------------------------------------------------------------------------- */

function ShareBlock({
  storeSlug,
  links,
  printHint,
  onDone,
}: {
  storeSlug: string
  links: MarketingSnapshot['links']
  /** Réglage « conseil d'impression » : coupe le rappel ET le bouton d'impression. */
  printHint: boolean
  onDone: () => Promise<void>
}) {
  const [qr, setQr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    // Différé d'une frame : l'origine n'existe pas au rendu serveur, et la
    // poser hors du corps de l'effet évite un rendu en cascade au montage.
    const frame = requestAnimationFrame(() => setOrigin(window.location.origin))
    return () => cancelAnimationFrame(frame)
  }, [])

  const storeUrl = storeSlug ? `${origin}/store/${storeSlug}` : ''

  const makeLink = async (channel: string) => {
    setBusy(true)
    await createShareLinkAction({ channel })
    await onDone()
    setBusy(false)
  }

  const showQr = async () => {
    setBusy(true)
    const result = await getShareQrAction(storeUrl)
    setBusy(false)
    if (result.success) setQr(result.dataUrl)
  }

  /**
   * Impression du QR : ouvre une petite page autonome (QR + adresse + consigne)
   * et lance l'impression. C'est le geste réel du vendeur — un flyer, un
   * autocollant de comptoir — pas un simple bouton décoratif.
   */
  const printCard = () => {
    if (!qr || typeof window === 'undefined') return
    const sheet = window.open('', '_blank', 'width=640,height=800')
    if (!sheet) return
    sheet.document.write(
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>QR ${storeSlug}</title>` +
        `<style>body{font-family:system-ui,sans-serif;margin:0;padding:32px;text-align:center;color:#1c1917}` +
        `h1{font-size:20px;margin:0 0 4px}p{margin:4px 0;font-size:13px;color:#57534e}` +
        `img{width:320px;height:320px;margin:20px auto;display:block}</style></head><body>` +
        `<h1>${storeSlug}</h1><p>Scannez pour voir la boutique</p>` +
        `<img src="${qr}" alt="QR code" /><p>${storeUrl}</p>` +
        `<p>Commandez en ligne, payez à la livraison.</p></body></html>`,
    )
    sheet.document.close()
    sheet.focus()
    setTimeout(() => sheet.print(), 350)
  }

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(url)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      // Presse-papiers refusé : le lien reste sélectionnable à l'écran.
    }
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => void showQr()}
          disabled={busy || !storeUrl}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          <QrCode size={12} /> QR de la vitrine
        </button>
        {['statut', 'flyer', 'lien'].map((channel) => (
          <button
            key={channel}
            type="button"
            onClick={() => void makeLink(channel)}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
          >
            <Link2 size={12} /> {channel === 'statut' ? 'Statut WhatsApp' : channel === 'flyer' ? 'Flyer' : 'Lien simple'}
          </button>
        ))}
      </div>

      {qr ? (
        <div className="mt-2 flex items-start gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code de la vitrine" className="h-28 w-28 rounded-lg border border-stone-200" />
          <div className="min-w-0 text-[11px] leading-relaxed text-stone-500">
            {printHint ? (
              <p>
                Imprimez-le sur un flyer, collez-le sur le comptoir ou le camion. Chaque visite
                arrive avec son code, donc vous savez ce qui a marché.
              </p>
            ) : null}
            {printHint ? (
              <button
                type="button"
                onClick={printCard}
                className="mt-1 inline-flex items-center gap-1 rounded border border-stone-200 px-1.5 py-0.5 font-semibold text-stone-700 hover:bg-stone-50"
              >
                <QrCode size={11} /> Imprimer la fiche
              </button>
            ) : null}
            <a
              href={qr}
              download={`qr-${storeSlug || 'boutique'}.png`}
              className="mt-1 inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              Télécharger le QR (PNG)
            </a>
          </div>
        </div>
      ) : null}

      <div className="mt-2 space-y-1">
        {links.map((link) => {
          const url = `${origin}/store/${storeSlug}?s=${link.code}`
          return (
            <div key={link.id} className="rounded-lg border border-stone-100 px-2 py-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-semibold text-stone-800">{link.label}</span>
                <span className="shrink-0 text-stone-500">
                  {link.visits} visite{link.visits > 1 ? 's' : ''} · {link.orders} commande
                  {link.orders > 1 ? 's' : ''}
                </span>
              </div>
              {/* L'adresse est affichée en clair : un lien qu'on ne voit pas
                  n'est jamais partagé. */}
              <p className="mt-0.5 select-all break-all font-mono text-[10px] text-stone-500">{url}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => void copy(url)}
                  className="inline-flex items-center gap-1 rounded border border-stone-200 px-1.5 py-0.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
                >
                  {copied === url ? <Check size={11} /> : <Copy size={11} />} {copied === url ? 'Copié' : 'Copier'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${link.label} : ${url}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <Share2 size={11} /> WhatsApp
                </a>
              </div>
            </div>
          )
        })}
        {links.length === 0 ? (
          <p className="text-[11px] text-stone-400">Aucun lien encore créé.</p>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Parrainage                                                                 */
/* -------------------------------------------------------------------------- */

function ReferralBlock({
  storeSlug,
  referrals,
  onDone,
}: {
  storeSlug: string
  referrals: MarketingSnapshot['referrals']
  onDone: () => Promise<void>
}) {
  const [code, setCode] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    const frame = requestAnimationFrame(() => setOrigin(window.location.origin))
    return () => cancelAnimationFrame(frame)
  }, [])

  const create = async () => {
    const result = await createReferralLinkAction({})
    if (result.success) setCode(result.code)
    await onDone()
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          Mon lien de parrainage
        </p>
        <button
          type="button"
          onClick={() => void create()}
          className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          {code ? 'Actualiser' : 'Créer mon lien'}
        </button>
      </div>
      {code ? (
        <p className="mt-1 break-all rounded bg-stone-50 px-2 py-1 font-mono text-[11px] text-stone-700">
          {origin}/store/{storeSlug}?p={code}
        </p>
      ) : null}
      <div className="mt-2 space-y-1">
        {referrals.slice(0, 6).map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-stone-600">
              {row.referrer} → {row.referee}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-semibold ${
                row.status === 'REWARDED'
                  ? 'bg-emerald-50 text-emerald-700'
                  : row.status === 'QUALIFIED'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-stone-100 text-stone-500'
              }`}
            >
              {row.status === 'REWARDED'
                ? `Récompensé ${formatFcfa(row.reward)}`
                : row.status === 'QUALIFIED'
                  ? 'À récompenser'
                  : 'En attente'}
            </span>
          </div>
        ))}
        {referrals.length === 0 ? (
          <p className="text-[11px] text-stone-400">
            Aucun parrainage pour l’instant. Le lien est à partager après une commande réussie.
          </p>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Ventes flash                                                               */
/* -------------------------------------------------------------------------- */

function FlashBlock({
  storeId,
  sales,
  onDone,
}: {
  storeId: string
  sales: MarketingSnapshot['flashSales']
  onDone: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [products, setProducts] = useState<Array<{ id: string; name: string; price: number }>>([])
  const [title, setTitle] = useState('Vente flash')
  const [pct, setPct] = useState(20)
  const [hours, setHours] = useState(4)
  const [maxItems, setMaxItems] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const openForm = async () => {
    setOpen(true)
    if (products.length === 0) {
      const result = await getMarketingProductsAction(storeId)
      if (result.success) setProducts(result.products)
    }
  }

  const submit = async () => {
    setBusy(true)
    setError(null)
    const now = new Date()
    const ends = new Date(now.getTime() + Math.max(1, hours) * 3_600_000)
    const result = await createFlashSaleAction({
      storeId,
      title,
      discountPct: pct,
      startsAt: now.toISOString(),
      endsAt: ends.toISOString(),
      maxItems,
      productIds: selected,
    })
    setBusy(false)
    if (result.success) {
      setOpen(false)
      setSelected([])
      await onDone()
    } else {
      setError(result.error)
    }
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          Ventes programmées
        </p>
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : void openForm())}
          className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          {open ? 'Fermer' : '+ Nouvelle vente'}
        </button>
      </div>

      {open ? (
        <div className="mt-2 space-y-1.5">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Titre affiché"
            className="w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
          />
          <div className="flex gap-1.5">
            <label className="flex-1 text-[11px] text-stone-500">
              Remise %
              <input
                type="number"
                min={1}
                max={50}
                value={pct}
                onChange={(event) => setPct(Number(event.target.value || 0))}
                className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
              />
            </label>
            <label className="flex-1 text-[11px] text-stone-500">
              Durée (h)
              <input
                type="number"
                min={1}
                max={504}
                value={hours}
                onChange={(event) => setHours(Number(event.target.value || 0))}
                className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
              />
            </label>
            <label className="flex-1 text-[11px] text-stone-500">
              Stock (0 = libre)
              <input
                type="number"
                min={0}
                value={maxItems}
                onChange={(event) => setMaxItems(Number(event.target.value || 0))}
                className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
              />
            </label>
          </div>
          <div className="max-h-32 overflow-y-auto rounded-lg border border-stone-100 p-1">
            {products.map((product) => (
              <label key={product.id} className="flex items-center gap-2 px-1 py-0.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={selected.includes(product.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, product.id]
                        : current.filter((id) => id !== product.id),
                    )
                  }
                />
                <span className="truncate">{product.name}</span>
                <span className="ml-auto text-stone-400">{formatFcfa(product.price)}</span>
              </label>
            ))}
            {products.length === 0 ? (
              <p className="p-1 text-[11px] text-stone-400">Aucun article à mettre en avant.</p>
            ) : null}
          </div>
          {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || selected.length === 0}
            className="w-full rounded-lg bg-[#2e3236] py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Programmation…' : 'Programmer'}
          </button>
        </div>
      ) : null}

      <div className="mt-2 space-y-1">
        {sales.slice(0, 5).map((sale) => (
          <div key={sale.id} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-stone-600">
              {sale.title} · −{sale.discountPct} % ·{' '}
              {new Date(sale.endsAt).toLocaleString('fr-FR', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            {sale.status === 'RUNNING' ? (
              <button
                type="button"
                onClick={async () => {
                  await stopFlashSaleAction({ storeId, flashId: sale.id })
                  await onDone()
                }}
                className="rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-600 hover:bg-red-50 hover:text-red-700"
              >
                Arrêter
              </button>
            ) : (
              <span className="text-stone-400">{sale.status === 'SCHEDULED' ? 'Programmée' : 'Terminée'}</span>
            )}
          </div>
        ))}
        {sales.length === 0 ? <p className="text-[11px] text-stone-400">Aucune vente flash.</p> : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Packs                                                                      */
/* -------------------------------------------------------------------------- */

function BundleBlock({
  storeId,
  bundles,
  onDone,
}: {
  storeId: string
  bundles: MarketingSnapshot['bundles']
  onDone: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [products, setProducts] = useState<Array<{ id: string; name: string; price: number }>>([])
  const [name, setName] = useState('')
  const [price, setPrice] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const openForm = async () => {
    setOpen(true)
    if (products.length === 0) {
      const result = await getMarketingProductsAction(storeId)
      if (result.success) setProducts(result.products)
    }
  }

  const total = useMemo(
    () => products.filter((product) => selected.includes(product.id)).reduce((sum, product) => sum + product.price, 0),
    [products, selected],
  )

  const submit = async () => {
    setBusy(true)
    setError(null)
    const result = await createBundleAction({ storeId, name, price, productIds: selected })
    setBusy(false)
    if (result.success) {
      setOpen(false)
      setName('')
      setSelected([])
      setPrice(0)
      await onDone()
    } else {
      setError(result.error)
    }
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">Packs</p>
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : void openForm())}
          className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          {open ? 'Fermer' : '+ Nouveau pack'}
        </button>
      </div>

      {open ? (
        <div className="mt-2 space-y-1.5">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nom du pack (ex. Tenue bureau)"
            className="w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
          />
          <div className="max-h-32 overflow-y-auto rounded-lg border border-stone-100 p-1">
            {products.map((product) => (
              <label key={product.id} className="flex items-center gap-2 px-1 py-0.5 text-[11px]">
                <input
                  type="checkbox"
                  checked={selected.includes(product.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, product.id]
                        : current.filter((id) => id !== product.id),
                    )
                  }
                />
                <span className="truncate">{product.name}</span>
                <span className="ml-auto text-stone-400">{formatFcfa(product.price)}</span>
              </label>
            ))}
          </div>
          <label className="block text-[11px] text-stone-500">
            Prix du pack {total > 0 ? `(séparément : ${formatFcfa(total)})` : ''}
            <input
              type="number"
              value={price}
              min={0}
              onChange={(event) => setPrice(Number(event.target.value || 0))}
              className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
            />
          </label>
          {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy || selected.length < 2}
            className="w-full rounded-lg bg-[#2e3236] py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Création…' : 'Créer le pack'}
          </button>
        </div>
      ) : null}

      <div className="mt-2 space-y-1">
        {bundles.slice(0, 5).map((bundle) => (
          <div key={bundle.id} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-stone-600">
              {bundle.name} · {formatFcfa(bundle.price)}{' '}
              <span className="text-stone-400 line-through">{formatFcfa(bundle.fullValue)}</span>
            </span>
            <button
              type="button"
              onClick={async () => {
                await toggleBundleAction({ storeId, bundleId: bundle.id, active: !bundle.active })
                await onDone()
              }}
              className={`rounded px-1.5 py-0.5 font-semibold ${
                bundle.active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'
              }`}
            >
              {bundle.active ? 'Actif' : 'Inactif'}
            </button>
          </div>
        ))}
        {bundles.length === 0 ? <p className="text-[11px] text-stone-400">Aucun pack.</p> : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Offres                                                                     */
/* -------------------------------------------------------------------------- */

function OfferBlock({
  offers,
  onDone,
}: {
  offers: MarketingSnapshot['offers']
  onDone: () => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [counter, setCounter] = useState<Record<string, number>>({})
  const pending = offers.filter((offer) => ['PENDING', 'COUNTERED'].includes(offer.status))

  const answer = async (offerId: string, action: 'ACCEPT' | 'REFUSE' | 'COUNTER') => {
    setBusy(offerId)
    await answerOfferAction({
      offerId,
      action,
      counterAmount: action === 'COUNTER' ? counter[offerId] : undefined,
    })
    setBusy(null)
    await onDone()
  }

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
        Offres à traiter ({pending.length})
      </p>
      <div className="mt-1.5 space-y-2">
        {pending.slice(0, 5).map((offer) => (
          <div key={offer.id} className="rounded-lg border border-stone-100 p-2">
            <p className="text-[11px] text-stone-700">
              <span className="font-semibold">{offer.product}</span> · affiché {formatFcfa(offer.price)}
            </p>
            <p className="text-[11px] text-stone-500">
              {offer.phone} propose <span className="font-semibold text-stone-800">{formatFcfa(offer.amount)}</span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={busy === offer.id}
                onClick={() => void answer(offer.id, 'ACCEPT')}
                className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white disabled:opacity-50"
              >
                Accepter
              </button>
              <button
                type="button"
                disabled={busy === offer.id}
                onClick={() => void answer(offer.id, 'REFUSE')}
                className="rounded bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600 disabled:opacity-50"
              >
                Refuser
              </button>
              <input
                type="number"
                placeholder="Contre-offre"
                value={counter[offer.id] || ''}
                onChange={(event) =>
                  setCounter((current) => ({ ...current, [offer.id]: Number(event.target.value || 0) }))
                }
                className="w-24 rounded border border-stone-200 px-1.5 py-0.5 text-[11px]"
              />
              <button
                type="button"
                disabled={busy === offer.id || !counter[offer.id]}
                onClick={() => void answer(offer.id, 'COUNTER')}
                className="rounded bg-[#2e3236] px-2 py-0.5 text-[11px] font-semibold text-white disabled:opacity-50"
              >
                Proposer
              </button>
            </div>
          </div>
        ))}
        {pending.length === 0 ? (
          <p className="text-[11px] text-stone-400">
            Aucune offre en attente. Le bouton « Proposer un prix » apparaît sur vos articles
            au-dessus du seuil réglé.
          </p>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Abonnements                                                                */
/* -------------------------------------------------------------------------- */

function SubscriptionBlock({
  subscriptions,
  onDone,
}: {
  subscriptions: MarketingSnapshot['subscriptions']
  onDone: () => Promise<void>
}) {
  const active = subscriptions.filter((row) => row.status === 'ACTIVE')

  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
          Abonnés ({active.length})
        </p>
        <CalendarClock size={12} className="text-stone-400" />
      </div>
      <div className="mt-1.5 space-y-1">
        {active.slice(0, 6).map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-stone-600">
              {row.product} × {row.quantity} · {row.phone}
            </span>
            <span className="flex items-center gap-1">
              <span className="text-stone-400">
                {new Date(row.nextDate).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await setSubscriptionStatusAction({
                    subscriptionId: row.id,
                    status: 'PAUSED',
                  })
                  await onDone()
                }}
                className="rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-600 hover:bg-amber-50 hover:text-amber-700"
              >
                Pause
              </button>
            </span>
          </div>
        ))}
        {active.length === 0 ? (
          <p className="text-[11px] text-stone-400">
            Aucun abonné. Le bouton « Chaque mois » s’affiche sur chaque fiche produit.
          </p>
        ) : null}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* VIP                                                                        */
/* -------------------------------------------------------------------------- */

function VipBlock({ customers }: { customers: MarketingSnapshot['vip'] }) {
  return (
    <div className="rounded-xl border border-dashed border-stone-200 p-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
        Meilleurs clients ({customers.length})
      </p>
      <div className="mt-1.5 space-y-1">
        {customers.slice(0, 5).map((customer) => (
          <div key={customer.phone} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-stone-600">{customer.phone}</span>
            <span className="text-stone-500">
              {customer.orders} cmd · {formatFcfa(customer.spent)}
            </span>
          </div>
        ))}
        {customers.length === 0 ? (
          <p className="text-[11px] text-stone-400">Aucun client encore éligible.</p>
        ) : null}
      </div>
    </div>
  )
}


/* -------------------------------------------------------------------------- */
/* File d'envoi WhatsApp                                                      */
/* -------------------------------------------------------------------------- */

const OUTBOX_KIND_LABEL: Record<OutboxItem['kind'], string> = {
  cart: 'Panier abandonné',
  dormant: 'Client pas revenu',
  review: 'Demande d’avis',
}

/**
 * Messages prêts à envoyer depuis le WhatsApp du vendeur.
 *
 * C'est la pièce qui manquait : le système écrit le bon message au bon client,
 * mais c'est un humain qui l'envoie — donc ni gabarit Meta à faire valider, ni
 * coût par conversation. Une fois envoyé, le message est marqué pour que la
 * relance automatique ne double pas.
 */
function OutboxBlock({
  storeId,
  kinds,
}: {
  storeId: string
  kinds: Array<OutboxItem['kind']>
}) {
  const [items, setItems] = useState<OutboxItem[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // La liste des types arrive en tableau littéral : on la réduit à une clé
  // stable, sinon le `useCallback` change à chaque rendu et l'effet recharge
  // en boucle.
  const kindKey = kinds.join(',')

  const load = useCallback(async () => {
    const result = await getManualOutboxAction(storeId)
    if (!result.success || !result.outbox) {
      setItems([])
      return
    }
    const wanted = kindKey.split(',')
    const all = [...result.outbox.carts, ...result.outbox.dormant, ...result.outbox.reviews]
    setItems(all.filter((item) => wanted.includes(item.kind)))
  }, [storeId, kindKey])

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void load()
    })
    return () => cancelAnimationFrame(frame)
  }, [load])

  const markSent = async (item: OutboxItem) => {
    setBusy(item.id)
    await markOutboxSentAction({ storeId, kind: item.kind, id: item.id, phone: item.phone })
    await load()
    setBusy(null)
  }

  if (items === null) {
    return (
      <p className="rounded-xl border border-dashed border-stone-200 px-3 py-2 text-[11px] text-stone-400">
        Recherche des clients à relancer…
      </p>
    )
  }

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-stone-200 px-3 py-2 text-[11px] text-stone-500">
        Personne à relancer pour l’instant. Dès qu’un client laisse son numéro sans valider sa commande, il
        apparaît ici avec le message prêt à envoyer.
      </p>
    )
  }

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
        <MessageCircle size={12} /> À envoyer sur WhatsApp
      </p>
      <div className="mt-2 space-y-2">
        {items.map((item) => {
          const wa = `https://wa.me/${parsePhoneNumber(item.phone).e164.replace(/\D/g, '')}?text=${encodeURIComponent(
            `${item.title}\n\n${item.body}`,
          )}`
          return (
            <div key={`${item.kind}-${item.id}`} className="rounded-lg border border-emerald-100 bg-white p-2">
              <p className="text-[11px] font-semibold text-stone-800">
                {OUTBOX_KIND_LABEL[item.kind]} · {item.phone}
              </p>
              <p className="text-[10px] text-stone-500">{item.meta}</p>
              <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-stone-600">
                <span className="font-medium text-stone-800">{item.title}</span> — {item.body}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <a
                  href={wa}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => void markSent(item)}
                  className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <MessageCircle size={11} /> Envoyer sur WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => void markSent(item)}
                  disabled={busy === item.id}
                  className="inline-flex items-center gap-1 rounded border border-stone-200 px-1.5 py-0.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50 disabled:opacity-60"
                >
                  <Check size={11} /> Déjà envoyé
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
