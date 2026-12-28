import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { inArray, eq } from 'drizzle-orm';
import { db } from '@/db';
import { digitalEntitlements, orderItems, orders, products, systemSettings } from '@/db/schema';
import { generateProductSlug } from '@/utils/slug'
import { digitalDownloadUrl } from '@/lib/digital-link';
import { storeUrl } from '@/lib/store-url';

// ---------------------------------------------------------------------------
// Configuration (paramètres admin /pam/settings -> system_settings, repli env)
// ---------------------------------------------------------------------------

export interface EmailConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  fromName?: string;
  replyTo?: string;
  brandName?: string;
  tagline?: string;
  logoUrl?: string;
  footer?: string;
}

let cachedConfig: EmailConfig | null | undefined;

export async function getEmailConfig(): Promise<EmailConfig | null> {
  if (cachedConfig !== undefined) return cachedConfig;

  const keys = ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_from_name', 'mail_reply_to', 'mail_brand_name', 'mail_tagline', 'mail_logo_url', 'mail_footer'];
  const rows = await db
    .select({ key: systemSettings.key, value: systemSettings.value })
    .from(systemSettings)
    .where(inArray(systemSettings.key, keys))
    .catch(() => []);

  const map: Record<string, string> = {};
  (rows || []).forEach((r) => (map[r.key] = r.value));

  const host = map.smtp_host || process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(map.smtp_port || process.env.SMTP_PORT || 465);
  const user = map.smtp_user || process.env.SMTP_USER || '';
  const pass = map.smtp_pass || process.env.SMTP_PASS || '';
  const from = map.smtp_from || process.env.MAIL_FROM || 'notifications@posmarket.app';
  const fromName = map.smtp_from_name || process.env.MAIL_FROM_NAME || '';
  const replyTo = map.mail_reply_to || process.env.MAIL_REPLY_TO || '';
  const brandName = map.mail_brand_name || process.env.MAIL_BRAND_NAME || 'PosMarket';
  const tagline = map.mail_tagline !== undefined ? map.mail_tagline : (process.env.MAIL_TAGLINE || '');
  const logoUrl = map.mail_logo_url || process.env.MAIL_LOGO_URL || '';
  const footer = map.mail_footer !== undefined ? map.mail_footer : (process.env.MAIL_FOOTER || '');

  const configured = !!(host && user && pass);
  cachedConfig = configured
    ? {
        host,
        port,
        user,
        pass,
        from,
        fromName: fromName || undefined,
        replyTo: replyTo || undefined,
        brandName,
        tagline: tagline || undefined,
        logoUrl: logoUrl || undefined,
        footer: footer || undefined,
      }
    : null;
  return cachedConfig;
}

export function invalidateEmailConfigCache(): void {
  cachedConfig = undefined;
}

export async function isEmailConfigured(): Promise<boolean> {
  return !!(await getEmailConfig());
}

// ---------------------------------------------------------------------------
// Transporteur (recherché en cache, créé à la demande)
// ---------------------------------------------------------------------------

let transporter: Transporter | null = null;

async function getTransporter(): Promise<Transporter | null> {
  const cfg = await getEmailConfig();
  if (!cfg) return null;
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });

  return transporter;
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: Array<{ filename?: string; content?: Buffer | string; path?: string; contentType?: string }>;
}

export async function sendEmail(opts: SendEmailOptions): Promise<{ messageId?: string; error?: string }> {
  const cfg = await getEmailConfig();
  const tx = await getTransporter();
  if (!cfg || !tx) {
    return { error: 'SMTP non configuré (paramètres admin > Email)' };
  }
  const to = String(opts.to || '').trim();
  if (!to || !to.includes('@')) {
    return { error: `Adresse email invalide : "${opts.to}"` };
  }

  try {
    const from =
      cfg.fromName && !cfg.from.includes('<')
        ? `"${cfg.fromName.replace(/"/g, '')}" <${cfg.from}>`
        : cfg.from;
    const info = await tx.sendMail({
      from,
      to,
      replyTo: cfg.replyTo || undefined,
      subject: opts.subject,
      html: opts.html,
      text: opts.text || stripHtml(opts.html),
      attachments: opts.attachments && opts.attachments.length > 0 ? opts.attachments : undefined,
    });
    return { messageId: String(info.messageId || '') };
  } catch (err) {
    return { error: `SMTP ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ---------------------------------------------------------------------------
// Templating (HTML inline, responsive)
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtml(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Gabarits — un seul langage visuel pour tous les e-mails
// ---------------------------------------------------------------------------

/**
 * Une boîte mail n'est pas un navigateur : tables, styles en ligne, 600 px,
 * pas de dégradé, pas de police web. Le parti pris suit les e-mails
 * transactionnels des plateformes de référence — Stripe en tête : le logo est
 * discret, l'événement tient en une phrase, les données se scannent, il n'y a
 * qu'un bouton, et rien d'autre ne se bat pour l'attention.
 *
 * Quatre corrections par rapport à la version précédente :
 *
 *  1. **Pré-en-tête** — la ligne que la boîte de réception affiche sous l'objet
 *     (85–130 caractères). Sans elle, Gmail et Apple Mail prennent le premier
 *     texte du corps, ici un logo. Chaque gabarit en fournit une.
 *  2. **Hiérarchie unique** — titre, phrase, données, total, bouton, note.
 *     Plus de barre décorative, de badge *et* de sous-titre concurrents.
 *  3. **Mode sombre** — `prefers-color-scheme` plus des couleurs explicites sur
 *     chaque cellule : Apple Mail inverse, Gmail assombrit, Outlook ignore.
 *  4. **Texte brut structuré** — construit à partir du même document que le
 *     HTML, pas arraché au HTML. Les liens y sont lisibles et cliquables.
 */

export interface ProductEmailItem {
  /** Identifiant du produit : sert au filtrage serveur, jamais affiché. */
  productId?: string;
  name: string;
  /** slug de la page produit publique (/product/{slug}) */
  slug?: string;
  image?: string;
  /** prix unitaire formaté (nombre, sans "FCFA") */
  price?: string;
  qty?: number;
  unit?: string;
  /**
   * Détail court, affiché sous le nom. Renseigné UNIQUEMENT si l'acheteur a
   * fait un choix qui change la ligne : variante retenue ou tarif de gros
   * appliqué. Le catalogue du produit ne doit jamais apparaître dans un e-mail.
   */
  detail?: string;
  /** Produit digital : adresse de la page de téléchargement (jeton d'achat). */
  downloadUrl?: string;
}

export interface RenderInput {
  title?: string;
  body?: string;
  /** Données structurées (champ `d` persisté sur la ligne e-mail de l'outbox). */
  emailData?: Record<string, string | number | null | undefined | ProductEmailItem[]>;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface Brand {
  brandName?: string;
  tagline?: string;
  logoUrl?: string;
  footer?: string;
}

type EmailData = Record<string, string | number | null | undefined | ProductEmailItem[]>;

type Val = string | number | ProductEmailItem[] | null | undefined;

const siteUrl = (): string => process.env.NEXT_PUBLIC_SITE_URL || 'https://posmarket-eight.vercel.app';

const path = (p: string): string => `${siteUrl()}${p}`;

const account = (): string => path('/mon-compte');

/**
 * Lien de suivi public d'une commande, quand le jeton est connu.
 * Les e-mails « en route » pointent dessus : l'acheteur n'a pas besoin de se
 * connecter pour savoir où en est sa commande.
 */
const trackingLink = (d: EmailData): string => {
  const token = String(d.trackingToken || '').trim();
  return token ? path(`/suivi/${token}`) : '';
};

const storePage = (d: EmailData): string => {
  const slug = String(d.storeSlug || '').trim();
  return slug ? path(storeUrl(slug)) : '';
};

const imgUrl = (v?: string | null): string => {
  if (!v) return '';
  const s = String(v).trim();
  if (!s || s.startsWith('data:')) return '';
  return /^https?:\/\//i.test(s) ? s : path(s.startsWith('/') ? s : `/${s}`);
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

const C = {
  page: '#f2f3f1',
  card: '#ffffff',
  ink: '#0d2b2f',
  body: '#3d5054',
  muted: '#6a7b7f',
  faint: '#8e9b9e',
  line: '#e4e7e7',
  panel: '#fafaf9',
  link: '#2e3236',
  accent: '#2e3236',
  foot: '#fafaf9',
  btnBg: '#0d2b2f',
  btnFg: '#ffffff',
} as const;

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONES: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: '#eef1f1', fg: '#3f5155' },
  success: { bg: '#e8f5ee', fg: '#0b6a44' },
  warning: { bg: '#fdf3e2', fg: '#8a5108' },
  danger: { bg: '#fceceb', fg: '#a8281b' },
  info: { bg: '#eaf1f4', fg: '#1f4f63' },
};

export interface EmailDoc {
  /** Titre de l'événement, 2 à 5 mots. */
  title: string;
  /** État, posé au-dessus du titre. */
  status?: { text: string; tone: Tone };
  /** Une ligne de contexte : commande, boutique, date (séparés par « · »). */
  meta?: Val[];
  /** Une phrase, pas un paragraphe. */
  intro?: string | null;
  /** Ligne de prévisualisation dans la boîte de réception. */
  preheader?: string;
  products?: Val;
  rows?: Array<[string, Val]>;
  total?: { label: string; value: Val; note?: string | null };
  /** Un seul bouton primaire par e-mail. */
  cta?: { href: string; label: string } | null;
  /** Action secondaire : un lien texte, jamais un second bouton. */
  secondary?: { href: string; label: string } | null;
  note?: string | null;
}

const esc = (v: Val): string => escapeHtml(Array.isArray(v) ? JSON.stringify(v) : String(v ?? ''));

/**
 * Montant lisible : « 12 000 FCFA ». Une chaîne déjà mise en forme (« 12 000 »)
 * est laissée telle quelle ; un nombre brut (12000) est groupé — un reçu dont
 * les chiffres ne se lisent pas d'un coup d'œil n'est pas un reçu.
 */
const money = (v: Val): string => {
  const s = String(v ?? '').trim();
  if (!s) return '—';
  if (/FCFA/i.test(s)) return s;
  const n = Number(s);
  if (Number.isFinite(n)) return `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
  return `${s} FCFA`;
};

const metaLine = (parts?: Val[]): string =>
  (parts || [])
    .map((p) => String(p ?? '').trim())
    .filter(Boolean)
    .join(' · ');

/** Le bloc de titre : badge, titre, contexte, phrase. */
const titleBlock = (doc: EmailDoc): string => {
  const tone = doc.status ? TONES[doc.status.tone] : null;
  const meta = metaLine(doc.meta);
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td align="left">
        ${
          doc.status && tone
            ? `<div style="margin:0 0 12px;"><span class="pm-chip" style="display:inline-block;background:${tone.bg};color:${tone.fg};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;padding:5px 10px;border-radius:999px;line-height:1.4;">${esc(doc.status.text)}</span></div>`
            : ''
        }
        <h1 class="pm-ink pm-title" style="margin:0;color:${C.ink};font-family:${FONT};font-size:23px;line-height:1.28;font-weight:700;letter-spacing:-0.02em;">${esc(doc.title)}</h1>
        ${
          meta
            ? `<p class="pm-muted" style="margin:8px 0 0;color:${C.muted};font-family:${FONT};font-size:13px;line-height:1.5;">${esc(meta)}</p>`
            : ''
        }
        ${
          doc.intro
            ? `<p class="pm-text" style="margin:14px 0 0;color:${C.body};font-family:${FONT};font-size:16px;line-height:1.55;">${esc(doc.intro)}</p>`
            : ''
        }
      </td>
    </tr>
  </table>`;
};

/** Les lignes produits, dans un cadre unique. */
const productRow = (it: ProductEmailItem, last: boolean): string => {
  const href = it.slug ? path(`/product/${encodeURIComponent(it.slug)}`) : '';
  const img = it.image ? imgUrl(it.image) : '';
  const initial = esc((it.name || '?').charAt(0).toUpperCase());
  const thumb = img
    ? `<img src="${esc(img)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:9px;object-fit:cover;border:1px solid ${C.line};" />`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:44px;height:44px;border-radius:9px;background:#f1f3f2;border:1px solid ${C.line};"><tr><td align="center" valign="middle" style="color:${C.faint};font-family:${FONT};font-size:16px;font-weight:700;">${initial}</td></tr></table>`;
  const name = esc(it.name);
  const nameHtml = href
    ? `<a href="${esc(href)}" class="pm-ink" style="color:${C.ink};text-decoration:none;font-family:${FONT};font-size:14px;font-weight:600;line-height:1.35;">${name}</a>`
    : `<span class="pm-ink" style="color:${C.ink};font-family:${FONT};font-size:14px;font-weight:600;line-height:1.35;">${name}</span>`;
  return `
    <tr>
      <td style="padding:14px 16px;${last ? '' : `border-bottom:1px solid ${C.line};`}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="56" valign="top" style="padding:0 12px 0 0;">${thumb}</td>
            <td valign="top">
              ${nameHtml}
              ${
                it.detail
                  ? `<div class="pm-muted" style="margin:2px 0 0;color:${C.muted};font-family:${FONT};font-size:12px;line-height:1.45;">${esc(it.detail)}</div>`
                  : ''
              }
              ${
                it.downloadUrl
                  ? `<div style="margin:8px 0 0;"><a href="${esc(it.downloadUrl)}" target="_blank" rel="noopener" class="pm-dl" style="display:inline-block;border:1px solid ${C.btnBg};color:${C.btnBg};background:#ffffff;font-family:${FONT};font-size:12px;font-weight:700;text-decoration:none;padding:6px 14px;border-radius:999px;line-height:1.4;">Télécharger</a></div>`
                  : ''
              }
            </td>
            <td valign="top" align="right" style="padding:0 0 0 10px;white-space:nowrap;">
              <div class="pm-ink" style="color:${C.ink};font-family:${FONT};font-size:14px;font-weight:700;line-height:1.35;">${it.price ? `${esc(it.price)} FCFA` : '—'}</div>
              <div class="pm-muted" style="color:${C.muted};font-family:${FONT};font-size:12px;line-height:1.4;">× ${esc(String(it.qty || 1))}${it.unit ? ` ${esc(it.unit)}` : ''}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;
};

const productsBlock = (items?: Val): string => {
  const list = Array.isArray(items)
    ? (items as ProductEmailItem[]).filter((it) => !!it && typeof it === 'object' && !!it.name)
    : [];
  if (list.length === 0) return '';
  return `
  <div style="margin-top:22px;">
    <div class="pm-label" style="margin:0 0 8px;color:${C.faint};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${list.length > 1 ? `Articles (${list.length})` : 'Article'}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pm-panel" style="background:#ffffff;border:1px solid ${C.line};border-radius:12px;overflow:hidden;">
      ${list.map((it, i) => productRow(it, i === list.length - 1)).join('')}
    </table>
  </div>`;
};

/** Deux colonnes : libellé discret, valeur en encre. */
const rowsBlock = (rows?: Array<[string, Val]>): string => {
  const list = (rows || []).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (list.length === 0) return '';
  return `
  <div style="margin-top:20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${list
        .map(([label, value], i) => {
          const last = i === list.length - 1;
          return `<tr>
            <td class="pm-muted" style="padding:9px 0;${last ? '' : `border-bottom:1px solid ${C.line};`}color:${C.muted};font-family:${FONT};font-size:13px;line-height:1.5;vertical-align:top;">${esc(label)}</td>
            <td align="right" class="pm-ink" style="padding:9px 0 9px 16px;${last ? '' : `border-bottom:1px solid ${C.line};`}color:${C.ink};font-family:${FONT};font-size:14px;font-weight:600;line-height:1.5;text-align:right;">${esc(value)}</td>
          </tr>`;
        })
        .join('')}
    </table>
  </div>`;
};

/** Le montant, dans son cadre : c'est le chiffre que l'on vient chercher. */
const totalBlock = (total?: EmailDoc['total']): string => {
  if (!total || String(total.value ?? '').trim() === '') return '';
  return `
  <div style="margin-top:16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pm-panel" style="background:${C.panel};border:1px solid ${C.line};border-radius:12px;">
      <tr>
        <td style="padding:14px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td class="pm-muted" style="color:${C.muted};font-family:${FONT};font-size:13px;font-weight:600;line-height:1.5;vertical-align:middle;">
                ${esc(total.label)}
                ${total.note ? `<div style="color:${C.faint};font-family:${FONT};font-size:12px;font-weight:400;line-height:1.45;margin-top:1px;">${esc(total.note)}</div>` : ''}
              </td>
              <td align="right" class="pm-ink" style="padding-left:12px;color:${C.ink};font-family:${FONT};font-size:20px;font-weight:700;letter-spacing:-0.01em;line-height:1.3;white-space:nowrap;text-align:right;vertical-align:middle;">${esc(total.value)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </div>`;
};

/** Le bouton : VML pour Outlook, ancre stylée ailleurs. */
const buttonBlock = (cta?: EmailDoc['cta']): string => {
  if (!cta || !cta.href) return '';
  const href = esc(cta.href);
  const label = esc(cta.label);
  return `
  <div style="margin-top:26px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td align="center">
          <!--[if mso]>
          <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:48px;v-text-anchor:middle;width:260px;" arcsize="21%" stroke="f" fillcolor="${C.btnBg}">
            <w:anchorlock/>
            <center style="color:${C.btnFg};font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${label}</center>
          </v:roundrect>
          <![endif]-->
          <!--[if !mso]><!-- -->
          <a href="${href}" target="_blank" rel="noopener" class="pm-btn" style="display:inline-block;background:${C.btnBg};color:${C.btnFg};font-family:${FONT};font-size:15px;font-weight:600;line-height:48px;padding:0 30px;border-radius:10px;text-decoration:none;min-width:200px;text-align:center;">${label}</a>
          <!--<![endif]-->
        </td>
      </tr>
    </table>
  </div>`;
};

/** Action secondaire : un lien, pas un bouton de plus. */
const secondaryBlock = (link?: EmailDoc['secondary']): string => {
  if (!link || !link.href) return '';
  return `
  <p style="margin:16px 0 0;text-align:center;color:${C.muted};font-family:${FONT};font-size:13px;line-height:1.5;">
    <a href="${esc(link.href)}" class="pm-link" style="color:${C.link};text-decoration:underline;">${esc(link.label)}</a>
  </p>`;
};

const noteBlock = (text?: string | null): string => {
  if (!text) return '';
  return `
  <p class="pm-muted" style="margin:20px 0 0;color:${C.muted};font-family:${FONT};font-size:13px;line-height:1.6;">${esc(text)}</p>`;
};

/** Ordre unique : titre, articles, données, montant, bouton, lien, note. */
const compose = (doc: EmailDoc): string =>
  [
    titleBlock(doc),
    productsBlock(doc.products),
    rowsBlock(doc.rows),
    totalBlock(doc.total),
    buttonBlock(doc.cta),
    secondaryBlock(doc.secondary),
    noteBlock(doc.note),
  ]
    .filter(Boolean)
    .join('\n');

const layout = (content: string, brand: Brand = {}, preheader = ''): string => {
  const name = escapeHtml(brand.brandName || 'PosMarket');
  const tagline = brand.tagline ? escapeHtml(brand.tagline) : '';
  const logoUrl = brand.logoUrl ? escapeHtml(brand.logoUrl) : '';
  const footer = brand.footer
    ? escapeHtml(brand.footer).replace(/\n/g, '<br/>')
    : `${name} — marché en ligne pour les commerçants du Bénin et de Côte d’Ivoire.<br/>Cet e-mail vous a été envoyé parce qu’une action a eu lieu sur votre compte.`;

  const header = logoUrl
    ? `<img src="${logoUrl}" alt="${name}" width="132" style="display:block;width:132px;max-width:132px;height:auto;border:0;" />`
    : `<div class="pm-ink" style="color:${C.ink};font-family:${FONT};font-size:17px;font-weight:800;letter-spacing:-0.02em;line-height:1.2;">${name}</div>${tagline ? `<div class="pm-muted" style="margin-top:2px;color:${C.muted};font-family:${FONT};font-size:12px;line-height:1.4;">${tagline}</div>` : ''}`;

  /* Pré-en-tête : la ligne lue dans la liste des messages. Le remplissage qui
     suit empêche la boîte de réception d'enchaîner sur le contenu visible. */
  const pre = preheader
    ? `<div style="display:none;font-size:1px;color:${C.card};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${esc(preheader)}</div>
       <div style="display:none;font-size:1px;color:${C.card};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="fr" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="color-scheme" content="light dark" />
<meta name="supported-color-schemes" content="light dark" />
<title>${name}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  body,table,td,a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table,td { mso-table-lspace:0pt; mso-table-rspace:0pt; }
  img { -ms-interpolation-mode:bicubic; border:0; outline:none; text-decoration:none; }
  a { text-decoration:underline; }
  @media only screen and (max-width:620px) {
    .pm-gutter { padding-left:20px !important; padding-right:20px !important; }
    .pm-card { border:0 !important; border-radius:0 !important; }
    .pm-outer { padding:0 !important; }
    .pm-title { font-size:21px !important; }
  }
  @media (prefers-color-scheme: dark) {
    .pm-page { background:#0f1416 !important; }
    .pm-card { background:#161c1e !important; border-color:#28312f !important; }
    .pm-panel { background:#111719 !important; border-color:#28312f !important; }
    .pm-foot { background:#111719 !important; border-color:#28312f !important; }
    .pm-ink { color:#f1f4f2 !important; }
    .pm-text { color:#c6d0ce !important; }
    .pm-muted { color:#9dabaa !important; }
    .pm-label { color:#7f8d8c !important; }
    .pm-chip { background:#1e2729 !important; border:1px solid #2e3a39 !important; color:#d3dcda !important; }
    .pm-btn { background:#f1f4f2 !important; color:#0f1416 !important; }
    .pm-dl { background:#161c1e !important; color:#f1f4f2 !important; border-color:#3b4a48 !important; }
    .pm-link { color:#f0a98c !important; }
  }
</style>
</head>
<body class="pm-page" style="margin:0;padding:0;background:${C.page};font-family:${FONT};">
${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pm-page" style="background:${C.page};">
  <tr>
    <td align="center" class="pm-outer" style="padding:28px 16px 36px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pm-card" style="width:100%;max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:14px;overflow:hidden;">
        <tr>
          <td class="pm-gutter" style="padding:24px 32px 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="left" style="vertical-align:middle;">${header}</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td class="pm-gutter" style="padding:20px 32px 30px;">
            ${content}
          </td>
        </tr>
        <tr>
          <td class="pm-gutter pm-foot" style="padding:18px 32px 22px;background:${C.foot};border-top:1px solid ${C.line};">
            <div class="pm-muted" style="color:${C.faint};font-family:${FONT};font-size:12px;line-height:1.65;">
              ${footer}
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
};

/* ---------------------------------------------------------------------------
 * Version texte
 *
 * Un e-mail transactionnel part en `multipart/alternative` : la partie texte
 * n'est pas un déchet, c'est ce que lisent les montres, les terminaux et les
 * lecteurs d'écran. La construire depuis le document (et non en dépouillant le
 * HTML) garantit le même ordre, les mêmes montants et des liens entiers.
 * ------------------------------------------------------------------------- */

const docToText = (doc: EmailDoc, footer: string): string => {
  const out: string[] = [];
  const meta = metaLine(doc.meta);
  const statusAddsValue =
    !!doc.status && !doc.title.toLowerCase().includes(String(doc.status.text).toLowerCase());
  out.push(statusAddsValue ? `${doc.title} — ${doc.status!.text}` : doc.title);
  if (meta) out.push(meta);
  if (doc.intro) out.push('', doc.intro);

  const list = Array.isArray(doc.products)
    ? (doc.products as ProductEmailItem[]).filter((it) => !!it && typeof it === 'object' && !!it.name)
    : [];
  if (list.length > 0) {
    out.push('');
    for (const it of list) {
      out.push(`${it.qty || 1} × ${it.name} — ${it.price ? `${it.price} FCFA` : '—'}`);
      if (it.detail) out.push(`   ${it.detail}`);
      if (it.downloadUrl) out.push(`   Télécharger : ${it.downloadUrl}`);
    }
  }

  const rows = (doc.rows || []).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (rows.length > 0) {
    out.push('');
    for (const [label, value] of rows) out.push(`${label} : ${String(value)}`);
  }

  if (doc.total && String(doc.total.value ?? '').trim() !== '') {
    out.push('');
    out.push(`${doc.total.label} : ${String(doc.total.value)}${doc.total.note ? ` (${doc.total.note})` : ''}`);
  }

  if (doc.cta?.href) out.push('', `${doc.cta.label} : ${doc.cta.href}`);
  if (doc.secondary?.href) out.push('', `${doc.secondary.label} : ${doc.secondary.href}`);
  if (doc.note) out.push('', doc.note);

  out.push('', '--', footer);
  return out.join('\n');
};

const plainFooter = (brand: Brand = {}): string => {
  const name = brand.brandName || 'PosMarket';
  const custom = brand.footer ? `\n${brand.footer}` : '';
  return `${name} — ${siteUrl()}\nCet e-mail vous a été envoyé parce qu’une action a eu lieu sur votre compte.${custom}`;
};

export async function orderEmailProducts(orderId: string): Promise<ProductEmailItem[]> {
  try {
    const rows = await db
      .select({
        productId: orderItems.productId,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        // Instantané figé au moment de la commande : c'est la seule source
        // fiable pour savoir ce que l'acheteur a réellement choisi.
        variantId: orderItems.variantId,
        variantLabel: orderItems.variantLabel,
        snapName: orderItems.productName,
        snapImage: orderItems.productImage,
        snapUnit: orderItems.productUnit,
        // Catalogue courant, uniquement pour le prix de base (détection du gros).
        name: products.name,
        image: products.image,
        unit: products.unit,
        price: products.price,
        variants: products.variants,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(eq(orderItems.orderId, orderId));
    const fmt = (n: string | number | null | undefined): string => new Intl.NumberFormat('fr-FR').format(Number(n) || 0);
    // Produits digitaux : le lien de téléchargement est le jeton d'achat.
    // Une table absente (déploiement antérieur) ne doit pas priver l'acheteur
    // du reçu : on retombe simplement sur une commande sans fichier.
    const downloads = new Map<string, string>();
    try {
      /*
       * Le bouton « Télécharger » n'apparaît que si la commande est réglée :
       * l'e-mail de confirmation part à la création, avant le paiement Mobile
       * Money. Afficher un bouton qui répond « pas encore payé » était la
       * première cause de confusion (l'acheteur paie ensuite et ne reclique
       * jamais). Le lien est ajouté par l'e-mail de livraison, au paiement.
       */
      const [order] = await db
        .select({ paymentStatus: orders.paymentStatus })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (String(order?.paymentStatus || '').toUpperCase() === 'PAID') {
        const granted = await db
          .select({ productId: digitalEntitlements.productId, token: digitalEntitlements.token })
          .from(digitalEntitlements)
          .where(eq(digitalEntitlements.orderId, orderId));
        for (const g of granted) {
          if (g.productId && g.token) downloads.set(g.productId, g.token);
        }
      }
    } catch {
      // Pas de droits de téléchargement pour cette commande.
    }
    const out = rows.map((r) => {
      // L'instantané prime : le produit a pu être renommé ou supprimé depuis.
      const name = r.snapName || r.name || 'Article supprimé';
      const paid = Number(r.unitPrice) || 0;
      const variantLabel = (r.variantLabel || '').trim();
      // Prix de référence : celui de la variante achetée, sinon celui du produit.
      const variant = variantLabel && Array.isArray(r.variants)
        ? (r.variants as Array<{ id?: string; price?: number }>).find((v) => v.id === r.variantId) || null
        : null;
      const basePrice = Number(variant?.price ?? r.price) || 0;
      const isWholesale = paid > 0 && basePrice > 0 && paid < basePrice;
      // Détail affiché seulement si la ligne diffère réellement de l'offre
      // catalogue : variante choisie par l'acheteur, ou tarif de gros atteint.
      const detailBits: string[] = [];
      if (variantLabel) detailBits.push(`Variante : ${variantLabel}`);
      if (isWholesale) detailBits.push('Prix de gros');
      return {
        productId: r.productId || undefined,
        name,
        slug: r.productId ? generateProductSlug({ id: r.productId, name }) : '',
        image: r.snapImage || r.image || undefined,
        price: fmt(paid),
        qty: Number(r.quantity) || 1,
        unit: r.snapUnit || r.unit || undefined,
        detail: detailBits.join(' · ') || undefined,
        // Adresse de la page, et non le flux : un clic ouvre le navigateur,
        // affiche le fichier et sa progression (cf. /telechargement/<jeton>).
        downloadUrl: r.productId && downloads.has(r.productId)
          ? digitalDownloadUrl(String(downloads.get(r.productId)))
          : undefined,
        // Non renvoyé au rendu : sert uniquement à distinguer les lignes fusionnables.
        mergeKey: `${r.productId || name}::${variantLabel}::${isWholesale ? 'gros' : ''}`,
      };
    });
    // Fusionne les lignes strictement identiques (même produit, même variante,
    // même tarif) : on additionne les quantités pour éviter toute doublure.
    // Deux variantes différentes du même produit ne doivent pas fusionner.
    const merged = new Map<string, ProductEmailItem>();
    for (const it of out) {
      const prev = merged.get(it.mergeKey);
      if (prev) {
        prev.qty = (prev.qty || 0) + (it.qty || 0);
      } else {
        const { mergeKey: _mergeKey, ...rest } = it;
        merged.set(it.mergeKey, { ...rest });
      }
    }
    return Array.from(merged.values());
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Les gabarits, un par événement
// ---------------------------------------------------------------------------

/**
 * Objets : courts, avec le repère (numéro de commande) qui permet de trier
 * dans une boîte de réception, et le mot que les gens cherchent (« reçu »,
 * « confirmée »). 87 % des reçus envoyés par les plateformes contiennent le mot
 * « receipt » : c'est le terme qui fait ouvrir.
 */
const SUBJECTS: Record<string, string> = {
  COMMANDE_PRET: 'Votre commande est prête',
  COMMANDE_EXPEDIEE: 'Votre commande a été expédiée',
  COMMANDE_LIVREE: 'Votre commande a été livrée',
  COMMANDE_ANNULEE: 'Votre commande a été annulée',
  DEMANDE_AVIS: 'Donnez votre avis',
  RELANCE_PANIER_ABANDONNE: 'Votre panier vous attend',
  NOUVELLE_COMMANDE: 'Nouvelle commande reçue',
  NOUVEAU_CLIENT: 'Nouveau client enregistré',
  ALERTE_STOCK_BAS: 'Alerte stock bas',
  RUPTURE_STOCK: 'Rupture de stock',
  VENTE_POS: 'Vente en boutique',
  FACTURE_PAYEE: 'Facture payée',
  JALON_MILESTONE: 'Étape franchie !',
  BIENVENUE: 'Bienvenue sur PosMarket',
  ABONNEMENT_ACTIVE: 'Abonnement activé',
  ABONNEMENT_EXPIRANT: 'Votre abonnement expire bientôt',
  ABONNEMENT_EXPIRE: 'Votre abonnement a expiré',
  BOUTIQUE_APPROUVEE: 'Votre boutique est en ligne',
  BOUTIQUE_REJETEE: 'Boutique non approuvée',
  VERIFICATION_COMPTE_OK: 'Compte vérifié',
  NOUVELLE_INSCRIPTION: 'Nouvelle inscription',
  COMMANDE_A_PREPARER: 'Commande à préparer',
  NOUVEL_AVIS: 'Nouvel avis reçu',
  BOUTIQUE_EN_ATTENTE: 'Boutique à valider',
  RAPPORT_VENDEUR_HEBDO: 'Votre semaine en chiffres',
  RAPPORT_ADMIN: 'Rapport hebdomadaire PosMarket',
  RECAP_VENTES_JOUR: 'Ventes du jour',
  ALERTE_TECHNIQUE: 'Alerte technique PosMarket',
  PAIEMENT_INCIDENT: 'Paiement en erreur',
  PAIEMENT_ECHOUE: 'Paiement non abouti',
  REMBOURSEMENT_DEMANDE: 'Un client demande un remboursement',
  REMBOURSEMENT_DECIDE: 'Votre remboursement',
  AVOIR_RECU: 'Votre avoir PosMarket',
};

interface EmailRenderer {
  subject?: string | ((d: EmailData, input: RenderInput) => string);
  build: (d: EmailData, input: RenderInput) => EmailDoc;
}

/** « Commande 1042 » quand on l'a, rien sinon : jamais « Commande undefined ». */
const ref = (d: EmailData): string => (String(d.order ?? '').trim() ? `Commande ${d.order}` : '');

const subjectRef = (d: EmailData, suffix: string): string => {
  const r = ref(d);
  if (!r) return suffix.charAt(0).toUpperCase() + suffix.slice(1);
  return `${r} ${suffix}`;
};

const ids = (values: Val[]): string =>
  values
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' · ');

const hasDownloads = (items?: Val): boolean =>
  Array.isArray(items) && (items as ProductEmailItem[]).some((it) => !!it && !!it.downloadUrl);

const paymentLabel = (d: EmailData): string => String(d.paymentLabel || '').trim();

const paymentTone = (d: EmailData): Tone => {
  const p = String(d.payment || '').toUpperCase();
  if (p === 'ESPECES') return 'warning';
  if (p === 'CARTE') return 'info';
  return 'neutral';
};

const renderers: Record<string, EmailRenderer> = {
  // ---------------------------------------------------------------- Acheteur
  CONFIRMATION_COMMANDE: {
    subject: (d) => subjectRef(d, 'confirmée'),
    build: (d) => ({
      title: 'Commande confirmée',
      status: { text: 'Confirmée', tone: 'success' },
      meta: [ref(d), d.store],
      intro: `Merci ! ${String(d.store || 'La boutique')} a bien enregistré votre commande.`,
      preheader: ids([money(d.total), d.store ? `chez ${d.store}` : '', 'Nous vous prévenons dès qu’elle est prête.']),
      products: d.products,
      total: {
        label: 'Total',
        value: money(d.total),
        note: ids([d.items ? `${d.items} article(s)` : '', paymentLabel(d)]) || null,
      },
      cta: { href: account(), label: 'Suivre ma commande' },
      note: d.accessPending
        ? 'Votre fichier s’ouvrira dès la confirmation du paiement : un e-mail vous préviendra. Aucune action de votre part.'
        : null,
    }),
  },

  /**
   * Fichiers prêts : envoyé **au passage du paiement à « payé »**, pas à la
   * création de la commande (avec Mobile Money, l'acheteur paie souvent
   * quelques secondes/minutes après avoir validé). Un seul envoi par droit.
   */
  ACCES_FICHIER: {
    subject: (d) => (ref(d) ? `Vos fichiers — ${ref(d)}` : 'Vos fichiers sont prêts'),
    build: (d) => ({
      title: 'Vos fichiers sont prêts',
      status: { text: 'Payé', tone: 'success' },
      meta: [ref(d), d.store],
      intro: 'Paiement reçu. Téléchargez vos fichiers autant de fois que votre quota le permet.',
      preheader: ids(['Vos fichiers sont disponibles', d.store ? `chez ${d.store}` : '', 'Lien personnel.']),
      products: d.products,
      cta: hasDownloads(d.products) ? null : { href: account(), label: 'Retrouver mes achats' },
      secondary: hasDownloads(d.products) ? { href: account(), label: 'Retrouver tous mes achats' } : null,
      note: 'Ces liens sont personnels : ne les partagez pas. Conservez cet e-mail pour retélécharger plus tard.',
    }),
  },

  COMMANDE_PRET: {
    subject: (d) => subjectRef(d, 'prête à être récupérée'),
    build: (d) => ({
      title: 'Commande prête',
      status: { text: 'À récupérer', tone: 'info' },
      meta: [ref(d), d.store],
      intro: 'Vous pouvez venir la retirer dès maintenant.',
      preheader: 'Vous pouvez venir la chercher. Présentez votre numéro de commande.',
      products: d.products,
      total: { label: 'Total', value: money(d.total) },
      cta: { href: account(), label: 'Voir ma commande' },
      note: 'Présentez votre numéro de commande au retrait.',
    }),
  },

  COMMANDE_EXPEDIEE: {
    subject: (d) => subjectRef(d, 'expédiée'),
    build: (d) => ({
      title: 'Commande expédiée',
      status: { text: 'En route', tone: 'info' },
      meta: [ref(d), d.store],
      intro: 'Votre colis est parti.',
      preheader: 'Votre colis est en route. Vous serez prévenu à la livraison.',
      products: d.products,
      total: { label: 'Total', value: money(d.total) },
      cta: { href: trackingLink(d) || account(), label: 'Suivre ma commande' },
      note: 'Vous recevrez un e-mail le jour de la livraison.',
    }),
  },

  COMMANDE_LIVREE: {
    subject: (d) => subjectRef(d, 'livrée'),
    build: (d) => ({
      title: 'Commande livrée',
      meta: [ref(d), d.store],
      intro: 'Votre commande a été livrée. Merci pour votre achat !',
      preheader: 'Tout est arrivé. Dites-nous ce que vous en pensez.',
      products: d.products,
      total: { label: 'Total', value: money(d.total) },
      cta: { href: account(), label: 'Laisser un avis' },
      note: 'Un problème avec la commande ? Répondez à cet e-mail : il arrive chez la boutique.',
    }),
  },

  COMMANDE_ANNULEE: {
    subject: (d) => subjectRef(d, 'annulée'),
    build: (d) => ({
      title: 'Commande annulée',
      meta: [ref(d), d.store],
      intro: d.store
        ? `La commande a été annulée par ${d.store}. Si un paiement a été encaissé, la boutique le rembourse.`
        : 'La commande a été annulée. Si un paiement a été encaissé, il vous sera remboursé.',
      preheader: 'La commande est annulée. Rien à faire de votre côté.',
      products: d.products,
      total: { label: 'Montant annulé', value: d.total ? money(d.total) : null },
      cta: { href: account(), label: 'Mes commandes' },
    }),
  },

  RECU_PAIEMENT: {
    subject: (d) => (ref(d) ? `Reçu — ${ref(d)}` : 'Reçu de paiement'),
    build: (d) => ({
      title: 'Paiement reçu',
      meta: [ref(d), d.store, d.date],
      intro: 'Votre paiement est encaissé.',
      preheader: ids(['Paiement confirmé', money(d.total), 'Ce message vaut reçu.']),
      products: d.products,
      total: { label: 'Total payé', value: money(d.total), note: paymentLabel(d) || null },
      cta: { href: account(), label: 'Voir le reçu' },
      note: 'Ce message vaut reçu de paiement.',
    }),
  },

  DEMANDE_AVIS: {
    subject: (d) => (d.store ? `Donnez votre avis sur ${d.store}` : 'Donnez votre avis'),
    build: (d) => ({
      title: 'Votre avis aide la boutique',
      meta: [d.store, ref(d)],
      intro: 'Une minute suffit : notez les produits que vous avez reçus.',
      preheader: 'Deux clics, et la boutique sait ce qui va et ce qui ne va pas.',
      products: d.products,
      cta: { href: account(), label: 'Laisser un avis' },
    }),
  },

  RELANCE_PANIER_ABANDONNE: {
    subject: 'Votre panier vous attend',
    build: (d) => ({
      title: 'Votre panier vous attend',
      status: { text: 'Panier gardé', tone: 'neutral' },
      meta: [d.name ? `Bonjour ${d.name}` : '', d.store],
      intro:
        Number(d.items) > 0
          ? `${Number(d.items)} ${Number(d.items) === 1 ? 'article vous attend' : 'articles vous attendent'}.`
          : 'Des articles vous attendent encore dans votre panier.',
      preheader: ids([money(d.total), 'sont toujours dans votre panier.']),
      total: { label: 'Montant du panier', value: money(d.total) },
      cta: { href: storePage(d) || `${siteUrl()}/`, label: 'Reprendre ma commande' },
      note: 'Votre panier est conservé : vous pouvez finaliser quand vous voulez.',
    }),
  },

  // --------------------------------------------------------------- Vendeur
  VENTE_POS: {
    subject: 'Vente enregistrée',
    build: (d) => ({
      title: 'Vente enregistrée',
      status: { text: paymentLabel(d) || 'Payée', tone: paymentTone(d) },
      meta: [ref(d), d.store],
      intro: 'Une vente a été encaissée au comptoir.',
      preheader: ids([money(d.total), 'encaissés', 'Stock mis à jour.']),
      products: d.products,
      total: { label: 'Encaissé', value: money(d.total), note: paymentLabel(d) || null },
      cta: { href: `${siteUrl()}/dashboard`, label: 'Ouvrir le tableau de bord' },
      note: 'Le stock a été mis à jour automatiquement.',
    }),
  },

  NOUVELLE_COMMANDE: {
    subject: (d) => (d.order ? `Nouvelle commande ${d.order}` : 'Nouvelle commande reçue'),
    build: (d) => ({
      title: 'Nouvelle commande',
      status: { text: 'À traiter', tone: 'warning' },
      meta: [ref(d), d.buyer, d.phone],
      intro: 'Une commande vient d’arriver. Préparez-la puis prévenez le client.',
      preheader: ids([d.buyer ? `${d.buyer} a commandé` : 'Nouvelle commande', money(d.total), paymentLabel(d)]),
      products: d.products,
      total: { label: 'À encaisser', value: money(d.total), note: paymentLabel(d) || null },
      cta: { href: `${siteUrl()}/orders`, label: 'Préparer la commande' },
    }),
  },

  COMMANDE_A_PREPARER: {
    subject: (d) => (d.order ? `Commande ${d.order} à préparer` : 'Commande à préparer'),
    build: (d) => ({
      title: 'Commande à préparer',
      status: { text: 'En attente', tone: 'warning' },
      meta: [ref(d), d.buyer, d.phone],
      intro: 'Le colis attend d’être emballé, puis le client doit être prévenu.',
      preheader: 'Le colis attend d’être emballé, puis le client doit être prévenu.',
      products: d.products,
      total: { label: 'À encaisser', value: money(d.total) },
      cta: { href: `${siteUrl()}/orders`, label: 'Préparer le colis' },
    }),
  },

  NOUVEAU_CLIENT: {
    subject: (d) => (d.buyer ? `Nouveau client : ${d.buyer}` : 'Nouveau client enregistré'),
    build: (d) => ({
      title: 'Nouveau client',
      meta: [d.buyer, d.phone],
      intro: 'Un client vient de créer un compte et de passer commande.',
      preheader: 'Il a commandé pour la première fois. Le stock de ses articles a bougé.',
      cta: { href: `${siteUrl()}/customers`, label: 'Gérer mes clients' },
    }),
  },

  RUPTURE_STOCK: {
    subject: (d) => (d.product ? `Rupture : ${d.product}` : 'Rupture de stock'),
    build: (d) => ({
      title: 'Rupture de stock',
      intro: d.product ? `« ${d.product} » n’a plus de stock disponible.` : 'Un produit n’a plus de stock.',
      preheader: 'Le produit n’est plus commandable. Réapprovisionnez-le pour le remettre en vente.',
      total: { label: 'Stock restant', value: '0' },
      cta: { href: `${siteUrl()}/inventory`, label: 'Gérer le stock' },
      note: 'Les clients ne peuvent plus commander ce produit.',
    }),
  },

  ALERTE_STOCK_BAS: {
    subject: (d) => (d.product ? `Stock bas : ${d.product}` : 'Alerte stock bas'),
    build: (d) => ({
      title: 'Stock bas',
      status: { text: 'À réapprovisionner', tone: 'warning' },
      intro: d.product ? `« ${d.product} » arrive à épuisement.` : 'Un produit arrive à épuisement.',
      preheader: ids([`Il reste ${d.stock ?? 0} unité(s)`, 'Commandez de la marchandise avant la rupture.']),
      total: { label: 'Stock restant', value: d.stock ?? '0' },
      cta: { href: `${siteUrl()}/inventory`, label: 'Réapprovisionner' },
    }),
  },

  NOUVEL_AVIS: {
    subject: (d) => (d.product ? `Nouvel avis sur ${d.product}` : 'Nouvel avis reçu'),
    build: (d) => ({
      title: 'Nouvel avis reçu',
      status:
        Number(d.rating) >= 4
          ? { text: `${d.rating}/5`, tone: 'success' }
          : { text: `${d.rating || 0}/5`, tone: 'warning' },
      meta: [d.product, d.buyer],
      intro: d.buyer ? `${d.buyer} a laissé un avis sur votre boutique.` : 'Un client a laissé un avis.',
      preheader: ids([`Note ${d.rating || 0}/5`, d.count ? `${d.count} avis au total` : '', 'Répondez pour gagner la confiance.']),
      rows: [['Total des avis', d.count ? `${d.count}` : null]],
      cta: { href: `${siteUrl()}/dashboard`, label: 'Voir les avis' },
    }),
  },

  // -------------------------------------------------------------- Boutiques
  BOUTIQUE_APPROUVEE: {
    subject: 'Votre boutique est en ligne',
    build: (d) => ({
      title: 'Votre boutique est en ligne',
      status: { text: 'Approuvée', tone: 'success' },
      meta: [d.store],
      intro: 'Elle est désormais visible par les acheteurs de la marketplace.',
      preheader: 'Vous pouvez publier vos produits et recevoir vos premières commandes.',
      cta: { href: storePage(d) || `${siteUrl()}/`, label: 'Voir ma boutique' },
      note: 'Vous pouvez maintenant gérer vos produits et recevoir des commandes.',
    }),
  },

  /**
   * Demande de remboursement — destinataire : le vendeur.
   *
   * On donne le montant et le délai, jamais un bouton « rembourser » : la
   * décision (avoir ou espèces) se prend dans l'espace portefeuille, où le
   * serveur vérifie les droits et recalcule le montant.
   */
  REMBOURSEMENT_DEMANDE: {
    subject: (d) => (String(d.order ?? '') ? `Remboursement demandé — ${ref(d)}` : 'Remboursement demandé'),
    build: (d) => ({
      title: 'Un client demande un remboursement',
      status: { text: 'À traiter', tone: 'warning' },
      meta: [ref(d), d.store],
      intro: `Un client demande le remboursement de ${money(d.amount)} sur une commande réglée.`,
      preheader: ids([
        money(d.amount) ? `${money(d.amount)} à traiter` : '',
        d.hours ? `vous avez ${d.hours} h pour répondre` : '',
        'Avoir immédiat ou espèces rendues.',
      ]),
      cta: { href: `${siteUrl()}/wallet`, label: 'Ouvrir mes remboursements' },
      note: ids([
        'Deux réponses possibles : un avoir immédiat, ou des espèces rendues de la main à la main.',
        d.hours
          ? `Sans réponse sous ${d.hours} h, le dossier remonte à PosMarket.`
          : '',
      ]) || null,
    }),
  },

  /**
   * Décision de remboursement — destinataire : l'acheteur.
   *
   * `outcome` vaut CREDIT (avoir), CASH (espèces), REFUSED ou ACCEPTED. Un ton
   * différent par cas, pour que l'acheteur comprenne en une seconde s'il doit
   * faire quelque chose ou non.
   */
  REMBOURSEMENT_DECIDE: {
    subject: (d) =>
      String(d.order ?? '') ? `Remboursement — ${ref(d)}` : 'Votre remboursement',
    build: (d) => {
      const outcome = String(d.outcome || '').toUpperCase();
      const credit = outcome === 'CREDIT';
      const cash = outcome === 'CASH';
      const refused = outcome === 'REFUSED';
      return {
        title: credit
          ? 'Votre avoir est prêt'
          : cash
            ? 'Remboursement effectué'
            : refused
              ? 'Demande refusée'
              : 'Demande acceptée',
        status: refused
          ? { text: 'Refusée', tone: 'danger' }
          : credit || cash
            ? { text: 'Réglée', tone: 'success' }
            : { text: 'Acceptée', tone: 'info' },
        meta: [ref(d), d.store],
        intro: credit
          ? `${money(d.amount)} vous sont rendus sous forme d'avoir, utilisable dès maintenant.`
          : cash
            ? `${money(d.amount)} vous sont rendus par la boutique.`
            : refused
              ? "La boutique n'a pas donné suite favorablement à votre demande."
              : 'La boutique a accepté votre demande et procède au remboursement.',
        total: d.amount
          ? { label: credit ? 'Avoir' : 'Montant', value: money(d.amount) }
          : undefined,
        preheader: ids([
          d.amount ? money(d.amount) : '',
          credit ? 'utilisable sur une prochaine commande' : '',
          cash && d.reference ? `référence ${String(d.reference)}` : '',
          refused && d.reason ? `motif : ${String(d.reason)}` : '',
        ]),
        details: [
          d.code ? { label: 'Code d’avoir', value: String(d.code) } : null,
          cash && d.reference ? { label: 'Référence du virement', value: String(d.reference) } : null,
          refused && d.reason ? { label: 'Motif', value: String(d.reason) } : null,
        ].filter(Boolean) as Array<{ label: string; value: string }>,
        cta: { href: `${siteUrl()}/orders`, label: 'Voir ma commande' },
        note: credit
          ? 'Saisissez ce code au moment du paiement (« J’ai un avoir »). Un avoir ne se retire pas en espèces.'
          : cash
            ? 'Conservez la référence : elle prouve le remboursement en cas de contestation.'
            : null,
      };
    },
  },

  /**
   * Avoir offert par PosMarket (geste commercial ou décision de remboursement).
   * Objet et texte insistent sur le code : c'est la seule chose à retenir.
   */
  AVOIR_RECU: {
    subject: (d) => (d.code ? `Votre avoir ${String(d.code)}` : 'Votre avoir PosMarket'),
    build: (d) => ({
      title: 'Un avoir vous attend',
      status: { text: 'Offert', tone: 'success' },
      meta: [d.store],
      intro: d.amount
        ? `Un avoir de ${money(d.amount)} a été créé pour vous.`
        : 'Un avoir a été créé pour vous.',
      preheader: ids([
        d.code ? `code ${String(d.code)}` : '',
        d.days ? `valable ${d.days} jours` : '',
        'utilisable sur une prochaine commande',
      ]),
      total: d.amount ? { label: 'Avoir', value: money(d.amount) } : undefined,
      details: d.code ? [{ label: 'Code d’avoir', value: String(d.code) }] : [],
      cta: { href: `${siteUrl()}/`, label: 'Utiliser mon avoir' },
      note: ids([
        'Saisissez ce code au moment du paiement (« J’ai un avoir »).',
        d.days ? `Valable ${d.days} jours, une seule fois par commande.` : '',
      ]) || null,
    }),
  },

  BOUTIQUE_REJETEE: {
    subject: 'Boutique non approuvée',
    build: (d) => ({
      title: 'Boutique non approuvée',
      status: { text: 'À revoir', tone: 'danger' },
      meta: [d.store],
      intro: 'Votre boutique n’a pas pu être approuvée en l’état.',
      preheader: 'Photos, descriptions, identité : améliorez la fiche puis soumettez-la à nouveau.',
      cta: { href: `${siteUrl()}/settings`, label: 'Retoucher ma boutique' },
      note: 'Soignez les photos et les descriptions, puis soumettez la boutique à nouveau.',
    }),
  },

  BOUTIQUE_EN_ATTENTE: {
    subject: (d) => (d.store ? `Boutique à valider : ${d.store}` : 'Boutique à valider'),
    build: (d) => ({
      title: 'Boutique à valider',
      status: { text: 'Action requise', tone: 'warning' },
      meta: [d.store],
      intro: 'Une boutique attend votre validation avant sa mise en ligne.',
      preheader: 'Vérifiez la présentation de la boutique avant de la rendre visible.',
      cta: { href: `${siteUrl()}/pam/stores`, label: 'Examiner la boutique' },
    }),
  },

  // ------------------------------------------------------------ Abonnements
  ABONNEMENT_ACTIVE: {
    subject: (d) => (d.tier ? `Abonnement ${d.tier} activé` : 'Abonnement activé'),
    build: (d) => ({
      title: 'Abonnement activé',
      meta: [d.tier, d.duration],
      intro: 'Toutes les fonctionnalités de votre formule sont débloquées.',
      preheader: ids([`Formule ${d.tier || ''} active`, d.duration ? `pour ${d.duration}` : '']),
      cta: { href: `${siteUrl()}/dashboard`, label: 'Ouvrir mon espace' },
    }),
  },

  ABONNEMENT_EXPIRANT: {
    subject: (d) => (d.days ? `Abonnement : ${d.days} jours restants` : 'Votre abonnement expire bientôt'),
    build: (d) => ({
      title: 'Votre abonnement expire bientôt',
      status: { text: `${d.days || 7} jours restants`, tone: 'warning' },
      meta: [d.tier],
      intro: `Votre formule arrive à échéance dans ${d.days || 7} jours.`,
      preheader: 'Renouvelez pour éviter la suspension des commandes.',
      cta: { href: `${siteUrl()}/subscription`, label: 'Renouveler' },
      note: 'Passé ce délai, votre compte passe en pause et les commandes sont suspendues.',
    }),
  },

  ABONNEMENT_EXPIRE: {
    subject: 'Votre abonnement a expiré',
    build: (d) => ({
      title: 'Abonnement expiré',
      meta: [d.tier],
      intro: 'Votre boutique n’accepte plus de commandes.',
      preheader: 'Réactivez votre formule pour relancer les ventes.',
      cta: { href: `${siteUrl()}/subscription`, label: 'Réactiver mon compte' },
    }),
  },

  // ---------------------------------------------------------------- Admins
  NOUVELLE_INSCRIPTION: {
    subject: (d) => (d.name ? `Nouvelle inscription : ${d.name}` : 'Nouvelle inscription'),
    build: (d) => ({
      title: 'Nouvelle inscription',
      meta: [d.name, d.email],
      intro: 'Un commerçant vient de créer un compte.',
      preheader: 'Le compte attend l’approbation de sa boutique avant de pouvoir vendre.',
      cta: { href: `${siteUrl()}/pam/users`, label: 'Voir les commerçants' },
      note: 'La boutique doit être approuvée avant de pouvoir vendre.',
    }),
  },

  PAIEMENT_INCIDENT: {
    subject: (d) => (d.tx ? `Paiement en erreur — ${d.tx}` : 'Paiement en erreur'),
    build: (d) => ({
      title: 'Paiement en erreur',
      status: { text: 'Action requise', tone: 'danger' },
      meta: [d.provider],
      intro: 'Un paiement d’abonnement a été refusé.',
      preheader: 'Vérifiez la transaction, elle peut se répéter.',
      rows: [['Transaction', d.tx], ['Fournisseur', d.provider]],
      cta: { href: `${siteUrl()}/pam/invoices`, label: 'Vérifier le paiement' },
    }),
  },

  PAIEMENT_ECHOUE: {
    subject: 'Paiement non abouti',
    build: (d) => ({
      title: 'Paiement non abouti',
      status: { text: 'Non réglé', tone: 'warning' },
      meta: [d.provider],
      intro: 'Le paiement de votre abonnement n’a pas abouti. Votre formule n’a pas changé.',
      preheader: ids([
        d.amount ? `${money(d.amount)} non débités` : 'Aucun montant débité',
        'Réessayez depuis votre espace abonnement.',
      ]),
      rows: [
        ['Montant', d.amount ? money(d.amount) : null],
        ['Moyen de paiement', d.provider],
        ['Transaction', d.tx],
      ],
      cta: { href: `${siteUrl()}/subscription`, label: 'Réessayer le paiement' },
      note: 'Aucun montant n’a été débité. Vous pouvez réessayer à tout moment.',
    }),
  },

  // ------------------------------------------------- Jobs planifiés (cron)
  RECAP_VENTES_JOUR: {
    subject: (d) => (d.store ? `Ventes du jour — ${d.store}` : 'Ventes du jour'),
    build: (d) => ({
      title: 'Ventes du jour',
      meta: [d.store],
      intro: 'Le bilan de la journée.',
      preheader: ids([money(d.total), d.count ? `${d.count} commande(s)` : '', 'envoyé automatiquement chaque soir.']),
      total: { label: 'Chiffre d’affaires', value: money(d.total), note: d.count ? `${d.count} commande(s)` : null },
      cta: { href: `${siteUrl()}/dashboard`, label: 'Voir le détail' },
    }),
  },

  RAPPORT_VENDEUR_HEBDO: {
    subject: 'Votre semaine en chiffres',
    build: (d) => ({
      title: 'Votre semaine en chiffres',
      meta: [d.store, '7 derniers jours'],
      intro: 'Le récapitulatif de votre activité.',
      preheader: ids([money(d.total), d.count ? `${d.count} commande(s)` : '', 'sur les 7 derniers jours.']),
      total: { label: 'Chiffre d’affaires', value: money(d.total), note: d.count ? `${d.count} commande(s)` : null },
      cta: { href: `${siteUrl()}/dashboard`, label: 'Analyser mes ventes' },
    }),
  },

  RAPPORT_ADMIN: {
    subject: 'Rapport hebdomadaire PosMarket',
    build: (d) => ({
      title: 'Rapport hebdomadaire',
      meta: ['7 derniers jours'],
      preheader: ids([d.count ? `${d.count} commandes` : '', money(d.total), 'sur la plateforme.']),
      rows: [['Boutiques actives', d.stores], ['Utilisateurs', d.users]],
      total: { label: 'Commandes', value: d.count, note: `${money(d.total)} de chiffre d’affaires` },
      cta: { href: `${siteUrl()}/pam`, label: 'Ouvrir le panneau' },
    }),
  },

  // ----------------------------------------------------------- Générique
  BIENVENUE: {
    build: (d, input) => ({
      title: input.title || 'Bienvenue',
      intro: input.body || 'Merci de rejoindre PosMarket.',
      preheader: 'Votre compte est prêt : commencez par explorer les boutiques.',
      cta: { href: storePage(d) || `${siteUrl()}/`, label: 'Explorer la marketplace' },
    }),
  },

  VERIFICATION_COMPTE_OK: {
    subject: 'Compte vérifié',
    build: (d, input) => ({
      title: input.title || 'Compte vérifié',
      intro: input.body || 'Votre compte a été vérifié.',
      preheader: 'Toutes les fonctionnalités sont désormais disponibles.',
      cta: { href: `${siteUrl()}/mon-compte`, label: 'Accéder à mon compte' },
    }),
  },

  FACTURE_PAYEE: {
    subject: 'Facture payée',
    build: (d, input) => ({
      title: input.title || 'Facture payée',
      intro: input.body || 'Votre facture a été réglée.',
      preheader: 'Le règlement est enregistré, merci pour votre confiance.',
      cta: { href: `${siteUrl()}/mon-compte`, label: 'Voir mes commandes' },
    }),
  },

  JALON_MILESTONE: {
    subject: (d, input) => input.title || 'Étape franchie',
    build: (d, input) => ({
      title: input.title || 'Étape franchie',
      status: { text: 'Bravo', tone: 'success' },
      intro: input.body || 'Vous avez franchi une étape importante.',
      preheader: 'Une nouvelle étape pour votre boutique : voyez le détail.',
      cta: { href: `${siteUrl()}/dashboard`, label: 'Voir mes statistiques' },
    }),
  },
};

// ---------------------------------------------------------------------------
// Catalogue de test — un échantillon réaliste par action (tests d'e-mails admin).
// ---------------------------------------------------------------------------

export interface EmailTestEvent {
  key: string;
  label: string;
  audience: string;
  sample: () => RenderInput;
}

const EMAIL_TEST_EVENTS: EmailTestEvent[] = [
  { key: 'CONFIRMATION_COMMANDE', label: 'Confirmation de commande', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', payment: 'CARTE', paymentLabel: 'Carte', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', image: 'https://placehold.co/96x96/E8EAED/5F6368?text=H', price: '2 500', qty: 2, unit: 'bouteille', }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', image: 'https://placehold.co/96x96/E8EAED/5F6368?text=R', price: '7 000', qty: 1, unit: 'sac' }, { name: 'Huile d\'arachide 5L', slug: 'huile-d-arachide-5l-7a8b9c', price: '2 250', qty: 12, unit: 'bidon', detail: 'Prix de gros' }] } }) },
  { key: 'COMMANDE_PRET', label: 'Commande prête à récupérer', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'COMMANDE_EXPEDIEE', label: 'Commande expédiée', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'COMMANDE_LIVREE', label: 'Commande livrée', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', image: 'https://placehold.co/96x96/E8EAED/5F6368?text=H', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', image: 'https://placehold.co/96x96/E8EAED/5F6368?text=R', price: '7 000', qty: 1 }] } }) },
  { key: 'COMMANDE_ANNULEE', label: 'Commande annulée', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'RECU_PAIEMENT', label: 'Reçu de paiement', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', total: '12000', store: 'Ma Belle Boutique', paymentLabel: 'Carte' } }) },
  { key: 'ACCES_FICHIER', label: 'Fichiers prêts à télécharger', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', products: [{ name: 'Pack de 12 modèles de flyers', price: '7 500', qty: 1, detail: 'Licence commerciale', downloadUrl: 'https://posmarket-eight.vercel.app/telechargement/exemple-de-jeton' }] } }) },
  { key: 'DEMANDE_AVIS', label: 'Demande d\'avis', audience: 'Acheteur', sample: () => ({ emailData: { order: '1042', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'RELANCE_PANIER_ABANDONNE', label: 'Panier abandonné', audience: 'Acheteur', sample: () => ({ emailData: { name: 'Awa', items: 2, total: '7500', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'NOUVELLE_COMMANDE', label: 'Nouvelle commande reçue', audience: 'Vendeur', sample: () => ({ emailData: { order: '1042', buyer: 'Awa', phone: '+229 01 23 45 67', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', items: 2, payment: 'CARTE', paymentLabel: 'Carte', products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'COMMANDE_A_PREPARER', label: 'Commande à préparer', audience: 'Vendeur', sample: () => ({ emailData: { order: '1042', buyer: 'Awa', phone: '+229 01 23 45 67', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '12000', items: 2, products: [{ name: 'Huile d\'arachide 1L', slug: 'huile-d-arachide-1l-1a2b3c', price: '2 500', qty: 2 }, { name: 'Riz parfumé 5kg', slug: 'riz-parfume-5kg-4d5e6f', price: '7 000', qty: 1 }] } }) },
  { key: 'VENTE_POS', label: 'Vente en boutique (POS)', audience: 'Vendeur', sample: () => ({ emailData: { order: '1043', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', total: '2500', payment: 'ESPECES', paymentLabel: 'Espèces', items: 1, products: [{ name: 'Gâteau 100 F', slug: 'gateau-100-f-9f0e1d', price: '100', qty: 25, unit: 'piece', detail: 'Variante : Petite taille' }] } }) },
  { key: 'NOUVEAU_CLIENT', label: 'Nouveau client', audience: 'Vendeur', sample: () => ({ emailData: { buyer: 'Awa', phone: '+229 01 23 45 67', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'RUPTURE_STOCK', label: 'Rupture de stock', audience: 'Vendeur', sample: () => ({ emailData: { product: 'Huile d\'arachide 1L', productSlug: 'huile-d-arachide-1l-1a2b3c', store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'ALERTE_STOCK_BAS', label: 'Stock bas', audience: 'Vendeur', sample: () => ({ emailData: { product: 'Sucre 1kg', productSlug: 'sucre-1kg-4d5e6f', stock: 3, store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'NOUVEL_AVIS', label: 'Nouvel avis reçu', audience: 'Vendeur', sample: () => ({ emailData: { product: 'Huile d\'arachide 1L', productSlug: 'huile-d-arachide-1l-1a2b3c', buyer: 'Awa', rating: 5, count: 12, store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'BOUTIQUE_APPROUVEE', label: 'Boutique approuvée', audience: 'Boutique', sample: () => ({ emailData: { store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'BOUTIQUE_REJETEE', label: 'Boutique rejetée', audience: 'Boutique', sample: () => ({ emailData: { store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'BOUTIQUE_EN_ATTENTE', label: 'Boutique en attente d\'approbation', audience: 'Administration', sample: () => ({ emailData: { store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique' } }) },
  { key: 'ABONNEMENT_ACTIVE', label: 'Abonnement activé', audience: 'Abonnement', sample: () => ({ emailData: { tier: 'Premium', duration: '30 jours' } }) },
  { key: 'ABONNEMENT_EXPIRANT', label: 'Abonnement qui expire', audience: 'Abonnement', sample: () => ({ emailData: { tier: 'Premium', days: 5 } }) },
  { key: 'ABONNEMENT_EXPIRE', label: 'Abonnement expiré', audience: 'Abonnement', sample: () => ({ emailData: { tier: 'Premium' } }) },
  { key: 'NOUVELLE_INSCRIPTION', label: 'Nouvelle inscription', audience: 'Administration', sample: () => ({ emailData: { name: 'Jean K.', email: 'jean@exemple.com' } }) },
  { key: 'PAIEMENT_INCIDENT', label: 'Paiement en erreur', audience: 'Administration', sample: () => ({ emailData: { tx: 'KK-88-2013', provider: 'Kkiapay' } }) },
  { key: 'PAIEMENT_ECHOUE', label: 'Paiement non abouti', audience: 'Abonnement', sample: () => ({ emailData: { amount: 5000, provider: 'Kkiapay', tx: 'KK-88-2013' } }) },
  { key: 'RECAP_VENTES_JOUR', label: 'Récap des ventes du jour', audience: 'Vendeur', sample: () => ({ emailData: { store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', count: 14, total: '185000' } }) },
  { key: 'RAPPORT_VENDEUR_HEBDO', label: 'Rapport hebdomadaire vendeur', audience: 'Vendeur', sample: () => ({ emailData: { store: 'Ma Belle Boutique', storeSlug: 'ma-belle-boutique', count: 92, total: '1230000' } }) },
  { key: 'RAPPORT_ADMIN', label: 'Rapport hebdomadaire plateforme', audience: 'Administration', sample: () => ({ emailData: { count: 812, total: '9875000', stores: 47, users: 1520 } }) },
  { key: 'BIENVENUE', label: 'Bienvenue', audience: 'Générique', sample: () => ({ title: 'Bienvenue sur PosMarket', body: 'Votre compte a été créé avec succès.' }) },
  { key: 'VERIFICATION_COMPTE_OK', label: 'Compte vérifié', audience: 'Générique', sample: () => ({ title: 'Compte vérifié', body: 'Votre compte a été vérifié avec succès.' }) },
  { key: 'FACTURE_PAYEE', label: 'Facture payée', audience: 'Générique', sample: () => ({ title: 'Facture payée', body: 'Votre facture a été réglée avec succès.' }) },
  { key: 'JALON_MILESTONE', label: 'Jalon / étape franchie', audience: 'Vendeur', sample: () => ({ title: '100 commandes !', body: 'Votre boutique a atteint les 100 commandes. Continuez sur cette dynamique !' }) },
];

export { EMAIL_TEST_EVENTS };

/** Événement sans gabarit dédié : une phrase, un bouton, rien de plus. */
const fallbackDoc = (eventKey: string, d: EmailData, input: RenderInput): EmailDoc => ({
  title: input.title || SUBJECTS[eventKey] || 'Notification',
  intro: input.body || 'Une information concernant votre compte PosMarket.',
  preheader: input.body || 'Une information concernant votre compte PosMarket.',
  cta: { href: account(), label: 'Accéder à mon compte' },
});

const resolveSubject = (
  eventKey: string,
  renderer: EmailRenderer | undefined,
  d: EmailData,
  input: RenderInput,
  brandName?: string,
): string => {
  if (renderer?.subject) {
    return typeof renderer.subject === 'function' ? renderer.subject(d, input) : renderer.subject;
  }
  return SUBJECTS[eventKey] || input.title || `Notification ${brandName || 'PosMarket'}`;
};

export async function renderEmailEvent(eventKey: string, input: RenderInput = {}): Promise<RenderedEmail> {
  const cfg = await getEmailConfig();
  const brand: Brand = {
    brandName: cfg?.brandName,
    tagline: cfg?.tagline,
    logoUrl: cfg?.logoUrl,
    footer: cfg?.footer,
  };
  const d: EmailData = input.emailData || {};
  const renderer = renderers[eventKey];
  const doc = renderer ? renderer.build(d, input) : fallbackDoc(eventKey, d, input);
  const subject = resolveSubject(eventKey, renderer, d, input, cfg?.brandName);

  /* Sans pré-en-tête, la boîte de réception affiche le premier texte du corps :
     ici le nom de la marque, c'est-à-dire rien. */
  const preheader = doc.preheader || ids([doc.title, metaLine(doc.meta)]);

  const html = layout(compose(doc), brand, preheader);
  return { subject, html, text: docToText(doc, plainFooter(brand)) };
}

// ---------------------------------------------------------------------------
// Connexion par lien magique (Auth.js) — utilisateur client ou vendeur.
// ---------------------------------------------------------------------------

/** Envoi du lien de connexion magique (Auth.js Email provider). */
export async function sendMagicLinkEmail(opts: { to: string; url: string }): Promise<{ messageId?: string; error?: string }> {
  const cfg = await getEmailConfig();
  const brand: Brand = {
    brandName: cfg?.brandName,
    tagline: cfg?.tagline,
    logoUrl: cfg?.logoUrl,
    footer: cfg?.footer,
  };
  const name = cfg?.brandName || 'PosMarket';
  const doc: EmailDoc = {
    title: 'Votre lien de connexion',
    intro: `Utilisez le bouton ci-dessous pour vous connecter à ${name}.`,
    preheader: 'Il est valable 10 minutes et ne sert qu’une fois.',
    cta: { href: opts.url, label: 'Se connecter' },
    note: 'Si le bouton ne réagit pas, copiez le lien ci-dessous dans votre navigateur — il est valable 10 minutes et à usage unique.',
  };
  // Le lien complet doit rester lisible : c'est le seul moyen de secours.
  const text = `${docToText(doc, plainFooter(brand))}\n\n${opts.url}`;
  const html = layout(compose(doc), brand, doc.preheader);
  return await sendEmail({
    to: opts.to,
    subject: `Connexion à ${name}`,
    html,
    text,
  });
}
