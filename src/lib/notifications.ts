import { eq, and, or, sql } from 'drizzle-orm';
import { db } from '@/db';
import {
  notificationPreferences,
  notificationOutbox,
  storeMarketing,
  profiles,
  stores,
  orders,
  storeStaff,
  adminUsers,
  systemSettings,
} from '@/db/schema';
import { isWhatsAppConfigured, sendWhatsAppTemplate, sendWhatsAppText, toE164 } from '@/lib/whatsapp';
import {
  isEmailConfigured,
  sendEmail,
  renderEmailEvent,
  orderEmailProducts,
  type ProductEmailItem,
} from '@/lib/email';
import { sendPush, getPushTokens } from '@/lib/push';
import { buildPushContent } from '@/lib/push-templates';
import { COUNTRIES } from '@/constants/countries';
import { NotificationEvent } from '@/types';
import {
  eventAppliesToVertical,
  normalizeVertical,
  type Vertical,
} from '@/lib/vertical-copy';

// ---------------------------------------------------------------------------
// Registre des événements de notification
// ---------------------------------------------------------------------------

export interface EventDefinition {
  label: string;
  /** template Meta Cloud API approuvé (obligatoire pour message initié par la plateforme) */
  templateName: string | null;
  lang: string;
  /** types considérés "marketing" : exige l'opt-in explicite */
  optIn: boolean;
}

export const NOTIFICATION_EVENTS: Record<NotificationEvent, EventDefinition> = {
  CONFIRMATION_COMMANDE: { label: 'Confirmation de commande', templateName: 'order_confirmation', lang: 'fr', optIn: false },
  COMMANDE_PRET: { label: 'Commande prête', templateName: 'order_ready', lang: 'fr', optIn: false },
  COMMANDE_EXPEDIEE: { label: 'Commande expédiée', templateName: 'order_shipped', lang: 'fr', optIn: false },
  COMMANDE_LIVREE: { label: 'Commande livrée', templateName: 'order_delivered_v2', lang: 'fr', optIn: false },
  COMMANDE_ANNULEE: { label: 'Commande annulée', templateName: 'order_cancelled', lang: 'fr', optIn: false },
  RECU_PAIEMENT: { label: 'Reçu de paiement', templateName: 'payment_receipt', lang: 'fr', optIn: false },
  RELANCE_PANIER_ABANDONNE: { label: 'Relance panier abandonné', templateName: 'abandoned_cart', lang: 'fr', optIn: true },
  NOUVELLE_COMMANDE: { label: 'Nouvelle commande', templateName: 'new_order', lang: 'fr', optIn: false },
  NOUVEAU_CLIENT: { label: 'Nouveau client', templateName: 'new_customer', lang: 'fr', optIn: false },
  ALERTE_STOCK_BAS: { label: 'Stock bas', templateName: 'low_stock_v2', lang: 'fr', optIn: false },
  RUPTURE_STOCK: { label: 'Rupture de stock', templateName: 'out_of_stock_v2', lang: 'fr', optIn: false },
  VENTE_POS: { label: 'Vente en boutique', templateName: 'pos_sale_v2', lang: 'fr', optIn: false },
  FACTURE_PAYEE: { label: 'Facture payée', templateName: 'invoice_paid', lang: 'fr', optIn: false },
  BIENVENUE: { label: 'Bienvenue', templateName: 'welcome_v2', lang: 'fr', optIn: false },
  ABONNEMENT_ACTIVE: { label: 'Abonnement activé', templateName: 'subscription_active_v2', lang: 'fr', optIn: false },
  ABONNEMENT_EXPIRANT: { label: 'Abonnement expirant', templateName: 'subscription_expiring_v2', lang: 'fr', optIn: false },
  ABONNEMENT_EXPIRE: { label: 'Abonnement expiré', templateName: 'subscription_expired_v2', lang: 'fr', optIn: false },
  BOUTIQUE_APPROUVEE: { label: 'Boutique approuvée', templateName: 'store_approved_v2', lang: 'fr', optIn: false },
  BOUTIQUE_REJETEE: { label: 'Boutique rejetée', templateName: 'store_rejected_v2', lang: 'fr', optIn: false },
  NOUVELLE_INSCRIPTION: { label: 'Nouvelle inscription', templateName: 'new_signup_v2', lang: 'fr', optIn: false },
  COMMANDE_A_PREPARER: { label: 'Commande à préparer', templateName: null, lang: 'fr', optIn: false },
  DEMANDE_AVIS: { label: 'Demande d\'avis', templateName: null, lang: 'fr', optIn: false },
  NOUVEL_AVIS: { label: 'Nouvel avis', templateName: null, lang: 'fr', optIn: false },
  BOUTIQUE_EN_ATTENTE: { label: 'Boutique en attente', templateName: null, lang: 'fr', optIn: false },
  RAPPORT_VENDEUR_HEBDO: { label: 'Rapport hebdomadaire', templateName: null, lang: 'fr', optIn: false },
  RAPPORT_ADMIN: { label: 'Rapport hebdomadaire', templateName: null, lang: 'fr', optIn: false },
  RECAP_VENTES_JOUR: { label: 'Récap ventes du jour', templateName: null, lang: 'fr', optIn: false },
  PAIEMENT_INCIDENT: { label: 'Paiement en erreur', templateName: null, lang: 'fr', optIn: false },
  PAIEMENT_ECHOUE: { label: 'Paiement non abouti', templateName: null, lang: 'fr', optIn: false },
  ACCES_FICHIER: { label: 'Achat numérique prêt', templateName: null, lang: 'fr', optIn: false },
  // Pas de gabarit Meta : c'est un message utile, pas un message marketing, et
  // il part par e-mail et notification push (canaux sans validation préalable).
  LIVRAISON_ECHEC: { label: 'Livraison non aboutie', templateName: null, lang: 'fr', optIn: false },
  // Marketing vendeur : aucun gabarit Meta n'est requis. Ces messages partent
  // par e-mail et push (canaux sans validation préalable), et par WhatsApp
  // lorsque le client a une conversation ouverte. Les relances sont
  // « opt-in » : un client qui a refusé les nouvelles n'en reçoit pas.
  RELANCE_CLIENT_DORMANT: { label: 'Relance client', templateName: null, lang: 'fr', optIn: true },
  PARRAINAGE_RECOMPENSE: { label: 'Récompense de parrainage', templateName: null, lang: 'fr', optIn: false },
  OFFRE_RECUE: { label: 'Offre reçue', templateName: null, lang: 'fr', optIn: false },
  OFFRE_ACCEPTEE: { label: 'Réponse à une offre', templateName: null, lang: 'fr', optIn: false },
  ABONNEMENT_RAPPEL: { label: 'Rappel d’abonnement', templateName: null, lang: 'fr', optIn: false },
  // Annonce d'une vente flash : marketing, donc opt-in explicite. Aucun
  // gabarit Meta — le message part par e-mail et push (le partage WhatsApp du
  // vendeur reste un lien `wa.me` côté navigateur, pas un envoi serveur).
  VENTE_FLASH: { label: 'Vente flash', templateName: null, lang: 'fr', optIn: true },
};

// ---------------------------------------------------------------------------
// Préférences (opt-in) — canal-aware
// ---------------------------------------------------------------------------

async function ensurePreference(
  userId: string | null,
  channel: 'whatsapp' | 'email' | 'push',
  eventType: NotificationEvent,
  phone: string,
  email?: string | null,
): Promise<void> {
  if (!userId) return;
  const key = channel === 'whatsapp' ? phone : '';
  const exists = await db
    .select({ id: notificationPreferences.id })
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.eventType, eventType),
        eq(notificationPreferences.channel, channel),
        eq(notificationPreferences.phone, key),
      ),
    )
    .limit(1);
  if (exists.length === 0) {
    await db
      .insert(notificationPreferences)
      .values({ userId, phone: key, email: channel === 'email' ? email || null : null, eventType, enabled: true, channel });
  }
}

export async function isEventEnabled(
  userId: string | null,
  phone: string,
  eventType: NotificationEvent,
  channel: 'whatsapp' | 'email' | 'push' = 'whatsapp',
): Promise<boolean> {
  if (!userId) return true;
  const key = channel === 'whatsapp' ? phone : '';
  const rows = await db
    .select({ enabled: notificationPreferences.enabled })
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.eventType, eventType),
        eq(notificationPreferences.channel, channel),
        eq(notificationPreferences.phone, key),
      ),
    )
    .limit(1);
  if (rows.length === 0) return true; // défaut : activé (transactionnel)
  return rows[0].enabled !== false;
}

export async function setNotificationPreference(
  userId: string,
  phone: string,
  eventType: NotificationEvent,
  enabled: boolean,
  channel: 'whatsapp' | 'email' | 'push' = 'whatsapp',
  email?: string | null,
): Promise<void> {
  const e164 = channel === 'whatsapp' ? toE164(phone) : '';
  if (channel === 'whatsapp' && !e164) return;
  if (channel === 'email' && !email) return;
  await ensurePreference(userId, channel, eventType, e164, email);
  await db
    .update(notificationPreferences)
    .set({ enabled })
    .where(
      and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.eventType, eventType),
        eq(notificationPreferences.channel, channel),
        eq(notificationPreferences.phone, e164),
      ),
    );
}

export async function listNotificationPreferences(userId: string) {
  const rows = await db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId));
  return rows;
}

// ---------------------------------------------------------------------------
// Envoi (via outbox → Meta Cloud API + email SMTP)
// ---------------------------------------------------------------------------

export interface NotifyInput {
  userId?: string | null;
  /** Numéro brut (national "97 12 34 56", "+229...") → normalisé E.164 */
  phone?: string | null;
  phoneE164?: string;
  /** Adresse email du destinataire (canal email) */
  email?: string | null;
  eventType: NotificationEvent;
  /** corps de secours si le template n'est pas configuré côté Meta */
  body: string;
  title?: string;
  /** paramètres du template, ordre = ordre des {{1}}, {{2}}... dans le template */
  templateParams?: string[];
  /** Données structurées pour le rendu EMAIL uniquement (champs typés par événement, voir src/lib/email.ts). */
  emailData?: Record<string, string | number | null | undefined | ProductEmailItem[]>;
  /** pour RELANCE_PANIER_ABANDONNE etc. */
  scheduledAt?: Date;
  /** clé de déduplication pour les jobs planifiés (stockée dans params des lignes email) */
  marker?: string;
}

/** Le push est actif par défaut pour le transactionnel, jamais pour le marketing. */
async function isPushEnabled(userId: string, eventType: NotificationEvent): Promise<boolean> {
  const rows = await db
    .select({ enabled: notificationPreferences.enabled })
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.userId, userId),
        eq(notificationPreferences.eventType, eventType),
        eq(notificationPreferences.channel, 'push'),
        eq(notificationPreferences.phone, ''),
      ),
    )
    .limit(1);
  if (rows.length === 0) return !NOTIFICATION_EVENTS[eventType]?.optIn;
  return rows[0].enabled !== false;
}

/**
 * Type de boutique du message, résolu une seule fois par envoi.
 *
 * Les appelants passent rarement le type : ils passent le `storeSlug`, déjà
 * présent dans presque tous les `emailData`. On le lit donc ici, avec un cache
 * mémoire court — une commande déclenche deux à trois envois, il serait absurde
 * de requêter trois fois la même boutique.
 */
const VERTICAL_CACHE_TTL_MS = 5 * 60_000;
const verticalCache = new Map<string, { vertical: Vertical; at: number }>();

export async function resolveVertical(input: {
  storeSlug?: unknown;
  businessType?: unknown;
  fulfillment?: unknown;
}): Promise<Vertical> {
  const direct = normalizeVertical(input.businessType ?? input.fulfillment);
  if (direct) return direct;

  const slug = String(input.storeSlug ?? '').trim();
  if (!slug) return 'shopping';

  const cached = verticalCache.get(slug);
  if (cached && Date.now() - cached.at < VERTICAL_CACHE_TTL_MS) return cached.vertical;

  const [row] = await db
    .select({ businessType: stores.businessType })
    .from(stores)
    .where(eq(stores.slug, slug))
    .limit(1)
    .catch(() => []);
  const vertical = normalizeVertical(row?.businessType) ?? 'shopping';
  verticalCache.set(slug, { vertical, at: Date.now() });
  return vertical;
}

/** Clé d'idempotence : un message, un canal, un destinataire, une fois. */
function buildDedupeKey(
  eventType: string,
  channel: string,
  marker: string | null | undefined,
  recipient: string | null | undefined,
): string | null {
  const clean = String(marker || '').trim();
  if (!clean) return null;
  return `${eventType}:${channel}:${clean}:${String(recipient || '').trim().slice(0, 80)}`;
}

export async function notify(input: NotifyInput): Promise<{ ok: boolean; skipped?: boolean }> {
  const phone = input.phoneE164 || toE164(input.phone || '');
  const email = String(input.email || '').trim();
  const eventType = input.eventType;
  const userId = input.userId || null;
  const def = NOTIFICATION_EVENTS[eventType];

  /*
   * Le type de boutique décide du texte **et** de l'existence du message : un
   * produit numérique n'a ni expédition ni rupture de stock. Le filtre est ici,
   * pas chez chaque appelant, pour qu'aucun futur envoi ne le contourne.
   */
  const vertical = await resolveVertical({
    storeSlug: (input.emailData as Record<string, unknown> | undefined)?.storeSlug,
    businessType: (input.emailData as Record<string, unknown> | undefined)?.vertical,
  });
  if (!eventAppliesToVertical(eventType, vertical)) return { ok: true, skipped: true };

  // Le rendu (e-mail) et le push lisent le type ici : un seul point d'entrée.
  const emailData = { ...(input.emailData || {}), vertical } as NotifyInput['emailData'];

  const wantWhatsapp = isWhatsAppConfigured() && !!phone;
  const wantEmail = (await isEmailConfigured()) && !!email;

  // Push : indépendant de WhatsApp et de l'e-mail. Il faut au moins un appareil
  // actif ; le contenu est rendu par `buildPushContent` à partir des mêmes
  // données que l'e-mail.
  const deviceTokens = userId ? await getPushTokens(userId) : [];
  const pushEnabled =
    userId && deviceTokens.length > 0 ? await isPushEnabled(userId, eventType) : false;
  const printPush = !!userId && pushEnabled;
  const pushContent = printPush
    ? buildPushContent(eventType, {
        title: input.title,
        body: input.body,
        emailData: input.emailData,
      })
    : null;

  const scheduledAt = input.scheduledAt || null;
  const isFuture = !!scheduledAt && scheduledAt > new Date();

  // In-app : une ligne est toujours persistée pour le destinataire (fil de
  // notifications dans l'espace vendeur). Quand le push part, c'est la ligne
  // PUSH qui sert d'entrée d'historique : une seule ligne par événement.
  if (userId && !pushContent) {
    await db
      .insert(notificationOutbox)
      .values({
        recipientUserId: userId,
        recipientPhone: phone || '',
        recipientEmail: email || null,
        eventType,
        title: input.title || def?.label || null,
        body: input.body,
        provider: 'inapp',
        status: 'SENT',
        templateName: null,
        params: {},
        sentAt: new Date(),
        dedupeKey: buildDedupeKey(eventType, 'inapp', input.marker, email || phone || userId),
      })
      .onConflictDoNothing()
      .catch(() => {});
  }

  if (pushContent && userId) {
    try {
      await ensurePreference(userId, 'push', eventType, '');
      const [row] = await db
        .insert(notificationOutbox)
        .values({
          recipientUserId: userId,
          recipientPhone: '',
          recipientEmail: null,
          eventType,
          title: pushContent.title,
          body: pushContent.body,
          provider: 'push',
          status: isFuture ? 'SCHEDULED' : 'PENDING',
          templateName: null,
          params: { url: pushContent.url, channelId: pushContent.channelId, marker: input.marker || null },
          scheduledAt,
          dedupeKey: buildDedupeKey(eventType, 'push', input.marker, userId),
        })
        .onConflictDoNothing()
        .returning();
      if (row && !isFuture) await deliverOutboxRow(row.id);
    } catch (err) {
      console.error('[notify] push insert error:', err);
    }
  }

  if (!wantWhatsapp && !wantEmail) return { ok: true, skipped: !pushContent };

  // Préférences par canal : activé par défaut pour le transactionnel ;
  // l'opt-in explicite est requis pour le marketing. Un « off » explicite
  // dans les paramètres (UI) coupe le canal concerné, quel que soit le type.
  const waEnabled = wantWhatsapp ? await isEventEnabled(userId, phone, eventType, 'whatsapp') : false;
  const emEnabled = wantEmail ? await isEventEnabled(userId, '', eventType, 'email') : false;

  const printWhatsapp = wantWhatsapp && waEnabled;
  const printEmail = wantEmail && emEnabled;

  if (!printWhatsapp && !printEmail) {
    if (def?.optIn) {
      if (wantWhatsapp) await ensurePreference(userId, 'whatsapp', eventType, phone, null);
      if (wantEmail) await ensurePreference(userId, 'email', eventType, '', email);
    }
    return { ok: true, skipped: !pushContent };
  }

  if (printWhatsapp) {
    await ensurePreference(userId, 'whatsapp', eventType, phone, null);
  }
  if (printEmail) {
    await ensurePreference(userId, 'email', eventType, '', email);
  }

  const templateName = def?.templateName || null;
  const params = input.templateParams || [];

  let inserted = 0;
  try {
    if (printWhatsapp) {
      const [row] = await db
        .insert(notificationOutbox)
        .values({
          recipientUserId: userId,
          recipientPhone: phone,
          eventType,
          title: input.title || def?.label || null,
          body: input.body,
          provider: 'whatsapp',
          status: input.scheduledAt && input.scheduledAt > new Date() ? 'SCHEDULED' : 'PENDING',
          templateName,
          params: params,
          scheduledAt: input.scheduledAt || null,
          dedupeKey: buildDedupeKey(eventType, 'wa', input.marker, phone),
        })
        .onConflictDoNothing()
        .returning();
      const isFuture = input.scheduledAt && input.scheduledAt > new Date();
      if (row && !isFuture) await deliverOutboxRow(row.id);
      if (row) inserted++;
    }

    if (printEmail) {
      const [row] = await db
        .insert(notificationOutbox)
        .values({
          recipientUserId: userId,
          recipientPhone: '',
          recipientEmail: email,
          eventType,
          title: input.title || def?.label || null,
          body: input.body,
          provider: 'email',
          status: input.scheduledAt && input.scheduledAt > new Date() ? 'SCHEDULED' : 'PENDING',
          templateName,
          params: { marker: input.marker || null, d: emailData || {} },
          scheduledAt: input.scheduledAt || null,
          dedupeKey: buildDedupeKey(eventType, 'email', input.marker, email),
        })
        .onConflictDoNothing()
        .returning();
      const isFuture = input.scheduledAt && input.scheduledAt > new Date();
      if (row && !isFuture) await deliverOutboxRow(row.id);
      if (row) inserted++;
    }

    return { ok: true, skipped: inserted === 0 };
  } catch (err) {
    console.error('[notify] insert error:', err);
    return { ok: false };
  }
}

async function deliverOutboxRow(id: string): Promise<{ ok: boolean }> {
  const [row] = await db.select().from(notificationOutbox).where(eq(notificationOutbox.id, id)).limit(1);
  if (!row) return { ok: false };

  if (row.provider === 'push') {
    if (!row.recipientUserId) {
      await db
        .update(notificationOutbox)
        .set({ status: 'SKIPPED', error: 'Destinataire inconnu.' })
        .where(eq(notificationOutbox.id, id));
      return { ok: false };
    }
    const params = (row.params || {}) as {
      url?: string;
      channelId?: 'orders' | 'stock' | 'account' | 'promos';
    };
    const result = await sendPush(row.recipientUserId, {
      title: row.title || 'PosMarket',
      body: row.body,
      url: params.url,
      channelId: params.channelId,
    });

    if (!result.ok) {
      const attempts = (row.attempts || 0) + 1;
      await db
        .update(notificationOutbox)
        .set({
          status: attempts >= 3 ? 'FAILED' : 'PENDING',
          attempts,
          error: result.error || 'Envoi push impossible.',
        })
        .where(eq(notificationOutbox.id, id));
      return { ok: false };
    }

    await db
      .update(notificationOutbox)
      .set({ status: 'SENT', messageId: result.ticketId || null, sentAt: new Date(), error: null })
      .where(eq(notificationOutbox.id, id));
    return { ok: true };
  }

  if (row.provider === 'email') {
    const raw = row.params;
    let emailData: Record<string, string | number | null | undefined | ProductEmailItem[]> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      emailData = ((raw as { d?: Record<string, string | number | null | undefined | ProductEmailItem[]> }).d || {});
    }
    const rendered = await renderEmailEvent(row.eventType, {
      title: row.title || undefined,
      body: row.body,
      emailData,
    });
    const result = await sendEmail({ to: row.recipientEmail || '', subject: rendered.subject, html: rendered.html, text: rendered.text });

    if (result.error) {
      const attempts = (row.attempts || 0) + 1;
      await db
        .update(notificationOutbox)
        .set({ status: attempts >= 3 ? 'FAILED' : 'PENDING', attempts, error: result.error })
        .where(eq(notificationOutbox.id, id));
      return { ok: false };
    }

    await db
      .update(notificationOutbox)
      .set({ status: 'SENT', messageId: result.messageId || null, sentAt: new Date(), error: null })
      .where(eq(notificationOutbox.id, id));
    return { ok: true };
  }

  let templateComponents: Array<Record<string, unknown>> = [];
  const params = (row.params as string[]) || [];
  if (params.length > 0) {
    templateComponents = [
      { type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) },
    ];
  }

  const eventKey = row.eventType as NotificationEvent;
  const useTemplate = !!row.templateName && process.env.WHATSAPP_FORCE_TEXT !== 'true';
  const result = useTemplate && row.templateName
    ? await sendWhatsAppTemplate(row.recipientPhone, row.templateName, templateComponents, NOTIFICATION_EVENTS[eventKey]?.lang || 'fr')
    : await sendWhatsAppText(row.recipientPhone, row.body);

  if (result.error) {
    const attempts = (row.attempts || 0) + 1;
    await db
      .update(notificationOutbox)
      .set({ status: attempts >= 3 ? 'FAILED' : 'PENDING', attempts, error: result.error })
      .where(eq(notificationOutbox.id, id));
    return { ok: false };
  }

  await db
    .update(notificationOutbox)
    .set({ status: 'SENT', messageId: result.messageId || null, sentAt: new Date(), error: null })
    .where(eq(notificationOutbox.id, id));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Traitement de la file (cron) + expirations d'abonnement
// ---------------------------------------------------------------------------

/** Envoie tout ce qui est dû/hors-file, réessaie les échecs (< 3 tentatives). */
export async function processDueNotifications(): Promise<{ processed: number }> {
  const due = await db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      or(
        and(eq(notificationOutbox.status, 'PENDING'), sql`${notificationOutbox.scheduledAt} IS NULL`),
        and(eq(notificationOutbox.status, 'SCHEDULED'), sql`${notificationOutbox.scheduledAt} <= now()`),
        and(eq(notificationOutbox.status, 'FAILED'), sql`${notificationOutbox.attempts} < 3`),
      ),
    )
    .orderBy(notificationOutbox.createdAt)
    .limit(100);

  let processed = 0;
  for (const { id } of due) {
    const result = await deliverOutboxRow(id);
    if (result.ok) processed++;
  }
  return { processed };
}

// ---------------------------------------------------------------------------
// Récupération des cibles (téléphones + emails)
// ---------------------------------------------------------------------------

export async function getStoreContact(storeId: string): Promise<{
  name: string;
  slug: string;
  phone: string;
  email: string;
  ownerId: string | null;
} | null> {
  const [store] = await db
    .select({
      name: stores.name,
      slug: stores.slug,
      phone: stores.phone,
      email: stores.email,
      settings: stores.settings,
      ownerId: stores.userId,
    })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);
  if (!store) return null;
  const settings = (store.settings || {}) as Record<string, unknown> | null;
  const phone = store.phone || (settings?.phone as string) || '';
  const email = store.email || (settings?.email as string) || '';
  return { name: store.name, slug: store.slug || '', phone, email, ownerId: store.ownerId };
}

export async function getStorePhone(storeId: string): Promise<{ name: string; slug: string; phone: string; email: string; ownerId: string | null } | null> {
  const contact = await getStoreContact(storeId);
  if (!contact) return null;
  return { name: contact.name, slug: contact.slug, phone: contact.phone, email: contact.email, ownerId: contact.ownerId };
}

export async function getProfilePhone(userId: string): Promise<string> {
  const [p] = await db.select({ phone: profiles.phone }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return p?.phone || '';
}

export async function getProfileEmail(userId: string): Promise<string> {
  const [p] = await db.select({ email: profiles.email }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return p?.email || '';
}

/**
 * Prévient l'acheteur qu'un paiement d'abonnement n'a pas abouti.
 * Déclenché par les webhooks de paiement (Kkiapay, FedaPay, FeexPay).
 */
export async function notifyPaymentFailed(input: {
  userId: string;
  amount?: number | string | null;
  provider: string;
  reference?: string;
}): Promise<void> {
  if (!input.userId) return;
  const amount = Number(input.amount || 0);
  await notify({
    userId: input.userId,
    phone: await getProfilePhone(input.userId),
    email: await getProfileEmail(input.userId),
    eventType: 'PAIEMENT_ECHOUE',
    title: 'Paiement non abouti',
    body: `Votre paiement${amount ? ` de ${new Intl.NumberFormat('fr-FR').format(amount)} FCFA` : ''} n'a pas abouti. Réessayez depuis votre espace abonnement.`,
    templateParams: [input.provider, String(amount)],
    emailData: { amount, provider: input.provider, tx: input.reference || '' },
  }).catch(() => {});
}

/** Téléphone des admins (NOUVELLE_INSCRIPTION etc.) : system_settings -> env. */
export async function getAdminPhones(): Promise<string[]> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, 'admin_whatsapp_phones')).limit(1);
  const fromDb = row?.value ? row.value.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const fromEnv = (process.env.WHATSAPP_ADMIN_PHONES || '').split(',').map((s) => s.trim()).filter(Boolean);
  return [...new Set([...fromDb, ...fromEnv])];
}

/** Emails des admins : admin_users + system_settings admin_emails -> env ADMIN_EMAILS. */
export async function getAdminEmails(): Promise<string[]> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, 'admin_emails'))
    .limit(1)
    .catch(() => []);
  const fromDb = row?.value ? row.value.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const fromEnv = (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const users = await db
    .select({ email: adminUsers.email })
    .from(adminUsers)
    .where(eq(adminUsers.isActive, true))
    .catch(() => [] as { email: string }[]);
  const fromUsers = users.map((u) => u.email).filter(Boolean);
  return [...new Set([...fromDb, ...fromEnv, ...fromUsers])];
}

/** Emails des membres du staff d'une boutique (store_staff -> profiles.email). */
export async function getStaffEmails(storeId: string): Promise<string[]> {
  const rows = await db
    .select({ email: profiles.email })
    .from(storeStaff)
    .leftJoin(profiles, eq(storeStaff.userId, profiles.id))
    .where(eq(storeStaff.storeId, storeId))
    .catch(() => []);
  return [...new Set(rows.map((r) => r.email).filter((e): e is string => !!e))];
}

/** Notifie tout le staff d'une boutique (mail). */
export async function notifyStaff(
  storeId: string,
  eventType: NotificationEvent,
  input: Omit<NotifyInput, 'eventType' | 'email' | 'userId' | 'phone'>,
): Promise<{ sent: number }> {
  const emails = await getStaffEmails(storeId);
  let sent = 0;
  for (const email of emails) {
    await notify({ ...input, eventType, email });
    sent++;
  }
  return { sent };
}

// ---------------------------------------------------------------------------
// Abonnements expirants / expirés (déclenché par le cron)
// ---------------------------------------------------------------------------

export async function checkSubscriptionExpirations(): Promise<{ sent: number }> {
  const in7 = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const expiring = await db
    .select({
      id: profiles.id,
      phone: profiles.phone,
      email: profiles.email,
      tier: profiles.subscriptionTier,
      end: profiles.subscriptionEndDate,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.subscriptionStatus, 'ACTIVE'),
        sql`${profiles.subscriptionEndDate} > now()`,
        sql`${profiles.subscriptionEndDate} <= ${in7}`,
      ),
    );

  const expired = await db
    .select({
      id: profiles.id,
      phone: profiles.phone,
      email: profiles.email,
      tier: profiles.subscriptionTier,
      end: profiles.subscriptionEndDate,
    })
    .from(profiles)
    .where(and(eq(profiles.subscriptionStatus, 'ACTIVE'), sql`${profiles.subscriptionEndDate} <= now()`));

  let sent = 0;

  /*
   * Deux rappels, pas sept.
   *
   * Jusqu'ici cette fonction n'avait aucun marqueur : « votre abonnement expire
   * bientôt » partait chaque matin pendant toute la fenêtre de 7 jours, puis
   * « votre abonnement a expiré » chaque matin tant que le statut restait
   * ACTIVE — c'est-à-dire indéfiniment. On garde donc deux échéances utiles
   * (J-7 et J-1) et un seul avis d'expiration, identifiés par la date de fin :
   * un renouvellement crée une nouvelle date, donc de nouveaux rappels.
   */
  for (const p of expiring) {
    const endDate = p.end ? new Date(p.end) : null;
    if (!endDate) continue;
    const daysLeft = Math.ceil((endDate.getTime() - Date.now()) / 86_400_000);
    // J-7 puis J-1, et rien entre les deux : le premier rappel suffit.
    const milestone = daysLeft <= 1 ? 'j1' : daysLeft >= 7 ? 'j7' : null;
    if (!milestone) continue;
    const endKey = endDate.toISOString().slice(0, 10);

    const res = await notify({
      userId: p.id,
      phone: p.phone,
      email: p.email,
      eventType: 'ABONNEMENT_EXPIRANT',
      title: 'Abonnement expirant',
      body:
        milestone === 'j1'
          ? `Votre abonnement ${p.tier || 'PRO'} expire demain. Rendez-vous dans votre compte pour le renouveler.`
          : `Votre abonnement ${p.tier || 'PRO'} expire dans 7 jours. Rendez-vous dans votre compte pour le renouveler.`,
      templateParams: [p.tier || '', milestone === 'j1' ? '1' : '7'],
      emailData: { tier: p.tier || '', days: milestone === 'j1' ? '1' : '7' },
      marker: `expiring-${endKey}-${milestone}`,
    });
    if (res.ok && !res.skipped) sent++;
  }

  for (const p of expired) {
    const endDate = p.end ? new Date(p.end) : null;
    if (!endDate) continue;
    const endKey = endDate.toISOString().slice(0, 10);

    const res = await notify({
      userId: p.id,
      phone: p.phone,
      email: p.email,
      eventType: 'ABONNEMENT_EXPIRE',
      title: 'Abonnement expiré',
      body: `Votre abonnement ${p.tier || 'PRO'} a expiré. Votre compte est en pause, choisissez une formule pour le réactiver.`,
      templateParams: [p.tier || ''],
      emailData: { tier: p.tier || '' },
      // Une seule fois par échéance : l'ancien statut restait ACTIVE, donc la
      // même alerte repartait tous les jours.
      marker: `expired-${endKey}`,
    });
    if (res.ok && !res.skipped) sent++;
  }
  return { sent };
}

// ---------------------------------------------------------------------------
// Jobs planifiés (cron /api/cron/notifications)
// ---------------------------------------------------------------------------

/**
 * Le cron de notifications tourne chaque jour (`0 8 * * *` dans vercel.json).
 * Les rapports « hebdomadaires » doivent donc se planifier eux-mêmes : sans ce
 * garde-fou ils étaient envoyés tous les jours, le marqueur de déduplication
 * changeant de date à chaque exécution.
 */
const WEEKLY_REPORT_DAY = 1; // lundi

function isWeeklyReportDay(now = new Date()): boolean {
  return now.getUTCDay() === WEEKLY_REPORT_DAY;
}

/** Marqueur de déduplication à l'échelle de la semaine ISO (ex. `week-2026-W41`). */
function isoWeekMarker(now = new Date()): string {
  // Copie locale : la normalisation ISO travaille sur le lundi de la semaine.
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7; // 1 = lundi ... 7 = dimanche
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `week-${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

async function alreadyNotified(eventType: NotificationEvent, marker: string): Promise<boolean> {
  if (!marker) return false;
  const rows = await db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(and(eq(notificationOutbox.eventType, eventType), sql`${notificationOutbox.params}::text ILIKE ${`%${marker}%`}`))
    .limit(1)
    .catch(() => [] as Array<{ id: string }>);
  return rows.length > 0;
}

/** Demande d'avis (J+2 après commande livrée/terminée). */
export async function sendPendingReviewRequests(): Promise<{ sent: number }> {
  const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  /*
   * Dès qu'un vendeur règle le système « avis » dans son panneau Marketing,
   * c'est SON réglage qui pilote les demandes (délai, remerciement, ou arrêt
   * complet) : `runMarketingJobs` prend le relais, et cette tâche historique se
   * retire pour ne pas envoyer deux messages pour la même commande.
   */
  const configuredReviewStores = new Set(
    (
      await db
        .select({ storeId: storeMarketing.storeId })
        .from(storeMarketing)
        .where(eq(storeMarketing.system, 'reviews'))
        .catch(() => [])
    ).map((row) => row.storeId),
  );
  const ordersToAsk = await db
    .select({ id: orders.id, storeId: orders.storeId, buyerEmail: orders.buyerEmail, buyerUserId: orders.buyerUserId, total: orders.total })
    .from(orders)
    .where(and(eq(orders.status, 'COMPLETED'), sql`${orders.date} <= ${cutoff}`))
    .limit(50);

  let sent = 0;
  for (const order of ordersToAsk) {
    if (order.storeId && configuredReviewStores.has(order.storeId)) continue;
    const email = order.buyerEmail || (order.buyerUserId ? await getProfileEmail(order.buyerUserId) : '');
    if (!email && !order.buyerUserId) continue;
    /*
     * Un client, une demande par mois — pas une par commande. Celui qui achète
     * trois fois dans la semaine recevait trois demandes d'avis identiques.
     */
    const monthKey = new Date().toISOString().slice(0, 7);
    const clientKey = String(order.buyerUserId || order.buyerEmail || '').trim().toLowerCase();
    const marker = clientKey ? `review-${clientKey}-${monthKey}` : `order-${order.id.slice(0, 8).toUpperCase()}`;
    if (await alreadyNotified('DEMANDE_AVIS', marker)) continue;
    const contact = order.storeId ? await getStoreContact(order.storeId) : null;
    const shortId = order.id.slice(0, 8).toUpperCase();
    const res = await notify({
      userId: order.buyerUserId,
      email,
      eventType: 'DEMANDE_AVIS',
      title: 'Donnez votre avis',
      body: `Merci pour votre achat${contact ? ` chez ${contact.name}` : ''}. Partagez votre expérience en laissant un avis sur vos produits.`,
      templateParams: [contact?.name || 'PosMarket'],
      emailData: { order: shortId, orderId: order.id, store: contact?.name || '', storeSlug: contact?.slug || '' },
      marker,
    });
    if (res.ok) sent++;
  }
  return { sent };
}

/*
 * Même règle que `countsAsSale` dans `src/lib/sale-truth.ts`, écrite en SQL pour
 * les agrégats : une commande encore sur un guichet en ligne n'est pas une
 * vente. Sans ce filtre, le récap du soir et le rapport hebdomadaire annonçaient
 * au vendeur un chiffre d'affaires qu'il ne retrouvait pas sur son compte.
 */
const saleOnlySql = sql`(
  UPPER(COALESCE(${orders.paymentStatus}, '')) = 'PAID'
  OR lower(COALESCE(${orders.paymentProvider}, '')) IN ('', 'cod', 'ussd')
) AND UPPER(COALESCE(${orders.status}, '')) NOT IN ('CANCELLED', 'ANNULEE', 'ANNULE')`;

/** Récap journalier des ventes par boutique → staff. */
export async function sendStaffDailyRecap(): Promise<{ sent: number }> {
  if (!(await isEmailConfigured())) return { sent: 0 };
  /*
   * Journée de Cotonou (UTC+1, sans heure d'été) : le serveur est en UTC, donc
   * `setHours(0)` coupait la journée à 1 h du matin locale. Et le récap part
   * désormais le soir, quand la journée est terminée — à 9 h il annonçait
   * « 2 commandes » sur une matinée qui ne faisait que commencer.
   */
  const COTONOU_OFFSET_MS = 60 * 60 * 1000;
  const local = new Date(Date.now() + COTONOU_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  const today = new Date(local.getTime() - COTONOU_OFFSET_MS);
  const marker = `day-${local.toISOString().slice(0, 10)}`;

  const storeRows = await db
    .select({
      id: stores.id,
      name: stores.name,
      slug: stores.slug,
      userId: stores.userId,
      email: stores.email,
      businessType: stores.businessType,
    })
    .from(stores)
    .where(eq(stores.status, 'APPROVED'));
  let sent = 0;
  for (const store of storeRows) {
    const [agg] = await db
      .select({
        count: sql<number>`count(${orders.id})::int`,
        total: sql<string>`coalesce(sum(${orders.total})::numeric, 0)::text`,
      })
      .from(orders)
      .where(and(eq(orders.storeId, store.id), sql`${orders.date} >= ${today}`, saleOnlySql));
    const count = Number(agg?.count || 0);
    const total = Number(agg?.total || 0);
    // Aucune vente : aucun e-mail. Un récap vide n'apprend rien.
    if (count === 0) continue;

    const email =
      (store.userId ? await getProfileEmail(store.userId) : '') ||
      store.email ||
      (await getStaffEmails(store.id))[0] ||
      '';
    if (!email && !store.userId) continue;
    if (await alreadyNotified('RECAP_VENTES_JOUR', `${marker}-${store.id.slice(0, 8)}`)) continue;

    const totalStr = new Intl.NumberFormat('fr-FR').format(total);

    /*
     * Un seul e-mail par boutique. Il partait auparavant une fois pour le
     * propriétaire **et** une fois par membre du staff : trois personnes, trois
     * fois le même message, tous les jours. Le staff garde l'historique dans
     * l'application, sans boîte mail encombrée.
     */
    const res = await notify({
      userId: store.userId || null,
      email,
      eventType: 'RECAP_VENTES_JOUR',
      title: `Récap des ventes — ${store.name}`,
      body: `Ventes du jour chez ${store.name} : ${count} commande(s) pour ${totalStr} FCFA.`,
      templateParams: [store.name, String(count), totalStr],
      emailData: { store: store.name, storeSlug: store.slug, count, total: totalStr },
      marker: `${marker}-${store.id.slice(0, 8)}`,
    });
    if (res.ok && !res.skipped) sent++;
  }
  return { sent };
}

/** Rapport hebdomadaire vendeurs (CA sur les 7 derniers jours). */
export async function sendWeeklyVendorReports(): Promise<{ sent: number; skipped?: boolean }> {
  if (!isWeeklyReportDay()) return { sent: 0, skipped: true };
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const marker = isoWeekMarker();

  const storeRows = await db
    .select({ id: stores.id, name: stores.name, slug: stores.slug, userId: stores.userId, email: stores.email, settings: stores.settings })
    .from(stores)
    .where(eq(stores.status, 'APPROVED'));
  let sent = 0;
  for (const store of storeRows) {
    const [agg] = await db
      .select({
        count: sql<number>`count(${orders.id})::int`,
        total: sql<string>`coalesce(sum(${orders.total})::numeric, 0)::text`,
      })
      .from(orders)
      .where(and(eq(orders.storeId, store.id), sql`${orders.date} >= ${since}`, saleOnlySql));
    const count = Number(agg?.count || 0);
    const total = Number(agg?.total || 0);
    if (count === 0) continue;

    const settings = (store.settings || {}) as Record<string, unknown> | null;
    const email = store.email || (settings?.email as string) || (store.userId ? await getProfileEmail(store.userId) : '');
    if (!email && !store.userId) continue;
    if (await alreadyNotified('RAPPORT_VENDEUR_HEBDO', `${marker}-${store.id.slice(0, 8)}`)) continue;

    const totalStr = new Intl.NumberFormat('fr-FR').format(total);
    const res = await notify({
      userId: store.userId,
      email,
      eventType: 'RAPPORT_VENDEUR_HEBDO',
      title: `Votre rapport hebdomadaire — ${store.name}`,
      body: `La semaine dernière, ${store.name} a généré ${totalStr} FCFA sur ${count} commande(s). Bonne lancée !`,
      templateParams: [store.name, String(count), totalStr],
      emailData: { store: store.name, storeSlug: store.slug, count, total: totalStr },
      marker: `${marker}-${store.id.slice(0, 8)}`,
    });
    if (res.ok) sent++;
  }
  return { sent };
}

/** Rapport hebdomadaire global → admins. */
export async function sendWeeklyAdminReport(): Promise<{ sent: number; skipped?: boolean }> {
  if (!isWeeklyReportDay()) return { sent: 0, skipped: true };
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const marker = isoWeekMarker();
  if (await alreadyNotified('RAPPORT_ADMIN', marker)) return { sent: 0 };

  const [[storesCount], [usersCount], [ordersAgg], [salesAgg]] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(stores),
    db.select({ count: sql<number>`count(*)::int` }).from(profiles),
    db
      .select({ count: sql<number>`count(${orders.id})::int` })
      .from(orders)
      .where(sql`${orders.date} >= ${since} AND ${saleOnlySql}`),
    db
      .select({ total: sql<string>`coalesce(sum(${orders.total})::numeric, 0)::text` })
      .from(orders)
      .where(sql`${orders.date} >= ${since} AND ${saleOnlySql}`),
  ]);

  const count = Number(ordersAgg?.count || 0);
  const total = Number(salesAgg?.total || 0);
  const totalStr = new Intl.NumberFormat('fr-FR').format(total);
  const admins = await getAdminEmails();
  let sent = 0;
  for (const email of admins) {
    const res = await notify({
      email,
      eventType: 'RAPPORT_ADMIN',
      title: 'Rapport hebdomadaire PosMarket',
      body: `Semaine écoulée : ${count} commande(s) sur la marketplace pour ${totalStr} FCFA. ${Number(storesCount?.count || 0)} boutiques et ${Number(usersCount?.count || 0)} utilisateurs.`,
      templateParams: [String(count), totalStr, String(Number(storesCount?.count || 0)), String(Number(usersCount?.count || 0))],
      emailData: { count, total: totalStr, stores: Number(storesCount?.count || 0), users: Number(usersCount?.count || 0) },
      marker,
    });
    if (res.ok) sent++;
  }
  return { sent };
}

// ---------------------------------------------------------------------------

export { COUNTRIES };

/**
 * Reçu de paiement (acheteur) — envoyé **une seule fois**, au passage à
 * « payé », quel que soit le canal (mobile money vérifié, ou encaissement
 * espèces au comptoir). Le gabarit existait mais aucun flux ne l'émettait :
 * l'acheteur n'avait de reçu que s'il tombait sur la page de la commande.
 *
 * La clé `receipt-<commande>` rend l'envoi idempotent : un webhook rejoué,
 * ou un statut repassé à PAID, ne produit pas un second reçu.
 */
export async function sendPaymentReceipt(orderId: string): Promise<{ ok: boolean; skipped?: boolean }> {
  const clean = String(orderId || '').trim();
  if (!clean) return { ok: false };

  const [order] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      total: orders.total,
      buyerEmail: orders.buyerEmail,
      buyerPhone: orders.buyerPhone,
      buyerUserId: orders.buyerUserId,
      paymentStatus: orders.paymentStatus,
      paymentProvider: orders.paymentProvider,
      date: orders.date,
    })
    .from(orders)
    .where(eq(orders.id, clean))
    .limit(1)
    .catch(() => []);
  if (!order) return { ok: false };
  if (String(order.paymentStatus || '').toUpperCase() !== 'PAID') return { ok: true, skipped: true };

  const email = order.buyerEmail || (order.buyerUserId ? await getProfileEmail(order.buyerUserId) : '');
  if (!email && !order.buyerUserId && !order.buyerPhone) return { ok: true, skipped: true };

  const contact = await getStoreContact(order.storeId);
  const products = await orderEmailProducts(order.id).catch(() => []);
  const shortId = order.id.slice(0, 8).toUpperCase();

  return notify({
    userId: order.buyerUserId || null,
    email,
    phone: order.buyerPhone || null,
    eventType: 'RECU_PAIEMENT',
    title: 'Paiement reçu',
    body: `Paiement confirmé pour la commande ${shortId}${contact ? ` chez ${contact.name}` : ''}.`,
    templateParams: [shortId, String(Math.round(Number(order.total) || 0))],
    emailData: {
      order: shortId,
      orderId: order.id,
      store: contact?.name || '',
      storeSlug: contact?.slug || '',
      total: String(Math.round(Number(order.total) || 0)),
      items: products.length || undefined,
      products,
      date: order.date ? new Date(order.date).toLocaleDateString('fr-FR') : undefined,
    },
    marker: `receipt-${order.id}`,
  });
}
