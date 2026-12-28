'use client';

import { CalendarDays, KeyRound, Plus, Trash2 } from 'lucide-react';

import {
  DIGITAL_CTAS,
  DIGITAL_KINDS,
  DIGITAL_KIND_ORDER,
  ctaAllowed,
  durationLabel,
  normalizeDigitalKind,
  type DigitalCta,
  type DigitalKind,
} from '@/lib/digital-cta';

/**
 * Nature de l'offre numérique, choisie par le vendeur.
 *
 * Un produit `digital` n'est pas toujours un fichier : c'est ce formulaire qui
 * dit ce que l'acheteur reçoit réellement (accès d'un mois, rendez-vous,
 * session, précommande, location, licence, communauté). Les contrôles qui
 * apparaissent en dessous sont exactement ceux que le serveur exige — la même
 * matrice, `digital-cta.ts`, décide des deux côtés.
 *
 * Deux règles que l'écran rend visibles :
 *   - un type déjà vendu ne change plus (duplication), seul le verbe change ;
 *   - « S'abonner » veut dire **une période payée d'avance** : aucun prestataire
 *     branché ne fait de prélèvement récurrent, et le dire évite la promesse
 *     que le vendeur ne pourrait pas tenir.
 */

export type DigitalPlanDraft = {
  label: string;
  durationDays: number;
  /** Vide = le prix du produit. */
  price: string;
};

export type DigitalAvailabilityDraft = {
  weekdays: number[];
  startTime: string;
  endTime: string;
  slotMinutes: number;
  capacity: number;
};

export type DigitalOfferValue = {
  kind: DigitalKind;
  cta: DigitalCta;
  minPrice?: number;
  releaseAt?: string;
  depositPct?: number;
  capacity?: number;
  joinUrl: string;
};

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mer' },
  { value: 4, label: 'Jeu' },
  { value: 5, label: 'Ven' },
  { value: 6, label: 'Sam' },
  { value: 0, label: 'Dim' },
];

const inputClass =
  'w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10';
const labelClass =
  'mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-gray-600';

export function DigitalOfferEditor({
  value,
  price,
  plans,
  availability,
  licenseStock,
  productId,
  keysBusy,
  onChange,
  onPlansChange,
  onAvailabilityChange,
  onGenerateKeys,
}: {
  value: DigitalOfferValue;
  price?: number;
  plans: DigitalPlanDraft[];
  availability: DigitalAvailabilityDraft;
  licenseStock: number | null;
  productId?: string;
  keysBusy?: boolean;
  onChange: (patch: Partial<DigitalOfferValue>) => void;
  onPlansChange: (plans: DigitalPlanDraft[]) => void;
  onAvailabilityChange: (availability: DigitalAvailabilityDraft) => void;
  onGenerateKeys: () => void;
}) {
  const kind = normalizeDigitalKind(value.kind);
  const meta = DIGITAL_KINDS[kind];
  const cta = ctaAllowed(kind, value.cta) ? value.cta : meta.defaultCta;
  const needsPlans = kind === 'access' || kind === 'rental';
  const needsSchedule = kind === 'booking';

  const pickKind = (next: DigitalKind) => {
    const nextCta = ctaAllowed(next, value.cta)
      ? value.cta
      : DIGITAL_KINDS[next].defaultCta;
    onChange({ kind: next, cta: nextCta });
    if (next === 'access' && plans.length === 0) {
      onPlansChange([
        { label: '1 mois', durationDays: 30, price: '' },
        { label: '3 mois', durationDays: 90, price: '' },
        { label: '1 an', durationDays: 365, price: '' },
      ]);
    }
    if (next === 'rental' && plans.length === 0) {
      onPlansChange([
        { label: '24 h', durationDays: 1, price: '' },
        { label: '48 h', durationDays: 2, price: '' },
        { label: '72 h', durationDays: 3, price: '' },
      ]);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-stone-600 shadow-sm">
          <CalendarDays size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">Nature de l’offre</p>
          <p className="text-[11px] font-medium text-stone-500">
            Ce que l’acheteur reçoit, et le bouton qu’il verra sur votre boutique.
          </p>
        </div>
      </div>

      {/* Les huit natures, deux par ligne : une promesse d'une ligne chacune. */}
      <div className="grid gap-2 sm:grid-cols-2">
        {DIGITAL_KIND_ORDER.map((option) => {
          const active = option === kind;
          return (
            <button
              key={option}
              type="button"
              onClick={() => pickKind(option)}
              aria-pressed={active}
              className={`rounded-xl border p-3 text-left transition-colors ${
                active
                  ? 'border-brand bg-white shadow-sm'
                  : 'border-stone-200 bg-white/60 hover:border-stone-300'
              }`}
            >
              <span className="block text-[12.5px] font-semibold text-gray-900">
                {DIGITAL_KINDS[option].label}
              </span>
              <span className="mt-0.5 block text-[11px] font-medium leading-relaxed text-stone-500">
                {DIGITAL_KINDS[option].summary}
              </span>
            </button>
          );
        })}
      </div>

      {/* Verbes autorisés pour ce type : jamais un bouton incohérent. */}
      <div>
        <span className={labelClass}>Bouton affiché</span>
        <div className="flex flex-wrap gap-2">
          {meta.allowed.map((option) => {
            const active = option === cta;
            return (
              <button
                key={option}
                type="button"
                onClick={() => onChange({ cta: option })}
                aria-pressed={active}
                className={`rounded-xl border px-3 py-2 text-[12px] font-semibold transition-colors ${
                  active
                    ? 'border-brand bg-brand text-[color:var(--store-on-accent,#fff)]'
                    : 'border-stone-200 bg-white text-gray-700 hover:border-stone-300'
                }`}
              >
                {DIGITAL_CTAS[option].label}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] font-medium leading-relaxed text-stone-500">
          {DIGITAL_CTAS[cta].promise}
        </p>
      </div>

      {/* Prix libre : un minimum est obligatoire, sinon le bouton est refusé. */}
      {cta === 'pay_want' && (
        <div>
          <label htmlFor="digital-min-price" className={labelClass}>
            Montant minimum (FCFA)
          </label>
          <input
            id="digital-min-price"
            type="number"
            min={0}
            step={100}
            inputMode="numeric"
            value={value.minPrice ?? ''}
            onChange={(event) =>
              onChange({
                minPrice: event.target.value === '' ? undefined : Number(event.target.value),
              })
            }
            placeholder="0 = montant libre dès 1 FCFA"
            className={inputClass}
          />
          <p className="mt-1 text-[11px] font-medium text-stone-500">
            L’acheteur saisit son montant. Le serveur refuse tout montant inférieur.
          </p>
        </div>
      )}

      {/* Formules de durée. */}
      {needsPlans && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className={labelClass}>
              {kind === 'rental' ? 'Durées de location' : 'Formules d’accès'}
            </span>
            <button
              type="button"
              onClick={() =>
                onPlansChange([
                  ...plans,
                  { label: '', durationDays: kind === 'rental' ? 2 : 30, price: '' },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700"
            >
              <Plus size={12} /> Ajouter
            </button>
          </div>
          {plans.length === 0 && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
              Au moins une formule est nécessaire : sans elle, l’achat est refusé.
            </p>
          )}
          {plans.map((plan, index) => (
            <div key={index} className="grid grid-cols-[1fr_auto] items-center gap-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="sr-only" htmlFor={`plan-days-${index}`}>
                    Durée en jours
                  </label>
                  <input
                    id={`plan-days-${index}`}
                    type="number"
                    min={1}
                    max={3650}
                    inputMode="numeric"
                    value={plan.durationDays || ''}
                    onChange={(event) => {
                      const next = [...plans];
                      next[index] = { ...plan, durationDays: Number(event.target.value) || 0 };
                      onPlansChange(next);
                    }}
                    className={inputClass}
                    placeholder="Jours"
                  />
                  <p className="mt-1 text-[10px] font-medium text-stone-500">
                    {plan.durationDays > 0 ? durationLabel(plan.durationDays) : 'Durée'}
                  </p>
                </div>
                <div>
                  <label className="sr-only" htmlFor={`plan-price-${index}`}>
                    Prix de la formule
                  </label>
                  <input
                    id={`plan-price-${index}`}
                    type="number"
                    min={0}
                    step={100}
                    inputMode="numeric"
                    value={plan.price}
                    onChange={(event) => {
                      const next = [...plans];
                      next[index] = { ...plan, price: event.target.value };
                      onPlansChange(next);
                    }}
                    className={inputClass}
                    placeholder={price ? String(price) : 'Prix'}
                  />
                  <p className="mt-1 text-[10px] font-medium text-stone-500">
                    Vide = prix du produit
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onPlansChange(plans.filter((_, i) => i !== index))}
                aria-label="Retirer cette formule"
                className="mt-1 rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-rose-600"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Disponibilités d'un rendez-vous : une règle hebdomadaire suffit. */}
      {needsSchedule && (
        <div className="space-y-3">
          <div>
            <span className={labelClass}>Jours de disponibilité</span>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => {
                const active = availability.weekdays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onAvailabilityChange({
                        ...availability,
                        weekdays: active
                          ? availability.weekdays.filter((value) => value !== day.value)
                          : [...availability.weekdays, day.value],
                      })
                    }
                    className={`h-9 w-11 rounded-xl border text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-brand bg-brand text-[color:var(--store-on-accent,#fff)]'
                        : 'border-stone-200 bg-white text-gray-700'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
            {availability.weekdays.length === 0 && (
              <p className="mt-1.5 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                Sans jour coché, aucun créneau n’est proposé : la réservation est refusée.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="digital-start" className={labelClass}>
                Ouverture
              </label>
              <input
                id="digital-start"
                type="time"
                value={availability.startTime}
                onChange={(event) =>
                  onAvailabilityChange({ ...availability, startTime: event.target.value })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="digital-end" className={labelClass}>
                Fermeture
              </label>
              <input
                id="digital-end"
                type="time"
                value={availability.endTime}
                onChange={(event) =>
                  onAvailabilityChange({ ...availability, endTime: event.target.value })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="digital-slot" className={labelClass}>
                Durée d’un créneau (min)
              </label>
              <input
                id="digital-slot"
                type="number"
                min={5}
                max={480}
                step={5}
                inputMode="numeric"
                value={availability.slotMinutes}
                onChange={(event) =>
                  onAvailabilityChange({
                    ...availability,
                    slotMinutes: Number(event.target.value) || 30,
                  })
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="digital-seats" className={labelClass}>
                Places par créneau
              </label>
              <input
                id="digital-seats"
                type="number"
                min={1}
                max={500}
                inputMode="numeric"
                value={availability.capacity}
                onChange={(event) =>
                  onAvailabilityChange({
                    ...availability,
                    capacity: Number(event.target.value) || 1,
                  })
                }
                className={inputClass}
              />
            </div>
          </div>
          <p className="text-[11px] font-medium text-stone-500">
            Les créneaux sont calculés à l’heure de Cotonou, sur les 21 prochains jours.
          </p>
        </div>
      )}

      {/* Sortie d'une précommande ou d'une session. */}
      {(kind === 'preorder' || kind === 'event') && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="digital-release" className={labelClass}>
              {kind === 'event' ? 'Date et heure de la session' : 'Date de sortie'}
            </label>
            <input
              id="digital-release"
              type="datetime-local"
              value={value.releaseAt ? value.releaseAt.slice(0, 16) : ''}
              onChange={(event) => onChange({ releaseAt: event.target.value })}
              className={inputClass}
            />
          </div>
          {kind === 'preorder' && (
            <div>
              <label htmlFor="digital-deposit" className={labelClass}>
                Acompte (%)
              </label>
              <input
                id="digital-deposit"
                type="number"
                min={0}
                max={99}
                inputMode="numeric"
                value={value.depositPct ?? ''}
                onChange={(event) =>
                  onChange({
                    depositPct:
                      event.target.value === '' ? undefined : Number(event.target.value),
                  })
                }
                placeholder="0 = paiement total"
                className={inputClass}
              />
              <p className="mt-1 text-[11px] font-medium text-stone-500">
                Le solde est réclamé par vous à la sortie.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Communauté : invitation + places. */}
      {(kind === 'community' || kind === 'event') && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="digital-join" className={labelClass}>
              Lien d’invitation
            </label>
            <input
              id="digital-join"
              type="url"
              value={value.joinUrl}
              onChange={(event) => onChange({ joinUrl: event.target.value })}
              placeholder="https://chat.whatsapp.com/…"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="digital-capacity" className={labelClass}>
              Places disponibles
            </label>
            <input
              id="digital-capacity"
              type="number"
              min={0}
              inputMode="numeric"
              value={value.capacity ?? ''}
              onChange={(event) =>
                onChange({
                  capacity: event.target.value === '' ? undefined : Number(event.target.value),
                })
              }
              placeholder="Illimité"
              className={inputClass}
            />
          </div>
        </div>
      )}

      {/* Licences : le stock de clés se remplit ici, jamais à la main. */}
      {kind === 'license' && (
        <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-3">
          <div className="flex items-center gap-2">
            <KeyRound size={14} className="text-stone-500" />
            <p className="text-[12px] font-semibold text-gray-800">
              {licenseStock === null
                ? 'Clés disponibles : inconnu'
                : `${licenseStock} clé${licenseStock > 1 ? 's' : ''} disponible${licenseStock > 1 ? 's' : ''}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateKeys}
            disabled={!productId || keysBusy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[12px] font-semibold text-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={13} /> {keysBusy ? 'Génération…' : 'Générer 10 clés'}
          </button>
          <p className="text-[11px] font-medium leading-relaxed text-stone-500">
            {productId
              ? 'Une clé est attribuée automatiquement au paiement. Sans clé libre, la vente est bloquée avant encaissement.'
              : 'Enregistrez d’abord le produit : les clés se génèrent une fois qu’il existe.'}
          </p>
        </div>
      )}
    </div>
  );
}
