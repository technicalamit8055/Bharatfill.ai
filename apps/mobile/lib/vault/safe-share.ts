/**
 * Safe Share — the pure rules behind sharing a watermarked copy of a vault document
 * (`app/safe-share.tsx`). Indians hand Aadhaar and PAN copies to SIM shops, banks, landlords and
 * hotels, and the careful ones write "for SIM purchase only" across the photocopy. Safe Share
 * does that on the phone:
 *
 * - a stamp ("Only for SIM card · 03-12-2026") repeated diagonally across every page;
 * - optionally, the Aadhaar number (or a 16-digit VID) covered except for its last four digits,
 *   UIDAI's own masked-Aadhaar convention, where the phone's text reader found it;
 * - a thin band under the page saying it was shared with Bharatfill.
 *
 * Each page is laid out here once, in PDF points, and drawn twice from the same layout: as
 * React Native views for the preview, and as HTML for the print module, whose PDF is then
 * flattened back into a picture (`safe-share-render.ts`) so the stamp and the cover cannot be
 * lifted off the copy.
 *
 * A cover is placed from where the text reader saw the number, which can be wrong; the screen
 * always shows the preview and never claims a number is hidden when none was found (the rule of
 * `aadhaarMaskDefault` in `@assistigo/document-tools`: a mask that misses is worse than none).
 *
 * Pure, so it is unit tested. Nothing here is stored or logged.
 */

import type { PageText, TextLine } from '../vision/on-device-vision';
import { jpegInfo } from './scan-pdf';

export const SAFE_SHARE_PURPOSES = [
  'sim',
  'bank',
  'rent',
  'job',
  'hotel',
  'school',
  'custom',
] as const;
export type SafeSharePurpose = (typeof SAFE_SHARE_PURPOSES)[number];

export function isSafeSharePurpose(value: unknown): value is SafeSharePurpose {
  return typeof value === 'string' && (SAFE_SHARE_PURPOSES as readonly string[]).includes(value);
}

/** Longest purpose the citizen may type: it has to fit across a page several times. */
export const MAX_PURPOSE_LENGTH = 40;

/**
 * The citizen's own purpose, made safe to print: control and formatting characters removed,
 * spaces collapsed, trimmed, and cut to `MAX_PURPOSE_LENGTH` characters (whole code points).
 */
export function cleanPurposeText(text: string): string {
  const cleaned = text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return Array.from(cleaned).slice(0, MAX_PURPOSE_LENGTH).join('').trim();
}

/** The date stamped on the copy, as Indians write it on a photocopy: 03-12-2026. */
export function stampDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${date.getFullYear()}`;
}

// ---------------------------------------------------------------------------
// ID numbers and their covers
// ---------------------------------------------------------------------------

/** A rectangle as fractions (0–1) of the page picture. */
export type FractionBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** A cover over an ID number, leaving its last four digits. */
export type NumberCover = FractionBox & {
  /** What the cover prints: "XXXX XXXX" for Aadhaar, "XXXX XXXX XXXX" for a VID. */
  readonly label: string;
};

const DEVANAGARI_ZERO = 0x0966;

/** Devanagari digits read as ASCII ones, one character for one, so positions do not move. */
function asciiDigits(text: string): string {
  return text.replace(/[\u0966-\u096F]/g, (digit) =>
    String.fromCharCode(48 + (digit.charCodeAt(0) - DEVANAGARI_ZERO)),
  );
}

/**
 * Four groups of four for a VID, three for an Aadhaar number, split the same way throughout (a
 * space, a no-break space, or nothing), and not part of a longer run of digits.
 */
const ID_NUMBER =
  /(?<!\d)(\d{4})([ \u00A0]?)(\d{4})\2(\d{4})(?:\2(\d{4}))?(?!\d)/g;

/** How wide each character prints, relative to a digit: printed digits are all one width. */
function charWeight(char: string): number {
  if (/\d/.test(char)) return 1;
  if (char === ' ' || char === '\u00A0') return 0.45;
  return 0.95;
}

/**
 * Each UTF-16 unit's left edge, in digit widths from the line's start, plus the line's end —
 * counted in the same units as the regex's match positions.
 */
function edges(text: string): number[] {
  const at = [0];
  let total = 0;
  for (let index = 0; index < text.length; index += 1) {
    total += charWeight(text.charAt(index));
    at.push(total);
  }
  return at;
}

/** Covers for every Aadhaar number or VID on one line of text. */
function coversOnLine(line: TextLine, page: { width: number; height: number }): NumberCover[] {
  const [left, top, right, bottom] = line.box;
  const boxWidth = right - left;
  const boxHeight = bottom - top;
  if (!(boxWidth > 0) || !(boxHeight > 0)) return [];

  const text = asciiDigits(line.text);
  const at = edges(text);
  const total = at[at.length - 1] as number;
  if (!(total > 0)) return [];
  const unit = boxWidth / total;

  const covers: NumberCover[] = [];
  for (const match of text.matchAll(ID_NUMBER)) {
    const start = match.index;
    const separator = match[2] ?? '';
    const vid = match[5] !== undefined;
    const groupLength = 4 + separator.length;
    // The last group, the one left showing.
    const lastStart = start + groupLength * (vid ? 3 : 2);

    const startEdge = at[start] as number;
    const lastEdge = at[lastStart] as number;
    // Into the gap before the last group, never into its first digit.
    const gap = separator.length > 0 ? charWeight(separator) / 2 : 0.1;
    const x0 = left + (startEdge - 0.3) * unit;
    const x1 = left + (lastEdge - gap) * unit;
    const padY = boxHeight * 0.12;
    const y0 = top - padY;
    const y1 = bottom + padY;
    covers.push(
      clampBox(
        {
          x: x0 / page.width,
          y: y0 / page.height,
          width: (x1 - x0) / page.width,
          height: (y1 - y0) / page.height,
        },
        vid ? 'XXXX XXXX XXXX' : 'XXXX XXXX',
      ),
    );
  }
  return covers.filter((cover) => cover.width > 0 && cover.height > 0);
}

function clampBox(box: FractionBox, label: string): NumberCover {
  const x0 = Math.max(0, box.x);
  const y0 = Math.max(0, box.y);
  const x1 = Math.min(1, box.x + box.width);
  const y1 = Math.min(1, box.y + box.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0), label };
}

function overlapShare(a: FractionBox, b: FractionBox): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (width <= 0 || height <= 0) return 0;
  const smaller = Math.min(a.width * a.height, b.width * b.height);
  return smaller > 0 ? (width * height) / smaller : 0;
}

/**
 * Where to cover Aadhaar numbers and VIDs on a page, from both of the text reader's models (the
 * same number read by each is covered once). Empty when none was read.
 */
export function findNumberCovers(page: PageText): NumberCover[] {
  const size = { width: page.width, height: page.height };
  const covers: NumberCover[] = [];
  for (const line of [...(page.latin ?? []), ...(page.devanagari ?? [])]) {
    for (const cover of coversOnLine(line, size)) {
      if (!covers.some((kept) => overlapShare(kept, cover) > 0.5)) covers.push(cover);
    }
  }
  return covers;
}

// ---------------------------------------------------------------------------
// Page layout
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A page picture's size in pixels, from its JPEG or PNG header; null for anything else. */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  const jpeg = jpegInfo(bytes);
  if (jpeg) return { width: jpeg.width, height: jpeg.height };
  if (bytes.length < 24 || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Every page is laid out this wide, in PDF points: A4's short side. */
export const SAFE_SHARE_PAGE_WIDTH = 595;

/** The stamp's look, shared by the preview and the print. */
export const STAMP_STYLE = {
  color: 'rgb(200, 30, 30)',
  opacity: 0.34,
  angle: -28,
} as const;

export type SafeShareLayout = {
  /** The whole PDF page, in points: the picture, then the band under it. */
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** The page picture's height; it fills the full width. */
  readonly imageHeight: number;
  readonly bandHeight: number;
  readonly bandFontSize: number;
  /** A square, centred on the picture, holding the turned stamp rows. */
  readonly stampBox: number;
  readonly stampFontSize: number;
  /** One stamp row: the stamp repeated so it runs across the picture. */
  readonly stampRow: string;
  readonly stampRows: number;
  readonly covers: readonly (NumberCover & { readonly fontSize: number })[];
};

const ROW_SEPARATOR = '     ';

/**
 * Lays out one page: the picture `image` (its pixel size) at full width, the stamp rows over it,
 * the given covers (fractions of the picture) and the band beneath.
 */
export function safeShareLayout(
  image: { readonly width: number; readonly height: number },
  stamp: string,
  covers: readonly NumberCover[],
): SafeShareLayout {
  if (!(image.width > 0) || !(image.height > 0)) throw new RangeError('The page has no size.');
  const pageWidth = SAFE_SHARE_PAGE_WIDTH;
  const imageHeight = round((pageWidth * image.height) / image.width);
  const bandHeight = round(pageWidth * 0.05);

  // Scale the stamp to the picture's shorter side, so a card and a long page both carry it well.
  const shorter = Math.min(pageWidth, imageHeight);
  const stampFontSize = round(Math.max(9, shorter * 0.045));
  const diagonal = Math.hypot(pageWidth, imageHeight);
  const stampBox = round(diagonal);
  const rowStep = stampFontSize * 3.6;
  const stampRows = Math.max(2, Math.ceil(stampBox / rowStep));

  // Roughly how wide one stamp prints, to repeat it across the turned square.
  const stampWidth = (Array.from(stamp).length + ROW_SEPARATOR.length) * stampFontSize * 0.55;
  const repeats = Math.min(24, Math.max(2, Math.ceil(stampBox / Math.max(1, stampWidth)) + 1));
  const stampRow = Array.from({ length: repeats }, () => stamp).join(ROW_SEPARATOR);

  return {
    pageWidth,
    pageHeight: imageHeight + bandHeight,
    imageHeight,
    bandHeight,
    bandFontSize: round(bandHeight * 0.42),
    stampBox,
    stampFontSize,
    stampRow,
    stampRows,
    covers: covers.map((cover) => ({
      ...cover,
      fontSize: round(Math.max(5, cover.height * imageHeight * 0.55)),
    })),
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

// ---------------------------------------------------------------------------
// Print HTML
// ---------------------------------------------------------------------------

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PAGE_DATA_URI = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * One page as HTML for the print module, every size in points (`pt`, the PDF's own unit). The
 * page picture must be a base64 image data URI and every text is escaped, so nothing in the
 * document or typed by the citizen can inject markup.
 */
export function safeShareHtml(imageDataUri: string, layout: SafeShareLayout, band: string): string {
  if (!PAGE_DATA_URI.test(imageDataUri)) throw new TypeError('The page is not an image.');
  const { pageWidth, pageHeight, imageHeight, stampBox } = layout;
  const pt = (value: number) => `${round(value)}pt`;

  const rows = Array.from(
    { length: layout.stampRows },
    (_, index) =>
      `<div class="row" style="margin-left:${pt(index % 2 === 0 ? 0 : -layout.stampFontSize * 4)}">${escapeHtml(layout.stampRow)}</div>`,
  ).join('');

  const covers = layout.covers
    .map(
      (cover) =>
        `<div class="cover" style="left:${pt(cover.x * pageWidth)};top:${pt(cover.y * imageHeight)};` +
        `width:${pt(cover.width * pageWidth)};height:${pt(cover.height * imageHeight)};` +
        `font-size:${pt(cover.fontSize)}">${escapeHtml(cover.label)}</div>`,
    )
    .join('');

  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8" />',
    '<style>',
    `@page { size: ${pt(pageWidth)} ${pt(pageHeight)}; margin: 0; }`,
    `html, body { margin: 0; padding: 0; background: #fff; width: ${pt(pageWidth)}; height: ${pt(pageHeight)}; overflow: hidden; }`,
    `.picture { position: relative; width: ${pt(pageWidth)}; height: ${pt(imageHeight)}; overflow: hidden; }`,
    '.picture img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }',
    '.cover { position: absolute; display: flex; align-items: center; justify-content: center; ' +
      'background: #000; color: #fff; font-family: monospace; font-weight: 700; white-space: nowrap; overflow: hidden; }',
    `.stamp { position: absolute; left: 50%; top: 50%; width: ${pt(stampBox)}; height: ${pt(stampBox)}; ` +
      `margin-left: ${pt(-stampBox / 2)}; margin-top: ${pt(-stampBox / 2)}; transform: rotate(${STAMP_STYLE.angle}deg); ` +
      'display: flex; flex-direction: column; justify-content: space-around; overflow: hidden; }',
    `.row { white-space: nowrap; color: ${STAMP_STYLE.color}; opacity: ${STAMP_STYLE.opacity}; ` +
      `font-family: sans-serif; font-weight: 700; font-size: ${pt(layout.stampFontSize)}; }`,
    `.band { height: ${pt(layout.bandHeight)}; display: flex; align-items: center; justify-content: center; ` +
      `background: #F1F5F9; color: #334155; font-family: sans-serif; font-weight: 600; font-size: ${pt(layout.bandFontSize)}; white-space: nowrap; overflow: hidden; }`,
    '</style></head><body>',
    `<div class="picture"><img src="${imageDataUri}" alt="" />${covers}<div class="stamp">${rows}</div></div>`,
    `<div class="band">${escapeHtml(band)}</div>`,
    '</body></html>',
  ].join('');
}
