'use client'

/**
 * Bandeau d'accueil de la boutique — la vitrine des offres du vendeur.
 *
 * Trois choses, dans cet ordre de lecture :
 *  1. la vente flash en cours, avec son compte à rebours (le seul élément qui
 *     justifie d'agir maintenant) ;
 *  2. les paliers et la livraison offerte, pour que l'acheteur sache quoi
 *     ajouter au panier avant même d'y aller ;
 *  3. le partage de la boutique : le lien, le QR, WhatsApp.
 *
 * Tout est muet si le vendeur n'a rien activé : aucun bandeau vide, aucune
 * promesse inventée. Les données viennent du serveur (`getStoreMarketingBannerAction`),
 * jamais du navigateur.
 */

import { useEffect, useState } from 'react'
import { Clock, Copy, Check, Gift, QrCode, Share2, Truck, Zap } from 'lucide-react'
import {
  getStoreMarketingBannerAction,
  getStoreQrAction,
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

export default function StorePromoStrip({
  storeId,
  slug,
  storeName,
}: {
  storeId: string
  slug: string
  storeName: string
}) {
  const [banner, setBanner] = useState<StoreMarketingBanner | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState('')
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

  useEffect(() => {
    const frame = requestAnimationFrame(() => setOrigin(window.location.origin))
    return () => cancelAnimationFrame(frame)
  }, [])

  const storeUrl = slug ? `${origin}/store/${slug}` : ''
  const shareText = `Découvrez ${storeName} sur PosMarket : ${storeUrl}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(storeUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Presse-papiers refusé : le lien reste sélectionnable dans le champ.
    }
  }

  const showQr = async () => {
    if (qr) {
      setQr(null)
      return
    }
    const result = await getStoreQrAction(slug)
    if (result.success) setQr(result.dataUrl)
  }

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

      <div className="flex flex-wrap items-center gap-1.5">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          <Share2 size={12} /> Partager sur WhatsApp
        </a>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
        <button
          type="button"
          onClick={() => void showQr()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
        >
          <QrCode size={12} /> {qr ? 'Masquer le QR' : 'QR de la boutique'}
        </button>
      </div>

      {qr ? (
        <div className="flex items-start gap-2 rounded-xl border border-stone-200 bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={`QR de ${storeName}`} className="h-24 w-24 rounded-lg" />
          <div className="text-[11px] leading-relaxed text-stone-500">
            <p className="font-semibold text-stone-700">Scannez, c’est la boutique.</p>
            <p className="mt-0.5">Sur un flyer, un comptoir, un camion : le QR ne périme pas.</p>
            <p className="mt-1 break-all font-mono text-[10px] text-stone-400">{storeUrl}</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
