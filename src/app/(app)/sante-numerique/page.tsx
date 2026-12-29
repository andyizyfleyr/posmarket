import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { AlertTriangle, ArrowLeft, ChevronRight, Mail, ShieldAlert, TriangleAlert } from 'lucide-react';

import { db } from '@/db';
import { stores } from '@/db/schema';
import { resolveCurrentStoreId } from '@/lib/current-store';
import { digitalAlertLabel } from '@/lib/digital-alert-copy';
import { digitalDeliveryAlerts, type DigitalAlert } from '@/lib/digital-delivery';
import { loadDigitalAudit } from '@/lib/digital-audit-query';
import { DIGITAL_KINDS } from '@/lib/digital-cta';

/**
 * « Santé numérique » : une page, quatre questions.
 *
 * Le tableau de bord répond à « comment je vends ». Celle-ci répond à « est-ce
 * que ce que j'ai vendu est servi, et servi comme annoncé ». Les deux cartes du
 * tableau de bord en montraient un échantillon ; ici tout est déplié, groupé
 * par cause, et chaque ligne mène à l'écran où l'action existe déjà.
 *
 * Aucune action n'est réinventée : révoquer, prolonger, ajouter une clé ou
 * renvoyer un accès vivent dans la commande et dans la fiche, depuis P5 et P6.
 */
export const dynamic = 'force-dynamic';

/** Où réparer : la commande porte les actions, la fiche porte le contenu. */
function fixHref(alert: DigitalAlert): string | null {
  if (alert.orderId) return `/orders?order=${encodeURIComponent(alert.orderId)}`;
  if (alert.action === 'upload' && alert.productId) {
    return `/inventory/${encodeURIComponent(alert.productId)}/edit`;
  }
  return null;
}

function actionLabel(alert: DigitalAlert): string {
  if (alert.action === 'upload') return 'Compléter l’offre';
  return alert.orderId ? 'Ouvrir la commande' : 'Voir';
}

const cardClass = 'rounded-2xl border border-[#e4e6eb] bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-6';

export default async function DigitalHealthPage() {
  const storeId = await resolveCurrentStoreId();
  if (!storeId) {
    return (
      <main className="mx-auto w-full max-w-[1000px] px-4 py-10">
        <p className="text-sm text-stone-600">Aucune boutique sélectionnée.</p>
        <Link href="/dashboard" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#2e3236] underline">
          <ArrowLeft size={14} aria-hidden="true" /> Retour au tableau de bord
        </Link>
      </main>
    );
  }

  /*
   * Deux colonnes seulement : le nom et la verticale. Charger tout le
   * catalogue ici ne servirait à rien — la page ne l'affiche pas.
   */
  const [store] = await db
    .select({ name: stores.name, businessType: stores.businessType })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);

  const isDigital = store?.businessType === 'digital';

  const [alerts, audit] = isDigital
    ? await Promise.all([
        digitalDeliveryAlerts(storeId).catch(() => null),
        loadDigitalAudit(storeId),
      ])
    : [null, null];

  const issues = audit?.total || 0;
  const blockers = alerts?.total || 0;
  const relance = alerts?.relance || [];

  /* Les alertes groupées par cause : le vendeur répare par lot, pas par ligne. */
  const alertsByKind = new Map<string, DigitalAlert[]>();
  for (const alert of alerts?.items || []) {
    const list = alertsByKind.get(alert.kind) || [];
    list.push(alert);
    alertsByKind.set(alert.kind, list);
  }

  return (
    <main className="mx-auto w-full max-w-[1000px] space-y-5 px-1 py-3 sm:px-6 sm:py-6">
      <header className="px-3 sm:px-0">
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#65676b] hover:text-[#2e3236]">
          <ArrowLeft size={13} aria-hidden="true" /> Tableau de bord
        </Link>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-[#2b2f33] sm:text-2xl">Santé numérique</h1>
        <p className="mt-1 text-sm text-[#65676b]">
          {store?.name ? `${store.name} · ` : ''}ce qui bloque une livraison, et ce qui ne correspond pas à ce qui a été vendu.
        </p>
      </header>

      {!isDigital && (
        <section className={`${cardClass} flex items-start gap-3`}>
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-[#2b2f33]">Cette page concerne les boutiques numériques</h2>
            <p className="mt-1 text-sm text-[#65676b]">
              Votre boutique vend des produits physiques : il n’y a ni droit d’accès, ni clé, ni créneau à surveiller.
            </p>
          </div>
        </section>
      )}

      {isDigital && (
        <>
          <section aria-label="Trois chiffres" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className={cardClass}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65676b]">Droits lus</p>
              <p className="mt-1 text-2xl font-semibold text-[#2b2f33]">{audit?.scanned ?? 0}</p>
              <p className="text-[11px] text-[#65676b]">borné à 500 par boutique</p>
            </div>
            <div className={cardClass}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65676b]">Livraisons bloquées</p>
              <p className="mt-1 text-2xl font-semibold text-[#2b2f33]">{blockers}</p>
              <p className="text-[11px] text-[#65676b]">impossible de servir</p>
            </div>
            <div className={cardClass}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#65676b]">Droits incohérents</p>
              <p className="mt-1 text-2xl font-semibold text-[#2b2f33]">{issues}</p>
              <p className="text-[11px] text-[#65676b]">servi, mais pas comme annoncé</p>
            </div>
          </section>

          <section aria-label="Livraisons bloquées" className={cardClass}>
            <div className="flex items-start gap-2">
              <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Livraisons bloquées</h2>
                <p className="text-sm text-[#65676b]">L’acheteur a payé et ne peut rien ouvrir.</p>
              </div>
            </div>
            {alertsByKind.size === 0 ? (
              <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Aucun blocage : tout achat payé a de quoi être servi.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {Array.from(alertsByKind, ([kind, list]) => (
                  <div key={kind}>
                    <p className="text-xs font-semibold text-[#2b2f33]">
                      {digitalAlertLabel(kind)}
                      <span className="ml-2 rounded-full bg-[#f2f2f2] px-2 py-0.5 text-[11px] font-semibold text-[#4b4f56]">{list.length}</span>
                    </p>
                    <ul className="mt-1.5 space-y-1.5">
                      {list.map((alert) => {
                        const href = fixHref(alert);
                        return (
                          <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f8f7f5] px-3 py-2">
                            <div className="min-w-0">
                              <p className="break-words text-xs font-semibold text-[#2b2f33]">{alert.title}</p>
                              <p className="break-words text-[11px] text-[#65676b]">{alert.detail}</p>
                            </div>
                            {href && (
                              <Link
                                href={href}
                                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-3 text-xs font-semibold text-[#2b2f33] hover:bg-[#f7f8fa]"
                              >
                                {actionLabel(alert)} <ChevronRight size={14} aria-hidden="true" />
                              </Link>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {alerts && blockers > (alerts.items.length || 0) && (
              <p className="mt-2 text-[11px] font-semibold text-[#65676b]">
                {blockers - alerts.items.length} autre{blockers - alerts.items.length > 1 ? 's' : ''} cas — ouvrez les commandes pour tout voir.
              </p>
            )}
          </section>

          <section aria-label="Droits incohérents" className={cardClass}>
            <div className="flex items-start gap-2">
              <ShieldAlert size={18} className="mt-0.5 shrink-0 text-[#2e3236]" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Droits incohérents</h2>
                <p className="text-sm text-[#65676b]">
                  Le droit promet une chose, la donnée en contient une autre — licences sans clé, créneaux annulés, révocation à moitié faite.
                </p>
              </div>
            </div>
            {issues === 0 ? (
              <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Aucune incohérence sur les {audit?.scanned ?? 0} droits lus.
              </p>
            ) : (
              <>
                <ul className="mt-3 space-y-2">
                  {audit?.causes.map((cause) => (
                    <li key={cause.code} className="rounded-lg bg-[#f8f7f5] px-3 py-2">
                      <p className="text-xs font-semibold text-[#2b2f33]">
                        <span className="font-mono text-[11px] text-[#65676b]">{cause.count} ×</span> {cause.label}
                      </p>
                      <p className="text-[11px] text-[#65676b]">{cause.fix}</p>
                    </li>
                  ))}
                </ul>
                {audit && audit.sample.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {audit.sample.map((item) => (
                      <li key={`${item.code}-${item.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e4e6eb] px-3 py-2">
                        <div className="min-w-0">
                          <p className="break-words text-xs font-semibold text-[#2b2f33]">{item.productName || 'Produit supprimé'}</p>
                          <p className="break-words text-[11px] text-[#65676b]">
                            {DIGITAL_KINDS[item.kind].label} · {item.message}
                          </p>
                        </div>
                        {item.orderId && (
                          <Link
                            href={`/orders?order=${encodeURIComponent(item.orderId)}`}
                            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-3 text-xs font-semibold text-[#2b2f33] hover:bg-[#f7f8fa]"
                          >
                            Ouvrir la commande <ChevronRight size={14} aria-hidden="true" />
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {audit && audit.total > audit.sample.length && (
                  <p className="mt-2 text-[11px] font-semibold text-[#65676b]">
                    {audit.total - audit.sample.length} autre{audit.total - audit.sample.length > 1 ? 's' : ''} cas — le diagnostic complet passe par{' '}
                    <code className="rounded bg-[#f2f2f2] px-1 py-0.5 font-mono text-[10px]">npm run db:audit:digital</code>.
                  </p>
                )}
              </>
            )}
          </section>

          {relance.length > 0 && (
            <section aria-label="Acheteurs à relancer" className={cardClass}>
              <div className="flex items-start gap-2">
                <Mail size={18} className="mt-0.5 shrink-0 text-[#2e3236]" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Acheteurs à relancer</h2>
                  <p className="text-sm text-[#65676b]">Envoi reçu, jamais ouvert après 48 h. Un rappel suffit souvent.</p>
                </div>
              </div>
              <ul className="mt-3 space-y-1.5">
                {relance.map((entry) => (
                  <li key={entry.entitlementId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f8f7f5] px-3 py-2">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-[#2b2f33]">{entry.productName}</p>
                      <p className="break-all text-[11px] text-[#65676b]">
                        {DIGITAL_KINDS[entry.kind].label} · {entry.email || 'acheteur sans e-mail'} · {entry.days} j
                      </p>
                    </div>
                    <Link
                      href={`/orders?order=${encodeURIComponent(entry.orderId)}`}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-3 text-xs font-semibold text-[#2b2f33] hover:bg-[#f7f8fa]"
                    >
                      Ouvrir la commande <ChevronRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
              {alerts && alerts.relanceTotal > relance.length && (
                <p className="mt-2 text-[11px] font-semibold text-[#65676b]">
                  {alerts.relanceTotal - relance.length} autre{alerts.relanceTotal - relance.length > 1 ? 's' : ''} à relancer.
                </p>
              )}
            </section>
          )}

          <p className="px-3 text-[11px] leading-relaxed text-[#9a9ea6] sm:px-0">
            Cette page lit l’état réel, pas la période affichée : un blocage ne date pas d’hier, il est là maintenant.
            Les actions (renvoyer, prolonger, révoquer, ajouter une clé) restent dans la commande.
          </p>
        </>
      )}
    </main>
  );
}
