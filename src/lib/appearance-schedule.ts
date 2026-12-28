import { and, desc, eq, isNotNull, lte } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { db } from '@/db';
import { stores, storeAppearanceVersions } from '@/db/schema';
import { normalizeAppearance } from '@/lib/storeAppearance';
import { refreshTag } from '@/lib/revalidate';

/**
 * Publie les apparences programmées dont l'heure est passée.
 *
 * Pourquoi ici et pas dans un cron : le plan Vercel n'autorise qu'un
 * déclenchement quotidien, ce qui publierait un thème de Black Friday avec
 * vingt-quatre heures de retard. On profite donc du rendu de la page boutique
 * (ISR, régénérée au plus tard une fois par heure) : la première visite après
 * l'heure dite promeut le brouillon, puis plus rien n'est écrit.
 *
 * L'opération est idempotente et bornée : dix boutiques au maximum, et
 * seulement celles dont l'échéance est atteinte.
 */
export async function promoteScheduledAppearances(): Promise<void> {
  try {
    const due = await db
      .select({
        id: stores.id,
        slug: stores.slug,
        draft: stores.appearanceDraft,
      })
      .from(stores)
      .where(and(isNotNull(stores.appearancePublishAt), lte(stores.appearancePublishAt, new Date())))
      .limit(10);

    if (due.length === 0) return;

    for (const row of due) {
      const appearance = normalizeAppearance(row.draft ?? {});
      await db
        .update(stores)
        .set({
          appearance,
          appearanceDraft: appearance,
          appearanceUpdatedAt: new Date(),
          appearancePublishAt: null,
        })
        .where(eq(stores.id, row.id));

      await db
        .insert(storeAppearanceVersions)
        .values({ storeId: row.id, appearance, label: 'Publication programmée' });

      // Purge : dix versions conservées par boutique.
      const old = await db
        .select({ id: storeAppearanceVersions.id })
        .from(storeAppearanceVersions)
        .where(eq(storeAppearanceVersions.storeId, row.id))
        .orderBy(desc(storeAppearanceVersions.createdAt))
        .offset(10);
      if (old.length > 0) {
        for (const version of old) {
          await db.delete(storeAppearanceVersions).where(eq(storeAppearanceVersions.id, version.id));
        }
      }

      if (row.slug) revalidatePath(`/${row.slug}`);
      refreshTag(`store:${row.id}`);
      refreshTag('marketplace');
    }
    revalidatePath('/');
  } catch (error) {
    // Une publication programmée ne doit jamais casser l'affichage.
    console.error('[apparence] publication programmée impossible', error);
  }
}
