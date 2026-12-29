import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Deux environnements, deux URL — et jamais l'un pour l'autre.
 *
 * La documentation est explicite : une clé `sk_test_…` n'existe que sur
 * `sandbox-api.saspay.me`. Envoyer une clé de test sur l'API de production
 * renvoie 401, ce qui ressemblait à « clé invalide » alors que la clé était
 * simplement au mauvais guichet. L'environnement se déduit donc de la clé,
 * exactement comme l'affiche déjà l'écran d'administration.
 */
export const SASPAY_API_BASES = {
  live: 'https://api.saspay.me/api/v1',
  sandbox: 'https://sandbox-api.saspay.me/api/v1',
} as const;

export type SaspayMode = keyof typeof SASPAY_API_BASES;

export function saspayMode(apiKey: string): SaspayMode {
  return apiKey.trim().startsWith('sk_test_') ? 'sandbox' : 'live';
}

export function saspayApiBase(apiKey: string): string {
  return SASPAY_API_BASES[saspayMode(apiKey)];
}
// La documentation montre pay.saspay.me, mais les liens réels peuvent aussi
// être servis depuis checkout.saspay.me. Ne pas autoriser tous les sous-domaines.
/**
 * Hôtes historiquement connus du guichet. Conservé pour la lisibilité et les
 * diagnostics ; la règle appliquée est `saspayCheckoutHostAllowed`
 * (`saspay.me` + sous-domaines), car SasPay en ajoute sans prévenir.
 */
export const CHECKOUT_HOSTS = new Set(['checkout.saspay.me', 'pay.saspay.me']);

/**
 * Domaine du guichet : `saspay.me` et ses sous-domaines.
 *
 * La liste fermée `checkout.saspay.me` / `pay.saspay.me` refusait les adresses
 * que SasPay renvoie réellement selon l'environnement (bac à sable, nouveaux
 * hôtes). Résultat : « La réponse du guichet SasPay n'est pas celle
 * attendue » alors que la session venait d'être créée. Le suffixe est vérifié
 * sur une frontière de point (`saspay.me`, `pay.saspay.me`), jamais par
 * `includes` : `saspay.me.evil.test` reste refusé.
 */
const SASPAY_DOMAIN = 'saspay.me';

export function saspayCheckoutHostAllowed(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  return host === SASPAY_DOMAIN || host.endsWith(`.${SASPAY_DOMAIN}`);
}

/**
 * Identifiant de session : SasPay documente un UUID, mais expose aussi un
 * `slug` base64. Refuser tout ce qui n'est pas un UUID bloquait une session
 * pourtant valide ; l'identifiant part dans une URL encodée, jamais dans une
 * requête SQL brute.
 */
export function isSaspaySessionId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (UUID.test(value)) return true;
  return /^[A-Za-z0-9_\-]{6,120}={0,2}$/.test(value);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSaspayId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export function saspayConfigured(apiKey: string): boolean {
  return /^sk_(test|live)_\S+$/.test(apiKey.trim());
}

// Seules ces erreurs volontairement publiques peuvent être affichées au client.
export class SaspayPublicError extends Error {}

export function publicSaspayError(error: unknown): string {
  return error instanceof SaspayPublicError ? error.message : 'Le paiement SasPay est momentanément indisponible. Veuillez réessayer plus tard.';
}

export type SaspayApiErrorReason =
  | 'http'
  | 'transport'
  | 'invalid_response'
  /** L'API a répondu par une redirection : l'appel n'a pas atteint la bonne route. */
  | 'redirected'
  | 'invalid_checkout_id'
  | 'invalid_checkout_url'
  | 'checkout_url_not_allowed';

/**
 * Les erreurs métier que la documentation nomme explicitement.
 *
 * L'API renvoie `{message, code}` : le code est stable, le message ne l'est
 * pas. Traduire le statut HTTP seul affichait « service indisponible » à un
 * vendeur dont le compte était simplement suspendu.
 */
const SASPAY_BUSINESS_MESSAGES: Record<string, string> = {
  merchant_suspended: 'Le compte SasPay est suspendu : aucun encaissement ne peut aboutir. Contactez le support SasPay.',
  invalid_api_key: 'La clé API SasPay est invalide ou expirée. Contactez l’administrateur.',
  insufficient_balance: 'Le solde SasPay est insuffisant pour cette opération.',
  prepayment_otp_missing: 'Ce réseau mobile money exige un code USSD avant le paiement. Demandez-le au client.',
  idempotency_conflict: 'Cette demande a déjà été traitée avec un contenu différent. Reprenez le paiement depuis le début.',
  rate_limited: 'SasPay reçoit trop de demandes. Patientez un instant avant de réessayer.',
  checkout_expired: 'La page de paiement a expiré. Relancez le paiement.',
};

export function saspayBusinessMessage(code: string | null, status: number): string | null {
  if (code) {
    const known = SASPAY_BUSINESS_MESSAGES[code];
    if (known) return known;
  }
  if (status === 401) return 'La clé API SasPay est invalide ou expirée. Contactez l’administrateur.';
  if (status === 403) return 'Le compte SasPay ne peut pas effectuer cet encaissement. Contactez l’administrateur.';
  if (status === 400 || status === 422) return 'SasPay ne peut pas traiter cette demande. Vérifiez vos informations ou contactez le support.';
  if (status === 429) return 'SasPay reçoit trop de demandes. Veuillez patienter avant de réessayer.';
  return null;
}

/**
 * Messages de repli, par **cause réelle**.
 *
 * La phrase unique « Le service SasPay est momentanément indisponible »
 * couvrait tout : un hôte injoignable, un 500 de SasPay, une session expirée
 * et une réponse illisible. Personne — ni l'acheteur, ni le vendeur, ni
 * l'administrateur — ne pouvait savoir s'il fallait réessayer, corriger sa
 * configuration ou attendre. Le texte dit maintenant quoi faire, et rappelle
 * qu'aucun montant n'est débité quand la demande n'a pas abouti.
 */
function saspayReasonMessage(reason: SaspayApiErrorReason, status: number): string {
  if (reason === 'transport') {
    return 'Le guichet SasPay est injoignable pour le moment (notre serveur n’a pas pu le contacter). Réessayez dans quelques instants : aucun montant n’a été débité.';
  }
  if (reason === 'redirected') {
    return 'SasPay a redirigé la requête : l’adresse de l’API n’est pas celle attendue. Aucun montant n’a été débité ; prévenez l’administrateur.';
  }
  if (reason === 'invalid_response') {
    return 'SasPay a renvoyé une réponse inattendue. Réessayez dans un instant ; si cela persiste, prévenez l’administrateur. Aucun montant n’a été débité.';
  }
  if (reason === 'invalid_checkout_url' || reason === 'checkout_url_not_allowed' || reason === 'invalid_checkout_id') {
    return 'La réponse du guichet SasPay n’est pas celle attendue. Le paiement n’a pas été ouvert ; réessayez ou choisissez un autre moyen.';
  }
  if (status === 404 || status === 410) {
    return 'Cette session de paiement SasPay n’existe plus (expirée ou annulée). Relancez le paiement.';
  }
  if (status >= 500) {
    return 'SasPay rencontre un incident de son côté (erreur serveur). Réessayez dans quelques minutes. Aucun montant n’a été débité.';
  }
  return 'SasPay n’a pas pu traiter cette demande. Réessayez dans un instant ; si cela persiste, prévenez l’administrateur. Aucun montant n’a été débité.';
}

export class SaspayApiError extends SaspayPublicError {
  readonly status: number;
  readonly reason: SaspayApiErrorReason;
  /** Code d'erreur stable de SasPay (`merchant_suspended`…), s'il est fourni. */
  readonly code: string | null;
  /** Hôte contacté (`api.saspay.me` / `sandbox-api.saspay.me`), pour l'admin. */
  readonly endpoint: string | null;

  constructor(
    status: number,
    reason: SaspayApiErrorReason = 'invalid_response',
    code: string | null = null,
    endpoint: string | null = null,
  ) {
    super(saspayBusinessMessage(code, status) || saspayReasonMessage(reason, status));
    this.name = 'SaspayApiError';
    this.status = status;
    this.reason = reason;
    this.code = code;
    this.endpoint = endpoint;
  }
}

/**
 * Résumé technique d'un échec, pour les journaux serveur et l'écran
 * d'administration : statut HTTP, cause, code métier, hôte. Jamais la clé,
 * jamais le corps de la réponse.
 */
export function saspayErrorDiagnostic(error: unknown): string {
  if (!(error instanceof SaspayApiError)) {
    return error instanceof SaspayPublicError ? 'erreur de configuration' : 'erreur inconnue';
  }
  const parts = [`reason=${error.reason}`, `status=${error.status}`];
  if (error.code) parts.push(`code=${error.code}`);
  if (error.endpoint) parts.push(`host=${error.endpoint}`);
  return parts.join(' ');
}

/** Lit `{ success:false, error:{ message, code } }` sans jamais faire confiance au texte. */
function saspayErrorCode(envelope: unknown): string | null {
  if (!envelope || typeof envelope !== 'object') return null;
  const error = (envelope as JsonObject).error;
  if (!error || typeof error !== 'object' || Array.isArray(error)) return null;
  const code = (error as JsonObject).code;
  return typeof code === 'string' && /^[a-z0-9_]{3,64}$/.test(code) ? code : null;
}

type JsonObject = Record<string, unknown>;

/** Chemin journalisable : les identifiants sont masqués, la clé n'y figure jamais. */
function saspayLogPath(path: string): string {
  return path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{id}');
}

async function saspayRequest(apiKey: string, path: string, body?: JsonObject): Promise<JsonObject> {
  const endpoint = new URL(saspayApiBase(apiKey)).hostname;
  if (!saspayConfigured(apiKey)) throw new SaspayApiError(401, 'invalid_response', null, endpoint);
  const method = body ? 'POST' : 'GET';
  let response: Response;
  try {
    response = await fetch(`${saspayApiBase(apiKey)}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
      /*
       * `error` transformait une simple redirection (http→https, slash final)
       * en « service indisponible ». On la laisse passer pour la nommer :
       * suivre automatiquement une 30x enverrait la clé sur l'hôte d'arrivée.
       */
      redirect: 'manual',
      /*
       * Délais : un guichet mobile-money est lent par nature. Une lecture
       * coupée à 5 s produisait un « service indisponible » alors que SasPay
       * répondait simplement en 6 s — l'acheteur croyait à une panne.
       */
      signal: AbortSignal.timeout(
        path.includes('/verify/') ? 15_000 : body ? 15_000 : 8_000,
      ),
    });
  } catch (error) {
    /*
     * Jamais la requête, ses en-têtes ni la clé dans les journaux. Le checkout
     * n'est pas idempotent : aucun POST n'est réessayé automatiquement.
     */
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    console.error(
      `[saspay] ${method} ${endpoint}${saspayLogPath(path)} → ${timedOut ? 'délai dépassé' : 'réseau injoignable'}`,
    );
    throw new SaspayApiError(0, 'transport', null, endpoint);
  }

  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    const location = response.headers.get('location');
    let target = 'hôte inconnu';
    try {
      if (location) target = new URL(location, saspayApiBase(apiKey)).hostname;
    } catch {
      // Location illisible : le message public ne dépend pas d'elle.
    }
    console.error(
      `[saspay] ${method} ${endpoint}${saspayLogPath(path)} → redirection ${response.status} vers ${target}`,
    );
    throw new SaspayApiError(0, 'redirected', null, endpoint);
  }

  const envelope: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = saspayErrorCode(envelope);
    console.error(
      `[saspay] ${method} ${endpoint}${saspayLogPath(path)} → HTTP ${response.status}${code ? ` code=${code}` : ''}`,
    );
    throw new SaspayApiError(response.status, 'http', code, endpoint);
  }
  if (!envelope || typeof envelope !== 'object') {
    console.error(`[saspay] ${method} ${endpoint}${saspayLogPath(path)} → corps illisible (HTTP ${response.status})`);
    throw new SaspayApiError(0, 'invalid_response', null, endpoint);
  }
  const result = envelope as JsonObject;
  if (result.success !== true || !result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
    console.error(
      `[saspay] ${method} ${endpoint}${saspayLogPath(path)} → enveloppe inattendue (success=${String(result.success)}, code=${String(result.code)})`,
    );
    throw new SaspayApiError(
      typeof result.code === 'number' && result.code >= 400 ? result.code : 0,
      'invalid_response',
      saspayErrorCode(result),
      endpoint,
    );
  }
  return result.data as JsonObject;
}

/** URL publique de l'application : jamais construite depuis un en-tête client. */
export function saspayAppOrigin(): string {
  const configured = (process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new SaspayPublicError('Configurez APP_URL avec l’URL publique HTTPS de PosMarket.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new SaspayPublicError('Configurez APP_URL avec l’URL publique HTTPS de PosMarket, sans chemin.');
  }
  return url.origin;
}

export function saspayReturnUrl(transactionId: string): string {
  if (!isSaspayId(transactionId)) throw new SaspayPublicError('Facture SasPay invalide.');
  const url = new URL(saspayAppOrigin());
  url.pathname = '/subscription';
  url.searchParams.set('saspay', 'return');
  url.searchParams.set('payment', transactionId);
  return url.toString();
}

export interface SaspayCheckoutInput {
  amount: number;
  transactionId: string;
  tier: string;
  duration: string;
  customerEmail: string;
  customerName: string;
  returnUrl: string;
}

export async function createSaspayCheckout(apiKey: string, input: SaspayCheckoutInput) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || !isSaspayId(input.transactionId)) {
    throw new SaspayPublicError('Montant ou facture SasPay invalide.');
  }
  const data = await saspayRequest(apiKey, '/checkout-sessions/', {
    // Les prix PosMarket sont entiers en XOF ; l'API exige une chaîne décimale.
    amount: `${input.amount}.00`,
    currency: 'XOF',
    description: `Abonnement ${input.tier} - ${input.duration}`,
    customer_email: input.customerEmail,
    customer_name: input.customerName,
    return_url: input.returnUrl,
    metadata: { posmarket_payment_id: input.transactionId },
  });
  return parseSaspayCheckout(data);
}

export interface SaspayCheckoutStatus {
  id: string;
  status: string;
  transaction_id: string | null;
  transaction_status?: string | null;
}

/**
 * Adresse du guichet dans une réponse SasPay.
 *
 * La documentation expose `checkout_url` ; d'autres versions de l'API
 * renvoient la même adresse sous `payment_link.url` ou `url`. On accepte les
 * alias documentés au lieu d'annoncer « réponse inattendue » pour un champ
 * simplement renommé.
 */
type SaspayCheckoutUrlSource =
  | 'checkout_url'
  | 'payment_link.url'
  | 'checkoutUrl'
  | 'payment_url'
  | 'url'
  | 'slug';

function saspayCheckoutUrlFrom(data: JsonObject): { url: string; source: SaspayCheckoutUrlSource } | null {
  const direct = data.checkout_url;
  if (typeof direct === 'string' && direct.trim()) {
    return { url: direct.trim(), source: 'checkout_url' };
  }
  const link = data.payment_link;
  if (link && typeof link === 'object' && !Array.isArray(link)) {
    const nested = (link as JsonObject).url;
    if (typeof nested === 'string' && nested.trim()) {
      return { url: nested.trim(), source: 'payment_link.url' };
    }
  }
  for (const key of ['checkoutUrl', 'payment_url', 'url'] as const) {
    const candidate = data[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      return { url: candidate.trim(), source: key };
    }
  }
  /*
   * Dernier recours documenté : la réponse porte un `slug` et l'adresse est
   * `https://pay.saspay.me/checkout/<slug>` (exemple officiel de la doc, y
   * compris pour l'API de test). On ne le fait que si aucun champ d'adresse
   * n'est présent, et on le journalise.
   */
  const slug = data.slug;
  if (typeof slug === 'string' && /^[A-Za-z0-9_\-]{6,120}={0,2}$/.test(slug.trim())) {
    console.error('[saspay] adresse de guichet reconstruite depuis le slug de la session');
    return {
      url: `https://pay.saspay.me/checkout/${encodeURIComponent(slug.trim())}`,
      source: 'slug',
    };
  }
  return null;
}

/**
 * Valide une session créée par SasPay et rend son adresse de guichet.
 *
 * Chaque refus est journalisé avec la cause exacte — champ manquant, hôte
 * refusé, identifiant inexploitable — et les clés reçues (jamais les
 * valeurs) : sans cela, « la réponse n'est pas celle attendue » ne dit pas
 * au support ce qu'il faut corriger.
 */
export function parseSaspayCheckout(data: JsonObject): { id: string; checkoutUrl: string } {
  const fields = Object.keys(data).slice(0, 30).join(',');
  if (!isSaspaySessionId(data.id)) {
    console.error(`[saspay] session sans identifiant exploitable (champs reçus : ${fields})`);
    throw new SaspayApiError(0, 'invalid_checkout_id');
  }
  const found = saspayCheckoutUrlFrom(data);
  if (!found) {
    console.error(
      `[saspay] session ${saspayLogPath(String(data.id))} sans adresse de guichet (champs reçus : ${fields})`,
    );
    throw new SaspayApiError(0, 'invalid_checkout_url');
  }
  if (found.source !== 'checkout_url') {
    console.error(`[saspay] adresse de guichet lue dans « ${found.source} » (checkout_url absente)`);
  }
  const raw = found.url;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    console.error(`[saspay] adresse de guichet illisible pour la session ${saspayLogPath(String(data.id))}`);
    throw new SaspayApiError(0, 'invalid_checkout_url');
  }
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !saspayCheckoutHostAllowed(url.hostname)
  ) {
    console.error(
      `[saspay] adresse de guichet refusée : hôte=${url.hostname} protocole=${url.protocol} (attendu : *.saspay.me en HTTPS)`,
    );
    throw new SaspayApiError(0, 'checkout_url_not_allowed');
  }
  return { id: data.id, checkoutUrl: url.toString() };
}

/** Guichet hébergé pour une commande boutique.
 * Le metadata porte l'identifiant
 * local de `order_payments` : c'est la seule façon de rattacher un webhook
 * SasPay (qui ne contient pas l'id de session) à la bonne commande.
 */
export function saspayStoreReturnUrl(orderPaymentId: string): string {
  if (!isSaspayId(orderPaymentId)) throw new SaspayPublicError('Paiement boutique invalide.');
  const url = new URL(saspayAppOrigin());
  url.pathname = '/api/store-payments/saspay/return';
  url.searchParams.set('payment', orderPaymentId);
  return url.toString();
}

export async function createSaspayStoreCheckout(
  apiKey: string,
  input: {
    amount: number;
    paymentId: string;
    description: string;
    customerEmail: string;
    customerName: string;
    returnUrl: string;
  },
) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || !isSaspayId(input.paymentId)) {
    throw new SaspayPublicError('Montant ou paiement SasPay invalide.');
  }
  const data = await saspayRequest(apiKey, '/checkout-sessions/', {
    amount: `${input.amount}.00`,
    currency: 'XOF',
    description: input.description.slice(0, 200),
    customer_email: input.customerEmail,
    customer_name: input.customerName,
    return_url: input.returnUrl,
    metadata: { posmarket_order_payment_id: input.paymentId },
  });
  return parseSaspayCheckout(data);
}

/** Retrouve la session SasPay d'une transaction pour une commande boutique. */
export async function findSaspayStoreCheckoutForPayment(
  apiKey: string,
  paymentId: string,
): Promise<{ id: string; orderPaymentId?: string } | null> {
  if (!isSaspayId(paymentId)) return null;
  const data = await saspayRequest(apiKey, '/checkout-sessions/?status=PAID&page=1&page_size=100');
  if (!Array.isArray(data.results)) throw new SaspayApiError(0);
  for (const item of data.results) {
    if (!item || typeof item !== 'object') continue;
    const session = item as JsonObject;
    if (session.transaction !== paymentId || !isSaspayId(session.id)) continue;
    const metadata = session.metadata;
    const localPaymentId =
      metadata && typeof metadata === 'object'
        ? (metadata as JsonObject).posmarket_order_payment_id
        : undefined;
    return {
      id: session.id,
      orderPaymentId: isSaspayId(localPaymentId) ? localPaymentId : undefined,
    };
  }
  return null;
}


export async function getSaspayCheckoutStatus(apiKey: string, sessionId: string): Promise<SaspayCheckoutStatus> {
  if (!isSaspayId(sessionId)) throw new SaspayPublicError('Session SasPay invalide.');
  const data = await saspayRequest(apiKey, `/checkout-sessions/${encodeURIComponent(sessionId)}/status/`);
  if (data.id !== sessionId || typeof data.status !== 'string') throw new SaspayApiError(0);
  return {
    id: sessionId,
    status: data.status,
    transaction_id: isSaspayId(data.transaction_id) ? data.transaction_id : null,
    transaction_status: typeof data.transaction_status === 'string' ? data.transaction_status : null,
  };
}

export interface SaspayPayment {
  id: string;
  status: string;
  requested_amount: string;
  currency: string;
  flow_direction?: string;
  transaction_type?: string;
  debited_amount?: string;
  /** Ce que le client a réellement payé (frais inclus) — nommé `charged` par les webhooks. */
  charged?: string;
  /** Ce que le marchand reçoit après frais. */
  net_amount?: string;
  fee_charge_mode?: string;
}

export async function verifySaspayPayment(apiKey: string, paymentId: string): Promise<SaspayPayment> {
  if (!isSaspayId(paymentId)) throw new SaspayPublicError('Transaction SasPay invalide.');
  const data = await saspayRequest(apiKey, `/payments/${encodeURIComponent(paymentId)}/verify/`);
  if (data.id !== paymentId || typeof data.status !== 'string') throw new SaspayApiError(0);
  return data as unknown as SaspayPayment;
}

/** Nombre décimal normalisé, sans conversion flottante ni arrondi. */
export function normalizeSaspayAmount(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const whole = match[1].replace(/^0+(?=\d)/, '');
  return `${whole}.${(match[2] || '').padEnd(2, '0')}`;
}

/**
 * Les trois montants d'un paiement SasPay.
 *
 * `amount` (ou `requested_amount`) est le prix demandé ; il ne dit ni ce que
 * le client a débité (`charged` / `debited_amount`) ni ce que le marchand
 * touche (`net_amount`). Un reversement au vendeur se calcule sur `net`, pas
 * sur `amount` : on les expose ensemble pour ne plus confondre les trois.
 */
export function saspayPaymentAmounts(payment: SaspayPayment): {
  requested: string | null;
  charged: string | null;
  net: string | null;
  feeChargeMode: 'ADD_ON' | 'DEDUCTED' | null;
} {
  const mode = payment.fee_charge_mode;
  return {
    requested: normalizeSaspayAmount(payment.requested_amount),
    charged: normalizeSaspayAmount(payment.charged ?? payment.debited_amount),
    net: normalizeSaspayAmount(payment.net_amount),
    feeChargeMode: mode === 'ADD_ON' || mode === 'DEDUCTED' ? mode : null,
  };
}

/** L'URL de retour et l'événement seul ne constituent jamais une preuve. */
export function saspayPaymentMatches(
  session: SaspayCheckoutStatus,
  payment: SaspayPayment,
  expected: { sessionId: string; amount: number; currency: string; paymentId?: string },
): boolean {
  if (!Number.isSafeInteger(expected.amount) || expected.amount <= 0) return false;
  return session.id === expected.sessionId && session.status === 'PAID' &&
    (!session.transaction_status || session.transaction_status === 'SUCCESS') &&
    isSaspayId(session.transaction_id) && payment.id === session.transaction_id &&
    (!expected.paymentId || expected.paymentId === payment.id) && payment.status === 'SUCCESS' &&
    (!payment.flow_direction || payment.flow_direction === 'INBOUND') &&
    (!payment.transaction_type || payment.transaction_type === 'PAIEMENT') &&
    payment.currency === expected.currency &&
    normalizeSaspayAmount(payment.requested_amount) === `${expected.amount}.00`;
}

/** Les webhooks ne contiennent pas l'identifiant du checkout ; on cherche dans les sessions payées. */
/**
 * La liste des sessions payées est la seule jointure possible entre un
 * événement SasPay (qui ne porte pas l'identifiant de session) et une facture
 * locale. Une rafale de webhooks déclenchait donc autant d'appels de liste,
 * dans une limite de 300 requêtes/minute.
 *
 * Parade en deux temps, sans jamais servir une liste périmée :
 * - les appels simultanés partagent une seule requête ;
 * - une session déjà retrouvée est mémorisée pour son paiement (une
 *   re-livraison du même événement ne rappelle pas l'API).
 * Un paiement inconnu repart toujours de la liste fraîche : le webhook peut
 * précéder la mise à jour côté SasPay, et cette réponse-là doit rester
 * retentable.
 */
const SESSION_MEMORY_TTL_MS = 10 * 60_000;
const sessionMemory = new Map<string, { at: number; id: string; localTransactionId?: string }>();
const sessionInFlight = new Map<string, Promise<JsonObject[]>>();

async function saspayPaidSessions(apiKey: string): Promise<JsonObject[]> {
  const cacheKey = `${saspayMode(apiKey)}:${apiKey.slice(-6)}`;
  const pending = sessionInFlight.get(cacheKey);
  if (pending) return pending;
  const request = saspayRequest(apiKey, '/checkout-sessions/?status=PAID&page=1&page_size=100')
    .then((data) => {
      if (!Array.isArray(data.results)) throw new SaspayApiError(0);
      return data.results.filter(
        (item): item is JsonObject => Boolean(item) && typeof item === 'object',
      );
    })
    .finally(() => {
      sessionInFlight.delete(cacheKey);
    });
  sessionInFlight.set(cacheKey, request);
  return request;
}

export async function findSaspayCheckoutForPayment(apiKey: string, paymentId: string): Promise<{ id: string; localTransactionId?: string } | null> {
  if (!isSaspayId(paymentId)) return null;
  const remembered = sessionMemory.get(`${saspayMode(apiKey)}:${paymentId}`);
  if (remembered && Date.now() - remembered.at < SESSION_MEMORY_TTL_MS) {
    return { id: remembered.id, localTransactionId: remembered.localTransactionId };
  }
  // Recherche rapide sur les sessions récentes. Le cron et le retour client
  // revérifient toutes les factures locales si la session n'est pas ici.
  const results = await saspayPaidSessions(apiKey);
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const session = item as JsonObject;
    if (session.transaction === paymentId && isSaspayId(session.id)) {
      const metadata = session.metadata;
      const localTransactionId = metadata && typeof metadata === 'object'
        ? (metadata as JsonObject).posmarket_payment_id : undefined;
      const found = {
        id: session.id,
        localTransactionId: isSaspayId(localTransactionId) ? localTransactionId : undefined,
      };
      // Retrouve la facture même si la sauvegarde de l'id de session a échoué.
      if (sessionMemory.size > 500) sessionMemory.clear();
      sessionMemory.set(`${saspayMode(apiKey)}:${paymentId}`, { at: Date.now(), ...found });
      return found;
    }
  }
  return null;
}

/** HMAC de l'horodatage et des octets reçus, avec protection anti-rejeu. */
export function verifySaspayWebhookSignature(
  rawBody: Uint8Array,
  signature: string | null,
  timestamp: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !signature || !/^[a-f0-9]{64}$/.test(signature) || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds) || Math.abs(nowSeconds - seconds) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Vérifie qu'une clé répond, et sur quel environnement.
 *
 * Appelé par l'écran d'administration : c'est le seul moyen de distinguer une
 * clé de test d'une clé de production autrement qu'en lisant son préfixe, et
 * le seul endroit où l'on voit `merchant_suspended` avant le premier client.
 */
export async function saspayConnectionCheck(apiKey: string): Promise<
  | { ok: true; mode: SaspayMode }
  | { ok: false; mode: SaspayMode; message: string; code: string | null; diagnostic: string }
> {
  const mode = saspayMode(apiKey);
  if (!saspayConfigured(apiKey)) {
    return {
      ok: false,
      mode,
      message: 'Clé API SasPay absente ou mal formée (sk_live_… ou sk_test_…).',
      code: null,
      diagnostic: 'clé absente ou mal formée',
    };
  }
  try {
    // Route de lecture bon marché, déjà utilisée par le rapprochement : elle
    // prouve la clé, l'environnement et l'état du compte sans déplacer d'argent.
    await saspayRequest(apiKey, '/checkout-sessions/?page=1&page_size=1');
    return { ok: true, mode };
  } catch (error) {
    return {
      ok: false,
      mode,
      message: publicSaspayError(error),
      code: error instanceof SaspayApiError ? error.code : null,
      diagnostic: saspayErrorDiagnostic(error),
    };
  }
}

/**
 * Essai réel d'une session de guichet, pour l'administration.
 *
 * « La réponse du guichet n'est pas celle attendue » ne dit pas quel champ ni
 * quel hôte a été refusé — et l'administrateur n'a pas toujours les journaux
 * sous la main. Cette sonde crée une session de test (jamais payée, aucun
 * débit), puis rend l'hôte reçu, le format d'identifiant et les champs
 * présents. C'est ce qui permet de corriger en une passe.
 */
export type SaspayCheckoutProbeResult =
  | {
      ok: true;
      mode: SaspayMode;
      host: string;
      sessionIdFormat: 'uuid' | 'token';
      /** Champ d'où vient l'adresse (`checkout_url` attendu en premier). */
      source: string;
      fields: string[];
    }
  | {
      ok: false;
      mode: SaspayMode;
      reason: SaspayApiErrorReason | 'configuration';
      status?: number;
      code?: string | null;
      host?: string | null;
      fields?: string[];
      message: string;
    };

export async function saspayCheckoutProbe(
  apiKey: string,
  input: { amount: number; customerEmail: string; returnUrl: string },
): Promise<SaspayCheckoutProbeResult> {
  const mode = saspayMode(apiKey);
  if (!saspayConfigured(apiKey)) {
    return {
      ok: false,
      mode,
      reason: 'configuration',
      message: 'Clé API SasPay absente ou mal formée (sk_live_… ou sk_test_…).',
    };
  }
  try {
    const data = await saspayRequest(apiKey, '/checkout-sessions/', {
      amount: `${Math.max(100, Math.round(input.amount))}.00`,
      currency: 'XOF',
      description: 'Test de configuration PosMarket',
      customer_email: input.customerEmail,
      customer_name: 'Test PosMarket',
      return_url: input.returnUrl,
    });
    const fields = Object.keys(data).slice(0, 30);
    if (!isSaspaySessionId(data.id)) {
      return {
        ok: false,
        mode,
        reason: 'invalid_checkout_id',
        fields,
        message: 'SasPay a créé une session mais sans identifiant exploitable.',
      };
    }
    const found = saspayCheckoutUrlFrom(data);
    if (!found) {
      return {
        ok: false,
        mode,
        reason: 'invalid_checkout_url',
        fields,
        message: 'SasPay a créé une session mais sans adresse de guichet.',
      };
    }
    const raw = found.url;
    let host: string | null = null;
    let allowed = false;
    try {
      const url = new URL(raw);
      host = url.hostname;
      allowed =
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        saspayCheckoutHostAllowed(url.hostname);
    } catch {
      return {
        ok: false,
        mode,
        reason: 'invalid_checkout_url',
        fields,
        host: null,
        message: 'SasPay a renvoyé une adresse de guichet illisible.',
      };
    }
    if (!allowed) {
      return {
        ok: false,
        mode,
        reason: 'checkout_url_not_allowed',
        fields,
        host,
        message: `SasPay a renvoyé une adresse hors de son domaine (hôte : ${host || 'inconnu'}).`,
      };
    }
    return {
      ok: true,
      mode,
      host: host as string,
      sessionIdFormat: UUID.test(String(data.id)) ? 'uuid' : 'token',
      source: found.source,
      fields,
    };
  } catch (error) {
    return {
      ok: false,
      mode,
      reason: error instanceof SaspayApiError ? error.reason : 'configuration',
      status: error instanceof SaspayApiError ? error.status : undefined,
      code: error instanceof SaspayApiError ? error.code : null,
      message: publicSaspayError(error),
    };
  }
}

/**
 * Le guichet SasPay accepte-t-il d'être affiché dans une iframe ?
 *
 * Le paiement doit se dérouler dans la feuille de PosMarket, pas dans un
 * onglet qui fait perdre l'achat en cours. Mais un fournisseur peut interdire
 * l'encadrement (`X-Frame-Options`, `frame-ancestors`) : dans ce cas la page
 * resterait blanche, ce qui est pire qu'un onglet. On demande donc la réponse
 * au serveur, qui lit les en-têtes avant que le navigateur n'affiche quoi que
 * ce soit.
 *
 * `headers` est volontairement une simple liste de couples pour que la
 * décision reste testable sans réseau.
 */
export function saspayFrameAllowed(
  headers: { get(name: string): string | null },
  ourOrigin: string,
): boolean {
  const xfo = (headers.get('x-frame-options') || '').trim().toLowerCase();
  if (xfo) {
    // `ALLOW-FROM` n'est plus appliqué par les navigateurs : refus par défaut.
    if (xfo.includes('deny') || xfo.includes('sameorigin') || xfo.includes('allow-from')) return false;
  }
  const csp = headers.get('content-security-policy') || '';
  const directive = csp
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().startsWith('frame-ancestors'));
  if (!directive) return true;
  const sources = directive.split(/\s+/).slice(1).map((value) => value.toLowerCase());
  if (sources.length === 0) return true;
  if (sources.includes("'none'")) return false;
  let origin = '';
  try {
    origin = new URL(ourOrigin).origin.toLowerCase();
  } catch {
    origin = '';
  }
  if (sources.includes('*')) return true;
  return Boolean(origin) && sources.some((source) => source === origin || source === `${origin}/`);
}

export type SaspayFramePolicy = {
  frameable: boolean;
  host: string;
  /** Explication courte, pour les journaux et l'écran (jamais un secret). */
  reason: string;
};

const framePolicyCache = new Map<string, { at: number; policy: SaspayFramePolicy }>();
const FRAME_POLICY_TTL_MS = 10 * 60_000;

/** Lit les en-têtes du guichet (jamais suivie hors de saspay.me). */
export async function saspayCheckoutFramePolicy(checkoutUrl: string): Promise<SaspayFramePolicy> {
  let url: URL;
  try {
    url = new URL(checkoutUrl);
  } catch {
    return { frameable: false, host: '', reason: 'adresse invalide' };
  }
  if (url.protocol !== 'https:' || !saspayCheckoutHostAllowed(url.hostname)) {
    return { frameable: false, host: url.hostname, reason: 'hôte non autorisé' };
  }
  const cached = framePolicyCache.get(url.origin);
  if (cached && Date.now() - cached.at < FRAME_POLICY_TTL_MS) return cached.policy;

  let ourOrigin = '';
  try {
    ourOrigin = saspayAppOrigin();
  } catch {
    // Sans origine connue, on refuse l'encadrement plutôt que de risquer une
    // page blanche : l'onglet reste disponible.
    return { frameable: false, host: url.hostname, reason: 'APP_URL non configurée' };
  }

  let policy: SaspayFramePolicy;
  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'text/html' },
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(6_000),
    });
    // Le corps ne sert à rien : on le libère sans le lire.
    await response.body?.cancel().catch(() => undefined);
    const finalHost = new URL(response.url || url.toString()).hostname;
    if (!saspayCheckoutHostAllowed(finalHost)) {
      policy = { frameable: false, host: finalHost, reason: `redirige vers ${finalHost}` };
    } else if (saspayFrameAllowed(response.headers, ourOrigin)) {
      policy = { frameable: true, host: finalHost, reason: 'en-têtes autorisent l’encadrement' };
    } else {
      policy = { frameable: false, host: finalHost, reason: 'en-têtes interdisent l’encadrement' };
    }
  } catch {
    policy = { frameable: false, host: url.hostname, reason: 'guichet injoignable' };
  }
  if (framePolicyCache.size > 50) framePolicyCache.clear();
  framePolicyCache.set(url.origin, { at: Date.now(), policy });
  return policy;
}
