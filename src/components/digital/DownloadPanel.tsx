'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, Loader2, RotateCcw, X } from 'lucide-react';
import { digitalFileApiPath } from '@/lib/digital-link';

/**
 * Téléchargement d'un fichier acheté, avec avancement réel.
 *
 * On ne peut pas afficher une barre de progression sur une navigation vers
 * une pièce jointe : le navigateur garde le flux pour lui. On lit donc le flux
 * en `fetch` (même origine, donc pas de CORS), on compte les octets reçus, puis
 * on enregistre le fichier. Aucun octet ne part avant que l'acheteur ne
 * clique : un aperçu de lien ou un antispam qui ouvre la page ne consomme pas
 * son quota.
 */

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

type Phase = 'idle' | 'downloading' | 'done' | 'error';

interface DownloadPanelProps {
  token: string;
  fileName: string;
  fileSize: number | null;
  maxDownloads: number;
  downloadCount: number;
  expiresAt: string | null;
}

export default function DownloadPanel({
  token,
  fileName,
  fileSize,
  maxDownloads,
  downloadCount,
  expiresAt,
}: DownloadPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [received, setReceived] = useState(0);
  const [total, setTotal] = useState(fileSize || 0);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const startedAt = useRef(0);

  const remaining = maxDownloads > 0 ? Math.max(0, maxDownloads - downloadCount - used) : null;
  const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
  const elapsed = startedAt.current ? (Date.now() - startedAt.current) / 1000 : 0;

  /* Une navigation accidentelle pendant un long transfert ne doit pas passer
     inaperçue : le navigateur demande confirmation. */
  useEffect(() => {
    if (phase !== 'downloading') return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phase]);

  const start = useCallback(async () => {
    setPhase('downloading');
    setError(null);
    setReceived(0);
    setTotal(fileSize || 0);
    startedAt.current = Date.now();

    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const response = await fetch(`${digitalFileApiPath(token)}?stream=1`, {
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          text && text.length < 400 ? text : 'Le téléchargement a été refusé. Réessayez dans un instant.',
        );
      }
      if (!response.body) {
        // Pas de flux lisible (très vieux navigateur) : on laisse le navigateur
        // faire le travail, quitte à perdre l'avancement.
        window.location.href = digitalFileApiPath(token);
        return;
      }

      const headerSize = Number(response.headers.get('content-length')) || 0;
      if (headerSize > 0) setTotal(headerSize);

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let count = 0;
      // Un rendu par paquet saturerait le thread : on limite à ~10 par seconde.
      let lastPaint = 0;

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          count += value.byteLength;
          const now = Date.now();
          if (now - lastPaint > 90) {
            lastPaint = now;
            setReceived(count);
          }
        }
      }
      setReceived(count);

      const type = response.headers.get('content-type') || 'application/octet-stream';
      const blob = new Blob(chunks as BlobPart[], { type });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // La révocation immédiate annule le téléchargement sur Safari.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

      setUsed((value) => value + 1);
      setPhase('done');
    } catch (err) {
      if (controller.signal.aborted) {
        setPhase('idle');
        setReceived(0);
        return;
      }
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Le téléchargement a échoué. Vérifiez votre connexion et réessayez.',
      );
      setPhase('error');
    } finally {
      controllerRef.current = null;
    }
  }, [fileName, fileSize, token]);

  const cancel = () => {
    controllerRef.current?.abort();
  };

  const speed = elapsed > 0 && received > 0 ? received / elapsed : 0;
  const etaSeconds =
    speed > 0 && total > received ? Math.ceil((total - received) / speed) : null;

  return (
    <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-[0_10px_40px_rgba(41,37,36,0.08)] sm:p-7">
      {/* Le fichier */}
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-[#d64000]">
          <FileText size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-bold text-stone-900">{fileName}</p>
          <p className="mt-0.5 text-xs text-stone-500">
            {fileSize ? formatBytes(fileSize) : 'Taille inconnue'}
            {remaining !== null
              ? ` · ${remaining} téléchargement${remaining > 1 ? 's' : ''} restant${remaining > 1 ? 's' : ''}`
              : ' · téléchargements illimités'}
          </p>
          {expiresAt && (
            <p className="mt-0.5 text-[11px] text-stone-400">
              Lien valable jusqu’au {new Date(expiresAt).toLocaleDateString('fr-FR')}
            </p>
          )}
        </div>
      </div>

      {/* Avancement */}
      {phase === 'downloading' && (
        <div className="mt-5" role="status" aria-live="polite">
          <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold text-stone-700">
              {total > 0 ? `${percent} %` : 'Téléchargement en cours…'}
            </span>
            <span className="tabular-nums text-stone-500">
              {formatBytes(received)}
              {total > 0 ? ` / ${formatBytes(total)}` : ''}
              {speed > 0 ? ` · ${formatBytes(speed)}/s` : ''}
              {etaSeconds !== null && etaSeconds > 1 ? ` · ${etaSeconds} s` : ''}
            </span>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-stone-100"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={total > 0 ? percent : undefined}
            aria-label="Progression du téléchargement"
          >
            <div
              className={`h-full rounded-full bg-gradient-to-r from-[#f56b2a] to-[#d64000] transition-[width] duration-200 ${
                total > 0 ? '' : 'progress-indeterminate w-1/3'
              }`}
              style={total > 0 ? { width: `${percent}%` } : undefined}
            />
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
              <Loader2 size={12} className="animate-spin spinner-always" aria-hidden="true" />
              Ne fermez pas cette page.
            </span>
            <button
              type="button"
              onClick={cancel}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-bold text-stone-600 hover:bg-stone-50"
            >
              <X size={13} aria-hidden="true" /> Annuler
            </button>
          </div>
        </div>
      )}

      {phase === 'done' && (
        <div className="mt-5 rounded-2xl bg-emerald-50 p-4" role="status">
          <p className="flex items-center gap-2 text-sm font-bold text-emerald-800">
            <CheckCircle2 size={17} aria-hidden="true" /> Fichier enregistré
          </p>
          <p className="mt-1 text-xs text-emerald-700">
            Votre fichier est dans les téléchargements de votre téléphone ou de votre ordinateur.
            Gardez aussi l’e-mail de la boutique : il contient ce lien.
          </p>
        </div>
      )}

      {phase === 'error' && error && (
        <div className="mt-5 rounded-2xl bg-red-50 p-4" role="alert">
          <p className="flex items-start gap-2 text-sm font-bold text-red-800">
            <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </p>
        </div>
      )}

      {/* Actions */}
      <div className="mt-5 space-y-2.5">
        {phase !== 'downloading' && (
          <button
            type="button"
            onClick={() => void start()}
            disabled={remaining !== null && remaining <= 0}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#d64000] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#b83600] disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {phase === 'done' || phase === 'error' ? (
              <RotateCcw size={17} aria-hidden="true" />
            ) : (
              <Download size={17} aria-hidden="true" />
            )}
            {phase === 'done'
              ? 'Télécharger encore'
              : phase === 'error'
                ? 'Réessayer'
                : 'Télécharger le fichier'}
          </button>
        )}

        {(phase === 'error' || phase === 'done') && (
          <a
            href={digitalFileApiPath(token)}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 px-4 text-xs font-bold text-stone-600 hover:bg-stone-50"
          >
            Télécharger sans la barre de progression
          </a>
        )}

        <p className="text-center text-[11px] leading-relaxed text-stone-400">
          Si le bouton ne réagit pas, ouvrez cette page dans Chrome ou Safari (les navigateurs
          intégrés à certaines applications bloquent les téléchargements).
        </p>
      </div>
    </div>
  );
}
