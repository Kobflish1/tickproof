import {
  D,
  ONE,
  breakEvenSigma,
  buildSplMemoPayload,
  canonicalReceiptSha256,
  canonicalizeJson,
  classifyPoolHygiene,
  clmmBuyCostBps,
  clmmCapitalEfficiency,
  clmmDeltaGamma,
  clmmLiquidityFromUsd,
  clmmSingleTickSwapRaw,
  clmmVenueCrossoverQuote,
  computeXstockBasis,
  continuousLvrDaily,
  cpmmSwapExactIn,
  deltaHedgeCarrySummary,
  fundingSimpleAprAndCompoundedApy,
  lookupFundingIntervalHours,
  meteoraDlmmFeeBps,
  mmrPoissonTradeProb,
  nyseWeekendGapRisk,
  orcaWhirlpoolFeeBreakdown,
  poolLiquidityRawToHuman,
  raydiumClmmFeeBreakdown,
  realizedVolEstimators,
  replayClmmOhlcv,
  sharpeAndSortino,
  sqrtPriceX64ToRawRatio,
  toDec,
  vaultUsdInvarianceCheck,
  whalleyWilmottBand,
  type HygieneDecision,
  type MeteoraDlmmFeeResult,
  type ReplayClmmResult,
  type SharpeAndSortinoResult,
  type WeekendGapRiskResult
} from "@tickproof/quant";
import type { OhlcvCandle, PoolDetail } from "../types/api";
import { SPYX_BENCHMARK_1351Z } from "./constants";

/** Sort GeckoTerminal candles strictly ascending by timestampSec (GT returns descending). */
export function sortCandlesAsc(candles: readonly OhlcvCandle[]): OhlcvCandle[] {
  return [...candles]
    .filter(
      (c) =>
        Array.isArray(c) &&
        c.length >= 6 &&
        Number.isFinite(c[0]) &&
        Number.isFinite(c[4]) &&
        c[4] > 0
    )
    .sort((a, b) => a[0] - b[0]);
}

/**
 * Derive exact human-unit active pool liquidity from RPC u128 string using Decimal(prec=50)
 * (`L_raw / 10^((d0+d1)/2)` with exact sqrt(10) when d0+d1 is odd, BR-08).
 * For pools without raw CLMM liquidity (e.g. Meteora DLMM where active bin L is bin-distributed),
 * falls back conservatively to equivalent full-band TVL-implied local liquidity with explicit disclosure.
 */
export function resolvePoolHumanLiquidity(pool: PoolDetail): {
  liquidityHuman: number;
  liquidityHumanStr: string;
  isExactRpcActiveL: boolean;
  scaleDisclosure: string;
} {
  const rpc = pool.rpc_state;
  if (
    rpc &&
    rpc.protocol !== "meteora_dlmm" &&
    rpc.active_liquidity_raw &&
    /^[1-9]\d*$/.test(rpc.active_liquidity_raw)
  ) {
    const human = poolLiquidityRawToHuman(rpc.active_liquidity_raw, rpc.dec0, rpc.dec1);
    const oddSum = (rpc.dec0 + rpc.dec1) % 2 === 1;
    return {
      liquidityHuman: human.toNumber(),
      liquidityHumanStr: human.toFixed(6),
      isExactRpcActiveL: true,
      scaleDisclosure: `L_raw / 10^((${rpc.dec0}+${rpc.dec1})/2)${oddSum ? " [exact √10 odd-sum scaling]" : ""}`
    };
  }
  // Meteora DLMM or RPC unavailable: approximate local active L across active range from TVL
  const spot = pool.price_usd > 0 ? pool.price_usd : 1;
  const approxL = toDec(Math.max(pool.reserve_in_usd, 1000)).div(
    toDec(2).mul(toDec(spot).sqrt())
  );
  return {
    liquidityHuman: approxL.toNumber(),
    liquidityHumanStr: approxL.toFixed(6),
    isExactRpcActiveL: false,
    scaleDisclosure:
      rpc?.protocol === "meteora_dlmm"
        ? "DLMM bin liquidity approximated from pool TVL across active bins (LbPair stores bin-level liquidity in BinArray PDAs)"
        : "Estimated from GeckoTerminal reserve_in_usd (RPC active_L unavailable)"
  };
}

export function resolveFeeBreakdown(pool: PoolDetail, dlmmElapsedSec = 0): {
  grossFeeBps: number;
  netLpFeeBps: number;
  protocolCutBps: number;
  lpSharePct: number;
  formulaLabel: string;
  dlmmResult: MeteoraDlmmFeeResult | null;
} {
  const rpc = pool.rpc_state;
  if (rpc?.protocol === "raydium_clmm" && rpc.trade_fee_ppm > 0) {
    const b = raydiumClmmFeeBreakdown(rpc.trade_fee_ppm, rpc.protocol_fee_ppm, rpc.fund_fee_ppm);
    return {
      grossFeeBps: b.grossFeeBps.toNumber(),
      netLpFeeBps: b.netLpFeeBps.toNumber(),
      protocolCutBps: b.protocolFeeBps.plus(b.fundFeeBps).toNumber(),
      lpSharePct: b.lpShare.mul(100).toNumber(),
      formulaLabel: `trade ${rpc.trade_fee_ppm} ppm × (1 − ${(rpc.protocol_fee_ppm + rpc.fund_fee_ppm) / 10000}%)`,
      dlmmResult: null
    };
  }
  if (rpc?.protocol === "orca_whirlpool" && rpc.trade_fee_ppm > 0) {
    const protoBps = Math.round(rpc.protocol_fee_ppm / 100);
    const b = orcaWhirlpoolFeeBreakdown(rpc.trade_fee_ppm, protoBps);
    return {
      grossFeeBps: b.grossFeeBps.toNumber(),
      netLpFeeBps: b.netLpFeeBps.toNumber(),
      protocolCutBps: b.protocolFeeBps.toNumber(),
      lpSharePct: b.lpShare.mul(100).toNumber(),
      formulaLabel: `fee ${rpc.trade_fee_ppm} ppm × (10,000 − ${protoBps}) / 1,000,000`,
      dlmmResult: null
    };
  }
  if (rpc?.protocol === "meteora_dlmm" && rpc.meteora_dlmm) {
    const d = rpc.meteora_dlmm;
    const res = meteoraDlmmFeeBps({
      baseFactor: d.base_factor,
      binStep: d.bin_step,
      powerFactor: d.base_fee_power_factor,
      variableFeeControl: d.variable_fee_control,
      volatilityAccumulator: d.volatility_accumulator,
      filterPeriod: d.filter_period,
      decayPeriod: d.decay_period,
      reductionFactor: d.reduction_factor,
      elapsedSeconds: Math.max(0, Math.floor(dlmmElapsedSec)),
      protocolShare: d.protocol_share_bps
    });
    return {
      grossFeeBps: res.grossFeeBps.toNumber(),
      netLpFeeBps: res.netLpFeeBps.toNumber(),
      protocolCutBps: res.grossFeeBps.minus(res.netLpFeeBps).toNumber(),
      lpSharePct: ((10_000 - d.protocol_share_bps) / 100),
      formulaLabel: `base ${res.baseFeeBps.toFixed(4)} + var ${res.variableFeeBps.toFixed(4)} bps (${res.decayState})`,
      dlmmResult: res
    };
  }
  const gross = pool.fee_bps_gross ?? 10;
  const net = pool.net_lp_fee_bps ?? gross * 0.84;
  return {
    grossFeeBps: gross,
    netLpFeeBps: net,
    protocolCutBps: Math.max(0, gross - net),
    lpSharePct: gross > 0 ? (net / gross) * 100 : 100,
    formulaLabel: "GeckoTerminal heuristic fee fallback",
    dlmmResult: null
  };
}

/** Standard normal CDF Φ(z) for Probabilistic Sharpe Ratio display (Abramowitz-Stegun 7.1.26, max err 1.5e-7). */
export function normalCdf(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

export interface PlannerSimulationOutput {
  replay: ReplayClmmResult;
  naiveUndilutedFeeAprPct: number;
  naiveUndilutedNetAprPct: number;
  dilutionRatio: number;
  naiveSharePct: number;
  dilutedSharePct: number;
  capitalEfficiency: number;
  breakEvenSigmaAnnualPct: number;
  breakEvenSigmaDailyPct: number;
  sigmaUsedAnnualPct: number;
  volEstimators: {
    closeToClosePct: number | null;
    parkinsonPct: number | null;
    rogersSatchellPct: number | null;
    validBars: number;
    rejectedBars: number;
  };
  riskMetrics: SharpeAndSortinoResult;
  psrProbPct: number | null;
  priceLower: number;
  priceUpper: number;
  spotPrice: number;
  entrySpotPrice: number;
  replayUserLiquidityHuman: number;
  spotUserLiquidityHuman: number;
  replayPoolLiquidityHumanStr: string;
  feeDilutionDisclosure: string;
  deltaBase: number;
  gamma: number;
  liquidityInfo: ReturnType<typeof resolvePoolHumanLiquidity>;
  feeInfo: ReturnType<typeof resolveFeeBreakdown>;
  usedSyntheticSnapshotBar: boolean;
}

export function runRangeLvrSimulation(params: {
  pool: PoolDetail;
  candles: readonly OhlcvCandle[];
  timeframe: "hour" | "day";
  depositUsd: number;
  lowerPct: number; // e.g. -2 means -2% below spot
  upperPct: number; // e.g. +2 means +2% above spot
  applyDilution: boolean;
  dlmmElapsedSec?: number;
  sigmaOverridePct?: number | null;
}): PlannerSimulationOutput {
  const { pool, timeframe, depositUsd, lowerPct, upperPct, dlmmElapsedSec = 0 } = params;
  const sorted = sortCandlesAsc(params.candles);
  const spotPrice =
    sorted.length > 0
      ? sorted[sorted.length - 1]![4]
      : pool.price_usd > 0
        ? pool.price_usd
        : 100;

  const safeLowerPct = Math.max(-90, Math.min(-0.1, lowerPct));
  const safeUpperPct = Math.max(0.1, Math.min(300, upperPct));
  const priceLower = spotPrice * (1 + safeLowerPct / 100);
  const priceUpper = spotPrice * (1 + safeUpperPct / 100);

  const liquidityInfo = resolvePoolHumanLiquidity(pool);
  const feeInfo = resolveFeeBreakdown(pool, dlmmElapsedSec);

  const periodsPerYear = timeframe === "day" ? 365 : 8760;
  const volEst = realizedVolEstimators(sorted, periodsPerYear);

  const defaultFallbackSigma = pool.category === "xstock" ? 0.18 : 0.65;
  const autoSigma =
    volEst.closeToClose?.toNumber() ??
    volEst.parkinson?.toNumber() ??
    volEst.rogersSatchell?.toNumber() ??
    defaultFallbackSigma;
  const clampedAutoSigma = Math.max(0.02, Math.min(3.5, autoSigma));
  const sigmaAnnual =
    params.sigmaOverridePct !== null &&
    params.sigmaOverridePct !== undefined &&
    Number.isFinite(params.sigmaOverridePct) &&
    params.sigmaOverridePct > 0
      ? params.sigmaOverridePct / 100
      : clampedAutoSigma;

  const barSeconds = timeframe === "day" ? 86400 : 3600;
  let replayCandles = sorted;
  let usedSyntheticSnapshotBar = false;
  if (replayCandles.length === 0) {
    // Only when pool (e.g. Meteora DLMM) has 0 snapshot candles — represent deterministic constant spot bar
    const refMs = Date.parse(pool.hygiene.reference_ts_utc);
    const anchorSec = Number.isFinite(refMs) ? Math.floor(refMs / 1000) : 1796478660;
    const perBarVol = pool.volume_24h_usd / (timeframe === "day" ? 1 : 24);
    replayCandles = Array.from({ length: 24 }, (_, idx) => [
      anchorSec - (23 - idx) * barSeconds,
      spotPrice,
      spotPrice,
      spotPrice,
      spotPrice,
      perBarVol
    ]);
    usedSyntheticSnapshotBar = true;
  }

  const netLpFeeRate = toDec(feeInfo.netLpFeeBps).div(10_000);
  const grossTradeFeeRate = toDec(feeInfo.grossFeeBps).div(10_000);
  const safeDepositUsd = Math.max(100, depositUsd);

  const s0 = toDec(spotPrice).sqrt();
  const sa = toDec(priceLower).sqrt();
  const sb = toDec(priceUpper).sqrt();
  const capEffDec = clmmCapitalEfficiency(s0, sa, sb);
  const capEff = capEffDec.toNumber();
  const lPool = toDec(liquidityInfo.liquidityHumanStr);

  // Decoupled DLMM/fallback fee dilution (P0-10 / RedTeam FLAW-01):
  // Scale L_pool by max(1, capEff) ONLY for replay fee dilution & break-even sigma so a narrow ±5%
  // DLMM deposit yields honest TVL-proportional share (V_u / (TVL + V_u)), while keeping
  // liquidityInfo.liquidityHumanStr (TVL / (2*sqrt(P))) untouched for computeSingleTickImpact.
  const replayPoolLHuman = liquidityInfo.isExactRpcActiveL
    ? lPool
    : lPool.mul(D.max(ONE, capEffDec));
  const replayPoolLiquidityHumanStr = replayPoolLHuman.toFixed(6);
  const feeDilutionDisclosure = liquidityInfo.isExactRpcActiveL
    ? "Exact RPC active_liquidity_raw dilution"
    : pool.rpc_state?.protocol === "meteora_dlmm"
      ? "TVL-proportional DLMM share (BinArray PDAs not traversed)"
      : "TVL-proportional share (RPC active_L unavailable)";

  const entrySpotPrice = replayCandles[0]![4];
  const replay = replayClmmOhlcv({
    candles: replayCandles,
    depositUsd: safeDepositUsd,
    priceLower,
    priceUpper,
    poolLiquidityHuman: replayPoolLiquidityHumanStr,
    netLpFeeRate,
    grossTradeFeeRate,
    sigmaAnnual,
    barSeconds,
    inRangeMode: "overlap",
    entryPrice: entrySpotPrice
  });

  // Use replay.userLiquidityHuman (minted at entry bar close) for replay share KPIs (P1-06),
  // while computing current-spot delta/gamma Greeks at latest spotPrice.
  const lUserReplay = replay.userLiquidityHuman;
  const lUserSpot = clmmLiquidityFromUsd(safeDepositUsd, s0, sa, sb);
  const dg = clmmDeltaGamma(lUserSpot, s0, sa, sb);

  const dilutedShare = replay.userShareDiluted;
  const naiveShare = replayPoolLHuman.gt(0) ? lUserReplay.div(replayPoolLHuman) : dilutedShare;
  const undilutedMultiplier = dilutedShare.gt(0) ? naiveShare.div(dilutedShare).toNumber() : 1;

  const poolDailyNetFeeUsd = toDec(pool.volume_24h_usd).mul(netLpFeeRate);
  const beSigma = breakEvenSigma({
    poolDailyNetFeeUsd,
    poolLiquidityHuman: replayPoolLHuman,
    userLiquidityHuman: params.applyDilution ? lUserReplay : toDec(0),
    sSpot: s0
  });
  const beAnnualPct = beSigma.mul(100).toNumber();
  const beDailyPct = beSigma.div(toDec(365).sqrt()).mul(100).toNumber();

  const rawRiskMetrics = sharpeAndSortino(replay.periodReturns, {
    rfPerPeriod: 0,
    periodsPerYear
  });
  // Synthetic flat snapshot bars have near-zero numerical return variance; withhold Sharpe/Sortino/PSR.
  const riskMetrics: SharpeAndSortinoResult = usedSyntheticSnapshotBar
    ? {
        ...rawRiskMetrics,
        sharpePerPeriod: null,
        sharpeAnnualized: null,
        sortinoPerPeriod: null,
        sortinoAnnualized: null,
        skewnessGamma3: null,
        rawKurtosisGamma4: null,
        psrVariancePerPeriod: null
      }
    : rawRiskMetrics;

  let psrProbPct: number | null = null;
  if (
    !usedSyntheticSnapshotBar &&
    riskMetrics.sharpePerPeriod !== null &&
    riskMetrics.psrVariancePerPeriod !== null &&
    riskMetrics.psrVariancePerPeriod.gt(0)
  ) {
    const z = riskMetrics.sharpePerPeriod
      .div(riskMetrics.psrVariancePerPeriod.sqrt())
      .toNumber();
    psrProbPct = normalCdf(z) * 100;
  }

  const feeAprDiluted = replay.feeAprPct.toNumber();
  const lvrApr = replay.lvrAprPct.toNumber();
  const naiveFeeApr = feeAprDiluted * undilutedMultiplier;

  return {
    replay,
    naiveUndilutedFeeAprPct: naiveFeeApr,
    naiveUndilutedNetAprPct: naiveFeeApr - lvrApr,
    dilutionRatio: dilutedShare.gt(0) ? dilutedShare.div(naiveShare).toNumber() : 1,
    naiveSharePct: naiveShare.mul(100).toNumber(),
    dilutedSharePct: dilutedShare.mul(100).toNumber(),
    capitalEfficiency: capEff,
    breakEvenSigmaAnnualPct: beAnnualPct,
    breakEvenSigmaDailyPct: beDailyPct,
    sigmaUsedAnnualPct: sigmaAnnual * 100,
    volEstimators: {
      closeToClosePct: volEst.closeToClose ? volEst.closeToClose.mul(100).toNumber() : null,
      parkinsonPct: volEst.parkinson ? volEst.parkinson.mul(100).toNumber() : null,
      rogersSatchellPct: volEst.rogersSatchell ? volEst.rogersSatchell.mul(100).toNumber() : null,
      validBars: volEst.validBars,
      rejectedBars: volEst.rejectedBars
    },
    riskMetrics,
    psrProbPct,
    priceLower,
    priceUpper,
    spotPrice,
    entrySpotPrice,
    replayUserLiquidityHuman: lUserReplay.toNumber(),
    spotUserLiquidityHuman: lUserSpot.toNumber(),
    replayPoolLiquidityHumanStr,
    feeDilutionDisclosure,
    deltaBase: dg.delta.toNumber(),
    gamma: dg.gamma.toNumber(),
    liquidityInfo,
    feeInfo,
    usedSyntheticSnapshotBar
  };
}

export interface SingleTickImpactSummary {
  tradeSizeUsd: number;
  totalCostBps: number;
  feeBps: number;
  impactBps: number;
  protocolFeeUsd: number;
  poolNetLpFeeUsd: number;
  userFeeEarnedUsd: number;
  vaultExhausted: boolean;
  deltaSqrtPricePct: number;
  localDepthAUsd: number;
  mode: "exact_clmm_raw" | "dlmm_bin_approx";
}

export function computeSingleTickImpact(params: {
  pool: PoolDetail;
  tradeSizeUsd: number;
  userShareFrac: number;
  grossFeeBps: number;
  netLpFeeBps: number;
  liquidityHumanStr: string;
}): SingleTickImpactSummary {
  const { pool, tradeSizeUsd, userShareFrac, grossFeeBps, netLpFeeBps, liquidityHumanStr } = params;
  const rpc = pool.rpc_state;
  const grossFeeRate = toDec(grossFeeBps).div(10_000);
  const grossFeeUsd = tradeSizeUsd * (grossFeeBps / 10_000);
  const poolNetLpFeeUsd = tradeSizeUsd * (netLpFeeBps / 10_000);
  const protocolFeeUsd = Math.max(0, grossFeeUsd - poolNetLpFeeUsd);
  const userFeeEarnedUsd = poolNetLpFeeUsd * Math.max(0, Math.min(1, userShareFrac));
  const spot = pool.price_usd > 0 ? pool.price_usd : 1;
  const localDepthA = toDec(liquidityHumanStr).mul(toDec(spot).sqrt());

  if (
    rpc &&
    rpc.protocol !== "meteora_dlmm" &&
    /^[1-9]\d*$/.test(rpc.active_liquidity_raw) &&
    /^[1-9]\d*$/.test(rpc.sqrt_price_x64) &&
    rpc.vault0_raw !== null &&
    /^[1-9]\d*$/.test(rpc.vault0_raw) &&
    rpc.vault1_raw !== null &&
    /^[1-9]\d*$/.test(rpc.vault1_raw) &&
    !rpc.is_reversed_orientation
  ) {
    const quoteDec = rpc.dec1;
    const rawIn = BigInt(
      Math.max(1, Math.round(tradeSizeUsd * Math.pow(10, quoteDec)))
    ).toString();
    const sqrtRaw = sqrtPriceX64ToRawRatio(rpc.sqrt_price_x64);
    const res = clmmSingleTickSwapRaw({
      lRaw: rpc.active_liquidity_raw,
      sqrtPriceRaw: sqrtRaw,
      amountInRaw: rawIn,
      feeRate: grossFeeRate,
      zeroForOne: false, // quote (USDC) -> base (token)
      vaultOutRaw: rpc.vault0_raw
    });
    const dSqrtPct = sqrtRaw.gt(0)
      ? res.sqrtPriceNextRaw.minus(sqrtRaw).abs().div(sqrtRaw).mul(100).toNumber()
      : 0;
    return {
      tradeSizeUsd,
      totalCostBps: res.totalCostBps.toNumber(),
      feeBps: res.feeBps.toNumber(),
      impactBps: res.impactBps.toNumber(),
      protocolFeeUsd,
      poolNetLpFeeUsd,
      userFeeEarnedUsd,
      vaultExhausted: res.vaultExhausted,
      deltaSqrtPricePct: dSqrtPct,
      localDepthAUsd: localDepthA.toNumber(),
      mode: "exact_clmm_raw"
    };
  }

  // Fallback for Meteora DLMM or reversed/partial-null pools using local quote depth A = L_human * sqrt(P)
  const totalCostBps = clmmBuyCostBps(localDepthA, grossFeeRate, Math.max(1, tradeSizeUsd)).toNumber();
  const impactBps = Math.max(0, totalCostBps - grossFeeBps);
  const dlmmStepHint = rpc?.meteora_dlmm ? rpc.meteora_dlmm.bin_step : 0;
  // Swap trader pays grossFeeRate (LP receives netLpFeeRate after protocol cut)
  const effectiveDeltaSqrtPct =
    localDepthA.gt(0)
      ? ((tradeSizeUsd * (1 - grossFeeRate.toNumber())) / localDepthA.toNumber()) * 100
      : 0;
  return {
    tradeSizeUsd,
    totalCostBps,
    feeBps: grossFeeBps,
    impactBps: dlmmStepHint > 0 ? Math.max(impactBps, 0) : impactBps,
    protocolFeeUsd,
    poolNetLpFeeUsd,
    userFeeEarnedUsd,
    vaultExhausted: false,
    deltaSqrtPricePct: effectiveDeltaSqrtPct,
    localDepthAUsd: localDepthA.toNumber(),
    mode: "dlmm_bin_approx"
  };
}

export interface SpyxPoolMetrics {
  label: string;
  address: string;
  ammConfig: string | null;
  grossFeeBps: number;
  netLpFeeBps: number;
  protocolCutPct: number;
  tickSpacing: number;
  tvlUsd: number;
  vol24hUsd: number;
  volToTvl: number;
  dailyNetFeeUsd: number;
  feeToTvlAprPct: number;
  activeLRaw: string;
  activeLHuman: number;
  yieldPerLAnnual: number;
  spotUsd: number;
  sqrtSpot: number;
  userLHuman: number;
  userShareDilutedPct: number;
  grossFeeAprDilutedPct: number;
  lvrDragAprPct: number;
  netAprPct: number;
  breakEvenSigmaPct: number;
  mmrPTrade400ms: number;
  mmrPTradeExactLog: number;
  localQuoteDepthUsd: number;
  slot: number | null;
}

export interface SpyxCompareComputed {
  pool10: SpyxPoolMetrics;
  pool1: SpyxPoolMetrics;
  mode: "live_rpc" | "common_s0_27" | "benchmark_1351z";
  level0Ratio1Over10: number;
  level1Ratio1Over10: number;
  level2Ratio10Over1: number;
  mmrRatio1Over10: number;
  signFlipActive: boolean;
  crossoverUsd: number | null;
  crossoverCostBps: number | null;
  crossoverCurve: Array<{
    sizeUsd: number;
    cost10Bps: number;
    cost1Bps: number;
  }>;
  rangeDesc: string;
}

export function computeSpyxComparison(params: {
  pool10: PoolDetail;
  pool1: PoolDetail;
  mode: "live_rpc" | "common_s0_27" | "benchmark_1351z";
  depositUsd: number;
  rangeHalfPct: number;
  sigmaAnnualPct: number;
  exactLogSpread?: boolean;
}): SpyxCompareComputed {
  const { pool10, pool1, mode, depositUsd, rangeHalfPct, sigmaAnnualPct, exactLogSpread = false } =
    params;
  const sigma = Math.max(0.01, sigmaAnnualPct / 100);
  const useBench = mode === "benchmark_1351z";
  const useCommonS0 = mode === "common_s0_27";

  const calcSide = (
    p: PoolDetail,
    bench: typeof SPYX_BENCHMARK_1351Z.pool10 | typeof SPYX_BENCHMARK_1351Z.pool1,
    is10: boolean
  ): SpyxPoolMetrics => {
    const rpc = p.rpc_state;
    const dec0 = rpc?.dec0 ?? 8;
    const dec1 = rpc?.dec1 ?? 6;
    const grossFeeBps = useBench ? bench.grossFeeBps : (p.fee_bps_gross ?? (is10 ? 10 : 1));
    const netLpFeeBps = useBench ? bench.netLpFeeBps : (p.net_lp_fee_bps ?? (is10 ? 8.4 : 0.84));
    const tvlUsd = useBench ? bench.tvlUsd : p.reserve_in_usd;
    const vol24hUsd = useBench ? bench.vol24hUsd : p.volume_24h_usd;
    const activeLRaw = useBench
      ? bench.activeLRaw
      : (rpc?.active_liquidity_raw ?? bench.activeLRaw);
    const lPoolHumanDec = poolLiquidityRawToHuman(activeLRaw, dec0, dec1);

    const spotRaw = useBench
      ? bench.spotUsd
      : (rpc?.implied_raw_price_0_in_1 ?? p.price_usd ?? bench.spotUsd);
    const s0Dec = useCommonS0 ? toDec(27) : toDec(spotRaw).sqrt();
    const spotUsd = s0Dec.pow(2).toNumber();

    // When using common s0=27 or benchmark at default ~1.85% range, support symmetric rangeHalfPct cleanly
    let saDec = toDec(spotUsd * (1 - rangeHalfPct / 100)).sqrt();
    let sbDec = toDec(spotUsd * (1 + rangeHalfPct / 100)).sqrt();
    if (useBench && Math.abs(rangeHalfPct - 3.7) < 0.05) {
      saDec = toDec(SPYX_BENCHMARK_1351Z.sa);
      sbDec = toDec(SPYX_BENCHMARK_1351Z.sb);
    } else if (useCommonS0 && Math.abs(rangeHalfPct - 3.7) < 0.05) {
      saDec = toDec(26.5);
      sbDec = toDec(27.5);
    }

    const userL = clmmLiquidityFromUsd(Math.max(100, depositUsd), s0Dec, saDec, sbDec);
    const shareDiluted = userL.div(lPoolHumanDec.plus(userL));
    const dailyNetFeeUsd = toDec(vol24hUsd).mul(netLpFeeBps).div(10_000);
    const userDailyFee = dailyNetFeeUsd.mul(shareDiluted);
    const userDailyLvr = continuousLvrDaily(userL, s0Dec, sigma, saDec, sbDec, 365);

    const grossFeeAprDilutedPct = userDailyFee.mul(365).div(Math.max(100, depositUsd)).mul(100);
    const lvrDragAprPct = userDailyLvr.mul(365).div(Math.max(100, depositUsd)).mul(100);
    const netAprPct = grossFeeAprDilutedPct.minus(lvrDragAprPct);

    const beSigma = breakEvenSigma({
      poolDailyNetFeeUsd: dailyNetFeeUsd,
      poolLiquidityHuman: lPoolHumanDec,
      userLiquidityHuman: userL,
      sSpot: s0Dec,
      daysPerYear: 365
    });

    const pTradeLinear = mmrPoissonTradeProb(toDec(grossFeeBps).div(10_000), sigma, {
      slotSeconds: 0.4,
      exactLogSpread: false
    });
    const pTradeLog = mmrPoissonTradeProb(toDec(grossFeeBps).div(10_000), sigma, {
      slotSeconds: 0.4,
      exactLogSpread: true
    });

    const volToTvl = tvlUsd > 0 ? vol24hUsd / tvlUsd : 0;
    const feeToTvlAprPct = tvlUsd > 0 ? dailyNetFeeUsd.mul(365).div(tvlUsd).mul(100).toNumber() : 0;
    const yieldPerLAnnual = lPoolHumanDec.gt(0)
      ? dailyNetFeeUsd.mul(365).div(lPoolHumanDec).toNumber()
      : 0;
    const localQuoteDepthUsd = lPoolHumanDec.mul(s0Dec).toNumber();

    return {
      label: is10 ? "SPYx / USDC (10 bps)" : "SPYx / USDC (1 bps)",
      address: p.address,
      ammConfig: rpc?.amm_config ?? null,
      grossFeeBps,
      netLpFeeBps,
      protocolCutPct: grossFeeBps > 0 ? ((grossFeeBps - netLpFeeBps) / grossFeeBps) * 100 : 16,
      tickSpacing: rpc?.tick_spacing ?? (is10 ? 10 : 1),
      tvlUsd,
      vol24hUsd,
      volToTvl,
      dailyNetFeeUsd: dailyNetFeeUsd.toNumber(),
      feeToTvlAprPct,
      activeLRaw,
      activeLHuman: lPoolHumanDec.toNumber(),
      yieldPerLAnnual,
      spotUsd,
      sqrtSpot: s0Dec.toNumber(),
      userLHuman: userL.toNumber(),
      userShareDilutedPct: shareDiluted.mul(100).toNumber(),
      grossFeeAprDilutedPct: grossFeeAprDilutedPct.toNumber(),
      lvrDragAprPct: lvrDragAprPct.toNumber(),
      netAprPct: netAprPct.toNumber(),
      breakEvenSigmaPct: beSigma.mul(100).toNumber(),
      mmrPTrade400ms: pTradeLinear.toNumber(),
      mmrPTradeExactLog: pTradeLog.toNumber(),
      localQuoteDepthUsd,
      slot: rpc?.slot ?? null
    };
  };

  const m10 = calcSide(pool10, SPYX_BENCHMARK_1351Z.pool10, true);
  const m1 = calcSide(pool1, SPYX_BENCHMARK_1351Z.pool1, false);

  const f10 = toDec(m10.grossFeeBps).div(10_000);
  const f1 = toDec(m1.grossFeeBps).div(10_000);
  const cross = clmmVenueCrossoverQuote(
    toDec(m1.localQuoteDepthUsd),
    f1,
    toDec(m10.localQuoteDepthUsd),
    f10
  );

  const sizes = [
    1_000, 5_000, 10_000, 20_000, 35_000, 50_000, 75_000, 100_000, 125_000, 150_000, 175_000,
    200_000, 225_000, 250_000
  ];
  const crossoverCurve = sizes.map((sizeUsd) => ({
    sizeUsd,
    cost10Bps: clmmBuyCostBps(toDec(m10.localQuoteDepthUsd), f10, sizeUsd).toNumber(),
    cost1Bps: clmmBuyCostBps(toDec(m1.localQuoteDepthUsd), f1, sizeUsd).toNumber()
  }));

  const p10Mmr = exactLogSpread ? m10.mmrPTradeExactLog : m10.mmrPTrade400ms;
  const p1Mmr = exactLogSpread ? m1.mmrPTradeExactLog : m1.mmrPTrade400ms;

  const isSqrtBand = (useBench || useCommonS0) && Math.abs(rangeHalfPct - 3.7) < 0.05;
  const rangeDesc = isSqrtBand
    ? "√P ∈ [26.5, 27.5] (≈ [$702.25, $756.25], ±3.7%)"
    : `±${rangeHalfPct.toFixed(1)}% around spot`;

  return {
    pool10: m10,
    pool1: m1,
    mode,
    level0Ratio1Over10: m10.volToTvl > 0 ? m1.volToTvl / m10.volToTvl : 0,
    level1Ratio1Over10: m10.feeToTvlAprPct > 0 ? m1.feeToTvlAprPct / m10.feeToTvlAprPct : 0,
    level2Ratio10Over1: m1.yieldPerLAnnual > 0 ? m10.yieldPerLAnnual / m1.yieldPerLAnnual : 0,
    mmrRatio1Over10: p10Mmr > 0 ? p1Mmr / p10Mmr : 0,
    signFlipActive: m10.netAprPct > 0 && m1.netAprPct < 0,
    crossoverUsd: cross ? cross.crossoverQuote.toNumber() : null,
    crossoverCostBps: cross ? cross.costAtCrossoverBps.toNumber() : null,
    crossoverCurve,
    rangeDesc
  };
}

export interface XstockBasisComputed {
  symbol: string;
  poolAddress: string;
  mintAddress: string;
  rawPriceUsd: number;
  uiPriceUsd: number;
  refSpotUsd: number;
  activeMultiplier: number;
  prevMultiplier: number | null;
  effectiveTimestamp: string | null;
  naiveBasisBps: number;
  trueBasisBps: number;
  phantomDividendBps: number;
  exceedsRoundTripFee: boolean;
  paused: boolean;
  invariance: {
    vaultSlotLabel: "Vault0" | "Vault1";
    rawHumanAmount: number;
    uiHumanExact: number;
    uiHumanFloored: number;
    usdFromRaw: number;
    usdFromUiExact: number;
    usdFromUiFloored: number;
    invariantDiffExact: string;
    floorDustDiffUsd: number;
    doubleCountErrUsd: number;
  } | null;
}

export function computePoolXstockBasis(pool: PoolDetail): XstockBasisComputed {
  const rpc = pool.rpc_state;
  const baseIsMint0 = !rpc || rpc.mint0 === pool.base_token.address;
  const baseMintInfo = rpc
    ? baseIsMint0
      ? rpc.token2022_mint0
      : rpc.token2022_mint1
    : null;
  const quoteMintInfo = rpc
    ? baseIsMint0
      ? rpc.token2022_mint1
      : rpc.token2022_mint0
    : null;
  const baseVaultRaw = rpc ? (baseIsMint0 ? rpc.vault0_raw : rpc.vault1_raw) : null;
  const baseDecimals = rpc
    ? baseIsMint0
      ? rpc.dec0
      : rpc.dec1
    : (pool.base_token.decimals ?? 8);

  const scaled = baseMintInfo?.scaled_ui_amount ?? null;
  const rawMBase = scaled?.active_multiplier ?? pool.scaled_ui_multiplier ?? 1;
  const rawMQuote = quoteMintInfo?.scaled_ui_amount?.active_multiplier ?? 1;
  const mBase = Number.isFinite(rawMBase) && rawMBase > 0 ? rawMBase : 1;
  const mQuote = Number.isFinite(rawMQuote) && rawMQuote > 0 ? rawMQuote : 1;

  const rawPrice = pool.price_usd;
  const refSpot = pool.cg_spot_ref_usd ?? pool.base_token.ref_price_usd ?? rawPrice;
  const roundTripFeeBps = (pool.fee_bps_gross ?? 10) * 2;

  const basis = computeXstockBasis({
    poolRawPriceUsd: rawPrice > 0 ? rawPrice : 1,
    refSpotUsd: refSpot > 0 ? refSpot : 1,
    m0: mBase,
    m1: mQuote,
    roundTripFeeBps
  });

  let invariance: XstockBasisComputed["invariance"] = null;
  if (
    rpc &&
    baseVaultRaw !== null &&
    /^[1-9]\d*$/.test(baseVaultRaw) &&
    rawPrice > 0 &&
    mBase > 0
  ) {
    const inv = vaultUsdInvarianceCheck(baseVaultRaw, baseDecimals, rawPrice, mBase);
    invariance = {
      vaultSlotLabel: baseIsMint0 ? "Vault0" : "Vault1",
      rawHumanAmount: inv.rawHumanAmount.toNumber(),
      uiHumanExact: inv.uiHumanExact.toNumber(),
      uiHumanFloored: inv.uiHumanFloored.toNumber(),
      usdFromRaw: inv.usdFromRaw.toNumber(),
      usdFromUiExact: inv.usdFromUiExact.toNumber(),
      usdFromUiFloored: inv.usdFromUiFloored.toNumber(),
      invariantDiffExact: inv.invariantDiffExact.toFixed(12),
      floorDustDiffUsd: inv.usdFromRaw.minus(inv.usdFromUiFloored).abs().toNumber(),
      doubleCountErrUsd: inv.doubleCountErrUsd.toNumber()
    };
  }

  return {
    symbol: pool.base_token.symbol,
    poolAddress: pool.address,
    mintAddress: pool.base_token.address,
    rawPriceUsd: basis.poolRawPriceUsd.toNumber(),
    uiPriceUsd: basis.poolUiPriceUsd.toNumber(),
    refSpotUsd: basis.refSpotUsd.toNumber(),
    activeMultiplier: mBase,
    prevMultiplier: scaled?.multiplier ?? null,
    effectiveTimestamp: scaled?.new_multiplier_effective_timestamp ?? null,
    naiveBasisBps: basis.naiveBasisBps.toNumber(),
    trueBasisBps: basis.trueBasisBps.toNumber(),
    phantomDividendBps: basis.phantomDividendBps.toNumber(),
    exceedsRoundTripFee: Boolean(basis.exceedsRoundTripFee),
    paused: Boolean(baseMintInfo?.pausable?.paused),
    invariance
  };
}

export interface GapRiskWithHistogram {
  risk: WeekendGapRiskResult;
  dailyReturnBins: Array<{
    label: string;
    midPct: number;
    count: number;
    isTail95: boolean;
    isTail99: boolean;
  }>;
  weekendGapsPct: number[];
}

export function computeWeekendGapAnalysis(
  dailyCandles: readonly OhlcvCandle[]
): GapRiskWithHistogram {
  const sorted = sortCandlesAsc(dailyCandles);
  const risk = nyseWeekendGapRisk(sorted);

  const returnsPct: number[] = [];
  const weekendGapsPct: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    if (prev[4] > 0 && curr[4] > 0) {
      const rPct = ((curr[4] - prev[4]) / prev[4]) * 100;
      returnsPct.push(rPct);
      const dayOfWeek = new Date(curr[0] * 1000).getUTCDay();
      // Monday bar or multi-day gap across weekend (Friday close -> Monday close)
      if (dayOfWeek === 1 || curr[0] - prev[0] >= 2 * 86400) {
        if (i >= 3 && dayOfWeek === 1 && curr[0] - prev[0] <= 86400 + 60) {
          const fri = sorted[i - 3]!;
          if (fri[4] > 0) {
            weekendGapsPct.push(((curr[4] - fri[4]) / fri[4]) * 100);
          }
        } else {
          weekendGapsPct.push(rPct);
        }
      }
    }
  }

  const binCount = 15;
  if (returnsPct.length < 3) {
    return { risk, dailyReturnBins: [], weekendGapsPct };
  }
  const minR = Math.min(...returnsPct, -3);
  const maxR = Math.max(...returnsPct, 3);
  const bound = Math.max(Math.abs(minR), Math.abs(maxR), 1.5);
  const step = (2 * bound) / binCount;
  const var95 = risk.parametricVar95Pct ? risk.parametricVar95Pct.toNumber() / Math.sqrt(65.5 / 24) : 2.5;
  const var99 = risk.parametricVar99Pct ? risk.parametricVar99Pct.toNumber() / Math.sqrt(65.5 / 24) : 3.5;

  const counts = new Array<number>(binCount).fill(0);
  for (const r of returnsPct) {
    const idx = Math.max(0, Math.min(binCount - 1, Math.floor((r + bound) / step)));
    counts[idx] = (counts[idx] ?? 0) + 1;
  }

  const dailyReturnBins = counts.map((count, i) => {
    const lo = -bound + i * step;
    const mid = lo + step / 2;
    return {
      label: `${mid >= 0 ? "+" : ""}${mid.toFixed(1)}%`,
      midPct: mid,
      count,
      isTail95: Math.abs(mid) >= var95,
      isTail99: Math.abs(mid) >= var99
    };
  });

  return { risk, dailyReturnBins, weekendGapsPct };
}

export function computeHedgeBandAndCarry(params: {
  lpCapitalUsd: number;
  spotUsd: number;
  rangeHalfPct: number;
  fundingRatePctPerPeriod: number;
  intervalHours: number;
  costBpsOneWay: number;
  riskAversionLambda: number;
  borrowCostAprPct: number;
  unmappedCadence: boolean;
}) {
  const spot = Math.max(0.01, params.spotUsd);
  const cap = Math.max(100, params.lpCapitalUsd);
  const s0 = toDec(spot).sqrt();
  const sa = toDec(spot * (1 - params.rangeHalfPct / 100)).sqrt();
  const sb = toDec(spot * (1 + params.rangeHalfPct / 100)).sqrt();
  const liq = clmmLiquidityFromUsd(cap, s0, sa, sb);
  const dg = clmmDeltaGamma(liq, s0, sa, sb);

  const carry = deltaHedgeCarrySummary({
    lpDeltaBase: dg.delta,
    spotUsd: spot,
    lpCapitalUsd: cap,
    fundingRatePct: params.fundingRatePctPerPeriod,
    intervalHours: params.intervalHours,
    shortPerp: true,
    borrowOrMarginCostAprPct: params.borrowCostAprPct,
    unmappedCadence: params.unmappedCadence
  });

  const ww = whalleyWilmottBand({
    costRate: toDec(params.costBpsOneWay).div(10_000),
    gamma: dg.gamma,
    riskAversion: Math.max(1e-8, params.riskAversionLambda),
    spotPrice: spot
  });

  const fundingAnn = fundingSimpleAprAndCompoundedApy(
    params.fundingRatePctPerPeriod,
    params.intervalHours
  );

  return {
    deltaBase: dg.delta.toNumber(),
    gamma: dg.gamma.toNumber(),
    hedgeNotionalUsd: carry.hedgeNotionalUsd.toNumber(),
    hedgeRatioPct: carry.hedgeRatioOfLpCapital.mul(100).toNumber(),
    dailyCarryUsd: carry.dailyCarryUsd.toNumber(),
    carryAprOnLpPct: carry.carryAprOnLpCapitalPct.toNumber(),
    carryApyOnLpPct: carry.carryApyOnLpCapitalPct.toNumber(),
    grossSimpleAprPct: fundingAnn.simpleAprPct.toNumber(),
    grossCompoundedApyPct: fundingAnn.compoundedApyPct.toNumber(),
    deltaHalfWidthBase: ww.deltaHalfWidth.toNumber(),
    notionalHalfWidthUsd: ww.notionalHalfWidthUsd.toNumber(),
    priceMoveToRebalanceUsd: ww.priceMoveToRebalanceUsd?.toNumber() ?? null,
    priceMoveToRebalancePct:
      ww.priceMoveToRebalanceUsd && spot > 0
        ? (ww.priceMoveToRebalanceUsd.toNumber() / spot) * 100
        : null,
    deltaBandPctOfHedge: dg.delta.gt(0)
      ? ww.deltaHalfWidth.div(dg.delta).mul(100).toNumber()
      : 0
  };
}

/** Run @tickproof/quant's deterministic `classifyPoolHygiene` with optional synthetic TLV 26 paused override. */
export function evaluateSimulatedHygiene(
  pool: PoolDetail,
  simulatePaused: boolean
): HygieneDecision {
  const rpc = pool.rpc_state;
  const dec0 = rpc?.dec0 ?? pool.base_token.decimals ?? 8;
  const dec1 = rpc?.dec1 ?? pool.quote_token.decimals ?? 6;
  const mint0 = rpc?.mint0 ?? pool.base_token.address;
  const mint1 = rpc?.mint1 ?? pool.quote_token.address;

  const ref0 =
    mint0 === pool.base_token.address
      ? (pool.base_token.ref_price_usd ?? pool.cg_spot_ref_usd)
      : pool.quote_token.ref_price_usd;
  const ref1 =
    mint1 === pool.quote_token.address
      ? pool.quote_token.ref_price_usd
      : (pool.base_token.ref_price_usd ?? pool.cg_spot_ref_usd);

  const rawM0 =
    rpc?.token2022_mint0?.scaled_ui_amount?.active_multiplier ??
    (mint0 === pool.base_token.address ? pool.scaled_ui_multiplier : null) ??
    1;
  const rawM1 =
    rpc?.token2022_mint1?.scaled_ui_amount?.active_multiplier ??
    (mint1 === pool.base_token.address ? pool.scaled_ui_multiplier : null) ??
    1;
  const m0 = Number.isFinite(rawM0) && rawM0 > 0 ? rawM0 : 1;
  const m1 = Number.isFinite(rawM1) && rawM1 > 0 ? rawM1 : 1;

  const v0Usd =
    rpc &&
    rpc.vault0_raw !== null &&
    /^\d+$/.test(rpc.vault0_raw) &&
    ref0 !== null &&
    ref0 > 0
      ? toDec(rpc.vault0_raw).div(toDec(10).pow(dec0)).mul(m0).mul(ref0)
      : null;
  const v1Usd =
    rpc &&
    rpc.vault1_raw !== null &&
    /^\d+$/.test(rpc.vault1_raw) &&
    ref1 !== null &&
    ref1 > 0
      ? toDec(rpc.vault1_raw).div(toDec(10).pow(dec1)).mul(m1).mul(ref1)
      : null;

  const isReversed = Boolean(rpc?.is_reversed_orientation);
  const rawOtherVault = rpc ? (isReversed ? rpc.vault1_raw : rpc.vault0_raw) : null;
  const otherVaultRaw =
    rawOtherVault !== null && /^\d+$/.test(rawOtherVault) ? rawOtherVault : null;
  const otherSupplyRaw = rpc
    ? isReversed
      ? (rpc.token2022_mint1?.supply_raw ?? null)
      : (rpc.token2022_mint0?.supply_raw ?? null)
    : null;

  // Never fall through to 2x single-anchor on partial-null dual-ref RPC vaults (P0-05 / RedTeam F-01)
  const partialNullDualRef =
    rpc !== null && pool.hygiene.both_ref_priced && (v0Usd === null || v1Usd === null);
  const bothNullVaults = rpc !== null && rpc.vault0_raw === null && rpc.vault1_raw === null;
  const rpcVaultsUsable = rpc !== null && !partialNullDualRef && !bothNullVaults;

  const actualPaused = Boolean(
    rpc?.token2022_mint0?.pausable?.paused || rpc?.token2022_mint1?.pausable?.paused
  );

  const hasIssuerControls = Boolean(
    rpc?.token2022_mint0?.mint_authority ||
      rpc?.token2022_mint0?.freeze_authority ||
      rpc?.token2022_mint0?.permanent_delegate ||
      rpc?.token2022_mint0?.transfer_hook ||
      rpc?.token2022_mint1?.mint_authority ||
      rpc?.token2022_mint1?.freeze_authority
  );

  const tFee0 = rpc?.token2022_mint0?.transfer_fee_config?.newer_transfer_fee.transfer_fee_basis_points ?? 0;
  const tFee1 = rpc?.token2022_mint1?.transfer_fee_config?.newer_transfer_fee.transfer_fee_basis_points ?? 0;

  return classifyPoolHygiene({
    mint0,
    mint1,
    poolKind: rpc?.protocol === "meteora_dlmm" ? "DLMM" : "CLMM",
    reportedTvlUsd: pool.reserve_in_usd,
    vol24hUsd: pool.volume_24h_usd,
    createdAtUtc: pool.created_at_utc,
    referenceTsUtc: pool.hygiene.reference_ts_utc,
    vault0RefUsd: v0Usd,
    vault1RefUsd: v1Usd,
    bothRefPriced: pool.hygiene.both_ref_priced,
    rpcAvailable: rpcVaultsUsable,
    uniqueTraders24h: pool.hygiene.unique_traders_24h,
    buyers24h: pool.transactions_24h?.buyers ?? null,
    otherVaultRaw,
    otherSupplyRaw,
    isPaused: actualPaused || simulatePaused,
    hasIssuerControls,
    transferFeeBps: Math.max(tFee0, tFee1),
    activeLiquidityRaw: rpc?.protocol === "meteora_dlmm" ? null : (rpc?.active_liquidity_raw ?? null)
  });
}

/** Compute CPMM x*y=k sanity impact for pre-trade comparison in View 4 (CP-10). */
export function computeCpmmSanityQuote(params: {
  pool: PoolDetail;
  tradeSizeUsd: number;
  grossFeeBps: number;
}) {
  const tvl = Math.max(100, params.pool.reserve_in_usd);
  const spot = params.pool.price_usd > 0 ? params.pool.price_usd : 1;
  // Balanced full-range CPMM reserves matching total reported TVL
  const reserveQuoteUsd = tvl / 2;
  const reserveBase = reserveQuoteUsd / spot;
  const res = cpmmSwapExactIn(
    reserveQuoteUsd,
    reserveBase,
    Math.max(1, params.tradeSizeUsd),
    toDec(params.grossFeeBps).div(10_000)
  );
  return {
    amountOutBase: res.amountOut.toNumber(),
    totalBps: res.totalBps.toNumber(),
    feeBps: res.feeBps.toNumber(),
    impactBps: res.impactBps.toNumber(),
    execPriceUsd: res.execPrice.gt(0) ? toDec(1).div(res.execPrice).toNumber() : spot
  };
}

/** Compute live canonical JCS JSON, SHA-256 hex, and exact 86B SPL Memo v2 payload via @tickproof/quant. */
export async function buildCanonicalReceipt(
  payload: Record<string, unknown>,
  poolAddress: string
): Promise<{
  canonicalJson: string;
  sha256Hex: string;
  memo: string;
  memoByteLength: number;
  programId: string;
  poolPrefix: string;
}> {
  const jcs = canonicalizeJson(payload);
  const hash = await canonicalReceiptSha256(payload);
  const memoObj = buildSplMemoPayload(hash, poolAddress);
  return {
    canonicalJson: jcs,
    sha256Hex: hash,
    memo: memoObj.memo,
    memoByteLength: memoObj.byteLength,
    programId: memoObj.programId,
    poolPrefix: memoObj.poolPrefix
  };
}

export { lookupFundingIntervalHours };
