'use client'

/**
 * Mémorise d'où vient le visiteur, sans le déranger.
 *
 * `?s=CODE`  → lien de vitrine (canal mesuré : statut, flyer, QR…)
 * `?p=CODE`  → lien de parrainage personnel
 *
 * Le code est posé en cookie pour être retrouvé **au moment de la commande** :
 * c'est le serveur, jamais le navigateur, qui décide du crédit.
 */

import { useEffect, useRef } from 'react'
import { trackShareVisitAction } from '@/app/actions/marketing'

const COOKIE_DAYS = 60

function setCookie(name: string, value: string) {
  const expires = new Date(Date.now() + COOKIE_DAYS * 86_400_000).toUTCString()
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; expires=${expires}; SameSite=Lax`
}

export default function ShareTracker({
  shareCode,
  referralCode,
}: {
  shareCode?: string | null
  referralCode?: string | null
}) {
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return
    const params = new URLSearchParams(window.location.search)
    const cleanShare = String(shareCode || params.get('s') || '').trim().toUpperCase()
    const cleanReferral = String(referralCode || params.get('p') || '').trim().toUpperCase()

    if (cleanShare) {
      setCookie('pm_share', cleanShare)
      // Une visite par chargement de page : le compteur sert au vendeur, pas au
      // suivi publicitaire.
      void trackShareVisitAction(cleanShare)
    }
    if (cleanReferral) setCookie('pm_ref', cleanReferral)
    if (cleanShare || cleanReferral) sent.current = true
  }, [shareCode, referralCode])

  return null
}
