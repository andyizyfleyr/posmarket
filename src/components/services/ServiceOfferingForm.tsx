'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ImagePlus, Sparkles, Trash2 } from 'lucide-react';
import {
  createServiceOfferingAction,
  listServiceCategoryOptionsAction,
  updateServiceOfferingAction,
  uploadServiceImageAction,
} from '@/app/actions/services';
import { DescriptionBlocksEditor } from '@/components/storefront/DescriptionBlocksEditor';
import { decodeDescription, type ProductDescriptionBlock } from '@/lib/product-description-blocks';
import type { ServiceOffering } from '@/lib/services/domain';
import type { ManagedOffering } from './ServicesManager';

/**
 * Formulaire d'une prestation, sur sa propre page (`/services/new` et
 * `/services/<id>/edit`).
 *
 * La modale d'origine enfermait seize champs dans `max-h-[92vh]` : la
 * description riche et les conditions d'annulation passaient sous la ligne de
 * flottaison, et le retour navigateur fermait la saisie sans prévenir. Une page
 * dédiée, comme pour les produits, donne une URL partageable, un écran qui
 * défile normalement et un enregistrement qui ramène au catalogue.
 */

const fieldClass =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none';

const empty = (): ServiceOffering => ({
  name: '',
  description: '',
  included: '',
  excluded: '',
  durationMinutes: 60,
  bookingMode: 'request',
  venue: 'provider',
  priceType: 'fixed',
  priceXof: 0,
  cancellationPolicy: '',
  imageUrl: null,
  categoryId: null,
  depositPct: null,
  active: true,
});

const toForm = (offering: ManagedOffering): ServiceOffering => ({
  name: offering.name,
  description: offering.description,
  included: offering.included,
  excluded: offering.excluded,
  durationMinutes: offering.duration_minutes,
  bookingMode: offering.booking_mode,
  venue: offering.venue,
  priceType: offering.price_type,
  priceXof: offering.price_xof,
  cancellationPolicy: offering.cancellation_policy,
  imageUrl: offering.image_url,
  categoryId: offering.category_id,
  depositPct: offering.deposit_pct,
  active: offering.active,
});

const Section: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <section className="rounded-xl border border-stone-200 bg-white p-3 sm:p-4">
    <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">{title}</h2>
    {hint && <p className="mt-1 text-[11px] leading-relaxed text-stone-500">{hint}</p>}
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
  </section>
);

export default function ServiceOfferingForm({
  storeId,
  offering,
}: {
  storeId: string;
  offering?: ManagedOffering;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ServiceOffering>(() => (offering ? toForm(offering) : empty()));
  const [descriptionBlocks, setDescriptionBlocks] = useState<ProductDescriptionBlock[]>(() =>
    offering ? decodeDescription(offering.description_rich || '').blocks || [] : [],
  );
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  const editing = Boolean(offering);

  useEffect(() => {
    let active = true;
    // Les catégories sont facultatives : un échec laisse simplement la liste vide.
    void listServiceCategoryOptionsAction(storeId).then((result) => {
      if (active && result.success) {
        setCategories((result.categories || []).map((c) => ({ id: c.id, name: c.name })));
      }
    });
    return () => {
      active = false;
    };
  }, [storeId]);

  const field = <K extends keyof ServiceOffering>(key: K, value: ServiceOffering[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  function pickImage(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setError('Image trop lourde (5 Mo maximum).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const uri = String(reader.result || '');
      setImageBusy(true);
      startTransition(async () => {
        const result = await uploadServiceImageAction(storeId, uri);
        setImageBusy(false);
        if (!result.success || !result.url) {
          setError(result.error || 'Téléversement impossible.');
          return;
        }
        setForm((prev) => ({ ...prev, imageUrl: result.url }));
        setMessage('Image téléversée.');
      });
    };
    reader.readAsDataURL(file);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    startTransition(async () => {
      const payload = { ...form, descriptionBlocks: descriptionBlocks.length ? descriptionBlocks : null };
      const result = editing && offering
        ? await updateServiceOfferingAction(storeId, offering.id, payload)
        : await createServiceOfferingAction(storeId, payload);
      if (!result.success) {
        setError(result.error || 'Une erreur est survenue.');
        return;
      }
      // Retour au catalogue : la liste est revalidée par `router.refresh()`.
      router.push('/services');
      router.refresh();
    });
  }

  return (
    <div className="min-h-full bg-stone-50 pb-28">
      <div className="mx-auto w-full max-w-3xl px-3 py-4 sm:px-6 sm:py-6">
        <Link
          href="/services"
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-500 transition-colors hover:text-orange-700"
        >
          <ArrowLeft size={13} /> Retour au catalogue
        </Link>

        <header className="mt-2">
          <h1 className="text-lg font-bold text-stone-900 sm:text-xl">
            {editing ? 'Modifier la prestation' : 'Nouvelle prestation'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-stone-500">
            Les conditions enregistrées restent figées sur les demandes déjà reçues : modifier une prestation ne
            change pas les rendez-vous en cours.
          </p>
        </header>

        <form onSubmit={submit} className="mt-4 space-y-3" aria-label="Prestation">
          <Section title="Essentiel">
            <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
              Nom de la prestation
              <input
                className={fieldClass}
                required
                maxLength={120}
                value={form.name}
                onChange={(event) => field('name', event.target.value)}
                placeholder="Coupe + brushing"
              />
            </label>
            <label className="text-xs font-semibold text-stone-700">
              Durée (minutes)
              <input
                className={fieldClass}
                type="number"
                required
                min={5}
                max={1440}
                value={form.durationMinutes}
                onChange={(event) => field('durationMinutes', Number(event.target.value))}
              />
            </label>
            <label className="text-xs font-semibold text-stone-700">
              Lieu
              <select
                className={fieldClass}
                value={form.venue}
                onChange={(event) => field('venue', event.target.value as ServiceOffering['venue'])}
              >
                <option value="provider">Chez le prestataire</option>
                <option value="customer">Chez le client</option>
                <option value="remote">À distance</option>
                <option value="agreed">À convenir</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
              Description
              <textarea
                className={fieldClass}
                required
                maxLength={4000}
                rows={4}
                value={form.description}
                onChange={(event) => field('description', event.target.value)}
              />
            </label>
            <label className="text-xs font-semibold text-stone-700">
              Catégorie (facultatif)
              <select
                className={fieldClass}
                value={form.categoryId || ''}
                onChange={(event) => field('categoryId', event.target.value || null)}
              >
                <option value="">Sans catégorie</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 self-end text-xs font-semibold text-stone-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-stone-300 text-orange-600"
                checked={form.active}
                onChange={(event) => field('active', event.target.checked)}
              />
              Publier la prestation
            </label>
          </Section>

          <Section title="Tarif" hint="Le prix est lu depuis la base au moment de la demande, jamais depuis le navigateur.">
            <label className="text-xs font-semibold text-stone-700">
              Type de tarif
              <select
                className={fieldClass}
                value={form.priceType}
                onChange={(event) => {
                  const priceType = event.target.value as ServiceOffering['priceType'];
                  setForm((prev) => ({
                    ...prev,
                    priceType,
                    bookingMode: priceType === 'quote' ? 'quote' : 'request',
                    priceXof: priceType === 'quote' ? null : 0,
                  }));
                }}
              >
                <option value="fixed">Prix fixe</option>
                <option value="from">À partir de</option>
                <option value="quote">Sur devis</option>
              </select>
            </label>
            {form.priceType !== 'quote' && (
              <label className="text-xs font-semibold text-stone-700">
                Prix (FCFA)
                <input
                  className={fieldClass}
                  type="number"
                  min={0}
                  max={100000000}
                  step={1}
                  required
                  value={form.priceXof ?? ''}
                  onChange={(event) => field('priceXof', event.target.value === '' ? null : Number(event.target.value))}
                />
              </label>
            )}
            <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
              Acompte (facultatif)
              <input
                className={fieldClass}
                type="number"
                min={0}
                max={100}
                step={1}
                value={form.depositPct ?? ''}
                onChange={(event) => field('depositPct', event.target.value === '' ? null : Number(event.target.value))}
                placeholder="0 = aucun paiement en ligne"
              />
              <span className="mt-1 block text-[10px] font-normal leading-relaxed text-stone-500">
                Part du prix réglée en ligne à la confirmation. Le solde se règle directement auprès du prestataire ;
                aucun remboursement automatique n’est promis.
              </span>
            </label>
          </Section>

          <Section title="Contenu" hint="Ce que le client lit sur la fiche publique de la prestation.">
            <label className="text-xs font-semibold text-stone-700">
              Ce qui est inclus
              <textarea
                className={fieldClass}
                required
                maxLength={4000}
                rows={4}
                value={form.included}
                onChange={(event) => field('included', event.target.value)}
              />
            </label>
            <label className="text-xs font-semibold text-stone-700">
              Ce qui n’est pas inclus
              <textarea
                className={fieldClass}
                maxLength={4000}
                rows={4}
                value={form.excluded}
                onChange={(event) => field('excluded', event.target.value)}
              />
            </label>
            <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
              Conditions d’annulation
              <textarea
                className={fieldClass}
                required
                maxLength={4000}
                rows={3}
                value={form.cancellationPolicy}
                onChange={(event) => field('cancellationPolicy', event.target.value)}
                placeholder="Annulation gratuite jusqu’à 24 h avant le rendez-vous."
              />
            </label>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold text-stone-700">Description riche (facultatif)</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-stone-500">
                Mêmes blocs que les produits : titres, paragraphes, listes et images, affichés sur la page de la
                prestation.
              </p>
              <div className="mt-2">
                <DescriptionBlocksEditor value={descriptionBlocks} onChange={setDescriptionBlocks} />
              </div>
            </div>
          </Section>

          <Section title="Visuel" hint="PNG, JPEG, WebP ou GIF · 5 Mo maximum.">
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                {form.imageUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={form.imageUrl}
                      alt=""
                      className="h-20 w-28 rounded-lg border border-stone-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => field('imageUrl', null)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-600"
                    >
                      <Trash2 size={12} /> Retirer
                    </button>
                  </>
                ) : (
                  <span className="flex h-20 w-28 items-center justify-center rounded-lg border border-dashed border-stone-300 bg-stone-50 text-stone-400">
                    <ImagePlus size={18} />
                  </span>
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-700">
                  {imageBusy ? 'Envoi…' : form.imageUrl ? 'Remplacer' : 'Choisir une image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    disabled={imageBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) pickImage(file);
                      event.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          </Section>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-xs font-semibold text-red-700">
              {error}
            </p>
          )}
          {message && !error && (
            <p role="status" className="rounded-lg bg-white p-2.5 text-xs font-semibold text-stone-700">
              {message}
            </p>
          )}

          <div className="flex gap-2">
            <button
              disabled={pending}
              className="flex-1 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {pending ? 'Enregistrement…' : editing ? 'Enregistrer les modifications' : 'Créer la prestation'}
            </button>
            <Link
              href="/services"
              className="inline-flex items-center rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700"
            >
              Annuler
            </Link>
          </div>
        </form>

        {!editing && (
          <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-stone-400">
            <Sparkles size={12} /> La prestation apparaît dans la vitrine publique dès qu’elle est publiée.
          </p>
        )}
      </div>
    </div>
  );
}
