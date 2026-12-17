'use client';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { useSearchParams } from 'next/navigation';
import { updateStoreSettingsAction, createStoreAction, saveCouponAction, deleteCouponAction, toggleCouponAction, addStaffAction, deleteStaffAction, updateProfileAction } from '@/app/actions/settings';
import { optimizeImage, fileToBase64 } from '@/utils/image-optimization';
import Image from "next/image";
import { PhoneInput } from '@/components/PhoneInput';
import { CountrySelect } from '@/components/CountrySelect';
import { Store, User, ShieldCheck, Building, Mail, Save, ChevronRight, Users, Trash2, Plus, CheckSquare, Square, X, Camera, Tag, Loader2, FileText, Info, Zap, CreditCard } from 'lucide-react';
import { StorePaymentsSettings } from '@/components/settings/StorePaymentsSettings';
import { SOCIAL_NETWORKS, validateSocialLinks } from '@/lib/social-links';
import { SocialIcon } from '@/components/store/SocialIcon';

import { StoreSettings, Staff, StaffRole, StaffPermissions, NotificationType, StoreData, Coupon } from '@/types';
import ConfirmationModal from '@/components/ConfirmationModal';

interface SettingsViewProps {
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
        className="flex items-center justify-between p-2.5 md:p-4 hover:bg-orange-50/50 transition-all cursor-pointer group rounded-xl md:rounded-2xl border border-transparent hover:border-orange-100"
    >
        <div className="flex items-center gap-3 md:gap-4 overflow-hidden">
            <div className="w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl bg-white border border-gray-100 shadow-sm flex items-center justify-center text-gray-400 group-hover:text-brand transition-colors flex-shrink-0">
                {React.cloneElement(icon, { size: 16, className: 'md:size-5' })}
            </div>
            <div className="min-w-0">
                <h4 className="text-[11px] md:text-sm font-bold text-gray-900 leading-tight truncate">{title}</h4>
                <p className="text-[9px] md:text-[10px] text-gray-400 md:text-gray-500 font-normal truncate">{description}</p>
            </div>
        </div>
        <div className="flex items-center gap-2 md:gap-3 flex-shrink-0">
            {badge && <span className="bg-orange-100 text-brand text-[8px] md:text-[10px] font-bold px-1.5 md:px-2 py-0.5 rounded-full">{badge}</span>}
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
    <div className="flex items-center gap-2.5 md:gap-3 mb-3 md:mb-6">
        <div className="p-1.5 md:p-2 bg-brand rounded-lg md:rounded-xl text-white">
            {React.cloneElement(icon, { size: 14, className: 'md:size-[18px]' })}
        </div>
        <h3 className="text-[10px] md:text-sm font-bold text-gray-900 uppercase tracking-widest leading-none">{title}</h3>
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
        const validTabs = ['store', 'user', 'staff', 'promos', 'payments'];
        return (tab && validTabs.includes(tab) ? tab : 'store') as 'store' | 'user' | 'staff' | 'promos' | 'payments';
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

    const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setSettingsError('');
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(file.type) || file.size > 10 * 1024 * 1024) {
            setSettingsError("Choisissez une image JPEG, PNG, WebP, GIF ou AVIF de 10 Mo maximum.");
            if (notify) notify("Choisissez une image JPEG, PNG, WebP, GIF ou AVIF de 10 Mo maximum.", 'error');
            return;
        }
        try {
            const optimized = await optimizeImage(file);
            const coverImage = await fileToBase64(optimized);
            setLocalSettings(prev => ({ ...prev, coverImage }));
        } catch {
            setSettingsError("Impossible de préparer la photo de couverture.");
            if (notify) notify("Impossible de préparer la photo de couverture.", 'error');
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
        <div className="flex-grow overflow-hidden flex flex-col p-3 md:p-8 bg-gray-50/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between mb-4 md:mb-8 gap-3 md:gap-4">
                <div>
                    <h1 className="text-lg md:text-2xl font-bold text-gray-900 tracking-tight whitespace-nowrap">Réglages</h1>
                    <p className="text-gray-500 text-[10px] md:text-sm mt-0.5 md:mt-1 truncate">Gérez vos préférences.</p>
                </div>
                <button
                    onClick={handleSave}
                    disabled={isSaving}
                    className={`flex items-center justify-center gap-2 px-4 py-2 md:px-6 md:py-3 text-white rounded-lg md:rounded-xl text-[10px] md:text-sm font-bold transition-all shadow-lg active:scale-95 whitespace-nowrap ${isSaving ? 'opacity-70 cursor-not-allowed' : ''} ${saveFeedback ? 'bg-green-500 shadow-green-100' : 'bg-brand shadow-orange-100 hover:bg-[#d55a20]'}`}
                >
                    {isSaving ? <Loader2 size={16} className="md:size-[18px] animate-spin spinner-always" /> : saveFeedback ? <ShieldCheck size={16} className="md:size-[18px]" /> : <Save size={16} className="md:size-[18px]" />}
                    {isSaving ? 'Traitement...' : saveFeedback ? 'Prêt !' : 'Enregistrer'}
                </button>
            </div>

            <div className="flex flex-col lg:flex-row gap-8 flex-grow overflow-hidden">
                {/* Sidebar Tabs */}
                <div className="w-full lg:w-64 flex flex-row lg:flex-col gap-1.5 md:gap-2 overflow-x-auto pb-3 lg:pb-0 no-scrollbar -mx-3 px-3 md:mx-0 md:px-0">
                    {[
                        { id: 'store', label: 'Boutique', icon: <Store size={18} /> },
                        { id: 'user', label: 'Profil', icon: <User size={18} /> },
                        { id: 'staff', label: 'Équipe', icon: <Users size={18} />, hidden: !permissions.canManageStaff },
                        { id: 'promos', label: 'Promos', icon: <Tag size={18} /> },
                        { id: 'payments', label: 'Paiements', icon: <CreditCard size={18} /> },
                    ].filter(t => !t.hidden).map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`flex items-center gap-2 md:gap-3 px-3 py-2 md:px-4 md:py-3 rounded-lg md:rounded-xl font-bold text-[10px] md:text-sm transition-all whitespace-nowrap min-w-fit flex-shrink-0 ${activeTab === tab.id ? 'bg-white text-brand shadow-md border border-gray-100' : 'text-gray-500 hover:bg-white/50'}`}
                        >
                            {tab.icon}
                            {tab.label}
                        </button>
                    ))}
                </div>

                {/* Content Area */}
                <div className="flex-grow bg-white rounded-3xl md:rounded-[32px] border border-gray-100 shadow-sm overflow-y-auto custom-scrollbar p-3.5 md:p-10">
                    {activeTab === 'store' && (
                        <div className="space-y-6 md:space-y-12 animate-in fade-in slide-in-from-right-4 duration-300">
                            <div>
                                <SectionHeader title="Informations de la Boutique" icon={<Store />} />
                                <div className="flex flex-col items-center mb-6">
                                    <label className="relative group cursor-pointer">
                                        <div className="w-20 h-20 md:w-24 md:h-24 rounded-2xl bg-gray-50 border-2 border-dashed border-gray-200 group-hover:border-brand group-hover:bg-orange-50 transition-all flex items-center justify-center overflow-hidden relative">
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
                                    <p className="text-[9px] md:text-[10px] text-gray-400 font-semibold mt-2">Logo de la boutique</p>
                                </div>
                                <div className="mb-6">
                                    {settingsError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{settingsError}</p>}
                                    <p className="mb-2 text-xs font-bold text-gray-700">Photo de couverture</p>
                                    <div className="relative flex h-32 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gray-300 bg-gray-50 md:h-44">
                                        {localSettings.coverImage ? (
                                            <Image src={localSettings.coverImage} alt="Aperçu de la couverture" fill sizes="(min-width: 768px) 800px, 100vw" className="object-cover" unoptimized />
                                        ) : (
                                            <span className="text-sm text-gray-500">Aucune photo de couverture</span>
                                        )}
                                    </div>
                                    <p className="mt-2 text-xs text-gray-500">Image horizontale conseillée. Enregistrez pour publier la modification.</p>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        <label className="cursor-pointer rounded-lg bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-200 focus-within:ring-2 focus-within:ring-brand">
                                            {localSettings.coverImage ? 'Changer la photo' : 'Ajouter une photo'}
                                            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="sr-only" onChange={handleCoverUpload} />
                                        </label>
                                        {localSettings.coverImage && (
                                            <button type="button" onClick={() => setLocalSettings(prev => ({ ...prev, coverImage: '' }))} className="rounded-lg px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Supprimer</button>
                                        )}
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                                    <div>
                                        <label className="block text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 md:mb-2 text-ellipsis overflow-hidden">Nom de la Boutique</label>
                                        <div className="relative">
                                            <Building className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 md:size-4" size={14} />
                                            <input
                                                className="w-full pl-10 md:pl-11 pr-4 py-2.5 md:py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-[11px] md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                value={localSettings.name}
                                                onChange={(e) => setLocalSettings(prev => ({ ...prev, name: e.target.value }))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 md:mb-2 text-ellipsis overflow-hidden">Email de Contact</label>
                                        <div className="relative">
                                            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 md:size-4" size={14} />
                                            <input
                                                className="w-full pl-10 md:pl-11 pr-4 py-2.5 md:py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-[11px] md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all"
                                                value={localSettings.email}
                                                onChange={(e) => setLocalSettings(prev => ({ ...prev, email: e.target.value }))}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 md:mb-2 text-ellipsis overflow-hidden">Numéro WhatsApp (Commande)</label>
                                        <PhoneInput
                                            value={localSettings.phone}
                                            onChange={(val) => setLocalSettings(prev => ({ ...prev, phone: val }))}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 md:mb-2 text-ellipsis overflow-hidden">Pays</label>
                                        <CountrySelect
                                            value={localSettings.country || ''}
                                            onChange={(name) => setLocalSettings(prev => ({ ...prev, country: name }))}
                                        />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="block text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1 md:mb-2 text-ellipsis overflow-hidden">Description de la boutique</label>
                                        <div className="relative">
                                            <FileText className="absolute left-3.5 top-3 text-gray-300 md:size-4" size={14} />
                                            <textarea
                                                className="w-full pl-10 md:pl-11 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-[11px] md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 transition-all resize-none min-h-[100px] no-global-border"
                                                placeholder="Décrivez votre univers (lettres, espaces et points uniquement, max 250 car.)..."
                                                maxLength={250}
                                                value={localSettings.description || ''}
                                                onChange={(e) => {
                                                    // Filtrage strict : lettres, espaces et points autorisés (garde les accents)
                                                    const filteredValue = e.target.value.replace(/[^a-zA-ZÀ-ÿ\s\.]/g, '');
                                                    setLocalSettings(prev => ({ ...prev, description: filteredValue }));
                                                }}
                                            />
                                            <div className="absolute bottom-3 right-4 text-[8px] font-bold text-gray-300 uppercase tracking-widest">
                                                {(localSettings.description || '').length} / 250
                                            </div>
                                        </div>
                                        <p className="text-[8px] md:text-[9px] text-gray-400 mt-1 font-semibold italic px-1 flex items-center gap-1">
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
                                    <div className="flex items-center justify-between p-4 bg-orange-50/60 rounded-2xl border border-orange-100">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-brand/20 text-brand flex items-center justify-center shrink-0">
                                                <Zap size={20} className="fill-brand" />
                                            </div>
                                            <div>
                                                <h4 className="text-xs md:text-sm font-bold text-gray-900">Activer les commandes de gros (B2B)</h4>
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
                                            <label className="block text-[10px] md:text-xs font-bold text-gray-700 uppercase tracking-wider">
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
                                            <p className="text-[9px] md:text-[10px] text-gray-500 font-normal">
                                                Les acheteurs devront atteindre ce montant d&apos;achat dans votre boutique pour passer une commande avec tarifs grossistes.
                                            </p>
                                        </div>
                                    )}

                                    {/* Alerte de stock bas */}
                                    <div className="p-4 bg-gray-50 rounded-2xl border border-gray-100 space-y-2">
                                        <label className="block text-[10px] md:text-xs font-bold text-gray-700 uppercase tracking-wider">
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
                                        <p className="text-[9px] md:text-[10px] text-gray-500 font-normal">
                                            Sous ce nombre d&apos;unités, un produit est signalé « stock bas » dans vos notifications et le POS. Modifiable produit par produit depuis la fiche produit. Vide = 10 unités.
                                        </p>
                                    </div>
                                </div>
                            </div>

                        </div>
                    )}

                    {activeTab === 'user' && (
                        <div className="space-y-8 md:space-y-12 animate-in fade-in slide-in-from-right-4 duration-300">
                            {/* Profile Header Card */}
                            <div className="relative p-6 md:p-10 bg-gradient-to-br from-brand to-[#ff8c52] rounded-[32px] md:rounded-[48px] overflow-hidden shadow-2xl shadow-orange-100 flex flex-col md:flex-row items-center gap-6 md:gap-10">
                                <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full -mr-20 -mt-20 blur-3xl" />
                                <div className="absolute bottom-0 left-0 w-48 h-48 bg-black/10 rounded-full -ml-20 -mb-20 blur-2xl" />
                                
                                <div className="relative z-10 group">
                                    <div className="w-28 h-28 md:w-36 md:h-36 rounded-[32px] md:rounded-[42px] overflow-hidden border-4 border-white/30 shadow-2xl transform group-hover:scale-[1.02] transition-all duration-500">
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

                                <div className="relative z-10 flex-grow text-center md:text-left space-y-1 md:space-y-2">
                                    <h2 className="text-2xl md:text-4xl font-bold text-white tracking-tight">{profileName || 'Gérant'}</h2>
                                    <p className="text-white/80 text-xs md:text-base font-normal flex items-center justify-center md:justify-start gap-2">
                                        <Mail size={14} className="md:size-4" /> {userEmail}
                                    </p>
                                </div>
                            </div>

                            <div className="max-w-2xl mx-auto w-full space-y-8">
                                {/* Identity Section */}
                                <section>
                                    <div className="flex items-center gap-3 mb-6">
                                        <div className="p-2 bg-orange-50 rounded-xl text-brand">
                                            <User size={20} />
                                        </div>
                                        <h3 className="text-xs md:text-sm font-bold text-gray-900 uppercase tracking-widest leading-none">Identité Personnelle</h3>
                                    </div>
                                    
                                    <div className="bg-gray-50/50 p-6 md:p-10 rounded-[32px] border border-gray-100 space-y-8">
                                        <div className="space-y-3">
                                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Nom Complet</label>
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
                                            className="w-full py-4.5 bg-brand text-white rounded-2xl text-sm font-bold shadow-xl shadow-orange-100/50 hover:bg-[#d55a20] transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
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
                                    className="flex items-center gap-1.5 px-3 py-2 bg-brand text-white rounded-lg md:rounded-xl text-[10px] md:text-xs font-bold shadow-lg shadow-orange-100 hover:bg-[#d55a20] transition-all active:scale-95 whitespace-nowrap"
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
                                        <div key={member.id} className="p-3.5 md:p-5 bg-gray-50 border border-gray-100 rounded-xl md:rounded-3xl group relative hover:bg-white hover:shadow-xl hover:shadow-orange-100/20 transition-all">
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
                                                     <h4 className="font-bold text-gray-900 text-xs md:text-sm tracking-tight truncate pr-6">{(member as unknown as { fullName?: string; email?: string }).fullName || (member as unknown as { fullName?: string; email?: string }).email || member.userId?.slice(0, 8)}</h4>
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                        <span className={`text-[8px] md:text-[9px] font-bold px-1.5 md:px-2 py-0.5 rounded-full ${member.role === 'OWNER' ? 'bg-purple-100 text-purple-600' : 'bg-orange-100 text-brand'}`}>
                                                            {member.role}
                                                        </span>
                                                        <span className="text-[9px] md:text-[10px] text-gray-400 font-semibold flex items-center gap-1 truncate">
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

                    {activeTab === 'promos' && (
                        <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
                            <section>
                                <SectionHeader title="Campagnes Promotionnelles" icon={<Tag />} />
                                <p className="text-gray-500 text-xs md:text-sm mb-6 leading-relaxed">
                                    Créez des codes promo uniques pour fidéliser vos clients et booster vos ventes en ligne.
                                </p>
                                
                                <div className="bg-gray-50 rounded-2xl md:rounded-3xl p-4 md:p-6 border border-gray-100 mb-8 shadow-sm">
                                    <h4 className="font-bold text-xs md:text-sm mb-4 flex items-center gap-2 uppercase tracking-tight">
                                        <Plus size={16} className="text-brand" /> Nouveau Code
                                    </h4>
                                    <div className="flex flex-col md:flex-row gap-3">
                                        <input
                                            type="text"
                                            value={newCouponCode}
                                            onChange={e => setNewCouponCode(e.target.value)}
                                            placeholder="Code (ex: BIENVENUE20)"
                                            className="flex-grow px-4 py-2.5 bg-white border border-gray-100 rounded-xl md:rounded-2xl font-bold text-xs md:text-sm uppercase focus:ring-2 focus:ring-brand/10 outline-none"
                                        />
                                        <div className="w-full md:w-32 relative">
                                            <input
                                                type="number" min="1" max="100"
                                                value={newCouponDiscount}
                                                onChange={e => setNewCouponDiscount(Number(e.target.value))}
                                                className="w-full px-4 py-2.5 bg-white border border-gray-100 rounded-xl md:rounded-2xl font-bold text-xs md:text-sm focus:ring-2 focus:ring-brand/10 outline-none"
                                            />
                                            <span className="absolute right-8 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold">%</span>
                                        </div>
                                        <button
                                            onClick={handleAddCoupon}
                                            disabled={!newCouponCode.trim() || loadingCoupons}
                                            className="px-6 py-2.5 bg-brand text-white rounded-xl md:rounded-2xl font-bold text-xs md:text-sm shadow-xl shadow-orange-100 hover:bg-[#d55a20] disabled:opacity-50 whitespace-nowrap flex items-center justify-center gap-2 active:scale-95 transition-all"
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
                                            <div key={coupon.id || coupon.code} className="flex items-center justify-between p-3.5 md:p-5 bg-white rounded-xl md:rounded-[28px] border border-gray-100 shadow-sm hover:shadow-lg hover:border-orange-50 transition-all">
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
                                                        <span className="font-bold text-xs md:text-sm uppercase tracking-tighter text-gray-900">{coupon.code}</span>
                                                        <div className="flex items-center gap-2 mt-0.5">
                                                            <span className="bg-orange-50 text-brand text-[9px] md:text-[10px] font-bold px-1.5 py-0.5 rounded-lg">-{coupon.discount_pct}%</span>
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
                                
                                <div className="p-4 bg-orange-50/50 rounded-2xl md:rounded-3xl border border-orange-100/50 flex gap-3 mt-8">
                                    <ShieldCheck size={18} className="text-brand flex-shrink-0" />
                                     <p className="text-brand text-[10px] md:text-xs font-normal leading-relaxed">
                                         <strong>Conseil :</strong> Les codes promo sont sensibles à la casse. Vos clients verront ces remises s&apos;appliquer automatiquement s&apos;ils saisissent le code correspondant dans leur panier.
                                     </p>
                                </div>
                            </section>
                        </div>
                    )}
                </div>
            </div>

            {isStaffModalOpen && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[95vh] border border-white/20 animate-in zoom-in-95 duration-300">
                        <div className="p-6 md:p-8 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                            <div>
                                <h2 className="text-xl md:text-2xl font-bold text-gray-900 tracking-tight">Nouvel Employé</h2>
                                <p className="text-xs text-gray-500 mt-1">Ajoutez un membre de votre équipe à cette boutique.</p>
                            </div>
                            <button onClick={() => setIsStaffModalOpen(false)} className="text-gray-400 hover:text-gray-600 p-2 hover:bg-white rounded-xl transition-all"><X size={24} /></button>
                        </div>
                        <form onSubmit={handleSubmitStaff} className="p-6 md:p-8 space-y-5 md:space-y-6 overflow-y-auto custom-scrollbar">
                            <div className="space-y-1.5">
                                <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-widest px-1">Email de l&apos;employé</label>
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
                                    <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-widest px-1">Attribuer à la boutique</label>
                                    <div className="relative group">
                                        <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-brand transition-colors" size={18} />
                                        <select
                                            value={selectedStoreId}
                                            onChange={e => setSelectedStoreId(e.target.value)}
                                            className="w-full pl-12 pr-4 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl text-sm font-bold focus:ring-4 focus:ring-brand/10 focus:bg-white outline-none appearance-none cursor-pointer transition-all shadow-inner"
                                        >
                                            {stores.map(s => <option key={s.id} value={s.id}>{s.settings.name}</option>)}
                                        </select>
                                        <ChevronRight className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 rotate-90 pointer-events-none" size={18} />
                                    </div>
                                </div>
                            )}

                            <div>
                                 <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3 px-1">Niveau d&apos;accès (Rôle)</label>
                                <div className="p-4 bg-orange-50 border-2 border-brand rounded-2xl flex items-center justify-between shadow-lg shadow-orange-100/50">
                                    <div>
                                        <span className="font-bold text-sm text-brand">VENDEUR (SELLER)</span>
                                        <p className="text-[10px] text-brand/70 font-semibold mt-0.5">Accès au POS, commandes et inventaire.</p>
                                    </div>
                                    <ShieldCheck size={24} className="text-brand" />
                                </div>
                            </div>

                            <div className="flex gap-3 pt-6">
                                <button
                                    type="button" onClick={() => setIsStaffModalOpen(false)}
                                    className="flex-grow py-4 border-2 border-gray-100 rounded-2xl font-bold text-sm text-gray-400 hover:bg-gray-50 hover:text-gray-600 transition-all active:scale-95"
                                >
                                    Annuler
                                </button>
                                <button
                                    type="submit" disabled={isSubmittingStaff}
                                    className="flex-grow py-4 bg-brand text-white font-bold rounded-2xl shadow-2xl shadow-orange-100 hover:bg-[#d55a20] disabled:opacity-50 transition-all active:scale-95 flex items-center justify-center gap-2"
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
