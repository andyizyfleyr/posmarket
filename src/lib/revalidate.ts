import { revalidateTag } from 'next/cache';

/**
 * Invalide un tag de cache, quel que soit le contexte d'appel.
 *
 * Historiquement, cette fonction privilégiait `updateTag` (le « read your own
 * writes » des Server Actions). Ce choix avait un effet de bord invisible : un
 * `updateTag` dont le tag n'est rattaché à aucune entrée mise en cache de la
 * requête courante faisait échouer **la réponse** de l'action, après que
 * l'écriture a réussi. Le navigateur recevait alors « une erreur est survenue
 * dans le rendu des Server Components » (React #441) alors que le produit
 * était bel et bien enregistré — constaté sur le formulaire produit.
 *
 * `revalidateTag` avec `{ expire: 0 }` produit la même fraîcheur (invalidation
 * immédiate, lecture suivante obligatoirement rejouée) sans exposer la réponse
 * de l'action à cette classe d'échec, et reste valable dans les Route Handlers
 * comme dans les Server Actions.
 */
export function refreshTag(tag: string): void {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {
    // Contexte sans cache (build, script) : rien à invalider.
  }
}
