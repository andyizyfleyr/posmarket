'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Download, FileText, Loader2, RotateCcw, X } from 'lucide-react';
import { formatFileSize } from '@/utils/file-size';
import { digitalFileApiPath } from '@/lib/digital-link';

/**
 * Un fichier acheté, un seul bouton.
 *
 * La hiérarchie tient en trois lignes : quel fichier, le bouton, le droit
 * d'accès (quota + expiration) en gris. Tout le reste a été supprimé —
 * garanties, avertissements de fermeture de page, explications de webview :
 * une page de téléchargement n'est pas une brochure.
 *
 * La barre n'apparaît qu'au-delà d'une demi-seconde de transfert. Un fichier
 * de 40 Ko qui arrive instantanément n'a pas besoin d'un pourcentage qui
 * clignote (NN/g : pas d'indicateur de progression sous 2 s).
 *
 * Le flux passe par notre serveur (`?stream=1`) : le bucket n'a pas de CORS,
 * une redirection présignée ne laisserait aucun octet à observer. Aucun octet
 * ne part avant le clic, et le quota n'est décompté qu'à la fin du transfert.
 */

type Phase = 'idle' | 'downloading' | 'done' | 'error';

/** « PDF », « ZIP »… sinon « Fichier » : 3 lettres suffisent à rassurer. */
function fileTypeLabel(name: string): string {
  const ext = name.includes('.') ? (name.split('.').pop() ?? '') : '';
  const clean = ext.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return clean.length >= 2 && clean.length <= 4 ? clean : 'Fichier';
}

/** Date stable entre serveur (UTC) et navigateur : pas de décalage d'hydratation. */
function formatExpiry(value: string): string {
  return new Date(value).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

interface DownloadPanelProps {
  token: string;
  fileName: string;
  fileSize: number | null;
  maxDownloads: number;
  downloadCount: number;
  expiresAt: string | null;
  /**
   * Démarre le transfert à l'ouverture de la page.
   *
   * Utilisé quand l'acheteur vient de cliquer « Télécharger » sur la fiche
   * produit : il a déjà demandé le fichier, lui faire recliquer sur un second
   * bouton identique est un clic perdu. Le quota n'est décompté qu'à la fin du
   * transfert, et il n'y a aucun démarrage quand le quota est épuisé.
   */
  autoStart?: boolean;
}

export default function DownloadPanel({
  token,
  fileName,
  fileSize,
  maxDownloads,
  downloadCount,
  expiresAt,
  autoStart = false,
}: DownloadPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [received, setReceived] = useState(0);
  const [total, setTotal] = useState(fileSize ?? 0);
  const [showBar, setShowBar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState(0);

  const controllerRef = useRef<AbortController | null>(null);
  const barTimerRef = useRef<number | null>(null);
  /** Un seul démarrage automatique, même si React remonte le composant. */
  const autoStartedRef = useRef(false);

  const remaining = maxDownloads > 0 ? Math.max(0, maxDownloads - downloadCount - used) : null;
  const canDownloadAgain = remaining === null || remaining > 0;
  const quotaLabel =
    remaining === null
      ? 'Téléchargements illimités'
      : remaining > 0
        ? `${remaining} téléchargement${remaining > 1 ? 's' : ''} restant${remaining > 1 ? 's' : ''}`
        : 'Quota atteint';

  /* Une navigation accidentelle en plein transfert ne doit pas passer
     inaperçue. Le texte d'avertissement, lui, n'apportait rien. */
  useEffect(() => {
    if (phase !== 'downloading') return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phase]);

  useEffect(
    () => () => {
      if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
      controllerRef.current?.abort();
    },
    [],
  );

  const start = useCallback(async () => {
    setPhase('downloading');
    setError(null);
    setPercent(0);
    setReceived(0);
    setShowBar(false);
    setTotal(fileSize ?? 0);

    if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
    barTimerRef.current = window.setTimeout(() => setShowBar(true), 550);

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
          text && text.length <= 160 ? text : 'Téléchargement refusé. Réessayez dans un instant.',
        );
      }
      if (!response.body) {
        // Flux illisible (navigateur très ancien) : on laisse le navigateur
        // s'en occuper, quitte à perdre l'avancement.
        window.location.href = digitalFileApiPath(token);
        return;
      }

      const headerSize = Number(response.headers.get('content-length')) || 0;
      if (headerSize > 0) setTotal(headerSize);

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let count = 0;
      let lastPaint = 0;

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          count += value.byteLength;
          const now = Date.now();
          // ~10 rendus par seconde : au-delà, on sature le thread pour rien.
          if (now - lastPaint > 100) {
            lastPaint = now;
            setReceived(count);
            if (headerSize > 0) setPercent(Math.min(100, Math.round((count / headerSize) * 100)));
          }
        }
      }

      /* Dernier rendu avant l'enregistrement : la barre ne doit pas s'arrêter
         à 87 % puis disparaître. */
      setReceived(count);
      setPercent(100);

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
      // Révocation immédiate : Safari annule alors le téléchargement.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

      if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
      setUsed((value) => value + 1);
      setPhase('done');
    } catch (err) {
      if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
      if (controller.signal.aborted) {
        setPhase('idle');
        setReceived(0);
        setPercent(0);
        return;
      }
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Le téléchargement a échoué. Vérifiez votre connexion.',
      );
      setPhase('error');
    } finally {
      controllerRef.current = null;
    }
  }, [fileName, fileSize, token]);

  /*
   * Démarrage automatique demandé par la fiche produit (« Télécharger »).
   * Réservé au premier montage : un re-rendu ne doit pas relancer un transfert,
   * ni consommer un second téléchargement du quota.
   */
  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    if (phase !== 'idle' || !canDownloadAgain) return;
    autoStartedRef.current = true;
    void start();
  }, [autoStart, phase, canDownloadAgain, start]);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const receivedLabel = received > 0 ? formatFileSize(received) : '0 o';

  return (
    <section className="mt-5 rounded-2xl border border-line-strong bg-white p-4" aria-labelledby="fichier">
      {/* Le fichier */}
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#fff4ef] text-market">
          <FileText size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p id="fichier" className="truncate text-[13px] font-semibold leading-5 text-ink" title={fileName}>
            {fileName}
          </p>
          <p className="text-[11px] leading-4 text-market-muted">
            {fileTypeLabel(fileName)}
            {fileSize ? ` · ${formatFileSize(fileSize)}` : ''}
          </p>
        </div>
      </div>

      {/* L'action — même hauteur dans tous les états : rien ne saute à l'écran */}
      <div className="mt-4">
        {phase === 'idle' && (
          <button
            type="button"
            onClick={() => void start()}
            disabled={!canDownloadAgain}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#0b4046] disabled:cursor-not-allowed disabled:bg-[#eceef0] disabled:text-[#9aa0a6]"
          >
            <Download size={17} aria-hidden="true" />
            Télécharger
          </button>
        )}

        {phase === 'downloading' && !showBar && (
          <div className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f5f6f4] text-[13px] font-medium text-market-muted">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            Préparation…
          </div>
        )}

        {phase === 'downloading' && showBar && (
          <div className="flex h-12 flex-col justify-center">
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={total > 0 ? percent : undefined}
              aria-label="Progression du téléchargement"
            >
              <div
                className={
                  total > 0
                    ? 'h-full rounded-full bg-ink transition-[width] duration-200'
                    : 'progress-indeterminate h-full w-1/3 rounded-full bg-ink'
                }
                style={total > 0 ? { width: `${percent}%` } : undefined}
              />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3 text-[11px]">
              <span className="tabular-nums text-market-muted">
                {total > 0 ? (
                  <>
                    <span className="font-semibold text-ink">{percent} %</span>
                    {` · ${receivedLabel} / ${formatFileSize(total)}`}
                  </>
                ) : (
                  'Téléchargement…'
                )}
              </span>
              <button
                type="button"
                onClick={cancel}
                className="inline-flex items-center gap-1 text-market-muted underline-offset-2 hover:text-ink hover:underline"
              >
                <X size={11} aria-hidden="true" /> Annuler
              </button>
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div className="flex h-12 items-center justify-between gap-3 rounded-xl bg-[#f1fbf3] px-3">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700">
              <Check size={15} strokeWidth={3} aria-hidden="true" /> Enregistré
            </span>
            {canDownloadAgain ? (
              <button
                type="button"
                onClick={() => void start()}
                className="text-[11px] font-semibold text-emerald-800 underline decoration-emerald-800/40 underline-offset-2 hover:decoration-emerald-800"
              >
                Télécharger encore
              </button>
            ) : (
              <span className="text-[11px] text-emerald-800/60">Quota atteint</span>
            )}
          </div>
        )}

        {phase === 'error' && (
          <>
            <div
              className="flex items-start gap-2 rounded-xl bg-[#fef3f2] px-3 py-2.5 text-[12px] leading-4 text-red-700"
              role="alert"
            >
              <AlertCircle size={14} className="mt-px shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void start()}
              className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-[#0b4046]"
            >
              <RotateCcw size={16} aria-hidden="true" />
              Réessayer
            </button>
            <a
              href={digitalFileApiPath(token)}
              className="mt-2 block text-center text-[11px] text-market-muted-soft underline underline-offset-2 hover:text-ink"
            >
              Télécharger sans la barre
            </a>
          </>
        )}
      </div>

      {/* Le droit d'accès : deux informations, une ligne */}
      <p className="mt-2.5 text-center text-[11px] leading-4 text-market-muted-soft">
        {quotaLabel}
        {expiresAt ? ` · jusqu’au ${formatExpiry(expiresAt)}` : ''}
      </p>
    </section>
  );
}
