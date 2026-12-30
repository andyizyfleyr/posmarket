'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CalendarX,
  Clock,
  Download,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  ShieldOff,
} from 'lucide-react';
import { loadMyFilesAction, type BuyerFile } from '@/app/actions/digital';
import { digitalDownloadPath } from '@/lib/digital-link';
import {
  DIGITAL_DEADLINE_REACHED,
  DIGITAL_KINDS,
  digitalDeadlineLabel,
  digitalUsageSummary,
} from '@/lib/digital-cta';

/*
 * « Mes achats » : la bibliothèque numérique de l'acheteur.
 *
 * Le lien envoyé par e-mail reste le chemin normal — mais un e-mail se perd.
 * Cet onglet rend l'achat retrouvable depuis le compte, avec l'état réel de
 * chaque droit (retraits restants, échéance, révocation). Il évite au vendeur
 * de renvoyer des accès à la main — et il parle la langue de ce qui a été
 * acheté : « téléchargements » n'existe que pour un fichier.
 */

function formatSize(bytes: number | null) {
  if (!bytes || bytes <= 0) return '';
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Une seule règle d'état, et elle lit la nature achetée. */
function stateOf(file: BuyerFile) {
  const past = (value: string | null) => !!value && new Date(value).getTime() < Date.now();
  if (file.revoked) {
    return { tone: 'blocked' as const, label: 'Accès révoqué', Icon: ShieldOff };
  }
  if (file.bookingStatus && ['cancelled', 'no_show'].includes(file.bookingStatus)) {
    return { tone: 'blocked' as const, label: 'Rendez-vous annulé', Icon: CalendarX };
  }
  /* Créneau passé : plus rien à rejoindre, même si le jeton reste valable. */
  if (file.kind === 'booking' && past(file.bookingStartsAt)) {
    return { tone: 'blocked' as const, label: DIGITAL_DEADLINE_REACHED.booking, Icon: Clock };
  }
  if (past(file.accessUntil)) {
    return { tone: 'blocked' as const, label: DIGITAL_DEADLINE_REACHED[file.kind], Icon: Clock };
  }
  if (past(file.expiresAt)) {
    return { tone: 'blocked' as const, label: DIGITAL_DEADLINE_REACHED[file.kind], Icon: Clock };
  }
  if (
    (file.kind === 'file' || file.kind === 'preorder') &&
    file.maxDownloads &&
    file.downloadCount >= file.maxDownloads
  ) {
    return { tone: 'blocked' as const, label: 'Quota atteint', Icon: AlertTriangle };
  }
  if (file.kind === 'license' && !file.licenseKey) {
    return { tone: 'blocked' as const, label: 'Clé en préparation', Icon: KeyRound };
  }
  switch (file.kind) {
    case 'license':
      return { tone: 'open' as const, label: 'Clé disponible', Icon: KeyRound };
    case 'booking':
      return { tone: 'open' as const, label: 'Créneau confirmé', Icon: CalendarClock };
    case 'access':
      return { tone: 'open' as const, label: 'Accès ouvert', Icon: Link2 };
    case 'rental':
      return { tone: 'open' as const, label: 'Location ouverte', Icon: Link2 };
    default:
      return { tone: 'open' as const, label: 'Téléchargeable', Icon: Download };
  }
}

/** Icône et verbe de l'action principale, tirés de la nature. */
function actionOf(kind: BuyerFile['kind']) {
  switch (kind) {
    case 'license':
      return { label: DIGITAL_KINDS.license.ownedVerb, Icon: KeyRound };
    case 'booking':
      return { label: DIGITAL_KINDS.booking.ownedVerb, Icon: CalendarClock };
    case 'access':
      return { label: DIGITAL_KINDS.access.ownedVerb, Icon: Link2 };
    case 'rental':
      return { label: DIGITAL_KINDS.rental.ownedVerb, Icon: Link2 };
    default:
      return { label: DIGITAL_KINDS[kind].ownedVerb, Icon: Download };
  }
}

function formatMoment(value: string): string {
  return new Date(value).toLocaleString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function FilesTab() {
  const [files, setFiles] = useState<BuyerFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadMyFilesAction()
      .then((result) => {
        if (!active) return;
        if (result.success) setFiles(result.files || []);
        else setError(result.error || 'Vos achats sont momentanément indisponibles.');
      })
      .catch(() => {
        if (active) setError('Vos achats sont momentanément indisponibles.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totals = useMemo(() => ({ count: files.length }), [files]);
  /*
   * Chaque famille garde son compteur : des retraits de fichiers et des
   * consultations de licence ne s'additionnent pas.
   */
  const usage = useMemo(
    () =>
      digitalUsageSummary(
        files.map((file) => ({
          kind: file.kind,
          // Un fichier se compte en retraits ; un accès s'ouvre, sans quota.
          count:
            file.kind === 'file' || file.kind === 'preorder'
              ? file.downloadCount
              : file.openCount,
        })),
      ),
    [files],
  );
  const summary = `${totals.count} achat${totals.count > 1 ? 's' : ''}${usage ? ` · ${usage}` : ''}`;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-white px-6 py-16 text-center">
        <Loader2 size={22} className="animate-spin text-brand spinner-always" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-gray-500">Chargement de vos achats…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-white px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f5] text-brand">
          <AlertTriangle size={22} aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-semibold text-ink">{error}</p>
        <p className="mt-1 text-xs text-gray-500">Réessayez dans un instant, ou ouvrez le lien reçu par e-mail.</p>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-white px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f5f5f5] text-brand">
          <FileText size={22} aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-semibold text-ink">Aucun achat pour le moment</p>
        <p className="mt-1 max-w-sm text-xs text-gray-500">
          Vos achats numériques apparaîtront ici : fichier, accès, rendez-vous, précommande,
          location ou clé de licence.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-[#2e3236]"
        >
          Découvrir les boutiques
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-ink">Mes achats</h2>
          <p className="mt-0.5 text-xs text-gray-500">{summary}</p>
        </div>
      </div>

      <ul className="space-y-2.5">
        {files.map((file) => {
          const state = stateOf(file);
          const blocked = state.tone === 'blocked';
          const action = actionOf(file.kind);
          const quotaKind = file.kind === 'file' || file.kind === 'preorder';
          const remaining =
            quotaKind && file.maxDownloads && file.maxDownloads > 0
              ? Math.max(0, file.maxDownloads - file.downloadCount)
              : null;
          /* Ce qui identifie l'achat : le fichier, la clé, le créneau, ou rien. */
          const detail =
            file.kind === 'license' && file.licenseKey
              ? file.licenseKey
              : file.kind === 'booking' && file.bookingStartsAt
                ? formatMoment(file.bookingStartsAt)
                : [file.fileName, formatSize(file.fileSize)].filter(Boolean).join(' · ');

          return (
            <li
              key={file.entitlementId}
              className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f5f5f5] text-brand">
                  <state.Icon size={18} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{file.productName}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-500">
                    {DIGITAL_KINDS[file.kind].label} · {file.storeName}
                    {detail ? ` · ${detail}` : ''}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-400">
                    <span className={`inline-flex items-center gap-1 font-semibold ${blocked ? 'text-stone-500' : 'text-emerald-600'}`}>
                      <state.Icon size={12} aria-hidden="true" /> {state.label}
                    </span>
                    {remaining !== null && !blocked && (
                      <span>
                        {remaining} téléchargement{remaining > 1 ? 's' : ''} restant
                        {remaining > 1 ? 's' : ''}
                      </span>
                    )}
                    {file.accessUntil && !blocked && (
                      <span>
                        {file.kind === 'rental' ? 'jusqu’au' : 'accès jusqu’au'}{' '}
                        {new Date(file.accessUntil).toLocaleDateString('fr-FR')}
                      </span>
                    )}
                    {file.expiresAt && !blocked && !file.accessUntil && (
                      <span>
                        {digitalDeadlineLabel(file.kind)}{' '}
                        {new Date(file.expiresAt).toLocaleDateString('fr-FR')}
                      </span>
                    )}
                    {file.purchasedAt && <span>acheté le {new Date(file.purchasedAt).toLocaleDateString('fr-FR')}</span>}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {blocked ? (
                  <span className="rounded-xl bg-stone-100 px-3 py-2 text-[11px] font-semibold text-stone-500">
                    Écrivez à la boutique
                  </span>
                ) : (
                  <a
                    href={digitalDownloadPath(file.token)}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-[#2e3236]"
                  >
                    <action.Icon size={14} aria-hidden="true" /> {action.label}
                  </a>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
