'use client';

import { useCallback, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Copie une référence (commande, transaction) en un tap.
 *
 * Un acheteur qui doit prouver son paiement au vendeur par WhatsApp ne peut pas
 * sélectionner du texte dans une page mobile : il copie, ou il abandonne.
 * Le retour visuel dure assez pour être vu, assez peu pour ne pas distraire.
 */
export default function CopyReference({
  value,
  label = 'Copier',
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copy = useCallback(async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      // Presse-papiers refusé (webview, HTTP) : la valeur reste lisible à l'écran.
    }
  }, [value]);

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? 'Référence copiée' : `${label} la référence`}
      className="ml-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-market-muted transition-colors hover:bg-brand-soft hover:text-ink"
    >
      {copied ? (
        <Check size={13} className="text-emerald-600" aria-hidden="true" />
      ) : (
        <Copy size={13} aria-hidden="true" />
      )}
    </button>
  );
}
