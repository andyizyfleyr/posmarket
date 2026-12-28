'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, List, Plus, Trash2, Type, AlignLeft, Sparkles } from 'lucide-react';
import { prepareDescriptionImage } from '@/lib/image-upload';
import { MAX_DESCRIPTION_BLOCKS, type ProductDescriptionBlock } from '@/lib/product-description-blocks';

type Props = { value: ProductDescriptionBlock[]; onChange: (blocks: ProductDescriptionBlock[]) => void };
const inputClass = 'mt-2 w-full rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3 text-sm font-normal text-stone-800 outline-none transition placeholder:text-stone-400 focus:border-[#d4d4d4] focus:bg-white focus:ring-4 focus:ring-black/10';
const iconButtonClass = 'inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-600 transition hover:border-[#d4d4d4] hover:text-[#2e3236] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] disabled:cursor-not-allowed disabled:opacity-30';
const types = {
  heading: { label: 'Titre', icon: Type },
  paragraph: { label: 'Texte', icon: AlignLeft },
  list: { label: 'Liste', icon: List },
  image: { label: 'Image ou GIF', icon: ImagePlus },
} as const;

/** Éditeur contrôlé : les modifications ne sont publiées que par l'enregistrement du produit. */
export function DescriptionBlocksEditor({ value, onChange }: Props) {
  const [imageError, setImageError] = useState('');
  function replace(index: number, block: ProductDescriptionBlock) {
    onChange(value.map((item, i) => i === index ? block : item));
  }
  function move(index: number, delta: number) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= value.length) return;
    const next = [...value];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    onChange(next);
  }
  function add(block: ProductDescriptionBlock) {
    if (value.length < MAX_DESCRIPTION_BLOCKS) onChange([...value, block]);
  }
  return <div className="space-y-4">
    <div className="flex items-start gap-3 rounded-2xl border border-[#e5e5e5] bg-[#f5f5f5]/60 p-4">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#2e3236] shadow-sm"><Sparkles size={17} /></span>
      <div><p className="text-sm font-semibold text-stone-800">Racontez votre produit</p><p className="mt-1 text-xs leading-relaxed text-stone-600">Ajoutez des textes et des images, puis organisez-les dans l’ordre qui vous plaît.</p></div>
    </div>
    {value.length === 0 && <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 px-5 py-7 text-center"><p className="text-sm font-semibold text-stone-700">Votre présentation commence ici</p><p className="mt-1 text-xs text-stone-500">Choisissez un élément ci-dessous pour l’ajouter.</p></div>}
    <div className="space-y-3">
      {value.map((block, i) => {
        const { label, icon: Icon } = types[block.type];
        return <div key={i} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/70 px-3 py-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ededed] text-[#2e3236]"><Icon size={17} /></span>
              <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Bloc {String(i + 1).padStart(2, '0')}</p><p className="break-words text-xs font-semibold text-stone-800 sm:truncate sm:text-sm">{label}</p></div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Monter le bloc ${i + 1}`} title="Monter" className={iconButtonClass}><ArrowUp size={15} /></button>
              <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`Descendre le bloc ${i + 1}`} title="Descendre" className={iconButtonClass}><ArrowDown size={15} /></button>
              <button type="button" onClick={() => onChange(value.filter((_, j) => i !== j))} aria-label={`Supprimer le bloc ${i + 1}`} title="Supprimer" className={`${iconButtonClass} hover:border-red-200 hover:text-red-600`}><Trash2 size={15} /></button>
            </div>
          </div>
          <div className="space-y-4 p-4">
            {block.type === 'heading' && <label className="block text-xs font-semibold text-stone-600">Titre de la section<input className={inputClass} placeholder="Ex. Pourquoi vous allez l’aimer" value={block.text} maxLength={4000} onChange={e => replace(i, { ...block, text: e.target.value })} /></label>}
            {block.type === 'paragraph' && <label className="block text-xs font-semibold text-stone-600">Votre texte<textarea className={inputClass} placeholder="Décrivez votre produit et ses avantages…" rows={4} value={block.text} maxLength={4000} onChange={e => replace(i, { ...block, text: e.target.value })} /></label>}
            {block.type === 'list' && <label className="block text-xs font-semibold text-stone-600">Un élément par ligne<textarea className={inputClass} placeholder={'Ex. Matière douce\nFacile à utiliser'} rows={4} value={block.items.join('\n')} onChange={e => replace(i, { ...block, items: e.target.value.split('\n') })} /></label>}
            {block.type === 'image' && <>
              {block.src && <div className="overflow-hidden rounded-xl border border-stone-100 bg-stone-50">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={block.src} alt={block.alt || 'Aperçu de l’image'} className="max-h-56 w-full object-contain" />
              </div>}
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-[#e5e5e5] bg-[#f5f5f5]/40 p-4 transition hover:border-[#d4d4d4] hover:bg-[#f5f5f5]">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#2e3236] shadow-sm"><ImagePlus size={19} /></span>
                <span className="min-w-0"><span className="block text-sm font-semibold text-stone-800">{block.src ? 'Remplacer l’image ou le GIF' : 'Choisir une image ou un GIF'}</span><span className="mt-0.5 block text-xs text-stone-500">JPG, PNG, WebP, GIF ou AVIF · 2 Mo maximum</span></span>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="sr-only" onChange={async e => {
                  const input = e.currentTarget;
                  const file = input.files?.[0];
                  if (!file) return;
                  if (file.size > 2 * 1024 * 1024) { input.value = ''; setImageError('Image trop volumineuse : 2 Mo maximum.'); return; }
                  try { const src = await prepareDescriptionImage(file); replace(i, { ...block, src }); setImageError(''); }
                  catch { setImageError('Impossible de lire cette image. Veuillez réessayer.'); }
                  input.value = '';
                }} />
              </label>
              <label className="block text-xs font-semibold text-stone-600">Description de l’image <span className="font-normal text-stone-400">· pour l’accessibilité</span><input className={inputClass} placeholder="Ex. Le produit en cours d’utilisation" value={block.alt} maxLength={250} onChange={e => replace(i, { ...block, alt: e.target.value })} /></label>
            </>}
          </div>
        </div>;
      })}
    </div>
    {imageError && <p role="alert" className="text-sm font-medium text-red-700">{imageError}</p>}
    <div className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-500">Ajouter un élément</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([
          [{ type: 'heading', text: '' }, types.heading],
          [{ type: 'paragraph', text: '' }, types.paragraph],
          [{ type: 'list', items: [''] }, types.list],
          [{ type: 'image', src: '', alt: '' }, types.image],
        ] as [ProductDescriptionBlock, typeof types[keyof typeof types]][]).map(([block, { label, icon: Icon }]) => <button key={label} type="button" disabled={value.length >= MAX_DESCRIPTION_BLOCKS} onClick={() => add(block)} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2 py-2.5 text-xs font-semibold text-stone-700 shadow-sm transition hover:border-[#d4d4d4] hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] disabled:cursor-not-allowed disabled:opacity-40"><Icon size={15} /><span>{label}</span><Plus size={13} className="text-[#333333]" /></button>)}
      </div>
      {value.length >= MAX_DESCRIPTION_BLOCKS && <p className="mt-2 text-xs text-stone-500">Limite de {MAX_DESCRIPTION_BLOCKS} blocs atteinte.</p>}
    </div>
  </div>;
}
