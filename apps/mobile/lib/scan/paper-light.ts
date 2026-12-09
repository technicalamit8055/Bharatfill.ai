/**
 * Estimates how brightly the room lights the paper at every point of a page, from a small copy
 * of one channel. Dividing the page by it turns shadows, vignetting and bulb tints white while
 * ink, banners and photos keep their tone.
 *
 * Only paper counts towards the estimate: lit paper, nearly as bright as the brightest paper
 * around it, and paper under a shadow. Everything else — text, black banners, passport photos,
 * stamps, faint seals and watermarks — is filled in from the paper around it, so a large dark
 * area cannot drag the estimate down and leave a bright halo or a washed-out grey where it
 * should be black, and light print is not whitened away. Light print is as dark as a shadow, so
 * the two are told apart by their shape instead (`shadowPatches`): print is a crisp-edged island
 * inside the page; a shadow fades out, or comes in from the page's edge.
 *
 * Pure, so it is unit tested.
 */

export type GrayImage = {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
};

/** Each output cell is the brightest of a `factor`×`factor` block: the paper between text. */
export function maxPool(image: GrayImage, factor: number): GrayImage {
  const width = Math.max(1, Math.floor(image.width / factor));
  const height = Math.max(1, Math.floor(image.height / factor));
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let best = 0;
      const y1 = Math.min(image.height, (y + 1) * factor);
      const x1 = Math.min(image.width, (x + 1) * factor);
      for (let sy = y * factor; sy < y1; sy += 1) {
        for (let sx = x * factor; sx < x1; sx += 1) {
          const v = image.pixels[sy * image.width + sx] as number;
          if (v > best) best = v;
        }
      }
      pixels[y * width + x] = best;
    }
  }
  return { width, height, pixels };
}

/**
 * How many pixels a side of a copy `side` long `maxPool` should fold into one cell to leave a
 * grid about `gridSide` long. At least 2, so a copy already at grid size still loses its text.
 *
 * The finer the copy pooled from, the finer the marks the estimate sees through: the brightest
 * pixel of a block is the paper between a seal's rings or a stamp's strokes as long as the copy
 * still shows that paper, so the mark never darkens the estimate and is not divided out with
 * the shadows. Averaged down to grid size first, the same mark is a flat grey patch that looks
 * like one.
 */
export function poolFactor(side: number, gridSide: number): number {
  if (!(side > 0) || !(gridSide > 0)) return 2;
  return Math.max(2, Math.round(side / gridSide));
}

/**
 * Runs `filter` over every row, then every column, of a width×height image. `filter` reads a
 * line from `line` and writes its result into `out`, both of the line's length.
 */
function separable(
  values: Float32Array,
  width: number,
  height: number,
  filter: (line: Float32Array, out: Float32Array) => void,
): Float32Array {
  const rows = new Float32Array(values.length);
  const rowIn = new Float32Array(width);
  const rowOut = new Float32Array(width);
  for (let y = 0; y < height; y += 1) {
    rowIn.set(values.subarray(y * width, (y + 1) * width));
    filter(rowIn, rowOut);
    rows.set(rowOut, y * width);
  }
  const result = new Float32Array(values.length);
  const colIn = new Float32Array(height);
  const colOut = new Float32Array(height);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) colIn[y] = rows[y * width + x] as number;
    filter(colIn, colOut);
    for (let y = 0; y < height; y += 1) result[y * width + x] = colOut[y] as number;
  }
  return result;
}

/**
 * Sliding maximum over a window of `radius` either side, borders clamped. Van Herk/Gil-Werman:
 * a constant number of comparisons per pixel whatever the radius, which matters on Hermes.
 */
function slidingMax(line: Float32Array, out: Float32Array, radius: number): void {
  const n = line.length;
  const size = 2 * radius + 1;
  const padded = n + 2 * radius;
  const at = (i: number) => line[Math.min(n - 1, Math.max(0, i - radius))] as number;
  const prefix = new Float32Array(padded);
  const suffix = new Float32Array(padded);
  for (let i = 0; i < padded; i += 1) {
    prefix[i] = i % size === 0 ? at(i) : Math.max(prefix[i - 1] as number, at(i));
  }
  for (let i = padded - 1; i >= 0; i -= 1) {
    suffix[i] =
      i === padded - 1 || (i + 1) % size === 0 ? at(i) : Math.max(suffix[i + 1] as number, at(i));
  }
  for (let i = 0; i < n; i += 1) {
    out[i] = Math.max(suffix[i] as number, prefix[i + size - 1] as number);
  }
}

/** Mean over a window of `radius` either side, borders clamped, by running sum. */
function boxMean(line: Float32Array, out: Float32Array, radius: number): void {
  const n = line.length;
  const at = (i: number) => line[Math.min(n - 1, Math.max(0, i))] as number;
  let sum = 0;
  for (let i = -radius; i <= radius; i += 1) sum += at(i);
  for (let i = 0; i < n; i += 1) {
    out[i] = sum / (2 * radius + 1);
    sum += at(i + radius + 1) - at(i - radius);
  }
}

function maxFilter(
  values: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  return separable(values, width, height, (line, out) => slidingMax(line, out, radius));
}

/**
 * Near-Gaussian blur: three box blurs in a row, sized so their spread matches `sigma`. Constant
 * work per pixel whatever the size, unlike a true Gaussian kernel.
 */
function gaussianBlur(
  values: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  const radius = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let result = values;
  for (let pass = 0; pass < 3; pass += 1) {
    result = separable(result, width, height, (line, out) => boxMean(line, out, radius));
  }
  return result;
}

export type PaperLightOptions = {
  /** How far around a cell to look for the brightest paper, as a share of the longest side. */
  readonly neighbourhood: number;
  /** Blur that fills small gaps (text, rules) from paper right next to them. */
  readonly nearSigma: number;
  /** Blur that fills large gaps (banners, photos) from paper further away. */
  readonly farSigma: number;
  /**
   * Cells at least this share of the brightest paper around them are lit paper. Anything
   * darker is a shadow or print — a faint seal, a soft watermark, a shaded table row, a photo —
   * and which of the two is decided patch by patch (`shadowPatches`). Close to 1, so a watermark
   * only a few percent darker than the paper is still looked at rather than whitened unseen.
   */
  readonly dimShare: number;
  /**
   * Cells darker than this share of the paper around them are ink — text, banners, a photo's
   * hair — and never shadow: no room light falls off that far within a page.
   */
  readonly shadowFloor: number;
  /**
   * Cells at least this share of the paper around them are only dim. A patch of nothing but dim
   * cells reaching the page's edge is a shadow cast from outside the page, however crisp its
   * edge; a darker one reaching the edge must still fade out to count as shadow, so a coloured
   * band printed to the edge is kept.
   */
  readonly paperShare: number;
  /**
   * Neighbouring cells belong to the same patch when the step between them is no steeper than
   * the slope around it by more than this share of the brighter cell. Judged against the slope,
   * not the step alone, so a deep shadow's steep fall-off or a face's shading stays one patch,
   * while the edge of a faint seal or watermark lying in a shadow splits it off.
   */
  readonly seam: number;
  /**
   * A step up from a patch to lit paper is crisp when its steepness (see `seam`) is at least
   * this share of the patch's depth below that paper. Relative, so a watermark a few percent
   * darker than the paper is as crisp-edged as a dark photo; a shadow fades over many cells and
   * each step is a sliver of its depth.
   */
  readonly crispDepthShare: number;
  /** A step less steep than this share of the brighter cell is never crisp: it is paper grain. */
  readonly minCrispStep: number;
  /**
   * A patch is print when at least this share of its border is crisp. Print ends at a line; a
   * shadow fades out. Well under 1, as a seal's edge cuts through cells and blurs some steps.
   */
  readonly crispShare: number;
  /** A patch this close to the page's edge (a share of the longest side) reaches it. */
  readonly edgeMargin: number;
  /** A patch covering more than this share of the page is a shadow. */
  readonly maxPrintShare: number;
};

export const DEFAULT_PAPER_LIGHT: PaperLightOptions = {
  neighbourhood: 0.2,
  nearSigma: 0.012,
  farSigma: 0.1,
  dimShare: 0.97,
  shadowFloor: 0.3,
  paperShare: 0.62,
  seam: 0.03,
  crispDepthShare: 0.45,
  minCrispStep: 0.015,
  crispShare: 0.5,
  edgeMargin: 0.004,
  maxPrintShare: 0.25,
};

/**
 * Marks (with 1) the cells under a shadow: darker than the paper around them, yet paper. Both
 * shadow and light print are a little darker than the paper, so brightness alone cannot tell
 * them apart; their shape can. Cells under lit paper and over ink are grouped into patches of
 * smoothly varying brightness (`seam`), so a shadow's whole fall-off is one patch, a face with
 * its shading is one, and a seal lying in a shadow is one of its own.
 *
 * A patch is print when it is an island inside the page whose edge is crisp: a seal, a
 * watermark, a shaded table row or a photo stops at a line, walled in by paper, by ink or by
 * other print. A shadow fades out into lit paper over many cells, or is cast from outside the
 * page and so reaches its edge.
 *
 * `values` is each cell's brightness and `ratio` that as a share of the brightest paper around
 * it.
 */
function shadowPatches(
  values: Float32Array,
  ratio: Float32Array,
  width: number,
  height: number,
  options: PaperLightOptions,
): Uint8Array {
  const total = width * height;
  const shadow = new Uint8Array(total);
  // Each cell's patch, numbered from 1; 0 for none yet.
  const label = new Int32Array(total);
  let patch = 0;
  const queue = new Int32Array(total);
  const isPatch = (i: number) => {
    const r = ratio[i] as number;
    return r >= options.shadowFloor && r < options.dimShare;
  };
  const margin = Math.max(1, Math.round(options.edgeMargin * Math.max(width, height)));
  const maxCells = options.maxPrintShare * total;
  /** The cell `steps` cells from `i` towards `side` (left, right, up, down), or -1 off the grid. */
  const toward = (i: number, side: number, steps = 1): number => {
    const x = i % width;
    const y = (i - x) / width;
    const nx = x + steps * (side === 0 ? -1 : side === 1 ? 1 : 0);
    const ny = y + steps * (side === 2 ? -1 : side === 3 ? 1 : 0);
    return nx < 0 || ny < 0 || nx >= width || ny >= height ? -1 : ny * width + nx;
  };
  /**
   * How much more the brightness changes from `from` to the cell `span` cells further towards
   * `side` than the slope just outside that span carries it, as a share of the brighter end; 0
   * off the grid. A shadow's fall-off is a slope, each step carrying on from the last, so this
   * is about nothing however steep the shadow; print's edge is a cliff between two flats, and
   * this is the whole step.
   */
  const cliff = (from: number, side: number, span: number): number => {
    if (from < 0) return 0;
    const to = toward(from, side, span);
    if (to < 0) return 0;
    const start = values[from] as number;
    const end = values[to] as number;
    const sign = Math.sign(end - start);
    // `side ^ 1` is the opposite side.
    const before = toward(from, side ^ 1);
    const after = toward(to, side);
    let slope = 0;
    let steepest = 0;
    let count = 0;
    if (before >= 0) {
      const s = sign * (start - (values[before] as number));
      slope += s;
      steepest = Math.max(steepest, s);
      count += 1;
    }
    if (after >= 0) {
      const s = sign * ((values[after] as number) - end);
      slope += s;
      steepest = Math.max(steepest, s);
      count += 1;
    }
    const carried = count === 0 ? 0 : span * Math.max(0, slope / count);
    const excess = Math.abs(end - start) - carried;
    // No steeper than the slope running into it: the bend at the foot or brow of a shadow's
    // fall-off, not a cliff.
    if (excess <= span * steepest) return 0;
    return excess / Math.max(1, start, end);
  };
  /**
   * How crisp the step from `i` to its neighbour towards `side` is: the larger cliff over that
   * one step or over either pair of steps that includes it, as an edge crossing the grid at a
   * slant, or blurred a little, spreads its step over two cells. Symmetric in the two cells.
   */
  const steepness = (i: number, side: number): number =>
    Math.max(
      cliff(i, side, 1),
      cliff(toward(i, side ^ 1), side, 2),
      cliff(i, side, 2),
    );

  // Each cell's steepness towards its right and lower neighbours; the other two sides are its
  // neighbours' right and lower ones.
  const steepRight = new Float32Array(total);
  const steepDown = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    const right = toward(i, 1);
    const down = toward(i, 3);
    if (right >= 0 && (isPatch(i) || isPatch(right))) steepRight[i] = steepness(i, 1);
    if (down >= 0 && (isPatch(i) || isPatch(down))) steepDown[i] = steepness(i, 3);
  }
  const linkSteepness = (i: number, side: number, n: number): number =>
    side === 0
      ? (steepRight[n] as number)
      : side === 1
        ? (steepRight[i] as number)
        : side === 2
          ? (steepDown[n] as number)
          : (steepDown[i] as number);
  // A cell smooth towards every neighbour that could share its patch. Only these carry a patch
  // on: a cell on an edge joins the patch on either side it is smooth towards, but never joins
  // the two, so one noisy cell on a faint watermark's edge cannot leak it into the shadow around.
  const smooth = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if (!isPatch(i)) continue;
    smooth[i] = 1;
    for (let side = 0; side < 4; side += 1) {
      const n = toward(i, side);
      if (n >= 0 && isPatch(n) && linkSteepness(i, side, n) > options.seam) {
        smooth[i] = 0;
        break;
      }
    }
  }

  // Patches grow from smooth cells first; edge cells left over, out of reach of any, then
  // group among themselves.
  for (let start = 0; start < 2 * total; start += 1) {
    const fromSmooth = start < total;
    const first = fromSmooth ? start : start - total;
    if (label[first] !== 0 || !isPatch(first) || (fromSmooth && smooth[first] === 0)) continue;
    patch += 1;
    let head = 0;
    let tail = 0;
    queue[tail] = first;
    tail += 1;
    label[first] = patch;
    let atEdge = false;
    let onlyDim = true;
    let ratioSum = 0;

    while (head < tail) {
      const i = queue[head] as number;
      head += 1;
      const x = i % width;
      const y = (i - x) / width;
      if (x < margin || y < margin || x >= width - margin || y >= height - margin) atEdge = true;
      const r = ratio[i] as number;
      ratioSum += r;
      if (r < options.paperShare) onlyDim = false;
      if (fromSmooth && smooth[i] === 0) continue;
      for (let side = 0; side < 4; side += 1) {
        const n = toward(i, side);
        if (n < 0 || label[n] !== 0 || !isPatch(n)) continue;
        if (linkSteepness(i, side, n) <= options.seam) {
          label[n] = patch;
          queue[tail] = n;
          tail += 1;
        }
      }
    }

    let isShadow: boolean;
    if (tail > maxCells || (atEdge && onlyDim)) {
      isShadow = true;
    } else {
      // How far under the lit paper the patch sits, on average: a step up to that paper of a
      // good share of this is the patch's edge, not its fall-off.
      const crispStep = Math.max(
        options.minCrispStep,
        options.crispDepthShare * (1 - ratioSum / tail),
      );
      // The patch's border in cell sides, and how many of them are crisp. Sides onto other
      // patches or onto ink are crisp: a steep step split the patch from them.
      let border = 0;
      let crisp = 0;
      for (let k = 0; k < tail; k += 1) {
        const i = queue[k] as number;
        for (let side = 0; side < 4; side += 1) {
          const n = toward(i, side);
          if (n < 0 || label[n] === patch) continue;
          border += 1;
          if (
            isPatch(n) ||
            (ratio[n] as number) < options.shadowFloor ||
            ((values[n] as number) > (values[i] as number) &&
              linkSteepness(i, side, n) >= crispStep)
          ) {
            crisp += 1;
          }
        }
      }
      isShadow = border > 0 && crisp < options.crispShare * border;
    }
    if (!isShadow) continue;
    for (let k = 0; k < tail; k += 1) shadow[queue[k] as number] = 1;
  }
  return shadow;
}

/**
 * How much the far estimate counts where there is paper nearby. Small, so the near estimate
 * wins wherever it has anything to go on, and the far one only fills large gaps.
 */
const FAR_WEIGHT = 0.03;

/** The far blur's spread, in cells of the coarser grid it is worked out on. */
const FAR_GRID_SIGMA = 6;

/** Each `step`×`step` block's mean, the last row and column of blocks over what is left. */
function blockMean(
  values: Float32Array,
  width: number,
  height: number,
  step: number,
): { values: Float32Array; width: number; height: number } {
  const w = Math.ceil(width / step);
  const h = Math.ceil(height / step);
  const sums = new Float32Array(w * h);
  const counts = new Float32Array(w * h);
  for (let y = 0; y < height; y += 1) {
    const row = Math.floor(y / step) * w;
    for (let x = 0; x < width; x += 1) {
      const block = row + Math.floor(x / step);
      sums[block] = (sums[block] as number) + (values[y * width + x] as number);
      counts[block] = (counts[block] as number) + 1;
    }
  }
  for (let i = 0; i < sums.length; i += 1) sums[i] = (sums[i] as number) / (counts[i] as number);
  return { values: sums, width: w, height: h };
}

/** A `blockMean` grid back at full size, read between block centres along straight lines. */
function upsample(
  coarse: Float32Array,
  coarseWidth: number,
  coarseHeight: number,
  width: number,
  height: number,
  step: number,
): Float32Array {
  const out = new Float32Array(width * height);
  // For each column (and then row): the block centres either side and how far between them.
  const lows = new Int32Array(width);
  const highs = new Int32Array(width);
  const shares = new Float32Array(width);
  for (let x = 0; x < width; x += 1) {
    const at = Math.min(coarseWidth - 1, Math.max(0, (x + 0.5) / step - 0.5));
    lows[x] = Math.floor(at);
    highs[x] = Math.min(coarseWidth - 1, (lows[x] as number) + 1);
    shares[x] = at - (lows[x] as number);
  }
  for (let y = 0; y < height; y += 1) {
    const at = Math.min(coarseHeight - 1, Math.max(0, (y + 0.5) / step - 0.5));
    const top = Math.floor(at) * coarseWidth;
    const bottom = Math.min(coarseHeight - 1, Math.floor(at) + 1) * coarseWidth;
    const down = at - Math.floor(at);
    for (let x = 0; x < width; x += 1) {
      const low = lows[x] as number;
      const high = highs[x] as number;
      const across = shares[x] as number;
      const upper =
        (coarse[top + low] as number) * (1 - across) + (coarse[top + high] as number) * across;
      const lower =
        (coarse[bottom + low] as number) * (1 - across) +
        (coarse[bottom + high] as number) * across;
      out[y * width + x] = upper * (1 - down) + lower * down;
    }
  }
  return out;
}

/**
 * How strongly `planeFill` holds a plane's tilt back, in units of its blur's spread squared.
 * Where the paper around a gap lies all to one side, its tilt is a guess, and a guess carried
 * far across the gap would overshoot; a little damping keeps it near the paper's own level.
 */
const TILT_DAMPING = 0.25;

/**
 * The paper's light at every cell, from a plane fitted to the paper around it (each paper cell
 * weighted by a Gaussian of `sigma` around the cell), and the total weight of that paper. A
 * plane, not a plain average, because the far estimate fills gaps — a watermark across a third
 * of the page, a photo, a banner — that a shadow's fall-off runs across: an average of the paper
 * around such a gap leans towards whichever side has more of it and whitens the print inside
 * when the light falls away under it; a plane follows the fall-off through. Where the paper
 * around a cell gives no tilt to go on, it is the plain average.
 */
function planeFill(
  masked: Float32Array,
  mask: Float32Array,
  width: number,
  height: number,
  sigma: number,
): { value: Float32Array; weight: Float32Array } {
  const total = width * height;
  // Moments of the paper around each cell, in units of `sigma` so they stay small.
  const raw = Array.from({ length: 9 }, () => new Float32Array(total));
  const [w, wx, wy, wxx, wxy, wyy, wv, wvx, wvy] = raw as [
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  for (let i = 0; i < total; i += 1) {
    const m = mask[i] as number;
    if (m === 0) continue;
    const x = (i % width) / sigma;
    const y = Math.floor(i / width) / sigma;
    const v = masked[i] as number;
    w[i] = m;
    wx[i] = m * x;
    wy[i] = m * y;
    wxx[i] = m * x * x;
    wxy[i] = m * x * y;
    wyy[i] = m * y * y;
    wv[i] = v;
    wvx[i] = v * x;
    wvy[i] = v * y;
  }
  const [W, WX, WY, WXX, WXY, WYY, WV, WVX, WVY] = raw.map((field) =>
    gaussianBlur(field, width, height, sigma),
  ) as [
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
    Float32Array,
  ];

  const value = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    const s = W[i] as number;
    if (s <= 1e-9) continue;
    const average = (WV[i] as number) / s;
    // The same moments about this cell, so the plane's value here is its first coefficient.
    const cx = (i % width) / sigma;
    const cy = Math.floor(i / width) / sigma;
    const sx = (WX[i] as number) - cx * s;
    const sy = (WY[i] as number) - cy * s;
    const sxx =
      (WXX[i] as number) - 2 * cx * (WX[i] as number) + cx * cx * s + TILT_DAMPING * s;
    const syy =
      (WYY[i] as number) - 2 * cy * (WY[i] as number) + cy * cy * s + TILT_DAMPING * s;
    const sxy =
      (WXY[i] as number) - cx * (WY[i] as number) - cy * (WX[i] as number) + cx * cy * s;
    const sv = WV[i] as number;
    const svx = (WVX[i] as number) - cx * sv;
    const svy = (WVY[i] as number) - cy * sv;
    const minor = sxx * syy - sxy * sxy;
    const det = s * minor - sx * (sx * syy - sxy * sy) + sy * (sx * sxy - sxx * sy);
    if (!(det > 1e-6 * s * s * s)) {
      value[i] = average;
      continue;
    }
    value[i] =
      (sv * minor - sx * (svx * syy - sxy * svy) + sy * (svx * sxy - sxx * svy)) / det;
  }
  return { value, weight: W };
}

/**
 * The paper's lighting at every cell of `image` (a small copy of one channel, already
 * max-pooled so text is mostly gone). Same size as `image`.
 */
export function estimatePaperLight(
  image: GrayImage,
  options: PaperLightOptions = DEFAULT_PAPER_LIGHT,
): GrayImage {
  const { width, height } = image;
  const side = Math.max(width, height);
  const values = Float32Array.from(image.pixels);

  const localMax = maxFilter(
    values,
    width,
    height,
    Math.max(1, Math.round(options.neighbourhood * side)),
  );
  const ratio = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    ratio[i] = (values[i] as number) / Math.max(1, localMax[i] as number);
  }
  const shadow = shadowPatches(values, ratio, width, height, options);

  const masked = new Float32Array(values.length);
  const mask = new Float32Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    if ((ratio[i] as number) >= options.dimShare || shadow[i] === 1) {
      mask[i] = 1;
      masked[i] = values[i] as number;
    }
  }

  const nearValue = gaussianBlur(masked, width, height, Math.max(0.5, options.nearSigma * side));
  const nearWeight = gaussianBlur(mask, width, height, Math.max(0.5, options.nearSigma * side));

  // The far estimate is as smooth as its wide blur, so it is worked out on a coarser grid and
  // scaled back up: a sixteenth of the work for the same light.
  const farSigma = Math.max(0.5, options.farSigma * side);
  const step = Math.max(1, Math.round(farSigma / FAR_GRID_SIGMA));
  const coarseMasked = blockMean(masked, width, height, step);
  const coarseMask = blockMean(mask, width, height, step);
  const coarse = planeFill(
    coarseMasked.values,
    coarseMask.values,
    coarseMask.width,
    coarseMask.height,
    farSigma / step,
  );
  const farValue = upsample(coarse.value, coarseMask.width, coarseMask.height, width, height, step);
  const farMass = upsample(coarse.weight, coarseMask.width, coarseMask.height, width, height, step);

  const pixels = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const farWeight = FAR_WEIGHT * (farMass[i] as number);
    const weight = (nearWeight[i] as number) + farWeight;
    // Never brighter than the brightest paper around, nor down among the ink: a plane carried
    // across a wide gap can overshoot either way.
    const farLight = Math.min(
      localMax[i] as number,
      Math.max(options.shadowFloor * (localMax[i] as number), farValue[i] as number),
    );
    const light =
      weight > 1e-6
        ? ((nearValue[i] as number) + farWeight * farLight) / weight
        : (localMax[i] as number);
    pixels[i] = Math.round(Math.min(255, Math.max(1, light)));
  }
  return { width, height, pixels };
}
