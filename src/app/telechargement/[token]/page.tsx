import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { AlertTriangle, ArrowUpRight, CalendarClock, Check, KeyRound, Lock } from 'lucide-react';
import { digitalAccessMessage, recordDigitalOpen, resolveDigitalAccess } from '@/lib/digital-access';
import { digitalDownloadPath } from '@/lib/digital-link';
import { storeUrl } from '@/lib/store-url';
import DownloadPanel from '@/components/digital/DownloadPanel';
import RememberDevice from '@/components/digital/RememberDevice';

/**
 * Page de téléchargement d'un achat numérique.
 *
 * C'est l'adresse que reçoivent les acheteurs (e-mail, WhatsApp, SMS) : elle
 * doit répondre en trois secondes à « ai-je bien payé », « où est mon
 * fichier », « combien de fois puis-je le reprendre ». D'où une seule colonne,
 * une seule couleur d'action, et deux lignes de texte gris en tout.
 *
 * Aucun téléchargement n'est consommé au chargement : seul le clic compte.
 */

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ token: string }>;
  /** `?telecharger=1` : l'acheteur a déjà cliqué « Télécharger » sur la fiche. */
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  try {
    const info = await resolveDigitalAccess(token);
    return {
      title:
        info.reason === 'ready'
          ? info.kind === 'file' || info.kind === 'preorder'
            ? `Télécharger ${info.fileName || info.productName}`
            : info.headline
          : 'Votre achat',
      // Un lien d'achat n'a rien à faire dans un index de moteur.
      robots: { index: false, follow: false, nocache: true },
    };
  } catch {
    return { title: 'Votre achat', robots: { index: false, follow: false } };
  }
}

export default async function DigitalDownloadPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const query = (await searchParams) || {};
  const autoStart = query.telecharger === '1';

  let info;
  try {
    info = await resolveDigitalAccess(token);
  } catch (error) {
    console.error('[telechargement] lecture impossible', error);
    return (
      <Shell>
        <Notice
          title="Réessayez dans un instant"
          body="Nous n’arrivons pas à vérifier ce lien pour le moment."
          action={
            <a
              href={digitalDownloadPath(token)}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#454b52]"
            >
              Réessayer
            </a>
          }
        />
      </Shell>
    );
  }

  if (info.reason !== 'ready') {
    const message = digitalAccessMessage(info.reason, info.kind);
    return (
      <Shell>
        <Notice
          title={message.title}
          body={
            info.reason === 'rental-upcoming' && info.releaseAt
              ? `Votre location est confirmée. Le contenu s’ouvrira le ${formatMoment(info.releaseAt)}.`
              : message.body
          }
          action={
            info.storeSlug ? (
              <Link
                href={storeUrl(info.storeSlug)}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#454b52]"
              >
                Ouvrir la boutique
              </Link>
            ) : null
          }
          aside={
            <Link
              href="/mon-compte/fichiers"
              className="block text-center text-[12px] text-market-muted-soft underline underline-offset-2 hover:text-ink"
            >
              {info.kind === 'file' ? 'Mes fichiers' : 'Mes achats'}
            </Link>
          }
        />
      </Shell>
    );
  }

  /*
   * L'ouverture est la seule mesure d'un achat sans fichier : un accès, une
   * licence ou un rendez-vous ne se téléchargent pas, et le compteur de
   * retraits ne bougeait donc jamais — le tableau de bord restait à zéro et le
   * taux de récupération figé. On compte aussi les fichiers : un acheteur qui
   * ouvre sa page a bien récupéré son achat, même s'il télécharge plus tard.
   *
   * Deux faux positifs écartés : le préchargement des liens par Next (la même
   * page arriverait deux fois) et les aperçus de lien des messageries, qui
   * visitent l'adresse sans qu'aucun acheteur ne l'ait ouverte.
   */
  const requestHeaders = await headers();
  const prefetched = requestHeaders.get('next-router-prefetch') === '1';
  const previewBot = /bot\b|preview|facebookexternalhit|whatsapp|telegram|slack|discord|curl|wget|python-requests/i
    .test(requestHeaders.get('user-agent') || '');
  if (!prefetched && !previewBot) {
    await recordDigitalOpen({ entitlementId: info.entitlementId, storeId: info.storeId });
  }

  const fileName = info.fileName || info.productName;
  const purchasedLabel = info.purchasedAt
    ? info.purchasedAt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Shell>
      {/* Ouvre le lien = preuve d'achat : on retient l'appareil pour la fiche produit. */}
      <RememberDevice token={info.token} />
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1fbf3] px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
        <Check size={12} strokeWidth={3} aria-hidden="true" />
        {info.total > 0 ? 'Paiement confirmé' : 'Achat confirmé'}
      </span>

      <h1 className="mt-3 break-words text-[21px] font-semibold leading-[1.25] tracking-[-0.02em] text-ink sm:text-[24px]">
        {info.productName}
      </h1>

      <p className="mt-1 text-[12px] leading-4 text-market-muted">
        {info.storeSlug ? (
          <Link href={storeUrl(info.storeSlug)} className="hover:text-ink hover:underline">
            {info.storeName}
          </Link>
        ) : (
          info.storeName
        )}
        {purchasedLabel ? ` · ${purchasedLabel}` : ''}
      </p>

      {/*
        * La page ne parle plus seulement de fichiers : elle montre ce que le
        * droit contient réellement — un fichier, une clé, un rendez-vous, une
        * invitation ou une date de sortie. Un achat de licence n'a aucun
        * fichier à télécharger : lui servir un panneau de téléchargement
        * serait une impasse.
        */}
      {info.kind !== 'file' ? (
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-widest text-market-muted-soft">
          {info.headline}
        </p>
      ) : null}

      {info.kind === 'license' && info.licenseKey ? (
        <div className="mt-3 rounded-2xl border border-line bg-[#fafafa] p-4">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-market-muted-soft">
            <KeyRound size={12} aria-hidden="true" /> Clé de licence
          </p>
          <p className="mt-2 select-all break-all font-mono text-[15px] font-semibold tracking-wide text-ink">
            {info.licenseKey}
          </p>
          <p className="mt-2 text-[11px] leading-4 text-market-muted">
            Saisissez cette clé dans l’application du vendeur. Elle reste accessible à cette adresse.
          </p>
        </div>
      ) : null}

      {info.kind === 'license' && !info.licenseKey ? (
        <div className="mt-3 rounded-2xl border border-line bg-[#fff7ed] p-4 text-[12px] leading-5 text-[#92400e]">
          Votre clé est en préparation. Elle apparaîtra ici et vous sera envoyée dès qu’elle sera
          disponible.
        </div>
      ) : null}

      {info.booking ? (
        <div className="mt-3 rounded-2xl border border-line bg-white p-4">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-market-muted-soft">
            <CalendarClock size={12} aria-hidden="true" />
            {info.kind === 'access' ? 'Session' : 'Rendez-vous'}
          </p>
          <p className="mt-2 text-[14px] font-semibold text-ink">{formatMoment(info.booking.startsAt)}</p>
          <p className="mt-1 text-[11px] font-medium capitalize text-market-muted">
            {info.booking.status === 'confirmed' ? 'Confirmé' : 'En attente de confirmation'}
          </p>
          {info.joinUrl ? (
            <a
              href={info.joinUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-3 flex h-11 w-full items-center justify-center rounded-xl bg-ink text-[13px] font-semibold text-white transition-colors hover:bg-[#454b52]"
            >
              Rejoindre
            </a>
          ) : null}
        </div>
      ) : null}

      {info.joinUrl && info.links.length === 0 ? (
        <a
          href={info.joinUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#454b52]"
        >
          {info.kind === 'access' ? 'Rejoindre' : 'Ouvrir'}
        </a>
      ) : null}

      {/* Le contenu d'un accès, d'une location ou d'une précommande : des
          liens, pas un fichier. Un bouton par lien, libellé par le vendeur. */}
      {info.links.length > 0 ? (
        <div className="mt-3 space-y-2">
          {info.links.map((link, index) => (
            <a
              key={`${link.url}-${index}`}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-ink px-4 py-3 text-left text-[14px] font-semibold text-white transition-colors hover:bg-[#454b52]"
            >
              <span className="min-w-0 truncate">{link.label}</span>
              <ArrowUpRight size={16} aria-hidden="true" className="shrink-0 opacity-80" />
            </a>
          ))}
        </div>
      ) : null}

      {info.releaseAt && !info.licenseKey && info.kind !== 'file' ? (
        <p className="mt-3 rounded-xl bg-[#fafafa] px-3 py-2 text-[11px] leading-4 text-market-muted">
          {releaseLabel(info.kind)} {formatMoment(info.releaseAt)}.
        </p>
      ) : null}

      {/* Un rendez-vous sans lien de réunion : dire comment la rencontre se fait. */}
      {info.kind === 'booking' && info.booking && !info.joinUrl && !info.booking.joinUrl ? (
        <p className="mt-2 rounded-xl bg-[#fafafa] px-3 py-2 text-[11px] leading-4 text-market-muted">
          La boutique vous contacte pour la rencontre. Écrivez-lui si vous n’avez rien reçu.
        </p>
      ) : null}

      {info.accessUntil ? (
        <p className="mt-3 text-[11px] font-semibold text-market-muted">
          {untilLabel(info.kind)} {formatMoment(info.accessUntil)}.
        </p>
      ) : null}

      {info.fileKey ? (
        <DownloadPanel
          token={info.token}
          fileName={fileName}
          fileSize={info.fileSize}
          maxDownloads={info.maxDownloads}
          downloadCount={info.downloadCount}
          expiresAt={info.expiresAt ? info.expiresAt.toISOString() : null}
          autoStart={autoStart}
        />
      ) : null}

      <div className="mt-6 space-y-1.5 text-center text-[11px] leading-4 text-market-muted-soft">
        <p className="inline-flex items-center justify-center gap-1.5">
          <Lock size={11} aria-hidden="true" /> Lien personnel
        </p>
        <p>
          {info.storeSlug ? (
            <Link href={storeUrl(info.storeSlug)} className="underline underline-offset-2 hover:text-ink">
              Écrire à {info.storeName}
            </Link>
          ) : (
            <span>Écrire à {info.storeName}</span>
          )}
          <span aria-hidden="true" className="px-1.5 text-line-strong">
            ·
          </span>
          <Link href="/mon-compte/fichiers" className="underline underline-offset-2 hover:text-ink">
            {info.kind === 'file' ? 'Mes fichiers' : 'Mes achats'}
          </Link>
        </p>
      </div>
    </Shell>
  );
}

/** Date et heure lisibles, heure de Cotonou (UTC+1, jamais de décalage serveur). */
/** Ce que la date annoncée signifie, nature par nature. */
function releaseLabel(kind: string): string {
  if (kind === 'access') return 'Session le';
  if (kind === 'rental') return 'Location du';
  if (kind === 'preorder') return 'Sortie prévue le';
  return 'Date';
}

/** Fin de l'accès acheté : un mot par nature, jamais « accès » pour une location. */
function untilLabel(kind: string): string {
  if (kind === 'rental') return 'Location jusqu’au';
  if (kind === 'preorder') return 'Contenu accessible jusqu’au';
  if (kind === 'license') return 'Clé valable jusqu’au';
  return 'Accès ouvert jusqu’au';
}

function formatMoment(date: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Porto-Novo',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Une colonne, une largeur de lecture, rien à côté. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-white">
      <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col px-5 pb-10 pt-7 sm:pt-10">
        <div className="flex-1">{children}</div>
      </div>
    </main>
  );
}

/** Un état bloqué : ce qui se passe, quoi faire, et rien d'autre. */
function Notice({
  title,
  body,
  action,
  aside,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#fff7ed] text-[#b45309]">
        <AlertTriangle size={18} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h1>
      <p className="mt-1.5 text-[13px] leading-5 text-market-muted">{body}</p>
      {action || aside ? <div className="mt-6 space-y-3">{action}{aside}</div> : null}
    </div>
  );
}
