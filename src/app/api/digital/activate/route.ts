import { NextResponse } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { digitalActivations, digitalLicenseKeys } from '@/db/schema'

/**
 * Activation d'une clé de licence sur un poste.
 *
 * Même logique que Lemon Squeezy : le logiciel du vendeur appelle cette route
 * avec la clé et une empreinte machine stable (`fingerprint`). La clé porte sa
 * propre limite (`max_activations`, « Appareils par clé »). Réactiver le même
 * poste est idempotent : on ne consomme pas deux places.
 *
 * Ce n'est pas une route d'achat : elle ne donne accès à aucun fichier, elle
 * dit seulement oui ou non, et combien de places restent.
 */
export const dynamic = 'force-dynamic'

const KEY_RE = /^PM-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/

type Body = {
  key?: unknown
  fingerprint?: unknown
  label?: unknown
}

function fail(code: string, message: string, status = 400) {
  return NextResponse.json({ ok: false, code, error: message }, { status })
}

export async function POST(request: Request) {
  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return fail('bad-request', 'Corps JSON attendu.')
  }

  const key = String(body.key || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  const fingerprint = String(body.fingerprint || '').trim().slice(0, 200)
  const label = String(body.label || '').trim().slice(0, 80) || null

  if (!KEY_RE.test(key)) return fail('bad-key', 'Clé de licence invalide.')
  if (fingerprint.length < 4) {
    return fail('bad-fingerprint', 'Empreinte machine absente ou trop courte.')
  }

  const [row] = await db
    .select({
      id: digitalLicenseKeys.id,
      productId: digitalLicenseKeys.productId,
      storeId: digitalLicenseKeys.storeId,
      entitlementId: digitalLicenseKeys.entitlementId,
      status: digitalLicenseKeys.status,
      activations: digitalLicenseKeys.activations,
      maxActivations: digitalLicenseKeys.maxActivations,
    })
    .from(digitalLicenseKeys)
    .where(eq(digitalLicenseKeys.key, key))
    .limit(1)

  if (!row) return fail('unknown-key', 'Cette clé n’existe pas.', 404)
  if (String(row.status) === 'revoked') {
    return fail('revoked', 'Cette clé a été révoquée.', 403)
  }
  if (String(row.status) === 'available') {
    return fail('not-assigned', 'Cette clé n’a pas encore été vendue.', 409)
  }

  const max = Math.max(1, Number(row.maxActivations) || 1)

  const inserted = await db
    .insert(digitalActivations)
    .values({
      keyId: row.id,
      productId: row.productId,
      storeId: row.storeId,
      entitlementId: row.entitlementId,
      fingerprint,
      label,
    })
    .onConflictDoNothing()
    .returning({ id: digitalActivations.id })

  /* Déjà activée sur ce poste : on renvoie l'état, sans compter une place. */
  if (inserted.length === 0) {
    const [current] = await db
      .select({ activations: digitalLicenseKeys.activations })
      .from(digitalLicenseKeys)
      .where(eq(digitalLicenseKeys.id, row.id))
      .limit(1)
    const activations = Number(current?.activations ?? row.activations) || 0
    return NextResponse.json({ ok: true, activations, maxActivations: max, reused: true })
  }

  const [updated] = await db
    .update(digitalLicenseKeys)
    .set({ activations: sql`${digitalLicenseKeys.activations} + 1` })
    .where(and(eq(digitalLicenseKeys.id, row.id), sql`${digitalLicenseKeys.activations} < ${max}`))
    .returning({ activations: digitalLicenseKeys.activations })

  if (!updated) {
    /* Limite atteinte : on annule la place qu'on venait de prendre. */
    await db
      .delete(digitalActivations)
      .where(
        and(
          eq(digitalActivations.keyId, row.id),
          eq(digitalActivations.fingerprint, fingerprint),
        ),
      )
    const [current] = await db
      .select({ activations: digitalLicenseKeys.activations })
      .from(digitalLicenseKeys)
      .where(eq(digitalLicenseKeys.id, row.id))
      .limit(1)
    return NextResponse.json(
      {
        ok: false,
        code: 'limit',
        error: `Cette clé est déjà active sur ${Number(current?.activations) || max} appareil(s).`,
        activations: Number(current?.activations) || max,
        maxActivations: max,
      },
      { status: 409 },
    )
  }

  return NextResponse.json({
    ok: true,
    activations: Number(updated.activations) || 1,
    maxActivations: max,
  })
}
