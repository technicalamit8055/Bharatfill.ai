/**
 * Finds fingers and thumbs holding a page at its edges, so they can be painted out with the
 * paper's own colour.
 *
 * People hold a booklet open, or a curling certificate flat, with a thumb on its edge; the thumb
 * then sits in the scan. In the flattened page a finger is a patch that is skin-coloured (in
 * YCrCb, distinctly redder than the paper and somewhat darker), touches the page's edge along a
 * short stretch, and reaches only partway in. The test is relative to the paper, so cream or
 * yellowed paper is not taken for skin, and covers light to very dark skin.
 *
 * What it must not touch: a passport photo printed on the page (a filled rectangle, set in from
 * the edge), a red or saffron stamp or header (too red for skin), a decorative border (it runs
 * along the whole edge) or an ornament (thin line art, not a solid patch), and the text.
 *
 * Each finger found is filled with the paper's colour measured just around it. Pure, so it is
 * unit tested; the page comes from OpenCV and the fill is applied there.
 */

/** A colour image, three bytes per pixel in OpenCV's blue, green, red order. */
export type ColourImage = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

export type FingerOptions = {
  /** Skin in YCrCb: Cr (redness) and Cb (blueness) ranges, and least Cr − Cb. */
  readonly minCr: number;
  readonly maxCr: number;
  readonly minCb: number;
  readonly maxCb: number;
  readonly minRedness: number;
  /** How much redder than the paper (Cr) skin must be. */
  readonly overPaper: number;
  /** Skin is at most this share of the paper's brightness around it, and at least this bright. */
  readonly maxBrightness: number;
  readonly minBrightness: number;
  /** How near an edge (share of the shorter side) a patch must come to touch it. */
  readonly edgeBand: number;
  /** Least and most of an edge's length a finger covers. */
  readonly minTouch: number;
  readonly maxTouch: number;
  /** Furthest a finger reaches in from the edge it touches, as a share of the page across. */
  readonly maxDepth: number;
  /** Least and most of the page's area one finger covers. */
  readonly minArea: number;
  readonly maxArea: number;
  /** How much of its bounding box a finger fills: not line art, not a rectangle. */
  readonly minFill: number;
  readonly maxFill: number;
  /** How far round a finger (share of the shorter side) is painted too, for its soft edge. */
  readonly grow: number;
};

export const DEFAULT_FINGERS: FingerOptions = {
  minCr: 133,
  maxCr: 180,
  minCb: 77,
  maxCb: 135,
  minRedness: 10,
  overPaper: 8,
  maxBrightness: 0.9,
  minBrightness: 40,
  edgeBand: 0.015,
  minTouch: 0.03,
  maxTouch: 0.35,
  maxDepth: 0.3,
  minArea: 0.0005,
  maxArea: 0.06,
  minFill: 0.45,
  maxFill: 0.9,
  grow: 0.012,
};

export type FingerPatch = {
  /** 255 where a finger is to be painted out, 0 elsewhere; one byte per pixel. */
  readonly mask: Uint8Array;
  /**
   * The colour to paint with, blue-green-red per pixel: each finger's surrounding paper over and
   * around it, the page's paper elsewhere, so that enlarging it smoothly keeps the right colour
   * under every finger's edge.
   */
  readonly fill: Uint8Array;
  /** How many fingers were found. */
  readonly fingers: number;
};

/** Grid cells across the longer side for the paper's local brightness. */
const PAPER_GRID = 16;
/** How many cells round each cell the paper is looked for, so a big thumb still sees paper. */
const PAPER_REACH = 2;

/** Squared-window max filter (dilation) of a 0/1 mask, radius `r`, separable. */
function dilate(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  const across = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    const row = y * width;
    for (let x = 0; x < Math.min(width, r); x += 1) count += mask[row + x] as number;
    for (let x = 0; x < width; x += 1) {
      if (x + r < width) count += mask[row + x + r] as number;
      if (x - r - 1 >= 0) count -= mask[row + x - r - 1] as number;
      across[row + x] = count > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x += 1) {
    let count = 0;
    for (let y = 0; y < Math.min(height, r); y += 1) count += across[y * width + x] as number;
    for (let y = 0; y < height; y += 1) {
      if (y + r < height) count += across[(y + r) * width + x] as number;
      if (y - r - 1 >= 0) count -= across[(y - r - 1) * width + x] as number;
      out[y * width + x] = count > 0 ? 1 : 0;
    }
  }
  return out;
}

/** Erosion of a 0/1 mask, radius `r`: the complement's dilation, complemented. */
function erode(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  const inverse = mask.map((v) => (v ? 0 : 1));
  return dilate(inverse, width, height, r).map((v) => (v ? 0 : 1));
}

function medianOf(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1] as number;
}

type Blob = {
  pixels: number[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  redness: number;
};

/** 4-connected blobs of a 0/1 mask. */
function blobsOf(mask: Uint8Array, width: number, height: number): Blob[] {
  const seen = new Uint8Array(mask.length);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    const blob: Blob = { pixels: [], minX: width, minY: height, maxX: 0, maxY: 0, redness: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop() as number;
      blob.pixels.push(i);
      const x = i % width;
      const y = (i - x) / width;
      blob.minX = Math.min(blob.minX, x);
      blob.maxX = Math.max(blob.maxX, x);
      blob.minY = Math.min(blob.minY, y);
      blob.maxY = Math.max(blob.maxY, y);
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < mask.length && mask[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    blobs.push(blob);
  }
  return blobs;
}

/**
 * Whether `blob` is shaped and placed like a finger on the page's edge: touching an edge along
 * part of its length, reaching only partway in, a solid but not rectangular patch.
 */
function fingerShaped(blob: Blob, width: number, height: number, options: FingerOptions): boolean {
  const area = blob.pixels.length;
  const total = width * height;
  if (area < options.minArea * total || area > options.maxArea * total) return false;
  const boxWidth = blob.maxX - blob.minX + 1;
  const boxHeight = blob.maxY - blob.minY + 1;
  const fill = area / (boxWidth * boxHeight);
  if (fill < options.minFill || fill > options.maxFill) return false;

  const band = Math.max(1, Math.round(options.edgeBand * Math.min(width, height)));
  // Per edge: distinct positions along it the blob comes within `band` of.
  const along = [new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()];
  for (const i of blob.pixels) {
    const x = i % width;
    const y = (i - x) / width;
    if (y < band) along[0]?.add(x);
    if (x >= width - band) along[1]?.add(y);
    if (y >= height - band) along[2]?.add(x);
    if (x < band) along[3]?.add(y);
  }
  let best = -1;
  let bestTouch = 0;
  along.forEach((positions, edge) => {
    const length = edge % 2 ? height : width;
    const touch = positions.size / length;
    if (touch > bestTouch) {
      bestTouch = touch;
      best = edge;
    }
  });
  if (best < 0 || bestTouch < options.minTouch || bestTouch > options.maxTouch) return false;
  const depth = best % 2 ? boxWidth / width : boxHeight / height;
  return depth <= options.maxDepth;
}

/**
 * The fingers holding the page at its edges, and how to paint them out — or null when there are
 * none. `image` is the flattened page, shrunk to a few hundred pixels.
 */
export function findFingers(
  image: ColourImage,
  options: FingerOptions = DEFAULT_FINGERS,
): FingerPatch | null {
  const { width, height, pixels } = image;
  const n = width * height;
  if (n === 0) return null;
  const luma = new Float32Array(n);
  const cr = new Float32Array(n);
  const cb = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const b = pixels[3 * i] as number;
    const g = pixels[3 * i + 1] as number;
    const r = pixels[3 * i + 2] as number;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = y;
    cr[i] = (r - y) * 0.713 + 128;
    cb[i] = (b - y) * 0.564 + 128;
  }

  // The page's paper: its brightest 30% of pixels.
  const sorted = Float32Array.from(luma).sort();
  const bright = sorted[Math.floor(0.7 * (n - 1))] as number;
  const paperCr: number[] = [];
  const paperBgr: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < n; i += 1) {
    if ((luma[i] as number) < bright) continue;
    paperCr.push(cr[i] as number);
    for (let c = 0; c < 3; c += 1) paperBgr[c]?.push(pixels[3 * i + c] as number);
  }
  const paperRed = medianOf(paperCr);
  const pagePaper = paperBgr.map(medianOf);

  // The paper's local brightness: each cell's brightest pixel, then the brightest of the cells
  // around it, so a thumb filling several cells still sees paper beside it.
  const cell = Math.max(1, Math.ceil(Math.max(width, height) / PAPER_GRID));
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const cellMax = new Float32Array(cols * rows);
  for (let i = 0; i < n; i += 1) {
    const x = i % width;
    const y = (i - x) / width;
    const c = Math.floor(y / cell) * cols + Math.floor(x / cell);
    cellMax[c] = Math.max(cellMax[c] as number, luma[i] as number);
  }
  const localPaper = new Float32Array(cols * rows);
  for (let cy = 0; cy < rows; cy += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      let best = 0;
      for (let dy = -PAPER_REACH; dy <= PAPER_REACH; dy += 1) {
        for (let dx = -PAPER_REACH; dx <= PAPER_REACH; dx += 1) {
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && y >= 0 && x < cols && y < rows) best = Math.max(best, cellMax[y * cols + x] as number);
        }
      }
      localPaper[cy * cols + cx] = best;
    }
  }
  const paperAt = (i: number) => {
    const x = i % width;
    const y = (i - x) / width;
    return localPaper[Math.floor(y / cell) * cols + Math.floor(x / cell)] as number;
  };

  const skin = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const y = luma[i] as number;
    const r = cr[i] as number;
    const b = cb[i] as number;
    skin[i] =
      r >= options.minCr &&
      r <= options.maxCr &&
      b >= options.minCb &&
      b <= options.maxCb &&
      r - b >= options.minRedness &&
      r - paperRed >= options.overPaper &&
      y >= options.minBrightness &&
      y <= options.maxBrightness * paperAt(i)
        ? 1
        : 0;
  }
  // Opened, so specks of tinted print do not join up into patches.
  const cleaned = dilate(erode(skin, width, height, 1), width, height, 1);

  const fingers = blobsOf(cleaned, width, height).filter((blob) =>
    fingerShaped(blob, width, height, options),
  );
  if (!fingers.length) return null;

  const grow = Math.max(2, Math.round(options.grow * Math.min(width, height)));
  const mask = new Uint8Array(n);
  const fill = new Uint8Array(3 * n);
  for (let i = 0; i < n; i += 1) fill.set(pagePaper, 3 * i);

  for (const finger of fingers) {
    const own = new Uint8Array(n);
    for (const i of finger.pixels) own[i] = 1;
    const covered = dilate(own, width, height, grow);
    const around = dilate(own, width, height, 3 * grow);
    // The paper just around the finger: outside what is painted, not skin, paper-bright.
    const ring: [number[], number[], number[]] = [[], [], []];
    for (let i = 0; i < n; i += 1) {
      if (!around[i] || covered[i] || skin[i]) continue;
      if ((luma[i] as number) < 0.8 * paperAt(i)) continue;
      for (let c = 0; c < 3; c += 1) ring[c]?.push(pixels[3 * i + c] as number);
    }
    const colour = ring[0].length >= 20 ? ring.map(medianOf) : pagePaper;
    for (let i = 0; i < n; i += 1) {
      if (covered[i]) mask[i] = 255;
      if (around[i]) fill.set(colour, 3 * i);
    }
  }
  return { mask, fill, fingers: fingers.length };
}
