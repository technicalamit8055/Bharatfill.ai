/**
 * Safe Share, on the phone: finds the ID numbers to cover with the phone's text reader, and
 * makes the watermarked copy (`safe-share.ts` holds the rules and the layout).
 *
 * Each page is drawn as HTML by the print module into a one-page PDF, and that PDF is drawn
 * straight back into a JPEG by Android's PDF renderer (`lib/scan/pdf-pages.ts`). The stamp and
 * the covers are then part of the picture: unlike a PDF with text laid over an image, nobody can
 * delete them to get the clean document back. One page is shared as that JPEG; several go into
 * one PDF of those pictures (`scan-pdf.ts`).
 *
 * Plaintext exists in memory and in short-lived cache files only: each printed PDF and its
 * drawn page are deleted as soon as they are read, and the shared copy when the share sheet
 * closes (`document-export.ts`). Nothing is stored, uploaded or logged. Android only, like the
 * PDF renderer; `isSafeShareAvailable` says whether this build can do it.
 */

import { requireOptionalNativeModule } from 'expo';
import { File } from 'expo-file-system';

import { isPdfImportAvailable, renderPdfPages } from '../scan/pdf-pages';
import {
  isOnDeviceVisionAvailable,
  OnDeviceVisionUnavailableError,
  readPageText,
} from '../vision/on-device-vision';
import { exportFileName } from './document-details';
import { loadPrint, pageBase64, shareFileBytes } from './document-export';
import {
  findNumberCovers,
  type NumberCover,
  pictureSize,
  safeShareHtml,
  safeShareLayout,
} from './safe-share';
import { buildScanPdf, decodeBase64, scanPdfPages } from './scan-pdf';
import type { VaultDocument } from './vault-index';
import { discardIncoming } from './vault-storage';

/** Whether this build can make a Safe Share copy: the print module and the PDF renderer. */
export function isSafeShareAvailable(): boolean {
  return (
    isPdfImportAvailable() &&
    requireOptionalNativeModule('ExpoPrint') !== null &&
    requireOptionalNativeModule('ExpoSharing') !== null
  );
}

/** Types whose picture is the whole document: there is no number on them to look for. */
const PICTURE_TYPES = new Set(['photo', 'signature']);

/**
 * The covers each page could take, one list per page; null when this phone cannot read text, so
 * the screen can say numbers cannot be found here rather than that there are none.
 */
export async function findDocumentCovers(
  document: VaultDocument,
): Promise<NumberCover[][] | null> {
  if (document.documentType && PICTURE_TYPES.has(document.documentType)) {
    return document.pages.map(() => []);
  }
  if (!isOnDeviceVisionAvailable()) return null;
  const covers: NumberCover[][] = [];
  for (const pageIndex of document.pages.keys()) {
    try {
      const text = await readPageText({ base64: await pageBase64(document, pageIndex) });
      covers.push(findNumberCovers(text));
    } catch (error) {
      if (error instanceof OnDeviceVisionUnavailableError) return null;
      covers.push([]);
    }
  }
  return covers;
}

export type SafeShareCopy = {
  readonly bytes: Uint8Array;
  readonly format: 'jpeg' | 'pdf';
};

/**
 * Makes the stamped copy of every page. `covers` is one list per page (empty for none);
 * `band` is the line under each page.
 */
export async function buildSafeShare(
  document: VaultDocument,
  stamp: string,
  band: string,
  covers: readonly (readonly NumberCover[])[],
): Promise<SafeShareCopy> {
  const Print = await loadPrint();
  const pictures: Uint8Array[] = [];
  for (const pageIndex of document.pages.keys()) {
    const base64 = await pageBase64(document, pageIndex);
    const size = pictureSize(decodeBase64(base64));
    const mimeType = document.pages[pageIndex]?.mimeType;
    if (!size || (mimeType !== 'image/jpeg' && mimeType !== 'image/png')) {
      throw new TypeError('This page cannot be stamped.');
    }
    const layout = safeShareLayout(size, stamp, covers[pageIndex] ?? []);
    const html = safeShareHtml(`data:${mimeType};base64,${base64}`, layout, band);

    const printed = await Print.printToFileAsync({
      html,
      width: layout.pageWidth,
      height: layout.pageHeight,
    });
    try {
      const drawn = await renderPdfPages(printed.uri, { maxPages: 1 });
      try {
        const page = drawn.pages[0];
        if (!page) throw new Error('The stamped page was not drawn.');
        pictures.push(await new File(page.uri).bytes());
      } finally {
        discardIncoming(drawn.pages.map((page) => page.uri));
      }
    } finally {
      discardIncoming([printed.uri]);
    }
  }

  const [only] = pictures;
  if (pictures.length === 1 && only) return { bytes: only, format: 'jpeg' };
  if (!scanPdfPages(pictures)) throw new Error('The stamped pages could not be put in a PDF.');
  return { bytes: buildScanPdf(pictures), format: 'pdf' };
}

/** Opens the share sheet with the copy, named after the document. */
export function shareSafeCopy(copy: SafeShareCopy, title: string, dialogTitle: string): Promise<void> {
  const pdf = copy.format === 'pdf';
  return shareFileBytes(
    copy.bytes,
    exportFileName(`${title} safe share`, pdf ? 'pdf' : 'jpg'),
    pdf
      ? { mimeType: 'application/pdf', uti: 'com.adobe.pdf' }
      : { mimeType: 'image/jpeg', uti: 'public.jpeg' },
    dialogTitle,
  );
}
