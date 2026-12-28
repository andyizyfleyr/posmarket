'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Clock, Download, FileText, Loader2, ShieldOff } from 'lucide-react';
import { loadMyFilesAction, type BuyerFile } from '@/app/actions/digital';
import { digitalDownloadPath } from '@/lib/digital-link';

/*
 * « Mes fichiers » : la bibliothèque de l'acheteur.
 *
 * Le lien envoyé par e-mail reste le chemin normal — mais un e-mail se perd.
 * Cet onglet rend l'achat retrouvable depuis le compte, avec l'état réel de
 * chaque fichier (téléchargements restants, expiration, révocation). Il évite
 * au vendeur de renvoyer des liens à la main.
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

function stateOf(file: BuyerFile) {
  if (file.revoked) {
    return { tone: 'blocked' as const, label: 'Accès révoqué', Icon: ShieldOff };
  }
  if (file.expiresAt && new Date(file.expiresAt).getTime() < Date.now()) {
    return { tone: 'blocked' as const, label: 'Lien expiré', Icon: Clock };
  }
  if (file.maxDownloads && file.downloadCount >= file.maxDownloads) {
    return { tone: 'blocked' as const, label: 'Quota atteint', Icon: AlertTriangle };
  }
  return { tone: 'open' as const, label: 'Téléchargeable', Icon: Download };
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
        else setError(result.error || 'Vos fichiers sont momentanément indisponibles.');
      })
      .catch(() => {
        if (active) setError('Vos fichiers sont momentanément indisponibles.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totals = useMemo(
    () => ({
      count: files.length,
      downloads: files.reduce((total, file) => total + file.downloadCount, 0),
    }),
    [files],
  );

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-white px-6 py-16 text-center">
        <Loader2 size={22} className="animate-spin text-brand spinner-always" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-gray-500">Chargement de vos fichiers…</p>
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
        <p className="mt-3 text-sm font-semibold text-ink">Aucun fichier pour le moment</p>
        <p className="mt-1 max-w-sm text-xs text-gray-500">
          Vos achats de fichiers apparaîtront ici, avec leur lien de téléchargement et le nombre de téléchargements restants.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-[#111111]"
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
          <h2 className="text-sm font-semibold tracking-tight text-ink">Mes fichiers</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            {totals.count} fichier{totals.count > 1 ? 's' : ''} · {totals.downloads} téléchargement
            {totals.downloads > 1 ? 's' : ''} effectué{totals.downloads > 1 ? 's' : ''}
          </p>
        </div>
      </div>

      <ul className="space-y-2.5">
        {files.map((file) => {
          const state = stateOf(file);
          const blocked = state.tone === 'blocked';
          const remaining =
            file.maxDownloads && file.maxDownloads > 0
              ? Math.max(0, file.maxDownloads - file.downloadCount)
              : null;

          return (
            <li
              key={file.entitlementId}
              className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f5f5f5] text-brand">
                  <FileText size={18} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{file.productName}</p>
                  <p className="mt-0.5 truncate text-xs text-gray-500">
                    {file.storeName}
                    {file.fileName ? ` · ${file.fileName}` : ''}
                    {file.fileSize ? ` · ${formatSize(file.fileSize)}` : ''}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-400">
                    <span className={`inline-flex items-center gap-1 font-semibold ${blocked ? 'text-stone-500' : 'text-emerald-600'}`}>
                      <state.Icon size={12} aria-hidden="true" /> {state.label}
                    </span>
                    {remaining !== null && !blocked && (
                      <span>
                        {remaining} téléchargement{remaining > 1 ? 's' : ''} restant{remaining > 1 ? 's' : ''}
                      </span>
                    )}
                    {file.expiresAt && !blocked && (
                      <span>jusqu’au {new Date(file.expiresAt).toLocaleDateString('fr-FR')}</span>
                    )}
                    {file.purchasedAt && <span>acheté le {new Date(file.purchasedAt).toLocaleDateString('fr-FR')}</span>}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {blocked ? (
                  <span className="rounded-xl bg-stone-100 px-3 py-2 text-[11px] font-semibold text-stone-500">
                    Contactez la boutique
                  </span>
                ) : (
                  <a
                    href={digitalDownloadPath(file.token)}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-[#111111]"
                  >
                    <Download size={14} aria-hidden="true" /> Télécharger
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
