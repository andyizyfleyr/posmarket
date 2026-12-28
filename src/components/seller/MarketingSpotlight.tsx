'use client'

/**
 * Carte « Marketing » de l'accueil vendeur.
 *
 * Raison d'être : personne ne cherche un onglet qu'il ne sait pas active.
 * Cette carte rend les leviers **visibles là où le vendeur passe tous les
 * jours** : combien sont actifs, ce qu'ils ont produit, et deux actions
 * immédiates — ouvrir les réglages, partager sa boutique.
 *
 * Elle n'invente aucun chiffre : tout vient du journal de mesure
 * (`marketing_events`), donc du serveur.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, Copy, Loader2, Megaphone, QrCode, Share2, ShoppingCart, Sparkles, Tag, Users } from 'lucide-react'
import { getMarketingSnapshotAction } from '@/app/actions/marketing'
import { getShareQrAction } from '@/app/actions/marketing'
import type { MarketingSnapshot } from '@/lib/marketing-server'

const money = (value: number) => `${new Intl.NumberFormat('fr-FR').format(Math.round(value || 0))} F`

export default function MarketingSpotlight({ storeId }: { storeId: string }) {
  const [snapshot, setSnapshot] = useState<MarketingSnapshot | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const result = await getMarketingSnapshotAction(storeId)
      if (!cancelled && result.success) setSnapshot(result.snapshot)
    })()
    return () => {
      cancelled = true
    }
  }, [storeId])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setOrigin(window.location.origin))
    return () => cancelAnimationFrame(frame)
  }, [])

  if (!snapshot) {
    return (
      <section className="rounded-2xl border border-[#e4e6eb] bg-white p-3 sm:p-5">
        <div className="flex items-center gap-2 text-sm text-[#65676b]">
          <Loader2 size={14} className="animate-spin spinner-always" /> Marketing…
        </div>
      </section>
    )
  }

  const active = Object.values(snapshot.settings).filter((state) => state.enabled).length
  const orders = Object.values(snapshot.stats).reduce((sum, stat) => sum + stat.orders, 0)
  const revenue = Object.values(snapshot.stats).reduce((sum, stat) => sum + stat.revenue, 0)
  const pendingOffers = snapshot.offers.filter((offer) =>
    ['PENDING', 'COUNTERED'].includes(offer.status),
  ).length
  const activeSubs = snapshot.subscriptions.filter((row) => row.status === 'ACTIVE').length
  const storeUrl = snapshot.storeSlug ? `${origin}/store/${snapshot.storeSlug}` : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(storeUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Presse-papiers refusé : le lien reste visible à l'écran.
    }
  }

  const showQr = async () => {
    if (qr) {
      setQr(null)
      return
    }
    const result = await getShareQrAction(storeUrl)
    if (result.success) setQr(result.dataUrl)
  }

  return (
    <section aria-label="Marketing" className="rounded-2xl border border-[#e4e6eb] bg-white p-3 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[#2b2f33] sm:text-lg">
            <Megaphone size={18} className="text-emerald-600" aria-hidden="true" />
            Marketing
          </h2>
          <p className="mt-0.5 text-xs text-[#65676b] sm:text-sm">
            {active === 0
              ? 'Dix leviers sont prêts : parrainage, paliers, ventes flash, packs, offres, relances, avis, VIP, abonnement.'
              : `${active} levier${active > 1 ? 's' : ''} actif${active > 1 ? 's' : ''} sur 10.`}
          </p>
        </div>
        <Link
          href="/settings?tab=marketing"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2e3236] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#454b52]"
        >
          {active === 0 ? <Sparkles size={14} /> : <Megaphone size={14} />}
          {active === 0 ? 'Activer un levier' : 'Ouvrir Marketing'}
        </Link>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl bg-[#f8f7f5] px-2.5 py-2">
          <p className="text-[11px] uppercase tracking-wide text-[#8a8d91]">Levier</p>
          <p className="text-sm font-semibold text-[#2b2f33]">{active}/10</p>
        </div>
        <div className="rounded-xl bg-[#f8f7f5] px-2.5 py-2">
          <p className="text-[11px] uppercase tracking-wide text-[#8a8d91]">Commandes</p>
          <p className="text-sm font-semibold text-[#2b2f33]">{orders}</p>
        </div>
        <div className="rounded-xl bg-[#f8f7f5] px-2.5 py-2">
          <p className="text-[11px] uppercase tracking-wide text-[#8a8d91]">CA remisé</p>
          <p className="text-sm font-semibold text-[#2b2f33]">{money(revenue)}</p>
        </div>
        <div className="rounded-xl bg-[#f8f7f5] px-2.5 py-2">
          <p className="text-[11px] uppercase tracking-wide text-[#8a8d91]">À traiter</p>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#2b2f33]">
            <Tag size={12} className="text-[#65676b]" /> {pendingOffers}
            <Users size={12} className="ml-1 text-[#65676b]" /> {activeSubs}
          </p>
        </div>
        <Link
          href="/settings?tab=marketing"
          className="rounded-xl bg-[#f8f7f5] px-2.5 py-2 transition hover:bg-[#f1f0ed]"
        >
          <p className="text-[11px] uppercase tracking-wide text-[#8a8d91]">Paniers</p>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#2b2f33]">
            <ShoppingCart size={12} className="text-[#65676b]" /> {snapshot.cartTraps.open}
            <span className="text-[11px] font-normal text-[#8a8d91]">abandonnés</span>
          </p>
        </Link>
      </div>

      {/* Ce qui demande un geste aujourd'hui : le vendeur voit le travail, pas
          seulement les chiffres. */}
      {snapshot.cartTraps.open > 0 || pendingOffers > 0 ? (
        <p className="mt-2 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800">
          {snapshot.cartTraps.open > 0
            ? `${snapshot.cartTraps.open} panier${snapshot.cartTraps.open > 1 ? 's' : ''} abandonné${snapshot.cartTraps.open > 1 ? 's' : ''} — message prêt à envoyer sur WhatsApp. `
            : ''}
          {pendingOffers > 0
            ? `${pendingOffers} offre${pendingOffers > 1 ? 's' : ''} de prix à accepter ou refuser.`
            : ''}
          <Link href="/settings?tab=marketing" className="font-semibold underline">
            Ouvrir
          </Link>
        </p>
      ) : null}

      {storeUrl ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#f0f0f0] pt-2.5">
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#8a8d91]">{storeUrl}</span>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`Découvrez ma boutique : ${storeUrl}`)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Share2 size={11} /> Partager
          </a>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e4e6eb] bg-white px-2 py-1 text-[11px] font-semibold text-[#4b4f56] hover:bg-[#f7f8fa]"
          >
            {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? 'Copié' : 'Lien'}
          </button>
          <button
            type="button"
            onClick={() => void showQr()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e4e6eb] bg-white px-2 py-1 text-[11px] font-semibold text-[#4b4f56] hover:bg-[#f7f8fa]"
          >
            <QrCode size={11} /> QR
          </button>
        </div>
      ) : null}

      {qr ? (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-[#e4e6eb] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR de ma boutique" className="h-24 w-24 rounded-lg" />
          <p className="text-[11px] leading-relaxed text-[#65676b]">
            Téléchargez-le (clic droit → enregistrer) et imprimez-le : flyer, comptoir, camion.
            Chaque scan est compté dans Marketing → Vitrine.
          </p>
        </div>
      ) : null}
    </section>
  )
}
