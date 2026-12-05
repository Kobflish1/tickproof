import { clmmLiquidityFromUsd, clmmValueAndIl } from "./clmm.js";
import {
  D,
  type Dec,
  FOUR,
  HUNDRED,
  type NumericInput,
  ONE,
  TWO,
  ZERO,
  assertNonNegative,
  assertPositive,
  sqrt2,
  toDec,
} from "./decimal.js";

/** Standard GeckoTerminal OHLCV candle tuple: [timestampSec, open, high, low, close, volumeUsd]. */
export type OhlcvCandle = readonly [
  timestampSec: number,
  open: NumericInput,
  high: NumericInput,
  low: NumericInput,
  close: NumericInput,
  volumeUsd: NumericInput,
];

const LN_2 = TWO.ln();

/**
 * Milionis et al. (2022) Theorem 1 frictionless continuous daily LVR upper bound:
 *   LVR_day = (L_human * s_spot * sigma_annual^2) / (4 * daysPerYear)  for sa < s_spot < sb, else 0.
 */
export function continuousLvrDaily(
  liqHuman: NumericInput,
  sSpot: NumericInput,
  sigmaAnnual: NumericInput,
  sa: NumericInput,
  sb: NumericInput,
  daysPerYear = 365
): Dec {
  const l = toDec(liqHuman, "liqHuman");
  const s = toDec(sSpot, "sSpot");
  const sigma = toDec(sigmaAnnual, "sigmaAnnual");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");
  const days = toDec(daysPerYear, "daysPerYear");
  assertNonNegative(l, "liqHuman");
  assertPositive(s, "sSpot");
  assertNonNegative(sigma, "sigmaAnnual");
  assertPositive(a, "sa");
  assertPositive(days, "daysPerYear");
  if (b.lte(a)) {
    throw new RangeError("Invalid CLMM range: require sb > sa");
  }
  if (s.lte(a) || s.gte(b)) {
    return ZERO;
  }
  return l.mul(s).mul(sigma).mul(sigma).div(FOUR.mul(days));
}

export interface MmrPoissonOptions {
  /** Block/slot duration in seconds (default 0.4s for Solana Mainnet). */
  slotSeconds?: NumericInput;
  /** Seconds per year (default 31,536,000 = 365d). */
  yearSeconds?: NumericInput;
  /** When true, use exact log-fee spread gamma = -ln(1 - f) instead of linear f (BR-11). */
  exactLogSpread?: boolean;
}

/**
 * Milionis-Moallemi-Roughgarden (2023) Theorem 1 Poisson-slot arbitrage trade probability:
 *   P_trade = 1 / (1 + gamma * sqrt(2) / sigma_b),  sigma_b = sigma_annual * sqrt(slot_s / year_s).
 */
export function mmrPoissonTradeProb(
  feeRate: NumericInput,
  sigmaAnnual: NumericInput,
  options?: MmrPoissonOptions
): Dec {
  const f = toDec(feeRate, "feeRate");
  const sigma = toDec(sigmaAnnual, "sigmaAnnual");
  const slotS = toDec(options?.slotSeconds ?? "0.4", "slotSeconds");
  const yearS = toDec(options?.yearSeconds ?? "31536000", "yearSeconds");
  assertNonNegative(sigma, "sigmaAnnual");
  assertPositive(slotS, "slotSeconds");
  assertPositive(yearS, "yearSeconds");
  if (f.lt(ZERO) || f.gte(ONE)) {
    throw new RangeError("feeRate must satisfy 0 <= feeRate < 1");
  }
  if (f.eq(ZERO)) {
    return ONE;
  }
  if (sigma.eq(ZERO)) {
    return ZERO;
  }
  const gamma = options?.exactLogSpread ? ONE.minus(f).ln().neg() : f;
  const sigB = sigma.mul(slotS.div(yearS).sqrt());
  return ONE.div(ONE.plus(gamma.mul(sqrt2()).div(sigB)));
}

export interface BreakEvenSigmaParams {
  poolDailyNetFeeUsd: NumericInput;
  poolLiquidityHuman: NumericInput;
  userLiquidityHuman: NumericInput;
  sSpot: NumericInput;
  daysPerYear?: number;
}

/**
 * Annualized volatility sigma* where diluted user daily net fee equals continuous daily LVR:
 *   fee_pool * L_u / (L_pool + L_u) = L_u * s * sigma^2 / (4 * daysPerYear)
 *   => sigma* = sqrt(4 * daysPerYear * fee_pool / ((L_pool + L_u) * s)).
 */
export function breakEvenSigma(params: BreakEvenSigmaParams): Dec {
  const poolFee = toDec(params.poolDailyNetFeeUsd, "poolDailyNetFeeUsd");
  const lPool = toDec(params.poolLiquidityHuman, "poolLiquidityHuman");
  const lUser = toDec(params.userLiquidityHuman, "userLiquidityHuman");
  const s = toDec(params.sSpot, "sSpot");
  const days = toDec(params.daysPerYear ?? 365, "daysPerYear");
  assertNonNegative(poolFee, "poolDailyNetFeeUsd");
  assertNonNegative(lPool, "poolLiquidityHuman");
  assertNonNegative(lUser, "userLiquidityHuman");
  assertPositive(s, "sSpot");
  assertPositive(days, "daysPerYear");
  const totalL = lPool.plus(lUser);
  if (totalL.eq(ZERO) || poolFee.eq(ZERO)) {
    return ZERO;
  }
  return FOUR.mul(days).mul(poolFee).div(totalL.mul(s)).sqrt();
}

export interface ReplayClmmParams {
  candles: readonly OhlcvCandle[];
  depositUsd: NumericInput;
  priceLower: NumericInput;
  priceUpper: NumericInput;
  /** Active pool liquidity in HUMAN units (already divided by 10^((d0+d1)/2)). */
  poolLiquidityHuman: NumericInput;
  /** Net LP fee rate as decimal (e.g. 0.00084 for 8.4 bps). */
  netLpFeeRate: NumericInput;
  /** Gross trade fee rate as decimal (used for 400ms Poisson MMR P_trade, defaults to netLpFeeRate). */
  grossTradeFeeRate?: NumericInput;
  /** Annualized volatility for continuous LVR calculation. */
  sigmaAnnual: NumericInput;
  /** Bar duration in seconds (default inferred from median candle spacing or 3600s). */
  barSeconds?: number;
  /** Whether bar in-range fraction uses full [low, high] overlap ("overlap") or close-only ("close"). */
  inRangeMode?: "overlap" | "close";
  daysPerYear?: number;
  /** Optional entry spot price override (defaults to first valid candle open/close). */
  entryPrice?: NumericInput;
}

export interface ReplayEquityPoint {
  timestampSec: number;
  closePrice: Dec;
  inRangeFraction: Dec;
  barFeeUsd: Dec;
  barLvrUsd: Dec;
  barMmrArbUsd: Dec;
  cumFeeUsd: Dec;
  cumLvrUsd: Dec;
  cumMmrArbUsd: Dec;
  vLpUsd: Dec;
  vHodlUsd: Dec;
  ilUsd: Dec;
  equityUsd: Dec;
  netPnlVsHodlUsd: Dec;
  netPnlVsLvrUsd: Dec;
  periodReturn: Dec;
}

export interface ReplayClmmResult {
  barCount: number;
  elapsedDays: Dec;
  entryPrice: Dec;
  exitPrice: Dec;
  userLiquidityHuman: Dec;
  /** Diluted user share L_u / (L_pool + L_u) (BR-11). */
  userShareDiluted: Dec;
  /** Time-in-range fraction f_in in [0, 1]. */
  timeInRangeFrac: Dec;
  cumFeeUsd: Dec;
  cumLvrUsd: Dec;
  cumMmrArbUsd: Dec;
  mmrPTrade400ms: Dec;
  finalVLpUsd: Dec;
  finalVHodlUsd: Dec;
  finalIlUsd: Dec;
  finalEquityUsd: Dec;
  /** Realized cumulative fees + IL (relative to entry HODL). */
  netPnlVsHodlUsd: Dec;
  /** Cumulative fees - cumulative continuous LVR. */
  netPnlVsLvrUsd: Dec;
  /** Annualized fee APR (%) on initial deposit. */
  feeAprPct: Dec;
  /** Annualized continuous LVR drag APR (%) on initial deposit. */
  lvrAprPct: Dec;
  /** Annualized net APR (%) = (cumFee - cumLvr) / depositUsd * (daysPerYear / elapsedDays) * 100. */
  netAprPct: Dec;
  /** Annualized net vs HODL APR (%) = (cumFee + finalIl) / depositUsd * (daysPerYear / elapsedDays) * 100. */
  netVsHodlAprPct: Dec;
  periodReturns: Dec[];
  equityCurve: ReplayEquityPoint[];
  disclosures: string[];
}

/**
 * Historical OHLCV CLMM LP replay with explicit user liquidity dilution L_u / (L_pool + L_u),
 * time-in-range tracking, cumulative fees, IL, continuous LVR, 400ms Poisson MMR arb,
 * and path equity curve (BR-08, BR-11).
 */
export function replayClmmOhlcv(params: ReplayClmmParams): ReplayClmmResult {
  const deposit = toDec(params.depositUsd, "depositUsd");
  const pa = toDec(params.priceLower, "priceLower");
  const pb = toDec(params.priceUpper, "priceUpper");
  const lPool = toDec(params.poolLiquidityHuman, "poolLiquidityHuman");
  const netFee = toDec(params.netLpFeeRate, "netLpFeeRate");
  const grossFee = toDec(params.grossTradeFeeRate ?? params.netLpFeeRate, "grossTradeFeeRate");
  const sigma = toDec(params.sigmaAnnual, "sigmaAnnual");
  const daysPerYear = params.daysPerYear ?? 365;
  const daysYrDec = toDec(daysPerYear, "daysPerYear");
  const mode = params.inRangeMode ?? "overlap";

  assertNonNegative(deposit, "depositUsd");
  assertPositive(pa, "priceLower");
  if (pb.lte(pa)) {
    throw new RangeError("priceUpper must exceed priceLower");
  }
  assertNonNegative(lPool, "poolLiquidityHuman");
  if (netFee.lt(ZERO) || netFee.gte(ONE)) {
    throw new RangeError("netLpFeeRate must satisfy 0 <= r < 1");
  }
  if (grossFee.lt(ZERO) || grossFee.gte(ONE)) {
    throw new RangeError("grossTradeFeeRate must satisfy 0 <= r < 1");
  }
  assertNonNegative(sigma, "sigmaAnnual");

  const disclosures = [
    "Assumes constant active pool liquidity L_pool_human across replay window (full TickArray PDA history not traversed).",
    "OHLCV close/bar replay cannot observe sub-bar intra-candle arbitrage reversals (intra-bar LVR blind spot).",
  ];

  // Filter strictly valid positive-price candles and sort ascending by timestamp
  const sorted = params.candles
    .map((c) => ({
      ts: c[0],
      o: toDec(c[1], "open"),
      h: toDec(c[2], "high"),
      l: toDec(c[3], "low"),
      c: toDec(c[4], "close"),
      v: toDec(c[5], "volumeUsd"),
    }))
    .filter((c) => Number.isFinite(c.ts) && c.o.gt(ZERO) && c.h.gt(ZERO) && c.l.gt(ZERO) && c.c.gt(ZERO) && c.v.gte(ZERO))
    .sort((a, b) => a.ts - b.ts);

  const mmrP = mmrPoissonTradeProb(grossFee, sigma);

  if (sorted.length === 0) {
    return {
      barCount: 0,
      elapsedDays: ZERO,
      entryPrice: ZERO,
      exitPrice: ZERO,
      userLiquidityHuman: ZERO,
      userShareDiluted: ZERO,
      timeInRangeFrac: ZERO,
      cumFeeUsd: ZERO,
      cumLvrUsd: ZERO,
      cumMmrArbUsd: ZERO,
      mmrPTrade400ms: mmrP,
      finalVLpUsd: deposit,
      finalVHodlUsd: deposit,
      finalIlUsd: ZERO,
      finalEquityUsd: deposit,
      netPnlVsHodlUsd: ZERO,
      netPnlVsLvrUsd: ZERO,
      feeAprPct: ZERO,
      lvrAprPct: ZERO,
      netAprPct: ZERO,
      netVsHodlAprPct: ZERO,
      periodReturns: [],
      equityCurve: [],
      disclosures,
    };
  }

  let barSec = params.barSeconds ?? 3600;
  if (params.barSeconds === undefined && sorted.length >= 2) {
    const diffs: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      const cur = sorted[i]!;
      if (cur.ts > prev.ts) diffs.push(cur.ts - prev.ts);
    }
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      barSec = diffs[Math.floor(diffs.length / 2)]!;
    }
  }
  const barDays = new D(barSec).div(86_400);

  const first = sorted[0]!;
  const entryP = params.entryPrice !== undefined ? toDec(params.entryPrice, "entryPrice") : first.o;
  assertPositive(entryP, "entryPrice");

  const s0 = entryP.sqrt();
  const sa = pa.sqrt();
  const sb = pb.sqrt();
  const lUser = clmmLiquidityFromUsd(deposit, s0, sa, sb);
  const denomL = lPool.plus(lUser);
  const share = denomL.gt(ZERO) ? lUser.div(denomL) : ZERO;

  let cumFee = ZERO;
  let cumLvr = ZERO;
  let cumMmr = ZERO;
  let sumInRange = ZERO;
  let prevEquity = deposit;

  const equityCurve: ReplayEquityPoint[] = [];
  const periodReturns: Dec[] = [];

  for (const bar of sorted) {
    const low = bar.l.lte(bar.h) ? bar.l : bar.h;
    const high = bar.h.gte(bar.l) ? bar.h : bar.l;
    let inRangeFrac: Dec;
    let overlapLo = bar.c;
    let overlapHi = bar.c;
    if (mode === "close" || high.eq(low)) {
      inRangeFrac = bar.c.gt(pa) && bar.c.lt(pb) ? ONE : ZERO;
    } else {
      overlapLo = low.gt(pa) ? low : pa;
      overlapHi = high.lt(pb) ? high : pb;
      if (overlapHi.lte(overlapLo)) {
        inRangeFrac = ZERO;
      } else {
        inRangeFrac = overlapHi.minus(overlapLo).div(high.minus(low));
      }
    }

    const barFee = bar.v.mul(netFee).mul(share).mul(inRangeFrac);
    const sClose = bar.c.sqrt();
    let barLvr: Dec;
    if (mode === "close") {
      barLvr = continuousLvrDaily(lUser, sClose, sigma, sa, sb, daysPerYear).mul(barDays);
    } else if (inRangeFrac.gt(ZERO)) {
      // Use overlap midpoint sqrt-price when close exits [pa, pb] on a partial-overlap bar;
      // flat in-range bars preserve exact sClose (overlapLo = overlapHi = bar.c).
      const sMid =
        sClose.lte(sa) || sClose.gte(sb)
          ? overlapLo.sqrt().plus(overlapHi.sqrt()).div(TWO)
          : sClose;
      barLvr = lUser.mul(sMid).mul(sigma).mul(sigma).div(FOUR.mul(daysYrDec)).mul(barDays).mul(inRangeFrac);
    } else {
      barLvr = ZERO;
    }
    const barMmr = barLvr.mul(mmrP);

    cumFee = cumFee.plus(barFee);
    cumLvr = cumLvr.plus(barLvr);
    cumMmr = cumMmr.plus(barMmr);
    sumInRange = sumInRange.plus(inRangeFrac);

    const val = clmmValueAndIl(lUser, s0, sClose, sa, sb);
    const equity = val.vLp.plus(cumFee);
    const periodRet = prevEquity.gt(ZERO) ? equity.minus(prevEquity).div(prevEquity) : ZERO;
    prevEquity = equity;
    periodReturns.push(periodRet);

    equityCurve.push({
      timestampSec: bar.ts,
      closePrice: bar.c,
      inRangeFraction: inRangeFrac,
      barFeeUsd: barFee,
      barLvrUsd: barLvr,
      barMmrArbUsd: barMmr,
      cumFeeUsd: cumFee,
      cumLvrUsd: cumLvr,
      cumMmrArbUsd: cumMmr,
      vLpUsd: val.vLp,
      vHodlUsd: val.vHodl,
      ilUsd: val.ilUsd,
      equityUsd: equity,
      netPnlVsHodlUsd: cumFee.plus(val.ilUsd),
      netPnlVsLvrUsd: cumFee.minus(cumLvr),
      periodReturn: periodRet,
    });
  }

  const last = equityCurve[equityCurve.length - 1]!;
  const elapsedDays = barDays.mul(sorted.length);
  const timeInRangeFrac = sumInRange.div(sorted.length);
  const annFactor =
    deposit.gt(ZERO) && elapsedDays.gt(ZERO)
      ? daysYrDec.div(elapsedDays).div(deposit).mul(HUNDRED)
      : ZERO;

  return {
    barCount: sorted.length,
    elapsedDays,
    entryPrice: entryP,
    exitPrice: last.closePrice,
    userLiquidityHuman: lUser,
    userShareDiluted: share,
    timeInRangeFrac,
    cumFeeUsd: cumFee,
    cumLvrUsd: cumLvr,
    cumMmrArbUsd: cumMmr,
    mmrPTrade400ms: mmrP,
    finalVLpUsd: last.vLpUsd,
    finalVHodlUsd: last.vHodlUsd,
    finalIlUsd: last.ilUsd,
    finalEquityUsd: last.equityUsd,
    netPnlVsHodlUsd: last.netPnlVsHodlUsd,
    netPnlVsLvrUsd: last.netPnlVsLvrUsd,
    feeAprPct: cumFee.mul(annFactor),
    lvrAprPct: cumLvr.mul(annFactor),
    netAprPct: last.netPnlVsLvrUsd.mul(annFactor),
    netVsHodlAprPct: last.netPnlVsHodlUsd.mul(annFactor),
    periodReturns,
    equityCurve,
    disclosures,
  };
}

export interface RealizedVolResult {
  /** Annualized Close-to-Close sample volatility (decimal, e.g. 0.18 = 18%), or null if < 3 valid bars. */
  closeToClose: Dec | null;
  /** Annualized Parkinson high-low volatility, or null if < 2 valid bars. */
  parkinson: Dec | null;
  /** Annualized Rogers-Satchell drift-independent volatility, or null if < 2 valid bars. */
  rogersSatchell: Dec | null;
  validBars: number;
  rejectedBars: number;
  periodsPerYear: number;
}

/**
 * Guarded realized volatility estimators (Close-to-Close, Parkinson, Rogers-Satchell).
 * Strictly enforces N >= 2, O/H/L/C > 0, and High >= Low before ln() so NaN can never occur (BR-11, G01).
 */
export function realizedVolEstimators(
  candles: readonly OhlcvCandle[],
  periodsPerYear = 8760
): RealizedVolResult {
  const ann = toDec(periodsPerYear, "periodsPerYear");
  assertPositive(ann, "periodsPerYear");

  const valid: Array<{ ts: number; o: Dec; h: Dec; l: Dec; c: Dec }> = [];
  let rejectedBars = 0;

  for (const row of candles) {
    try {
      const ts = row[0];
      const o = toDec(row[1], "open");
      const h = toDec(row[2], "high");
      const l = toDec(row[3], "low");
      const c = toDec(row[4], "close");
      if (!Number.isFinite(ts) || o.lte(ZERO) || h.lte(ZERO) || l.lte(ZERO) || c.lte(ZERO) || h.lt(l)) {
        rejectedBars++;
        continue;
      }
      valid.push({ ts, o, h, l, c });
    } catch {
      rejectedBars++;
    }
  }

  valid.sort((a, b) => a.ts - b.ts);
  const n = valid.length;
  if (n < 2) {
    return {
      closeToClose: null,
      parkinson: null,
      rogersSatchell: null,
      validBars: n,
      rejectedBars,
      periodsPerYear,
    };
  }

  // Close-to-Close (requires >= 2 log returns, i.e. n >= 3 bars, for unbiased n-1 variance)
  let closeToClose: Dec | null = null;
  if (n >= 3) {
    const logRets: Dec[] = [];
    let mean = ZERO;
    for (let i = 1; i < n; i++) {
      const r = valid[i]!.c.div(valid[i - 1]!.c).ln();
      logRets.push(r);
      mean = mean.plus(r);
    }
    const m = new D(logRets.length);
    mean = mean.div(m);
    let sqSum = ZERO;
    for (const r of logRets) {
      const diff = r.minus(mean);
      sqSum = sqSum.plus(diff.mul(diff));
    }
    const sampleVar = sqSum.div(m.minus(ONE));
    closeToClose = sampleVar.mul(ann).sqrt();
  }

  // Parkinson high-low variance
  let pkSum = ZERO;
  // Rogers-Satchell variance
  let rsSum = ZERO;
  for (const bar of valid) {
    const lnHL = bar.h.div(bar.l).ln();
    pkSum = pkSum.plus(lnHL.mul(lnHL));

    const lnHC = bar.h.div(bar.c).ln();
    const lnHO = bar.h.div(bar.o).ln();
    const lnLC = bar.l.div(bar.c).ln();
    const lnLO = bar.l.div(bar.o).ln();
    rsSum = rsSum.plus(lnHC.mul(lnHO).plus(lnLC.mul(lnLO)));
  }

  const nDec = new D(n);
  const pkVar = pkSum.div(FOUR.mul(nDec).mul(LN_2));
  const parkinson = pkVar.mul(ann).sqrt();

  const rsVarRaw = rsSum.div(nDec);
  const rsVar = rsVarRaw.lt(ZERO) ? ZERO : rsVarRaw;
  const rogersSatchell = rsVar.mul(ann).sqrt();

  return {
    closeToClose,
    parkinson,
    rogersSatchell,
    validBars: n,
    rejectedBars,
    periodsPerYear,
  };
}
