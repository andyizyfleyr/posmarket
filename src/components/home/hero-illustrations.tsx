/**
 * Illustrations du bandeau d'accueil — 100 % vectoriel (SVG inline).
 *
 * Aucune affiche bitmap : les courbes, les cartons et les teintes sont des
 * tracés, donc nets à toutes les tailles et à tous les zooms, et légers
 * (quelques centaines d'octets au lieu de 137 Ko de WebP).
 *
 * Palette : encre (#111111) pour les masses, graphite (#3a3a3a) pour les
 * volumes secondaires, gris clair (#f5f5f5) et (#e5e5e5) pour les fonds.
 */

/** Livraison : colis scellé, repère de géolocalisation validé, traits de vitesse. */
export function DeliveryArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <circle cx="104" cy="86" r="60" fill="#e5e5e5" />
      <circle cx="104" cy="86" r="43" fill="#f5f5f5" />

      {/* Traits de vitesse : le colis est en mouvement */}
      <path d="M44 70h24" stroke="#3a3a3a" strokeWidth="4" strokeLinecap="round" opacity=".55" />
      <path d="M36 86h18" stroke="#3a3a3a" strokeWidth="4" strokeLinecap="round" opacity=".4" />
      <path d="M46 102h20" stroke="#3a3a3a" strokeWidth="4" strokeLinecap="round" opacity=".28" />

      {/* Colis */}
      <rect x="76" y="74" width="56" height="46" rx="8" fill="#111111" />
      <rect x="76" y="74" width="56" height="15" rx="7.5" fill="#3a3a3a" />
      <path d="M104 89v31" stroke="#f5f5f5" strokeWidth="3" strokeLinecap="round" opacity=".65" />
      <rect x="88" y="96" width="18" height="13" rx="3.5" fill="#f5f5f5" />
      <path d="M93 102.5h8" stroke="#111111" strokeWidth="2.5" strokeLinecap="round" />

      {/* Repère de livraison validé */}
      <path
        d="M152 26c0 13-15 26-15 26s-15-13-15-26a15 15 0 1 1 30 0Z"
        fill="#002f34"
      />
      <path
        d="M130 25.5l5 5 8-9"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Achat en gros : pyramide de cartons et pastille « ×12 ». */
export function WholesaleArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <circle cx="100" cy="86" r="60" fill="#e5e5e5" />
      <circle cx="100" cy="86" r="43" fill="#f5f5f5" />

      {/* Cartons empilés */}
      <rect x="58" y="98" width="84" height="34" rx="7" fill="#111111" />
      <path d="M100 98v34" stroke="#f5f5f5" strokeWidth="3" opacity=".5" />
      <rect x="68" y="66" width="64" height="32" rx="7" fill="#3a3a3a" />
      <path d="M100 66v32" stroke="#f5f5f5" strokeWidth="3" opacity=".5" />
      <rect
        x="82"
        y="38"
        width="36"
        height="28"
        rx="6"
        fill="#f5f5f5"
        stroke="#111111"
        strokeWidth="2.5"
      />
      <path d="M100 38v28" stroke="#111111" strokeWidth="2.5" opacity=".45" />

      {/* Pastille ×12 */}
      <circle cx="150" cy="46" r="19" fill="#002f34" />
      <text
        x="150"
        y="52.5"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="16"
        fontWeight="700"
        fontFamily="inherit"
      >
        ×12
      </text>
    </svg>
  );
}

/** Paiement à la livraison : billet, pièce validée. */
export function PaymentArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <circle cx="100" cy="86" r="60" fill="#e5e5e5" />
      <circle cx="100" cy="86" r="43" fill="#f5f5f5" />

      {/* Billet */}
      <g transform="rotate(-8 102 96)">
        <rect x="62" y="74" width="82" height="48" rx="9" fill="#111111" />
        <rect x="62" y="74" width="82" height="13" rx="6.5" fill="#3a3a3a" />
        <circle cx="103" cy="102" r="11" fill="#f5f5f5" />
        <path d="M99 102h8" stroke="#111111" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M72 96h10M72 103h6" stroke="#f5f5f5" strokeWidth="2.4" strokeLinecap="round" opacity=".7" />
      </g>

      {/* Pièce validée */}
      <circle cx="150" cy="52" r="18" fill="#002f34" />
      <path
        d="M142 52l5.5 5.5 9-10"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Suivi de commande : carton, trajet pointillé, repère d'arrivée. */
export function TrackingArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <circle cx="100" cy="86" r="60" fill="#e5e5e5" />
      <circle cx="100" cy="86" r="43" fill="#f5f5f5" />

      {/* Carton au départ */}
      <rect x="54" y="88" width="48" height="40" rx="7" fill="#111111" />
      <rect x="54" y="88" width="48" height="12" rx="6" fill="#3a3a3a" />
      <path d="M78 100v28" stroke="#f5f5f5" strokeWidth="2.6" opacity=".55" />

      {/* Trajet */}
      <path
        d="M108 100c14 0 20-10 28-16"
        stroke="#3a3a3a"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="6 6"
      />

      {/* Arrivée */}
      <path
        d="M152 34c0 12-14 24-14 24s-14-12-14-24a14 14 0 1 1 28 0Z"
        fill="#002f34"
      />
      <path
        d="M131 33.5l4.5 4.5 7.5-8.5"
        stroke="#ffffff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Aide : casque d'assistance et bulle de conversation. */
export function SupportArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <circle cx="100" cy="86" r="60" fill="#e5e5e5" />
      <circle cx="100" cy="86" r="43" fill="#f5f5f5" />

      {/* Arceau et oreillettes */}
      <path
        d="M76 96V88a24 24 0 0 1 48 0v8"
        stroke="#111111"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <rect x="66" y="90" width="16" height="26" rx="8" fill="#3a3a3a" />
      <rect x="118" y="90" width="16" height="26" rx="8" fill="#3a3a3a" />
      <path
        d="M126 116c-4 8-12 10-20 10"
        stroke="#3a3a3a"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="104" cy="126" r="5.5" fill="#111111" />

      {/* Bulle */}
      <path
        d="M120 28h34a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-18l-9 9v-9h-7a8 8 0 0 1-8-8V36a8 8 0 0 1 8-8Z"
        fill="#002f34"
      />
      <circle cx="130" cy="46" r="2.6" fill="#ffffff" />
      <circle cx="140" cy="46" r="2.6" fill="#ffffff" />
      <circle cx="150" cy="46" r="2.6" fill="#ffffff" />
    </svg>
  );
}
