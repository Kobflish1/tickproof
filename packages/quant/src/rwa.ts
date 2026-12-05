import {
  BPS_SCALE,
  D,
  type Dec,
  HUNDRED,
  type NumericInput,
  ONE,
  TEN,
  ZERO,
  assertNonNegativeSafeInt,
  assertPositive,
  floorDec,
  toBigIntStrict,
  toDec,
} from "./decimal.js";
import type { OhlcvCandle } from "./lvr.js";

/** Exact NYSE regular-session weekend closure: Friday 16:00 ET -> Monday 09:30 ET (8 + 24 + 24 + 9.5 = 65.5h) (BR-11). */
export const NYSE_WEEKEND_CLOSURE_HOURS = 65.5;

// High-precision standard normal quantiles & Expected Shortfall multipliers phi(z)/(1-alpha)
const Z_95 = new D("1.6448536269514722");
const Z_99 = new D("2.3263478740408408");
const ES_MULT_95 = new D("2.062712807897194"); // phi(z_0.95) / 0.05
const ES_MULT_99 = new D("2.6652142203458056"); // phi(z_0.99) / 0.01

/**
 * Resolve active Token-2022 ScaledUiAmountConfig (TLV type 25, 56B) multiplier at nowTs (BR-10).
 * Aligns with SPL Token-2022 `i64` spec (`unix_timestamp >= new_multiplier_effective_timestamp`).
 * Note: On-chain TLV retains only the 2 most recent multipliers (multiplier, new_multiplier).
 */
export function activeScaledUiMultiplier(
  multiplier: NumericInput,
  newMultiplier: NumericInput,
  effectiveTs: number,
  nowTs: number
): Dec {
  const mOld = toDec(multiplier, "multiplier");
  const mNew = toDec(newMultiplier, "newMultiplier");
  assertPositive(mOld, "multiplier");
  if (!Number.isFinite(effectiveTs) || !Number.isFinite(nowTs)) {
    throw new RangeError("effectiveTs and nowTs must be finite timestamps");
  }
  if (nowTs >= effectiveTs && mNew.gt(ZERO)) {
    return mNew;
  }
  return mOld;
}

/**
 * Generalized two-sided Token-2022 ScaledUiAmount UI price (BR-10):
 *   P_{0 in 1, ui} = P_{0 in 1, raw} * (m1 / m0)
 * Preserves exact USD invariance: raw_amt * P_raw == (raw_amt * m0) * (P_raw / m0).
 */
export function scaledUiPrice(
  rawPrice0In1: NumericInput,
  m0: NumericInput,
  m1: NumericInput = ONE
): Dec {
  const pRaw = toDec(rawPrice0In1, "rawPrice0In1");
  const mult0 = toDec(m0, "m0");
  const mult1 = toDec(m1, "m1");
  assertPositive(pRaw, "rawPrice0In1");
  assertPositive(mult0, "m0");
  assertPositive(mult1, "m1");
  return pRaw.mul(mult1).div(mult0);
}

/**
 * Phantom dividend/split premium in bps embedded in naive raw pool price (CP-02):
 * For m1 = 1: (m0 - 1) * 10,000. Generalized two-sided: (m0 / m1 - 1) * 10,000.
 */
export function scaledPhantomPremiumBps(
  m0: NumericInput,
  m1: NumericInput = ONE
): Dec {
  const mult0 = toDec(m0, "m0");
  const mult1 = toDec(m1, "m1");
  assertPositive(mult0, "m0");
  assertPositive(mult1, "m1");
  return mult0.div(mult1).minus(ONE).mul(BPS_SCALE);
}

/**
 * Exact SPL Token-2022 ScaledUiAmount UI balance using ROUND_FLOOR truncation (CP-08).
 * Never feed an already-scaled RPC uiAmount into this function — pass raw u64 amount @64!
 */
export function token2022UiAmountFloor(
  rawAmountU64: bigint | string,
  decimals: number,
  activeMultiplier: NumericInput
): Dec {
  const raw = toBigIntStrict(rawAmountU64, "rawAmountU64");
  if (raw < 0n) {
    throw new RangeError("rawAmountU64 must be non-negative");
  }
  assertNonNegativeSafeInt(decimals, "decimals");
  const mult = toDec(activeMultiplier, "activeMultiplier");
  assertPositive(mult, "activeMultiplier");
  const scale = TEN.pow(decimals);
  const scaledAtomic = floorDec(new D(raw.toString()).mul(mult));
  return scaledAtomic.div(scale);
}

export interface VaultUsdInvarianceResult {
  rawHumanAmount: Dec;
  uiHumanExact: Dec;
  uiHumanFloored: Dec;
  rawPrice: Dec;
  uiPrice: Dec;
  usdFromRaw: Dec;
  usdFromUiExact: Dec;
  usdFromUiFloored: Dec;
  /** Exact absolute difference |raw * P_raw - (raw * m0) * (P_raw / m0)| (should be ~0). */
  invariantDiffExact: Dec;
  /** Error induced if someone erroneously multiplies scaled uiAmount by raw pool price P_raw. */
  doubleCountErrUsd: Dec;
}

/**
 * Prove exact raw-vs-UI vault USD invariance and quantify the double-counting error (BR-10, CP-06).
 */
export function vaultUsdInvarianceCheck(
  rawAmountU64: bigint | string,
  decimals: number,
  rawPrice0In1: NumericInput,
  activeMultiplier: NumericInput
): VaultUsdInvarianceResult {
  const raw = toBigIntStrict(rawAmountU64, "rawAmountU64");
  if (raw < 0n) {
    throw new RangeError("rawAmountU64 must be non-negative");
  }
  assertNonNegativeSafeInt(decimals, "decimals");
  const pRaw = toDec(rawPrice0In1, "rawPrice0In1");
  const m0 = toDec(activeMultiplier, "activeMultiplier");
  assertPositive(pRaw, "rawPrice0In1");
  assertPositive(m0, "activeMultiplier");

  const scale = TEN.pow(decimals);
  const rawHumanAmount = new D(raw.toString()).div(scale);
  const uiHumanExact = rawHumanAmount.mul(m0);
  const uiHumanFloored = token2022UiAmountFloor(raw, decimals, m0);
  const uiPrice = pRaw.div(m0);

  const usdFromRaw = rawHumanAmount.mul(pRaw);
  const usdFromUiExact = uiHumanExact.mul(uiPrice);
  const usdFromUiFloored = uiHumanFloored.mul(uiPrice);
  const invariantDiffExact = usdFromRaw.minus(usdFromUiExact).abs();
  const doubleCountErrUsd = uiHumanExact.mul(pRaw).minus(usdFromRaw);

  return {
    rawHumanAmount,
    uiHumanExact,
    uiHumanFloored,
    rawPrice: pRaw,
    uiPrice,
    usdFromRaw,
    usdFromUiExact,
    usdFromUiFloored,
    invariantDiffExact,
    doubleCountErrUsd,
  };
}

export interface XstockBasisParams {
  poolRawPriceUsd: NumericInput;
  refSpotUsd: NumericInput;
  m0: NumericInput;
  m1?: NumericInput;
  roundTripFeeBps?: NumericInput;
}

export interface XstockBasisResult {
  poolRawPriceUsd: Dec;
  poolUiPriceUsd: Dec;
  refSpotUsd: Dec;
  naiveBasisBps: Dec;
  trueBasisBps: Dec;
  phantomDividendBps: Dec;
  rawToUiAdjustmentBps: Dec;
  roundTripFeeBps: Dec | null;
  exceedsRoundTripFee: boolean | null;
  disclosure: string;
}

/** Decompose tokenized equity (xStocks) DEX basis into true arb basis vs phantom dividend drift (BR-10, CP-02). */
export function computeXstockBasis(params: XstockBasisParams): XstockBasisResult {
  const pRaw = toDec(params.poolRawPriceUsd, "poolRawPriceUsd");
  const spot = toDec(params.refSpotUsd, "refSpotUsd");
  const m0 = toDec(params.m0, "m0");
  const m1 = toDec(params.m1 ?? ONE, "m1");
  assertPositive(pRaw, "poolRawPriceUsd");
  assertPositive(spot, "refSpotUsd");
  assertPositive(m0, "m0");
  assertPositive(m1, "m1");

  const poolUiPriceUsd = scaledUiPrice(pRaw, m0, m1);
  const naiveBasisBps = pRaw.minus(spot).div(spot).mul(BPS_SCALE);
  const trueBasisBps = poolUiPriceUsd.minus(spot).div(spot).mul(BPS_SCALE);
  const phantomDividendBps = scaledPhantomPremiumBps(m0, m1);
  const rawToUiAdjustmentBps = m1.div(m0).minus(ONE).mul(BPS_SCALE);

  const rtFee =
    params.roundTripFeeBps !== undefined
      ? toDec(params.roundTripFeeBps, "roundTripFeeBps")
      : null;
  const exceedsRoundTripFee = rtFee !== null ? trueBasisBps.abs().gt(rtFee) : null;

  return {
    poolRawPriceUsd: pRaw,
    poolUiPriceUsd,
    refSpotUsd: spot,
    naiveBasisBps,
    trueBasisBps,
    phantomDividendBps,
    rawToUiAdjustmentBps,
    roundTripFeeBps: rtFee,
    exceedsRoundTripFee,
    disclosure:
      "On-chain Token-2022 ScaledUiAmountConfig (TLV type 25) stores only the 2 most recent multipliers (multiplier, new_multiplier).",
  };
}

export interface WeekendGapRiskResult {
  closureHours: number;
  scalingFactorSqrt: Dec;
  sampleSizeWeekends: number;
  sampleSizeDailyReturns: number;
  sigmaDaily: Dec | null;
  sigmaWeekend65_5h: Dec | null;
  /** Positive loss magnitude percentages (e.g. 3.45 means 3.45% gap move). */
  parametricVar95Pct: Dec | null;
  parametricCvar95Pct: Dec | null;
  parametricVar99Pct: Dec | null;
  parametricCvar99Pct: Dec | null;
  /** Empirical two-sided |weekend gap| quantiles & tail means (%). */
  empiricalAbsVar95Pct: Dec | null;
  empiricalAbsCvar95Pct: Dec | null;
  empiricalAbsVar99Pct: Dec | null;
  empiricalAbsCvar99Pct: Dec | null;
  /** Empirical signed downside loss = max(0, -gap) quantiles & tail means (%). */
  empiricalDownsideVar95Pct: Dec | null;
  empiricalDownsideCvar95Pct: Dec | null;
  empiricalDownsideVar99Pct: Dec | null;
  empiricalDownsideCvar99Pct: Dec | null;
  maxObservedAbsGapPct: Dec | null;
  lowSampleWarning: boolean;
  warning: string | null;
}

/**
 * Discrete order-statistic empirical VaR and tail-average CVaR (Expected Shortfall).
 * Computes the unweighted mean of sorted observations at indices `ceil(alpha * n) - 1 .. n - 1`
 * rather than continuous Acerbi-Tasche fractional tail-mass weighting.
 */
function empiricalVarCvar(sortedAsc: readonly Dec[], alpha: number): { varVal: Dec; cvarVal: Dec } {
  const n = sortedAsc.length;
  // Upper-tail VaR index at confidence alpha (e.g. 0.95 -> ceil(0.95 * n) - 1)
  const idx = Math.min(n - 1, Math.max(0, Math.ceil(alpha * n) - 1));
  const varVal = sortedAsc[idx]!;
  // Tail expected shortfall: average of observations >= varVal (using index slice idx..n-1)
  let tailSum = ZERO;
  const tailCount = n - idx;
  for (let i = idx; i < n; i++) {
    tailSum = tailSum.plus(sortedAsc[i]!);
  }
  return { varVal, cvarVal: tailSum.div(tailCount) };
}

/**
 * Compute NYSE 65.5h weekend closure Gap-VaR and CVaR (Expected Shortfall) at 95% and 99%
 * from daily OHLCV bars (recommended limit=180..365, NOT 168h hourly) (BR-11).
 */
export function nyseWeekendGapRisk(
  dailyCandles: readonly OhlcvCandle[],
  options?: { closureHours?: number }
): WeekendGapRiskResult {
  const closureHours = options?.closureHours ?? NYSE_WEEKEND_CLOSURE_HOURS;
  if (!Number.isFinite(closureHours) || closureHours <= 0) {
    throw new RangeError("closureHours must be positive");
  }
  const scalingFactorSqrt = new D(closureHours).div(24).sqrt();

  const valid = dailyCandles
    .map((c) => ({
      ts: c[0],
      o: toDec(c[1], "open"),
      c: toDec(c[4], "close"),
    }))
    .filter((b) => Number.isFinite(b.ts) && b.o.gt(ZERO) && b.c.gt(ZERO))
    .sort((a, b) => a.ts - b.ts);

  // Daily close-to-close log returns
  const dailyLogRets: Dec[] = [];
  for (let i = 1; i < valid.length; i++) {
    dailyLogRets.push(valid[i]!.c.div(valid[i - 1]!.c).ln());
  }

  // Empirical Friday -> Monday cumulative weekend returns (Fri UTC day 5 -> next Mon UTC day 1, <= 4 days apart)
  const weekendAbsGapsPct: Dec[] = [];
  const weekendDownsideLossesPct: Dec[] = [];
  for (let i = 0; i < valid.length; i++) {
    const fri = valid[i]!;
    const dayFri = new Date(fri.ts * 1000).getUTCDay();
    if (dayFri !== 5) continue;
    // Find nearest following Monday candle (within 2.5 to 4.5 days)
    for (let j = i + 1; j < valid.length; j++) {
      const cand = valid[j]!;
      const dtDays = (cand.ts - fri.ts) / 86_400;
      if (dtDays > 4.5) break;
      const dayCand = new Date(cand.ts * 1000).getUTCDay();
      if (dayCand === 1 && dtDays >= 2.0) {
        const ret = cand.c.minus(fri.c).div(fri.c).mul(HUNDRED);
        weekendAbsGapsPct.push(ret.abs());
        weekendDownsideLossesPct.push(ret.lt(ZERO) ? ret.neg() : ZERO);
        break;
      }
    }
  }

  let sigmaDaily: Dec | null = null;
  let sigmaWeekend: Dec | null = null;
  let parametricVar95Pct: Dec | null = null;
  let parametricCvar95Pct: Dec | null = null;
  let parametricVar99Pct: Dec | null = null;
  let parametricCvar99Pct: Dec | null = null;

  if (dailyLogRets.length >= 2) {
    let sum = ZERO;
    for (const r of dailyLogRets) sum = sum.plus(r);
    const mean = sum.div(dailyLogRets.length);
    let sq = ZERO;
    for (const r of dailyLogRets) {
      const d = r.minus(mean);
      sq = sq.plus(d.mul(d));
    }
    sigmaDaily = sq.div(dailyLogRets.length - 1).sqrt();
    sigmaWeekend = sigmaDaily.mul(scalingFactorSqrt);
    parametricVar95Pct = sigmaWeekend.mul(Z_95).mul(HUNDRED);
    parametricCvar95Pct = sigmaWeekend.mul(ES_MULT_95).mul(HUNDRED);
    parametricVar99Pct = sigmaWeekend.mul(Z_99).mul(HUNDRED);
    parametricCvar99Pct = sigmaWeekend.mul(ES_MULT_99).mul(HUNDRED);
  }

  let empiricalAbsVar95Pct: Dec | null = null;
  let empiricalAbsCvar95Pct: Dec | null = null;
  let empiricalAbsVar99Pct: Dec | null = null;
  let empiricalAbsCvar99Pct: Dec | null = null;
  let empiricalDownsideVar95Pct: Dec | null = null;
  let empiricalDownsideCvar95Pct: Dec | null = null;
  let empiricalDownsideVar99Pct: Dec | null = null;
  let empiricalDownsideCvar99Pct: Dec | null = null;
  let maxObservedAbsGapPct: Dec | null = null;

  if (weekendAbsGapsPct.length >= 1) {
    const absSorted = [...weekendAbsGapsPct].sort((a, b) => a.comparedTo(b));
    const dnSorted = [...weekendDownsideLossesPct].sort((a, b) => a.comparedTo(b));
    const a95 = empiricalVarCvar(absSorted, 0.95);
    const a99 = empiricalVarCvar(absSorted, 0.99);
    const d95 = empiricalVarCvar(dnSorted, 0.95);
    const d99 = empiricalVarCvar(dnSorted, 0.99);
    empiricalAbsVar95Pct = a95.varVal;
    empiricalAbsCvar95Pct = a95.cvarVal;
    empiricalAbsVar99Pct = a99.varVal;
    empiricalAbsCvar99Pct = a99.cvarVal;
    empiricalDownsideVar95Pct = d95.varVal;
    empiricalDownsideCvar95Pct = d95.cvarVal;
    empiricalDownsideVar99Pct = d99.varVal;
    empiricalDownsideCvar99Pct = d99.cvarVal;
    maxObservedAbsGapPct = absSorted[absSorted.length - 1]!;
  }

  const nWk = weekendAbsGapsPct.length;
  const lowSampleWarning = nWk < 12;
  let warning: string | null = null;
  if (nWk === 0) {
    warning = "Zero full Friday->Monday weekends in series; supply daily OHLCV (limit=180..365).";
  } else if (nWk < 12) {
    warning = `Small empirical weekend sample (N=${nWk}); 99% quantile equals worst observed gap. Supplement with parametric 65.5h CVaR.`;
  }

  return {
    closureHours,
    scalingFactorSqrt,
    sampleSizeWeekends: nWk,
    sampleSizeDailyReturns: dailyLogRets.length,
    sigmaDaily,
    sigmaWeekend65_5h: sigmaWeekend,
    parametricVar95Pct,
    parametricCvar95Pct,
    parametricVar99Pct,
    parametricCvar99Pct,
    empiricalAbsVar95Pct,
    empiricalAbsCvar95Pct,
    empiricalAbsVar99Pct,
    empiricalAbsCvar99Pct,
    empiricalDownsideVar95Pct,
    empiricalDownsideCvar95Pct,
    empiricalDownsideVar99Pct,
    empiricalDownsideCvar99Pct,
    maxObservedAbsGapPct,
    lowSampleWarning,
    warning,
  };
}

export type NyseSessionState = "OPEN" | "PRE_MARKET" | "AFTER_HOURS" | "WEEKEND_CLOSED";

export interface NyseSessionStatus {
  status: NyseSessionState;
  nextOpenUtc: string;
  closureHours: number;
  etLocalIso: string;
  isDst: boolean;
}

/** Deterministic US Eastern DST check (post-2007 rule: 2nd Sunday Mar 07:00 UTC -> 1st Sunday Nov 06:00 UTC). */
function isUsEasternDst(utcMs: number): boolean {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const mar1 = Date.UTC(year, 2, 1, 0, 0, 0);
  const mar1Day = new Date(mar1).getUTCDay();
  const secondSunMarDate = 1 + ((7 - mar1Day) % 7) + 7;
  const dstStartUtc = Date.UTC(year, 2, secondSunMarDate, 7, 0, 0); // 02:00 EST = 07:00 UTC

  const nov1 = Date.UTC(year, 10, 1, 0, 0, 0);
  const nov1Day = new Date(nov1).getUTCDay();
  const firstSunNovDate = 1 + ((7 - nov1Day) % 7);
  const dstEndUtc = Date.UTC(year, 10, firstSunNovDate, 6, 0, 0); // 02:00 EDT = 06:00 UTC

  return utcMs >= dstStartUtc && utcMs < dstEndUtc;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** Convert an ET wall-clock date + 09:30 to exact UTC ISO string. */
function etOpenToUtcIso(year: number, monthIdx: number, day: number): string {
  // Check offset at noon UTC on that date (09:30 ET is never inside the 02:00 DST transition)
  const probe = Date.UTC(year, monthIdx, day, 14, 0, 0);
  const offsetHours = isUsEasternDst(probe) ? 4 : 5;
  const openUtc = Date.UTC(year, monthIdx, day, 9 + offsetHours, 30, 0);
  return new Date(openUtc).toISOString().replace(".000Z", "Z");
}

/**
 * Deterministic NYSE session classifier (no host locale/ICU dependency).
 * Does not require wall-clock Date.now() — caller passes explicit utcDate.
 */
export function getNyseSessionStatus(utcDate: Date | string | number): NyseSessionStatus {
  const d = utcDate instanceof Date ? utcDate : new Date(utcDate);
  const utcMs = d.getTime();
  if (!Number.isFinite(utcMs)) {
    throw new RangeError("Invalid utcDate supplied to getNyseSessionStatus");
  }
  const isDst = isUsEasternDst(utcMs);
  const offsetHours = isDst ? 4 : 5;
  const etMs = utcMs - offsetHours * 3_600_000;
  const et = new Date(etMs);

  const y = et.getUTCFullYear();
  const m = et.getUTCMonth();
  const day = et.getUTCDate();
  const dow = et.getUTCDay(); // 0=Sun..6=Sat
  const hh = et.getUTCHours();
  const mm = et.getUTCMinutes();
  const ss = et.getUTCSeconds();
  const mins = hh * 60 + mm;

  const tzLabel = isDst ? "-04:00" : "-05:00";
  const etLocalIso = `${y}-${pad2(m + 1)}-${pad2(day)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}${tzLabel}`;

  const addEtDays = (delta: number): [number, number, number] => {
    const shifted = new Date(Date.UTC(y, m, day + delta));
    return [shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()];
  };

  if (dow === 6) {
    // Saturday -> Monday 09:30 ET
    const [ny, nm, nd] = addEtDays(2);
    return {
      status: "WEEKEND_CLOSED",
      nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
      closureHours: NYSE_WEEKEND_CLOSURE_HOURS,
      etLocalIso,
      isDst,
    };
  }
  if (dow === 0) {
    // Sunday -> Monday 09:30 ET
    const [ny, nm, nd] = addEtDays(1);
    return {
      status: "WEEKEND_CLOSED",
      nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
      closureHours: NYSE_WEEKEND_CLOSURE_HOURS,
      etLocalIso,
      isDst,
    };
  }

  // Monday - Friday
  if (mins >= 570 && mins < 960) {
    // 09:30 - 16:00 ET
    const nextDelta = dow === 5 ? 3 : 1;
    const [ny, nm, nd] = addEtDays(nextDelta);
    return {
      status: "OPEN",
      nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
      closureHours: 0,
      etLocalIso,
      isDst,
    };
  }
  if (mins >= 240 && mins < 570) {
    // 04:00 - 09:30 ET
    return {
      status: "PRE_MARKET",
      nextOpenUtc: etOpenToUtcIso(y, m, day),
      closureHours: dow === 1 ? NYSE_WEEKEND_CLOSURE_HOURS : 17.5,
      etLocalIso,
      isDst,
    };
  }
  if (mins >= 960 && mins < 1200) {
    // 16:00 - 20:00 ET
    const nextDelta = dow === 5 ? 3 : 1;
    const [ny, nm, nd] = addEtDays(nextDelta);
    return {
      status: "AFTER_HOURS",
      nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
      closureHours: dow === 5 ? NYSE_WEEKEND_CLOSURE_HOURS : 17.5,
      etLocalIso,
      isDst,
    };
  }
  // Overnight (20:00 - 04:00 ET)
  if (dow === 5 && mins >= 1200) {
    const [ny, nm, nd] = addEtDays(3);
    return {
      status: "WEEKEND_CLOSED",
      nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
      closureHours: NYSE_WEEKEND_CLOSURE_HOURS,
      etLocalIso,
      isDst,
    };
  }
  if (dow === 1 && mins < 240) {
    return {
      status: "WEEKEND_CLOSED",
      nextOpenUtc: etOpenToUtcIso(y, m, day),
      closureHours: NYSE_WEEKEND_CLOSURE_HOURS,
      etLocalIso,
      isDst,
    };
  }
  const [ny, nm, nd] = mins < 240 ? [y, m, day] : addEtDays(1);
  return {
    status: "AFTER_HOURS",
    nextOpenUtc: etOpenToUtcIso(ny, nm, nd),
    closureHours: 17.5,
    etLocalIso,
    isDst,
  };
}
