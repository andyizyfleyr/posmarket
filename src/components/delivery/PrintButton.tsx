'use client';

import { Printer } from 'lucide-react';

/**
 * Bouton d'impression du bon de livraison.
 *
 * `window.print()` plutôt qu'un PDF généré : le vendeur imprime sur une
 * imprimante thermique ou Bluetooth depuis son téléphone, et le pilote de
 * l'appareil fait déjà le travail. Le bouton disparaît à l'impression
 * (classe `print:hidden`).
 */
export function PrintButton({ label = 'Imprimer le bon' }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#2e3236] px-4 text-sm font-semibold text-white transition hover:bg-[#454b52] print:hidden"
    >
      <Printer size={15} aria-hidden="true" />
      {label}
    </button>
  );
}
