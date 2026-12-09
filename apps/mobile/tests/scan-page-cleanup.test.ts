/** Which automatic fixes a page gets, by where it came from and what it is for. */

import { describe, expect, it } from 'vitest';

import { NO_CLEANUP, pageCleanup } from '../lib/scan/page-cleanup';
import { SCAN_PRESETS } from '../lib/scan/presets';

describe('page cleanup', () => {
  it('gives a photographed document page every fix', () => {
    for (const source of ['camera', 'gallery'] as const) {
      expect(pageCleanup(source, 'document')).toEqual({
        curlFromEdges: true,
        curlFromLines: true,
        removeFingers: true,
      });
    }
  });

  it('straightens the lines of a page Google’s scanner cropped, but has no edges or fingers to fix', () => {
    expect(pageCleanup('platform', 'document')).toEqual({
      curlFromEdges: false,
      curlFromLines: true,
      removeFingers: false,
    });
  });

  it('leaves a PDF’s pages as they were drawn', () => {
    expect(pageCleanup('pdf', 'document')).toEqual(NO_CLEANUP);
  });

  it('fixes nothing on an ID card, passport photo or signature', () => {
    for (const preset of SCAN_PRESETS.filter((each) => each !== 'document')) {
      for (const source of ['camera', 'gallery', 'platform', 'pdf'] as const) {
        expect(pageCleanup(source, preset)).toEqual(NO_CLEANUP);
      }
    }
  });
});
