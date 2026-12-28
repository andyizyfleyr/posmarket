'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MapPin,
  Package,
  Plus,
  Save,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  deleteDeliveryZoneAction,
  fetchStoreDeliveryAction,
  saveDeliveryZoneAction,
  saveStoreDeliverySettingsAction,
  type DeliverySettingsView,
  type DeliveryZoneView,
} from '@/app/actions/delivery';
import { COUNTRIES } from '@/constants/countries';
import type { NotificationType } from '@/types';

interface Props {
  storeId: string;
  notify?: (message: string, type: NotificationType, title?: string) => void;
}

type ZoneDraft = {
  id: string;
  countryCode: string;
  city: string;
  fee: string;
  minOrder: string;
  etaMin: string;
  etaMax: string;
};

const EMPTY_DRAFT: ZoneDraft = {
  id: '',
  countryCode: 'BJ',
  city: '',
  fee: '',
  minOrder: '',
  etaMin: '',
  etaMax: '',
};

const formatMoney = (value: number) =>
  `${new Intl.NumberFormat('fr-FR').format(Math.round(value))} F`;

/** « 90 min » plutôt que « 1,5 h » : les vendeurs raisonnent en minutes. */
const formatDelay = (min: number | null, max: number | null) => {
  if (min === null && max === null) return 'Délai par défaut';
  if (min !== null && max !== null) return `${min} – ${max} min`;
  return `${min ?? max} min`;
};

/**
 * Onglet « Livraison » des réglages vendeur.
 *
 * Trois idées simples :
 *  1. par défaut, on ne livre pas — c'est le vendeur qui ouvre la livraison ;
 *  2. le prix se règle **par ville**, parce que c'est ainsi que les vendeurs
 *     calculent (une course Cotonou ≠ une course Porto-Novo) ;
 *  3. tant qu'aucune ville n'est ajoutée, l'acheteur ne voit que le retrait.
 */
export function StoreDeliverySettings({ storeId, notify }: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingZone, setSavingZone] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<DeliverySettingsView | null>(null);
  const [zones, setZones] = useState<DeliveryZoneView[]>([]);
  const [draft, setDraft] = useState<ZoneDraft>(EMPTY_DRAFT);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchStoreDeliveryAction(storeId);
      if (!result.success) {
        setError(result.error || 'Chargement impossible.');
        return;
      }
      setSettings(result.settings || null);
      setZones(result.zones || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeZones = useMemo(() => zones.filter((zone) => zone.isActive).length, [zones]);

  const patch = (values: Partial<DeliverySettingsView>) => {
    setSettings((current) => (current ? { ...current, ...values } : current));
  };

  const handleSave = async () => {
    if (!settings || saving) return;
    setSaving(true);
    try {
      const result = await saveStoreDeliverySettingsAction(storeId, {
        pickupEnabled: settings.pickupEnabled,
        deliveryEnabled: settings.deliveryEnabled,
        prepTimeMin: settings.prepTimeMin,
        etaMin: settings.etaMin,
        etaMax: settings.etaMax,
        freeAbove: settings.freeAbove,
        instructions: settings.instructions,
        codMax: settings.codMax,
      });
      if (!result.success) {
        notify?.(result.error || 'Enregistrement impossible', 'error');
        return;
      }
      notify?.('Réglages de livraison enregistrés', 'success');
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Enregistrement impossible', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveZone = async () => {
    if (savingZone) return;
    const city = draft.city.trim();
    if (!city) {
      notify?.('Indiquez la ville desservie.', 'error');
      return;
    }
    const fee = Number(draft.fee.replace(',', '.'));
    if (!Number.isFinite(fee) || fee < 0) {
      notify?.('Indiquez un tarif de livraison valide.', 'error');
      return;
    }
    setSavingZone(true);
    try {
      const result = await saveDeliveryZoneAction(storeId, {
        id: draft.id || undefined,
        city,
        countryCode: draft.countryCode,
        fee,
        minOrder: draft.minOrder ? Number(draft.minOrder.replace(',', '.')) : null,
        etaMin: draft.etaMin ? Number(draft.etaMin) : null,
        etaMax: draft.etaMax ? Number(draft.etaMax) : null,
        isActive: true,
      });
      if (!result.success) {
        notify?.(result.error || 'Enregistrement impossible', 'error');
        return;
      }
      notify?.(draft.id ? 'Zone mise à jour' : 'Zone ajoutée', 'success');
      setDraft(EMPTY_DRAFT);
      await load();
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Enregistrement impossible', 'error');
    } finally {
      setSavingZone(false);
    }
  };

  const handleToggleZone = async (zone: DeliveryZoneView) => {
    try {
      const result = await saveDeliveryZoneAction(storeId, {
        id: zone.id,
        city: zone.city,
        countryCode: zone.countryCode,
        fee: zone.fee,
        minOrder: zone.minOrder,
        etaMin: zone.etaMin,
        etaMax: zone.etaMax,
        isActive: !zone.isActive,
      });
      if (!result.success) {
        notify?.(result.error || 'Modification impossible', 'error');
        return;
      }
      setZones((current) =>
        current.map((entry) =>
          entry.id === zone.id ? { ...entry, isActive: !zone.isActive } : entry,
        ),
      );
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Modification impossible', 'error');
    }
  };

  const handleDeleteZone = async (zone: DeliveryZoneView) => {
    if (!window.confirm(`Supprimer la livraison à ${zone.city} ?`)) return;
    try {
      const result = await deleteDeliveryZoneAction(storeId, zone.id);
      if (!result.success) {
        notify?.(result.error || 'Suppression impossible', 'error');
        return;
      }
      setZones((current) => current.filter((entry) => entry.id !== zone.id));
      notify?.('Zone supprimée', 'info');
    } catch (err) {
      notify?.(err instanceof Error ? err.message : 'Suppression impossible', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-stone-500">
        <Loader2 size={16} className="animate-spin" /> Chargement de la livraison…
      </div>
    );
  }

  if (error || !settings) {
    return (
      <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
        <p className="flex items-center gap-2 font-semibold">
          <AlertCircle size={16} /> {error || 'Réglages indisponibles.'}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-8">
      <header>
        <h2 className="text-base font-semibold tracking-tight text-stone-900 sm:text-lg">
          Livraison
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-stone-500 sm:text-sm">
          Vous décidez comment vos clients reçoivent leurs achats. Les frais de livraison
          sont encaissés <strong>par vous</strong>, au moment de la remise — PosMarket ne
          prend rien dessus.
        </p>
      </header>

      {/* Modes */}
      <section className="space-y-2 sm:space-y-3">
        <ModeCard
          icon={<Store size={18} />}
          title="Retrait en boutique"
          description="Le client passe récupérer sa commande à votre adresse."
          checked={settings.pickupEnabled}
          onChange={(value) => patch({ pickupEnabled: value })}
        />
        <ModeCard
          icon={<Truck size={18} />}
          title="Livraison par mes soins"
          description="Vous (ou votre livreur) déposez la commande chez le client."
          checked={settings.deliveryEnabled}
          onChange={(value) => patch({ deliveryEnabled: value })}
        />
      </section>

      {/* Délais et seuil */}
      <section className="rounded-2xl border border-stone-200/80 bg-stone-50/60 p-3 sm:rounded-3xl sm:p-5">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
          <Clock size={14} /> Délais annoncés au client
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField
            label="Préparation (min)"
            hint="Temps avant le départ du livreur."
            value={settings.prepTimeMin}
            onChange={(value) => patch({ prepTimeMin: value ?? 0 })}
          />
          <NumberField
            label="Délai minimum (min)"
            hint="Vide = 60 min."
            value={settings.etaMin}
            onChange={(value) => patch({ etaMin: value })}
            allowEmpty
          />
          <NumberField
            label="Délai maximum (min)"
            hint="Vide = 120 min."
            value={settings.etaMax}
            onChange={(value) => patch({ etaMax: value })}
            allowEmpty
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-600">
              Livraison offerte à partir de (FCFA)
            </span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={settings.freeAbove ?? ''}
              onChange={(event) =>
                patch({
                  freeAbove: event.target.value === '' ? null : Number(event.target.value),
                })
              }
              placeholder="Ex. 25 000 — vide = jamais offerte"
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-stone-400"
            />
            <span className="mt-1 block text-[11px] text-stone-400">
              Calculé sur le panier après remise, sans les frais de livraison.
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-600">
              Plafond du paiement à la livraison (FCFA)
            </span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              value={settings.codMax || ''}
              onChange={(event) =>
                patch({ codMax: Number(event.target.value) || 0 })
              }
              placeholder="Ex. 100 000 — 0 = pas de plafond"
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-stone-400"
            />
            <span className="mt-1 block text-[11px] text-stone-400">
              Au-delà de ce montant, le client doit payer en ligne. 0 = aucune limite.
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-600">
              Consignes au livreur
            </span>
            <input
              type="text"
              value={settings.instructions ?? ''}
              onChange={(event) => patch({ instructions: event.target.value })}
              placeholder="Ex. appeler à l’arrivée, portail bleu…"
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-stone-400"
            />
          </label>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#2e3236] px-4 text-sm font-semibold text-white transition hover:bg-[#454b52] disabled:opacity-60"
          >
            {saving ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Save size={16} />
            )}
            {saving ? 'Enregistrement…' : 'Enregistrer les réglages'}
          </button>
        </div>
      </section>

      {/* Zones */}
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
              <MapPin size={16} /> Villes livrées
            </h3>
            <p className="mt-0.5 text-[11px] text-stone-400 sm:text-xs">
              {zones.length === 0
                ? 'Aucune ville : la livraison n’est pas proposée aux clients.'
                : `${activeZones} ville${activeZones > 1 ? 's' : ''} active${
                    activeZones > 1 ? 's' : ''
                  } sur ${zones.length}.`}
            </p>
          </div>
        </div>

        {zones.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-stone-200/80">
            <ul className="divide-y divide-stone-100">
              {zones.map((zone) => (
                <li
                  key={zone.id}
                  className={`flex flex-wrap items-center gap-2 px-3 py-2.5 sm:gap-4 sm:px-4 ${
                    zone.isActive ? 'bg-white' : 'bg-stone-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                      {zone.city}
                      <span className="text-[10px] font-medium uppercase tracking-wider text-stone-400">
                        {zone.countryCode}
                      </span>
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500">
                      <span className="font-semibold text-stone-700">
                        {zone.fee === 0 ? 'Offerte' : formatMoney(zone.fee)}
                      </span>
                      <span>·</span>
                      <span>{formatDelay(zone.etaMin, zone.etaMax)}</span>
                      {zone.minOrder ? (
                        <>
                          <span>·</span>
                          <span>Panier min. {formatMoney(zone.minOrder)}</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          id: zone.id,
                          countryCode: zone.countryCode,
                          city: zone.city,
                          fee: String(zone.fee),
                          minOrder: zone.minOrder === null ? '' : String(zone.minOrder),
                          etaMin: zone.etaMin === null ? '' : String(zone.etaMin),
                          etaMax: zone.etaMax === null ? '' : String(zone.etaMax),
                        })
                      }
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                    >
                      Modifier
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleZone(zone)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                        zone.isActive
                          ? 'text-stone-500 hover:bg-stone-100'
                          : 'text-emerald-600 hover:bg-emerald-50'
                      }`}
                    >
                      {zone.isActive ? 'Suspendre' : 'Réactiver'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteZone(zone)}
                      aria-label={`Supprimer ${zone.city}`}
                      className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Formulaire zone */}
        <div className="mt-3 rounded-2xl border border-dashed border-stone-300 bg-white p-3 sm:rounded-3xl sm:p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-stone-500">
            {draft.id ? <CheckCircle2 size={14} /> : <Plus size={14} />}
            {draft.id ? `Modifier ${draft.city}` : 'Ajouter une ville'}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <label className="block lg:col-span-2">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600">Ville</span>
              <input
                type="text"
                value={draft.city}
                onChange={(event) => setDraft({ ...draft, city: event.target.value })}
                placeholder="Cotonou"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-stone-400"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600">Pays</span>
              <select
                value={draft.countryCode}
                onChange={(event) => setDraft({ ...draft, countryCode: event.target.value })}
                className="w-full rounded-xl border border-stone-200 bg-white px-2 py-2 text-sm outline-none focus:border-stone-400"
              >
                {COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600">
                Frais (FCFA)
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={draft.fee}
                onChange={(event) => setDraft({ ...draft, fee: event.target.value })}
                placeholder="1000"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-stone-400"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600">
                Panier min.
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={draft.minOrder}
                onChange={(event) => setDraft({ ...draft, minOrder: event.target.value })}
                placeholder="Facultatif"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm outline-none focus:border-stone-400"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold text-stone-600">
                Délai (min)
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={draft.etaMin}
                  onChange={(event) => setDraft({ ...draft, etaMin: event.target.value })}
                  placeholder="60"
                  className="w-full rounded-xl border border-stone-200 px-2 py-2 text-sm outline-none focus:border-stone-400"
                />
                <span className="text-stone-300">–</span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={draft.etaMax}
                  onChange={(event) => setDraft({ ...draft, etaMax: event.target.value })}
                  placeholder="120"
                  className="w-full rounded-xl border border-stone-200 px-2 py-2 text-sm outline-none focus:border-stone-400"
                />
              </div>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-stone-400">
              <Info size={12} className="mt-0.5 shrink-0" />
              Le tarif s’applique au panier de cette boutique uniquement. Un panier de deux
              boutiques peut donc payer deux livraisons.
            </p>
            <div className="flex gap-2">
              {draft.id && (
                <button
                  type="button"
                  onClick={() => setDraft(EMPTY_DRAFT)}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-stone-500 hover:bg-stone-100"
                >
                  Annuler
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveZone()}
                disabled={savingZone}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#2e3236] px-4 text-sm font-semibold text-white transition hover:bg-[#454b52] disabled:opacity-60"
              >
                {savingZone ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Package size={16} />
                )}
                {draft.id ? 'Mettre à jour' : 'Ajouter la ville'}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function ModeCard({
  icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition sm:p-4 ${
        checked ? 'border-stone-300 bg-white shadow-sm' : 'border-stone-200 bg-stone-50/60'
      }`}
    >
      <span
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
          checked ? 'bg-[#2e3236] text-white' : 'bg-stone-200 text-stone-500'
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-stone-900">{title}</span>
        <span className="mt-0.5 block text-[11px] leading-snug text-stone-500 sm:text-xs">
          {description}
        </span>
      </span>
      <span className="relative mt-1 inline-flex shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span className="h-5 w-9 rounded-full bg-stone-300 transition peer-checked:bg-emerald-500" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  allowEmpty = false,
}: {
  label: string;
  hint: string;
  value: number | null;
  onChange: (value: number | null) => void;
  allowEmpty?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-stone-600">{label}</span>
      <input
        type="number"
        min={0}
        inputMode="numeric"
        value={value ?? ''}
        onChange={(event) =>
          onChange(event.target.value === '' ? null : Number(event.target.value))
        }
        className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-stone-400"
      />
      <span className="mt-1 block text-[11px] text-stone-400">
        {allowEmpty && (value === null || value === undefined) ? hint : hint}
      </span>
    </label>
  );
}
