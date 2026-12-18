'use server';
import { db } from '@/db';
import { getAdminSession } from '@/app/actions/admin-auth';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';

export async function resolveServiceDisputeAction(requestId: string, decision: string) {
  const admin = await getAdminSession();
  const parsed = z.string().trim().min(10).max(2000).safeParse(decision);
  if (!admin || !z.string().uuid().safeParse(requestId).success || !parsed.success) return { success: false, error: 'Accès refusé ou réponse invalide (10 à 2 000 caractères).' };
  try {
    const result = await db.execute(sql`
      INSERT INTO service_dispute_resolutions(request_id,admin_id,decision)
      SELECT id,${admin.id},${parsed.data} FROM service_requests WHERE id=${requestId} AND status='disputed'
      ON CONFLICT (request_id) DO NOTHING RETURNING request_id`);
    if (!result.rows.length) return { success: false, error: 'Litige introuvable ou déjà clôturé.' };
    revalidatePath('/pam/services-disputes');
    return { success: true };
  } catch { return { success: false, error: 'Impossible de clôturer ce litige.' }; }
}
