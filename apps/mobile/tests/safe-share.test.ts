/**
 * Safe Share (`lib/vault/safe-share.ts`): the purpose the citizen types, the stamp's date, where
 * an Aadhaar number or VID is covered (all but its last four digits, never into them), the page
 * layout, and the print HTML, which must not let a typed purpose or a page inject markup.
 * Pure; every number here is made up (`1234 5678 9012` style), never a real Aadhaar.
 */

import { describe, expect, it } from 'vitest';

import {
  cleanPurposeText,
  escapeHtml,
  findNumberCovers,
  isSafeSharePurpose,
  MAX_PURPOSE_LENGTH,
  type NumberCover,
  pictureSize,
  SAFE_SHARE_PAGE_WIDTH,
  SAFE_SHARE_PURPOSES,
  safeShareHtml,
  safeShareLayout,
  stampDate,
} from '../lib/vault/safe-share';
import type { PageText, TextLine } from '../lib/vision/on-device-vision';
import en from '../messages/en.json';
import hi from '../messages/hi.json';

const PAGE = { width: 1000, height: 1000 };

function page(latin: TextLine[], devanagari: TextLine[] | null = null): PageText {
  return { ...PAGE, latin, devanagari };
}

/** Where the digit at `index` of a line starts, with the same weights as the module. */
function digitEdge(text: string, index: number, box: readonly number[]): number {
  const weight = (char: string) => (/\d/.test(char) ? 1 : char === ' ' ? 0.45 : 0.95);
  const total = [...text].reduce((sum, char) => sum + weight(char), 0);
  const before = [...text.slice(0, index)].reduce((sum, char) => sum + weight(char), 0);
  const [left, , right] = box as [number, number, number, number];
  return left + (before / total) * (right - left);
}

function rightEdgePx(cover: NumberCover): number {
  return (cover.x + cover.width) * PAGE.width;
}

describe('cleanPurposeText', () => {
  it('trims, collapses spaces and strips control characters', () => {
    expect(cleanPurposeText('  Gas\u0000  connection\n\t ')).toBe('Gas connection');
    expect(cleanPurposeText('A​b')).toBe('A b');
  });

  it('keeps Hindi and cuts to the limit by whole characters', () => {
    expect(cleanPurposeText('गैस कनेक्शन')).toBe('गैस कनेक्शन');
    const long = 'x'.repeat(MAX_PURPOSE_LENGTH + 10);
    expect(cleanPurposeText(long)).toHaveLength(MAX_PURPOSE_LENGTH);
    expect(Array.from(cleanPurposeText('😀'.repeat(50)))).toHaveLength(MAX_PURPOSE_LENGTH);
  });

  it('is empty for nothing but spaces', () => {
    expect(cleanPurposeText(' \n ')).toBe('');
  });
});

describe('stampDate', () => {
  it('writes the day as Indians write it on a photocopy', () => {
    expect(stampDate(new Date(2026, 11, 3))).toBe('03-12-2026');
    expect(stampDate(new Date(2027, 0, 25))).toBe('25-01-2027');
  });
});

describe('findNumberCovers', () => {
  const box = [100, 200, 400, 230] as const;

  it('covers the first eight digits of a spaced Aadhaar number and stops before the last four', () => {
    const text = '1234 5678 9012';
    const [cover, ...rest] = findNumberCovers(page([{ text, box }]));
    expect(rest).toEqual([]);
    expect(cover?.label).toBe('XXXX XXXX');
    // Starts at or before the first digit, and runs past the eighth.
    expect((cover?.x ?? 1) * PAGE.width).toBeLessThanOrEqual(box[0]);
    expect(rightEdgePx(cover as NumberCover)).toBeGreaterThan(digitEdge(text, 9, box) - 0.01);
    // Never reaches the first of the last four digits.
    expect(rightEdgePx(cover as NumberCover)).toBeLessThan(digitEdge(text, 10, box));
    // Taller than the line, so the digits' tops and tails are covered too.
    expect((cover?.height ?? 0) * PAGE.height).toBeGreaterThan(box[3] - box[1]);
  });

  it('finds a number inside a longer line, and one written without spaces', () => {
    const labelled = findNumberCovers(page([{ text: 'Aadhaar No.: 2345 6789 0123', box }]));
    expect(labelled).toHaveLength(1);
    const plainText = '234567890123';
    const [plain] = findNumberCovers(page([{ text: plainText, box }]));
    expect(rightEdgePx(plain as NumberCover)).toBeLessThan(digitEdge(plainText, 8, box));
    expect(rightEdgePx(plain as NumberCover)).toBeGreaterThan(digitEdge(plainText, 7, box));
  });

  it('covers twelve digits of a VID and leaves its last four', () => {
    const text = '9123 4567 8901 2345';
    const [cover] = findNumberCovers(page([{ text, box }]));
    expect(cover?.label).toBe('XXXX XXXX XXXX');
    expect(rightEdgePx(cover as NumberCover)).toBeLessThan(digitEdge(text, 15, box));
    expect(rightEdgePx(cover as NumberCover)).toBeGreaterThan(digitEdge(text, 14, box) - 0.01);
  });

  it('reads Devanagari digits', () => {
    const covers = findNumberCovers(page([], [{ text: '१२३४ ५६७८ ९०१२', box }]));
    expect(covers).toHaveLength(1);
  });

  it('covers a number read by both models once', () => {
    const covers = findNumberCovers(
      page([{ text: '1234 5678 9012', box }], [{ text: '1234 5678 9012', box }]),
    );
    expect(covers).toHaveLength(1);
  });

  it('leaves phone numbers, dates, PINs and longer digit runs alone', () => {
    const lines: TextLine[] = [
      { text: 'Mobile: 9876543210', box },
      { text: 'DOB: 01/01/1990', box },
      { text: 'PIN 110001', box },
      { text: '12345678901234567890', box },
      { text: '1234 5678-9012', box },
      { text: 'Enrolment No.: 1234/12345/12345', box },
    ];
    expect(findNumberCovers(page(lines))).toEqual([]);
  });

  it('ignores lines with no size and pages with no text', () => {
    expect(findNumberCovers(page([{ text: '1234 5678 9012', box: [10, 10, 10, 20] }]))).toEqual(
      [],
    );
    expect(findNumberCovers({ ...PAGE, latin: null, devanagari: null })).toEqual([]);
  });

  it('keeps a cover inside the page', () => {
    const [cover] = findNumberCovers(page([{ text: '1234 5678 9012', box: [0, 0, 300, 30] }]));
    expect(cover?.x).toBe(0);
    expect(cover?.y).toBe(0);
  });
});

describe('pictureSize', () => {
  it('reads a PNG header', () => {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer);
    view.setUint32(16, 640);
    view.setUint32(20, 480);
    expect(pictureSize(png)).toEqual({ width: 640, height: 480 });
  });

  it('reads a JPEG frame header', () => {
    // SOI, then a baseline SOF0 of 300 × 200, 3 components.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x01, 0x2c, 0x03, 0, 0, 0, 0, 0, 0,
    ]);
    expect(pictureSize(jpeg)).toEqual({ width: 300, height: 200 });
  });

  it('is null for anything else', () => {
    expect(pictureSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('safeShareLayout', () => {
  it('fills the width, keeps the picture shape and adds a band under it', () => {
    const layout = safeShareLayout({ width: 2000, height: 1000 }, 'Only for SIM card · 03-12-2026', []);
    expect(layout.pageWidth).toBe(SAFE_SHARE_PAGE_WIDTH);
    expect(layout.imageHeight).toBeCloseTo(SAFE_SHARE_PAGE_WIDTH / 2, 1);
    expect(layout.pageHeight).toBeCloseTo(layout.imageHeight + layout.bandHeight, 5);
    // The turned stamp square covers the whole picture.
    expect(layout.stampBox).toBeGreaterThanOrEqual(Math.hypot(layout.pageWidth, layout.imageHeight) - 1);
    expect(layout.stampRows).toBeGreaterThanOrEqual(2);
    expect(layout.stampRow).toContain('Only for SIM card · 03-12-2026');
  });

  it('sizes each cover label to its cover', () => {
    const cover: NumberCover = { x: 0.1, y: 0.5, width: 0.4, height: 0.1, label: 'XXXX XXXX' };
    const layout = safeShareLayout({ width: 1000, height: 1000 }, 'x', [cover]);
    expect(layout.covers[0]?.fontSize).toBeGreaterThan(0);
    expect(layout.covers[0]?.fontSize).toBeLessThan(0.1 * layout.imageHeight);
  });

  it('refuses a picture with no size', () => {
    expect(() => safeShareLayout({ width: 0, height: 10 }, 'x', [])).toThrow(RangeError);
  });
});

describe('safeShareHtml', () => {
  const image = 'data:image/jpeg;base64,/9j/AAAA';
  const layout = safeShareLayout({ width: 1000, height: 1400 }, '<script>alert(1)</script>', [
    { x: 0.2, y: 0.6, width: 0.4, height: 0.05, label: 'XXXX XXXX' },
  ]);

  it('escapes the stamp and the band, so a typed purpose cannot add markup', () => {
    const html = safeShareHtml(image, layout, 'Shared "safely" & <b>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Shared &quot;safely&quot; &amp; &lt;b&gt;');
  });

  it('sizes the page in points and draws the cover over the picture', () => {
    const html = safeShareHtml(image, layout, 'band');
    expect(html).toContain(`@page { size: ${SAFE_SHARE_PAGE_WIDTH}pt ${layout.pageHeight}pt; margin: 0; }`);
    expect(html).toContain('class="cover"');
    expect(html).toContain('XXXX XXXX');
  });

  it('takes only an image data URI as the page', () => {
    expect(() => safeShareHtml('https://example.com/a.jpg', layout, 'b')).toThrow(TypeError);
    expect(() => safeShareHtml('data:image/jpeg;base64,AA"><script>', layout, 'b')).toThrow(
      TypeError,
    );
    expect(() => safeShareHtml('data:text/html;base64,AAAA', layout, 'b')).toThrow(TypeError);
  });

  it('escapes every special character', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});

describe('copy', () => {
  function lookup(catalogue: unknown, key: string): unknown {
    return key
      .split('.')
      .reduce<unknown>(
        (node, part) =>
          typeof node === 'object' && node !== null ? (node as Record<string, unknown>)[part] : undefined,
        catalogue,
      );
  }

  const KEYS = [
    'documentDetails.menu.safeShare',
    ...[
      'title',
      'back',
      'body',
      'purposeLabel',
      'customLabel',
      'customPlaceholder',
      'customHint',
      'stamp',
      'band',
      'hideNumbers',
      'hideNumbersHint',
      'searching',
      'notFound',
      'cannotRead',
      'previewLabel',
      'previewA11y',
      'choosePurpose',
      'pageOf',
      'previousPage',
      'nextPage',
      'privacy',
      'share',
      'preparing',
      'errors.title',
      'errors.body',
      'errors.unavailable',
    ].map((key) => `safeShare.${key}`),
    ...SAFE_SHARE_PURPOSES.map((purpose) => `safeShare.purposes.${purpose}.label`),
    ...SAFE_SHARE_PURPOSES.filter((purpose) => purpose !== 'custom').map(
      (purpose) => `safeShare.purposes.${purpose}.stamp`,
    ),
  ];

  it.each(KEYS)('%s is in English and Hindi', (key) => {
    const english = lookup(en, key);
    const hindi = lookup(hi, key);
    expect(typeof english).toBe('string');
    expect(typeof hindi).toBe('string');
    expect((english as string).length).toBeGreaterThan(0);
    expect((hindi as string).length).toBeGreaterThan(0);
  });

  it('keeps the placeholders the screen fills in', () => {
    for (const catalogue of [en, hi]) {
      expect(lookup(catalogue, 'safeShare.stamp')).toMatch(/\{purpose\}.*\{date\}/);
      expect(lookup(catalogue, 'safeShare.customHint')).toContain('{max}');
      expect(lookup(catalogue, 'safeShare.pageOf')).toMatch(/\{number\}.*\{total\}/);
    }
  });

  it('knows its purposes', () => {
    expect(isSafeSharePurpose('sim')).toBe(true);
    expect(isSafeSharePurpose('loan')).toBe(false);
  });
});
