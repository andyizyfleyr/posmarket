'use client';

import React from 'react';
import { fileToBase64 } from '@/utils/image-optimization';
import { MAX_DESCRIPTION_BLOCKS, type ProductDescriptionBlock } from '@/lib/product-description-blocks';

type Props = { value: ProductDescriptionBlock[]; onChange: (blocks: ProductDescriptionBlock[]) => void };
const inputClass = 'w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100';

/** Éditeur contrôlé : les modifications ne sont publiées que par l'enregistrement du produit. */
export function DescriptionBlocksEditor({ value, onChange }: Props) {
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
    <p className="text-sm text-gray-600">Composez votre présentation dans l’ordre souhaité. Les blocs peuvent être déplacés ou supprimés.</p>
    {value.map((block, i) => <div key={i} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm">{i + 1}. {{ heading: 'Titre', paragraph: 'Texte', list: 'Liste', image: 'Image ou GIF' }[block.type]}</strong>
        <div className="flex gap-2 text-xs font-semibold">
          <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Monter le bloc ${i + 1}`} className="rounded-lg border px-2 py-1 disabled:opacity-30">↑</button>
          <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label={`Descendre le bloc ${i + 1}`} className="rounded-lg border px-2 py-1 disabled:opacity-30">↓</button>
          <button type="button" onClick={() => onChange(value.filter((_, j) => i !== j))} aria-label={`Supprimer le bloc ${i + 1}`} className="rounded-lg px-2 py-1 text-red-700">Supprimer</button>
        </div>
      </div>
      {block.type === 'heading' && <label className="block text-xs font-semibold">Titre<input className={inputClass} value={block.text} maxLength={4000} onChange={e => replace(i, { ...block, text: e.target.value })} /></label>}
      {block.type === 'paragraph' && <label className="block text-xs font-semibold">Texte<textarea className={inputClass} rows={4} value={block.text} maxLength={4000} onChange={e => replace(i, { ...block, text: e.target.value })} /></label>}
      {block.type === 'list' && <label className="block text-xs font-semibold">Un élément par ligne<textarea className={inputClass} rows={4} value={block.items.join('\n')} onChange={e => replace(i, { ...block, items: e.target.value.split('\n') })} /></label>}
      {block.type === 'image' && <>
        <label className="block text-xs font-semibold">Choisir une image ou un GIF (5 Mo maximum)
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" className="mt-2 block w-full text-sm" onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) { e.target.value = ''; window.alert('Image trop volumineuse (5 Mo maximum).'); return; }
            const src = await fileToBase64(file);
            replace(i, { ...block, src });
          }} />
        </label>
        <label className="block text-xs font-semibold">Ou adresse HTTPS de l’image ou du GIF<input className={inputClass} type="url" value={block.src} onChange={e => replace(i, { ...block, src: e.target.value })} /></label>
        <label className="block text-xs font-semibold">Description de l’image<input className={inputClass} value={block.alt} maxLength={250} onChange={e => replace(i, { ...block, alt: e.target.value })} /></label>
      </>}
    </div>)}
    <div className="flex flex-wrap gap-2">
      {([
        ['Titre', { type: 'heading', text: '' }],
        ['Texte', { type: 'paragraph', text: '' }],
        ['Liste', { type: 'list', items: [''] }],
        ['Image ou GIF', { type: 'image', src: '', alt: '' }],
      ] as [string, ProductDescriptionBlock][]).map(([label, block]) => <button key={label} type="button" disabled={value.length >= MAX_DESCRIPTION_BLOCKS} onClick={() => add(block)} className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-40">+ {label}</button>)}
    </div>
  </div>;
}
