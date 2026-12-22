/**
 * Illustrations du bandeau d'accueil — 100 % vectoriel (SVG inline).
 *
 * Aucune affiche bitmap : les courbes, les cartons et les teintes sont des
 * tracés, donc nets à toutes les tailles et à tous les zooms, et légers
 * (quelques centaines d'octets au lieu de 137 Ko de WebP).
 *
 * Palette : orange de marque (#f56b2a), orange profond (#d64000), crème
 * (#fff4ef), sable (#ffe2d3) et encre (#002f34).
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
      <circle cx="104" cy="86" r="60" fill="#ffe2d3" />
      <circle cx="104" cy="86" r="43" fill="#fff4ef" />

      {/* Traits de vitesse : le colis est en mouvement */}
      <path d="M44 70h24" stroke="#f56b2a" strokeWidth="4" strokeLinecap="round" opacity=".55" />
      <path d="M36 86h18" stroke="#f56b2a" strokeWidth="4" strokeLinecap="round" opacity=".4" />
      <path d="M46 102h20" stroke="#f56b2a" strokeWidth="4" strokeLinecap="round" opacity=".28" />

      {/* Colis */}
      <rect x="76" y="74" width="56" height="46" rx="8" fill="#d64000" />
      <rect x="76" y="74" width="56" height="15" rx="7.5" fill="#f56b2a" />
      <path d="M104 89v31" stroke="#fff4ef" strokeWidth="3" strokeLinecap="round" opacity=".65" />
      <rect x="88" y="96" width="18" height="13" rx="3.5" fill="#fff4ef" />
      <path d="M93 102.5h8" stroke="#d64000" strokeWidth="2.5" strokeLinecap="round" />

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
      <circle cx="100" cy="86" r="60" fill="#ffe2d3" />
      <circle cx="100" cy="86" r="43" fill="#fff4ef" />

      {/* Cartons empilés */}
      <rect x="58" y="98" width="84" height="34" rx="7" fill="#d64000" />
      <path d="M100 98v34" stroke="#fff4ef" strokeWidth="3" opacity=".5" />
      <rect x="68" y="66" width="64" height="32" rx="7" fill="#f56b2a" />
      <path d="M100 66v32" stroke="#fff4ef" strokeWidth="3" opacity=".5" />
      <rect
        x="82"
        y="38"
        width="36"
        height="28"
        rx="6"
        fill="#fff4ef"
        stroke="#d64000"
        strokeWidth="2.5"
      />
      <path d="M100 38v28" stroke="#d64000" strokeWidth="2.5" opacity=".45" />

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
