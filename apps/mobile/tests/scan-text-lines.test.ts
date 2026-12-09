/**
 * Straightening a curled page from its text lines: for pages whose edges cannot be traced, such
 * as those Google's scanner has already cropped. Lines must be found through ruled tables, a
 * bend fitted only when the rows really bow (a crooked photocopy's slanted rows, or a curved
 * title among straight ones, are left alone), and the rows run straight afterwards.
 */

import { describe, expect, it } from 'vitest';

import { planStrips, stripSize, stripTarget } from '../lib/scan/curl-strips';
import { flattenedSize, fullFrameQuad, pageAspect, type Point, type Quad } from '../lib/scan/geometry';
import type { GrayImage } from '../lib/scan/page-lines';
import {
  findTextLines,
  fitLineRails,
  type InkImage,
  lineCurlRails,
  type TextLine,
} from '../lib/scan/text-lines';
import {
  concat,
  LINE_CENTRES,
  lineRows,
  renderScene,
  type SceneOptions,
  warpQuad,
} from './helpers/curl-scene';

const BASE: SceneOptions = {
  width: 600,
  height: 800,
  aspect: 0.7,
  depth: 1.25,
  bendAngle: 0,
  bendPower: 1,
  bendAxis: 'across',
  rules: [0.25, 0.5, 0.75],
};
const BOOK: SceneOptions = { ...BASE, depth: 1.2, bendAngle: 0.9, bendPower: 3, shift: { x: 0.05, y: 0.02 } };
const ROLL: SceneOptions = { ...BASE, bendAngle: 0.7, roll: 0.05 };
const FLAT: SceneOptions = { ...BASE, roll: 0.04 };

/** The page cropped by its four corners alone, as Google's scanner hands it over. */
function croppedPage(options: SceneOptions): GrayImage {
  const s = renderScene(options);
  const size = { width: s.image.width, height: s.image.height };
  const out = flattenedSize(s.corners, 1000, 2, pageAspect(s.corners, size));
  const target = fullFrameQuad(out).map((p) => ({
    x: p.x - (p.x ? 1 : 0),
    y: p.y - (p.y ? 1 : 0),
  })) as unknown as Quad;
  return warpQuad(s.image, s.corners, target, out.width, out.height);
}

function inkOf(page: GrayImage): InkImage {
  return { width: page.width, height: page.height, pixels: page.pixels.map((v) => (v < 128 ? 1 : 0)) };
}

function wobble(page: GrayImage): number {
  let worst = 0;
  for (const row of lineRows(page, 12)) {
    const values = row.filter((v) => Number.isFinite(v));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    for (const v of values) worst = Math.max(worst, Math.abs(v - mean));
  }
  return worst;
}

function straighten(page: GrayImage): GrayImage | null {
  const found = findTextLines(inkOf(page));
  if (!found) return null;
  const fit = fitLineRails(found.lines, page);
  if (!fit) return null;
  const plan = planStrips(lineCurlRails(fit, page), page.width, 48, null);
  return concat(
    plan.strips.map((strip) => {
      const box = stripSize('columns', strip.length, page.height);
      return warpQuad(page, strip.source, stripTarget('columns', strip.length, page.height), box.width, box.height);
    }),
    'columns',
  );
}

/** Synthetic text lines across a page `width` wide: `y(x, line)` gives each line's course. */
function synthLines(count: number, width: number, y: (x: number, line: number) => number): TextLine[] {
  const lines: TextLine[] = [];
  for (let line = 0; line < count; line += 1) {
    const points: Point[] = [];
    for (let x = 0.08 * width; x <= 0.92 * width; x += 15) points.push({ x, y: y(x, line) });
    lines.push(points);
  }
  return lines;
}

const PAGE = { width: 700, height: 1000 };

describe('finding text lines', () => {
  it('finds every line of a page, through the ruled lines crossing them', () => {
    const page = croppedPage(FLAT);
    const found = findTextLines(inkOf(page));
    expect(found?.lines).toHaveLength(LINE_CENTRES.length);
    // Each line's centre is where it is printed.
    const centres = (found?.lines ?? [])
      .map((line) => line.reduce((sum, p) => sum + p.y, 0) / line.length / page.height)
      .sort((a, b) => a - b);
    centres.forEach((c, i) => expect(Math.abs(c - (LINE_CENTRES[i] as number))).toBeLessThan(0.006));
  });

  it('finds nothing on a page without text', () => {
    const blank: InkImage = { width: 300, height: 400, pixels: new Uint8Array(300 * 400) };
    expect(findTextLines(blank)).toBeNull();
    // One large dark block (a photo) is not text either.
    const photo = new Uint8Array(300 * 400);
    for (let y = 50; y < 200; y += 1) photo.fill(1, y * 300 + 50, y * 300 + 200);
    expect(findTextLines({ width: 300, height: 400, pixels: photo })).toBeNull();
  });
});

describe('fitting the bend of text lines', () => {
  it('leaves straight rows alone, level or slanted (a crooked photocopy keeps its slant)', () => {
    expect(fitLineRails(synthLines(14, 700, (_, i) => 80 + 60 * i), PAGE)).toBeNull();
    expect(fitLineRails(synthLines(14, 700, (x, i) => 80 + 60 * i + 0.03 * x), PAGE)).toBeNull();
  });

  it('fits rows that bow more towards the top and bottom of the page, as a rolled page’s do', () => {
    const bow = (x: number) => Math.sin((Math.PI * x) / 700);
    const lines = synthLines(14, 700, (x, i) => {
      const v = (80 + 60 * i) / 1000;
      return v * 1000 + (1 - v) * -12 * bow(x) + v * 12 * bow(x);
    });
    const fit = fitLineRails(lines, PAGE);
    expect(fit).not.toBeNull();
    expect(fit?.bend).toBeGreaterThan(9);
    expect(fit?.bend).toBeLessThan(15);
    expect(fit?.improvement).toBeGreaterThan(3);
  });

  it('is not swayed by one arched title among straight rows', () => {
    const lines = synthLines(13, 700, (_, i) => 120 + 60 * i);
    lines.push(synthLines(1, 700, (x) => 60 - 40 * Math.sin((Math.PI * x) / 700))[0] as TextLine);
    expect(fitLineRails(lines, PAGE)).toBeNull();
  });

  it('needs enough lines across enough of the page', () => {
    const bow = (x: number) => 10 * Math.sin((Math.PI * x) / 700);
    expect(fitLineRails(synthLines(4, 700, (x, i) => 100 + 60 * i + bow(x)), PAGE)).toBeNull();
    const narrow = synthLines(14, 700, (x, i) => 100 + 60 * i + bow(x)).map((line) =>
      line.filter((p) => p.x < 250),
    );
    expect(fitLineRails(narrow, PAGE)).toBeNull();
  });

  it('runs the rails through the page’s corners', () => {
    const bow = (x: number) => Math.sin((Math.PI * x) / 700);
    const fit = fitLineRails(
      synthLines(14, 700, (x, i) => 80 + 60 * i + 12 * bow(x)),
      PAGE,
    );
    expect(fit).not.toBeNull();
    const rails = lineCurlRails(fit as NonNullable<typeof fit>, PAGE);
    expect(rails.first(0)).toEqual({ x: 0, y: 0 });
    expect(rails.first(1).x).toBe(699);
    expect(Math.abs(rails.first(1).y)).toBeLessThan(1e-9);
    expect(rails.second(0)).toEqual({ x: 0, y: 999 });

    // Read from a copy, applied to the full page: through its corners, the bend scaled up.
    const full = lineCurlRails(fit as NonNullable<typeof fit>, PAGE, { width: 2800, height: 4000 });
    expect(full.first(0)).toEqual({ x: 0, y: 0 });
    expect(full.second(1).x).toBe(2799);
    expect(Math.abs(full.second(1).y - 3999)).toBeLessThan(1e-9);
    expect(full.first(0.5).x).toBeCloseTo(1399.5, 9);
    expect(full.first(0.5).y).toBeCloseTo(4 * rails.first(0.5).y, 9);
  });
});

describe('straightening a cropped page', () => {
  it('straightens the rows of an open book cropped by its corners', () => {
    const page = croppedPage(BOOK);
    const flat = straighten(page);
    expect(flat).not.toBeNull();
    expect(wobble(flat as GrayImage)).toBeLessThan(0.6 * wobble(page));
  });

  it('straightens the rows of a rolled certificate cropped by its corners', () => {
    const page = croppedPage(ROLL);
    const flat = straighten(page);
    expect(flat).not.toBeNull();
    expect(wobble(flat as GrayImage)).toBeLessThan(0.8 * wobble(page));
  });

  it('leaves a flat page as it is', () => {
    expect(straighten(croppedPage(FLAT))).toBeNull();
  });
});
