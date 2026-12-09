/**
 * Flattening a curled page in strips.
 *
 * A book page, or a certificate that was kept rolled, bends around one axis: across its width
 * for a book, so its top and bottom edges show as curves while every vertical line printed on
 * it stays straight in the photo (a straight line in space projects to a straight line). Two
 * curves — "rails" along the bent edges — therefore describe the whole page: each straight
 * "rung" between matching points on the rails is one vertical line of the page.
 *
 * The page is cut into narrow strips between rungs. Each strip is close enough to flat that one
 * perspective warp straightens it, and the warped strips laid side by side make the flat page.
 * OpenCV's free-form `remap` is not in the native binding; `warpPerspective` per strip and
 * `hconcat` / `vconcat` are.
 *
 * Rungs are spaced by the page's true width, not by distance along the curved edge in the
 * photo. Near a book's spine the paper turns away from the camera and looks squeezed; a rung's
 * length in the photo shrinks with its distance from the camera, which gives each rung's depth
 * and so the page's real shape (`rungDepths`).
 *
 * Pure, so it is unit tested; the warps themselves run in `document-vision.ts`.
 */

import type { Point, Quad, Size } from './geometry';

/** A point along a rail, for t from 0 (one corner) to 1 (the next). */
export type Rail = (t: number) => Point;

export type CurlRails = {
  /**
   * `columns`: the rails are the page's top and bottom edges (a book lying open), and strips are
   * side by side. `rows`: the rails are its left and right edges (the page turned a quarter in
   * the photo, or curled the other way), and strips are stacked.
   */
  readonly direction: 'columns' | 'rows';
  /** Top edge from top-left to top-right (`columns`), or left edge from top-left to bottom-left. */
  readonly first: Rail;
  /** Bottom edge from bottom-left to bottom-right, or right edge from top-right to bottom-right. */
  readonly second: Rail;
};

/** The pinhole camera that took the photo: its optical centre and focal length, in pixels. */
export type Camera = {
  readonly centre: Point;
  readonly focal: number;
};

export type Strip = {
  /** The strip's corners in the source image: top-left, top-right, bottom-right, bottom-left. */
  readonly source: Quad;
  /** Its width (`columns`) or height (`rows`) in the flat page, in pixels. */
  readonly length: number;
};

export type StripPlan = {
  readonly direction: CurlRails['direction'];
  readonly strips: readonly Strip[];
};

/** Rungs sampled along the rails to measure the page's width. */
const RUNG_SAMPLES = 256;

/** A rail running straight from its own ends: the page as if it were not bent. */
function chord(rail: Rail): Rail {
  const a = rail(0);
  const b = rail(1);
  return (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
}

/**
 * The page's true width up to each sampled rung, as running totals from the first rung
 * (index 0) to the last (`RUNG_SAMPLES`).
 *
 * With a camera, each rung is placed in space: a rung's length in the photo is inversely
 * proportional to its distance from the camera, because every rung is the same line on paper
 * (the page's height). Its midpoint's photo position then fixes where it is across. Distances
 * between successive rungs in space add up to the page's width, in page heights.
 *
 * Without one (a page already flattened once, by Google's scanner or a first warp) the rungs'
 * midpoints are measured in the image, which still counts the extra length of a curve.
 */
function rungDistances(rails: CurlRails, camera: Camera | null): Float64Array {
  const totals = new Float64Array(RUNG_SAMPLES + 1);
  let previous: readonly [number, number, number] | null = null;
  for (let i = 0; i <= RUNG_SAMPLES; i += 1) {
    const t = i / RUNG_SAMPLES;
    const a = rails.first(t);
    const b = rails.second(t);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    let here: readonly [number, number, number];
    if (camera) {
      const length = Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y));
      // Depth is focal / length in page heights; the midpoint's ray scaled to that depth.
      here = [(mx - camera.centre.x) / length, (my - camera.centre.y) / length, camera.focal / length];
    } else {
      here = [mx, my, 0];
    }
    if (previous) {
      totals[i] =
        (totals[i - 1] as number) +
        Math.hypot(here[0] - previous[0], here[1] - previous[1], here[2] - previous[2]);
    }
    previous = here;
  }
  return totals;
}

/**
 * How much wider (`columns`) or taller (`rows`) the bent page is than it looks with straight
 * edges between the same corners: its true width over the width of the unbent quad, measured
 * the same way. Multiplies the quad's own aspect (`pageAspect`) for `columns` and divides it for
 * `rows`. At least 1 in practice; never below 0.8, which only a broken outline could give.
 */
export function curlGain(rails: CurlRails, camera: Camera | null): number {
  const bent = rungDistances(rails, camera);
  const straight = rungDistances(
    { direction: rails.direction, first: chord(rails.first), second: chord(rails.second) },
    camera,
  );
  const gain = (bent[RUNG_SAMPLES] as number) / Math.max(1e-9, straight[RUNG_SAMPLES] as number);
  return Number.isFinite(gain) ? Math.max(0.8, gain) : 1;
}

/** The rail parameter t at which the running total in `totals` reaches `target`. */
function parameterAt(totals: Float64Array, target: number): number {
  let lo = 0;
  let hi = RUNG_SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((totals[mid] as number) <= target) lo = mid;
    else hi = mid;
  }
  const a = totals[lo] as number;
  const b = totals[hi] as number;
  const share = b > a ? (target - a) / (b - a) : 0;
  return (lo + Math.min(1, Math.max(0, share))) / RUNG_SAMPLES;
}

/**
 * Cuts the page between `rails` into `count` strips of equal true width (`rungDistances`) and
 * shares `length` pixels — the flat page's width for `columns`, its height for `rows` — between
 * them, so that the strips laid side by side (or stacked) make the whole page.
 */
export function planStrips(
  rails: CurlRails,
  length: number,
  count: number,
  camera: Camera | null,
): StripPlan {
  const n = Math.max(1, Math.min(Math.round(count), Math.floor(length)));
  const totals = rungDistances(rails, camera);
  const total = totals[RUNG_SAMPLES] as number;
  const cuts: number[] = [0];
  for (let k = 1; k < n; k += 1) cuts.push(parameterAt(totals, (total * k) / n));
  cuts.push(1);

  const strips: Strip[] = [];
  for (let k = 0; k < n; k += 1) {
    const t0 = cuts[k] as number;
    const t1 = cuts[k + 1] as number;
    const size = Math.round((length * (k + 1)) / n) - Math.round((length * k) / n);
    const source: Quad =
      rails.direction === 'columns'
        ? [rails.first(t0), rails.first(t1), rails.second(t1), rails.second(t0)]
        : [rails.first(t0), rails.second(t0), rails.second(t1), rails.first(t1)];
    strips.push({ source, length: size });
  }
  return { direction: rails.direction, strips };
}

/**
 * The pixel corners a strip of the flat page is warped onto, for a strip `length` long across
 * and `span` long the other way. Its edges sit on pixel edges (−0.5 and size − 0.5 in OpenCV's
 * pixel-centre coordinates), so neighbouring strips meet without a doubled or missing column.
 */
export function stripTarget(direction: CurlRails['direction'], length: number, span: number): Quad {
  const w = direction === 'columns' ? length : span;
  const h = direction === 'columns' ? span : length;
  return [
    { x: -0.5, y: -0.5 },
    { x: w - 0.5, y: -0.5 },
    { x: w - 0.5, y: h - 0.5 },
    { x: -0.5, y: h - 0.5 },
  ];
}

/** The size of one strip's warp output (`stripTarget`). */
export function stripSize(direction: CurlRails['direction'], length: number, span: number): Size {
  return direction === 'columns'
    ? { width: length, height: span }
    : { width: span, height: length };
}
