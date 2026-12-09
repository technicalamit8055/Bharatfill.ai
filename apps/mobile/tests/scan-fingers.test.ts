/**
 * Painting out fingers holding a page at its edges: found for light and dark skin, on white or
 * cream paper, filled with the paper's own colour; and never a passport photo printed on the
 * page, a red stamp, a decorative border, or the text.
 */

import { describe, expect, it } from 'vitest';

import { type ColourImage, findFingers } from '../lib/scan/finger-mask';

const W = 360;
const H = 480;

type Bgr = readonly [number, number, number];
const WHITE_PAPER: Bgr = [235, 232, 228];
const CREAM_PAPER: Bgr = [200, 225, 240];
const LIGHT_SKIN: Bgr = [120, 150, 200];
const DARK_SKIN: Bgr = [45, 62, 95];
const INK: Bgr = [40, 40, 40];

type Page = { image: ColourImage; set: (x: number, y: number, c: Bgr) => void };

/** A page of the given paper with rows of text across it. */
function page(paper: Bgr): Page {
  const pixels = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i += 1) pixels.set(paper, 3 * i);
  const set = (x: number, y: number, c: Bgr) => {
    if (x >= 0 && y >= 0 && x < W && y < H) pixels.set(c, 3 * (y * W + x));
  };
  for (let row = 0; row < 18; row += 1) {
    const top = 40 + row * 23;
    for (let y = top; y < top + 8; y += 1) {
      for (let x = 30; x < W - 30; x += 1) if (x % 9 < 6) set(x, y, INK);
    }
  }
  return { image: { width: W, height: H, pixels }, set };
}

/** A thumb coming in from the left (or right) edge: half an ellipse, lightly shaded. */
function thumb(p: Page, colour: Bgr, side: 'left' | 'right', cy: number): Set<number> {
  const covered = new Set<number>();
  const cx = side === 'left' ? -8 : W + 8;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const u = (x - cx) / 50;
      const v = (y - cy) / 32;
      if (u * u + v * v > 1) continue;
      const shade = 1 - 0.12 * v;
      p.set(x, y, colour.map((c) => Math.round(c * shade)) as unknown as Bgr);
      covered.add(y * W + x);
    }
  }
  return covered;
}

function rect(p: Page, x0: number, y0: number, x1: number, y1: number, colour: Bgr): void {
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) p.set(x, y, colour);
}

describe('finding fingers on a page', () => {
  it('finds a thumb on the page’s edge and covers all of it', () => {
    const p = page(WHITE_PAPER);
    const covered = thumb(p, LIGHT_SKIN, 'left', 220);
    const found = findFingers(p.image);
    expect(found?.fingers).toBe(1);
    let hit = 0;
    for (const i of covered) if (found?.mask[i]) hit += 1;
    expect(hit / covered.size).toBeGreaterThan(0.97);
  });

  it('finds dark skin as surely as light, and thumbs on both edges', () => {
    const p = page(WHITE_PAPER);
    thumb(p, DARK_SKIN, 'left', 150);
    thumb(p, LIGHT_SKIN, 'right', 330);
    expect(findFingers(p.image)?.fingers).toBe(2);
  });

  it('finds a thumb on cream paper, which is itself near skin in colour', () => {
    const p = page(CREAM_PAPER);
    thumb(p, LIGHT_SKIN, 'left', 220);
    expect(findFingers(p.image)?.fingers).toBe(1);
  });

  it('paints the thumb with the paper around it and leaves the text away from it alone', () => {
    const p = page(WHITE_PAPER);
    thumb(p, LIGHT_SKIN, 'left', 220);
    const found = findFingers(p.image);
    expect(found).not.toBeNull();
    const at = (x: number, y: number) => Array.from(found?.fill.subarray(3 * (y * W + x), 3 * (y * W + x) + 3) ?? []);
    at(10, 220).forEach((c, i) => expect(Math.abs(c - (WHITE_PAPER[i] as number))).toBeLessThan(6));
    // Text on the far side of the page, and well clear of the thumb, is not painted over.
    for (let y = 40; y < 48; y += 1) {
      for (let x = 100; x < W - 30; x += 1) expect(found?.mask[y * W + x]).toBe(0);
    }
  });
});

describe('leaving the page’s own print alone', () => {
  it('finds nothing on a page without fingers, white or cream', () => {
    expect(findFingers(page(WHITE_PAPER).image)).toBeNull();
    expect(findFingers(page(CREAM_PAPER).image)).toBeNull();
  });

  it('keeps a passport photo printed on the page, set in or at its edge', () => {
    const inset = page(WHITE_PAPER);
    rect(inset, 250, 30, 330, 130, LIGHT_SKIN);
    expect(findFingers(inset.image)).toBeNull();
    const edge = page(WHITE_PAPER);
    rect(edge, 280, 30, W, 130, LIGHT_SKIN);
    expect(findFingers(edge.image)).toBeNull();
  });

  it('keeps a red stamp at the edge and a decorative border along it', () => {
    const stamp = page(WHITE_PAPER);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        if ((x - 5) ** 2 + (y - 240) ** 2 < 40 ** 2) stamp.set(x, y, [40, 40, 200]);
      }
    }
    expect(findFingers(stamp.image)).toBeNull();

    const border = page(WHITE_PAPER);
    rect(border, 0, 0, 14, H, [160, 200, 250]);
    expect(findFingers(border.image)).toBeNull();
  });
});
