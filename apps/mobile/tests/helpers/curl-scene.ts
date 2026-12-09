/**
 * Synthetic photos of bent pages, for testing curl tracing and flattening without a camera.
 *
 * A page (width `aspect` × height 1, in page heights) bends round one axis like an open book or
 * a rolled certificate, sits in front of a pinhole camera with the phone's focal length, and is
 * rendered over a grained desk. Its print is text lines and thin vertical rules at known places,
 * so a flattened result can be checked against where the print really is.
 */

import type { Point, Quad } from '../../lib/scan/geometry';
import { solveLinear } from '../../lib/scan/least-squares';
import type { GrayImage } from '../../lib/scan/page-lines';

export type SceneOptions = {
  readonly width: number;
  readonly height: number;
  /** Page width over height. */
  readonly aspect: number;
  /** Camera to page distance, in page heights. */
  readonly depth: number;
  /** Surface angle (radians) reached at the far end of the bend; 0 is a flat page. */
  readonly bendAngle: number;
  /** 1 bends evenly (a roll); larger concentrates the bend at the far end (a book's spine). */
  readonly bendPower: number;
  /** `across`: the page bends across its width (top and bottom edges curve). `down`: its height. */
  readonly bendAxis: 'across' | 'down';
  /** Turn of the page about the camera's axis, radians. */
  readonly roll?: number;
  /** Page centre offset from the optical axis, in page heights. */
  readonly shift?: Point;
  readonly paper?: number;
  /** Mean desk brightness; grain of ±25 is added. */
  readonly desk?: number;
  /** Where the vertical rules are printed, as shares of the page's width. */
  readonly rules?: readonly number[];
  /** Moves every text line up (negative) or down by this share of the page's height. */
  readonly lineShift?: number;
  /** A book's board cover showing round the page: how far it reaches past it, and its tone. */
  readonly cover?: { readonly overhang: number; readonly tone: number };
};

export type Scene = {
  readonly image: GrayImage;
  /** Projected page corners, clockwise from top-left. */
  readonly corners: Quad;
  /** Projects page coordinates (u across 0…aspect, v down 0…1) into the image. */
  readonly project: (u: number, v: number) => Point;
  readonly options: SceneOptions;
};

export const FOCAL_SHARE = 0.75;

/** Text line centres (shares of the page's height) and their half-height. */
export const LINE_CENTRES: readonly number[] = Array.from({ length: 19 }, (_, k) => 0.12 + 0.04 * k);
export const LINE_HALF_HEIGHT = 0.009;
const MARGIN = 0.08;

function hash(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/** Print at page share (s across 0…1, v down 0…1): true for ink. */
export function inkAt(s: number, v: number, rules: readonly number[], lineShift = 0): boolean {
  for (const r of rules) if (Math.abs(s - r) < 0.0025 && v > 0.06 && v < 0.94) return true;
  if (s < MARGIN || s > 1 - MARGIN) return false;
  for (let k = 0; k < LINE_CENTRES.length; k += 1) {
    const c = (LINE_CENTRES[k] as number) + lineShift;
    if (Math.abs(v - c) > LINE_HALF_HEIGHT) continue;
    // Words of varying length with gaps, each made of character-sized strokes.
    const along = (s - MARGIN) / (1 - 2 * MARGIN);
    const word = Math.floor(along * 9 + hash(k, 1) * 3);
    const inWord = (along * 9 + hash(k, 1) * 3) % 1;
    if (inWord > 0.82 + 0.1 * hash(k, word)) return false;
    return (s * 260) % 1 < 0.72;
  }
  return false;
}

/**
 * The bent page's surface: page coordinates to camera space. Built from the surface angle along
 * the bending direction, integrated so distances along the paper are kept.
 */
function surface(options: SceneOptions): (u: number, v: number) => [number, number, number] {
  const steps = 2000;
  const span = options.bendAxis === 'across' ? options.aspect : 1;
  const along = new Float64Array(steps + 1);
  const rise = new Float64Array(steps + 1);
  for (let i = 1; i <= steps; i += 1) {
    const s = ((i - 0.5) / steps) * span;
    const angle = options.bendAngle * (s / span) ** options.bendPower;
    along[i] = (along[i - 1] as number) + (Math.cos(angle) * span) / steps;
    rise[i] = (rise[i - 1] as number) + (Math.sin(angle) * span) / steps;
  }
  // Linear beyond the page's ends, so a cover reaching past it continues the surface.
  const at = (table: Float64Array, s: number) => {
    const x = (s / span) * steps;
    const i = Math.min(steps - 1, Math.max(0, Math.floor(x)));
    const f = x - i;
    return (table[i] as number) * (1 - f) + (table[i + 1] as number) * f;
  };
  const centreAlong = (along[steps] as number) / 2;
  const centreRise = (rise[steps] as number) / 2;
  const roll = options.roll ?? 0;
  const shift = options.shift ?? { x: 0, y: 0 };
  return (u, v) => {
    let x: number;
    let y: number;
    let z: number;
    if (options.bendAxis === 'across') {
      x = at(along, u) - centreAlong;
      y = v - 0.5;
      z = at(rise, u) - centreRise;
    } else {
      x = u - options.aspect / 2;
      y = at(along, v) - centreAlong;
      z = at(rise, v) - centreRise;
    }
    const rx = x * Math.cos(roll) - y * Math.sin(roll) + shift.x;
    const ry = x * Math.sin(roll) + y * Math.cos(roll) + shift.y;
    return [rx, ry, options.depth + z];
  };
}

export function renderScene(options: SceneOptions): Scene {
  const { width, height, aspect } = options;
  const focal = FOCAL_SHARE * Math.max(width, height);
  const place = surface(options);
  const project = (u: number, v: number): Point => {
    const [x, y, z] = place(u, v);
    return { x: width / 2 + (focal * x) / z, y: height / 2 + (focal * y) / z };
  };
  const paper = options.paper ?? 215;
  const desk = options.desk ?? 70;
  const rules = options.rules ?? [];
  const lineShift = options.lineShift ?? 0;

  // Rendered at twice the size, then averaged down, for soft (anti-aliased) edges. Pixel centres
  // sit on whole coordinates, as in OpenCV: pixel x covers x − 0.5 to x + 0.5.
  const W = width * 2;
  const H = height * 2;
  const value = new Float32Array(W * H).fill(-1);
  const pageHeight = (focal * 2) / Math.max(0.3, options.depth - 0.3);
  const vSteps = Math.ceil(pageHeight * 2.2);
  const uSteps = Math.ceil(pageHeight * aspect * 2.2);
  if (options.cover) {
    const o = options.cover.overhang;
    const cu = Math.ceil(uSteps * (1 + (2 * o) / aspect));
    const cv = Math.ceil(vSteps * (1 + 2 * o));
    for (let i = 0; i <= cu; i += 1) {
      const u = -o + (i / cu) * (aspect + 2 * o);
      for (let j = 0; j <= cv; j += 1) {
        const p = project(u, -o + (j / cv) * (1 + 2 * o));
        const px = Math.floor(p.x * 2 + 1);
        const py = Math.floor(p.y * 2 + 1);
        if (px >= 0 && py >= 0 && px < W && py < H) value[py * W + px] = options.cover.tone;
      }
    }
  }
  for (let i = 0; i <= uSteps; i += 1) {
    const u = (i / uSteps) * aspect;
    for (let j = 0; j <= vSteps; j += 1) {
      const v = j / vSteps;
      const p = project(u, v);
      const px = Math.floor(p.x * 2 + 1);
      const py = Math.floor(p.y * 2 + 1);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      value[py * W + px] = inkAt(u / aspect, v, rules, lineShift) ? 45 : paper;
    }
  }
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const v = value[(2 * y + dy) * W + 2 * x + dx] as number;
        sum += v < 0 ? desk + 50 * (hash(x, y) - 0.5) : v;
      }
      pixels[y * width + x] = Math.max(0, Math.min(255, Math.round(sum / 4)));
    }
  }
  return {
    image: { width, height, pixels },
    corners: [project(0, 0), project(aspect, 0), project(aspect, 1), project(0, 1)],
    project,
    options,
  };
}

/** The 3 × 3 homography (row-major) taking the four `from` points to the four `to` points. */
export function homography(from: Quad, to: Quad): Float64Array {
  const a = new Float64Array(64);
  const b = new Float64Array(8);
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i] as Point;
    const { x: u, y: v } = to[i] as Point;
    a.set([x, y, 1, 0, 0, 0, -u * x, -u * y], i * 16);
    a.set([0, 0, 0, x, y, 1, -v * x, -v * y], i * 16 + 8);
    b[2 * i] = u;
    b[2 * i + 1] = v;
  }
  const h = solveLinear(a, b, 8);
  if (!h) throw new Error('degenerate quad');
  return Float64Array.from([...h, 1]);
}

export function applyHomography(h: Float64Array, p: Point): Point {
  const w = (h[6] as number) * p.x + (h[7] as number) * p.y + (h[8] as number);
  return {
    x: ((h[0] as number) * p.x + (h[1] as number) * p.y + (h[2] as number)) / w,
    y: ((h[3] as number) * p.x + (h[4] as number) * p.y + (h[5] as number)) / w,
  };
}

function bilinear(image: GrayImage, x: number, y: number): number {
  const cx = Math.min(image.width - 1, Math.max(0, x));
  const cy = Math.min(image.height - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const w = image.width;
  const p = image.pixels;
  return (
    ((p[y0 * w + x0] as number) * (1 - fx) + (p[y0 * w + x1] as number) * fx) * (1 - fy) +
    ((p[y1 * w + x0] as number) * (1 - fx) + (p[y1 * w + x1] as number) * fx) * fy
  );
}

/**
 * What OpenCV's `warpPerspective` does with an inverse map: each output pixel centre is taken
 * back through the homography from `target` to `source` and read from `image`.
 */
export function warpQuad(
  image: GrayImage,
  source: Quad,
  target: Quad,
  width: number,
  height: number,
): GrayImage {
  const back = homography(target, source);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const s = applyHomography(back, { x, y });
      pixels[y * width + x] = Math.round(bilinear(image, s.x, s.y));
    }
  }
  return { width, height, pixels };
}

/** Joins images of equal height side by side (`columns`) or of equal width stacked (`rows`). */
export function concat(parts: readonly GrayImage[], direction: 'columns' | 'rows'): GrayImage {
  if (direction === 'columns') {
    const height = (parts[0] as GrayImage).height;
    const width = parts.reduce((sum, p) => sum + p.width, 0);
    const pixels = new Uint8Array(width * height);
    let left = 0;
    for (const part of parts) {
      for (let y = 0; y < height; y += 1) {
        pixels.set(part.pixels.subarray(y * part.width, (y + 1) * part.width), y * width + left);
      }
      left += part.width;
    }
    return { width, height, pixels };
  }
  const width = (parts[0] as GrayImage).width;
  const height = parts.reduce((sum, p) => sum + p.height, 0);
  const pixels = new Uint8Array(width * height);
  let top = 0;
  for (const part of parts) {
    pixels.set(part.pixels, top * width);
    top += part.height;
  }
  return { width, height, pixels };
}

/**
 * Where each text line runs in a flattened page: per line, the ink's centre row in each of
 * `bands` vertical bands across the text block (NaN where a band has no ink near the line).
 * `expected` is each line's centre as a share of the page's height.
 */
export function lineRows(page: GrayImage, bands: number): number[][] {
  const rows: number[][] = [];
  const left = Math.round(page.width * (MARGIN + 0.01));
  const right = Math.round(page.width * (1 - MARGIN - 0.01));
  for (const centre of LINE_CENTRES) {
    const cy = centre * page.height;
    const reach = 0.02 * page.height;
    const line: number[] = [];
    for (let b = 0; b < bands; b += 1) {
      const x0 = Math.round(left + ((right - left) * b) / bands);
      const x1 = Math.round(left + ((right - left) * (b + 1)) / bands);
      let sum = 0;
      let weight = 0;
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(page.height - 1, cy + reach); y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const ink = Math.max(0, 150 - (page.pixels[y * page.width + x] as number));
          sum += ink * y;
          weight += ink;
        }
      }
      line.push(weight > 0 ? sum / weight : Number.NaN);
    }
    rows.push(line);
  }
  return rows;
}

/** Column of a vertical rule in a flattened page near `expected` x: the darkest column. */
export function ruleColumn(page: GrayImage, expected: number, reach: number): number {
  let best = expected;
  let bestInk = -1;
  const y0 = Math.round(page.height * 0.3);
  const y1 = Math.round(page.height * 0.7);
  for (let x = Math.max(0, Math.round(expected - reach)); x <= Math.min(page.width - 1, expected + reach); x += 1) {
    let ink = 0;
    for (let y = y0; y < y1; y += 1) ink += 255 - (page.pixels[y * page.width + x] as number);
    if (ink > bestInk) {
      bestInk = ink;
      best = x;
    }
  }
  return best;
}
