import {
  D,
  type Dec,
  FOUR,
  HUNDRED,
  type NumericInput,
  ONE,
  ZERO,
  assertPositive,
  toDec,
} from "./decimal.js";

export interface EquityMaxDdResult {
  finalEquity: Dec;
  /** Max peak-to-trough fractional drawdown in [0, 1]. */
  maxDrawdown: Dec;
  /** Max drawdown in percentage points [0, 100]. */
  maxDrawdownPct: Dec;
  /** Semi-variance below rf across all N periods: sum(min(0, r_i - rf)^2) / N. */
  downsideVariance: Dec;
  /** sqrt(downsideVariance). */
  downsideDeviation: Dec;
  equityCurve: Dec[];
}

/**
 * Exact equity curve, maximum drawdown, and downside semi-variance (CP-09).
 */
export function equityMaxDdAndDownsideVar(
  returns: readonly NumericInput[],
  rf: NumericInput = ZERO
): EquityMaxDdResult {
  const rfD = toDec(rf, "rf");
  if (returns.length === 0) {
    return {
      finalEquity: ONE,
      maxDrawdown: ZERO,
      maxDrawdownPct: ZERO,
      downsideVariance: ZERO,
      downsideDeviation: ZERO,
      equityCurve: [ONE],
    };
  }

  let eq = ONE;
  let peak = ONE;
  let maxDd = ZERO;
  let dsSqSum = ZERO;
  const curve: Dec[] = [ONE];

  for (let i = 0; i < returns.length; i++) {
    const r = toDec(returns[i]!, `returns[${i}]`);
    const nextEq = eq.mul(ONE.plus(r));
    eq = nextEq.lt(ZERO) ? ZERO : nextEq;
    curve.push(eq);

    if (eq.gt(peak)) {
      peak = eq;
    }
    if (peak.gt(ZERO)) {
      const dd = peak.minus(eq).div(peak);
      if (dd.gt(maxDd)) {
        maxDd = dd;
      }
    }
    const diff = r.minus(rfD);
    if (diff.lt(ZERO)) {
      dsSqSum = dsSqSum.plus(diff.mul(diff));
    }
  }

  const downsideVariance = dsSqSum.div(new D(returns.length));
  return {
    finalEquity: eq,
    maxDrawdown: maxDd,
    maxDrawdownPct: maxDd.mul(HUNDRED),
    downsideVariance,
    downsideDeviation: downsideVariance.sqrt(),
    equityCurve: curve,
  };
}

/**
 * Bailey & Lopez de Prado (2012) non-annualized Probabilistic Sharpe Ratio (PSR) variance (CP-09):
 *   Var(SR_hat) = (1 - gamma3 * SR + ((gamma4 - 1) / 4) * SR^2) / (T - 1)
 * where gamma3 is skewness and gamma4 is RAW (non-excess) kurtosis (Normal = 3).
 *
 * Fail-closed guards: returns `null` when T <= 2, denominator <= 0, or moment numerator <= 0.
 */
export function psrVariance(
  srPerPeriod: NumericInput,
  skewnessGamma3: NumericInput,
  rawKurtosisGamma4: NumericInput,
  tObs: number
): Dec | null {
  if (!Number.isSafeInteger(tObs) || tObs <= 2) {
    return null;
  }
  const denom = tObs - 1;
  if (denom <= 0) {
    return null;
  }
  const sr = toDec(srPerPeriod, "srPerPeriod");
  const g3 = toDec(skewnessGamma3, "skewnessGamma3");
  const g4 = toDec(rawKurtosisGamma4, "rawKurtosisGamma4");

  const num = ONE.minus(g3.mul(sr)).plus(g4.minus(ONE).div(FOUR).mul(sr).mul(sr));
  if (num.lte(ZERO)) {
    return null;
  }
  return num.div(new D(denom));
}

export interface SharpeAndSortinoOptions {
  rfPerPeriod?: NumericInput;
  periodsPerYear?: number;
}

export interface SharpeAndSortinoResult {
  sampleSize: number;
  meanReturn: Dec | null;
  sampleStd: Dec | null;
  downsideDeviation: Dec;
  sharpePerPeriod: Dec | null;
  sharpeAnnualized: Dec | null;
  sortinoPerPeriod: Dec | null;
  sortinoAnnualized: Dec | null;
  skewnessGamma3: Dec | null;
  rawKurtosisGamma4: Dec | null;
  /** Non-annualized PSR variance per period (null if N <= 2, zero std, or unstable moments). */
  psrVariancePerPeriod: Dec | null;
  maxDrawdown: Dec;
  maxDrawdownPct: Dec;
  finalEquity: Dec;
}

/**
 * Guarded Sharpe, Sortino, skewness, raw kurtosis, non-annualized PSR variance, and MaxDD (CP-09).
 * Strictly zero-NaN across empty, singleton, constant, or extreme return series.
 */
export function sharpeAndSortino(
  returns: readonly NumericInput[],
  options?: SharpeAndSortinoOptions
): SharpeAndSortinoResult {
  const rf = toDec(options?.rfPerPeriod ?? ZERO, "rfPerPeriod");
  const periodsPerYear = options?.periodsPerYear ?? 8760;
  const annDec = toDec(periodsPerYear, "periodsPerYear");
  assertPositive(annDec, "periodsPerYear");
  const sqrtAnn = annDec.sqrt();

  const dd = equityMaxDdAndDownsideVar(returns, rf);
  const n = returns.length;
  if (n === 0) {
    return {
      sampleSize: 0,
      meanReturn: null,
      sampleStd: null,
      downsideDeviation: ZERO,
      sharpePerPeriod: null,
      sharpeAnnualized: null,
      sortinoPerPeriod: null,
      sortinoAnnualized: null,
      skewnessGamma3: null,
      rawKurtosisGamma4: null,
      psrVariancePerPeriod: null,
      maxDrawdown: dd.maxDrawdown,
      maxDrawdownPct: dd.maxDrawdownPct,
      finalEquity: dd.finalEquity,
    };
  }

  const rs = returns.map((v, i) => toDec(v, `returns[${i}]`));
  const nDec = new D(n);
  let sum = ZERO;
  for (const r of rs) sum = sum.plus(r);
  const mean = sum.div(nDec);
  const excessMean = mean.minus(rf);

  let m2Sum = ZERO;
  let m3Sum = ZERO;
  let m4Sum = ZERO;
  for (const r of rs) {
    const d = r.minus(mean);
    const d2 = d.mul(d);
    m2Sum = m2Sum.plus(d2);
    m3Sum = m3Sum.plus(d2.mul(d));
    m4Sum = m4Sum.plus(d2.mul(d2));
  }

  const sampleStd = n >= 2 ? m2Sum.div(new D(n - 1)).sqrt() : null;
  const popVar = m2Sum.div(nDec);
  const popStd = popVar.sqrt();

  const sharpePerPeriod =
    sampleStd !== null && sampleStd.gt(ZERO) ? excessMean.div(sampleStd) : null;
  const sharpeAnnualized = sharpePerPeriod !== null ? sharpePerPeriod.mul(sqrtAnn) : null;

  const sortinoPerPeriod = dd.downsideDeviation.gt(ZERO)
    ? excessMean.div(dd.downsideDeviation)
    : null;
  const sortinoAnnualized = sortinoPerPeriod !== null ? sortinoPerPeriod.mul(sqrtAnn) : null;

  let skewnessGamma3: Dec | null = null;
  let rawKurtosisGamma4: Dec | null = null;
  if (n >= 3 && popStd.gt(ZERO)) {
    skewnessGamma3 = m3Sum.div(nDec).div(popStd.pow(3));
    rawKurtosisGamma4 = m4Sum.div(nDec).div(popVar.mul(popVar));
  }

  const psrVar =
    sharpePerPeriod !== null && skewnessGamma3 !== null && rawKurtosisGamma4 !== null
      ? psrVariance(sharpePerPeriod, skewnessGamma3, rawKurtosisGamma4, n)
      : null;

  return {
    sampleSize: n,
    meanReturn: mean,
    sampleStd,
    downsideDeviation: dd.downsideDeviation,
    sharpePerPeriod,
    sharpeAnnualized,
    sortinoPerPeriod,
    sortinoAnnualized,
    skewnessGamma3,
    rawKurtosisGamma4,
    psrVariancePerPeriod: psrVar,
    maxDrawdown: dd.maxDrawdown,
    maxDrawdownPct: dd.maxDrawdownPct,
    finalEquity: dd.finalEquity,
  };
}
