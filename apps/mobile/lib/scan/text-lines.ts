/**
 * Straightening a curled page from its text lines, when its edges cannot be traced: a page
 * Google's scanner has already cropped (`platform-scanner.ts`), or one whose edges are hidden or
 * cut off by the frame.
 *
 * On a page bent round its vertical axis (a book, a rolled certificate) every printed row bows
 * the same way, more or less depending on where it is: in the cropped page the rows lie between
 * two curves, a "top rail" and a "bottom rail", each row a fixed share of the way down from one
 * to the other. Text lines are found as rows of ink, those two rails fitted to them, and the page
 * flattened in strips between the rails exactly as for traced edges (`curl-strips.ts`).
 *
 * The fit only straightens: a page already flat, or a crooked photocopy whose rows run straight
 * but slanted, is left as it is (a slant is fitted and kept, not "corrected"). A curved title, a
 * round seal or a column of figures among the rows counts for little in a robust fit. The rails
 * pass through the page's corners, where the scanner put them.
 *
 * Pure, so it is unit tested; the ink image comes from OpenCV's adaptive threshold.
 */

import type { CurlRails } from './curl-strips';
import type { Point, Size } from './geometry';
import { median, NormalEquations, robustScale, tukeyWeight } from './least-squares';

/** A binary image: non-zero pixels are ink. */
export type InkImage = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

/** One text line: points along its centre, left to right, in the image's pixels. */
export type TextLine = readonly Point[];

export type TextLineOptions = {
  /** Fewest character-sized marks for the page to count as text. */
  readonly minMarks: number;
  /** Ink gaps up to this many text heights are bridged when joining characters into lines. */
  readonly bridge: number;
  /** Joined runs shorter than this many text heights are left out of lines. */
  readonly minRun: number;
  /** A line is at least this many text heights long, and between these heights tall. */
  readonly minLength: number;
  readonly minHeight: number;
  readonly maxHeight: number;
  /** Fewest centre points a line must have. */
  readonly minPoints: number;
  /**
   * Ink running down longer than this many text heights is a ruled line or a table's border,
   * not print, and is left out: it would join every row it crosses into one block.
   */
  readonly maxStroke: number;
};

export const DEFAULT_TEXT_LINES: TextLineOptions = {
  minMarks: 30,
  bridge: 1.5,
  minRun: 1,
  minLength: 4,
  minHeight: 0.5,
  maxHeight: 2.2,
  minPoints: 4,
  maxStroke: 2.5,
};

/** A run of ink along one row, with the component it belongs to. */
type Run = { y: number; x0: number; x1: number; label: number };

/** Ink runs of each row, scanning left to right, top to bottom. */
function inkRuns(ink: InkImage): Run[] {
  const runs: Run[] = [];
  const { width, height, pixels } = ink;
  for (let y = 0; y < height; y += 1) {
    let x = 0;
    const row = y * width;
    while (x < width) {
      while (x < width && !pixels[row + x]) x += 1;
      if (x >= width) break;
      const x0 = x;
      while (x < width && pixels[row + x]) x += 1;
      runs.push({ y, x0, x1: x - 1, label: -1 });
    }
  }
  return runs;
}

/** Runs with horizontal gaps of up to `gap` pixels closed, row by row. */
function bridgeRuns(runs: readonly Run[], gap: number): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    if (last && last.y === run.y && run.x0 - last.x1 - 1 <= gap) {
      last.x1 = run.x1;
    } else {
      out.push({ ...run, label: -1 });
    }
  }
  return out;
}

type Component = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
};

/**
 * Labels the 4-connected components of `runs` (sorted by row, then x) in place, and returns
 * each component's bounding box and area, indexed by label.
 */
function labelRuns(runs: Run[]): Component[] {
  const parent: number[] = [];
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root] as number;
    let node = i;
    while (parent[node] !== root) {
      const next = parent[node] as number;
      parent[node] = root;
      node = next;
    }
    return root;
  };
  // Runs of the previous row, scanned alongside the current row's.
  let previousStart = 0;
  let previousEnd = 0;
  let rowStart = 0;
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i] as Run;
    if (i === 0 || run.y !== (runs[i - 1] as Run).y) {
      const lastRowY = i > 0 ? (runs[i - 1] as Run).y : -2;
      if (lastRowY === run.y - 1) {
        previousStart = rowStart;
        previousEnd = i;
      } else {
        previousStart = i;
        previousEnd = i;
      }
      rowStart = i;
    }
    run.label = parent.length;
    parent.push(run.label);
    for (let j = previousStart; j < previousEnd; j += 1) {
      const above = runs[j] as Run;
      if (above.x1 < run.x0) continue;
      if (above.x0 > run.x1) break;
      const a = find(above.label);
      const b = find(run.label);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  }

  const index = new Map<number, number>();
  const components: Component[] = [];
  for (const run of runs) {
    const root = find(run.label);
    let label = index.get(root);
    if (label === undefined) {
      label = components.length;
      index.set(root, label);
      components.push({ minX: run.x0, minY: run.y, maxX: run.x1, maxY: run.y, area: 0 });
    }
    run.label = label;
    const c = components[label] as Component;
    c.minX = Math.min(c.minX, run.x0);
    c.maxX = Math.max(c.maxX, run.x1);
    c.minY = Math.min(c.minY, run.y);
    c.maxY = Math.max(c.maxY, run.y);
    c.area += run.x1 - run.x0 + 1;
  }
  return components;
}

/** A copy of `ink` without vertical strokes longer than `limit` pixels (ruled lines, borders). */
function withoutRules(ink: InkImage, limit: number): InkImage {
  const { width, height } = ink;
  const pixels = Uint8Array.from(ink.pixels);
  for (let x = 0; x < width; x += 1) {
    let y = 0;
    while (y < height) {
      while (y < height && !pixels[y * width + x]) y += 1;
      const start = y;
      while (y < height && pixels[y * width + x]) y += 1;
      if (y - start > limit) for (let k = start; k < y; k += 1) pixels[k * width + x] = 0;
    }
  }
  return { width, height, pixels };
}

/**
 * The typical height of a character: the median height of the character-sized marks. Null when
 * there are too few of them for the page to be text.
 */
function textHeight(ink: InkImage, options: TextLineOptions): number | null {
  const marks = labelRuns(inkRuns(ink));
  const heights: number[] = [];
  for (const c of marks) {
    const h = c.maxY - c.minY + 1;
    const w = c.maxX - c.minX + 1;
    if (h >= 3 && h <= 0.1 * ink.height && w <= 3 * h + 2 && c.area >= 6) heights.push(h);
  }
  return heights.length >= options.minMarks ? median(heights) : null;
}

/**
 * The page's text lines: characters joined along rows into lines (gaps up to `bridge` text
 * heights closed), kept when line-shaped, and traced as points along their centres — the mean
 * height of their ink in steps of one text height across. Ruled lines and table borders running
 * down the page are left out first. Null when the page has too little text to read lines from.
 */
export function findTextLines(
  ink: InkImage,
  options: TextLineOptions = DEFAULT_TEXT_LINES,
): { lines: TextLine[]; textHeight: number } | null {
  const first = textHeight(ink, options);
  if (first === null) return null;
  const print = withoutRules(ink, options.maxStroke * first);
  const h = textHeight(print, options);
  if (h === null) return null;

  const raw = inkRuns(print);
  // Joined along rows, a line of print makes long runs. Short ones are the thin ink that would
  // tie one line to the next: a slanted or blurred rule the stroke filter missed, a descender.
  const minRun = Math.max(3, Math.round(options.minRun * h));
  const joined = bridgeRuns(raw, Math.round(options.bridge * h)).filter(
    (run) => run.x1 - run.x0 + 1 >= minRun,
  );
  const blobs = labelRuns(joined);
  const keep = blobs.map((c) => {
    const width = c.maxX - c.minX + 1;
    const height = c.maxY - c.minY + 1;
    return (
      width >= options.minLength * h &&
      height >= options.minHeight * h &&
      height <= options.maxHeight * h
    );
  });

  // Where each joined run is, row by row, to find which line a raw run of ink belongs to.
  const rows = new Map<number, Run[]>();
  for (const run of joined) {
    if (!keep[run.label]) continue;
    let row = rows.get(run.y);
    if (!row) {
      row = [];
      rows.set(run.y, row);
    }
    row.push(run);
  }

  const step = Math.max(2, Math.round(h));
  const sums = new Map<number, Map<number, { y: number; n: number }>>();
  for (const run of raw) {
    const row = rows.get(run.y);
    if (!row) continue;
    const owner = row.find((j) => j.x0 <= run.x0 && j.x1 >= run.x1);
    if (!owner) continue;
    let bins = sums.get(owner.label);
    if (!bins) {
      bins = new Map();
      sums.set(owner.label, bins);
    }
    for (let x = run.x0; x <= run.x1; x += 1) {
      const bin = Math.floor(x / step);
      const cell = bins.get(bin) ?? { y: 0, n: 0 };
      cell.y += run.y;
      cell.n += 1;
      bins.set(bin, cell);
    }
  }

  const lines: TextLine[] = [];
  const minInk = Math.max(2, 0.1 * step * h);
  for (const bins of sums.values()) {
    const points: Point[] = [];
    for (const [bin, cell] of [...bins.entries()].sort((a, b) => a[0] - b[0])) {
      if (cell.n >= minInk) points.push({ x: (bin + 0.5) * step, y: cell.y / cell.n });
    }
    if (points.length >= options.minPoints) lines.push(points);
  }
  return { lines, textHeight: h };
}

export type LineFitOptions = {
  /** Sine terms in each rail's bend, and how strongly sharp bends are discouraged. */
  readonly terms: number;
  readonly smoothing: number;
  readonly iterations: number;
  /** Fewest lines, and least share of the page's width they must cover between them. */
  readonly minLines: number;
  readonly minCoverage: number;
  /** Below this spread of lines down the page, top and bottom rails are fitted as one. */
  readonly minSpread: number;
  /** Least and most bend, as a share of the page's height, worth straightening. */
  readonly minBend: number;
  readonly maxBend: number;
  /** How much better the bent fit must explain the lines than straight (slanted) rows. */
  readonly minImprovement: number;
};

export const DEFAULT_LINE_FIT: LineFitOptions = {
  terms: 8,
  smoothing: 3e-7,
  iterations: 10,
  minLines: 6,
  minCoverage: 0.5,
  minSpread: 0.35,
  minBend: 0.006,
  maxBend: 0.12,
  minImprovement: 1.6,
};

export type LineRails = {
  /** Sine coefficients of the top rail's bend (from y = 0) and the bottom rail's (from the foot). */
  readonly top: readonly number[];
  readonly bottom: readonly number[];
  /** Largest bend of either rail, in pixels. */
  readonly bend: number;
  /** Spread of the lines about straight slanted rows, over their spread about the fit. */
  readonly improvement: number;
  readonly lines: number;
};

/** Sine terms of x across a page `width` wide: sin(jπx / width), j = 1…terms. */
function sines(x: number, width: number, terms: number, out: Float64Array, offset: number): void {
  for (let j = 1; j <= terms; j += 1) out[offset + j - 1] = Math.sin((j * Math.PI * x) / width);
}

function bendAt(coefficients: readonly number[], x: number, width: number): number {
  let sum = 0;
  coefficients.forEach((c, i) => {
    sum += c * Math.sin(((i + 1) * Math.PI * x) / width);
  });
  return sum;
}

type Fit = {
  /** Per rail: slant (per page width), then sine terms. */
  readonly top: Float64Array;
  readonly bottom: Float64Array;
  readonly rms: number;
};

/**
 * Fits rails to `lines` with `terms` sine terms each (0: slant only), together with each line's
 * place between them, by Gauss–Newton with robust weights. Rails and places are solved jointly:
 * a line sitting lower and a rail bending lower look much alike, and fitting them in turn
 * creeps towards the answer instead of reaching it. With `shared`, both rails bend alike.
 */
function fitRails(
  lines: readonly TextLine[],
  size: Size,
  terms: number,
  shared: boolean,
  options: LineFitOptions,
): Fit | null {
  const { width: W, height: H } = size;
  const perRail = terms + 1;
  const railUnknowns = shared ? perRail : 2 * perRail;
  const unknowns = railUnknowns + lines.length;
  const points = lines.reduce((sum, line) => sum + line.length, 0);
  const weights = new Float64Array(points).fill(1);
  const residuals = new Float64Array(points);
  // Rail coefficients (slant, then sines; top rail, then bottom), then each line's place.
  const theta = new Float64Array(unknowns);
  lines.forEach((line, i) => {
    theta[railUnknowns + i] = line.reduce((sum, p) => sum + p.y, 0) / line.length / H;
  });
  const basis = new Float64Array(perRail);
  const indices = new Int32Array(railUnknowns + 1);
  const values = new Float64Array(railUnknowns + 1);

  /** Residuals at the current coefficients; with `equations`, also adds each point's row. */
  const pass = (equations: NormalEquations | null) => {
    let index = 0;
    lines.forEach((line, i) => {
      const v = theta[railUnknowns + i] as number;
      for (const p of line) {
        basis[0] = p.x / W;
        sines(p.x, W, terms, basis, 1);
        let a = 0;
        let b = 0;
        for (let k = 0; k < perRail; k += 1) {
          a += (theta[k] as number) * (basis[k] as number);
          if (!shared) b += (theta[perRail + k] as number) * (basis[k] as number);
        }
        if (shared) b = a;
        const r = p.y - (a + v * (H + b - a));
        residuals[index] = r;
        if (equations) {
          let count = 0;
          for (let k = 0; k < perRail; k += 1) {
            indices[count] = k;
            values[count] = shared ? (basis[k] as number) : (1 - v) * (basis[k] as number);
            count += 1;
            if (!shared) {
              indices[count] = perRail + k;
              values[count] = v * (basis[k] as number);
              count += 1;
            }
          }
          indices[count] = railUnknowns + i;
          values[count] = H + b - a;
          count += 1;
          equations.addSparse(indices, values, count, r, weights[index] as number);
        }
        index += 1;
      }
    });
  };

  for (let iteration = 0; iteration < options.iterations; iteration += 1) {
    const equations = new NormalEquations(unknowns);
    pass(equations);
    for (let j = 1; j <= terms; j += 1) {
      const penalty = options.smoothing * points * (j * Math.PI) ** 4;
      equations.penaliseStep(j, penalty, theta[j] as number);
      if (!shared) equations.penaliseStep(perRail + j, penalty, theta[perRail + j] as number);
    }
    const step = equations.solve();
    if (!step) return null;
    for (let k = 0; k < unknowns; k += 1) theta[k] = (theta[k] as number) + (step[k] as number);
    // Robust weights once the fit has settled near the bulk of the points.
    if (iteration >= 1) {
      pass(null);
      const scale = robustScale(residuals, 0.3);
      for (let i = 0; i < points; i += 1) weights[i] = tukeyWeight(residuals[i] as number, scale);
    }
  }

  pass(null);
  let sum = 0;
  let total = 0;
  for (let i = 0; i < points; i += 1) {
    sum += (weights[i] as number) * (residuals[i] as number) ** 2;
    total += weights[i] as number;
  }
  const top = theta.slice(0, perRail);
  const bottom = shared ? top : theta.slice(perRail, 2 * perRail);
  return { top, bottom, rms: Math.sqrt(sum / Math.max(total, 1e-9)) };
}

/**
 * The rails a page's text lines lie between, or null when they do not show a bend worth
 * straightening — too few lines, too little of the page covered, rows already straight (if
 * slanted), or a "bend" so large it is more likely something else.
 */
export function fitLineRails(
  lines: readonly TextLine[],
  size: Size,
  options: LineFitOptions = DEFAULT_LINE_FIT,
): LineRails | null {
  if (lines.length < options.minLines) return null;

  // How much of the page's width the lines cover between them.
  const covered = new Uint8Array(64);
  for (const line of lines) {
    const first = line[0] as Point;
    const last = line[line.length - 1] as Point;
    for (let i = Math.floor((first.x / size.width) * 64); i <= (last.x / size.width) * 64; i += 1) {
      if (i >= 0 && i < 64) covered[i] = 1;
    }
  }
  if (covered.reduce((a, b) => a + b, 0) / 64 < options.minCoverage) return null;

  const shares = lines.map((line) => line.reduce((sum, p) => sum + p.y, 0) / line.length);
  const spread = (Math.max(...shares) - Math.min(...shares)) / size.height;
  const shared = spread < options.minSpread;

  const straight = fitRails(lines, size, 0, shared, options);
  const bent = fitRails(lines, size, options.terms, shared, options);
  if (!straight || !bent) return null;

  const top = Array.from(bent.top.subarray(1));
  const bottom = Array.from(bent.bottom.subarray(1));
  let bend = 0;
  for (let i = 0; i <= 64; i += 1) {
    const x = (i / 64) * size.width;
    bend = Math.max(bend, Math.abs(bendAt(top, x, size.width)), Math.abs(bendAt(bottom, x, size.width)));
  }
  const improvement = straight.rms / Math.max(bent.rms, 0.25);
  if (
    bend < options.minBend * size.height ||
    bend > options.maxBend * size.height ||
    improvement < options.minImprovement
  ) {
    return null;
  }
  return { top, bottom, bend, improvement, lines: lines.length };
}

/**
 * Rails to flatten the page in strips (`planStrips`, side by side): along its top and bottom
 * rows, bent as the fit says, through its four corners. A slant of the rows is left out, so the
 * print keeps whatever slant it had on the paper. `size` is the image the lines were found in;
 * the rails are in the pixels of `target`, the same page at another size (the full page, when
 * the lines were read from a shrunk copy).
 */
export function lineCurlRails(rails: LineRails, size: Size, target: Size = size): CurlRails {
  const right = target.width - 1;
  const foot = target.height - 1;
  const gain = target.height / size.height;
  const bend = (coefficients: readonly number[], t: number) =>
    gain * bendAt(coefficients, t * size.width, size.width);
  return {
    direction: 'columns',
    first: (t) => ({ x: t * right, y: bend(rails.top, t) }),
    second: (t) => ({ x: t * right, y: foot + bend(rails.bottom, t) }),
  };
}
