'use client';
import React from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import dynamic from 'next/dynamic';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import BottomNav from './BottomNav';
import Toast from './Toast';
import Loader from './Loader';
import { Lock, ArrowRight, Clock, Ban, Mail, FileText, Save, CheckCircle2 } from 'lucide-react';
import { updateStoreSettingsAction } from '@/app/actions/settings';
import { ViewType, StaffRole, StoreData, SubscriptionPlan, UserSubscription, ToastNotification } from '@/types';

// Ces deux champs n'apparaissent que dans l'onboarding (étapes 2 et 3) ;
// les charger à la demande évite d'embarquer leurs listes de pays dans le
// bundle partagé par toutes les pages vendeur.
const PhoneInput = dynamic(() => import('@/components/PhoneInput').then((m) => m.PhoneInput), { ssr: false });
const CountrySelect = dynamic(() => import('@/components/CountrySelect').then((m) => m.CountrySelect), { ssr: false });

interface MainLayoutProps {
  children: React.ReactNode;
  currentUserRole: StaffRole;
  currentView: ViewType;
  isSubscriptionValid: boolean;
  onViewChange: (view: ViewType) => void;
  /** Chemin courant (les écrans Services sont imbriqués sous `/services`). */
  currentPath?: string;
  /** Navigation par URL (sections Services). */
  onNavigate?: (href: string) => void;
  onLogout: () => Promise<void>;
  stores: StoreData[];
  currentStore: StoreData;
  currentPlan: SubscriptionPlan;
  onStoreChange: (id: string) => void;
  onDeleteStore: (id: string) => Promise<void>;
  userEmail?: string;
  userAvatarUrl?: string | null;
  userSubscription: UserSubscription;
  isOnline: boolean;
  toastNotifications: ToastNotification[];
  removeToast: (id: string) => void;
  isSaving: boolean;
  /** Vrai pendant une navigation entre vues (voir `useTransition`). */
  isNavigating?: boolean;
}

const MainLayout: React.FC<MainLayoutProps> = ({
  children,
  currentUserRole,
  currentView,
  isSubscriptionValid,
  onViewChange,
  currentPath,
  onNavigate,
  onLogout,
  stores,
  currentStore,
  currentPlan,
  onStoreChange,
  onDeleteStore,
  userEmail,
  userAvatarUrl,
  userSubscription,
  isOnline,
  toastNotifications,
  removeToast,
  isSaving,
  isNavigating = false
}) => {
  const router = useRouter();
  
  // State for the verification form
  const [formData, setFormData] = React.useState({
    email: '',
    phone: '',
    address: '',
    description: ''
  });
  const [isSavingForm, setIsSavingForm] = React.useState(false);
  const [activeStep, setActiveStep] = React.useState(1);

  React.useEffect(() => {
    setActiveStep(1);
    if (currentStore && currentStore.status === 'PENDING') {
      setFormData({
        email: currentStore.settings?.email || '',
        phone: currentStore.settings?.phone || '',
        address: currentStore.settings?.address || '',
        description: currentStore.settings?.description || ''
      });
    }
  }, [currentStore]);

  const handleUpdateStoreInfo = async () => {
    if (!currentStore) return;
    setIsSavingForm(true);
    try {
      const result = await updateStoreSettingsAction(currentStore.id, {
        ...currentStore.settings,
        email: formData.email,
        phone: formData.phone,
        address: formData.address,
        description: formData.description
      });
      if (result.success) {
        router.refresh();
      }
    } catch (err) {
      console.error('Failed to update store info:', err);
    } finally {
      setIsSavingForm(false);
    }
  };

  // Redirect SELLER away from restricted views
  if (currentUserRole === 'SELLER' && ['settings'].includes(currentView)) {
    router.replace('/dashboard');
    return null;
  }

  if (currentView !== 'subscription' && !isSubscriptionValid) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 text-center min-h-screen">
        <div className="bg-white p-10 rounded-3xl shadow-xl max-w-md w-full border border-slate-100 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-red-500 to-brand"></div>
          <div className="w-20 h-20 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6 shadow-inner">
            <Lock size={36} />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-3 tracking-tight">Abonnement Requis</h2>
          <p className="text-slate-500 mb-8 font-normal">Un abonnement est désormais <span className="text-red-500 font-semibold">obligatoire</span> pour {currentStore?.business_type === 'service' ? 'publier vos prestations et recevoir des demandes' : 'utiliser le Point de Vente et gérer votre commerce'}. Veuillez choisir une formule pour activer votre compte.</p>
          <button
            onClick={() => { window.location.href = '/subscription'; }}
            className="w-full bg-brand hover:bg-[#d55a20] text-white font-bold py-4 px-6 rounded-xl transition-all shadow-lg shadow-orange-200 active:scale-[0.98] flex items-center justify-center gap-2"
          >
            Voir les offres <ArrowRight size={20} />
          </button>
        </div>
      </div>
    );
  }

  const isInfoComplete = !!(
    currentStore?.settings?.email && 
    currentStore?.settings?.phone && 
    currentStore?.settings?.address && 
    (currentStore?.description || currentStore?.settings?.description)
  );

  // Verification Blocking Screen
  if (currentStore && (currentStore.status === 'PENDING' || currentStore.status === 'REJECTED') && currentView !== 'settings' && currentView !== 'admin' && currentView !== 'subscription') {
      const isRejected = currentStore.status === 'REJECTED';
      return (
         <div className="flex-1 flex flex-col items-center justify-start pt-[10vh] px-4 bg-[#fcfdfe] text-left min-h-screen overflow-y-auto selection:bg-orange-100 selection:text-brand relative">
             {/* Fond : trame de points discrète, sans halos décoratifs. */}
             <div className="fixed inset-0 pointer-events-none overflow-hidden">
                <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(#f56b2a 0.5px, transparent 0.5px)', backgroundSize: '24px 24px' }}></div>
             </div>

             <div className="max-w-md w-full relative z-10 animate-in fade-in slide-in-from-bottom-4 duration-700 bg-white p-8 md:p-10 rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.04)] border border-slate-100">
                 {/* Identity & Status */}
                 <div className="flex items-center gap-4 mb-10">
                    <div className={`w-12 h-12 flex items-center justify-center rounded-xl border ${isRejected ? 'bg-red-50 border-red-100 text-red-500' : 'bg-orange-50 border-orange-100 text-brand'}`}>
                        {isRejected ? <Ban size={20} strokeWidth={2.5} /> : <Clock size={20} strokeWidth={2.5} />}
                    </div>
                    <div>
                        <h1 className="text-xl font-semibold text-slate-900 tracking-tight leading-none mb-2">
                            {isRejected ? 'Boutique Refusée' : 'Vérification de compte'}
                        </h1>
                        <div className="flex items-center gap-2">
                            <div className={`w-1.5 h-1.5 rounded-full ${isRejected ? 'bg-red-500' : 'bg-brand animate-pulse'}`} />
                            <span className="text-[10px] font-semibold text-brand uppercase tracking-widest">
                                Statut : {isRejected ? 'Refusée' : 'En examen'}
                            </span>
                        </div>
                    </div>
                 </div>

                 {/* Message */}
                 <div className="mb-12">
                    <p className="text-[13px] text-slate-500 font-normal leading-relaxed">
                        {isRejected ? (
                            <>Votre boutique <span className="text-slate-900 font-semibold">&quot;{currentStore.name || 'Sans nom'}&quot;</span> n&apos;a pas pu être activée après examen de nos services de sécurité.</>
                        ) : (
                            <>Bienvenue, <span className="text-slate-900 font-semibold">&quot;{currentStore.name || 'Sans nom'}&quot;</span>. Votre boutique est en cours de validation. Pour accélérer le processus, veuillez compléter les informations ci-dessous.</>
                        )}
                    </p>
                 </div>

                 {!isRejected && !isInfoComplete && (
                    <div className="space-y-6 animate-in fade-in duration-700">
                        {/* Step Indicator */}
                        <div className="flex items-center gap-1.5 mb-8">
                            {[1, 2, 3, 4].map((step) => (
                                <div 
                                    key={step} 
                                    className={`h-1 flex-1 rounded-full transition-all duration-500 ${step <= activeStep ? 'bg-brand' : 'bg-slate-100'}`} 
                                />
                            ))}
                        </div>

                        {activeStep === 1 && (
                            <div className="space-y-4 animate-in slide-in-from-right-4 duration-500">
                                <label className="text-[11px] font-semibold text-slate-900 flex items-center gap-2">Email professionnel</label>
                                <div className="relative group">
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-brand transition-colors"><Mail size={14} /></div>
                                    <input 
                                        type="email"
                                        className="w-full h-12 pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-normal focus:ring-2 focus:ring-brand/10 focus:border-brand outline-none transition-all"
                                        placeholder="contact@boutique.com"
                                        value={formData.email}
                                        onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                                    />
                                </div>
                            </div>
                        )}

                        {activeStep === 2 && (
                            <div className="space-y-4 animate-in slide-in-from-right-4 duration-500">
                                <label className="text-[11px] font-semibold text-slate-900 flex items-center gap-2">Numéro WhatsApp</label>
                                <PhoneInput
                                    value={formData.phone}
                                    onChange={(val) => setFormData(prev => ({ ...prev, phone: val }))}
                                />
                            </div>
                        )}

                        {activeStep === 3 && (
                            <div className="space-y-4 animate-in slide-in-from-right-4 duration-500">
                                <label className="text-[11px] font-semibold text-slate-900 flex items-center gap-2">Pays de résidence</label>
                                <CountrySelect
                                    value={formData.address}
                                    onChange={(name) => setFormData(prev => ({ ...prev, address: name }))}
                                />
                            </div>
                        )}

                        {activeStep === 4 && (
                            <div className="space-y-4 animate-in slide-in-from-right-4 duration-500">
                                <label className="text-[11px] font-semibold text-slate-900 flex items-center gap-2">Description courte</label>
                                <div className="relative group">
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-brand transition-colors"><FileText size={14} /></div>
                                    <input 
                                        type="text"
                                        className="w-full h-12 pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm font-normal focus:ring-2 focus:ring-brand/10 focus:border-brand outline-none transition-all"
                                        placeholder="Votre activité..."
                                        value={formData.description}
                                        onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                                    />
                                </div>
                            </div>
                        )}

                        <div className="flex gap-3 pt-4">
                            {activeStep > 1 && (
                                <button 
                                    onClick={() => setActiveStep(prev => prev - 1)}
                                    className="px-6 h-12 rounded-xl font-semibold text-[13px] border border-slate-200 text-slate-400 hover:bg-slate-50 transition-all"
                                >
                                    Retour
                                </button>
                            )}
                            {activeStep < 4 ? (
                                <button 
                                    onClick={() => setActiveStep(prev => prev + 1)}
                                    className="flex-1 h-12 rounded-xl font-semibold text-[13px] bg-slate-900 text-white hover:bg-slate-800 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                                >
                                    Suivant <ArrowRight size={16} />
                                </button>
                            ) : (
                                <button 
                                    onClick={async () => {
                                        await handleUpdateStoreInfo();
                                        // router.refresh() already updates the data; no need to reload.
                                    }}
                                    disabled={isSavingForm}
                                    className={`flex-1 h-12 rounded-xl font-semibold text-[13px] transition-all flex items-center justify-center gap-2 ${isSavingForm ? 'bg-brand/50' : 'bg-brand text-white hover:bg-[#d55a20] shadow-lg shadow-orange-100'}`}
                                >
                                    {isSavingForm ? <Loader size="sm" /> : <Save size={16} />}
                                    Finaliser
                                </button>
                            )}
                        </div>
                    </div>
                 )}

                 {isInfoComplete && !isRejected && (
                     <div className="bg-orange-50/30 rounded-xl p-8 border border-orange-100 text-left space-y-4 animate-in zoom-in-95 duration-500">
                         <div className="flex items-center gap-3">
                             <CheckCircle2 size={18} className="text-brand" strokeWidth={2.5} />
                             <h3 className="text-sm font-semibold text-brand">Dossier finalisé</h3>
                         </div>
                         <p className="text-brand/80 text-[13px] font-normal leading-relaxed italic">
                            Informations bien reçues. Votre boutique apparaîtra sur la marketplace dès sa validation par un modérateur.
                         </p>
                         
                         <div className="pt-4 border-t border-orange-100 mt-4">
                            <button 
                                onClick={() => { onViewChange('settings'); }} 
                                className="w-full h-11 rounded-lg font-semibold text-[11px] uppercase tracking-widest bg-brand text-white hover:bg-[#d55a20] shadow-lg shadow-orange-100 transition-all flex items-center justify-center gap-2 group"
                            >
                                Paramètres complets <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                            </button>
                         </div>
                     </div>
                 )}

                 {/* Footer Info */}
                 {!isRejected && (
                    <div className="pt-8 mt-12 border-t border-slate-100 flex flex-col gap-4">
                        <div className="flex items-center gap-2">
                            <div className="w-1.5 h-1.5 bg-amber-500 rounded-full" />
                            <p className="text-xs font-medium text-slate-500 leading-none">
                                Demande transmise, en attente de validation
                            </p>
                        </div>
                    </div>
                 )}
             </div>
         </div>
      );
  }

  return (
    <div className="flex h-dvh bg-gray-50 overflow-hidden relative">
      <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-3 pointer-events-none items-end max-w-[90vw]">
        {toastNotifications.map(notif => (
          <Toast key={notif.id} notification={notif} onRemove={removeToast} />
        ))}
      </div>

      <Sidebar
        currentView={currentView}
        onViewChange={onViewChange}
        onLogout={onLogout}
        userRole={currentUserRole}
        businessType={currentStore?.business_type}
        currentPath={currentPath}
        onNavigate={onNavigate}
      />

      <div className="flex flex-col flex-grow relative w-full min-w-0">
        {currentView !== 'admin' && (
          <Navbar
            currentView={currentView}
            onViewChange={onViewChange}
            stores={stores}
            currentStore={currentStore}
            currentPlan={currentPlan}
            onStoreChange={onStoreChange}
            onDeleteStore={onDeleteStore}
            userEmail={userEmail}
            userAvatarUrl={userAvatarUrl}
            userSubscription={userSubscription}
            isOnline={isOnline}
            userRole={currentUserRole}
            businessType={currentStore?.business_type}
            onLogout={onLogout}
          />
        )}
        <main className="flex-grow flex flex-col bg-white pb-20 md:pb-0 relative overflow-hidden">
          {/*
            Pas de `key` ici. Elle contenait `${currentView}-${currentStore?.id}`,
            ce qui démontait TOUT le sous-arbre à chaque changement de vue : pour
            la même page, React recréait les composants et perdait l'état local
            (recherche, filtres, brouillon). Le changement de boutique, lui, doit
            toujours remonter la vue — c'est le seul cas où le remontage est
            voulu, et il reste porté par la clé de la vue elle-même.
          */}
          <div
            key={currentStore?.id}
            className="flex-1 flex flex-col animate-in fade-in slide-in-from-bottom-2 duration-300 overflow-y-auto"
          >
            {children}
          </div>
        </main>
      </div>

      {/*
        Indicateur de navigation : une barre fine en haut de l'écran, sans
        bloquer l'interface. Le contenu précédent reste visible pendant le
        rendu de la nouvelle vue — c'est ce qui distingue cette attente d'un
        écran vide.
      */}
      {isNavigating && (
        <div className="fixed top-0 left-0 right-0 z-[9998] h-0.5 bg-brand/20 overflow-hidden" role="status" aria-label="Chargement de la vue">
          <div className="nav-progress-bar h-full w-1/3 bg-brand" />
        </div>
      )}

      <BottomNav
        currentView={currentView}
        onViewChange={onViewChange}
        userRole={currentUserRole}
        businessType={currentStore?.business_type}
        currentPath={currentPath}
        onNavigate={onNavigate}
      />
      {isSaving && (
        <div className="fixed inset-0 z-[9999] bg-slate-900/20 backdrop-blur-[1px] flex items-center justify-center animate-in fade-in duration-200">
          <div className="bg-white p-6 rounded-3xl shadow-2xl flex flex-col items-center gap-4">
            <Loader size="lg" />
            <p className="text-sm font-bold text-slate-800 uppercase tracking-widest">Enregistrement...</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default MainLayout;

