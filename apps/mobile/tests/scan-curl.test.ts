/**
 * Curled pages: tracing a page's real (bowed) edges, telling them from text lines, a book's
 * cover and desk grain, and flattening the page in strips so its text lines run straight and its
 * print lands where it is on the paper — the squeeze near a book's spine undone.
 *
 * The photos are synthetic (`helpers/curl-scene.ts`): a page bent round one axis in front of a
 * pinhole camera with the phone's focal length, so the true edges and print positions are known.
 */

import { describe, expect, it } from 'vitest';

import {
  type Camera,
  curlGain,
  type CurlRails,
  planStrips,
  stripSize,
  stripTarget,
} from '../lib/scan/curl-strips';
import { flattenedSize, fullFrameQuad, pageAspect, type Point, type Quad } from '../lib/scan/geometry';
import {
  median,
  NormalEquations,
  robustScale,
  solveLinear,
  tukeyWeight,
} from '../lib/scan/least-squares';
import type { GrayImage } from '../lib/scan/page-lines';
import {
  curveOffset,
  edgeCurlRails,
  hasCurvedPageEdges,
  photoCamera,
  refineCornersOnCurves,
  type SideCurve,
  traceSide,
  traceSides,
} from '../lib/scan/page-curves';
import {
  concat,
  FOCAL_SHARE,
  lineRows,
  renderScene,
  ruleColumn,
  type Scene,
  type SceneOptions,
  warpQuad,
} from './helpers/curl-scene';

const BASE: SceneOptions = {
  width: 600,
  height: 800,
  aspect: 0.7,
  depth: 1.2,
  bendAngle: 0,
  bendPower: 1,
  bendAxis: 'across',
  rules: [0.25, 0.5, 0.75],
};
/** An open book's left page: the bend gathers towards the spine on the right. */
const BOOK: SceneOptions = { ...BASE, bendAngle: 0.9, bendPower: 3, shift: { x: 0.05, y: 0.02 } };
/** A certificate kept rolled: bent evenly, a little turned in the frame. */
const ROLL: SceneOptions = { ...BASE, depth: 1.25, bendAngle: 0.7, bendPower: 1, roll: 0.05 };
/** Curled from top to bottom instead. */
const DOWN: SceneOptions = { ...BASE, depth: 1.25, bendAngle: 0.6, bendPower: 2, bendAxis: 'down' };
const FLAT: SceneOptions = { ...BASE, depth: 1.25, roll: 0.04 };

const scenes = new Map<SceneOptions, Scene>();
function scene(options: SceneOptions): Scene {
  let found = scenes.get(options);
  if (!found) {
    found = renderScene(options);
    scenes.set(options, found);
  }
  return found;
}

/**
 * The true edge's offset from the straight side p → q at t, along the side's inward normal:
 * found from the projected page edge `edge(s)` (s from 0 at p to 1 at q).
 */
function trueOffset(curve: SideCurve, edge: (s: number) => Point, t: number): number {
  const { p, q, normal, length } = curve;
  let best = 0;
  let bestGap = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= 4000; i += 1) {
    const point = edge(i / 4000);
    const along = ((point.x - p.x) * (q.x - p.x) + (point.y - p.y) * (q.y - p.y)) / length ** 2;
    if (Math.abs(along - t) < bestGap) {
      bestGap = Math.abs(along - t);
      best = (point.x - p.x) * normal.x + (point.y - p.y) * normal.y;
    }
  }
  return best;
}

/** Largest gap between a traced side and the true edge, over the side between its corners. */
function traceError(curve: SideCurve, edge: (s: number) => Point): number {
  let worst = 0;
  for (let i = 1; i < 50; i += 1) {
    const t = i / 50;
    worst = Math.max(worst, Math.abs(curveOffset(curve, t) - trueOffset(curve, edge, t)));
  }
  return worst;
}

/** The top edge of a scene's page, left to right. */
function topEdge(s: Scene): (t: number) => Point {
  return (t) => s.project(t * s.options.aspect, 0);
}

function flattenInStrips(s: Scene, rails: CurlRails, camera: Camera): GrayImage {
  const size = { width: s.image.width, height: s.image.height };
  const base = pageAspect(s.corners, size);
  const gain = curlGain(rails, camera);
  const aspect = rails.direction === 'columns' ? base * gain : base / gain;
  const out = flattenedSize(s.corners, 1000, 2, aspect);
  const length = rails.direction === 'columns' ? out.width : out.height;
  const span = rails.direction === 'columns' ? out.height : out.width;
  const plan = planStrips(rails, length, 48, camera);
  return concat(
    plan.strips.map((strip) => {
      const box = stripSize(plan.direction, strip.length, span);
      return warpQuad(
        s.image,
        strip.source,
        stripTarget(plan.direction, strip.length, span),
        box.width,
        box.height,
      );
    }),
    plan.direction,
  );
}

function flattenPlain(s: Scene): GrayImage {
  const size = { width: s.image.width, height: s.image.height };
  const out = flattenedSize(s.corners, 1000, 2, pageAspect(s.corners, size));
  const target = fullFrameQuad(out).map((p) => ({
    x: p.x - (p.x ? 1 : 0),
    y: p.y - (p.y ? 1 : 0),
  })) as unknown as Quad;
  return warpQuad(s.image, s.corners, target, out.width, out.height);
}

/** Worst distance of any text line's ink from that line's own straight course, in pixels. */
function lineWobble(page: GrayImage, direction: 'columns' | 'rows'): number {
  // For `rows` the lines still run across the page; only the bending direction differs.
  void direction;
  let worst = 0;
  for (const row of lineRows(page, 12)) {
    const values = row.filter((v) => Number.isFinite(v));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    for (const v of values) worst = Math.max(worst, Math.abs(v - mean));
  }
  return worst;
}

describe('least squares helpers', () => {
  it('solves a linear system and refuses a singular one', () => {
    const x = solveLinear([2, 1, 1, 3], [5, 10], 2);
    expect(x && Array.from(x)).toEqual([1, 3]);
    expect(solveLinear([1, 2, 2, 4], [1, 2], 2)).toBeNull();
  });

  it('builds normal equations point by point, with a ridge', () => {
    const equations = new NormalEquations(2);
    for (let x = 0; x < 10; x += 1) equations.add([1, x], 3 + 2 * x);
    const fit = equations.solve();
    expect(fit?.[0]).toBeCloseTo(3, 9);
    expect(fit?.[1]).toBeCloseTo(2, 9);
    equations.penalise(1, 1e6);
    expect(Math.abs(equations.solve()?.[1] ?? 1)).toBeLessThan(0.1);
  });

  it('measures spread robustly and gives wild residuals no weight', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(robustScale([0.1, -0.1, 0.1, -0.1, 50], 0.01)).toBeCloseTo(0.148, 2);
    expect(robustScale([0, 0, 0], 0.5)).toBe(0.5);
    expect(tukeyWeight(0, 1)).toBe(1);
    expect(tukeyWeight(10, 1)).toBe(0);
    expect(tukeyWeight(1, 1)).toBeGreaterThan(0.9);
  });
});

describe('tracing a page edge', () => {
  it('follows the bowed top edge of an open book to within a pixel or two', () => {
    const s = scene(BOOK);
    const curve = traceSide(s.corners[0], s.corners[1], s.image);
    expect(curve).not.toBeNull();
    const traced = curve as SideCurve;
    expect(traced.support).toBeGreaterThan(0.9);
    expect(traced.bend).toBeGreaterThan(8);
    expect(traceError(traced, topEdge(s))).toBeLessThan(2.5);
  });

  it('finds a flat page’s edges straight', () => {
    const s = scene(FLAT);
    for (const curve of traceSides(s.corners, s.image)) {
      expect(curve).not.toBeNull();
      expect((curve as SideCurve).bend).toBeLessThan(1);
      expect((curve as SideCurve).support).toBeGreaterThan(0.9);
    }
  });

  it('keeps to the paper’s edge, not the bottoms of text lines printed close to it', () => {
    const s = renderScene({ ...BOOK, lineShift: -0.075, desk: 160 });
    const curve = traceSide(s.corners[0], s.corners[1], s.image) as SideCurve;
    // Caught by the first text line, the trace would run some 20 pixels inside.
    expect(traceError(curve, topEdge(s))).toBeLessThan(3.5);
  });

  it('keeps to the paper’s edge, not a book cover showing beyond it', () => {
    const s = renderScene({ ...BOOK, cover: { overhang: 0.03, tone: 45 }, desk: 110 });
    const curve = traceSide(s.corners[0], s.corners[1], s.image) as SideCurve;
    // The cover's edge is some 15 pixels outside the page's.
    expect(traceError(curve, topEdge(s))).toBeLessThan(3.5);
  });

  it('is not led into the grain of a light desk', () => {
    const s = renderScene({ ...BOOK, desk: 175 });
    const curves = traceSides(s.corners, s.image) as SideCurve[];
    expect(traceError(curves[0] as SideCurve, topEdge(s))).toBeLessThan(2.5);
    // The left and right sides are straight on this page.
    expect((curves[1] as SideCurve).bend).toBeLessThan(2);
    expect((curves[3] as SideCurve).bend).toBeLessThan(2);
  });

  it('finds no edge across plain paper or plain desk', () => {
    const s = scene(BOOK);
    const inner = (u: number, v: number) => s.project(u * s.options.aspect, v);
    // The blank strip below the last text line.
    expect(traceSide(inner(0.3, 0.965), inner(0.7, 0.965), s.image)).toBeNull();
    expect(traceSide({ x: 20, y: 760 }, { x: 580, y: 760 }, s.image)).toBeNull();
  });
});

describe('finding a curled page', () => {
  it('accepts a curled page whose straight sides would fail the step test', () => {
    const s = scene(BOOK);
    expect(hasCurvedPageEdges(s.corners, s.image)).toBe(true);
  });

  it('rejects a box inside the page and a patch of desk', () => {
    const s = scene(BOOK);
    const at = (u: number, v: number) => s.project(u * s.options.aspect, v);
    expect(hasCurvedPageEdges([at(0.2, 0.3), at(0.8, 0.3), at(0.8, 0.7), at(0.2, 0.7)], s.image)).toBe(
      false,
    );
    expect(
      hasCurvedPageEdges(
        [
          { x: 10, y: 690 },
          { x: 590, y: 690 },
          { x: 590, y: 790 },
          { x: 10, y: 790 },
        ],
        s.image,
      ),
    ).toBe(false);
  });

  const nudge = (quad: Quad) =>
    quad.map((p, i) => ({ x: p.x + (i % 2 ? 4 : -3), y: p.y + (i < 2 ? -4 : 3) })) as unknown as Quad;
  const miss = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

  it('moves corners found a few pixels off back onto the page’s edges', () => {
    const s = scene(FLAT);
    refineCornersOnCurves(nudge(s.corners), s.image, 20).forEach((p, i) => {
      expect(miss(p, s.corners[i] as Point)).toBeLessThan(1);
    });
  });

  it('on a book page, trusts a side only where it meets the corner gently', () => {
    const s = scene(BOOK);
    const nudged = nudge(s.corners);
    const refined = refineCornersOnCurves(nudged, s.image, 20);
    refined.forEach((p, i) => {
      const truth = s.corners[i] as Point;
      // No corner ends further off than it started…
      expect(miss(p, truth)).toBeLessThan(miss(nudged[i] as Point, truth));
    });
    // …and the outer corners, where both edges arrive gently, land on the page.
    expect(miss(refined[0], s.corners[0])).toBeLessThan(1.5);
    expect(miss(refined[3], s.corners[3])).toBeLessThan(1.5);
  });
});

describe('choosing how to flatten', () => {
  it('leaves a flat page to the ordinary perspective warp', () => {
    const s = scene(FLAT);
    expect(edgeCurlRails(s.corners, traceSides(s.corners, s.image), 1)).toBeNull();
  });

  it('takes a book page’s top and bottom as rails, and a page curled the other way its sides', () => {
    const book = scene(BOOK);
    expect(edgeCurlRails(book.corners, traceSides(book.corners, book.image), 1)?.direction).toBe(
      'columns',
    );
    const down = scene(DOWN);
    expect(edgeCurlRails(down.corners, traceSides(down.corners, down.image), 1)?.direction).toBe(
      'rows',
    );
  });

  it('runs the rails through the corners it was given, wherever the traced edge passes them', () => {
    const s = scene(BOOK);
    const rails = edgeCurlRails(s.corners, traceSides(s.corners, s.image), 1) as CurlRails;
    const [tl, tr, br, bl] = s.corners;
    for (const [got, want] of [
      [rails.first(0), tl],
      [rails.first(1), tr],
      [rails.second(0), bl],
      [rails.second(1), br],
    ] as const) {
      expect(got.x).toBeCloseTo(want.x, 6);
      expect(got.y).toBeCloseTo(want.y, 6);
    }
  });

  it('scales offsets traced on a smaller copy back to the photo', () => {
    const s = scene(BOOK);
    const half = 0.5;
    const small = s.corners.map((p) => ({ x: p.x * half, y: p.y * half })) as unknown as Quad;
    const smallImage = shrinkHalf(s.image);
    const rails = edgeCurlRails(s.corners, traceSides(small, smallImage), half) as CurlRails;
    const full = edgeCurlRails(s.corners, traceSides(s.corners, s.image), 1) as CurlRails;
    const a = rails.first(0.5);
    const b = full.first(0.5);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(3);
  });
});

function shrinkHalf(image: GrayImage): GrayImage {
  const width = image.width >> 1;
  const height = image.height >> 1;
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (dx: number, dy: number) =>
        image.pixels[(2 * y + dy) * image.width + 2 * x + dx] as number;
      pixels[y * width + x] = Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
    }
  }
  return { width, height, pixels };
}

describe('planning strips', () => {
  const straight: CurlRails = {
    direction: 'columns',
    first: (t) => ({ x: 100 + 400 * t, y: 50 }),
    second: (t) => ({ x: 100 + 400 * t, y: 650 }),
  };

  it('shares the page’s length exactly between strips that meet at the corners', () => {
    const plan = planStrips(straight, 1003, 48, null);
    expect(plan.strips).toHaveLength(48);
    expect(plan.strips.reduce((sum, s) => sum + s.length, 0)).toBe(1003);
    const first = plan.strips[0]?.source as Quad;
    const last = plan.strips[47]?.source as Quad;
    expect(first[0]).toEqual({ x: 100, y: 50 });
    expect(first[3]).toEqual({ x: 100, y: 650 });
    expect(last[1].x).toBeCloseTo(500, 9);
    expect(last[2].y).toBeCloseTo(650, 9);
  });

  it('spaces strips evenly across a flat page square to the camera', () => {
    const camera: Camera = { centre: { x: 300, y: 350 }, focal: 600 };
    const plan = planStrips(straight, 400, 8, camera);
    plan.strips.forEach((strip, k) => {
      expect(strip.source[0].x).toBeCloseTo(100 + 50 * k, 1);
    });
    expect(curlGain(straight, camera)).toBeCloseTo(1, 6);
  });

  it('spaces strips by true width on a flat page turned away from the camera', () => {
    const s = scene({ ...FLAT, roll: 0, shift: { x: 0.25, y: 0 } });
    const [tl, tr, br, bl] = s.corners;
    const rails: CurlRails = {
      direction: 'columns',
      first: (t) => ({ x: tl.x + (tr.x - tl.x) * t, y: tl.y + (tr.y - tl.y) * t }),
      second: (t) => ({ x: bl.x + (br.x - bl.x) * t, y: bl.y + (br.y - bl.y) * t }),
    };
    const camera = photoCamera({ width: 600, height: 800 }, FOCAL_SHARE);
    const plan = planStrips(rails, 700, 7, camera);
    // A flat page's true positions are where the page's own coordinates project.
    plan.strips.forEach((strip, k) => {
      const truth = s.project((k / 7) * s.options.aspect, 0);
      expect(Math.abs(strip.source[0].x - truth.x)).toBeLessThan(0.5);
    });
  });

  it('stacks strips down the page for rails along its sides', () => {
    const rails: CurlRails = {
      direction: 'rows',
      first: (t) => ({ x: 10, y: 10 + 100 * t }),
      second: (t) => ({ x: 90, y: 10 + 100 * t }),
    };
    const plan = planStrips(rails, 100, 4, null);
    expect(plan.strips[1]?.source).toEqual([
      { x: 10, y: 35 },
      { x: 90, y: 35 },
      { x: 90, y: 60 },
      { x: 10, y: 60 },
    ]);
    expect(stripSize('rows', 25, 80)).toEqual({ width: 80, height: 25 });
    expect(stripTarget('rows', 25, 80)[2]).toEqual({ x: 79.5, y: 24.5 });
  });
});

describe('flattening a curled page', () => {
  for (const [name, options] of [
    ['an open book', BOOK],
    ['a rolled certificate', ROLL],
    ['a page curled top to bottom', DOWN],
  ] as const) {
    it(`straightens the text lines of ${name} and puts its print where it is on the paper`, () => {
      const s = scene(options);
      const camera = photoCamera({ width: s.image.width, height: s.image.height }, FOCAL_SHARE);
      const rails = edgeCurlRails(s.corners, traceSides(s.corners, s.image), 1) as CurlRails;
      expect(rails).not.toBeNull();
      const flat = flattenInStrips(s, rails, camera);
      const plain = flattenPlain(s);

      expect(lineWobble(flat, rails.direction)).toBeLessThan(3.5);
      expect(lineWobble(plain, rails.direction)).toBeGreaterThan(lineWobble(flat, rails.direction) + 2);

      // The page comes out its real shape, and its vertical rules where they are printed.
      expect(Math.abs(flat.width / flat.height - options.aspect)).toBeLessThan(0.012);
      for (const rule of options.rules ?? []) {
        const at = ruleColumn(flat, Math.round(rule * flat.width), flat.width * 0.08) / flat.width;
        expect(Math.abs(at - rule)).toBeLessThan(0.012);
      }
    });
  }

  it('measures how much wider the bent page is than its corners make it look', () => {
    const s = scene(BOOK);
    const camera = photoCamera({ width: 600, height: 800 }, FOCAL_SHARE);
    const rails = edgeCurlRails(s.corners, traceSides(s.corners, s.image), 1) as CurlRails;
    expect(curlGain(rails, camera)).toBeGreaterThan(1.01);
    expect(curlGain(rails, camera)).toBeLessThan(1.06);
  });
});
