'use client';

import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import type { StoreBlock } from '@/lib/storeAppearance';

/**
 * Blocs de contenu libres placés en tête de boutique.
 *
 * Six blocs au maximum, chacun typé : texte, image, galerie, bandeau. Aucun
 * HTML n'est interprété — le texte est rendu tel quel, ce qui rend impossible
 * l'injection d'un script ou d'un style par un vendeur.
 */
export function StoreBlocks({ blocks }: { blocks: StoreBlock[] }) {
  if (!blocks.length) return null;

  return (
    <div className="space-y-3 md:space-y-4">
      {blocks.map((block) => {
        if (block.type === 'promo') {
          return (
            <a
              key={block.id}
              href={block.href || '#'}
              {...(block.href && /^https?:/i.test(block.href)
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {})}
              className="flex items-center justify-between gap-3 rounded-xl bg-[#111111] px-4 py-3 text-white transition-opacity hover:opacity-90"
            >
              <span className="min-w-0">
                {block.title && (
                  <span className="block text-[11px] font-medium uppercase tracking-[0.12em] text-white/70">
                    {block.title}
                  </span>
                )}
                <span className="block truncate text-[13px] font-medium">{block.body}</span>
              </span>
              <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
            </a>
          );
        }

        if (block.type === 'text') {
          return (
            <section key={block.id} className="rounded-xl border border-[#ededed] bg-white px-4 py-3.5">
              {block.title && (
                <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#111111]">{block.title}</h2>
              )}
              {block.body && (
                <p className="mt-1 whitespace-pre-line text-[13px] leading-[19px] text-[#444444]">{block.body}</p>
              )}
            </section>
          );
        }

        if (block.type === 'image') {
          return (
            <figure key={block.id} className="overflow-hidden rounded-xl border border-[#ededed] bg-white">
              <div className="relative aspect-[16/9] w-full bg-[#f4f4f4]">
                <Image
                  src={block.src as string}
                  alt={block.title || ''}
                  fill
                  sizes="(min-width: 768px) 720px, 100vw"
                  className="object-cover"
                  unoptimized={needsNoOptimization(block.src as string)}
                />
              </div>
              {(block.title || block.body) && (
                <figcaption className="px-3 py-2">
                  {block.title && (
                    <span className="block text-[13px] font-medium text-[#111111]">{block.title}</span>
                  )}
                  {block.body && <span className="block text-[12px] text-[#666666]">{block.body}</span>}
                </figcaption>
              )}
            </figure>
          );
        }

        // Galerie : 3 à 6 images, trois par ligne sur mobile.
        return (
          <section key={block.id} className="rounded-xl border border-[#ededed] bg-white p-2">
            {block.title && (
              <h2 className="px-1 pb-1.5 text-[13px] font-medium text-[#111111]">{block.title}</h2>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {(block.images ?? []).map((src) => (
                <div key={src} className="relative aspect-square overflow-hidden rounded-lg bg-[#f4f4f4]">
                  <Image
                    src={src}
                    alt=""
                    aria-hidden="true"
                    fill
                    sizes="(min-width: 768px) 240px, 33vw"
                    className="object-cover"
                    unoptimized={needsNoOptimization(src)}
                  />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default StoreBlocks;
