import {
  BPS_SCALE,
  D,
  type Dec,
  FOUR,
  HUNDRED,
  type NumericInput,
  ONE,
  Q64,
  TEN,
  TWO,
  ZERO,
  assertNonNegative,
  assertNonNegativeSafeInt,
  assertPositive,
  sqrt10,
  toBigIntStrict,
  toDec,
} from "./decimal.js";

export const CANONICAL_WSOL_MINT = "So11111111111111111111111111111111111111112";
export const CANONICAL_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const CANONICAL_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const CANONICAL_PYUSD_MINT = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
export const CANONICAL_USDS_MINT = "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA";

const STABLE_QUOTE_PRIORITY = new Map<string, number>([
  [CANONICAL_USDC_MINT, 100],
  [CANONICAL_USDT_MINT, 95],
  [CANONICAL_PYUSD_MINT, 90],
  [CANONICAL_USDS_MINT, 85],
  [CANONICAL_WSOL_MINT, 50],
]);

export const MIN_CLMM_TICK = -443_636;
export const MAX_CLMM_TICK = 443_636;

export interface PoolOrientation {
  inverted: boolean;
  baseMint: string;
  quoteMint: string;
  baseSide: 0 | 1;
  quoteSide: 0 | 1;
}

/**
 * Dynamically resolve base/quote orientation against canonical Solana quote mints (BR-08).
 * Never hardcode mint0 as base: e.g. on MONERO/SOL, mint0=WSOL and mint1=MONERO -> inverted=true.
 */
export function resolvePoolOrientation(
  mint0: string,
  mint1: string,
  customQuoteMints?: ReadonlySet<string>
): PoolOrientation {
  const rank = (mint: string): number => {
    const builtIn = STABLE_QUOTE_PRIORITY.get(mint);
    if (builtIn !== undefined) return builtIn;
    if (customQuoteMints?.has(mint)) return 40;
    return 0;
  };
  const r0 = rank(mint0);
  const r1 = rank(mint1);
  if (r0 > r1) {
    return {
      inverted: true,
      baseMint: mint1,
      quoteMint: mint0,
      baseSide: 1,
      quoteSide: 0,
    };
  }
  return {
    inverted: false,
    baseMint: mint0,
    quoteMint: mint1,
    baseSide: 0,
    quoteSide: 1,
  };
}

/** Convert Q64.64 sqrtPriceX64 integer (strict string|bigint) to raw sqrt(atomic1/atomic0). */
export function sqrtPriceX64ToRawRatio(sqrtPriceX64: bigint | string): Dec {
  const raw = toBigIntStrict(sqrtPriceX64, "sqrtPriceX64");
  if (raw <= 0n) {
    throw new RangeError("sqrtPriceX64 must be strictly positive");
  }
  return new D(raw.toString()).div(Q64);
}

/**
 * Decode Q64.64 sqrtPriceX64 into human price (mint1 per raw mint0, or inverted mint0 per raw mint1).
 * Accepts strictly bigint | string to prevent IEEE-754 float64 >53-bit truncation (BR-07, BR-08).
 */
export function sqrtPriceX64ToHumanPrice(
  sqrtPriceX64: bigint | string,
  d0: number,
  d1: number,
  options?: { invert?: boolean }
): Dec {
  assertNonNegativeSafeInt(d0, "d0");
  assertNonNegativeSafeInt(d1, "d1");
  const ratio = sqrtPriceX64ToRawRatio(sqrtPriceX64);
  const p0In1 = ratio.mul(ratio).mul(TEN.pow(d0 - d1));
  if (options?.invert) {
    assertPositive(p0In1, "p0In1");
    return ONE.div(p0In1);
  }
  return p0In1;
}

/**
 * Exact raw-to-human CLMM liquidity scale factor: 10^((d0 + d1) / 2).
 * Uses exact 50-digit sqrt(10) whenever d0 + d1 is odd (e.g. SOL/USDC 9+6=15) (BR-08).
 */
export function liquidityScaleFactor(d0: number, d1: number): Dec {
  assertNonNegativeSafeInt(d0, "d0");
  assertNonNegativeSafeInt(d1, "d1");
  const sum = d0 + d1;
  const half = Math.floor(sum / 2);
  const rem = sum % 2;
  const base = TEN.pow(half);
  return rem === 1 ? base.mul(sqrt10()) : base;
}

/**
 * Convert raw on-chain u128 active liquidity into human-unit liquidity (BR-08, CP-06).
 * L_pool_human = L_pool_raw / 10^((d0 + d1) / 2).
 */
export function poolLiquidityRawToHuman(
  rawL: bigint | string,
  d0: number,
  d1: number
): Dec {
  const bigL = toBigIntStrict(rawL, "rawL");
  if (bigL < 0n) {
    throw new RangeError("rawL must be non-negative");
  }
  return new D(bigL.toString()).div(liquidityScaleFactor(d0, d1));
}

/** Inverse conversion: human-unit CLMM liquidity to raw atomic-unit liquidity. */
export function poolLiquidityHumanToRaw(
  humanL: NumericInput,
  d0: number,
  d1: number
): Dec {
  const l = toDec(humanL, "humanL");
  assertNonNegative(l, "humanL");
  return l.mul(liquidityScaleFactor(d0, d1));
}

/**
 * Compute human-unit CLMM liquidity L funded by quote deposit v0 at sqrt-price s0
 * over range [sa, sb] where sa = sqrt(Pa), sb = sqrt(Pb).
 */
export function clmmLiquidityFromUsd(
  v0: NumericInput,
  s0: NumericInput,
  sa: NumericInput,
  sb: NumericInput
): Dec {
  const v = toDec(v0, "v0");
  const s = toDec(s0, "s0");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");
  assertNonNegative(v, "v0");
  assertPositive(s, "s0");
  assertPositive(a, "sa");
  if (b.lte(a)) {
    throw new RangeError("Invalid CLMM range: require sb > sa");
  }
  if (v.eq(ZERO)) {
    return ZERO;
  }
  if (s.lte(a)) {
    return v.mul(a).mul(b).div(s.mul(s).mul(b.minus(a)));
  }
  if (s.gte(b)) {
    return v.div(b.minus(a));
  }
  const denom = TWO.mul(s).mul(b).minus(s.mul(s)).minus(a.mul(b));
  return v.mul(b).div(denom);
}

/**
 * Capital efficiency multiplier k = (2 * L * s0) / V0 relative to full-range CPMM.
 * Returns 0 when spot is outside (sa, sb).
 */
export function clmmCapitalEfficiency(
  s0: NumericInput,
  sa: NumericInput,
  sb: NumericInput
): Dec {
  const s = toDec(s0, "s0");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");
  assertPositive(s, "s0");
  assertPositive(a, "sa");
  if (b.lte(a)) {
    throw new RangeError("Invalid CLMM range: require sb > sa");
  }
  if (s.lte(a) || s.gte(b)) {
    return ZERO;
  }
  const denom = TWO.mul(s).minus(s.mul(s).div(b)).minus(a);
  return TWO.mul(s).div(denom);
}

export interface ClmmReserves {
  baseX: Dec;
  quoteY: Dec;
}

/** Exact (baseX, quoteY) token reserves for liquidity L at sqrt-price s in range [sa, sb]. */
export function clmmReserves(
  liq: NumericInput,
  s: NumericInput,
  sa: NumericInput,
  sb: NumericInput
): ClmmReserves {
  const l = toDec(liq, "liq");
  const sc = toDec(s, "s");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");
  assertNonNegative(l, "liq");
  assertNonNegative(sc, "s");
  assertPositive(a, "sa");
  if (b.lte(a)) {
    throw new RangeError("Invalid CLMM range: require sb > sa");
  }
  if (sc.lte(a)) {
    return { baseX: l.mul(b.minus(a)).div(a.mul(b)), quoteY: ZERO };
  }
  if (sc.gte(b)) {
    return { baseX: ZERO, quoteY: l.mul(b.minus(a)) };
  }
  return {
    baseX: l.mul(b.minus(sc)).div(sc.mul(b)),
    quoteY: l.mul(sc.minus(a)),
  };
}

export interface ClmmValueAndIlResult {
  v0: Dec;
  vLp: Dec;
  vHodl: Dec;
  ilUsd: Dec;
  /** Relative IL: (V_LP - V_HODL) / V_HODL, guarded 0 when V_HODL == 0. */
  ilRel: Dec;
  /** Percentage IL: ilRel * 100. */
  ilPct: Dec;
  /** Total return vs initial deposit: (V_LP - V0) / V0 * 100 (-100% on dead pool s1 == 0). */
  totalReturnPct: Dec;
  isDeadPool: boolean;
  initialReserves: ClmmReserves;
  finalReserves: ClmmReserves;
}

/**
 * Exact CLMM position value and Impermanent Loss moving from sqrt-price s0 to s1.
 * Guards V_HODL(0) == 0 -> ilUsd = 0, ilRel = 0 (zero NaN) and dead pool s1 == 0 -> -100% total return (BR-11, G01).
 */
export function clmmValueAndIl(
  liq: NumericInput,
  s0: NumericInput,
  s1: NumericInput,
  sa: NumericInput,
  sb: NumericInput
): ClmmValueAndIlResult {
  const l = toDec(liq, "liq");
  const sStart = toDec(s0, "s0");
  const sEnd = toDec(s1, "s1");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");

  const r0 = clmmReserves(l, sStart, a, b);
  const r1 = clmmReserves(l, sEnd, a, b);
  const p0 = sStart.mul(sStart);
  const p1 = sEnd.mul(sEnd);

  const v0 = r0.baseX.mul(p0).plus(r0.quoteY);
  const vLp = r1.baseX.mul(p1).plus(r1.quoteY);
  const vHodl = r0.baseX.mul(p1).plus(r0.quoteY);

  const isDeadPool = v0.gt(ZERO) && sEnd.eq(ZERO) && vLp.eq(ZERO);

  let ilUsd: Dec;
  let ilRel: Dec;
  if (vHodl.eq(ZERO)) {
    ilUsd = ZERO;
    ilRel = ZERO;
  } else {
    ilUsd = vLp.minus(vHodl);
    ilRel = ilUsd.div(vHodl);
  }

  let totalReturnPct: Dec;
  if (v0.eq(ZERO)) {
    totalReturnPct = ZERO;
  } else if (isDeadPool) {
    totalReturnPct = new D(-100);
  } else {
    totalReturnPct = vLp.minus(v0).div(v0).mul(HUNDRED);
  }

  return {
    v0,
    vLp,
    vHodl,
    ilUsd,
    ilRel,
    ilPct: ilRel.mul(HUNDRED),
    totalReturnPct,
    isDeadPool,
    initialReserves: r0,
    finalReserves: r1,
  };
}

export interface ClmmDeltaGamma {
  delta: Dec;
  gamma: Dec;
  inRange: boolean;
}

/**
 * Exact first and second price derivatives of CLMM position value V(P):
 * In-range: delta = dV/dP = x(s) = L * (1/s - 1/sb), gamma = d2V/dP2 = -L / (2 * s^3).
 */
export function clmmDeltaGamma(
  liq: NumericInput,
  s: NumericInput,
  sa: NumericInput,
  sb: NumericInput
): ClmmDeltaGamma {
  const l = toDec(liq, "liq");
  const sc = toDec(s, "s");
  const a = toDec(sa, "sa");
  const b = toDec(sb, "sb");
  assertNonNegative(l, "liq");
  assertPositive(sc, "s");
  assertPositive(a, "sa");
  if (b.lte(a)) {
    throw new RangeError("Invalid CLMM range: require sb > sa");
  }
  if (sc.lte(a)) {
    return { delta: l.mul(ONE.div(a).minus(ONE.div(b))), gamma: ZERO, inRange: false };
  }
  if (sc.gte(b)) {
    return { delta: ZERO, gamma: ZERO, inRange: false };
  }
  const delta = l.mul(ONE.div(sc).minus(ONE.div(b)));
  const gamma = l.neg().div(TWO.mul(sc).mul(sc).mul(sc));
  return { delta, gamma, inRange: true };
}

export interface ClmmSingleTickSwapParams {
  lRaw: bigint | string;
  /** Raw sqrt(atomic1 / atomic0) = sqrtPriceX64 / 2^64. */
  sqrtPriceRaw: NumericInput;
  amountInRaw: bigint | string;
  /** Gross trade fee rate as decimal (e.g. 0.001 for 10 bps). */
  feeRate: NumericInput;
  zeroForOne: boolean;
  vaultOutRaw: bigint | string;
}

export interface ClmmSingleTickSwapResult {
  amountOutRaw: Dec;
  curveOutRaw: Dec;
  sqrtPriceNextRaw: Dec;
  vaultExhausted: boolean;
  midPriceRaw: Dec;
  execPriceRaw: Dec;
  totalCostBps: Dec;
  feeBps: Dec;
  impactBps: Dec;
}

/**
 * Exact atomic-unit single-tick CLMM swap quote with vault cap (CP-07, BR-08).
 * Discloses constant active-L single-tick approximation when TickArray PDAs are not traversed.
 */
export function clmmSingleTickSwapRaw(
  params: ClmmSingleTickSwapParams
): ClmmSingleTickSwapResult {
  const lRawBig = toBigIntStrict(params.lRaw, "lRaw");
  const amtInBig = toBigIntStrict(params.amountInRaw, "amountInRaw");
  const vaultOutBig = toBigIntStrict(params.vaultOutRaw, "vaultOutRaw");
  if (lRawBig < 0n || amtInBig < 0n || vaultOutBig < 0n) {
    throw new RangeError("lRaw, amountInRaw, and vaultOutRaw must be non-negative");
  }
  const l = new D(lRawBig.toString());
  const amt = new D(amtInBig.toString());
  const vaultOut = new D(vaultOutBig.toString());
  const s = toDec(params.sqrtPriceRaw, "sqrtPriceRaw");
  const f = toDec(params.feeRate, "feeRate");
  assertPositive(s, "sqrtPriceRaw");
  if (f.lt(ZERO) || f.gte(ONE)) {
    throw new RangeError("feeRate must satisfy 0 <= feeRate < 1");
  }

  const p0In1 = s.mul(s);
  const midPriceRaw = params.zeroForOne ? p0In1 : ONE.div(p0In1);
  const feeBps = f.mul(BPS_SCALE);

  if (amt.eq(ZERO)) {
    return {
      amountOutRaw: ZERO,
      curveOutRaw: ZERO,
      sqrtPriceNextRaw: s,
      vaultExhausted: false,
      midPriceRaw,
      execPriceRaw: ZERO,
      totalCostBps: ZERO,
      feeBps: ZERO,
      impactBps: ZERO,
    };
  }

  if (l.eq(ZERO)) {
    return {
      amountOutRaw: ZERO,
      curveOutRaw: ZERO,
      sqrtPriceNextRaw: s,
      vaultExhausted: true,
      midPriceRaw,
      execPriceRaw: ZERO,
      totalCostBps: BPS_SCALE,
      feeBps,
      impactBps: BPS_SCALE.minus(feeBps),
    };
  }

  const oneMinusF = ONE.minus(f);
  const amtEff = amt.mul(oneMinusF);
  let sNext: Dec;
  let curveOut: Dec;
  if (params.zeroForOne) {
    const denom = l.plus(amtEff.mul(s));
    sNext = l.mul(s).div(denom);
    curveOut = l.mul(s).mul(s).mul(amtEff).div(denom);
  } else {
    sNext = s.plus(amtEff.div(l));
    curveOut = l.mul(amtEff).div(s.mul(l.mul(s).plus(amtEff)));
  }

  const vaultExhausted = curveOut.gt(vaultOut);
  const amountOutRaw = vaultExhausted ? vaultOut : curveOut;
  let sqrtPriceNextRaw = sNext;
  if (vaultExhausted) {
    if (params.zeroForOne) {
      const sClamped = s.minus(vaultOut.div(l));
      sqrtPriceNextRaw = sClamped.gt(ZERO) ? sClamped : ZERO;
    } else {
      const clampDenom = l.minus(vaultOut.mul(s));
      sqrtPriceNextRaw = clampDenom.gt(ZERO) ? l.mul(s).div(clampDenom) : sNext;
    }
  }
  const execPriceRaw = amountOutRaw.div(amt);
  const totalCostBps = ONE.minus(execPriceRaw.div(midPriceRaw)).mul(BPS_SCALE);
  const impactBps = totalCostBps.minus(feeBps);

  return {
    amountOutRaw,
    curveOutRaw: curveOut,
    sqrtPriceNextRaw,
    vaultExhausted,
    midPriceRaw,
    execPriceRaw,
    totalCostBps,
    feeBps,
    impactBps,
  };
}

/** Single-tick quote-in buy total execution cost in bps for local depth A = L_human * s0 (CP-07). */
export function clmmBuyCostBps(
  localQuoteDepthA: NumericInput,
  feeRate: NumericInput,
  quoteSize: NumericInput
): Dec {
  const a = toDec(localQuoteDepthA, "localQuoteDepthA");
  const f = toDec(feeRate, "feeRate");
  const q = toDec(quoteSize, "quoteSize");
  assertPositive(a, "localQuoteDepthA");
  assertNonNegative(q, "quoteSize");
  if (f.lt(ZERO) || f.gte(ONE)) {
    throw new RangeError("feeRate must satisfy 0 <= feeRate < 1");
  }
  const oneMinusF = ONE.minus(f);
  const qEff = q.mul(oneMinusF);
  return f.plus(oneMinusF.mul(qEff).div(a.plus(qEff))).mul(BPS_SCALE);
}

export interface ClmmVenueCrossoverResult {
  crossoverQuote: Dec;
  costAtCrossoverBps: Dec;
}

/**
 * Exact trade size Q* where two single-tick CLMM venues with local quote depths (a1, a2)
 * and gross fee rates (f1, f2) yield identical execution cost (CP-07).
 * Returns null if one venue strictly dominates across all sizes.
 */
export function clmmVenueCrossoverQuote(
  a1: NumericInput,
  f1: NumericInput,
  a2: NumericInput,
  f2: NumericInput
): ClmmVenueCrossoverResult | null {
  const da1 = toDec(a1, "a1");
  const df1 = toDec(f1, "f1");
  const da2 = toDec(a2, "a2");
  const df2 = toDec(f2, "f2");
  assertPositive(da1, "a1");
  assertPositive(da2, "a2");
  if (df1.lt(ZERO) || df1.gte(ONE) || df2.lt(ZERO) || df2.gte(ONE)) {
    throw new RangeError("fee rates must satisfy 0 <= f < 1");
  }
  const df = df1.minus(df2);
  const da = da1.minus(da2);
  if (df.eq(ZERO) || da.eq(ZERO) || df.mul(da).lte(ZERO)) {
    return null;
  }
  const crossoverQuote = da1
    .mul(da2)
    .mul(df)
    .div(ONE.minus(df1).mul(ONE.minus(df2)).mul(da));
  const costAtCrossoverBps = clmmBuyCostBps(da1, df1, crossoverQuote);
  return { crossoverQuote, costAtCrossoverBps };
}

export interface CpmmSwapResult {
  amountOut: Dec;
  totalBps: Dec;
  feeBps: Dec;
  impactBps: Dec;
  midPrice: Dec;
  execPrice: Dec;
}

/**
 * Exact constant-product AMM (x * y = k) swap quote with fee/impact decomposition (CP-10).
 */
export function cpmmSwapExactIn(
  x: NumericInput,
  y: NumericInput,
  dx: NumericInput,
  feeRate: NumericInput
): CpmmSwapResult {
  const rx = toDec(x, "x");
  const ry = toDec(y, "y");
  const inAmt = toDec(dx, "dx");
  const f = toDec(feeRate, "feeRate");
  assertPositive(rx, "x");
  assertPositive(ry, "y");
  assertNonNegative(inAmt, "dx");
  if (f.lt(ZERO) || f.gte(ONE)) {
    throw new RangeError("feeRate must satisfy 0 <= feeRate < 1");
  }
  const midPrice = ry.div(rx);
  if (inAmt.eq(ZERO)) {
    return {
      amountOut: ZERO,
      totalBps: ZERO,
      feeBps: ZERO,
      impactBps: ZERO,
      midPrice,
      execPrice: ZERO,
    };
  }
  const oneMinusF = ONE.minus(f);
  const dxEff = inAmt.mul(oneMinusF);
  const denom = rx.plus(dxEff);
  const amountOut = ry.mul(dxEff).div(denom);
  const execPrice = amountOut.div(inAmt);
  const totalBps = ONE.minus(execPrice.div(midPrice)).mul(BPS_SCALE);
  const feeBps = f.mul(BPS_SCALE);
  const impactBps = oneMinusF.mul(dxEff).div(denom).mul(BPS_SCALE);
  return { amountOut, totalBps, feeBps, impactBps, midPrice, execPrice };
}

const TICK_BASE = new D("1.0001");
const LN_TICK_BASE = TICK_BASE.ln();

/** Convert CLMM tick index to human price (mint1 per raw mint0). */
export function tickToPrice(tick: number, d0 = 0, d1 = 0): Dec {
  if (!Number.isSafeInteger(tick) || tick < MIN_CLMM_TICK || tick > MAX_CLMM_TICK) {
    throw new RangeError(`tick out of bounds [${MIN_CLMM_TICK}, ${MAX_CLMM_TICK}]: ${tick}`);
  }
  assertNonNegativeSafeInt(d0, "d0");
  assertNonNegativeSafeInt(d1, "d1");
  return TICK_BASE.pow(tick).mul(TEN.pow(d0 - d1));
}

/** Convert human price (mint1 per raw mint0) to floor CLMM tick index. */
export function priceToTick(price: NumericInput, d0 = 0, d1 = 0): number {
  const p = toDec(price, "price");
  assertPositive(p, "price");
  assertNonNegativeSafeInt(d0, "d0");
  assertNonNegativeSafeInt(d1, "d1");
  const rawPrice = p.mul(TEN.pow(d1 - d0));
  const rawTick = rawPrice.ln().div(LN_TICK_BASE).toDecimalPlaces(0, D.ROUND_FLOOR).toNumber();
  let tick = Math.max(MIN_CLMM_TICK, Math.min(MAX_CLMM_TICK, rawTick));
  while (tick < MAX_CLMM_TICK && tickToPrice(tick + 1, d0, d1).lte(p)) tick++;
  while (tick > MIN_CLMM_TICK && tickToPrice(tick, d0, d1).gt(p)) tick--;
  return tick;
}

/** Snap an arbitrary tick to a valid multiple of tickSpacing. */
export function alignTick(
  tick: number,
  tickSpacing: number,
  mode: "floor" | "ceil" | "nearest" = "floor"
): number {
  if (!Number.isSafeInteger(tick)) {
    throw new RangeError(`tick must be safe integer: ${tick}`);
  }
  if (!Number.isSafeInteger(tickSpacing) || tickSpacing <= 0) {
    throw new RangeError(`tickSpacing must be positive safe integer: ${tickSpacing}`);
  }
  const q = tick / tickSpacing;
  let aligned: number;
  if (mode === "floor") {
    aligned = Math.floor(q) * tickSpacing;
  } else if (mode === "ceil") {
    aligned = Math.ceil(q) * tickSpacing;
  } else {
    aligned = Math.round(q) * tickSpacing;
  }
  const minAligned = Math.ceil(MIN_CLMM_TICK / tickSpacing) * tickSpacing;
  const maxAligned = Math.floor(MAX_CLMM_TICK / tickSpacing) * tickSpacing;
  return Math.max(minAligned, Math.min(maxAligned, aligned));
}

/** Convert Meteora DLMM active bin_id & bin_step (bps) to human price (mint1 per raw mint0). */
export function dlmmBinIdToPrice(binId: number, binStep: number, d0 = 0, d1 = 0): Dec {
  if (!Number.isSafeInteger(binId)) {
    throw new RangeError(`binId must be safe integer: ${binId}`);
  }
  if (!Number.isSafeInteger(binStep) || binStep <= 0) {
    throw new RangeError(`binStep must be positive safe integer: ${binStep}`);
  }
  assertNonNegativeSafeInt(d0, "d0");
  assertNonNegativeSafeInt(d1, "d1");
  const base = ONE.plus(new D(binStep).div(BPS_SCALE));
  return base.pow(binId).mul(TEN.pow(d0 - d1));
}

// Re-export FOUR reference check avoided; keep unused imports clean
export const _CLMM_CONSTANTS = {
  MIN_CLMM_TICK,
  MAX_CLMM_TICK,
  LVR_DENOM_FACTOR: FOUR,
} as const;
