/** Blocs éditoriaux indépendants de la description texte historique. */
export type ProductDescriptionBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'image'; src: string; alt: string };

export const MAX_DESCRIPTION_BLOCKS = 40;
export const MAX_DESCRIPTION_TEXT = 4000;

/** N'accepte que des images déjà stockées ou des références internes, jamais du HTML. */
export function validateDescriptionBlocks(value: unknown, allowDraft = false): { blocks: ProductDescriptionBlock[]; error?: string } {
  if (!Array.isArray(value) || value.length > MAX_DESCRIPTION_BLOCKS) return { blocks: [], error: 'Description trop longue ou invalide.' };
  const blocks: ProductDescriptionBlock[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { blocks: [], error: 'Bloc invalide.' };
    const block = raw as Record<string, unknown>;
    if (block.type === 'heading' || block.type === 'paragraph') {
      if (typeof block.text !== 'string' || block.text.length > MAX_DESCRIPTION_TEXT) return { blocks: [], error: 'Texte de description invalide.' };
      blocks.push({ type: block.type, text: block.text });
    } else if (block.type === 'list') {
      if (!Array.isArray(block.items) || block.items.length > 30 || block.items.some(item => typeof item !== 'string' || item.length > 500)) return { blocks: [], error: 'Liste de description invalide.' };
      blocks.push({ type: 'list', items: block.items });
    } else if (block.type === 'image') {
      if (typeof block.src !== 'string' || block.src.length > (allowDraft ? 2_796_300 : 2048) || typeof block.alt !== 'string' || block.alt.length > 250) return { blocks: [], error: 'Image de description invalide.' };
      const internal = /^\/api\/image\/[a-zA-Z0-9_-]+$/.test(block.src);
      let external = false;
      try { const u = new URL(block.src); external = u.protocol === 'https:' && !u.username && !u.password && !u.port; } catch { /* référence interne */ }
      const draft = allowDraft && (block.src === '' || /^data:image\/(?:jpeg|png|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/.test(block.src));
      if (!internal && !external && !draft) return { blocks: [], error: 'Adresse d’image invalide.' };
      blocks.push({ type: 'image', src: block.src, alt: block.alt });
    } else return { blocks: [], error: 'Type de bloc non reconnu.' };
  }
  return { blocks };
}

const MARKER = '\n\n<!-- posmarket-description-v1:';
const END = '-->';
/** Texte lisible par les anciens clients, suivi des blocs structurés. */
export function encodeDescription(blocks: ProductDescriptionBlock[]): string {
  const plain = blocks.map(b => b.type === 'image' ? '' : b.type === 'list' ? b.items.map(item => `- ${item}`).join('\n') : b.text).filter(Boolean).join('\n\n');
  return `${plain}${MARKER}${JSON.stringify(blocks)}${END}`;
}
export function decodeDescription(text: string): { plain: string; blocks: ProductDescriptionBlock[] | null } {
  const index = text.lastIndexOf(MARKER);
  if (index < 0 || !text.endsWith(END)) return { plain: text, blocks: null };
  try {
    const parsed = JSON.parse(text.slice(index + MARKER.length, -END.length));
    // La validation stricte est effectuée à l'enregistrement ; l'aperçu peut
    // temporairement contenir une URL vide ou une image locale en cours d'édition.
    if (!Array.isArray(parsed)) return { plain: text, blocks: null };
    return { plain: text.slice(0, index), blocks: parsed };
  } catch { return { plain: text, blocks: null }; }
}
