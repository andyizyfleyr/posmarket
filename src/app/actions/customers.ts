'use server'

import { revalidatePath, unstable_cache } from 'next/cache'
import { refreshTag } from '@/lib/revalidate'
import { db } from '@/db'
import { customers, digitalEntitlements, orders } from '@/db/schema'
import { eq, or, and, sql, inArray, desc } from 'drizzle-orm'
import { requireStoreAccess } from '@/lib/authorization'
import { validate } from '@/lib/validation'
import { customerInputSchema } from '@/lib/schemas'

/**
 * Vérifie que l'appelant gère la boutique concernée : sans ce contrôle, un
 * vendeur authentifié pouvait lire, modifier ou supprimer les clients d'une
 * boutique concurrente en devinant son identifiant.
 */
async function requireCustomerStoreAccess(customerId: string): Promise<{ ok: true; storeId: string } | { ok: false; error: string }> {
    const [row] = await db
        .select({ storeId: customers.storeId })
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1)
    if (!row) return { ok: false, error: 'Client introuvable' }
    const access = await requireStoreAccess(row.storeId)
    if (!access.ok) return { ok: false, error: access.error }
    return { ok: true, storeId: row.storeId }
}

type CustomerInput = {
    id?: string;
    name?: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    totalSpent?: string | number;
    total_spent?: string | number;
    ordersCount?: number;
    orders_count?: number;
}

export async function saveCustomerAction(customer: CustomerInput, storeId: string) {
try {
            const access = await requireStoreAccess(storeId);
            if (!access.ok) return { success: false, error: access.error };

            const validated = validate(customerInputSchema, customer);
            if (!validated) return { success: false, error: 'Nom du client requis.' };
            customer = validated as unknown as CustomerInput;

            const dataToSave = {
            storeId,
            name: customer.name || '',
            email: customer.email,
            phone: customer.phone,
            address: customer.address,
            totalSpent: (customer.totalSpent !== undefined ? customer.totalSpent : customer.total_spent)?.toString() || '0',
            ordersCount: customer.ordersCount !== undefined ? customer.ordersCount : customer.orders_count || 0,
        };

        let savedCustomer;
        if (customer.id && !customer.id.startsWith('temp-')) {
            // `requireStoreAccess(storeId)` valide la boutique déclarée par
            // l'appelant, pas la boutique du client ciblé : sans la condition
            // sur `storeId`, un vendeur pouvait modifier le client d'une
            // boutique concurrente en connaissant son identifiant.
            [savedCustomer] = await db
                .update(customers)
                .set(dataToSave)
                .where(and(eq(customers.id, customer.id), eq(customers.storeId, storeId)))
                .returning();
            if (!savedCustomer) {
                return { success: false, error: 'Client introuvable dans cette boutique.' };
            }
        } else {
            [savedCustomer] = await db
                .insert(customers)
                .values(dataToSave)
                .returning();
        }

        refreshTag(`customers:${storeId}`);
        revalidatePath('/customers');
        return { success: true, customer: savedCustomer };
    } catch (error: unknown) {
        console.error('Error saving customer with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function deleteCustomerAction(id: string) {
try {
            const access = await requireCustomerStoreAccess(id);
            if (!access.ok) return { success: false, error: access.error };
            await db.delete(customers).where(eq(customers.id, id));
        refreshTag(`customers:${access.storeId}`);
        revalidatePath('/customers');
        return { success: true };
    } catch (error: unknown) {
        console.error('Error deleting customer with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function bulkDeleteCustomersAction(ids: string[]) {
try {
            if (ids.length > 0) {
                for (const id of ids) {
                    const access = await requireCustomerStoreAccess(id);
                    if (!access.ok) return { success: false, error: access.error };
                }
                const affected = await db.select({ storeId: customers.storeId }).from(customers).where(inArray(customers.id, ids));
                const affectedStoreIds = Array.from(new Set(affected.map((r) => r.storeId)));
                await db.delete(customers).where(inArray(customers.id, ids));
                for (const sid of affectedStoreIds) refreshTag(`customers:${sid}`);
            }
        revalidatePath('/customers');
        return { success: true };
    } catch (error: unknown) {
        console.error('Error bulk deleting customers with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

const fetchCachedCustomers = (storeId: string, offset: number, limit: number, search: string) =>
  unstable_cache(
    async () => {
      const conditions = [eq(customers.storeId, storeId)];

      if (search) {
        conditions.push(
          or(
            sql`${customers.name} ILIKE ${`%${search}%`}`,
            sql`${customers.phone} ILIKE ${`%${search}%`}`
          )!
        );
      }

      const whereClause = conditions.length > 1 ? and(...conditions) : conditions[0];

      const [customersList, [{ count: totalCount }]] = await Promise.all([
        db
          .select()
          .from(customers)
          .where(whereClause)
          .orderBy(desc(customers.totalSpent))
          .limit(limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)` })
          .from(customers)
          .where(whereClause),
      ]);

      const total = Number(totalCount) || 0;
      return {
        customers: (customersList || []).map((c) => ({
          ...c,
          totalSpent: parseFloat(c.totalSpent ?? '') || 0,
          ordersCount: Number(c.ordersCount) || 0,
        })),
        total,
      };
    },
    ['action-customers-page', storeId, String(offset), String(limit), search],
    { tags: [`customers:${storeId}`], revalidate: 120 }
  )();

export async function getCustomersAction(storeId: string, offset: number = 0, limit: number = 10, search: string = '') {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const { customers: cachedCustomers, total } = await fetchCachedCustomers(storeId, offset, limit, search);

    return { 
      success: true, 
      customers: cachedCustomers, 
      hasMore: total > (offset + cachedCustomers.length),
      total,
    };
  } catch (error: unknown) {
    console.error('Error fetching customers with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error), customers: [], total: 0 };
  }
}


/**
 * Acheteurs de fichiers, reconstitués depuis les commandes.
 *
 * La table `customers` est alimentée par le téléphone (caisse, marché) : un
 * acheteur de fichier n'y figure donc jamais, alors que son e-mail est bien
 * enregistré sur la commande. Cette vue répond à la seule question utile du
 * vendeur numérique : « qui m'a acheté quoi, et a-t-il pu le télécharger ? »
 */
export type DigitalBuyer = {
    email: string;
    name: string;
    ordersCount: number;
    totalSpent: number;
    filesCount: number;
    downloads: number;
    lastOrderDate: string | null;
};

export async function loadDigitalBuyersAction(storeId: string): Promise<{ success: boolean; buyers?: DigitalBuyer[]; error?: string }> {
    try {
        const access = await requireStoreAccess(storeId)
        if (!access.ok) return { success: false, error: access.error }

        const rows = await db
            .select({
                email: orders.buyerEmail,
                name: customers.name,
                orderId: orders.id,
                date: orders.date,
                total: orders.total,
                paymentStatus: orders.paymentStatus,
                entitlementId: digitalEntitlements.id,
                downloadCount: digitalEntitlements.downloadCount,
            })
            .from(orders)
            .innerJoin(digitalEntitlements, eq(digitalEntitlements.orderId, orders.id))
            .leftJoin(customers, eq(customers.id, orders.customerId))
            .where(eq(orders.storeId, storeId))
            .orderBy(desc(orders.date))
            .limit(2000)

        const map = new Map<string, DigitalBuyer & { orderIds: Set<string> }>()
        for (const row of rows) {
            const email = String(row.email || '').trim().toLowerCase()
            if (!email) continue
            const entry = map.get(email) || {
                email,
                name: row.name || email.split('@')[0],
                ordersCount: 0,
                totalSpent: 0,
                filesCount: 0,
                downloads: 0,
                lastOrderDate: null,
                orderIds: new Set<string>(),
            }
            if (!entry.orderIds.has(row.orderId)) {
                entry.orderIds.add(row.orderId)
                entry.ordersCount += 1
                entry.totalSpent += String(row.paymentStatus || '').toUpperCase() === 'PAID' ? Number(row.total) || 0 : 0
                const date = row.date ? new Date(row.date).toISOString() : null
                if (date && (!entry.lastOrderDate || date > entry.lastOrderDate)) entry.lastOrderDate = date
            }
            entry.filesCount += 1
            entry.downloads += Number(row.downloadCount) || 0
            map.set(email, entry)
        }

        const buyers = Array.from(map.values())
            .map(({ orderIds: _orderIds, ...buyer }) => buyer)
            .sort((a, b) => (b.lastOrderDate || '').localeCompare(a.lastOrderDate || ''))

        return { success: true, buyers }
    } catch (error) {
        console.error('[customers] acheteurs de fichiers indisponibles', error)
        return { success: false, error: 'Liste des acheteurs indisponible pour le moment.' }
    }
}
