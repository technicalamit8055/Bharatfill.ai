/**
 * Traces a page's real edges, curved or straight, between corners already found.
 *
 * `page-lines.ts` finds pages from straight edges. A book lying open, or a certificate that was
 * kept rolled, has edges that bow: the straight line between two corners runs off the paper for
 * part of its length, so the page is either missed or cut with a wedge of desk showing. Here
 * each side is followed as it really runs, from corner to corner, so the page can be found and
 * then flattened in strips (`curl-strips.ts`).
 *
 * Along a side, the brightness profile across it is read at stations a few pixels apart. A page
 * edge is a step with paper (brighter) inside; the bottoms of text lines and the gaps between
 * words near the edge, a book's cover beyond it, and desk grain make steps too. At each station
 * the outermost step that holds over a wider stretch (grain does not) and has paper inside (a
 * cover does not) is the edge's likely place, and steps further in count for little, since text
 * always lies inside the page's edge. The best continuous path of steps along the side (dynamic
 * programming) is then fitted with a smooth curve that ignores stray stations — a thumb over the
 * edge, a patch of glare.
 *
 * Pure, so it is unit tested; the greyscale image comes from OpenCV.
 */

import type { Camera, CurlRails, Rail } from './curl-strips';
import type { Point, Quad, Size } from './geometry';
import { NormalEquations, robustScale, tukeyWeight } from './least-squares';
import { type GrayImage, onFrameBorder } from './page-lines';

export type CurveOptions = {
  /** How far either side of the straight side the edge is looked for, as a share of its length. */
  readonly bandShare: number;
  readonly minBand: number;
  /** Pixels compared on each side of a candidate edge point. */
  readonly window: number;
  /**
   * Pixels compared on each side when checking that a whole path is a sustained step, as a share
   * of the side's length, and at least `minBroadWindow`.
   */
  readonly broadShare: number;
  readonly minBroadWindow: number;
  /** Pixels between stations along the side, and the fewest and most stations a side gets. */
  readonly spacing: number;
  readonly minStations: number;
  readonly maxStations: number;
  /** Share of the side at each end left out, where the neighbouring side's edge interferes. */
  readonly endMargin: number;
  /** A step: inside brighter by this share and by at least `minStep` levels (as `page-lines`). */
  readonly minContrast: number;
  readonly minStep: number;
  /** Cost of the path turning, per station, for a slope of 1 pixel per pixel. */
  readonly slopePenalty: number;
  /** Cost of the path's ends lying a whole band away from the corners. */
  readonly endPenalty: number;
  /** Share of stations a path must step at to count as an edge. */
  readonly minPathSupport: number;
  /**
   * A path's inside must be at least this share of the paper's brightness by the side (the
   * brighter stretch of the band). A cover or a desk plank beyond the page fails it.
   */
  readonly paperShare: number;
  /**
   * What a step further inside than a station's outermost edge-like step counts for: the gaps
   * between words and the bottoms of text lines near the edge are steps too, often stronger
   * than paper against a light desk, but they always lie inside the page's edge.
   */
  readonly innerWeight: number;
  /** Sine terms in the fitted bend, and how strongly sharp bends are discouraged. */
  readonly terms: number;
  readonly smoothing: number;
  readonly iterations: number;
};

export const DEFAULT_CURVE: CurveOptions = {
  bandShare: 0.08,
  minBand: 4,
  window: 3,
  broadShare: 0.012,
  minBroadWindow: 4,
  spacing: 6,
  minStations: 12,
  maxStations: 96,
  endMargin: 0.015,
  minContrast: 0.06,
  minStep: 4,
  slopePenalty: 0.03,
  endPenalty: 0.3,
  minPathSupport: 0.55,
  paperShare: 0.8,
  innerWeight: 0.2,
  terms: 8,
  smoothing: 1e-6,
  iterations: 6,
};

export type SideCurve = {
  readonly p: Point;
  readonly q: Point;
  /** Unit normal pointing into the page: to the right of p → q, y growing downward. */
  readonly normal: Point;
  readonly length: number;
  /** Where the fitted edge passes the ends of the side: offsets along `normal`, in pixels. */
  readonly start: number;
  readonly end: number;
  /**
   * The bend: offset(t) = start·(1 − t) + end·t + Σ bendTerms[j − 1]·sin(jπt), for t from 0
   * at p to 1 at q.
   */
  readonly bendTerms: readonly number[];
  /** Share of the stations looked at where the fitted edge is a step with paper inside. */
  readonly support: number;
  /** Robust spread of the traced points about the fitted curve, pixels. */
  readonly spread: number;
  /** Largest distance between the curve and the straight line through its own ends, pixels. */
  readonly bend: number;
};

function sample(image: GrayImage, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x > image.width - 1 || y > image.height - 1) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const w = image.width;
  const a = image.pixels[y0 * w + x0] as number;
  const b = image.pixels[y0 * w + x1] as number;
  const c = image.pixels[y1 * w + x0] as number;
  const d = image.pixels[y1 * w + x1] as number;
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/** Brightness profiles across a side, one per station, and the steps read from them. */
type Profiles = {
  readonly stations: number;
  readonly band: number;
  /** Offsets run from −band to +band: `offsets` = 2·band + 1 per station. */
  readonly offsets: number;
  readonly t: Float64Array;
  /** Whether the station's whole profile lies inside the image. */
  readonly inside: Uint8Array;
  /** Relative step (inside minus outside, over inside), capped; 0 where none. */
  readonly score: Float32Array;
  /** Whether the step passes the contrast test. */
  readonly step: Uint8Array;
  /** Mean brightness just inside each offset. */
  readonly within: Float32Array;
  /** The narrow step at each offset, signed: where its peak is places the edge to sub-pixel. */
  readonly contrast: Float32Array;
  /**
   * The step over the broad window each side: desk grain makes narrow steps at random but
   * averages out over a wider stretch, while paper against desk does not.
   */
  readonly broad: Float32Array;
  /** The paper's brightness by this side: the brighter stretch of the inner half of the band. */
  readonly paper: number;
};

/**
 * What a single step can count for at most, so one black object cannot outweigh a whole edge.
 * Approached smoothly (`stepScore`) rather than cut off, so the score still peaks where a
 * strong edge really is instead of tying across the pixels either side of it.
 */
const SCORE_CAP = 0.6;

function stepScore(relative: number): number {
  return SCORE_CAP * (1 - Math.exp(-relative / SCORE_CAP));
}

function readProfiles(
  p: Point,
  q: Point,
  normal: Point,
  length: number,
  image: GrayImage,
  options: CurveOptions,
): Profiles {
  const stations = Math.max(
    options.minStations,
    Math.min(options.maxStations, Math.round(length / options.spacing)),
  );
  const band = Math.max(options.minBand, Math.round(options.bandShare * length));
  const offsets = 2 * band + 1;
  const w = options.window;
  const wide = Math.max(w, options.minBroadWindow, Math.round(options.broadShare * length));
  const reach = band + wide;
  const t = new Float64Array(stations);
  const inside = new Uint8Array(stations);
  const score = new Float32Array(stations * offsets);
  const step = new Uint8Array(stations * offsets);
  const within = new Float32Array(stations * offsets);
  const contrastAt = new Float32Array(stations * offsets);
  const broad = new Float32Array(stations * offsets);
  // Running sums of the profile: sums[i] is the total of its first i samples.
  const sums = new Float64Array(2 * reach + 2);
  const innerHalf: number[] = [];
  /** Mean of the profile over offsets from..to, both included. */
  const mean = (from: number, to: number) =>
    ((sums[to + reach + 1] as number) - (sums[from + reach] as number)) / (to - from + 1);

  for (let k = 0; k < stations; k += 1) {
    const tk = options.endMargin + ((1 - 2 * options.endMargin) * k) / Math.max(1, stations - 1);
    t[k] = tk;
    const cx = p.x + (q.x - p.x) * tk;
    const cy = p.y + (q.y - p.y) * tk;
    let complete = true;
    for (let d = -reach; d <= reach; d += 1) {
      const v = sample(image, cx + normal.x * d, cy + normal.y * d);
      if (v === null) {
        complete = false;
        break;
      }
      sums[d + reach + 1] = (sums[d + reach] as number) + v;
      if (d >= w && d <= band && (d - w) % 2 === 0) innerHalf.push(v);
    }
    if (!complete) continue;
    inside[k] = 1;

    for (let d = -band; d <= band; d += 1) {
      const inner = mean(d + 1, d + w);
      const index = k * offsets + d + band;
      within[index] = inner;
      const sustained = mean(d + 1, d + wide) - mean(d - wide, d - 1);
      broad[index] = sustained;
      const contrast = inner - mean(d - w, d - 1);
      contrastAt[index] = contrast;
      if (contrast <= 0) continue;
      // Scored by the weaker of the narrow and broad steps: sharp where the edge is, and near
      // nothing in desk grain, whose narrow steps do not hold over the broad window.
      if (sustained > 0) {
        score[index] = stepScore(Math.min(contrast, sustained) / Math.max(inner, 1));
      }
      if (contrast >= Math.max(options.minStep, options.minContrast * inner)) step[index] = 1;
    }
  }

  innerHalf.sort((a, b) => a - b);
  const paper = innerHalf.length
    ? (innerHalf[Math.floor(0.8 * (innerHalf.length - 1))] as number)
    : 0;

  // Steps inside each station's outermost edge-like step count for little (`innerWeight`).
  const need = Math.max(options.minStep, options.minContrast * paper);
  for (let k = 0; k < stations; k += 1) {
    if (!inside[k]) continue;
    let outermost = -1;
    for (let i = 0; i < offsets; i += 1) {
      const index = k * offsets + i;
      if (
        step[index] &&
        (broad[index] as number) >= need &&
        (within[index] as number) >= options.paperShare * paper
      ) {
        outermost = i;
        break;
      }
    }
    if (outermost < 0) continue;
    for (let i = outermost + 2; i < offsets; i += 1) {
      const index = k * offsets + i;
      score[index] = (score[index] as number) * options.innerWeight;
    }
  }

  return {
    stations,
    band,
    offsets,
    t,
    inside,
    score,
    step,
    within,
    contrast: contrastAt,
    broad,
    paper,
  };
}

/**
 * The best path of offsets through the profiles (one per station), by dynamic programming:
 * the most step along the way, turning as little as it can, with its ends near the corners.
 */
function bestPath(profiles: Profiles, options: CurveOptions, spacing: number): Int32Array | null {
  const { stations, band, offsets, score, inside } = profiles;
  const maxJump = Math.max(2, Math.ceil(1.5 * spacing));
  const slope = options.slopePenalty / (spacing * spacing);
  const total = new Float64Array(stations * offsets).fill(Number.NEGATIVE_INFINITY);
  const from = new Int32Array(stations * offsets).fill(-1);
  const endCost = (d: number) => options.endPenalty * (d / band) ** 2;

  for (let k = 0; k < stations; k += 1) {
    for (let i = 0; i < offsets; i += 1) {
      const d = i - band;
      const gain = inside[k] ? (score[k * offsets + i] as number) : 0;
      const here = k * offsets + i;
      if (k === 0) {
        total[here] = gain - endCost(d);
        continue;
      }
      let best = Number.NEGATIVE_INFINITY;
      let bestFrom = -1;
      const lo = Math.max(0, i - maxJump);
      const hi = Math.min(offsets - 1, i + maxJump);
      for (let j = lo; j <= hi; j += 1) {
        const prior = total[(k - 1) * offsets + j] as number;
        if (prior === Number.NEGATIVE_INFINITY) continue;
        const value = prior - slope * (i - j) * (i - j);
        if (value > best) {
          best = value;
          bestFrom = j;
        }
      }
      if (bestFrom < 0) continue;
      total[here] = best + gain - (k === stations - 1 ? endCost(d) : 0);
      from[here] = bestFrom;
    }
  }
  let end = -1;
  let endValue = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < offsets; i += 1) {
    const value = total[(stations - 1) * offsets + i] as number;
    if (value > endValue) {
      endValue = value;
      end = i;
    }
  }
  if (end < 0) return null;
  const path = new Int32Array(stations);
  for (let k = stations - 1; k >= 0; k -= 1) {
    path[k] = end - band;
    end = from[k * offsets + end] as number;
    if (k > 0 && end < 0) return null;
  }
  return path;
}

/** Whether there is a step at `offset` of station `k`, give or take a pixel. */
function stepNear(profiles: Profiles, k: number, offset: number): boolean {
  const { band, offsets, step } = profiles;
  for (let d = offset - 1; d <= offset + 1; d += 1) {
    if (d < -band || d > band) continue;
    if (step[k * offsets + d + band]) return true;
  }
  return false;
}

/** Reach (pixels) either side of a path's offset searched for the step's own peak. */
const SNAP_REACH = 2;

/**
 * The offset of the strongest narrow step within `SNAP_REACH` of `offset` at station `k`. The
 * path turns as little as it can, so it may run a pixel or two beside an edge it follows.
 */
function snap(profiles: Profiles, k: number, offset: number): number {
  const { band, offsets, contrast } = profiles;
  let best = offset;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (let d = Math.max(-band, offset - SNAP_REACH); d <= Math.min(band, offset + SNAP_REACH); d += 1) {
    const value = contrast[k * offsets + d + band] as number;
    if (value > bestValue) {
      bestValue = value;
      best = d;
    }
  }
  return best;
}

/**
 * The edge's position at station `k` to a fraction of a pixel: the peak of a parabola through
 * the step at `offset` and its two neighbours. Whole-pixel offsets alone leave a bias of up to
 * half a pixel along a whole side, which the smooth fit cannot average away.
 */
function subPixel(profiles: Profiles, k: number, offset: number): number {
  const { band, offsets, contrast } = profiles;
  if (offset <= -band || offset >= band) return offset;
  const at = (d: number) => contrast[k * offsets + d + band] as number;
  const before = at(offset - 1);
  const here = at(offset);
  const after = at(offset + 1);
  const curvature = before - 2 * here + after;
  if (curvature >= 0) return offset;
  return offset + Math.max(-0.5, Math.min(0.5, (0.5 * (before - after)) / curvature));
}

type PathSummary = {
  readonly path: Int32Array;
  /** Share of the stations looked at where the path steps. */
  readonly support: number;
  /** Mean offset: smaller is further out. */
  readonly mean: number;
  /**
   * Whether it looks like a page's edge all along: paper just inside it, and a step that holds
   * over a wider stretch either side (desk grain gives narrow steps at random, which do not).
   */
  readonly edgeLike: boolean;
};

function summarise(profiles: Profiles, path: Int32Array, options: CurveOptions): PathSummary {
  let looked = 0;
  let stepping = 0;
  let sum = 0;
  const insides: number[] = [];
  const broads: number[] = [];
  for (let k = 0; k < profiles.stations; k += 1) {
    sum += path[k] as number;
    if (!profiles.inside[k]) continue;
    looked += 1;
    const at = snap(profiles, k, path[k] as number);
    if (stepNear(profiles, k, at)) stepping += 1;
    const index = k * profiles.offsets + at + profiles.band;
    insides.push(profiles.within[index] as number);
    broads.push(profiles.broad[index] as number);
  }
  const middle = (values: number[]) =>
    values.length ? (values.sort((a, b) => a - b)[values.length >> 1] as number) : 0;
  const sustained = middle(broads);
  return {
    path,
    support: looked ? stepping / looked : 0,
    mean: sum / Math.max(1, profiles.stations),
    edgeLike:
      middle(insides) >= options.paperShare * profiles.paper &&
      sustained >= Math.max(options.minStep, options.minContrast * profiles.paper),
  };
}

/**
 * The page's edge along the side: the best path of steps, if it steps often enough and looks
 * like a page's edge (`edgeLike`).
 */
function edgePath(profiles: Profiles, options: CurveOptions, spacing: number): PathSummary | null {
  const strongest = bestPath(profiles, options, spacing);
  if (!strongest) return null;
  const summary = summarise(profiles, strongest, options);
  return summary.support >= options.minPathSupport && summary.edgeLike ? summary : null;
}

function curveRow(t: number, terms: number, row: Float64Array): void {
  row[0] = 1 - t;
  row[1] = t;
  for (let j = 1; j <= terms; j += 1) row[j + 1] = Math.sin(j * Math.PI * t);
}

/** The bend part of a fitted side: zero at both ends. */
export function bendOffset(curve: SideCurve, t: number): number {
  let sum = 0;
  curve.bendTerms.forEach((c, i) => {
    sum += c * Math.sin((i + 1) * Math.PI * t);
  });
  return sum;
}

/**
 * How steeply the fitted edge meets the end of its side (`atEnd`, else its start), in pixels of
 * offset per pixel along the side.
 */
export function endSlope(curve: SideCurve, atEnd: boolean): number {
  let derivative = curve.end - curve.start;
  curve.bendTerms.forEach((c, i) => {
    const j = i + 1;
    derivative += c * j * Math.PI * (atEnd && j % 2 ? -1 : 1);
  });
  return derivative / curve.length;
}

/** The fitted edge's offset from the straight side at `t`, ends included. */
export function curveOffset(curve: SideCurve, t: number): number {
  return curve.start * (1 - t) + curve.end * t + bendOffset(curve, t);
}

/**
 * Follows the page's edge along the side from `p` to `q` (clockwise round the page, so the
 * paper is on the side's right) and fits a smooth curve to it. Null when the side is too short,
 * mostly outside the image, or has no edge with paper inside along it.
 */
export function traceSide(
  p: Point,
  q: Point,
  image: GrayImage,
  options: CurveOptions = DEFAULT_CURVE,
): SideCurve | null {
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (length < 4 * options.minStations) return null;
  const normal = { x: -(q.y - p.y) / length, y: (q.x - p.x) / length };
  const profiles = readProfiles(p, q, normal, length, image, options);
  let looked = 0;
  for (let k = 0; k < profiles.stations; k += 1) looked += profiles.inside[k] as number;
  if (looked < profiles.stations / 2) return null;

  const spacing = (length * (1 - 2 * options.endMargin)) / Math.max(1, profiles.stations - 1);
  const edge = edgePath(profiles, options, spacing);
  if (!edge) return null;

  // Fit only where the path really steps; the rest is the path coasting over a gap.
  const ts: number[] = [];
  const ds: number[] = [];
  for (let k = 0; k < profiles.stations; k += 1) {
    if (!profiles.inside[k]) continue;
    const at = snap(profiles, k, edge.path[k] as number);
    if (stepNear(profiles, k, at)) {
      ts.push(profiles.t[k] as number);
      ds.push(subPixel(profiles, k, at));
    }
  }
  const terms = options.terms;
  const size = terms + 2;
  if (ts.length < size + 2) return null;

  const row = new Float64Array(size);
  const weights = new Float64Array(ts.length).fill(1);
  const residuals = new Float64Array(ts.length);
  let coefficients: Float64Array | null = null;
  let scale = 1;
  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    const equations = new NormalEquations(size);
    for (let i = 0; i < ts.length; i += 1) {
      curveRow(ts[i] as number, terms, row);
      equations.add(row, ds[i] as number, weights[i] as number);
    }
    for (let j = 1; j <= terms; j += 1) {
      equations.penalise(j + 1, options.smoothing * ts.length * (j * Math.PI) ** 4);
    }
    const solved = equations.solve();
    if (!solved) return null;
    coefficients = solved;
    for (let i = 0; i < ts.length; i += 1) {
      curveRow(ts[i] as number, terms, row);
      let fit = 0;
      for (let j = 0; j < size; j += 1) fit += (row[j] as number) * (solved[j] as number);
      residuals[i] = (ds[i] as number) - fit;
    }
    scale = robustScale(residuals, 0.5);
    for (let i = 0; i < ts.length; i += 1) {
      weights[i] = tukeyWeight(residuals[i] as number, scale);
    }
  }
  if (!coefficients) return null;

  const curve: SideCurve = {
    p,
    q,
    normal,
    length,
    start: coefficients[0] as number,
    end: coefficients[1] as number,
    bendTerms: Array.from(coefficients.subarray(2)),
    support: 0,
    spread: scale,
    bend: 0,
  };

  let stepping = 0;
  for (let k = 0; k < profiles.stations; k += 1) {
    if (!profiles.inside[k]) continue;
    if (stepNear(profiles, k, Math.round(curveOffset(curve, profiles.t[k] as number)))) {
      stepping += 1;
    }
  }
  let bend = 0;
  for (let i = 0; i <= 64; i += 1) bend = Math.max(bend, Math.abs(bendOffset(curve, i / 64)));
  return { ...curve, support: stepping / looked, bend };
}

/** The four sides of a clockwise quad, as from-corner and to-corner. */
function sides(quad: Quad): [Point, Point][] {
  return [0, 1, 2, 3].map((i) => [quad[i] as Point, quad[(i + 1) % 4] as Point]);
}

export type CurvedEdgeOptions = {
  /** Share of a side's stations its fitted edge must step at. */
  readonly minSupport: number;
  /** How far the fitted edge may pass a corner, as a share of the side, and at least in pixels. */
  readonly cornerSlack: number;
  readonly minCornerSlack: number;
  readonly curve: CurveOptions;
};

export const DEFAULT_CURVED_EDGES: CurvedEdgeOptions = {
  minSupport: 0.75,
  cornerSlack: 0.04,
  minCornerSlack: 3,
  curve: DEFAULT_CURVE,
};

/**
 * Like `hasPageEdges`, but each side may bow: every side not on the frame's border must have an
 * edge with paper inside running from near one corner to near the next. For outlines whose
 * straight sides failed the step test — a curled page.
 */
export function hasCurvedPageEdges(
  quad: Quad,
  image: GrayImage,
  options: CurvedEdgeOptions = DEFAULT_CURVED_EDGES,
): boolean {
  const size = { width: image.width, height: image.height };
  return sides(quad).every(([p, q]) => {
    if (onFrameBorder(p, q, size)) return true;
    const curve = traceSide(p, q, image, options.curve);
    if (!curve || curve.support < options.minSupport) return false;
    const slack = Math.max(options.minCornerSlack, options.cornerSlack * curve.length);
    return Math.abs(curve.start) <= slack && Math.abs(curve.end) <= slack;
  });
}

/** Steepest a fitted edge may meet a corner for its offset there to move the corner. */
const MAX_CORNER_SLOPE = 0.15;

/**
 * Moves each corner of `quad` onto the page's edges as traced at a sharper scale: by where the
 * fitted edges of its two sides pass it, each along its own side's normal. For curled pages,
 * whose bowed sides the straight-line refinement (`refineQuad`) would pull off their corners. A
 * corner moves at most `maxShift` pixels. Sides on the frame's border or without an edge leave
 * it where it is in their direction, and so does a side still bending steeply where it meets
 * the corner (a book's top edge at the spine): where it passes the corner is extrapolated past
 * its last station, and not to be trusted.
 */
export function refineCornersOnCurves(
  quad: Quad,
  image: GrayImage,
  maxShift: number,
  options: CurveOptions = DEFAULT_CURVE,
): Quad {
  const size = { width: image.width, height: image.height };
  const curves = sides(quad).map(([p, q]) =>
    onFrameBorder(p, q, size) ? null : traceSide(p, q, image, options),
  );
  return quad.map((corner, i) => {
    const incoming = curves[(i + 3) % 4];
    const outgoing = curves[i];
    let dx = 0;
    let dy = 0;
    if (incoming && Math.abs(endSlope(incoming, true)) <= MAX_CORNER_SLOPE) {
      dx += incoming.end * incoming.normal.x;
      dy += incoming.end * incoming.normal.y;
    }
    if (outgoing && Math.abs(endSlope(outgoing, false)) <= MAX_CORNER_SLOPE) {
      dx += outgoing.start * outgoing.normal.x;
      dy += outgoing.start * outgoing.normal.y;
    }
    const shift = Math.hypot(dx, dy);
    if (shift > maxShift) {
      dx *= maxShift / shift;
      dy *= maxShift / shift;
    }
    return {
      x: Math.min(size.width - 1, Math.max(0, corner.x + dx)),
      y: Math.min(size.height - 1, Math.max(0, corner.y + dy)),
    };
  }) as unknown as Quad;
}

/** Traces every side of `quad` that is not on the frame's border, in the image's pixels. */
export function traceSides(
  quad: Quad,
  image: GrayImage,
  options: CurveOptions = DEFAULT_CURVE,
): (SideCurve | null)[] {
  const size = { width: image.width, height: image.height };
  return sides(quad).map(([p, q]) =>
    onFrameBorder(p, q, size) ? null : traceSide(p, q, image, options),
  );
}

export type EdgeCurlOptions = {
  /** Least bend, as a share of the side's length, worth flattening. */
  readonly minBend: number;
  /** A traced side with less support or a wider spread than this is taken as straight. */
  readonly minSupport: number;
  readonly maxSpread: number;
};

export const DEFAULT_EDGE_CURL: EdgeCurlOptions = {
  minBend: 0.008,
  minSupport: 0.6,
  maxSpread: 2.5,
};

/**
 * The rails to flatten a curled page in strips, from its traced sides, or null when no pair of
 * opposite sides bends enough to matter.
 *
 * `quad` is the page in the photo's pixels; `curves` were traced (`traceSides`) on a copy shrunk
 * by `scale`, so their offsets are divided by it. The rails run through the corners of `quad`
 * exactly (only the bend is taken from the traced sides, not where they pass the corners), so a
 * corner the citizen placed stays where it is. The pair that bends more — top and bottom, or
 * left and right — become the rails; the other two are the strips' ends, straight from corner to
 * corner. A side that could not be traced counts as straight.
 */
export function edgeCurlRails(
  quad: Quad,
  curves: readonly (SideCurve | null)[],
  scale: number,
  options: EdgeCurlOptions = DEFAULT_EDGE_CURL,
): CurlRails | null {
  const usable = curves.map((curve) =>
    curve && curve.support >= options.minSupport && curve.spread <= options.maxSpread
      ? curve
      : null,
  );
  const share = (side: number) => {
    const curve = usable[side];
    return curve ? curve.bend / curve.length : 0;
  };
  const across = Math.max(share(0), share(2));
  const down = Math.max(share(1), share(3));
  if (Math.max(across, down) < options.minBend) return null;

  /** A rail along side `side` of `quad`, run forwards or (for `reverse`) backwards. */
  const rail = (side: number, reverse: boolean): Rail => {
    const p = quad[side] as Point;
    const q = quad[(side + 1) % 4] as Point;
    const curve = usable[side] ?? null;
    return (t) => {
      const s = reverse ? 1 - t : t;
      const offset = curve ? bendOffset(curve, s) / scale : 0;
      return {
        x: p.x + (q.x - p.x) * s + (curve ? curve.normal.x * offset : 0),
        y: p.y + (q.y - p.y) * s + (curve ? curve.normal.y * offset : 0),
      };
    };
  };

  // Sides run clockwise: 0 top (TL→TR), 1 right (TR→BR), 2 bottom (BR→BL), 3 left (BL→TL).
  return across >= down
    ? { direction: 'columns', first: rail(0, false), second: rail(2, true) }
    : { direction: 'rows', first: rail(3, true), second: rail(1, false) };
}

/** The photo's optical centre and focal length (`PHONE_FOCAL_SHARE` of its longer side). */
export function photoCamera(size: Size, focalShare: number): Camera {
  return {
    centre: { x: size.width / 2, y: size.height / 2 },
    focal: focalShare * Math.max(size.width, size.height),
  };
}
