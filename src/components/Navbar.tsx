'use client';

import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Clock, ExternalLink, Globe, HelpCircle, LogOut, Monitor, Plus, Store, Trash2, UserRound } from 'lucide-react';
import Loader from '@/components/Loader';
import { ViewType, StoreData, SubscriptionPlan, UserSubscription, StaffRole } from '@/types';
import { getDaysRemaining } from '@/utils';
import { useOnboarding } from './Onboarding/OnboardingContext';
import { useRouter } from 'next/navigation';

interface NavbarProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  stores?: StoreData[];
  currentStore?: StoreData;
  currentPlan?: SubscriptionPlan;
  onStoreChange?: (storeId: string) => void;
  onDeleteStore?: (id: string) => void;
  onLogout?: () => void;
  userEmail?: string;
  userAvatarUrl?: string | null;
  userSubscription?: UserSubscription;
  isOnline?: boolean;
  userRole?: StaffRole;
  /** Verticale de la boutique courante : vocabulaire Services. */
  businessType?: string;
}

const Navbar: React.FC<NavbarProps> = ({ currentView, onViewChange, stores = [], currentStore, currentPlan, onStoreChange, onDeleteStore, onLogout, userEmail, userAvatarUrl, userSubscription, isOnline = true, userRole, businessType }) => {
  const router = useRouter();
  const { startTour } = useOnboarding();
  const isSeller = userRole === 'SELLER';
  const [openMenu, setOpenMenu] = useState<'store' | 'profile' | null>(null);
  const storeMenuRef = React.useRef<HTMLDivElement>(null);
  const [pendingStoreId, setPendingStoreId] = useState<string | null>(null);
  const isSwitching = pendingStoreId !== null && pendingStoreId !== currentStore?.id;
  const isService = businessType === 'service';
  const storeName = currentStore?.settings?.name || currentStore?.name || (isService ? 'Mon espace' : 'Ma boutique');
  const activeLabel = isService ? 'Prestataire actif' : 'Boutique active';
  const viewLabel = isService ? 'Ma vitrine' : 'Voir la boutique';
  const viewAria = isService ? 'Voir mes prestations' : 'Voir ma boutique';
  const canSwitch = !!currentStore && !!onStoreChange && stores.length > 0 && !(isSeller && stores.length === 1);
  const hasNoPlan = !userSubscription || userSubscription.status === 'NONE' || !userSubscription.tier || userSubscription.tier === 'NONE' || userSubscription.tier === 'UNKNOWN';
  const endDate = userSubscription?.endDate ? new Date(userSubscription.endDate) : null;
  const validEndDate = endDate && !Number.isNaN(endDate.getTime()) ? endDate : null;
  const daysLeft = validEndDate ? getDaysRemaining(userSubscription!.endDate) : null;
  const expired = daysLeft === 0;
  const planText = hasNoPlan ? 'S’abonner' : expired ? 'Expiré' : daysLeft !== null ? `${daysLeft} j restants` : currentPlan?.name || 'Abonnement';

  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenMenu(null); };
    const onOutside = (event: PointerEvent) => { if (openMenu === 'store' && !storeMenuRef.current?.contains(event.target as Node)) setOpenMenu(null); };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onOutside);
    return () => { window.removeEventListener('keydown', onKeyDown); document.removeEventListener('pointerdown', onOutside); };
  }, [openMenu]);

  const openStore = () => {
    const target = currentStore?.slug || currentStore?.id;
    if (!target) return;
    // Une boutique Services s'ouvre directement sur ses prestations.
    const path = isService ? `/store/${encodeURIComponent(target)}/services` : `/store/${encodeURIComponent(target)}`;
    window.open(path, '_blank', 'noopener,noreferrer');
  };

  const avatar = (size: string) => <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-orange-100 text-sm font-extrabold text-orange-700`}>{userAvatarUrl ? <img src={userAvatarUrl} alt="" className="h-full w-full object-cover" /> : (userEmail?.trim().charAt(0).toUpperCase() || <UserRound size={18} />)}</span>;

  return (
    <nav aria-label="Barre supérieure" className={`relative z-[100] flex shrink-0 items-center justify-between gap-2 border-b border-stone-200/80 bg-white px-3 sm:px-5 lg:h-[72px] lg:px-8 ${currentView === 'pos' ? 'h-16' : 'min-h-16 py-1 sm:h-16 sm:py-0'}`}>
      {openMenu && <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} aria-hidden="true" />}
      <div ref={storeMenuRef} id="tour-navbar-store" className="relative z-50 min-w-0">
        {canSwitch ? <button type="button" onClick={() => setOpenMenu(openMenu === 'store' ? null : 'store')} aria-expanded={openMenu === 'store'} aria-controls="navbar-stores" className="flex min-h-11 max-w-full items-center gap-2 rounded-xl px-1.5 text-left transition hover:bg-stone-50 sm:gap-3 sm:px-2">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><Store size={19} /></span><span className="min-w-0"><span className="hidden text-[10px] font-bold uppercase tracking-wider text-stone-400 sm:block">{activeLabel}</span><span className={`block text-sm font-bold leading-tight text-stone-900 sm:max-w-[210px] sm:truncate ${currentView === 'pos' ? 'max-w-[100px] truncate' : 'max-w-[45vw] break-words'}`}>{storeName}</span></span>{isSwitching ? <Loader size="sm" /> : <ChevronDown size={16} className={`shrink-0 text-stone-400 transition ${openMenu === 'store' ? 'rotate-180' : ''}`} />}
        </button> : <div className="flex min-h-11 items-center gap-2"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><Store size={19} /></span><span className="min-w-0"><span className="hidden text-[10px] font-bold uppercase tracking-wider text-stone-400 sm:block">{activeLabel}</span><span className={`block text-sm font-bold leading-tight text-stone-900 sm:max-w-[210px] sm:truncate ${currentView === 'pos' ? 'max-w-[100px] truncate' : 'max-w-[45vw] break-words'}`}>{storeName}</span></span></div>}
        {openMenu === 'store' && <div id="navbar-stores" className="absolute left-0 top-[calc(100%+10px)] w-[min(320px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-stone-200 bg-white p-2 shadow-[0_18px_50px_rgba(28,25,23,0.15)]">
          <div className="px-3 pb-2 pt-3"><p className="text-sm font-bold text-stone-900">{isService ? 'Vos espaces' : 'Vos boutiques'}</p><p className="mt-0.5 text-xs text-stone-500">{stores.length} {isService ? 'espace' : 'boutique'}{stores.length > 1 ? 's' : ''}{currentPlan?.features?.maxStores ? ` · ${currentPlan.features.maxStores} maximum` : ''}</p></div>
          <div className="max-h-[min(40vh,320px)] space-y-1 overflow-y-auto">{stores.map(store => <div key={store.id} className="flex items-center gap-1"><button type="button" onClick={() => { if (store.id !== currentStore?.id) { setPendingStoreId(store.id); onStoreChange?.(store.id); } setOpenMenu(null); }} className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-3 text-left ${currentStore?.id === store.id ? 'bg-orange-50 text-orange-700' : 'text-stone-700 hover:bg-stone-50'}`}><Store size={17} className="shrink-0" /><span className="min-w-0 flex-1 break-words text-sm font-semibold sm:truncate">{store.settings?.name || store.name || 'Boutique'}</span>{currentStore?.id === store.id && <Check size={16} className="shrink-0" />}</button>{stores.length > 1 && !isSeller && onDeleteStore && <button type="button" onClick={() => { setOpenMenu(null); onDeleteStore(store.id); }} aria-label={`Supprimer ${store.settings?.name || store.name || 'la boutique'}`} className="rounded-lg p-2.5 text-stone-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button>}</div>)}</div>
          {stores.length < (currentPlan?.features?.maxStores || 0) && !isSeller && <div className="mt-2 border-t border-stone-100 pt-2"><button type="button" onClick={() => { setOpenMenu(null); router.push('/new-store'); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-bold text-white hover:bg-orange-700"><Plus size={17} /> Nouvelle boutique</button></div>}
        </div>}
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <button type="button" onClick={openStore} disabled={!currentStore?.slug && !currentStore?.id} aria-label={viewAria} title={viewAria} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-2.5 text-stone-500 transition hover:bg-stone-50 hover:text-orange-600 disabled:opacity-40 sm:px-3"><Globe size={19} /><span className="hidden text-sm font-semibold lg:inline">{viewLabel}</span><ExternalLink size={13} className="hidden lg:block" /></button>
        <button type="button" onClick={startTour} aria-label="Visite guidée" title="Visite guidée" className="hidden h-10 w-10 items-center justify-center rounded-xl text-stone-500 transition hover:bg-stone-50 hover:text-orange-600 sm:flex"><HelpCircle size={19} /></button>
        {!isSeller && userSubscription && <button type="button" onClick={() => onViewChange('subscription')} title="Gérer l’abonnement" className={`hidden min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition sm:inline-flex ${hasNoPlan ? 'border-orange-100 bg-orange-50 text-orange-700' : expired ? 'border-red-100 bg-red-50 text-red-700' : daysLeft !== null && daysLeft <= 7 ? 'border-amber-100 bg-amber-50 text-amber-700' : 'border-stone-200 bg-stone-50 text-stone-600'}`}><Clock size={15} />{planText}</button>}
        <div className="relative z-50"><button type="button" aria-label="Menu du compte" aria-expanded={openMenu === 'profile'} aria-controls="navbar-profile" onClick={() => setOpenMenu(openMenu === 'profile' ? null : 'profile')} className="flex min-h-11 items-center gap-2 rounded-xl p-1 hover:bg-stone-50">{avatar('h-10 w-10')}<ChevronDown size={14} className={`hidden text-stone-400 transition sm:block ${openMenu === 'profile' ? 'rotate-180' : ''}`} /></button>
          {openMenu === 'profile' && <div id="navbar-profile" className="absolute right-0 top-[calc(100%+10px)] w-[min(300px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_18px_50px_rgba(28,25,23,0.15)]"><div className="flex items-center gap-3 border-b border-stone-100 p-4">{avatar('h-11 w-11')}<div className="min-w-0"><p className="truncate text-sm font-bold text-stone-900">{userEmail?.split('@')[0] || 'Mon compte'}</p><p className="truncate text-xs text-stone-500">{userEmail}</p><p className={`mt-1 flex items-center gap-1.5 text-[11px] font-semibold ${isOnline ? 'text-emerald-600' : 'text-red-600'}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{isOnline ? 'En ligne' : 'Hors ligne'}</p></div></div><div className="space-y-1 p-2"><button type="button" onClick={() => { setOpenMenu(null); onViewChange('dashboard'); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"><Monitor size={17} className="text-stone-400" /> Tableau de bord</button>{!isSeller && <><button type="button" onClick={() => { setOpenMenu(null); router.push('/settings?tab=user'); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"><UserRound size={17} className="text-stone-400" /> Mon profil</button><button type="button" onClick={() => { setOpenMenu(null); onViewChange('subscription'); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"><Clock size={17} className="text-stone-400" /> <span className="flex-1">Abonnement</span><span className="text-xs font-medium text-stone-400">{planText}</span></button></>}<button type="button" onClick={() => { setOpenMenu(null); startTour(); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50 sm:hidden"><HelpCircle size={17} className="text-stone-400" /> Visite guidée</button><div className="my-1 border-t border-stone-100" /><button type="button" onClick={() => { setOpenMenu(null); onLogout?.(); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-bold text-red-600 hover:bg-red-50"><LogOut size={17} /> Déconnexion</button></div></div>}
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
