'use client'

/**
 * Actions de la page de désinscription.
 *
 * Deux gestes seulement : confirmer le retrait (le lien seul ne suffit pas,
 * sans quoi envoyer un message désinscrirait le client) ou revenir en arrière.
 * Aucun compte, aucun formulaire, aucune donnée personnelle en clair.
 */

import { useState } from 'react'
import { Loader2, RotateCcw, Check, BellOff } from 'lucide-react'
import { confirmOptoutAction, revokeOptoutAction } from '@/app/actions/marketing'

export function OptoutForm({
  token,
  initialStatus,
}: {
  token: string
  initialStatus: 'pending' | 'active'
}) {
  const [status, setStatus] = useState<'pending' | 'active' | 'saving' | 'error'>(initialStatus)

  const run = async (action: 'confirm' | 'revoke') => {
    setStatus('saving')
    const result =
      action === 'confirm' ? await confirmOptoutAction(token) : await revokeOptoutAction(token)
    if (!result.success) {
      setStatus('error')
      return
    }
    setStatus(action === 'confirm' ? 'active' : 'pending')
  }

  if (status === 'saving') {
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-stone-500">
        <Loader2 size={16} className="animate-spin spinner-always" /> Enregistrement…
      </p>
    )
  }

  return (
    <div className="mt-4 space-y-2">
      {status === 'pending' ? (
        <button
          type="button"
          onClick={() => void run('confirm')}
          className="inline-flex items-center gap-2 rounded-xl bg-[#2e3236] px-4 py-2 text-sm font-semibold text-white hover:bg-[#454b52]"
        >
          <BellOff size={16} /> Confirmer : je ne veux plus de messages marketing
        </button>
      ) : (
        <>
          <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
            <Check size={16} /> C’est noté : plus aucune nouvelle de ce type ne vous sera envoyée.
          </p>
          <button
            type="button"
            onClick={() => void run('revoke')}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
          >
            <RotateCcw size={16} /> Finalement, je veux les recevoir à nouveau
          </button>
        </>
      )}
      {status === 'error' ? (
        <p className="text-xs text-red-600">
          Le changement n’a pas pu être enregistré. Réessayez dans un instant.
        </p>
      ) : null}
    </div>
  )
}
