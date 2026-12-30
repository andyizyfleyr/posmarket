import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/db';
import { marketingEvents } from '@/db/schema';
import { normalizeCountryCode } from '@/lib/country-flags';
import type { TrafficDay } from '@/lib/traffic-summary';

/**
 * D'où viennent les visiteurs et les acheteurs, pays par pays.
 *
 * Le pays vient du proxy (`x-vercel-ip-country`) et, à défaut, d'une lecture
 * de l'IP (`detectClientCountry`) : une seule des deux sources ne suffit pas,
 * on l'a constaté — les commandes trouvaient un pays, les visites non. Il est
 * enregistré au moment de la visite d'une boutique et au moment de la
 * commande, dans le journal d'événements déjà présent (`marketing_events`),
 * sous un système réservé — `traffic` — que les statistiques marketing
 * ignorent (`isMarketingSystem`).
 *
 * Deux invariants, pour que le panneau ne montre jamais « 1 achat, 0 visite » :
 * une commande garantit une visite (celle du client est ajoutée si elle n'a pas
 * été comptée), et l'affichage ne descend jamais sous le nombre d'achats.
 *
 * Aucune migration : la table et son index `(store_id, system, created_at)`
 * existent déjà, et un déploiement de code seul suffit.
 */

/** Système réservé au trafic : jamais compté comme du marketing. */
const TRAFFIC_SYSTEM = 'traffic';

const DAY_EXPR = sql<string>`to_char(${marketingEvents.createdAt} AT TIME ZONE 'Africa/Porto-Novo', 'YYYY-MM-DD')`;

async function record(input: {
  storeId: string;
  kind: 'visit' | 'order';
  country: string | null;
  orderId?: string | null;
  amount?: number;
}): Promise<void> {
  const country = normalizeCountryCode(input.country);
  // Sans pays détecté (développement local, proxy sans en-tête), on n'écrit
  // rien : une ligne « pays inconnu » polluerait le classement du vendeur.
  if (!country) return;
  try {
    await db.insert(marketingEvents).values({
      storeId: input.storeId,
      system: TRAFFIC_SYSTEM,
      kind: input.kind,
      ref: country,
      channel: 'web',
      amount: Math.round(Number(input.amount) || 0),
      orderId: input.orderId || null,
    });
  } catch (error) {
    // Une statistique ne fait jamais échouer une visite ni une vente.
    console.error('[traffic] événement non enregistré', error);
  }
}

/** Une visite de boutique (une par boutique et par session, côté navigateur). */
export async function recordStoreVisit(storeId: string, country: string | null): Promise<void> {
  if (!storeId) return;
  await record({ storeId, kind: 'visit', country });
}

/**
 * Une commande passée depuis un pays, avec son montant.
 *
 * Une commande suppose un visiteur : si sa visite n'a pas été comptée (arrivée
 * directe sur une fiche produit, session déjà créditée, panier rouvert le
 * lendemain), on l'ajoute ici. Sans ça, le panneau affichait « 0 visite,
 * 1 achat » — un chiffre que le vendeur ne peut pas croire.
 */
export async function recordStoreOrder(input: {
  storeId: string;
  country: string | null;
  orderId?: string | null;
  amount?: number;
}): Promise<void> {
  const country = normalizeCountryCode(input.country);
  if (!input.storeId || !country) return;
  await record({ ...input, kind: 'order' });

  try {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const [recent] = await db
      .select({ total: sql<string>`count(*)` })
      .from(marketingEvents)
      .where(
        and(
          eq(marketingEvents.storeId, input.storeId),
          eq(marketingEvents.system, TRAFFIC_SYSTEM),
          eq(marketingEvents.kind, 'visit'),
          eq(marketingEvents.ref, country),
          gte(marketingEvents.createdAt, since),
        ),
      );
    if (Number(recent?.total) === 0) {
      await record({ storeId: input.storeId, kind: 'visit', country });
    }
  } catch (error) {
    console.error('[traffic] visite d’achat non comptée', error);
  }
}

/**
 * Trafic quotidien par pays, sur la fenêtre demandée.
 *
 * Agrégé en base (un jour × un pays = une ligne) : la période affichée est
 * choisie dans le navigateur, le filtrage se fait donc ensuite sur ces lignes,
 * sans nouvelle requête.
 */
export function trafficRowsQuery(storeId: string, since: Date) {
  return db
    .select({
      country: marketingEvents.ref,
      day: DAY_EXPR,
      kind: marketingEvents.kind,
      total: sql<string>`count(*)`,
    })
    .from(marketingEvents)
    .where(
      and(
        eq(marketingEvents.storeId, storeId),
        eq(marketingEvents.system, TRAFFIC_SYSTEM),
        gte(marketingEvents.createdAt, since),
      ),
    )
    .groupBy(marketingEvents.ref, marketingEvents.kind, DAY_EXPR);
}

export async function loadTrafficByCountry(storeId: string, days = 365): Promise<TrafficDay[]> {
  if (!storeId) return [];
  const since = new Date(Date.now() - Math.max(1, days) * 86_400_000);
  try {
    const rows = await trafficRowsQuery(storeId, since);

    const byKey = new Map<string, TrafficDay>();
    for (const row of rows) {
      const country = normalizeCountryCode(row.country);
      const day = String(row.day || '');
      if (!day) continue;
      const key = `${country ?? ''}|${day}`;
      const entry = byKey.get(key) || { country, day, visits: 0, orders: 0 };
      const count = Number(row.total) || 0;
      if (row.kind === 'order') entry.orders += count;
      else entry.visits += count;
      byKey.set(key, entry);
    }
    return [...byKey.values()];
  } catch (error) {
    // Table absente (base récente) ou requête refusée : le panneau affiche son
    // état vide, le reste du tableau de bord continue de fonctionner.
    console.error('[traffic] trafic illisible', error);
    return [];
  }
}
