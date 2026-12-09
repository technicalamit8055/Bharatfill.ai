/**
 * Legal page copy is kept in the message files as plain text, one string per section, so it is
 * translated like every other string. This turns a section body into blocks:
 *
 *   "- item"   → a bulleted list (consecutive lines join one list)
 *   "1. step"  → a numbered list
 *   anything else → a paragraph
 */

export type LegalBlock =
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'bullets'; readonly items: readonly string[] }
  | { readonly kind: 'steps'; readonly items: readonly string[] };

const BULLET = /^-\s+/;
const STEP = /^\d+\.\s+/;

export function legalBlocks(body: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const kind = BULLET.test(line) ? 'bullets' : STEP.test(line) ? 'steps' : 'paragraph';
    if (kind === 'paragraph') {
      blocks.push({ kind, text: line });
      continue;
    }
    const text = line.replace(kind === 'bullets' ? BULLET : STEP, '');
    const last = blocks.at(-1);
    if (last && last.kind === kind) {
      blocks[blocks.length - 1] = { kind, items: [...last.items, text] };
    } else {
      blocks.push({ kind, items: [text] });
    }
  }
  return blocks;
}
