/**
 * Which automatic fixes a page gets when it is flattened (`document-vision.ts`), from where it
 * came from and what it is for. Nothing here is a setting: every fix is safe to leave on, since
 * each one does nothing on a page that does not need it.
 *
 * - Curl from the page's edges: a photo the app found the page in (in-app camera, gallery), whose
 *   edges are in the photo to trace. A page Google's scanner or a PDF supplies has no edges left.
 * - Curl from the text lines: any photographed page, including Google's scanner's, which crops
 *   and squares up a page but leaves a book's bowed lines bowed. Not a PDF's page, which is drawn
 *   flat.
 * - Fingers: a page photographed by hand in the app or picked from the gallery. Google's scanner
 *   offers its own; a PDF has none.
 *
 * Only ordinary document pages: an ID card is rigid and small, a passport photo is a face (skin
 * everywhere), and a signature is cropped to its ink.
 */

import type { ScanPreset } from './presets';

/** Where a page came from; the same values as a capture session's page source. */
export type CleanupSource = 'camera' | 'gallery' | 'platform' | 'pdf';

export type PageCleanup = {
  /** Flatten a curled or book page from its traced edges, when they bend. */
  readonly curlFromEdges: boolean;
  /** Straighten bowed text lines when the edges did not show a curl. */
  readonly curlFromLines: boolean;
  /** Paint out fingers and thumbs holding the page at its edges. */
  readonly removeFingers: boolean;
};

export const NO_CLEANUP: PageCleanup = {
  curlFromEdges: false,
  curlFromLines: false,
  removeFingers: false,
};

export function pageCleanup(source: CleanupSource, preset: ScanPreset): PageCleanup {
  if (preset !== 'document') return NO_CLEANUP;
  const photographed = source === 'camera' || source === 'gallery';
  return {
    curlFromEdges: photographed,
    curlFromLines: source !== 'pdf',
    removeFingers: photographed,
  };
}
