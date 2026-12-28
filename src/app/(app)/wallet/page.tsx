import WalletView from '@/views/WalletView';
import NoStoreFound from '@/components/NoStoreFound';
import { resolveCurrentStoreId } from '@/lib/current-store';
import { loadWalletSnapshot } from '@/app/actions/wallet';

export const dynamic = 'force-dynamic';

/**
 * Portefeuille du vendeur.
 *
 * Tout est chargé au rendu serveur : l'écran reçoit une photographie complète
 * (relevé, opérations, remboursements, avoirs) et ne fait aucun calcul
 * d'argent. Les actions de la vue renvoient une nouvelle photographie.
 */
export default async function WalletPage() {
  const storeId = await resolveCurrentStoreId();
  if (!storeId) return <NoStoreFound />;

  let snapshot;
  try {
    snapshot = await loadWalletSnapshot(storeId);
  } catch (error) {
    // Une migration non encore jouée ne doit pas casser l'espace vendeur.
    console.error('[wallet] chargement impossible:', error);
    return (
      <div className="mx-auto max-w-lg px-4 py-10 text-center">
        <h1 className="text-lg font-semibold text-[#2b2f33]">Portefeuille indisponible</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#65676b]">
          Le portefeuille n’est pas encore activé sur cette installation. Réessayez après le prochain déploiement.
        </p>
      </div>
    );
  }

  return <WalletView initial={snapshot} />;
}
