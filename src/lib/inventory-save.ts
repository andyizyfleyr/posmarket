/**
 * Enregistrement d'un produit : appel HTTP direct, pas Server Action.
 *
 * Un Server Action est repéré par un identifiant compilé dans le paquet du
 * navigateur. Après un déploiement, un onglet resté ouvert envoie l'ancien
 * identifiant : le serveur ne le connaît plus, la réponse n'est pas un flux RSC
 * valide, et le vendeur lit « une erreur est survenue » sans qu'aucune écriture
 * n'ait été tentée. Une adresse HTTP stable n'a pas ce défaut, et ses erreurs
 * arrivent ici sous forme de texte exploitable.
 */

export type SaveProductResponse = {
  success: boolean;
  error?: string;
  product?: Record<string, unknown> | null;
  warnings?: string[];
};

const NETWORK_MESSAGE = 'Connexion interrompue : vérifiez le réseau, puis réessayez.';

export async function saveProductRequest(
  product: unknown,
  storeId: string,
): Promise<SaveProductResponse> {
  let response: Response;
  try {
    response = await fetch('/api/seller/inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Même origine, mais l'en-tête explicite évite tout cache intermédiaire.
      cache: 'no-store',
      body: JSON.stringify({ product, storeId }),
    });
  } catch {
    throw new Error(NETWORK_MESSAGE);
  }

  const text = await response.text();
  let data: SaveProductResponse | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as SaveProductResponse;
    } catch {
      data = null;
    }
  }

  if (response.status === 401) {
    throw new Error(
      'Votre session a expiré. Rechargez la page, reconnectez-vous, puis réessayez.',
    );
  }
  if (!response.ok) {
    if (data?.error) return data;
    throw new Error(
      `Le serveur a refusé l'enregistrement (code ${response.status}). Réessayez dans un instant.`,
    );
  }
  if (!data) {
    throw new Error(
      'Le serveur n’a pas renvoyé de réponse exploitable. Rechargez la page puis réessayez.',
    );
  }
  return data;
}
