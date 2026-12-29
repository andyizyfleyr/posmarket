'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CreditCard,
  Loader2,
  Save,
  ShieldCheck,
  Truck,
  Smartphone,
  Wallet,
  Info,
  ChevronRight,
  X,
  CheckCircle2,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import {
  fetchStorePaymentSettingsAction,
  saveStorePaymentMethodAction,
} from '@/app/actions/storePayments';
import type {
  PublicStorePaymentConfig,
  StorePaymentMethodView,
  StorePaymentProvider,
  StorePaymentSecretPayload,
} from '@/lib/store-payments';
import type { NotificationType } from '@/types';

interface Props {
  storeId: string;
  notify?: (message: string, type: NotificationType, title?: string) => void;
}

type Draft = {
  enabled: boolean;
  env: 'sandbox' | 'live';
  publicKey: string;
  instructions: string;
  privateKey: string;
  secretKey: string;
  apiKey: string;
  shopId: string;
  webhookSecret: string;
  /** SasPay : `platform` = la plateforme encaisse (défaut), `store` = ma clé. */
  saspayOwner: 'platform' | 'store';
};

/** Métadonnées d'affichage des moyens proposés (USSD retiré). */
const PROVIDER_META: Partial<Record<
  StorePaymentProvider,
  {
    icon: React.ReactNode;
    shortLabel: string;
    secretFields: Array<{ key: keyof StorePaymentSecretPayload; label: string; placeholder: string }>;
  }
>> = {
  cod: {
    icon: <Truck size={20} />,
    shortLabel: 'Espèces',
    secretFields: [],
  },
  kkiapay: {
    icon: <Smartphone size={20} />,
    shortLabel: 'Mobile Money / carte',
    secretFields: [
      { key: 'privateKey', label: 'Clé privée', placeholder: 'sk_live_…' },
      { key: 'secretKey', label: 'Clé secrète', placeholder: 'sk_live_…' },
    ],
  },
  fedapay: {
    icon: <Smartphone size={20} />,
    shortLabel: 'Mobile Money / carte',
    secretFields: [
      { key: 'secretKey', label: 'Clé secrète', placeholder: 'sk_live_…' },
    ],
  },
  feexpay: {
    icon: <Wallet size={20} />,
    shortLabel: 'Mobile Money / carte',
    secretFields: [
      { key: 'apiKey', label: 'Clé API', placeholder: 'fp_…' },
    ],
  },
  saspay: {
    icon: <ShieldCheck size={20} />,
    shortLabel: 'Mobile Money / carte (guichet hébergé)',
    secretFields: [],
  },
};

const PROVIDER_ORDER: StorePaymentProvider[] = ['cod', 'kkiapay', 'fedapay', 'feexpay', 'saspay'];

function draftFromView(view: StorePaymentMethodView): Draft {
  return {
    enabled: view.enabled,
    env: view.config.env === 'sandbox' ? 'sandbox' : 'live',
    publicKey: view.config.publicKey || '',
    instructions: view.config.instructions || '',
    shopId: view.config.shopId || '',
    privateKey: '',
    secretKey: '',
    apiKey: '',
    webhookSecret: '',
    saspayOwner: view.config.saspayOwner === 'store' ? 'store' : 'platform',
  };
}

const inputCls =
  'w-full px-4 py-2.5 bg-gray-50 border border-gray-100 rounded-xl text-xs md:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand/20 focus:bg-white transition-all';

const DEFAULT_LABELS: Partial<Record<StorePaymentProvider, string>> = {
  cod: 'Paiement à la livraison',
  kkiapay: 'Kkiapay',
  fedapay: 'FedaPay',
  feexpay: 'FeexPay',
  saspay: 'SasPay',
};

const emptyView = (provider: StorePaymentProvider): StorePaymentMethodView => ({
  provider,
  label: DEFAULT_LABELS[provider] || provider,
  enabled: false,
  config: { env: 'live' },
  hasSecret: false,
  keyHint: null,
});

export function StorePaymentsSettings({ storeId, notify }: Props) {
  const [methods, setMethods] = useState<StorePaymentMethodView[]>([]);
  const [drafts, setDrafts] = useState<Partial<Record<StorePaymentProvider, Draft>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<StorePaymentProvider | null>(null);
  const [openProvider, setOpenProvider] = useState<StorePaymentProvider | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!storeId) {
      setLoading(false);
      setMethods([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchStorePaymentSettingsAction(storeId);
      if (res.success && res.methods && res.methods.length > 0) {
        setMethods(res.methods);
        setDrafts(
          Object.fromEntries(res.methods.map((m) => [m.provider, draftFromView(m)])),
        );
      } else {
        // Affichage dégradé : on propose quand même les 3 moyens par défaut
        // pour que le vendeur puisse les activer et enregistrer ses clés.
        const defaults = PROVIDER_ORDER.map(emptyView);
        setMethods(defaults);
        setDrafts(
          Object.fromEntries(defaults.map((m) => [m.provider, draftFromView(m)])),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Échap ferme la popup ; on verrouille le défilement de l’arrière-plan.
  useEffect(() => {
    if (!openProvider) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenProvider(null);
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [openProvider]);

  const update = (provider: StorePaymentProvider, patch: Partial<Draft>) => {
    setDrafts((prev) => ({
      ...prev,
      [provider]: { ...(prev[provider] || draftFromView(methods.find((m) => m.provider === provider) || emptyView(provider))), ...patch },
    }));
  };

  const openEditor = (provider: StorePaymentProvider) => {
    setModalError(null);
    setOpenProvider(provider);
  };

  const save = async () => {
    const provider = openProvider;
    if (!provider) return;
    const draft = drafts[provider];
    if (!draft) return;
    setSaving(provider);
    setModalError(null);
    try {
      const secrets: StorePaymentSecretPayload = {};
      if (draft.privateKey.trim()) secrets.privateKey = draft.privateKey.trim();
      if (draft.secretKey.trim()) secrets.secretKey = draft.secretKey.trim();
      if (draft.apiKey.trim()) secrets.apiKey = draft.apiKey.trim();
      if (draft.webhookSecret.trim()) secrets.webhookSecret = draft.webhookSecret.trim();

      const config: PublicStorePaymentConfig = {
        env: draft.env === 'sandbox' ? 'sandbox' : 'live',
      };
      if (draft.publicKey.trim()) config.publicKey = draft.publicKey.trim();
      if (draft.shopId.trim()) config.shopId = draft.shopId.trim();
      if (draft.instructions.trim()) config.instructions = draft.instructions.trim();
      // SasPay : le choix du porteur est public (aucun secret) et vaut défaut
      // « plateforme » ; on l'écrit toujours pour rendre le choix réversible.
      if (provider === 'saspay') config.saspayOwner = draft.saspayOwner === 'store' ? 'store' : 'platform';

      const res = await saveStorePaymentMethodAction(storeId, provider, {
        enabled: draft.enabled,
        config,
        secrets,
      });
      if (res.success) {
        if (notify) notify('Moyen de paiement enregistré.', 'success');
        setOpenProvider(null);
        await load();
      } else {
        setModalError(res.error || 'Enregistrement impossible.');
        if (notify) notify(res.error || 'Enregistrement impossible.', 'error');
      }
    } finally {
      setSaving(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-gray-400">
        <Loader2 size={22} className="animate-spin spinner-always" />
      </div>
    );
  }

  if (!storeId) {
    return (
      <p className="text-xs md:text-sm text-gray-500 font-semibold">
        Créez d’abord votre boutique pour configurer ses moyens de paiement.
      </p>
    );
  }

  const enabledCount = methods.filter((m) => m.enabled).length;
  const activeMethod = openProvider ? methods.find((m) => m.provider === openProvider) || null : null;
  const activeDraft = openProvider ? drafts[openProvider] : undefined;
  const activeMeta = openProvider ? PROVIDER_META[openProvider] : null;
  const needsPublicKey = openProvider === 'kkiapay' || openProvider === 'fedapay';
  const needsShopId = openProvider === 'feexpay';
  const isSaspay = openProvider === 'saspay';
  // SasPay n'a pas de secret à saisir quand la plateforme encaisse.
  const usesOwnSaspayKey = isSaspay && (activeDraft?.saspayOwner || 'platform') === 'store';
  const needsVendorSecret = !isSaspay || usesOwnSaspayKey;
  const isOnline =
    openProvider === 'kkiapay' ||
    openProvider === 'fedapay' ||
    openProvider === 'feexpay' ||
    isSaspay;

  return (
    <div className="space-y-5 md:space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2 md:p-2.5 bg-brand rounded-xl md:rounded-2xl text-white shrink-0">
            <CreditCard size={16} className="md:size-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs md:text-sm font-semibold text-gray-900 uppercase tracking-widest leading-tight">
              Moyens de paiement
            </h3>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 pl-11 sm:pl-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#f5f5f5] border border-[#e5e5e5] text-[10px] md:text-[10px] font-semibold text-brand uppercase tracking-wider">
            <ShieldCheck size={12} />
            Production par défaut
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-gray-50 border border-gray-100 text-[10px] md:text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
            {enabledCount} actif{enabledCount > 1 ? 's' : ''}
          </span>
        </div>
      </div>

      {/* Liste des moyens */}
      <div className="grid grid-cols-1 gap-2.5 md:gap-3">
        {methods.map((method) => {
          const meta = PROVIDER_META[method.provider];
          if (!meta) return null;
          const isActive = method.enabled;
          const online =
            method.provider === 'kkiapay' ||
            method.provider === 'fedapay' ||
            method.provider === 'feexpay' ||
            method.provider === 'saspay';
          const platformSaspay =
            method.provider === 'saspay' && method.config.saspayOwner !== 'store';
          return (
            <button
              key={method.provider}
              type="button"
              onClick={() => openEditor(method.provider)}
              className={`group flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-2xl border text-left transition-all active:scale-[0.99] ${
                isActive
                  ? 'border-brand/30 bg-[#f5f5f5]/40 hover:border-brand/50 hover:shadow-md hover:shadow-black/5'
                  : 'border-gray-100 bg-gray-50/50 hover:border-gray-200 hover:bg-white hover:shadow-md hover:shadow-gray-100'
              }`}
            >
              <div
                className={`w-11 h-11 md:w-12 md:h-12 rounded-xl md:rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                  isActive
                    ? 'bg-brand text-white shadow-lg shadow-black/10'
                    : 'bg-white border border-gray-100 text-gray-400 group-hover:text-brand'
                }`}
              >
                {meta.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px] md:text-[13px] font-semibold text-gray-900 break-words sm:truncate">{method.label}</p>
                  {method.config.env === 'sandbox' && (
                    <span className="inline-flex items-center gap-1 text-[10px] md:text-[10px] font-semibold uppercase tracking-wider text-amber-700 bg-amber-100 border border-amber-200 rounded-full px-1.5 py-0.5">
                      Sandbox
                    </span>
                  )}
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 text-[10px] md:text-[10px] font-semibold uppercase tracking-wider text-green-700 bg-green-100 border border-green-200 rounded-full px-1.5 py-0.5">
                      <CheckCircle2 size={9} /> Actif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] md:text-[10px] font-semibold uppercase tracking-wider text-gray-500 bg-gray-100 border border-gray-200 rounded-full px-1.5 py-0.5">
                      Inactif
                    </span>
                  )}
                </div>
                <p className="text-[10px] md:text-[10px] text-gray-400 md:text-gray-500 font-medium leading-snug mt-1">
                  {meta.shortLabel}
                  {platformSaspay
                    ? <> · <span className="text-gray-600">Compte plateforme</span></>
                    : online && (method.hasSecret
                      ? <> · <span className="text-green-600">Clés{method.keyHint ? ` ${method.keyHint}` : ''}</span></>
                      : ' · Aucune clé')}
                </p>
              </div>
              <span className="flex items-center gap-1 text-[10px] md:text-[10px] font-semibold text-gray-400 group-hover:text-brand uppercase tracking-wider shrink-0">
                <span className="hidden sm:inline">Configurer</span>
                <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Note de bas de page */}
      <div className="p-4 bg-[#f5f5f5]/50 rounded-2xl border border-[#e5e5e5]/50 flex gap-3">
        <Info size={18} className="text-brand flex-shrink-0" />
        <p className="text-brand text-[10px] md:text-xs font-normal leading-relaxed">
          <strong>Conseil :</strong> activez au moins le paiement à la livraison.
        </p>
      </div>

      {/* Popup de configuration */}
      {openProvider && activeMethod && activeDraft && activeMeta && (
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/40 backdrop-blur-md animate-in fade-in duration-300"
          onClick={() => setOpenProvider(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Configurer ${activeMethod.label}`}
        >
          <div
            className="bg-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[96vh] sm:max-h-[92vh] border border-white/20 animate-in slide-in-from-bottom sm:zoom-in-95 duration-300"
            onClick={(event) => event.stopPropagation()}
          >
            {/* En-tête de la popup */}
            <div className="p-4 md:p-6 border-b border-gray-100 flex items-center gap-3 bg-gray-50/60">
              <div className={`w-11 h-11 md:w-12 md:h-12 rounded-xl md:rounded-2xl flex items-center justify-center shrink-0 ${activeDraft.enabled ? 'bg-brand text-white' : 'bg-white border border-gray-100 text-gray-400'}`}>
                {activeMeta.icon}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm md:text-base font-semibold text-gray-900 break-words sm:truncate">{activeMethod.label}</h2>
              </div>
              <button
                onClick={() => setOpenProvider(null)}
                className="text-gray-400 hover:text-gray-600 p-2 hover:bg-white rounded-xl transition-all shrink-0"
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Corps */}
            <div className="p-4 md:p-6 space-y-4 md:space-y-5 overflow-y-auto custom-scrollbar">
              {/* Interrupteur Activer */}
              <label className="flex items-center justify-between gap-4 p-3 md:p-4 rounded-2xl border border-gray-100 bg-gray-50/60 cursor-pointer select-none">
                <div className="min-w-0">
                  <p className="text-[11px] md:text-xs font-semibold text-gray-900">Activer ce moyen</p>
                </div>
                <span className="relative inline-flex items-center shrink-0">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={activeDraft.enabled}
                    onChange={(e) => update(openProvider, { enabled: e.target.checked })}
                  />
                  <div className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-brand transition-colors after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white"></div>
                </span>
              </label>

              {activeDraft.enabled && isOnline && (
                <div className="grid grid-cols-1 gap-3 md:gap-4">
                  <div>
                    <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">Mode</label>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-gray-100 border border-gray-100">
                      {(['live', 'sandbox'] as const).map((mode) => {
                        const selected = (activeDraft.env || 'live') === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => update(openProvider, { env: mode })}
                            className={`py-2 rounded-xl text-[10px] md:text-[11px] font-semibold transition-all active:scale-95 ${
                              selected
                                ? mode === 'live'
                                  ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                                  : 'bg-amber-400 text-amber-950 shadow-sm border border-amber-500'
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                          >
                            {mode === 'live' ? 'Production' : 'Sandbox (tests)'}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1 text-[10px] md:text-[10px] font-semibold leading-snug text-gray-400">
                      {activeDraft.env === 'sandbox'
                        ? 'Aucune vraie transaction. Clés de test requises ; clés live refusées.'
                        : 'Encaissements réels. Clés live requises ; clés de test refusées.'}
                    </p>
                  </div>
                  {isSaspay && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">
                        Qui encaisse ?
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 rounded-2xl bg-gray-100 border border-gray-100">
                        {([
                          { key: 'platform' as const, label: 'Compte PosMarket', hint: 'Rien à saisir' },
                          { key: 'store' as const, label: 'Mon compte SasPay', hint: 'Ma clé' },
                        ]).map((choice) => {
                          const selected = (activeDraft.saspayOwner || 'platform') === choice.key;
                          return (
                            <button
                              key={choice.key}
                              type="button"
                              onClick={() => update(openProvider, { saspayOwner: choice.key })}
                              className={`px-2 py-2 rounded-xl text-[10px] md:text-[11px] font-semibold transition-all active:scale-95 ${
                                selected
                                  ? 'bg-white text-gray-900 shadow-sm border border-gray-200'
                                  : 'text-gray-500 hover:text-gray-700'
                              }`}
                            >
                              {choice.label}
                              <span className="block text-[9px] font-semibold uppercase tracking-wider text-gray-400">
                                {choice.hint}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1 text-[10px] md:text-[10px] font-semibold leading-snug text-gray-400">
                        {usesOwnSaspayKey
                          ? 'Les paiements arrivent sur votre compte SasPay. Votre clé est chiffrée et jamais renvoyée au navigateur.'
                          : 'Les paiements arrivent sur le compte SasPay de PosMarket, qui vous reverse le montant. Aucune clé à saisir.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
              {activeDraft.enabled && (
                <div className="grid grid-cols-1 gap-3 md:gap-4">
                  {needsPublicKey && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">Clé publique</label>
                      <input
                        className={inputCls}
                        value={activeDraft.publicKey}
                        onChange={(e) => update(openProvider, { publicKey: e.target.value })}
                        placeholder={activeDraft.env === 'sandbox' ? 'pk_test_…' : 'pk_live_…'}
                        autoComplete="off"
                      />
                    </div>
                  )}
                  {usesOwnSaspayKey && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">
                        Clé API SasPay
                        {activeMethod.hasSecret && (
                          <span className="normal-case font-semibold text-green-600"> · enregistrée{activeMethod.keyHint ? ` (${activeMethod.keyHint})` : ''}</span>
                        )}
                      </label>
                      <input
                        type="password"
                        className={inputCls}
                        value={activeDraft.apiKey}
                        onChange={(e) => update(openProvider, { apiKey: e.target.value })}
                        placeholder={
                          activeMethod.hasSecret
                            ? 'Laisser vide pour conserver'
                            : activeDraft.env === 'sandbox'
                              ? 'sk_test_…'
                              : 'sk_live_…'
                        }
                        autoComplete="off"
                      />
                    </div>
                  )}
                  {needsShopId && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">Identifiant boutique (Shop ID)</label>
                      <input
                        className={inputCls}
                        value={activeDraft.shopId}
                        onChange={(e) => update(openProvider, { shopId: e.target.value })}
                        placeholder="Ex : 664f2a6a9b1c2d3e4f5a6b7c"
                        autoComplete="off"
                      />
                    </div>
                  )}
                  {activeMeta.secretFields.map((field) => (
                    <div key={field.key}>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">
                        {field.label}
                        {activeMethod.hasSecret && (
                          <span className="normal-case font-semibold text-green-600"> · enregistré{activeMethod.keyHint ? ` (${activeMethod.keyHint})` : ''}</span>
                        )}
                      </label>
                      <input
                        type="password"
                        className={inputCls}
                        value={activeDraft[field.key] || ''}
                        onChange={(e) => update(openProvider, { [field.key]: e.target.value } as Partial<Draft>)}
                        placeholder={activeMethod.hasSecret
                          ? 'Laisser vide pour conserver'
                          : openProvider === 'feexpay'
                            ? activeDraft.env === 'sandbox'
                              ? 'test_key_…'
                              : 'fp_…'
                            : activeDraft.env === 'sandbox'
                              ? field.placeholder.replace('_live_', '_test_')
                              : field.placeholder}
                        autoComplete="off"
                      />
                    </div>
                  ))}
                  {needsVendorSecret && isOnline && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">
                        Secret webhook{' '}
                        <span className="normal-case font-semibold text-gray-400">
                          {isSaspay ? '(fourni par SasPay à la création du webhook)' : '(facultatif)'}
                        </span>
                      </label>
                      <input
                        type="password"
                        className={inputCls}
                        value={activeDraft.webhookSecret}
                        onChange={(e) => update(openProvider, { webhookSecret: e.target.value })}
                        placeholder={activeMethod.hasSecret
                          ? 'Laisser vide pour conserver'
                          : activeDraft.env === 'sandbox'
                            ? 'wh_test_…'
                            : 'wh_live_…'}
                        autoComplete="off"
                      />
                    </div>
                  )}
                  {openProvider === 'feexpay' && (
                    <div className="flex items-start gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-100 text-amber-800 text-[10px] md:text-[10px] font-semibold leading-snug">
                      <Info size={13} className="shrink-0 mt-0.5" />
                      Le SDK FeexPay officiel reçoit la clé API côté navigateur (flux recommandé par
                      FeexPay, comme pour l’abonnement plateforme). Vos versements restent protégés
                      par votre compte FeexPay : régénérez la clé depuis votre dashboard si elle est
                      compromise.
                    </div>
                  )}
                  {openProvider === 'cod' && (
                    <div>
                      <label className="block text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1 md:mb-1.5">Instructions (optionnel)</label>
                      <input
                        className={inputCls}
                        value={activeDraft.instructions}
                        onChange={(e) => update(openProvider, { instructions: e.target.value })}
                        placeholder="Ex : Payez en espèces à la réception"
                      />
                    </div>
                  )}
                </div>
              )}

              {modalError && (
                <div className="flex items-start gap-2 p-3 rounded-2xl bg-red-50 border border-red-100 text-red-600 text-[10px] md:text-xs font-semibold leading-snug">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  {modalError}
                </div>
              )}
            </div>

            {/* Pied de la popup */}
            <div className="p-3 md:p-4 border-t border-gray-100 bg-white flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[10px] md:text-[10px] font-semibold text-gray-400 min-w-0">
                <KeyRound size={11} className="shrink-0 text-green-500" />
                <span className="break-words sm:truncate">Secrets chiffrés</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setOpenProvider(null)}
                  className="px-4 py-2.5 md:px-5 md:py-3 border border-gray-200 rounded-xl font-semibold text-[10px] md:text-xs text-gray-500 hover:bg-gray-50 hover:text-gray-700 transition-all active:scale-95"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving === openProvider}
                  className="flex items-center gap-1.5 px-4 py-2.5 md:px-5 md:py-3 bg-brand text-white rounded-xl text-[10px] md:text-xs font-semibold shadow-lg shadow-black/10 hover:bg-brand-hover disabled:opacity-50 transition-all active:scale-95"
                >
                  {saving === openProvider ? <Loader2 size={14} className="animate-spin spinner-always" /> : <Save size={14} />}
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default StorePaymentsSettings;
