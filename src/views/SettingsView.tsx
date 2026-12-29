'use client';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import StoreAppearanceEditor from '@/components/settings/StoreAppearanceEditor';
import { useRouter } from '@/components/RouterPolyfill';
import { useSearchParams } from 'next/navigation';
import { updateStoreSettingsAction, createStoreAction, saveCouponAction, deleteCouponAction, toggleCouponAction, addStaffAction, deleteStaffAction, updateProfileAction } from '@/app/actions/settings';
import { COVER_HINT, inspectCoverFile } from '@/lib/cover-image';
import { optimizeImage, fileToBase64 } from '@/utils/image-optimization';
import Image from "next/image";
import { PhoneInput } from '@/components/PhoneInput';
import { CountrySelect } from '@/components/CountrySelect';
import { Store, User, ShieldCheck, Building, Mail, Save, ChevronRight, Users, Trash2, Plus, CheckSquare, Square, X, Camera, Tag, Loader2, FileText, Info, Zap, CreditCard, Palette, Truck, Megaphone } from 'lucide-react';
import { StorePaymentsSettings } from '@/components/settings/StorePaymentsSettings';
import { StoreDeliverySettings } from '@/components/settings/StoreDeliverySettings';
import MarketingPanel from '@/components/seller/MarketingPanel';
import { SOCIAL_NETWORKS, validateSocialLinks } from '@/lib/social-links';
import { SocialIcon } from '@/components/store/SocialIcon';

import { StoreSettings, Staff, StaffRole, StaffPermissions, NotificationType, StoreData, Coupon, Product } from '@/types';
import ConfirmationModal from '@/components/ConfirmationModal';

interface SettingsViewProps {
    /** Produits utilisés pour l'aperçu de l'onglet Apparence. */
    appearancePreviewProducts?: Product[];
    storeSettings: StoreSettings;
    staff: Staff[];
    coupons?: Coupon[];
    userRole: StaffRole;
    permissions: StaffPermissions;
    notify?: (message: string, type: NotificationType, title?: string) => void;
    stores: StoreData[];
    currentStoreId: string;
    currentUserId?: string;
    userName?: string;
    userEmail?: string;
    userAvatarUrl?: string | null;
    /** Verticale de la boutique (commerce ou restauration). */
}

// Sub-components for better performance (memoization)
interface SettingItemProps {
    icon: React.ReactElement<{ size?: number; className?: string }>;
    title: string;
    description: string;
    badge?: string;
    onClick?: () => void;
}

const SettingItem = React.memo<SettingItemProps>(({ icon, title, description, badge, onClick }) => (
    <div 
        onClick={onClick}
        className="flex items-center justify-between p-2.5 md:p-4 hover:bg-stone-50 transition-all cursor-pointer group rounded-xl md:rounded-2xl border border-transparent hover:border-stone-200"
    >
        <div className="flex items-center gap-3 md:gap-4 overflow-hidden">
            <div className="w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center text-gray-400 group-hover:text-brand transition-colors flex-shrink-0">
                {React.cloneElement(icon, { size: 16, className: 'md:size-5' })}
            </div>
            <div className="min-w-0">
                <h4 className="text-[11px] md:text-sm font-semibold text-gray-900 leading-tight truncate">{title}</h4>
                <p className="text-[10px] md:text-[10px] text-gray-400 md:text-gray-500 font-normal truncate">{description}</p>
            </div>
        </div>
        <div className="flex items-center gap-2 md:gap-3 flex-shrink-0">
            {badge && <span className="bg-[#ededed] text-brand text-[10px] md:text-[10px] font-semibold px-1.5 md:px-2 py-0.5 rounded-full">{badge}</span>}
            <ChevronRight size={14} className="text-gray-300 md:size-4 group-hover:text-brand" />
        </div>
    </div>
));
SettingItem.displayName = 'SettingItem';

interface SectionHeaderProps {
    title: string;
    icon: React.ReactElement<{ size?: number; className?: string }>;
}

const SectionHeader = React.memo<SectionHeaderProps>(({ title, icon }) => (
    <div className="mb-3 flex items-center gap-2 sm:mb-5 sm:gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-600 sm:h-10 sm:w-10 sm:rounded-xl">{React.cloneElement(icon, { size: 16, className: 'sm:size-[19px]' })}</div>
        <h3 className="text-sm font-semibold tracking-tight text-stone-900 sm:text-base">{title}</h3>
    </div>
));
SectionHeader.displayName = 'SectionHeader';

const SettingsView: React.FC<SettingsViewProps> = ({
    storeSettings,
    staff,
    coupons: initialCoupons = [],
      permissions,
    notify,
    stores,
    appearancePreviewProducts = [],
    currentStoreId,
    currentUserId,
    userName,
    userEmail
}) => {
    const router = useRouter();
    const searchParams = useSearchParams();
    
    const currentStoreData = stores.find(s => s.id === currentStoreId);

    const [localSettings, setLocalSettings] = useState<StoreSettings>(storeSettings ? {
        ...storeSettings,
        address: storeSettings.address ?? currentStoreData?.address ?? '',
        description: storeSettings.description ?? currentStoreData?.description ?? ''
    } : {
        name: '',
        email: '',
        phone: '',
        address: currentStoreData?.address || '',
        ninea: '',
        currency: 'XOF',
        language: 'fr',
        description: currentStoreData?.description || ''
    });

    const activeTab = useMemo(() => {
        const tab = searchParams.get('tab');
        const validTabs = ['store', 'appearance', 'user', 'staff', 'promos', 'marketing', 'payments', 'delivery', 'digital'];
        return (tab && validTabs.includes(tab) ? tab : 'store') as 'store' | 'appearance' | 'user' | 'staff' | 'promos' | 'marketing' | 'payments' | 'delivery' | 'digital';
    }, [searchParams]);

    const setActiveTab = useCallback((tab: string) => {
        const params = new URLSearchParams(window.location.search);
        params.set('tab', tab);
        router.push(`?${params.toString()}`);
    }, [router]);

    const [isSaving, setIsSaving] = useState(false);
    const [settingsError, setSettingsError] = useState('');
    const [saveFeedback, setSaveFeedback] = useState(false);
    const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
    const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);
    const [newStaffEmail, setNewStaffEmail] = useState('');
    const [profileName, setProfileName] = useState(userName || '');
    const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
    const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
    const [newStaffRole] = useState<StaffRole>('SELLER');
    const [selectedStoreId, setSelectedStoreId] = useState(currentStoreId);
    
    // Coupons state
    const [localCoupons, setLocalCoupons] = useState<Coupon[]>(initialCoupons);
    const [newCouponCode, setNewCouponCode] = useState('');
    const [newCouponDiscount, setNewCouponDiscount] = useState(10);
    const [loadingCoupons, setLoadingCoupons] = useState(false);
    
    useEffect(() => { setLocalCoupons(initialCoupons); }, [initialCoupons]);
    useEffect(() => { 
        if (storeSettings) {
            setLocalSettings(prev => ({ 
                ...prev, 
                ...storeSettings,
                address: storeSettings.address ?? prev.address ?? '',
                description: storeSettings.description ?? prev.description ?? ''
            })); 
        } 
    }, [storeSettings]);

    const handleAddCoupon = async () => {
        if (!newCouponCode.trim()) return;
        setLoadingCoupons(true);
        try {
            const result = await saveCouponAction({
                code: newCouponCode.trim().toUpperCase(),
                discountPct: newCouponDiscount,
                active: true
            }, currentStoreId);
            if (result.success) {
                if (notify) notify('Code promo créé avec succès', 'success');
                setNewCouponCode('');
                setNewCouponDiscount(10);
                router.refresh();
            } else {
                if (notify) notify(result.error || 'Erreur lors de la création', 'error');
            }
        } catch (err: unknown) {
            if (notify) notify(err instanceof Error ? err.message : 'Erreur', 'error');
        } finally {
            setLoadingCoupons(false);
        }
    };
    
    const handleDeleteCouponLocal = async (id: string) => {
        setLoadingCoupons(true);
        try {
            const result = await deleteCouponAction(id);
            if (result.success) {
                if (notify) notify('Code promo supprimé', 'info');
                router.refresh();
            } else { throw new Error(result.error); }
        } catch (err: unknown) {
            if (notify) notify(err instanceof Error ? err.message : 'Erreur', 'error');
        } finally {
            setLoadingCoupons(false);
        }
    };
    
    const handleToggleCoupon = async (id: string) => {
        // Optimistic update
        setLocalCoupons(prev => prev.map(c => c.id === id ? { ...c, active: !c.active } : c));
        
        const coupon = localCoupons.find(c => c.id === id);
        if (!coupon) return;

        const res = await toggleCouponAction(id, !coupon.active);
        if (!res.success) {
            if (notify) notify(res.error || "Erreur de mise à jour", "error");
            setLocalCoupons(initialCoupons);
        } else {
            router.refresh();
        }
    };

    const handleSave = async () => {
        setIsSaving(true);
        setSettingsError('');
        try {
            const socialValidation = validateSocialLinks(localSettings.socialLinks);
            if (socialValidation.error) throw new Error(socialValidation.error);
            let result;
            if (currentStoreId) {
                result = await updateStoreSettingsAction(currentStoreId, localSettings);
            } else {
                if (!currentUserId) throw new Error("ID utilisateur manquant");
                result = await createStoreAction(localSettings, currentUserId);
                if (result.success && result.store) {
                    router.refresh();
                    return;
                }
            }

            if (result.success) {
                setSaveFeedback(true);
                setTimeout(() => setSaveFeedback(false), 2500);
                if (notify) notify("Réglages enregistrés !", "success");
                router.refresh();
            } else {
                throw new Error(result.error);
            }
        } catch (err: unknown) {
            console.error(err);
            const message = err instanceof Error ? err.message : "Erreur lors de la sauvegarde";
            setSettingsError(message);
            if (notify) notify(message, "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleSubmitStaff = async (e: React.FormEvent) => {
        e.preventDefault();
        
        if (!newStaffEmail) {
            if (notify) notify("L'email de l'employé est requis", 'error');
            return;
        }
        
        setIsSubmittingStaff(true);
        try {
            const result = await addStaffAction({
                email: newStaffEmail,
                role: newStaffRole
            }, selectedStoreId);
            
            if (result.success) {
                if (notify) notify("Employé ajouté avec succès", 'success');
                setIsStaffModalOpen(false);
                setNewStaffEmail('');
                router.refresh();
            } else {
                if (notify) notify(result.error || "Erreur lors de l'ajout", 'error');
            }
        } catch (err) {
            console.error(err);
        } finally {
            setIsSubmittingStaff(false);
        }
    };

    const handleUpdateProfileLocal = async () => {
        if (!currentUserId) return;
        setIsUpdatingProfile(true);
        try {
            const result = await updateProfileAction(currentUserId, {
                fullName: profileName,
                avatarUrl: profilePhoto || undefined
            });
            if (result.success) {
                if (notify) notify('Profil mis à jour !', 'success');
                router.refresh();
            } else {
                throw new Error(result.error);
            }
        } catch (err: unknown) {
            if (notify) notify(err instanceof Error ? err.message : 'Erreur', 'error');
        } finally {
            setIsUpdatingProfile(false);
        }
    };

    const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const optimizedFile = await optimizeImage(file);
                const base64 = await fileToBase64(optimizedFile);
                setProfilePhoto(base64);
            } catch {
                if (notify) notify("Erreur lors de l'optimisation de l'image", "error");
            }
        }
    };

    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // Le champ est remis à zéro : sans cela, re-choisir le même fichier
        // après un refus ne déclenchait aucun événement.
        e.target.value = '';
        if (!file) return;
        // Dimensions vérifiées AVANT l'envoi : une image hors format ne part
        // jamais sur R2 et le vendeur sait immédiatement quoi corriger.
        const verdict = await inspectCoverFile(file);
        if (!verdict.ok) {
            if (notify) notify(verdict.message, 'error');
            return;
        }
        try {
            /*
             * Une couverture occupe toute la largeur de la vitrine : 2 400 px de
             * côté maximum et une qualité élevée. Le plafond précédent (1 600 px,
             * qualité 0,92) donnait une image molle sur ordinateur.
             *
             * Le fichier part sur R2 (`/api/seller/image`) : la couverture est
             * alors une URL, mise en cache par le CDN, au lieu de plusieurs
             * mégaoctets de base64 dans les réglages de la boutique — base64 qui
             * allongeait le HTML de la vitrine et retardait l'affichage.
             */
            const optimizedFile = await optimizeImage(file, {
                maxWidthOrHeight: 2400,
                initialQuality: 0.95,
                maxSizeMB: 2,
            });
            const form = new FormData();
            form.append('file', optimizedFile);
            const response = await fetch('/api/seller/image', { method: 'POST', body: form });
            const payload = (await response.json().catch(() => null)) as
                | { success?: boolean; url?: string; error?: string }
                | null;
            if (payload?.success && payload.url) {
                setLocalSettings(prev => ({ ...prev, coverImage: payload.url }));
                return;
            }
            // Repli : stockage dans les réglages, pour ne jamais bloquer le
            // vendeur si le dépôt est indisponible.
            const base64 = await fileToBase64(optimizedFile);
            setLocalSettings(prev => ({ ...prev, coverImage: base64 }));
            if (notify && payload?.error) notify(payload.error, "error");
        } catch {
            if (notify) notify("Erreur lors de l'optimisation de l'image", "error");
        }
    };

    const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const optimizedFile = await optimizeImage(file);
                const base64 = await fileToBase64(optimizedFile);
                setLocalSettings(prev => ({ ...prev, logo: base64 }));
            } catch {
                if (notify) notify("Erreur lors de l'optimisation de l'image", "error");
            }
        }
    };

    const [staffToDelete, setStaffToDelete] = useState<{ id: string; name: string } | null>(null);
    const [isDeletingStaff, setIsDeletingStaff] = useState(false);

    const handleDeleteStaffLocal = (id: string, name?: string) => {
        setStaffToDelete({ id, name: name || "ce membre de l'équipe" });
    };

    const confirmDeleteStaff = async () => {
        if (!staffToDelete || isDeletingStaff) return;
        setIsDeletingStaff(true);
        try {
            const result = await deleteStaffAction(staffToDelete.id);
            if (result.success) {
                if (notify) notify("Membre supprimé", 'info');
                router.refresh();
            } else { throw new Error(result.error); }
        } catch (err: unknown) {
            if (notify) notify(err instanceof Error ? err.message : 'Erreur', 'error');
        } finally {
            setIsDeletingStaff(false);
            setStaffToDelete(null);
        }
    };

    return (
        <div className="seller-settings flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-1 py-2 sm:p-6 xl:p-8">
            <div className="mx-auto w-full max-w-[1440px] pb-16">
                <header className="mb-3 flex flex-wrap items-end justify-between gap-2 px-2 sm:mb-6 sm:gap-4 sm:px-0">
                    <div><p className="mb-1 flex items-center gap-2 text-[10px] sm:mb-2 sm:text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2e3236]"><span className="h-px w-5 bg-[#444444]" /> Votre espace</p><h1 className="text-lg font-semibold tracking-tight text-stone-900 sm:text-3xl">Réglages</h1><p className="mt-1 text-xs text-stone-500 sm:mt-1.5 sm:text-sm">Gérez votre boutique, votre compte et vos préférences.</p></div>
                    {(activeTab === 'store' || activeTab === 'digital') && <button onClick={handleSave} disabled={isSaving} className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs sm:min-h-11 sm:gap-2 sm:rounded-xl sm:px-5 sm:text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${saveFeedback ? 'bg-emerald-600' : 'bg-[#2e3236] hover:bg-[#454b52]'}`}>{isSaving ? <Loader2 size={17} className="animate-spin spinner-always" /> : saveFeedback ? <ShieldCheck size={17} /> : <Save size={17} />}{isSaving ? 'Enregistrement...' : saveFeedback ? 'Enregistré' : 'Enregistrer'}</button>}
                </header>
                <div className="grid items-start gap-2 sm:gap-4 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6">
                    <nav aria-label="Sections des réglages" className="flex gap-1 overflow-x-auto rounded-xl border border-stone-200/80 bg-white p-1 shadow-sm sm:gap-1.5 sm:rounded-2xl sm:p-2 lg:sticky lg:top-0 lg:flex-col">
                        {[
                            { id: 'store', label: 'Boutique', detail: 'Informations et visibilité', icon: <Store size={18} /> },
                            { id: 'appearance', label: 'Apparence', detail: 'Couleurs, en-tête, cartes', icon: <Palette size={18} /> },
                            { id: 'user', label: 'Profil', detail: 'Votre compte personnel', icon: <User size={18} /> },
                            { id: 'staff', label: 'Équipe', detail: 'Membres et accès', icon: <Users size={18} />, hidden: !permissions.canManageStaff },
                            { id: 'promos', label: 'Promotions', detail: 'Codes promotionnels', icon: <Tag size={18} /> },
                            { id: 'marketing', label: 'Marketing', detail: '10 leviers activables', icon: <Megaphone size={18} /> },
                            { id: 'payments', label: 'Paiements', detail: 'Moyens de paiement', icon: <CreditCard size={18} /> },
                            { id: 'delivery', label: 'Livraison', detail: 'Villes, tarifs, délais', icon: <Truck size={18} /> },
                            { id: 'digital', label: 'Contenus', detail: 'Fichiers, accès, rendez-vous', icon: <FileText size={18} />, hidden: currentStoreData?.business_type !== 'digital' },
                        ].filter(tab => !tab.hidden).map(tab => <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} aria-current={activeTab === tab.id ? 'page' : undefined} className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-left sm:min-h-11 sm:gap-3 sm:rounded-xl sm:px-3 sm:py-2.5 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] lg:w-full ${activeTab === tab.id ? 'bg-stone-100 text-stone-900' : 'text-stone-500 hover:bg-stone-50 hover:text-stone-900'}`}><span className="shrink-0">{tab.icon}</span><span><span className="block whitespace-nowrap text-xs font-semibold sm:text-sm">{tab.label}</span><span className="mt-0.5 hidden text-[11px] font-medium text-stone-400 lg:block">{tab.detail}</span></span></button>)}
                    </nav>
                    <main className="min-w-0 rounded-xl border border-stone-200/80 bg-white p-2 shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl sm:p-6 lg:p-8">
                    {activeTab === 'marketing' && currentStoreId && (
                        <MarketingPanel storeId={currentStoreId} />
                    )}
                    {activeTab === 'store' && (
                        <div className="space-y-3 sm:space-y-8">
                            <div>
                                <SectionHeader title="Informations de la Boutique" icon={<Store />} />
                                <div className="mb-3 flex items-center gap-3 sm:mb-6 sm:gap-4">
                                    <label className="relative group cursor-pointer">
                                        <div className="w-14 h-14 sm:w-20 sm:h-20 md:w-24 md:h-24 rounded-xl sm:rounded-2xl bg-gray-50 border-2 border-dashed border-gray-200 group-hover:border-brand group-hover:bg-stone-50 transition-all flex items-center justify-center overflow-hidden relative">
                                            {localSettings.logo ? (
                                                <Image
                                                    src={localSettings.logo}
                                                    alt="Logo boutique"
                                                    fill
                                                    sizes="96px"
                                                    className="object-cover"
                                                />
                                            ) : (
                                                <Store className="text-gray-300 group-hover:text-brand transition-colors" size={32} />
                                            )}
                                        </div>
                                        <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-brand rounded-full flex items-center justify-center shadow-lg">
                                            <Camera size={14} className="text-white" />
                                        </div>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={handleLogoUpload}
                                        />
                                    </label>
                                    <p className="text-xs font-semibold text-stone-500 sm:text-sm">Logo de la boutique</p>
                                </div>
                                <div className="mb-3 sm:mb-6">
                                    <p className="mb-1.5 text-xs font-semibold text-stone-600 sm:mb-2">Photo de couverture</p>
                                    <label className="group relative block cursor-pointer overflow-hidden rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 transition-colors hover:border-brand hover:bg-stone-50 sm:rounded-2xl">
                                        <div className="relative aspect-[3/1] w-full">
                                            {localSettings.coverImage ? (
                                                <Image
                                                    src={localSettings.coverImage}
                                                    alt="Photo de couverture de la boutique"
                                                    fill
                                                    sizes="(min-width: 640px) 720px, 100vw"
                                                    className="object-cover"
                                                    unoptimized
                                                />
                                            ) : (
                                                <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold text-gray-400 sm:text-xs">
                                                    <Camera size={18} className="text-gray-300 group-hover:text-brand transition-colors" />
                                                    Ajouter une photo de couverture
                                                </span>
                                            )}
                                        </div>
                                        <span className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-brand shadow-lg">
                                            <Camera size={14} className="text-white" />
                                        </span>
                                        <input type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />
                                    </label>
                                    <p className="mt-1 text-[11px] font-medium text-stone-400 sm:text-xs">
                                        Affichée en haut de votre vitrine publique. {COVER_HINT}
                                    </p>
                                </div>
                                {settingsError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{settingsError}</p>}
                                <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 md:gap-6">
                                    <div>
                                        <label className="block text-xs font-semibold text-stone-600 mb-1 sm:mb-2">Nom de la Boutique</label>
                                        <div className="relative">
                                            <Building className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 md:size-4" size={14} />
                                            <input
                                                className="w-full pl-10 md:pl-11 pr-4 py-2.5 md:py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                value={localSettings.name}
                                                onChange={(e) => setLocalSettings(prev => ({ ...prev, name: e.target.value }))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-stone-600 mb-1 sm:mb-2">Email de Contact</label>
                                        <div className="relative">
                                            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 md:size-4" size={14} />
                                            <input
                                                className="w-full pl-10 md:pl-11 pr-4 py-2.5 md:py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                value={localSettings.email}
                                                onChange={(e) => setLocalSettings(prev => ({ ...prev, email: e.target.value }))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-stone-600 mb-1 sm:mb-2">Numéro WhatsApp (Commande)</label>
                                        <PhoneInput
                                            value={localSettings.phone}
                                            onChange={(val) => setLocalSettings(prev => ({ ...prev, phone: val }))}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-stone-600 mb-1 sm:mb-2">Pays</label>
                                        <CountrySelect
                                            value={localSettings.country || ''}
                                            onChange={(name) => setLocalSettings(prev => ({ ...prev, country: name }))}
                                        />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="block text-xs font-semibold text-stone-600 mb-1 sm:mb-2">Description de la boutique</label>
                                        <div className="relative">
                                            <FileText className="absolute left-3.5 top-3 text-gray-300 md:size-4" size={14} />
                                            <textarea
                                                className="w-full pl-10 md:pl-11 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all resize-none min-h-[100px] no-global-border"
                                                placeholder="Décrivez votre univers (lettres, espaces et points uniquement, max 250 car.)..."
                                                maxLength={250}
                                                value={localSettings.description || ''}
                                                onChange={(e) => {
                                                    // Filtrage strict : lettres, espaces et points autorisés (garde les accents)
                                                    const filteredValue = e.target.value.replace(/[^a-zA-ZÀ-ÿ\s\.]/g, '');
                                                    setLocalSettings(prev => ({ ...prev, description: filteredValue }));
                                                }}
                                            />
                                            <div className="absolute bottom-3 right-4 text-[10px] font-semibold text-gray-300 uppercase tracking-widest">
                                                {(localSettings.description || '').length} / 250
                                            </div>
                                        </div>
                                        <p className="text-[10px] md:text-[10px] text-gray-400 mt-1 font-semibold italic px-1 flex items-center gap-1">
                                            <Info size={10} /> Chiffres, liens et codes interdits (Lettres uniquement)
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-gray-100 pt-6">
                                <SectionHeader title="Réseaux sociaux" icon={<User />} />
                                <p className="mb-4 text-sm text-gray-500">Ajoutez les liens de votre boutique. Seuls les réseaux renseignés seront visibles sur votre profil public.</p>
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    {SOCIAL_NETWORKS.map(network => (
                                        <label key={network.key} className="block">
                                            <span className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-gray-700"><SocialIcon network={network.key} className="h-4 w-4" />{network.label}</span>
                                            <input
                                                type="url"
                                                inputMode="url"
                                                autoComplete="url"
                                                placeholder={`https://${network.domains[0]}/...`}
                                                value={localSettings.socialLinks?.[network.key] || ''}
                                                onChange={e => setLocalSettings(prev => ({ ...prev, socialLinks: { ...prev.socialLinks, [network.key]: e.target.value } }))}
                                                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-800 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                                            />
                                        </label>
                                    ))}
                                </div>
                                <p className="mt-3 text-xs text-gray-500">Collez une adresse HTTPS complète. Effacez un champ pour retirer son icône, puis enregistrez.</p>
                            </div>

                            {/* Section Vente en Gros & B2B */}
                            <div className="pt-6 border-t border-gray-100">
                                <SectionHeader title="Vente en Gros & Commandes Groupées (B2B)" icon={<Zap />} />
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between p-4 bg-stone-50 rounded-2xl border border-stone-200">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-brand/20 text-brand flex items-center justify-center shrink-0">
                                                <Zap size={20} className="fill-brand" />
                                            </div>
                                            <div>
                                                <h4 className="text-xs md:text-sm font-semibold text-gray-900">Activer les commandes de gros (B2B)</h4>
                                                <p className="text-[10px] md:text-xs text-gray-500 font-normal">Permet d&apos;afficher vos offres dégressives et le bouton de commande rapide</p>
                                            </div>
                                        </div>
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input
                                                type="checkbox"
                                                className="sr-only peer"
                                                checked={!!localSettings.wholesaleEnabled}
                                                onChange={(e) => setLocalSettings(prev => ({ ...prev, wholesaleEnabled: e.target.checked }))}
                                            />
                                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand"></div>
                                        </label>
                                    </div>

                                    {localSettings.wholesaleEnabled && (
                                        <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 space-y-2">
                                            <label className="block text-[10px] md:text-xs font-semibold text-gray-700 uppercase tracking-wider">
                                                Montant Minimum de Commande Grossiste (F CFA)
                                            </label>
                                            <div className="relative">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="1000"
                                                    placeholder="Ex: 50000 (Laissez vide ou 0 pour aucun minimum)"
                                                    className="w-full pl-4 pr-16 py-2.5 md:py-3 bg-white border border-gray-200 rounded-xl text-xs md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                    value={localSettings.wholesaleMinOrderAmount || ''}
                                                    onChange={(e) => setLocalSettings(prev => ({
                                                        ...prev,
                                                        wholesaleMinOrderAmount: e.target.value ? Number(e.target.value) : undefined,
                                                    }))}
                                                />
                                                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">
                                                    F CFA
                                                </span>
                                            </div>
                                            <p className="text-[10px] md:text-[10px] text-gray-500 font-normal">
                                                Les acheteurs devront atteindre ce montant d&apos;achat dans votre boutique pour passer une commande avec tarifs grossistes.
                                            </p>
                                        </div>
                                    )}

                                    {/* Un fichier se vend sans stock : aucun seuil à régler. */}
                                    {currentStoreData?.business_type !== 'digital' && (
                                        <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 space-y-2">
                                            <label className="block text-[10px] md:text-xs font-semibold text-gray-700 uppercase tracking-wider">
                                                Seuil d&apos;alerte stock bas (unités)
                                            </label>
                                            <div className="relative">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="1"
                                                    placeholder="10 (défaut)"
                                                    className="w-full pl-4 pr-16 py-2.5 md:py-3 bg-white border border-gray-200 rounded-xl text-xs md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                    value={localSettings.lowStockThreshold ?? ''}
                                                    onChange={(e) => setLocalSettings(prev => ({
                                                        ...prev,
                                                        lowStockThreshold: e.target.value === '' ? undefined : Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                                    }))}
                                                />
                                                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">
                                                    unités
                                                </span>
                                            </div>
                                            <p className="text-[10px] md:text-[10px] text-gray-500 font-normal">
                                                Sous ce nombre d&apos;unités, un produit est signalé « stock bas » dans vos notifications et le POS. Modifiable produit par produit depuis la fiche produit. Vide = 10 unités.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>

                        </div>
                    )}

                    {activeTab === 'appearance' && currentStoreData && (
                        <StoreAppearanceEditor
                            store={currentStoreData}
                            notify={notify}
                            previewProducts={appearancePreviewProducts}
                            onPublished={() => router.refresh()}
                        />
                    )}

                    {activeTab === 'user' && (
                        <div className="space-y-8 md:space-y-12 animate-in fade-in slide-in-from-right-4 duration-300">
                            {/* Profile Header Card */}
                            <div className="relative flex flex-col items-center gap-5 overflow-hidden rounded-2xl border border-stone-200 bg-stone-50 p-5 sm:flex-row sm:gap-6 sm:p-6">
                                <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full -mr-20 -mt-20 blur-3xl" />
                                <div className="absolute bottom-0 left-0 w-48 h-48 bg-black/10 rounded-full -ml-20 -mb-20 blur-2xl" />
                                
                                <div className="relative z-10 group">
                                    <div className="h-24 w-24 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-sm">
                                        <img 
                                            src={profilePhoto || 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + userEmail} 
                                            className="w-full h-full object-cover" 
                                            alt="Profil" loading="lazy" decoding="async" />
                                    </div>
                                    <label className="absolute -bottom-2 -right-2 bg-white text-brand p-2.5 md:p-3 rounded-2xl shadow-xl hover:scale-110 active:scale-90 transition-all cursor-pointer border border-brand/10">
                                        <Camera size={18} className="md:size-5" />
                                        <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
                                    </label>
                                </div>

                                <div className="relative z-10 flex-grow space-y-1 text-center sm:text-left">
                                    <h2 className="text-base font-semibold tracking-tight text-stone-900 sm:text-xl">{profileName || 'Gérant'}</h2>
                                    <p className="flex items-center justify-center gap-2 break-all text-sm text-stone-500 sm:justify-start">
                                        <Mail size={14} className="md:size-4" /> {userEmail}
                                    </p>
                                </div>
                            </div>

                            <div className="max-w-2xl mx-auto w-full space-y-8">
                                {/* Identity Section */}
                                <section>
                                    <div className="flex items-center gap-3 mb-6">
                                        <div className="p-2 bg-stone-100 rounded-xl text-stone-600">
                                            <User size={20} />
                                        </div>
                                        <h3 className="text-xs md:text-sm font-semibold text-gray-900 uppercase tracking-widest leading-none">Identité Personnelle</h3>
                                    </div>
                                    
                                    <div className="space-y-6 rounded-2xl border border-stone-100 bg-stone-50/70 p-4 sm:p-6">
                                        <div className="space-y-3">
                                            <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest ml-1">Nom Complet</label>
                                            <div className="relative group">
                                                <User className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-brand transition-colors" size={20} />
                                                <input
                                                    type="text"
                                                    value={profileName}
                                                    onChange={(e) => setProfileName(e.target.value)}
                                                    className="w-full pl-12 pr-4 py-4 bg-white border border-gray-100 rounded-2xl text-sm font-semibold focus:ring-4 focus:ring-brand/10 outline-none shadow-sm transition-all"
                                                    placeholder="Votre nom"
                                                />
                                            </div>
                                        </div>

                                        <button
                                            onClick={handleUpdateProfileLocal}
                                            disabled={isUpdatingProfile}
                                            className="w-full py-4.5 bg-brand text-white rounded-2xl text-sm font-semibold shadow-xl shadow-black/50 hover:bg-brand-hover transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                                        >
                                            {isUpdatingProfile ? <Loader2 size={18} className="animate-spin spinner-always" /> : <Save size={18} />}
                                            {isUpdatingProfile ? 'Mise à jour...' : 'Sauvegarder les modifications'}
                                        </button>
                                    </div>
                                </section>
                            </div>
                        </div>
                    )}

                    {activeTab === 'staff' && (
                        <div className="space-y-6 md:space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
                            <div className="flex items-center justify-between gap-4">
                                <SectionHeader title="Gestion de l'Équipe" icon={<Users />} />
                                <button
                                    onClick={() => setIsStaffModalOpen(true)}
                                    className="flex items-center gap-1.5 px-3 py-2 bg-brand text-white rounded-lg md:rounded-xl text-[10px] md:text-xs font-semibold shadow-lg shadow-black/10 hover:bg-brand-hover transition-all active:scale-95 whitespace-nowrap"
                                >
                                    <Plus size={14} /> Ajouter un membre
                                </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {staff.length === 0 ? (
                                    <div className="col-span-full py-12 text-center text-gray-400 font-semibold border-2 border-dashed border-gray-100 rounded-3xl">
                                        Aucun membre d&apos;équipe enregistré.
                                    </div>
                                ) : (
                                    staff.map(member => (
                                        <div key={member.id} className="p-3.5 md:p-5 bg-gray-50 border border-gray-100 rounded-xl md:rounded-3xl group relative hover:bg-white hover:shadow-xl hover:shadow-black/20 transition-all">
                                            <button
                                                onClick={() => handleDeleteStaffLocal(member.id)}
                                                className="absolute top-2.5 right-2.5 md:top-4 md:right-4 p-1.5 text-red-400 opacity-60 md:opacity-0 group-hover:opacity-100 transition-opacity hover:text-red-600 hover:bg-red-50 rounded-lg"
                                            >
                                                <Trash2 size={12} className="md:size-4" />
                                            </button>
                                            <div className="flex items-center gap-3 md:gap-4 overflow-hidden">
                                                <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-white border border-gray-100 flex items-center justify-center text-brand flex-shrink-0 shadow-sm">
                                                    <User size={20} />
                                                </div>
                                                <div className="min-w-0">
                                                     <h4 className="font-semibold text-gray-900 text-xs md:text-sm tracking-tight break-words sm:truncate pr-6">{(member as unknown as { fullName?: string; email?: string }).fullName || (member as unknown as { fullName?: string; email?: string }).email || member.userId?.slice(0, 8)}</h4>
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                        <span className={`text-[10px] md:text-[10px] font-semibold px-1.5 md:px-2 py-0.5 rounded-full ${member.role === 'OWNER' ? 'bg-purple-100 text-purple-600' : 'bg-[#ededed] text-brand'}`}>
                                                            {member.role}
                                                        </span>
                                                        <span className="text-[10px] md:text-[10px] text-gray-400 font-semibold flex items-center gap-1 break-all sm:truncate">
                                                            <Store size={8} className="md:size-[10px]" />
                                                            {stores.find(s => s.id === member.storeId)?.name || 'Boutique'}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'payments' && (
                        <StorePaymentsSettings storeId={currentStoreId} notify={notify} />
                    )}

                    {activeTab === 'delivery' && (
                        <StoreDeliverySettings storeId={currentStoreId} notify={notify} />
                    )}

                    {activeTab === 'promos' && (
                        <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
                            <section>
                                <SectionHeader title="Campagnes Promotionnelles" icon={<Tag />} />
                                <p className="text-gray-500 text-xs md:text-sm mb-6 leading-relaxed">
                                    Créez des codes promo uniques pour fidéliser vos clients et booster vos ventes en ligne.
                                </p>
                                
                                <div className="bg-gray-50 rounded-2xl md:rounded-3xl p-4 md:p-6 border border-gray-100 mb-8 shadow-sm">
                                    <h4 className="font-semibold text-xs md:text-sm mb-4 flex items-center gap-2 uppercase tracking-tight">
                                        <Plus size={16} className="text-brand" /> Nouveau Code
                                    </h4>
                                    <div className="flex flex-col md:flex-row gap-3">
                                        <input
                                            type="text"
                                            value={newCouponCode}
                                            onChange={e => setNewCouponCode(e.target.value)}
                                            placeholder="Code (ex: BIENVENUE20)"
                                            className="flex-grow px-4 py-2.5 bg-white border border-gray-100 rounded-xl md:rounded-2xl font-semibold text-xs md:text-sm uppercase focus:ring-2 focus:ring-brand/10 outline-none"
                                        />
                                        <div className="w-full md:w-32 relative">
                                            <input
                                                type="number" min="1" max="100"
                                                value={newCouponDiscount}
                                                onChange={e => setNewCouponDiscount(Number(e.target.value))}
                                                className="w-full px-4 py-2.5 bg-white border border-gray-100 rounded-xl md:rounded-2xl font-semibold text-xs md:text-sm focus:ring-2 focus:ring-brand/10 outline-none"
                                            />
                                            <span className="absolute right-8 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-semibold">%</span>
                                        </div>
                                        <button
                                            onClick={handleAddCoupon}
                                            disabled={!newCouponCode.trim() || loadingCoupons}
                                            className="px-6 py-2.5 bg-brand text-white rounded-xl md:rounded-2xl font-semibold text-xs md:text-sm shadow-xl shadow-black/10 hover:bg-brand-hover disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2 active:scale-95 transition-all"
                                        >
                                            {loadingCoupons ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Save size={16} />}
                                            {loadingCoupons ? 'Action...' : 'Ajouter'}
                                        </button>
                                    </div>
                                </div>
                                
                                <div className="space-y-3">
                                    {localCoupons.length === 0 ? (
                                        <div className="text-center py-12 md:py-16 text-gray-400 border-2 border-dashed border-gray-50 rounded-3xl">
                                            <Tag size={48} className="mx-auto mb-4 opacity-10" />
                                            <p className="font-semibold text-sm tracking-tight italic">Aucune promotion active actuellement.</p>
                                        </div>
                                    ) : (
                                        localCoupons.map(coupon => (
                                            <div key={coupon.id || coupon.code} className="flex items-center justify-between p-3.5 md:p-5 bg-white rounded-xl md:rounded-[28px] border border-gray-100 shadow-sm hover:shadow-lg hover:border-[#f0f0f0] transition-all">
                                                <div className="flex items-center gap-4">
                                                    <button 
                                                        onClick={() => coupon.id && handleToggleCoupon(coupon.id)}
                                                        className="transition-transform active:scale-90"
                                                    >
                                                        {coupon.active ? (
                                                            <CheckSquare size={22} className="text-brand" />
                                                        ) : (
                                                            <Square size={22} className="text-gray-300 hover:text-gray-400" />
                                                        )}
                                                    </button>
                                                    <div>
                                                        <span className="font-semibold text-xs md:text-sm uppercase tracking-tight text-gray-900">{coupon.code}</span>
                                                        <div className="flex items-center gap-2 mt-0.5">
                                                            <span className="bg-[#f5f5f5] text-brand text-[10px] md:text-[10px] font-semibold px-1.5 py-0.5 rounded-lg">-{coupon.discount_pct}%</span>
                                                            <span className="text-gray-400 text-[10px] md:text-xs">Valide en ligne</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <button
                                                    onClick={() => coupon.id && handleDeleteCouponLocal(coupon.id)}
                                                    className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all"
                                                >
                                                    <Trash2 size={18} />
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                                
                                <div className="p-4 bg-stone-50 rounded-2xl md:rounded-3xl border border-stone-200 flex gap-3 mt-8">
                                    <ShieldCheck size={18} className="text-brand flex-shrink-0" />
                                     <p className="text-brand text-[10px] md:text-xs font-normal leading-relaxed">
                                         <strong>Conseil :</strong> Les codes promo sont sensibles à la casse. Vos clients verront ces remises s&apos;appliquer automatiquement s&apos;ils saisissent le code correspondant dans leur panier.
                                     </p>
                                </div>
                            </section>
                        </div>
                    )}

                    {activeTab === 'digital' && (
                        <div className="space-y-4 sm:space-y-8">
                            <section>
                                <SectionHeader title="Remise des contenus" icon={<FileText />} />
                                <div className="space-y-4 rounded-2xl border border-stone-100 bg-stone-50/70 p-4 sm:p-6">
                                    <div>
                                        <label htmlFor="digital-expiry" className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-500">Validité d’un lien de retrait</label>
                                        <select
                                            id="digital-expiry"
                                            value={String(localSettings.digitalLinkExpiryDays ?? 0)}
                                            onChange={(e) => setLocalSettings({ ...localSettings, digitalLinkExpiryDays: Number(e.target.value) })}
                                            className="w-full rounded-xl border border-stone-200 bg-white px-3 py-3 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                                        >
                                            <option value="0">Sans expiration (recommandé)</option>
                                            <option value="7">7 jours</option>
                                            <option value="30">30 jours</option>
                                            <option value="90">90 jours</option>
                                            <option value="365">1 an</option>
                                        </select>
                                        <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
                                            Vaut pour les fichiers et les précommandes. Passé ce délai, le lien répond « expiré ». L’achat reste valable : vous pouvez le prolonger depuis la commande, ou en envoyer un nouveau. Un accès, une location ou une licence suivent leur propre échéance.
                                        </p>
                                    </div>

                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div>
                                            <label htmlFor="digital-max-downloads" className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-500">Téléchargements par achat</label>
                                            <input
                                                id="digital-max-downloads"
                                                type="number"
                                                min={0}
                                                max={1000}
                                                value={localSettings.digitalMaxDownloads ?? 0}
                                                onChange={(e) => setLocalSettings({ ...localSettings, digitalMaxDownloads: Number(e.target.value) })}
                                                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-3 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                                            />
                                            <p className="mt-1.5 text-xs text-stone-500">0 = illimité. S’applique aux nouveaux produits.</p>
                                        </div>
                                        <div>
                                            <label htmlFor="digital-upload" className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-500">Poids maximal d’un fichier</label>
                                            <select
                                                id="digital-upload"
                                                value={String(localSettings.digitalMaxUploadMb ?? 200)}
                                                onChange={(e) => setLocalSettings({ ...localSettings, digitalMaxUploadMb: Number(e.target.value) })}
                                                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-3 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                                            >
                                                <option value="25">25 Mo</option>
                                                <option value="50">50 Mo</option>
                                                <option value="100">100 Mo</option>
                                                <option value="200">200 Mo (maximum)</option>
                                            </select>
                                            <p className="mt-1.5 text-xs text-stone-500">Au-delà, le fichier est refusé à l’envoi.</p>
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="digital-license" className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-500">Licence proposée par défaut</label>
                                        <textarea
                                            id="digital-license"
                                            rows={2}
                                            value={localSettings.digitalDefaultLicense || ''}
                                            onChange={(e) => setLocalSettings({ ...localSettings, digitalDefaultLicense: e.target.value })}
                                            placeholder="Ex : usage personnel et professionnel, revente interdite."
                                            className="w-full rounded-xl border border-stone-200 bg-white px-3 py-3 text-sm font-medium text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                                        />
                                        <p className="mt-1.5 text-xs text-stone-500">Pré-remplit les nouvelles fiches. Chaque produit peut avoir sa propre licence.</p>
                                    </div>
                                </div>
                            </section>

                            <div className="flex gap-3 rounded-2xl border border-stone-200 bg-white p-4">
                                <Info size={18} className="mt-0.5 shrink-0 text-brand" />
                                <p className="text-xs leading-relaxed text-stone-600">
                                    Les contenus sont stockés en privé. Un acheteur n’y accède qu’après le paiement de sa commande, et vous pouvez à tout moment renvoyer, prolonger ou fermer un accès depuis la page <strong>Commandes</strong>. Seuls les fichiers ont un quota de retraits : un accès, un rendez-vous ou une licence suivent leur propre échéance.
                                </p>
                            </div>
                        </div>
                    )}
                    </main>
                </div>
            </div>

            {isStaffModalOpen && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[95vh] border border-white/20 animate-in zoom-in-95 duration-300">
                        <div className="p-4 md:p-8 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                            <div>
                                <h2 className="text-xl md:text-2xl font-semibold text-gray-900 tracking-tight">Nouvel Employé</h2>
                                <p className="text-xs text-gray-500 mt-1">Ajoutez un membre de votre équipe à cette boutique.</p>
                            </div>
                            <button onClick={() => setIsStaffModalOpen(false)} className="text-gray-400 hover:text-gray-600 p-2 hover:bg-white rounded-xl transition-all"><X size={24} /></button>
                        </div>
                        <form onSubmit={handleSubmitStaff} className="p-4 md:p-8 space-y-5 md:space-y-6 overflow-y-auto custom-scrollbar">
                            <div className="space-y-1.5">
                                <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest px-1">Email de l&apos;employé</label>
                                <div className="relative group">
                                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-brand transition-colors" size={18} />
                                    <input
                                        required type="email"
                                        value={newStaffEmail}
                                        onChange={e => setNewStaffEmail(e.target.value)}
                                        className="w-full pl-12 pr-4 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-semibold focus:ring-4 focus:ring-brand/10 focus:bg-white outline-none transition-all shadow-inner"
                                        placeholder="exemple@boutique.com"
                                    />
                                </div>
                                <p className="text-[11px] text-gray-400 font-medium px-1">L&apos;employé doit avoir déjà créé son compte (connexion par lien email).</p>
                            </div>

                            {stores.length > 1 && (
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest px-1">Attribuer à la boutique</label>
                                    <div className="relative group">
                                        <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-brand transition-colors" size={18} />
                                        <select
                                            value={selectedStoreId}
                                            onChange={e => setSelectedStoreId(e.target.value)}
                                            className="w-full pl-12 pr-4 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-semibold focus:ring-4 focus:ring-brand/10 focus:bg-white outline-none appearance-none cursor-pointer transition-all shadow-inner"
                                        >
                                            {stores.map(s => <option key={s.id} value={s.id}>{s.settings.name}</option>)}
                                        </select>
                                        <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 rotate-90 pointer-events-none" size={18} />
                                    </div>
                                </div>
                            )}

                            <div>
                                 <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-3 px-1">Niveau d&apos;accès (Rôle)</label>
                                <div className="p-4 bg-[#f5f5f5] border-2 border-brand rounded-2xl flex items-center justify-between shadow-lg shadow-black/50">
                                    <div>
                                        <span className="font-semibold text-sm text-brand">VENDEUR (SELLER)</span>
                                        <p className="text-[10px] text-brand/70 font-semibold mt-0.5">Accès au POS, commandes et inventaire.</p>
                                    </div>
                                    <ShieldCheck size={24} className="text-brand" />
                                </div>
                            </div>

                            <div className="flex gap-3 pt-6">
                                <button
                                    type="button" onClick={() => setIsStaffModalOpen(false)}
                                    className="flex-grow py-4 border-2 border-gray-100 rounded-2xl font-semibold text-sm text-gray-400 hover:bg-gray-50 hover:text-gray-600 transition-all active:scale-95"
                                >
                                    Annuler
                                </button>
                                <button
                                    type="submit" disabled={isSubmittingStaff}
                                    className="flex-grow py-4 bg-brand text-white font-semibold rounded-2xl shadow-2xl shadow-black/10 hover:bg-brand-hover disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-2"
                                >
                                    {isSubmittingStaff ? <Loader2 size={20} className="animate-spin spinner-always" /> : <Save size={20} />}
                                    {isSubmittingStaff ? 'Création...' : 'Valider'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmationModal
                isOpen={!!staffToDelete}
                onClose={() => setStaffToDelete(null)}
                onConfirm={confirmDeleteStaff}
                title="Supprimer ce membre"
                message={`Êtes-vous sûr de vouloir supprimer ${staffToDelete?.name || "ce membre"} de l'équipe ? Cette action est irréversible.`}
                confirmText="Supprimer"
                cancelText="Annuler"
                type="danger"
                isLoading={isDeletingStaff}
            />
        </div>
    );
};

export default SettingsView;
