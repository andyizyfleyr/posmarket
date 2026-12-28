'use client'

/**
 * Ce que l'acheteur peut faire en plus, sur une fiche produit :
 *  - voir la vente flash en cours, avec son compte à rebours ;
 *  - proposer un prix (le vendeur répond Oui / Non / Contre-offre) ;
 *  - s'abonner « chaque mois ».
 *
 * Le composant ne décide de rien : il demande au serveur ce qui est **ouvert**
 * (`getProductMarketingAction`), et n'affiche que ce que le vendeur a activé.
 */

import { useEffect, useMemo, useState } from 'react'
import { BadgePercent, Check, Clock, Loader2, Repeat, Tag } from 'lucide-react'
import { getProductMarketingAction, submitOfferAction, subscribeToProductAction, type ProductMarketingView } from '@/app/actions/marketing'

const money = (value: number) => `${new Intl.NumberFormat('fr-FR').format(Math.round(value || 0))} F`

function Countdown({ endsAt }: { endsAt: string }) {
  const [left, setLeft] = useState<number>(() => new Date(endsAt).getTime() - Date.now())

  useEffect(() => {
    const timer = setInterval(() => {
      setLeft(new Date(endsAt).getTime() - Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [endsAt])

  if (!Number.isFinite(left) || left <= 0) return <span>Terminée</span>
  const hours = Math.floor(left / 3_600_000)
  const minutes = Math.floor((left % 3_600_000) / 60_000)
  const seconds = Math.floor((left % 60_000) / 1000)
  return (
    <span className="tabular-nums">
      {hours > 0 ? `${hours} h ` : ''}
      {String(minutes).padStart(2, '0')} min {String(seconds).padStart(2, '0')} s
    </span>
  )
}

export default function ProductMarketingActions({
  storeId,
  productId,
  price,
  buyerPhone,
}: {
  storeId: string
  productId: string
  price: number
  buyerPhone?: string | null
}) {
  const [view, setView] = useState<ProductMarketingView | null>(null)
  const [panel, setPanel] = useState<'offer' | 'subscription' | null>(null)
  const [phone, setPhone] = useState(buyerPhone || '')
  const [amount, setAmount] = useState(Math.round(price * 0.9))
  const [interval, setIntervalDays] = useState(30)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const result = await getProductMarketingAction(storeId, productId)
      if (!cancelled && result.success) {
        setView(result.view)
        setIntervalDays(result.view.intervalDays)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [storeId, productId])

  const floor = useMemo(() => {
    if (!view) return Math.round(price * 0.6)
    return Math.round((price * view.offerMinPct) / 100)
  }, [price, view])

  if (!view) return null
  const nothing = !view.flashPct && !view.offerEnabled && !view.subscriptionEnabled
  if (nothing) return null

  const sendOffer = async () => {
    setBusy(true)
    setError(null)
    const result = await submitOfferAction({ storeId, productId, amount, phone })
    setBusy(false)
    if (result.success) {
      setDone('Offre envoyée. Le vendeur a 24 h pour répondre — vous recevrez un message.')
      setPanel(null)
    } else {
      setError(result.error)
    }
  }

  const subscribe = async () => {
    setBusy(true)
    setError(null)
    const result = await subscribeToProductAction({
      storeId,
      productId,
      phone,
      intervalDays: interval,
    })
    setBusy(false)
    if (result.success) {
      setDone(
        view.subscriptionPct > 0
          ? `Abonnement enregistré : −${view.subscriptionPct} % à chaque réachat, rappel avant l'échéance.`
          : 'Abonnement enregistré. Vous recevrez un rappel avant chaque réachat.',
      )
      setPanel(null)
    } else {
      setError(result.error)
    }
  }

  return (
    <div className="mt-4 space-y-2">
      {view.flashPct > 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="flex items-center gap-1.5 font-semibold">
            <Clock size={14} /> Vente flash −{view.flashPct} %
          </span>
          <span className="flex items-center gap-1">
            {view.flashEndsAt ? <Countdown endsAt={view.flashEndsAt} /> : null}
          </span>
        </div>
      ) : null}

      {view.offerEnabled ? (
        <div className="rounded-xl border border-stone-200 bg-white">
          <button
            type="button"
            onClick={() => setPanel(panel === 'offer' ? null : 'offer')}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-stone-800"
          >
            <span className="flex items-center gap-1.5">
              <Tag size={14} /> Proposer un prix
            </span>
            <span className="text-[11px] font-normal text-stone-500">
              dès {money(floor)}
            </span>
          </button>
          {panel === 'offer' ? (
            <div className="space-y-2 border-t border-stone-100 p-3">
              <label className="block text-[11px] text-stone-500">
                Votre prix
                <input
                  type="number"
                  value={amount}
                  min={floor}
                  max={price}
                  step={100}
                  onChange={(event) => setAmount(Number(event.target.value || 0))}
                  className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
                />
              </label>
              <label className="block text-[11px] text-stone-500">
                Votre numéro (pour la réponse)
                <input
                  type="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="Ex. 0197000000"
                  className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
                />
              </label>
              <p className="text-[11px] text-stone-400">
                Prix affiché {money(price)} · offre minimale {money(floor)}. Une seule offre en
                attente par article.
              </p>
              {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
              <button
                type="button"
                onClick={() => void sendOffer()}
                disabled={busy || !phone || amount < floor || amount > price}
                className="w-full rounded-lg bg-[#2e3236] py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Envoi…' : 'Envoyer mon offre'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {view.subscriptionEnabled ? (
        <div className="rounded-xl border border-stone-200 bg-white">
          <button
            type="button"
            onClick={() => setPanel(panel === 'subscription' ? null : 'subscription')}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-stone-800"
          >
            <span className="flex items-center gap-1.5">
              <Repeat size={14} /> J’en veux chaque mois
            </span>
            {view.subscriptionPct > 0 ? (
              <span className="flex items-center gap-1 text-[11px] font-normal text-emerald-700">
                <BadgePercent size={12} /> −{view.subscriptionPct} %
              </span>
            ) : null}
          </button>
          {panel === 'subscription' ? (
            <div className="space-y-2 border-t border-stone-100 p-3">
              <label className="block text-[11px] text-stone-500">
                Tous les
                <select
                  value={interval}
                  onChange={(event) => setIntervalDays(Number(event.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
                >
                  {[7, 14, 30, 45, 60, 90].map((days) => (
                    <option key={days} value={days}>
                      {days} jours
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[11px] text-stone-500">
                Votre numéro
                <input
                  type="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="Ex. 0197000000"
                  className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
                />
              </label>
              <p className="text-[11px] text-stone-400">
                Un rappel avant chaque échéance. Vous pouvez mettre en pause à tout moment.
              </p>
              {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
              <button
                type="button"
                onClick={() => void subscribe()}
                disabled={busy || !phone}
                className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Enregistrement…' : 'Je m’abonne'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {done ? (
        <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
          <Check size={13} /> {done}
        </p>
      ) : null}

      {view.bundleSuggestions.length > 0 ? (
        <p className="px-1 text-[11px] text-stone-500">
          <span className="font-semibold text-stone-700">Souvent achetés ensemble :</span>{' '}
          {view.bundleSuggestions.map((item) => item.name).join(' · ')}
        </p>
      ) : null}

      {view.tiers.length > 0 ? (
        <p className="px-1 text-[11px] text-stone-400">
          Astuce : {view.tiers.map((tier) => `dès ${money(tier.min)} → −${tier.pct} %`).join(' · ')}
          {view.freeDeliveryFrom > 0 ? ` · livraison offerte dès ${money(view.freeDeliveryFrom)}` : ''}
        </p>
      ) : null}

      {busy ? <Loader2 size={14} className="sr-only animate-spin" /> : null}
    </div>
  )
}
