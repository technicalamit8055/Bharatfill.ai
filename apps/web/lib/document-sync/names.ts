import { isDocumentType, type DocumentType } from '@assistigo/core';

/**
 * Names and types as they cross between the vault and customer records. Pure.
 * Titles are the citizen's or the operator's own words: never logged.
 */

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** The filename an operator sees: the vault title plus the real extension. */
export function mirrorFilename(title: string, mimeType: string): string {
  const base =
    title
      .trim()
      .replace(/[\\/]+/g, ' ')
      .slice(0, 120) || 'Document';
  return `${base}.${EXTENSION_BY_MIME[mimeType] ?? 'bin'}`;
}

/** The vault stores the same document classes as `documents`; anything unknown stays `unknown`. */
export function mirrorDocumentType(vaultType: string): DocumentType {
  return isDocumentType(vaultType) ? vaultType : 'unknown';
}

/** The vault title for a centre's file: the filename without its extension. */
export function centreDocumentTitle(filename: string): string {
  const base = filename
    .trim()
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[\\/]+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim();
  return base || 'Document';
}

/** The vault type for a centre's file: its type when it has a real one, else "Other". */
export function vaultTypeForCentreFile(documentType: string | null | undefined): DocumentType {
  return documentType && isDocumentType(documentType) && documentType !== 'unknown'
    ? documentType
    : 'generic';
}
