import type { Instrumentation } from 'next';

/**
 * Journalisation des erreurs serveur.
 *
 * En production, React masque le message d'une erreur de rendu côté serveur et
 * n'envoie au navigateur qu'un « Minified React error #441 » accompagné d'un
 * `digest`. Sans ce crochet, le message réel n'existe nulle part et le digest
 * ne mène à rien. Ici, les deux sont écrits dans les journaux d'exécution
 * (Vercel → onglet Logs), ce qui rend l'erreur identifiable.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  const digest =
    error && typeof error === 'object' && 'digest' in error
      ? String((error as { digest?: unknown }).digest ?? '')
      : '';

  console.error('[server-error]', {
    digest: digest || '(aucun)',
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
    method: request?.method,
    path: request?.path,
    routeType: context?.routeType,
    routePath: context?.routePath,
    renderSource: context?.renderSource,
  });
};
