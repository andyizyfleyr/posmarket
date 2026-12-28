'use client'

/**
 * Bandeau d'accueil de la boutique — la vitrine des offres du vendeur.
 *
 * Deux choses, dans cet ordre de lecture :
 *  1. la vente flash en cours, avec son compte à rebours (le seul élément qui
 *     justifie d'agir maintenant) ;
 *  2. les paliers et la livraison offerte, pour que l'acheteur sache quoi
 *     ajouter au panier avant même d'y aller.
 *
 * Le partage (WhatsApp, copie du lien, QR) a été retiré d'ici : c'est un geste
 * de vendeur, il vit dans l'écran Marketing, pas sous les yeux de l'acheteur.
 *
 * Tout est muet si le vendeur n'a rien activé : aucun bandeau vide, aucune
 * promesse inventée. Les données viennent du serveur
 * (`getStoreMarketingBannerAction`), jamais du navigateur.
 */

import { useEffect, useState } from 'react'
import { Clock, Gift, Truck, Zap } from 'lucide-react'
import {
  getStoreMarketingBannerAction,
  type StoreMarketingBanner,
} from '@/app/actions/marketing'

const money = (value: number) => `${new Intl.NumberFormat('fr-FR').format(Math.round(value || 0))} F`

function useCountdown(endsAt?: string | null) {
  const [left, setLeft] = useState<number>(() =>
    endsAt ? new Date(endsAt).getTime() - Date.now() : 0,
  )
  useEffect(() => {
    if (!endsAt) return
    const timer = setInterval(() => setLeft(new Date(endsAt).getTime() - Date.now()), 1000)
    return () => clearInterval(timer)
  }, [endsAt])
  if (!endsAt || left <= 0) return null
  const hours = Math.floor(left / 3_600_000)
  const minutes = Math.floor((left % 3_600_000) / 60_000)
  const seconds = Math.floor((left % 60_000) / 1000)
  return `${hours > 0 ? `${hours} h ` : ''}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export default function StorePromoStrip({ storeId }: { storeId: string }) {
  const [banner, setBanner] = useState<StoreMarketingBanner | null>(null)
  const countdown = useCountdown(banner?.flash?.endsAt)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const result = await getStoreMarketingBannerAction(storeId)
      if (!cancelled && result.success) setBanner(result.banner)
    })()
    return () => {
      cancelled = true
    }
  }, [storeId])

  if (!banner) return null

  const hasTiers = banner.tiers.length > 0 || banner.freeDeliveryFrom > 0

  return (
    <div className="mb-4 space-y-2 md:mb-5">
      {banner.flash ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
          <span className="flex items-center gap-2 text-xs font-semibold text-amber-900 sm:text-sm">
            <span className="rounded-md bg-amber-500 p-1 text-white">
              <Zap size={12} fill="currentColor" />
            </span>
            {banner.flash.title} · −{banner.flash.discountPct} %
          </span>
          {countdown ? (
            <span className="flex items-center gap-1.5 rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 tabular-nums">
              <Clock size={11} /> {countdown}
            </span>
          ) : null}
        </div>
      ) : null}

      {hasTiers ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-stone-600">
          {banner.tiers.map((tier) => (
            <span key={tier.min} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-1">
              <Gift size={11} className="text-emerald-600" />
              dès {money(tier.min)} → −{tier.pct} %
            </span>
          ))}
          {banner.freeDeliveryFrom > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-1">
              <Truck size={11} className="text-emerald-600" />
              livraison offerte dès {money(banner.freeDeliveryFrom)}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
