import { COUNTRIES } from '@/constants/countries';

/**
 * Nom et code d'un pays, à partir de son code ISO à deux lettres.
 *
 * Le catalogue `COUNTRIES` ne couvre que les pays servis par la plateforme ;
 * un visiteur peut arriver d'ailleurs (lien partagé, VPN, diaspora). On ne le
 * masque pas : son nom vient d'`Intl.DisplayNames` en français, sans table à
 * maintenir, et son drapeau est une image (voir `components/CountryFlag`).
 */

/** Codes réservés quand le pays n'a pas pu être déterminé. */
const UNKNOWN_CODES = new Set(['', 'XX', 'T1', 'ZZ']);

export function normalizeCountryCode(value: unknown): string | null {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z]{2}$/.test(code)) return null;
  if (UNKNOWN_CODES.has(code)) return null;
  return code;
}

/** Le nom en français, jamais un code brut à l'écran. */
export function countryName(value: unknown): string {
  const code = normalizeCountryCode(value);
  if (!code) return 'Pays non identifié';
  const known = COUNTRIES.find((country) => country.code === code);
  if (known) return known.name;
  try {
    const names = new Intl.DisplayNames(['fr'], { type: 'region' });
    const label = names.of(code);
    if (label && label !== code) return label;
  } catch {
    // Environnement sans Intl.DisplayNames : on garde le code, faute de mieux.
  }
  return code;
}
