'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, FileUp, KeyRound, Link2, MessageCircle, Plus, Trash2, Users } from 'lucide-react';

import { DIGITAL_LINKS_MAX, normalizeDigitalLinkUrl, type DigitalLink } from '@/lib/digital-links';
import { DIGITAL_QUESTIONS_MAX, type DigitalQuestion } from '@/lib/digital-questions';
import { DIGITAL_VARIANTS_MAX } from '@/lib/digital-variants';
import {
  DIGITAL_KINDS,
  DIGITAL_KIND_ORDER,
  ctaAllowed,
  durationLabel,
  normalizeDigitalKind,
  type DigitalCta,
  type DigitalKind,
} from '@/lib/digital-cta';

/**
 * Offre numérique, en deux temps — et dans le bon ordre.
 *
 * Étape 1 : **ce que l'on vend** (`DigitalKindPicker`). C'est la décision qui
 * commande tout le reste ; la poser après le prix obligeait le vendeur à
 * remplir des champs qui n'avaient pas encore de sens.
 *
 * Étape 2 : **ce que cette nature exige** (`DigitalKindDetails`). Seuls les
 * champs utiles apparaissent — un fichier n'a pas de créneau, un rendez-vous
 * n'a pas de licence d'utilisation, une licence n'a pas de fichier à déposer.
 *
 * Une seule règle décide des deux côtés : la matrice de `digital-cta.ts`, que
 * le serveur applique au moment du paiement.
 */

export type DigitalPlanDraft = {
  label: string;
  durationDays: number;
  /** Vide = le prix du produit. */
  price: string;
  /** Access seulement : abonnement, période payée d'avance. */
  recurring?: boolean;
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
  /** Appareils autorisés par clé de licence (1 à 50). */
  maxActivations?: number;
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

/** Ce que la nature vend, en un mot : titres d'étape et résumés. */
export function digitalKindLabel(kind: unknown): string {
  return DIGITAL_KINDS[normalizeDigitalKind(kind)].label;
}

export function DigitalKindPicker({
  value,
  onChange,
}: {
  value: DigitalOfferValue;
  onChange: (patch: Partial<DigitalOfferValue>) => void;
}) {
  const kind = normalizeDigitalKind(value.kind);
  const meta = DIGITAL_KINDS[kind];

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-stone-600 shadow-sm">
          <CalendarDays size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">Nature de l’offre</p>
          <p className="text-[11px] font-medium text-stone-500">
            Ce que l’acheteur reçoit vraiment.
          </p>
        </div>
      </div>

      {/*
        Huit tuiles avec leur résumé faisaient une page entière de texte sur
        téléphone. Ici : huit mots, et la phrase qui explique seulement celle
        qui est choisie. Le reste est du bruit tant que le choix n'est pas fait.
      */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DIGITAL_KIND_ORDER.map((option) => {
          const active = option === kind;
          return (
            <button
              key={option}
              type="button"
              onClick={() => {
                const nextCta = ctaAllowed(option, value.cta)
                  ? value.cta
                  : DIGITAL_KINDS[option].defaultCta;
                onChange({ kind: option, cta: nextCta });
              }}
              aria-pressed={active}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                active
                  ? 'border-brand bg-white shadow-sm'
                  : 'border-stone-200 bg-white/60 hover:border-stone-300'
              }`}
            >
              <span className="block text-[12.5px] font-semibold text-gray-900">
                {DIGITAL_KINDS[option].label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="-mt-1 text-[11.5px] font-medium leading-relaxed text-stone-500">
        <span className="font-semibold text-stone-700">{meta.label}</span> — {meta.summary}
      </p>

    </div>
  );
}

/**
 * Les liens livrés après paiement (accès, location, précommande).
 *
 * C'est du contenu payant : il n'apparaît que sur la page d'accès de
 * l'acheteur. Le vendeur peut en mettre jusqu'à cinq — espace membre, vidéo,
 * dossier, groupe — et chacun porte le libellé que l'acheteur lira.
 */
export function DigitalLinksEditor({
  links,
  onChange,
}: {
  links: DigitalLink[];
  onChange: (links: DigitalLink[]) => void;
}) {
  const rows = links.length > 0 ? links : [];
  const update = (index: number, patch: Partial<DigitalLink>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f5f5f5] text-brand">
          <Link2 size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">Liens livrés après paiement</p>
          <p className="text-[11px] font-medium leading-relaxed text-stone-500">
            Espace membre, vidéo privée, dossier partagé… L’acheteur les ouvre depuis son lien
            d’accès, jamais avant d’avoir payé.
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-[11.5px] font-medium text-stone-500">
          Aucun lien pour l’instant.
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, index) => {
            const valid = !row.url || normalizeDigitalLinkUrl(row.url) !== null;
            return (
              <div key={index} className="rounded-xl border border-stone-200 bg-stone-50/60 p-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={row.label}
                    onChange={(event) => update(index, { label: event.target.value })}
                    placeholder="Libellé (ex : Espace membre)"
                    maxLength={48}
                    aria-label={`Libellé du lien ${index + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-[12.5px] font-semibold text-gray-900 outline-none focus:border-brand focus:ring-2 focus:ring-black/10"
                  />
                  <button
                    type="button"
                    onClick={() => onChange(rows.filter((_, i) => i !== index))}
                    className="p-1.5 text-stone-400 transition-colors hover:text-rose-600"
                    aria-label={`Retirer le lien ${index + 1}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <input
                  type="url"
                  value={row.url}
                  onChange={(event) => update(index, { url: event.target.value })}
                  placeholder="https://…"
                  inputMode="url"
                  aria-label={`Adresse du lien ${index + 1}`}
                  className={`mt-2 w-full rounded-lg border bg-white px-2.5 py-2 text-[12.5px] font-medium outline-none focus:ring-2 focus:ring-black/10 ${
                    valid
                      ? 'border-stone-200 text-stone-700 focus:border-brand'
                      : 'border-rose-300 text-rose-700 focus:border-rose-400'
                  }`}
                />
                {!valid ? (
                  <p className="mt-1 text-[10.5px] font-semibold text-rose-600">
                    Adresse invalide : elle commence par http:// ou https://.
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {rows.length < DIGITAL_LINKS_MAX ? (
        <button
          type="button"
          onClick={() => onChange([...rows, { label: '', url: '' }])}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2.5 text-[12px] font-semibold text-[#2e3236] transition-colors hover:border-brand hover:bg-stone-100"
        >
          <Plus size={14} /> Ajouter un lien
        </button>
      ) : null}
    </div>
  );
}

/**
 * Questions posées à l'acheteur avant le paiement (0 à 3).
 *
 * Calendly et Gumroad les limitent volontairement : chaque champ ajouté fait
 * perdre des acheteurs. Les réponses arrivent dans la commande, pas sur la
 * fiche publique.
 */
export function DigitalQuestionsEditor({
  questions,
  onChange,
}: {
  questions: DigitalQuestion[];
  onChange: (questions: DigitalQuestion[]) => void;
}) {
  const rows = questions ?? [];
  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex items-start gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f5f5f5] text-brand">
          <MessageCircle size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">Questions à l’acheteur</p>
          <p className="text-[11px] font-medium leading-relaxed text-stone-500">
            Facultatif, trois au maximum. La réponse arrive avec la commande.
          </p>
        </div>
      </div>

      {rows.map((question, index) => (
        <div key={index} className="flex items-center gap-2">
          <input
            type="text"
            value={question.label}
            onChange={(event) =>
              onChange(rows.map((row, i) => (i === index ? { ...row, label: event.target.value } : row)))
            }
            placeholder="Ex : votre identifiant Discord"
            maxLength={80}
            aria-label={`Question ${index + 1}`}
            className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-stone-50/60 px-2.5 py-2 text-[12.5px] font-semibold text-gray-900 outline-none focus:border-brand focus:bg-white"
          />
          <label className="flex shrink-0 items-center gap-1 text-[10.5px] font-semibold text-stone-600">
            <input
              type="checkbox"
              checked={question.required}
              onChange={(event) =>
                onChange(
                  rows.map((row, i) => (i === index ? { ...row, required: event.target.checked } : row)),
                )
              }
              className="h-3.5 w-3.5 rounded border-stone-300 accent-[#2e3236]"
            />
            Obligatoire
          </label>
          <button
            type="button"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
            className="p-1.5 text-stone-400 transition-colors hover:text-rose-600"
            aria-label={`Retirer la question ${index + 1}`}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}

      {rows.length < DIGITAL_QUESTIONS_MAX ? (
        <button
          type="button"
          onClick={() => onChange([...rows, { label: '', required: false }])}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2.5 text-[12px] font-semibold text-[#2e3236] transition-colors hover:border-brand hover:bg-stone-100"
        >
          <Plus size={14} /> Ajouter une question
        </button>
      ) : null}
    </div>
  );
}

/**
 * Les champs propres à la nature choisie. Rien d'autre.
 *
 * Renvoie `null` quand la nature n'a rien à configurer (un simple fichier
 * payant) : l'étape 2 se réduit alors au prix et au fichier, sans bloc vide.
 */
/* Une ligne par formule : durée, prix, retrait. Rien d'autre. */
function PlanRows({
  plans,
  price,
  onChange,
  addDays,
}: {
  plans: DigitalPlanDraft[];
  price?: number;
  onChange: (plans: DigitalPlanDraft[]) => void;
  addDays: number;
}) {
  return (
    <div className="space-y-1.5">
      {plans.map((plan, index) => (
        <div key={index} className="flex items-center gap-2">
          <div className="flex-1">
            <input
              type="number"
              min={1}
              max={3650}
              inputMode="numeric"
              aria-label="Durée en jours"
              value={plan.durationDays || ''}
              onChange={(event) => {
                const next = [...plans];
                next[index] = { ...plan, durationDays: Number(event.target.value) || addDays };
                onChange(next);
              }}
              className={inputClass}
              placeholder="Jours"
            />
            <p className="mt-0.5 text-[10px] font-medium text-stone-500">
              {plan.durationDays > 0 ? durationLabel(plan.durationDays) : 'Durée'}
            </p>
          </div>
          <div className="flex-1">
            <input
              type="number"
              min={0}
              step={100}
              inputMode="numeric"
              aria-label="Prix de la formule"
              value={plan.price}
              onChange={(event) => {
                const next = [...plans];
                next[index] = { ...plan, price: event.target.value };
                onChange(next);
              }}
              className={inputClass}
              placeholder={price ? String(price) : 'Prix'}
            />
          </div>
          <button
            type="button"
            onClick={() => onChange(plans.filter((_, i) => i !== index))}
            aria-label="Retirer cette formule"
            className="rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-rose-600"
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...plans, { label: '', durationDays: addDays, price: '' }])}
        className="inline-flex items-center gap-1 rounded-lg border border-dashed border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700"
      >
        <Plus size={12} /> Ajouter une durée
      </button>
    </div>
  );
}

export function DigitalKindDetails({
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
  const cta = ctaAllowed(kind, value.cta) ? value.cta : DIGITAL_KINDS[kind].defaultCta;

  /*
   * Visibilité des options d'accès. Elle ne peut pas se déduire du seul
   * `releaseAt` : un champ vidé (`''`) est relu comme absent par le parent,
   * donc la pastille se refermait aussitôt cliquée. L'état vit ici, et
   * s'ouvre si la fiche relue contient déjà une date ou des places.
   */
  const [sessionOpen, setSessionOpen] = useState(() => value.releaseAt != null);
  const [seatsOpen, setSeatsOpen] = useState(() => value.capacity != null);
  useEffect(() => {
    if (value.releaseAt) setSessionOpen(true);
  }, [value.releaseAt]);
  useEffect(() => {
    if (value.capacity != null) setSeatsOpen(true);
  }, [value.capacity]);

  const needsPlans = kind === 'access' || kind === 'rental';
  const needsSchedule = kind === 'booking';
  const hasContent =
    needsPlans ||
    needsSchedule ||
    cta === 'pay_want' ||
    kind === 'preorder' ||
    kind === 'license';

  if (!hasContent) return null;

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-stone-600 shadow-sm">
          <CalendarDays size={16} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">
            {kind === 'access'
              ? 'Options de l’accès'
              : kind === 'rental'
                ? 'Vos durées de location'
                : kind === 'booking'
                  ? 'Vos disponibilités'
                  : kind === 'license'
                    ? 'Vos clés de licence'
                    : kind === 'preorder'
                      ? 'Votre sortie'
                      : 'Montant libre'}
          </p>
          <p className="text-[11px] font-medium text-stone-500">
            {kind === 'access'
              ? 'Tout est facultatif : sans date, l’accès reste permanent.'
              : DIGITAL_KINDS[kind].requires === 'plan'
              ? 'Sans durée, l’achat est refusé.'
              : DIGITAL_KINDS[kind].requires === 'availability'
                ? 'Sans jour coché, aucun créneau n’est proposé.'
                : DIGITAL_KINDS[kind].requires === 'release'
                  ? 'Sans date, la publication est bloquée.'
                  : DIGITAL_KINDS[kind].requires === 'keys'
                    ? 'Sans clé libre, la vente est bloquée avant encaissement.'
                    : DIGITAL_KINDS[kind].requires === 'join'
                      ? 'Sans lien, l’acheteur ne peut pas entrer.'
                      : 'Le serveur refuse tout montant inférieur.'}
          </p>
        </div>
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
        </div>
      )}

      {/*
        Accès : trois options, fermées par défaut. Le vendeur qui veut juste
        vendre un lien n'a rien à remplir de plus — c'est le cas le plus
        fréquent, et c'était noyé sous trois formules pré-remplies.
      */}
      {kind === 'access' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={sessionOpen}
              onClick={() => {
                const next = !sessionOpen;
                setSessionOpen(next);
                onChange({ releaseAt: next ? value.releaseAt ?? '' : undefined });
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                sessionOpen
                  ? 'border-brand bg-brand text-white'
                  : 'border-stone-200 bg-white text-stone-600 hover:text-gray-900'
              }`}
            >
              <CalendarDays size={12} /> Session en direct
            </button>
            <button
              type="button"
              aria-pressed={seatsOpen}
              onClick={() => {
                const next = !seatsOpen;
                setSeatsOpen(next);
                onChange({ capacity: next ? value.capacity ?? 0 : undefined });
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                seatsOpen
                  ? 'border-brand bg-brand text-white'
                  : 'border-stone-200 bg-white text-stone-600 hover:text-gray-900'
              }`}
            >
              <Users size={12} /> Places limitées
            </button>
            <button
              type="button"
              aria-pressed={plans.length > 0}
              onClick={() =>
                onPlansChange(
                  plans.length > 0 ? [] : [{ label: '', durationDays: 30, price: '' }],
                )
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                plans.length > 0
                  ? 'border-brand bg-brand text-white'
                  : 'border-stone-200 bg-white text-stone-600 hover:text-gray-900'
              }`}
            >
              <CalendarDays size={12} /> Durées d’accès
            </button>
          </div>

          {sessionOpen && (
            <div>
              <label htmlFor="digital-release" className={labelClass}>
                Date et heure
              </label>
              <input
                id="digital-release"
                type="datetime-local"
                value={value.releaseAt ? value.releaseAt.slice(0, 16) : ''}
                onChange={(event) => onChange({ releaseAt: event.target.value })}
                className={inputClass}
              />
            </div>
          )}

          {seatsOpen && (
            <div>
              <label htmlFor="digital-capacity" className={labelClass}>
                Places disponibles
              </label>
              <input
                id="digital-capacity"
                type="number"
                min={0}
                inputMode="numeric"
                value={value.capacity || ''}
                onChange={(event) =>
                  onChange({
                    capacity: event.target.value === '' ? undefined : Number(event.target.value),
                  })
                }
                placeholder="Illimité"
                className={inputClass}
              />
            </div>
          )}

          {plans.length > 0 && (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[11px] font-semibold text-stone-600">
                <input
                  type="checkbox"
                  checked={plans.some((plan) => plan.recurring === true)}
                  onChange={(event) =>
                    onPlansChange(
                      plans.map((plan) => ({ ...plan, recurring: event.target.checked })),
                    )
                  }
                  className="size-3.5 accent-brand"
                />
                Accès renouvelable — l’acheteur repaie pour prolonger
              </label>
              <PlanRows
                plans={plans}
                price={price}
                onChange={onPlansChange}
                addDays={30}
              />
              <p className="text-[10px] font-medium text-stone-500">
                Prix vide = celui du produit. Sans durée, l’accès reste permanent.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Location : les durées sont obligatoires, elles restent visibles. */}
      {kind === 'rental' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className={labelClass}>Durées proposées</span>
            <button
              type="button"
              onClick={() =>
                onPlansChange([...plans, { label: '', durationDays: 2, price: '' }])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700"
            >
              <Plus size={12} /> Ajouter
            </button>
          </div>
          {plans.length === 0 && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
              Au moins une durée est nécessaire : sans elle, l’achat est refusé.
            </p>
          )}
          {plans.length > 0 && (
            <>
              <PlanRows plans={plans} price={price} onChange={onPlansChange} addDays={2} />
              <p className="text-[10px] font-medium text-stone-500">
                Prix vide = celui du produit.
              </p>
            </>
          )}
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
            Créneaux calculés à l’heure de Cotonou, sur les 21 prochains jours.
          </p>
        </div>
      )}

      {/* Sortie d'une précommande. */}
      {kind === 'preorder' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="digital-release" className={labelClass}>
              Date de sortie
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

      {/* Rendez-vous : le lieu de la séance (Calendly, « location »).
          Facultatif — beaucoup de vendeurs appellent le client. */}
      {kind === 'booking' && (
        <div>
          <label htmlFor="digital-join" className={labelClass}>
            Lien de la réunion (facultatif)
          </label>
          <input
            id="digital-join"
            type="url"
            value={value.joinUrl}
            onChange={(event) => onChange({ joinUrl: event.target.value })}
            placeholder="https://meet.google.com/…"
            className={inputClass}
          />
          <p className="mt-1 text-[11px] font-medium text-stone-500">
            Envoyé avec le rendez-vous confirmé. Laissez vide si vous appelez l’acheteur.
          </p>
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
          <div>
            <label htmlFor="digital-activations" className={labelClass}>
              Appareils par clé
            </label>
            <input
              id="digital-activations"
              type="number"
              min={1}
              max={50}
              inputMode="numeric"
              value={value.maxActivations ?? 1}
              onChange={(event) =>
                onChange({
                  maxActivations: Math.min(50, Math.max(1, Math.trunc(Number(event.target.value)) || 1)),
                })
              }
              className={inputClass}
            />
            <p className="mt-1 text-[11px] font-medium text-stone-500">
              Lemon Squeezy appelle ça la « limite d’activations » : 1 = un seul poste.
              Chaque clé générée garde la valeur du moment.
            </p>
          </div>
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

/**
 * Variantes de contenu : chaque version a son libellé, son prix et — si elle
 * en a un — son propre fichier. Une variante sans fichier livre le fichier
 * principal : c'est ce qui évite de redéposer deux fois le même PDF.
 */
export type DigitalVariantDraft = {
  id: string;
  label: string;
  /** Vide = prix du produit. */
  price: string;
  fileKey: string | null;
  fileName: string | null;
  fileSize: number | null;
};

export function DigitalVariantsEditor({
  variants,
  price,
  canUpload,
  uploadingId,
  onChange,
  onUpload,
}: {
  variants: DigitalVariantDraft[];
  price?: number;
  canUpload: boolean;
  uploadingId: string | null;
  onChange: (variants: DigitalVariantDraft[]) => void;
  onUpload: (variantId: string, file: File) => void;
}) {
  const rows = variants ?? [];

  const patch = (index: number, next: Partial<DigitalVariantDraft>) => {
    const copy = [...rows];
    copy[index] = { ...copy[index], ...next };
    onChange(copy);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f5f5f5] text-brand">
            <FileUp size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-800">Versions du contenu</p>
            <p className="text-[11px] font-medium leading-relaxed text-stone-500">
              Facultatif, {DIGITAL_VARIANTS_MAX} au maximum. Chaque version peut avoir son prix
              et son fichier ; sans fichier, elle livre le fichier principal.
            </p>
          </div>
        </div>
        {rows.length < DIGITAL_VARIANTS_MAX && (
          <button
            type="button"
            onClick={() =>
              onChange([
                ...rows,
                {
                  id: `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                  label: '',
                  price: '',
                  fileKey: null,
                  fileName: null,
                  fileSize: null,
                },
              ])
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-gray-700"
          >
            <Plus size={12} /> Ajouter
          </button>
        )}
      </div>

      {rows.map((variant, index) => (
        <div key={variant.id} className="space-y-2 rounded-xl bg-[#fafafa] p-2.5">
          <div className="grid grid-cols-[1fr_auto] items-start gap-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="sr-only" htmlFor={`variant-label-${variant.id}`}>
                  Nom de la version
                </label>
                <input
                  id={`variant-label-${variant.id}`}
                  type="text"
                  maxLength={40}
                  value={variant.label}
                  onChange={(event) => patch(index, { label: event.target.value })}
                  placeholder="PDF seul"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="sr-only" htmlFor={`variant-price-${variant.id}`}>
                  Prix de la version
                </label>
                <input
                  id={`variant-price-${variant.id}`}
                  type="number"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  value={variant.price}
                  onChange={(event) => patch(index, { price: event.target.value })}
                  placeholder={price ? String(price) : 'Prix'}
                  className={inputClass}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label="Retirer cette version"
              className="rounded-lg border border-stone-200 bg-white p-2 text-stone-500 hover:text-rose-600"
            >
              <Trash2 size={14} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-[11px] font-semibold text-stone-600">
              {variant.fileName || (variant.fileKey ? 'Fichier déposé' : 'Fichier principal du produit')}
            </p>
            <label
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold ${
                canUpload && uploadingId !== variant.id
                  ? 'cursor-pointer text-gray-700'
                  : 'cursor-not-allowed text-stone-400'
              }`}
            >
              <FileUp size={12} />
              {uploadingId === variant.id
                ? 'Envoi…'
                : variant.fileKey
                  ? 'Remplacer'
                  : 'Déposer'}
              <input
                type="file"
                className="sr-only"
                disabled={!canUpload || uploadingId === variant.id}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) onUpload(variant.id, file);
                }}
              />
            </label>
          </div>
          {!canUpload && (
            <p className="text-[10px] font-medium text-stone-500">
              Enregistrez le produit une première fois pour déposer les fichiers des versions.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
