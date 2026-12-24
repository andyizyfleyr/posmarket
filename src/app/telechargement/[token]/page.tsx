import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, Check, Lock } from 'lucide-react';
import { DIGITAL_ACCESS_MESSAGE, resolveDigitalAccess } from '@/lib/digital-access';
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
      title: info.reason === 'ready' ? `Télécharger ${info.fileName || info.productName}` : 'Téléchargement',
      // Un lien d'achat n'a rien à faire dans un index de moteur.
      robots: { index: false, follow: false, nocache: true },
    };
  } catch {
    return { title: 'Téléchargement', robots: { index: false, follow: false } };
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
              className="flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#0b4046]"
            >
              Réessayer
            </a>
          }
        />
      </Shell>
    );
  }

  if (info.reason !== 'ready') {
    const message = DIGITAL_ACCESS_MESSAGE[info.reason];
    return (
      <Shell>
        <Notice
          title={message.title}
          body={message.body}
          action={
            info.storeSlug ? (
              <Link
                href={storeUrl(info.storeSlug)}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#0b4046]"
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
              Mes fichiers
            </Link>
          }
        />
      </Shell>
    );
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
        <Check size={12} strokeWidth={3} aria-hidden="true" /> Paiement confirmé
      </span>

      <h1 className="mt-3 break-words text-[21px] font-extrabold leading-[1.25] tracking-[-0.02em] text-ink sm:text-[24px]">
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

      <DownloadPanel
        token={info.token}
        fileName={fileName}
        fileSize={info.fileSize}
        maxDownloads={info.maxDownloads}
        downloadCount={info.downloadCount}
        expiresAt={info.expiresAt ? info.expiresAt.toISOString() : null}
        autoStart={autoStart}
      />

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
            Mes fichiers
          </Link>
        </p>
      </div>
    </Shell>
  );
}

/** Une colonne, une largeur de lecture, rien à côté. */
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-white">
      <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col px-5 pb-10 pt-6 sm:pt-10">
        <span className="text-[15px] font-extrabold tracking-tight text-ink">
          Pos<span className="text-market">Market</span>
        </span>
        <div className="flex-1 pt-7">{children}</div>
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
      <h1 className="mt-4 text-[19px] font-extrabold leading-tight tracking-[-0.01em] text-ink">{title}</h1>
      <p className="mt-1.5 text-[13px] leading-5 text-market-muted">{body}</p>
      {action || aside ? <div className="mt-6 space-y-3">{action}{aside}</div> : null}
    </div>
  );
}
