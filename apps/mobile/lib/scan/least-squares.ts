/**
 * Small numerical helpers for the curl and finger code: a linear solver for normal equations,
 * and robust (outlier-resistant) weighting for iteratively reweighted least squares.
 *
 * Pure, so it is unit tested.
 */

/**
 * Solves the square system `a · x = b`, `a` row-major n × n, by Gaussian elimination with
 * partial pivoting. Null when the system is singular. `a` and `b` are left unchanged.
 */
export function solveLinear(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  n: number,
): Float64Array | null {
  const m = Float64Array.from(a);
  const x = Float64Array.from(b);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(m[row * n + col] as number) > Math.abs(m[pivot * n + col] as number)) {
        pivot = row;
      }
    }
    const top = m[pivot * n + col] as number;
    if (!Number.isFinite(top) || Math.abs(top) < 1e-12) return null;
    if (pivot !== col) {
      for (let k = 0; k < n; k += 1) {
        const t = m[col * n + k] as number;
        m[col * n + k] = m[pivot * n + k] as number;
        m[pivot * n + k] = t;
      }
      const t = x[col] as number;
      x[col] = x[pivot] as number;
      x[pivot] = t;
    }
    for (let row = col + 1; row < n; row += 1) {
      const factor = (m[row * n + col] as number) / top;
      if (factor === 0) continue;
      for (let k = col; k < n; k += 1) {
        m[row * n + k] = (m[row * n + k] as number) - factor * (m[col * n + k] as number);
      }
      x[row] = (x[row] as number) - factor * (x[col] as number);
    }
  }
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = x[row] as number;
    for (let k = row + 1; k < n; k += 1) sum -= (m[row * n + k] as number) * (x[k] as number);
    x[row] = sum / (m[row * n + row] as number);
  }
  for (let i = 0; i < n; i += 1) if (!Number.isFinite(x[i] as number)) return null;
  return x;
}

/**
 * Accumulates weighted least-squares normal equations `Σ w·rowᵀrow` and `Σ w·row·target`, so a
 * fit can be built point by point and solved once.
 */
export class NormalEquations {
  readonly size: number;
  readonly lhs: Float64Array;
  readonly rhs: Float64Array;

  constructor(size: number) {
    this.size = size;
    this.lhs = new Float64Array(size * size);
    this.rhs = new Float64Array(size);
  }

  add(row: ArrayLike<number>, target: number, weight = 1): void {
    if (weight <= 0) return;
    const n = this.size;
    for (let i = 0; i < n; i += 1) {
      const wi = weight * (row[i] as number);
      if (wi === 0) continue;
      this.rhs[i] = (this.rhs[i] as number) + wi * target;
      for (let j = 0; j < n; j += 1) {
        this.lhs[i * n + j] = (this.lhs[i * n + j] as number) + wi * (row[j] as number);
      }
    }
  }

  /** Adds `penalty` to diagonal entry `index`: a ridge that keeps that coefficient small. */
  penalise(index: number, penalty: number): void {
    const n = this.size;
    this.lhs[index * n + index] = (this.lhs[index * n + index] as number) + penalty;
  }

  /**
   * For a Gauss–Newton step: a ridge that keeps the coefficient at `index` small after the step,
   * given its `current` value.
   */
  penaliseStep(index: number, penalty: number, current: number): void {
    this.penalise(index, penalty);
    this.rhs[index] = (this.rhs[index] as number) - penalty * current;
  }

  /** `add` for a row that is zero except at `indices`, where it holds `values`. */
  addSparse(
    indices: ArrayLike<number>,
    values: ArrayLike<number>,
    count: number,
    target: number,
    weight = 1,
  ): void {
    if (weight <= 0) return;
    const n = this.size;
    for (let a = 0; a < count; a += 1) {
      const i = indices[a] as number;
      const wi = weight * (values[a] as number);
      if (wi === 0) continue;
      this.rhs[i] = (this.rhs[i] as number) + wi * target;
      for (let b = 0; b < count; b += 1) {
        const j = indices[b] as number;
        this.lhs[i * n + j] = (this.lhs[i * n + j] as number) + wi * (values[b] as number);
      }
    }
  }

  solve(): Float64Array | null {
    return solveLinear(this.lhs, this.rhs, this.size);
  }
}

/** The median of `values` (copied, not reordered). NaN for an empty list. */
export function median(values: ArrayLike<number>): number {
  if (values.length === 0) return Number.NaN;
  const sorted = Float64Array.from(values).sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * A robust spread of residuals: 1.4826 × their median absolute value, which equals the standard
 * deviation for normally distributed noise but ignores a minority of wild points. At least
 * `floor`, so a perfect fit does not give every later residual zero weight.
 */
export function robustScale(residuals: ArrayLike<number>, floor: number): number {
  if (residuals.length === 0) return floor;
  const absolute = new Float64Array(residuals.length);
  for (let i = 0; i < residuals.length; i += 1) absolute[i] = Math.abs(residuals[i] as number);
  return Math.max(floor, 1.4826 * median(absolute));
}

/** Tukey's biweight tuning constant: 95% efficient on normally distributed noise. */
const TUKEY_C = 4.685;

/**
 * Tukey biweight for a residual measured against `scale`: 1 near zero, falling smoothly to 0 at
 * 4.685 × scale, so wild points (a thumb over a page edge, an arched title among straight text
 * lines) stop pulling the fit.
 */
export function tukeyWeight(residual: number, scale: number): number {
  const u = residual / (TUKEY_C * scale);
  if (Math.abs(u) >= 1) return 0;
  const k = 1 - u * u;
  return k * k;
}
