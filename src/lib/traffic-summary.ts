import { normalizeCountryCode } from '@/lib/country-flags';

/**
 * Résumé du trafic par pays, prêt à afficher.
 *
 * Les événements arrivent agrégés par jour et par pays ; la période affichée
 * étant choisie dans le navigateur, on filtre et on additionne ici plutôt que
 * d'interroger la base une fois par changement de date.
 */

export type TrafficDay = {
  /** Code ISO à deux lettres (null quand le pays n'a pas été détecté). */
  country: string | null;
  /** Jour au format `AAAA-MM-JJ`, heure de Cotonou. */
  day: string;
  visits: number;
  orders: number;
};

export type CountryTraffic = {
  country: string;
  visits: number;
  orders: number;
};

/**
 * Additionne les jours de la période, pays par pays.
 *
 * `start` et `end` sont des dates locales incluses (`AAAA-MM-JJ`). Les lignes
 * sans pays détecté sont écartées : « pays non identifié » en tête de
 * classement n'apprend rien au vendeur.
 */
export function summarizeTraffic(
  rows: readonly TrafficDay[],
  start: string,
  end: string,
  limit = 8,
): CountryTraffic[] {
  const totals = new Map<string, CountryTraffic>();
  for (const row of rows) {
    if (row.day < start || row.day > end) continue;
    const code = normalizeCountryCode(row.country);
    if (!code) continue;
    const entry = totals.get(code) || { country: code, visits: 0, orders: 0 };
    entry.visits += Math.max(0, Number(row.visits) || 0);
    entry.orders += Math.max(0, Number(row.orders) || 0);
    totals.set(code, entry);
  }
  return [...totals.values()]
    /*
     * Un achat est une visite : quelqu'un qui commande est forcément venu.
     * Tant que l'historique d'une visite n'est pas enregistré (visite antérieure
     * au relevé), le compteur de visites ne peut pas passer sous celui des
     * achats — « 0 visite, 1 achat » n'aurait aucun sens à l'écran.
     */
    .map((entry) => ({ ...entry, visits: Math.max(entry.visits, entry.orders) }))
    .sort((a, b) => b.visits - a.visits || b.orders - a.orders || a.country.localeCompare(b.country))
    .slice(0, limit);
}
