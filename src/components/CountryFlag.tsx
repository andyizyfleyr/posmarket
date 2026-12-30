import { countryName, normalizeCountryCode } from '@/lib/country-flags';

/**
 * Drapeau d'un pays, en image SVG — pas en emoji.
 *
 * L'emoji drapeau (indicateurs régionaux 🇧🇯) ne s'affiche pas sur Windows :
 * Chrome et Edge y dessinent les deux lettres « BJ » au lieu du drapeau, ce qui
 * donnait une colonne de sigles au lieu de drapeaux. Le jeu `flag-icons`
 * fournit une image par pays, nette à toutes les tailles et identique partout.
 */
type CountryFlagProps = {
  code: string | null | undefined;
  /** Hauteur visuelle du drapeau en pixels (ratio 4:3 conservé). */
  size?: number;
  className?: string;
};

export function CountryFlag({ code, size = 20, className = '' }: CountryFlagProps) {
  const iso = normalizeCountryCode(code);
  const label = countryName(code);
  const height = Math.round(size * 0.75);

  if (!iso) {
    // Pays non détecté : pas de drapeau inventé, une vignette neutre.
    return (
      <span
        aria-hidden="true"
        className={`inline-block shrink-0 rounded-[2px] bg-[#dfe2e6] ${className}`}
        style={{ width: size, height }}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`fi fi-${iso.toLowerCase()} inline-block shrink-0 rounded-[2px] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)] ${className}`}
      style={{ width: size, height }}
    />
  );
}

export default CountryFlag;
