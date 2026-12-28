import React from 'react';
import Image from 'next/image';
import { parseDescription } from '@/utils/product-description';
import { cleanDescriptionBlocks, decodeDescription, stripDecorativeRules, validateDescriptionBlocks } from '@/lib/product-description-blocks';
import { needsNoOptimization } from '@/lib/imageOptimizer';

/** Présentation éditoriale basée uniquement sur les données fournies pour le produit. */
export function ProductDescription({
  text, productName, images = [], isFood = false, preview = false, heading,
}: {
  text: string;
  productName: string;
  images?: string[];
  isFood?: boolean;
  preview?: boolean;
  /** Titre de la section ; par défaut celui d'un produit ou d'un plat. */
  heading?: string;
}) {
  const decoded = decodeDescription(text);
  const checked = decoded.blocks ? validateDescriptionBlocks(decoded.blocks, preview) : null;
  // L’aperçu utilise aussi des fichiers locaux avant leur enregistrement.
  // Filets décoratifs tapés par les vendeurs : retirés des blocs comme du texte.
  const editorial = decoded.blocks && !checked?.error && checked?.blocks
    ? cleanDescriptionBlocks(checked.blocks)
    : null;
  const blocks = parseDescription(stripDecorativeRules(decoded.plain));
  // La photo principale figure déjà dans la galerie au-dessus. Les photos
  // supplémentaires illustrent la description sans inventer de contenu.
  const extraImages = Array.from(new Set(images.filter(Boolean))).slice(1, 4);
  let headingNumber = 0;
  return (
    <div className="text-[#201c18]">
      <h2 className="text-lg font-semibold tracking-tight text-[#201c18] lg:text-xl">
        {heading || (isFood ? 'Détails du plat' : 'Description du produit')}
      </h2>
      <div aria-hidden="true" className="mt-2.5 h-1 w-9 rounded-full bg-gradient-to-r from-[#333333] to-[#111111]" />

      {editorial ? (
        <div className="mt-6 max-w-[780px] space-y-4 text-[13px] font-medium leading-[1.85] text-[#443c33]">
          {editorial.map((block, index) => {
            if (block.type === 'heading') {
              headingNumber++;
              return <div key={index} className="flex flex-wrap items-center gap-2.5 pt-4 first:pt-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#e5e5e5]/80 font-serif text-[10px] font-semibold text-[#111111]/90">{String(headingNumber).padStart(2, '0')}</span>
                <h3 className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-snug tracking-[-0.01em] text-[#201c18] lg:text-[14px]">{block.text}</h3>
                <span aria-hidden="true" className="h-px w-full bg-gradient-to-r from-[#e5e5e5] to-transparent" />
              </div>;
            }
            if (block.type === 'paragraph') return <p key={index} className="whitespace-pre-line break-words">{block.text}</p>;
            if (block.type === 'list') return <ul key={index}>{block.items.filter(Boolean).map((item, i) => <li key={i} className="flex items-start gap-3 border-b border-[#f1ece4] py-2.5 last:border-0"><span aria-hidden="true" className="mt-[11px] h-[3px] w-2.5 shrink-0 rounded-full bg-gradient-to-r from-[#333333] to-[#111111]" /><span className="break-words">{item}</span></li>)}</ul>;
            if (!block.src) return null;
            return <div key={index} className="-mx-4 overflow-hidden bg-gray-50 lg:mx-0 lg:rounded-2xl">
              {/* Les images distantes et GIF restent animés et ne passent pas par le serveur d'optimisation. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={block.src} alt={block.alt || productName} loading="lazy" className="h-auto w-full object-contain" />
            </div>;
          })}
        </div>
      ) : blocks.length === 0 ? (
        <p className="mt-5 text-sm text-gray-500">Aucune description renseignée.</p>
      ) : (
        <>
          {extraImages[0] && (
            <div className="relative -mx-4 mt-6 aspect-square overflow-hidden bg-gray-50 sm:aspect-[4/3] lg:mx-0 lg:max-w-[780px] lg:rounded-2xl">
              <Image src={extraImages[0]} alt={`${productName} — photo supplémentaire`} fill sizes="(min-width: 1024px) 780px, 100vw" className="object-contain" unoptimized={needsNoOptimization(extraImages[0])} />
            </div>
          )}
          <div className="mt-6 max-w-[780px] space-y-3 text-[13px] font-medium leading-[1.85] text-[#443c33]">
            {blocks.map((block, index) => {
              if (block.type === 'heading') {
                headingNumber++;
                return <div key={index} className="flex flex-wrap items-center gap-2.5 pt-4 first:pt-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#e5e5e5]/80 font-serif text-[10px] font-semibold text-[#111111]/90">{String(headingNumber).padStart(2, '0')}</span>
                  <h3 className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-snug tracking-[-0.01em] text-[#201c18] lg:text-[14px]">{block.text}</h3>
                  <span aria-hidden="true" className="h-px w-full bg-gradient-to-r from-[#e5e5e5] to-transparent" />
                </div>;
              }
              if (block.type === 'paragraph') return <p key={index} className="whitespace-pre-line break-words">{block.text}</p>;
              if (block.type === 'label') return <p key={index} className="break-words"><strong className="font-semibold text-[#201c18]">{block.label} :</strong> {block.value}</p>;
              const list = block.items.map((item, itemIndex) => <li key={itemIndex} className="flex items-start gap-3 border-b border-[#f1ece4] py-2.5 last:border-0">
                {block.ordered ? <span className="shrink-0 font-semibold text-[#111111]">{itemIndex + 1}.</span> : <span aria-hidden="true" className="mt-[11px] h-[3px] w-2.5 shrink-0 rounded-full bg-gradient-to-r from-[#333333] to-[#111111]" />}
                <span className="min-w-0 break-words">{item}</span>
              </li>);
              return block.ordered ? <ol key={index}>{list}</ol> : <ul key={index}>{list}</ul>;
            })}
          </div>
          {extraImages.length > 1 && (
            <div className="mt-6 grid max-w-[780px] grid-cols-2 gap-3 sm:gap-4">
              {extraImages.slice(1).map((src, index) => (
                <div key={src} className="relative aspect-square overflow-hidden rounded-2xl bg-gray-50">
                  <Image src={src} alt={`${productName} — photo supplémentaire ${index + 2}`} fill sizes="(min-width: 1024px) 380px, 50vw" className="object-cover" unoptimized={needsNoOptimization(src)} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
