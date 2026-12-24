import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Download, ShieldCheck } from 'lucide-react';
import { DIGITAL_ACCESS_MESSAGE, resolveDigitalAccess } from '@/lib/digital-access';
import { storeUrl } from '@/lib/store-url';
import DownloadPanel from '@/components/digital/DownloadPanel';

/**
 * Page de téléchargement d'un achat numérique.
 *
 * C'est l'adresse que reçoivent les acheteurs (e-mail, WhatsApp, SMS) : une
 * vraie page HTTPS, qui s'ouvre dans le navigateur, explique ce qui a été
 * acheté et donne une barre de progression. La page ne consomme jamais de
 * téléchargement : seul le clic sur le bouton le fait, une fois.
 */

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ token: string }> };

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

export default async function DigitalDownloadPage({ params }: PageProps) {
  const { token } = await params;

  let info;
  try {
    info = await resolveDigitalAccess(token);
  } catch (error) {
    console.error('[telechargement] lecture impossible', error);
    return (
      <Shell>
        <ProblemCard
          title="Service momentanément indisponible"
          body="Nous n’arrivons pas à vérifier ce lien pour le moment. Réessayez dans un instant."
        />
      </Shell>
    );
  }

  if (info.reason !== 'ready') {
    const message = DIGITAL_ACCESS_MESSAGE[info.reason];
    return (
      <Shell storeName={info.storeName} storeSlug={info.storeSlug}>
        <ProblemCard title={message.title} body={message.body} storeSlug={info.storeSlug} />
      </Shell>
    );
  }

  const fileName = info.fileName || info.productName;

  return (
    <Shell storeName={info.storeName} storeSlug={info.storeSlug}>
      <div className="mb-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#d64000]">
          Achat confirmé
        </p>
        <h1 className="mt-1 break-words text-xl font-extrabold tracking-tight text-stone-900 sm:text-2xl">
          {info.productName}
        </h1>
        <p className="mt-1 text-sm text-stone-500">
          Vendu par{' '}
          <Link href={storeUrl(info.storeSlug)} className="font-semibold text-stone-700 underline-offset-2 hover:underline">
            {info.storeName}
          </Link>
          {info.purchasedAt ? ` · acheté le ${info.purchasedAt.toLocaleDateString('fr-FR')}` : ''}
        </p>
      </div>

      <DownloadPanel
        token={info.token}
        fileName={fileName}
        fileSize={info.fileSize}
        maxDownloads={info.maxDownloads}
        downloadCount={info.downloadCount}
        expiresAt={info.expiresAt ? info.expiresAt.toISOString() : null}
      />

      <p className="mt-4 flex items-start justify-center gap-1.5 text-center text-[11px] leading-relaxed text-stone-400">
        <ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        Ce lien est personnel. Ne le partagez pas : chaque téléchargement est compté et tracé.
      </p>
    </Shell>
  );
}

function Shell({
  children,
  storeName,
  storeSlug,
}: {
  children: React.ReactNode;
  storeName?: string;
  storeSlug?: string | null;
}) {
  return (
    <main className="min-h-dvh bg-[#f8f7f4] px-4 py-8 sm:px-6 sm:py-14">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-5 flex items-center justify-between gap-2">
          <Link href="/" className="text-sm font-extrabold tracking-tight text-stone-900">
            Pos<span className="text-[#d64000]">Market</span>
          </Link>
          {storeName && storeSlug && (
            <Link
              href={storeUrl(storeSlug)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-800"
            >
              <ArrowLeft size={13} aria-hidden="true" /> {storeName}
            </Link>
          )}
        </div>
        {children}
        <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-stone-400">
          <Download size={12} aria-hidden="true" /> Téléchargement sécurisé · PosMarket
        </p>
      </div>
    </main>
  );
}

function ProblemCard({
  title,
  body,
  storeSlug,
}: {
  title: string;
  body: string;
  storeSlug?: string | null;
}) {
  return (
    <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-[0_10px_40px_rgba(41,37,36,0.08)] sm:p-8">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <AlertTriangle size={22} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-lg font-extrabold tracking-tight text-stone-900">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">{body}</p>
      <p className="mt-4 text-xs leading-relaxed text-stone-500">
        Votre achat reste enregistré : la boutique peut vous renvoyer un lien à tout moment.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {storeSlug && (
          <Link
            href={storeUrl(storeSlug)}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#d64000] px-4 text-xs font-bold text-white hover:bg-[#b83600]"
          >
            Contacter la boutique
          </Link>
        )}
        <Link
          href="/mon-compte/fichiers"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-200 px-4 text-xs font-bold text-stone-700 hover:bg-stone-50"
        >
          Voir mes fichiers
        </Link>
      </div>
    </div>
  );
}
