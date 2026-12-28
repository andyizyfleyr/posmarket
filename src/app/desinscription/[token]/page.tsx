import type { Metadata } from 'next'
import Link from 'next/link'
import { getOptoutAction } from '@/app/actions/marketing'
import { OptoutForm } from './OptoutForm'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Désinscription — PosMarket',
  robots: { index: false, follow: false },
}

type Props = { params: Promise<{ token: string }> }

/**
 * Page publique de désinscription.
 *
 * Un lien en pied de chaque message marketing mène ici. Le retrait est déjà
 * enregistré au moment de l'envoi (le lien est créé avec le message) : cette
 * page sert à le confirmer, et à permettre de revenir en arrière. Aucune
 * donnée personnelle n'est affichée en clair — le numéro est masqué.
 */
export default async function DesinscriptionPage({ params }: Props) {
  const { token } = await params
  const result = await getOptoutAction(token).catch(() => ({ success: false as const, optout: null }))

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-5 py-12">
      <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">PosMarket</p>
        <h1 className="mt-1 text-xl font-semibold text-stone-900">
          {result.success ? 'Ne plus recevoir de messages marketing' : 'Lien de désinscription inconnu'}
        </h1>

        {result.success ? (
          <>
            <p className="mt-3 text-sm leading-relaxed text-stone-600">
              {result.optout?.status === 'active'
                ? `C’est déjà enregistré pour ${result.optout?.masked || 'ce contact'}.`
                : `Le contact ${result.optout?.masked || 'concerné'} reçoit des nouvelles de boutiques PosMarket. Un clic suffit pour arrêter.`}{' '}
              Vous continuerez à recevoir les messages indispensables à vos commandes (confirmation,
              livraison, reçus) — jamais de publicité.
            </p>
            <OptoutForm token={token} initialStatus={result.optout?.status || 'pending'} />
          </>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-stone-600">
            Ce lien a peut-être déjà été utilisé, ou il est incomplet. Vous pouvez toujours nous écrire ou
            reprendre vos achats : rien n’est bloqué.
          </p>
        )}

        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#2e3236] px-4 py-2 text-sm font-semibold text-white hover:bg-[#454b52]"
        >
          Retour à la boutique
        </Link>
      </div>
    </main>
  )
}
