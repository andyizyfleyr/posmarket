'use client';
import React, { useState, useMemo } from 'react';
import { SUBSCRIPTION_PLANS, getSubscriptionPlan } from '@/constants';
import { UserSubscription, SubscriptionDuration, SubscriptionTier, SubscriptionPlan, NotificationType, StaffRole } from '@/types';
import { Check, Lock, Info, Award, Star, Zap, Users, Shield } from 'lucide-react';
import { formatCurrency, getDaysRemaining } from '@/utils';
import { useRouter } from '@/components/RouterPolyfill';

interface SubscriptionViewProps {
    currentSubscription: UserSubscription;
    onUpdateSubscription?: (tier: SubscriptionTier, duration: SubscriptionDuration) => Promise<{ success: boolean; error?: string }>;
    onPay?: (tier: SubscriptionTier, duration: SubscriptionDuration) => Promise<{ success: boolean; error?: string }>;
    notify?: (message: string, type: NotificationType, title?: string) => void;
    userRole?: StaffRole;
    /** SasPay est le fournisseur actif : toutes les durées sont payables en ligne. */
    saspayDirect?: boolean;
}

/** Formules proposées, dans l'ordre d'affichage. */
const SUBSCRIPTION_PLAN_LIST = [
    SUBSCRIPTION_PLANS.STARTER,
    SUBSCRIPTION_PLANS.PRO,
    SUBSCRIPTION_PLANS.ENTERPRISE,
];

/** Vitrine publique réservée aux formules Pro et Entreprise. */
const isStorefrontTier = (tier: SubscriptionTier): boolean =>
    tier === 'PRO' || tier === 'ENTERPRISE';

/**
 * Fonctionnalités par formule. Le socle gestion est inclus partout ;
 * la vente en ligne, les paiements en ligne, les codes promos et les
 * transferts entre boutiques sont réservés aux formules Pro et Entreprise.
 */
type PlanFeature = { label: string; locked: boolean };

const PLAN_FEATURES: PlanFeature[] = [
    { label: 'Caisse POS & reçus (80 mm ou PDF)', locked: false },
    { label: 'Scan des codes-barres', locked: false },
    { label: 'Stocks, variantes & alertes de rupture', locked: false },
    { label: 'Import / export du catalogue', locked: false },
    { label: 'Clients & historique d’achats', locked: false },
    { label: 'Commandes & export CSV', locked: false },
    { label: 'Tableau de bord des ventes', locked: false },
    { label: 'Équipe, rôles & permissions', locked: false },
    { label: 'Boutique en ligne 24h/24', locked: true },
    { label: 'Paiement Mobile Money & à la livraison', locked: true },
    { label: 'Codes promo', locked: true },
    { label: 'Transferts entre boutiques', locked: true },
];

export const SubscriptionView: React.FC<SubscriptionViewProps> = ({ currentSubscription, onUpdateSubscription, onPay, notify, userRole, saspayDirect = false }) => {
    const router = useRouter();
    const isSeller = userRole === 'SELLER';
    const isExpired = new Date(currentSubscription.endDate) < new Date();
    const currentTierIsActive = currentSubscription.status === 'ACTIVE' && !isExpired;
    const currentTierPlan = getSubscriptionPlan(currentSubscription.tier);
    const hasActivePlan = !!currentTierPlan && currentTierIsActive;
    const daysLeft = getDaysRemaining(currentSubscription.endDate);
    const [duration, setDuration] = useState<SubscriptionDuration>(currentSubscription.duration || 'monthly');
    const [loading, setLoading] = useState<string | null>(null);

    // Liste figée au chargement du module : elle ne dépend d'aucune prop, la
    // recréer à chaque rendu n'apportait rien et faussait la liste de
    // dépendances du calcul d'économies.
    const plans = SUBSCRIPTION_PLAN_LIST;

    // Calculate dynamic savings for each plan
    const savings = useMemo(() => {
        const result: Record<string, { quarterly: number; annual: number; quarterlyPct: number; annualPct: number }> = {};
        plans.forEach(plan => {
            const monthlyCost = plan.priceMonthly;
            const quarterlyCost = plan.priceQuarterly;
            const annualCost = plan.priceAnnual;
            // Quarterly: what you'd pay monthly for 3 months vs quarterly price
            const quarterlySave = (monthlyCost * 3) - quarterlyCost;
            const quarterlyPct = Math.round((quarterlySave / (monthlyCost * 3)) * 100);
            // Annual: what you'd pay monthly for 12 months vs annual price
            const annualSave = (monthlyCost * 12) - annualCost;
            const annualPct = Math.round((annualSave / (monthlyCost * 12)) * 100);
            result[plan.tier] = { quarterly: quarterlySave, annual: annualSave, quarterlyPct, annualPct };
        });
        return result;
    }, [plans]);

    const handleSubscribe = async (plan: SubscriptionPlan) => {
        if (hasActivePlan && plan.tier === currentTierPlan?.tier) {
            return;
        }

        // SasPay actif : le trimestriel et l'annuel se paient directement en
        // ligne, comme le mensuel. Sinon on conserve le contact commercial.
        if (duration !== 'monthly' && !saspayDirect) {
            const price = duration === 'quarterly' ? plan.priceQuarterly : plan.priceAnnual;
            const durationLabel = duration === 'quarterly' ? 'Trimestriel' : 'Annuel';
            const msg = encodeURIComponent(`Bonjour l'équipe PosMarket, je souhaite souscrire à la formule ${plan.name} (${durationLabel}) au tarif de ${formatCurrency(price)}.`);
            if (typeof window !== 'undefined') {
                window.open(`https://wa.me/?text=${msg}`, '_blank');
            }
            if (notify) notify(`Formule ${plan.name} (${durationLabel}) : redirection vers le support commercial...`, 'success', 'Contact');
            return;
        }

        setLoading(plan.tier);
        try {
            if (onPay) {
                const result = await onPay(plan.tier, duration);
                if (!result.success && (notify)) {
                    notify(result.error || 'Une erreur est survenue.', 'error', 'Erreur');
                }
            } else if (onUpdateSubscription) {
                const result = await onUpdateSubscription(plan.tier, duration);
                if (result.success) {
                    router.refresh();
                    if (notify) notify(`Abonnement ${plan.name} activé avec succès !`, 'success', 'Succès');
                } else {
                    if (notify) notify(result.error || 'Erreur lors de l\'activation', 'error', 'Erreur');
                }
            }
        } catch {
            if (notify) notify('Une erreur est survenue.', 'error', 'Erreur');
        } finally {
            setLoading(null);
        }
    };

    const planIcons: Record<string, { Icon: React.ComponentType<{ size?: number; className?: string }>; colorClass: string; bgClass: string }> = {
        'STARTER': { Icon: Star, colorClass: 'text-green-600', bgClass: 'bg-green-50' },
        'PRO': { Icon: Award, colorClass: 'text-brand', bgClass: 'bg-[#f5f5f5]' },
        'ENTERPRISE': { Icon: Zap, colorClass: 'text-purple-600', bgClass: 'bg-purple-50' }
    };

    const getButtonText = (plan: SubscriptionPlan) => {
        if (loading === plan.tier) return 'Traitement...';
        if (isSeller) return 'Accès Restreint';
        if (hasActivePlan && plan.tier === currentTierPlan?.tier) return 'Plan Actuel';
        if (currentTierPlan?.tier === plan.tier && isExpired) return 'Réactiver';
        if (duration !== 'monthly' && !saspayDirect) return 'Contactez-nous';
        return hasActivePlan ? `Passer à ${plan.name}` : `Choisir ${plan.name}`;
    };

    return (
        <div className="min-h-0 flex-grow overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8">
            <div className="mx-auto w-full max-w-[1280px] space-y-4 sm:space-y-6 pb-16">
                <header className="px-3 sm:px-0">
                    <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2e3236]"><span className="h-px w-5 bg-[#444444]" /> Votre abonnement</p>
                    <h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Une formule pour votre commerce</h1>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-500">Comparez les formules et choisissez celle qui correspond à vos besoins, en boutique comme en ligne.</p>
                </header>

                <section aria-label="Abonnement actuel" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:p-5">
                    <div className="flex min-w-0 items-center gap-3"><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${hasActivePlan ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-600'}`}>{hasActivePlan ? <Shield size={20} /> : <Info size={20} />}</span><div className="min-w-0"><p className="text-xs font-semibold text-stone-500">Votre formule actuelle</p><p className="mt-0.5 break-words text-sm sm:truncate sm:text-base font-semibold text-stone-900">{currentTierPlan?.name || 'Aucun abonnement'}</p></div></div>
                    <div className="flex flex-wrap items-center gap-3"><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${hasActivePlan ? 'bg-emerald-50 text-emerald-700' : currentTierPlan && isExpired ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-600'}`}>{hasActivePlan ? 'Actif' : currentTierPlan && isExpired ? 'Expiré' : 'Non actif'}</span>{hasActivePlan && <span className="text-sm text-stone-500"><strong className="font-semibold text-stone-900">{daysLeft}</strong> jour{daysLeft > 1 ? 's' : ''} restant{daysLeft > 1 ? 's' : ''}</span>}</div>
                </section>

                {isSeller && <div className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-sm leading-relaxed text-stone-700"><Users size={19} className="mt-0.5 shrink-0 text-stone-500" /><p>L’abonnement est géré par le propriétaire de la boutique.</p></div>}

                <section aria-labelledby="plans-title">
                    <div className="mb-5 flex flex-wrap items-end justify-between gap-2 sm:gap-4">
                        <div><h2 id="plans-title" className="text-lg font-semibold tracking-tight text-stone-900">Choisissez votre formule</h2><p className="mt-1 text-sm text-stone-500">Les prix affichés correspondent à la durée sélectionnée.</p></div>
                        <div className="inline-flex max-w-full rounded-xl border border-stone-200 bg-white p-1 shadow-sm" aria-label="Durée de l’abonnement">
                            {([{ value: 'monthly', label: 'Mensuel' }, { value: 'quarterly', label: 'Trimestriel' }, { value: 'annual', label: 'Annuel' }] as const).map(option => <button key={option.value} type="button" aria-pressed={duration === option.value} onClick={() => setDuration(option.value)} className={`min-h-10 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition sm:px-4 sm:text-sm ${duration === option.value ? 'bg-stone-900 text-white' : 'text-stone-500 hover:bg-stone-50'}`}>{option.label}</button>)}
                        </div>
                    </div>
                    {duration !== 'monthly' && !saspayDirect && <p className="mb-4 rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs leading-relaxed text-stone-600">Pour les formules trimestrielles et annuelles, la souscription se fait auprès du support commercial.</p>}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-5">
                        {plans.map(plan => {
                            const isCurrent = hasActivePlan && currentTierPlan?.tier === plan.tier;
                            const price = duration === 'monthly' ? plan.priceMonthly : duration === 'quarterly' ? plan.priceQuarterly : plan.priceAnnual;
                            const saving = duration === 'quarterly' ? savings[plan.tier]?.quarterly : savings[plan.tier]?.annual;
                            const iconData = planIcons[plan.tier];
                            return <article key={plan.tier} className={`flex min-w-0 flex-col rounded-2xl border bg-white p-4 shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:p-6 ${isCurrent ? 'border-[#d4d4d4] ring-1 ring-[#2e3236]' : 'border-stone-200/80'}`}>
                                <div className="flex items-start justify-between gap-3"><span className={`flex h-11 w-11 items-center justify-center rounded-xl ${iconData.bgClass} ${iconData.colorClass}`}><iconData.Icon size={20} /></span>{isCurrent && <span className="site-badge rounded-full bg-[#f5f5f5] text-[11px] font-semibold text-[#2e3236]">Formule actuelle</span>}</div>
                                <h3 className="mt-3 text-base sm:mt-5 sm:text-lg font-semibold text-stone-900">{plan.name}</h3><p className="mt-1 sm:min-h-10 text-xs sm:text-sm leading-relaxed text-stone-500">{plan.description}</p>
                                <div className="mt-5"><p className="flex flex-wrap items-baseline gap-x-1"><span className="text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">{price > 0 ? formatCurrency(price) : 'Gratuit'}</span>{price > 0 && <span className="text-sm text-stone-500">/ {duration === 'monthly' ? 'mois' : duration === 'quarterly' ? '3 mois' : 'an'}</span>}</p>{duration !== 'monthly' && !!saving && saving > 0 && <p className="mt-1.5 text-xs font-semibold text-emerald-700">Économisez {formatCurrency(saving)} par rapport au mensuel</p>}</div>
                                <button type="button" onClick={() => handleSubscribe(plan)} disabled={isCurrent || loading !== null || isSeller} className={`mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${isCurrent || isSeller ? 'bg-stone-100 text-stone-500' : plan.tier === 'PRO' ? 'bg-[#2e3236] text-white hover:bg-[#454b52]' : 'border border-stone-200 bg-white text-stone-800 hover:border-[#d4d4d4] hover:text-[#2e3236]'}`}>{loading === plan.tier && <span className="h-4 w-4 animate-spin spinner-always rounded-full border-2 border-current border-t-transparent" />}{getButtonText(plan)}</button>
                                <div className="mt-4 border-t border-stone-100 pt-4 sm:mt-6 sm:pt-5"><p className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-400">Inclus dans la formule</p><ul className="space-y-2.5 text-sm text-stone-700"><li className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span><strong>{plan.features.maxStores === 999 ? 'Illimité' : plan.features.maxStores}</strong> boutique{plan.features.maxStores > 1 ? 's' : ''}</span></li><li className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-600" /><span><strong>{plan.features.maxProducts === 999999 ? 'Illimité' : plan.features.maxProducts}</strong> produit{plan.features.maxProducts > 1 ? 's' : ''}</span></li>{PLAN_FEATURES.map(feature => { const unlocked = !feature.locked || isStorefrontTier(plan.tier); return <li key={feature.label} className={`flex items-start gap-2 text-[13px] leading-5 ${unlocked ? 'text-stone-600' : 'text-stone-400'}`}>{unlocked ? <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <Lock size={15} className="mt-0.5 shrink-0 text-stone-300" />}<span>{feature.label}{!unlocked && <span className="ml-1 text-xs">(Pro et Entreprise)</span>}</span></li>; })}</ul></div>
                            </article>;
                        })}
                    </div>
                </section>
            </div>
        </div>
    );
};
