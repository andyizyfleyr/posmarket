import React from 'react';
import Image from 'next/image';
import { parseDescription } from '@/utils/product-description';
import { needsNoOptimization } from '@/lib/imageOptimizer';

/** Présentation éditoriale basée uniquement sur les données fournies pour le produit. */
export function ProductDescription({
  text, productName, images = [], isFood = false,
}: { text: string; productName: string; images?: string[]; isFood?: boolean }) {
  const blocks = parseDescription(text);
  // La photo principale figure déjà dans la galerie au-dessus. Les photos
  // supplémentaires illustrent la description sans inventer de contenu.
  const extraImages = Array.from(new Set(images.filter(Boolean))).slice(1, 4);
  let headingNumber = 0;
  return (
    <div className="text-[#201c18]">
      <h2 className="text-xl font-extrabold tracking-tight text-[#201c18] lg:text-2xl">
        {isFood ? 'Détails du plat' : 'Description du produit'}
      </h2>
      <div aria-hidden="true" className="mt-2.5 h-1 w-9 rounded-full bg-gradient-to-r from-[#ff8000] to-[#ff4d00]" />

      {blocks.length === 0 ? (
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
                return <div key={index} className="flex flex-wrap items-center gap-3 pt-5 first:pt-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-orange-200 font-serif text-base font-bold text-orange-600">{String(headingNumber).padStart(2, '0')}</span>
                  <h3 className="min-w-0 flex-1 break-words text-lg font-extrabold leading-tight tracking-tight text-[#201c18] lg:text-xl">{block.text}</h3>
                  <span aria-hidden="true" className="h-px w-full bg-gradient-to-r from-orange-200 to-transparent" />
                </div>;
              }
              if (block.type === 'paragraph') return <p key={index} className="whitespace-pre-line break-words">{block.text}</p>;
              if (block.type === 'label') return <p key={index} className="break-words"><strong className="font-bold text-[#201c18]">{block.label} :</strong> {block.value}</p>;
              const list = block.items.map((item, itemIndex) => <li key={itemIndex} className="flex items-start gap-3 border-b border-[#f1ece4] py-2.5 last:border-0">
                {block.ordered ? <span className="shrink-0 font-bold text-orange-600">{itemIndex + 1}.</span> : <span aria-hidden="true" className="mt-[11px] h-[3px] w-2.5 shrink-0 rounded-full bg-gradient-to-r from-[#ff8000] to-[#ff4d00]" />}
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
