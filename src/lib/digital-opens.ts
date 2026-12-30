import { eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { digitalEntitlements } from '@/db/schema'

/**
 * Ouvertures d'un achat numérique.
 *
 * Le tableau de bord affichait « Ouvertures » à partir de `download_count`,
 * qui n'augmente qu'à la fin d'un transfert de fichier. Un acheteur d'accès, de
 * licence ou de rendez-vous n'a aucun octet à transférer : sa visite ne
 * comptait jamais, la carte restait à zéro et le taux de récupération figé.
 *
 * Le retrait ne peut pas servir aux deux usages : il porte le quota. Le faire
 * bouger à chaque visite consommerait un téléchargement à un acheteur qui n'a
 * fait qu'ouvrir sa page. On garde donc deux mesures distinctes, et la seconde
 * vit dans le sac `context` du droit — là où la vente range déjà ses choix
 * (durée, créneau, montant libre) — pour ne dépendre d'aucune migration : un
 * déploiement de code seul suffit, sans fenêtre où une colonne manquante
 * casserait la page de l'acheteur ou le tableau de bord.
 *
 * `{ opens: 3, lastOpenAt: '2026-12-30T09:34:00.000Z' }`
 */

export type DigitalOpenStats = {
  /** Nombre d'ouvertures du lien d'achat (jamais négatif). */
  opens: number
  /** Dernière ouverture, si elle a été enregistrée. */
  lastOpenAt: Date | null
}

const EMPTY: DigitalOpenStats = { opens: 0, lastOpenAt: null }

/** Lecture tolérante : un `context` vide, ancien ou inattendu vaut zéro. */
export function readDigitalOpenStats(context: unknown): DigitalOpenStats {
  if (!context || typeof context !== 'object') return EMPTY
  const bag = context as { opens?: unknown; lastOpenAt?: unknown }
  const opens = Number(bag.opens)
  const raw = typeof bag.lastOpenAt === 'string' ? new Date(bag.lastOpenAt) : null
  return {
    opens: Number.isFinite(opens) && opens > 0 ? Math.floor(opens) : 0,
    lastOpenAt: raw && !Number.isNaN(raw.getTime()) ? raw : null,
  }
}

/**
 * La phrase qui incrémente le compteur, en SQL pur.
 *
 * Exportée telle quelle : le test la rejoue dans un PostgreSQL jetable
 * (PGlite), sinon elle ne serait vérifiée nulle part — une faute de cast ou de
 * clé ne se voit qu'à l'exécution.
 *
 * `CASE … ~ '^[0-9]+$'` plutôt qu'un cast direct : une valeur abîmée dans le
 * contexte ferait échouer la requête (22P02) au lieu de compter zéro.
 */
export const OPEN_INCREMENT_SQL = `
  jsonb_set(
    COALESCE(digital_entitlements."context", '{}'::jsonb),
    ARRAY['opens'],
    to_jsonb(
      CASE
        WHEN digital_entitlements."context" ->> 'opens' ~ '^[0-9]+$'
          THEN (digital_entitlements."context" ->> 'opens')::int
        ELSE 0
      END + 1
    )
  ) || jsonb_build_object('lastOpenAt', to_jsonb(now()))
`;

/**
 * Incrémente le compteur d'ouvertures d'un droit, atomiquement.
 *
 * Une seule requête : deux onglets ouverts en même temps ne peuvent pas lire
 * la même valeur et écrire la même somme. Les autres clés du `context` (durée,
 * créneau, montant libre) sont préservées telles quelles.
 */
export async function bumpDigitalOpen(entitlementId: string): Promise<void> {
  await db
    .update(digitalEntitlements)
    .set({ context: sql.raw(OPEN_INCREMENT_SQL) })
    .where(eq(digitalEntitlements.id, entitlementId))
}
