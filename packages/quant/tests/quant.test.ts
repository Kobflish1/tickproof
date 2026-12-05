import { describe, expect, it } from "vitest";
import {
  CANONICAL_USDC_MINT,
  CANONICAL_WSOL_MINT,
  D,
  EXCHANGE_FUNDING_INTERVAL_HOURS,
  MAX_CLMM_TICK,
  MIN_CLMM_TICK,
  ONE,
  ZERO,
  activeScaledUiMultiplier,
  alignTick,
  ar1HalfLife,
  breakEvenSigma,
  buildSplMemoPayload,
  canonicalReceiptSha256,
  canonicalizeJson,
  classifyPoolHygiene,
  clmmBuyCostBps,
  clmmCapitalEfficiency,
  clmmDeltaGamma,
  clmmLiquidityFromUsd,
  clmmReserves,
  clmmSingleTickSwapRaw,
  clmmValueAndIl,
  clmmVenueCrossoverQuote,
  computeXstockBasis,
  continuousLvrDaily,
  cpmmSwapExactIn,
  deltaHedgeCarrySummary,
  dlmmBinIdToPrice,
  equityMaxDdAndDownsideVar,
  fundingSimpleAprAndCompoundedApy,
  getNyseSessionStatus,
  liquidityScaleFactor,
  lookupFundingIntervalHours,
  meteoraDlmmFeeBps,
  mmrPoissonTradeProb,
  nyseWeekendGapRisk,
  orcaWhirlpoolNetLpFeeBps,
  poolLiquidityRawToHuman,
  priceToTick,
  psrVariance,
  raydiumClmmFeeBreakdown,
  raydiumClmmNetLpFeeBps,
  realizedVolEstimators,
  replayClmmOhlcv,
  resolvePoolOrientation,
  scaledPhantomPremiumBps,
  scaledUiPrice,
  sharpeAndSortino,
  sqrtPriceX64ToHumanPrice,
  sqrtPriceX64ToRawRatio,
  tickToPrice,
  toBigIntStrict,
  toDec,
  token2022UiAmountFloor,
  vaultUsdInvarianceCheck,
  whalleyWilmottBand,
  type OhlcvCandle,
} from "../src/index.js";

function expectClose(actual: { minus: (b: unknown) => { abs: () => { toNumber: () => number } } }, expected: string | number, tol = 1e-12) {
  const diff = actual.minus(new D(expected)).abs().toNumber();
  expect(diff).toBeLessThanOrEqual(tol);
}

describe("decimal.ts — strict precision-50 ingestion (BR-07)", () => {
  it("rejects unsafe JS numbers above MAX_SAFE_INTEGER", () => {
    expect(() => toDec(4324071897080007168)).toThrow(RangeError);
    expect(() => toDec(Number.NaN)).toThrow(RangeError);
    expect(() => toDec(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => toDec("")).toThrow(RangeError);
    expect(() => toDec("NaN")).toThrow(RangeError);
  });

  it("preserves exact u128 strings and bigints without float64 truncation", () => {
    const raw = "4324071897080007168";
    expect(toDec(raw).toFixed(0)).toBe(raw);
    expect(toDec(4324071897080007168n).toFixed(0)).toBe(raw);
    expect(toBigIntStrict(raw)).toBe(4324071897080007168n);
    // Reject float string
    expect(() => toBigIntStrict("123.45")).toThrow(RangeError);
  });
});

describe("clmm.ts — G01 exact identities, odd sqrt(10) scaling, orientation & CP-07/CP-10", () => {
  it("m01-m07 TSLAx [16, 25] exact rational CLMM identities", () => {
    const L = clmmLiquidityFromUsd(10000, 20, 16, 25);
    expect(L.toString()).toBe("1250");

    const r0 = clmmReserves(L, 20, 16, 25);
    expect(r0.baseX.toString()).toBe("12.5");
    expect(r0.quoteY.toString()).toBe("5000");
    expect(r0.baseX.mul(400).plus(r0.quoteY).toString()).toBe("10000");

    const k = clmmCapitalEfficiency(20, 16, 25);
    expect(k.toString()).toBe("5");

    const up = clmmValueAndIl(L, 20, 25, 16, 25);
    expect(up.ilUsd.toString()).toBe("-1562.5");
    expect(up.vLp.toString()).toBe("11250");
    expect(up.vHodl.toString()).toBe("12812.5");

    const dn = clmmValueAndIl(L, 20, 16, 16, 25);
    expect(dn.ilUsd.toString()).toBe("-1000");
    expect(dn.vLp.toString()).toBe("7200");
    expect(dn.vHodl.toString()).toBe("8200");

    const dg = clmmDeltaGamma(L, 20, 16, 25);
    expect(dg.inRange).toBe(true);
    expect(dg.delta.toString()).toBe("12.5");
    expect(dg.gamma.toString()).toBe("-0.078125");

    // Continuous LVR Theorem 1 identity: (L * s0 * sigma^2) / 4 == (sigma^2 / 8) * k * v0
    const lvrAnnual = continuousLvrDaily(L, 20, "0.40", 16, 25, 1);
    const rhs = new D("0.40").pow(2).div(8).mul(k).mul(10000);
    expect(lvrAnnual.eq(rhs)).toBe(true);
    expect(lvrAnnual.toString()).toBe("1000");
  });

  it("secondary exact rational [9, 11] s0=10 v0=2100 -> L=1100, IL=-110 symmetric", () => {
    const L = clmmLiquidityFromUsd(2100, 10, 9, 11);
    expect(L.toString()).toBe("1100");
    expect(clmmValueAndIl(L, 10, 11, 9, 11).ilUsd.toString()).toBe("-110");
    expect(clmmValueAndIl(L, 10, 9, 9, 11).ilUsd.toString()).toBe("-110");
  });

  it("guards V_HODL(0) == 0 -> IL=0 (zero NaN) and dead pool s1 == 0 -> -100% total return", () => {
    // Zero deposit / zero L
    const z = clmmValueAndIl(0, 20, 0, 16, 25);
    expect(z.vHodl.eq(ZERO)).toBe(true);
    expect(z.ilUsd.eq(ZERO)).toBe(true);
    expect(z.ilRel.eq(ZERO)).toBe(true);
    expect(z.totalReturnPct.eq(ZERO)).toBe(true);
    expect(z.isDeadPool).toBe(false);

    // 100% base-asset deposit (s0 <= sa) moving to dead pool s1 == 0 => V_HODL == 0!
    const allBase = clmmValueAndIl(1250, 16, 0, 16, 25);
    expect(allBase.vHodl.eq(ZERO)).toBe(true);
    expect(allBase.ilUsd.eq(ZERO)).toBe(true);
    expect(allBase.ilRel.eq(ZERO)).toBe(true);
    expect(allBase.totalReturnPct.toString()).toBe("-100");
    expect(allBase.isDeadPool).toBe(true);

    // In-range deposit moving to dead pool s1 == 0
    const dead = clmmValueAndIl(1250, 20, 0, 16, 25);
    expect(dead.vLp.eq(ZERO)).toBe(true);
    expect(dead.vHodl.toString()).toBe("5000");
    expect(dead.ilUsd.toString()).toBe("-5000");
    expect(dead.ilPct.toString()).toBe("-100");
    expect(dead.totalReturnPct.toString()).toBe("-100");
    expect(dead.isDeadPool).toBe(true);
  });

  it("handles even (8+6=14) and odd (9+6=15) decimal sums via exact sqrt(10) (BR-08)", () => {
    expect(liquidityScaleFactor(8, 6).toString()).toBe("10000000");
    const oddScale = liquidityScaleFactor(9, 6);
    expectClose(oddScale.pow(2), "1000000000000000", 1e-25);
    const lHumanSpyx = poolLiquidityRawToHuman("4280975837197", 8, 6);
    expect(lHumanSpyx.toString()).toBe("428097.5837197");
    const lHumanSol = poolLiquidityRawToHuman("141647616201564", 9, 6);
    expectClose(lHumanSol.mul(oddScale), "141647616201564", 1e-20);
  });

  it("decodes sqrtPriceX64 with dynamic orientation including reversed MONERO/SOL", () => {
    const pSol = sqrtPriceX64ToHumanPrice("4334183922019900499", 9, 6);
    expectClose(pSol, "55.204595", 1e-5);
    const pInv = sqrtPriceX64ToHumanPrice("4334183922019900499", 9, 6, { invert: true });
    expectClose(pSol.mul(pInv), 1, 1e-35);

    const oriNormal = resolvePoolOrientation(
      "So11111111111111111111111111111111111111112",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
    );
    expect(oriNormal.inverted).toBe(false);
    expect(oriNormal.quoteSide).toBe(1);

    const oriMonero = resolvePoolOrientation(
      "So11111111111111111111111111111111111111112",
      "4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ"
    );
    expect(oriMonero.inverted).toBe(true);
    expect(oriMonero.baseSide).toBe(1);
    expect(oriMonero.quoteSide).toBe(0);
  });

  it("CP-07 clmmSingleTickSwapRaw & SPYx/USDC 10bps vs 1bps venue crossover", () => {
    const q01 = clmmSingleTickSwapRaw({
      lRaw: "140000000000000",
      sqrtPriceRaw: "0.25",
      amountInRaw: "1000000000000",
      feeRate: "0.0004",
      zeroForOne: true,
      vaultOutRaw: "1000000000000000",
    });
    expect(q01.vaultExhausted).toBe(false);
    const expectedOut = new D("8746500000000000000000000").div(new D("140249900000000"));
    expectClose(q01.amountOutRaw, expectedOut.toString(), 1e-20);

    const q10 = clmmSingleTickSwapRaw({
      lRaw: "140000000000000",
      sqrtPriceRaw: "0.25",
      amountInRaw: "62500000000",
      feeRate: "0.0004",
      zeroForOne: false,
      vaultOutRaw: "1000000000000000",
    });
    expect(q10.sqrtPriceNextRaw.toString()).toBe("0.25044625");

    // Vault exhaustion clamp
    const capped = clmmSingleTickSwapRaw({
      lRaw: "140000000000000",
      sqrtPriceRaw: "0.25",
      amountInRaw: "1000000000000",
      feeRate: "0.0004",
      zeroForOne: true,
      vaultOutRaw: "1000",
    });
    expect(capped.vaultExhausted).toBe(true);
    expect(capped.amountOutRaw.toString()).toBe("1000");

    // m14_spyx_crossover_sign_flip_100k
    const cross = clmmVenueCrossoverQuote("11572143.70", "0.001", "10244756.42", "0.0001");
    expect(cross).not.toBeNull();
    expectClose(cross!.crossoverQuote, "80470.7884", 1e-2);
    expectClose(cross!.costAtCrossoverBps, "78.9206", 1e-2);

    // Below crossover ($10k): 1bps pool #2 wins; above crossover ($100k): 10bps pool #1 wins!
    expect(clmmBuyCostBps("10244756.42", "0.0001", "10000").lt(clmmBuyCostBps("11572143.70", "0.001", "10000"))).toBe(true);
    expect(clmmBuyCostBps("11572143.70", "0.001", "100000").lt(clmmBuyCostBps("10244756.42", "0.0001", "100000"))).toBe(true);

    // Strictly dominating venue returns null
    expect(clmmVenueCrossoverQuote("12000000", "0.0001", "10000000", "0.001")).toBeNull();
  });

  it("CP-10 cpmmSwapExactIn exact decomposition identity", () => {
    const res = cpmmSwapExactIn("100000", "5500000", "1000", "0.0025");
    expectClose(res.totalBps, "123.51790886", 1e-6);
    expectClose(res.feeBps.plus(res.impactBps), res.totalBps.toString(), 1e-30);
    expect(cpmmSwapExactIn("100000", "5500000", "0", "0.0025").amountOut.eq(ZERO)).toBe(true);
  });

  it("tickToPrice, priceToTick, alignTick & dlmmBinIdToPrice round-trip cleanly", () => {
    const p = tickToPrice(19889, 8, 6);
    expect(priceToTick(p, 8, 6)).toBe(19889);
    expect(alignTick(19889, 10, "floor")).toBe(19880);
    expect(alignTick(19889, 10, "ceil")).toBe(19890);
    expect(alignTick(19889, 10, "nearest")).toBe(19890);
    expectClose(dlmmBinIdToPrice(-2897, 10, 9, 6), "55.268483", 1e-2);
    expect(sqrtPriceX64ToRawRatio((1n << 64n).toString()).eq(ONE)).toBe(true);
  });

  it("P0-10: priceToTick(tickToPrice(t, d0, d1), d0, d1) === t without off-by-one across live & boundary ticks", () => {
    const ticks = [
      MIN_CLMM_TICK,
      -85099,
      -8949,
      -1,
      0,
      1,
      10,
      100,
      1000,
      2799, // live NVDAx/USDC tick
      13980,
      18725,
      19859,
      19868,
      50000,
      100000,
      MAX_CLMM_TICK,
    ];
    for (const [d0, d1] of [
      [0, 0],
      [8, 6], // xStocks / USDC (includes live NVDAx tick 2799)
      [9, 6], // SOL / USDC
    ] as const) {
      for (const t of ticks) {
        const p = tickToPrice(t, d0, d1);
        expect(priceToTick(p, d0, d1)).toBe(t);
      }
    }
    // Extreme prices clamp safely inside [MIN_CLMM_TICK, MAX_CLMM_TICK]
    expect(priceToTick("1e-30", 8, 6)).toBe(MIN_CLMM_TICK);
    expect(priceToTick("1e30", 8, 6)).toBe(MAX_CLMM_TICK);
  });

  it("P1-07: clmmSingleTickSwapRaw returns totalCostBps=10000 & vaultExhausted=true on zero liquidity with amt>0", () => {
    const zeroLiq = clmmSingleTickSwapRaw({
      lRaw: "0",
      sqrtPriceRaw: "0.25",
      amountInRaw: "1000",
      feeRate: "0.0004",
      zeroForOne: true,
      vaultOutRaw: "1000000",
    });
    expect(zeroLiq.amountOutRaw.eq(ZERO)).toBe(true);
    expect(zeroLiq.vaultExhausted).toBe(true);
    expect(zeroLiq.totalCostBps.toString()).toBe("10000");
    expect(zeroLiq.feeBps.toString()).toBe("4");
    expect(zeroLiq.impactBps.toString()).toBe("9996");
    expect(zeroLiq.sqrtPriceNextRaw.toString()).toBe("0.25");

    // Zero input amount keeps totalCostBps=0 and vaultExhausted=false
    const zeroAmt = clmmSingleTickSwapRaw({
      lRaw: "0",
      sqrtPriceRaw: "0.25",
      amountInRaw: "0",
      feeRate: "0.0004",
      zeroForOne: true,
      vaultOutRaw: "1000000",
    });
    expect(zeroAmt.vaultExhausted).toBe(false);
    expect(zeroAmt.totalCostBps.eq(ZERO)).toBe(true);
  });

  it("P1-07: clmmSingleTickSwapRaw clamps sqrtPriceNextRaw to vault-depletion boundary in both directions", () => {
    // zeroForOne=true: price falls, s_clamped = s - vaultOut / L (strictly > uncapped sNext)
    const uncapped01 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "100000",
      feeRate: "0",
      zeroForOne: true,
      vaultOutRaw: "1000000000",
    });
    const capped01 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "100000",
      feeRate: "0",
      zeroForOne: true,
      vaultOutRaw: "50000", // s_clamped = 2 - 50000/100000 = 1.5
    });
    expect(capped01.vaultExhausted).toBe(true);
    expect(capped01.amountOutRaw.toString()).toBe("50000");
    expect(capped01.sqrtPriceNextRaw.toString()).toBe("1.5");
    expect(capped01.sqrtPriceNextRaw.gt(uncapped01.sqrtPriceNextRaw)).toBe(true);
    expect(capped01.sqrtPriceNextRaw.lt(new D("2"))).toBe(true);

    // zeroForOne=false: price rises, s_clamped = (L * s) / (L - vaultOut * s) (strictly < uncapped sNext)
    const uncapped10 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "400000",
      feeRate: "0",
      zeroForOne: false,
      vaultOutRaw: "1000000000",
    });
    const capped10 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "400000",
      feeRate: "0",
      zeroForOne: false,
      vaultOutRaw: "10000", // s_clamped = (100000*2)/(100000 - 10000*2) = 200000/80000 = 2.5
    });
    expect(capped10.vaultExhausted).toBe(true);
    expect(capped10.amountOutRaw.toString()).toBe("10000");
    expect(capped10.sqrtPriceNextRaw.toString()).toBe("2.5");
    expect(capped10.sqrtPriceNextRaw.lt(uncapped10.sqrtPriceNextRaw)).toBe(true);
    expect(capped10.sqrtPriceNextRaw.gt(new D("2"))).toBe(true);

    // Empty output vault (vaultOut=0) leaves sqrtPriceNextRaw pinned at s and totalCostBps=10000
    const empty01 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "1000",
      feeRate: "0.001",
      zeroForOne: true,
      vaultOutRaw: "0",
    });
    expect(empty01.vaultExhausted).toBe(true);
    expect(empty01.sqrtPriceNextRaw.toString()).toBe("2");
    expect(empty01.totalCostBps.toString()).toBe("10000");

    const empty10 = clmmSingleTickSwapRaw({
      lRaw: "100000",
      sqrtPriceRaw: "2",
      amountInRaw: "1000",
      feeRate: "0.001",
      zeroForOne: false,
      vaultOutRaw: "0",
    });
    expect(empty10.vaultExhausted).toBe(true);
    expect(empty10.sqrtPriceNextRaw.toString()).toBe("2");
    expect(empty10.totalCostBps.toString()).toBe("10000");
  });
});

describe("fees.ts — 3-DEX exact on-chain fee decoders (BR-09)", () => {
  it("Raydium CLMM 10 bps & 1 bps pools yield 8.4 and 0.84 net LP bps", () => {
    expect(raydiumClmmNetLpFeeBps(1000, 120000, 40000).toString()).toBe("8.4");
    expect(raydiumClmmNetLpFeeBps(100, 120000, 40000).toString()).toBe("0.84");
    const bd = raydiumClmmFeeBreakdown(1000, 120000, 40000, 0);
    expect(bd.lpShare.toString()).toBe("0.84");
    expect(bd.protocolFeeBps.toString()).toBe("1.2");
    expect(bd.fundFeeBps.toString()).toBe("0.4");
  });

  it("Orca Whirlpool SOL/USDC yields exact 3.48 net LP bps", () => {
    expect(orcaWhirlpoolNetLpFeeBps(400, 1300).toString()).toBe("3.48");
  });

  it("Meteora DLMM base + variable fee + 3 decay regimes", () => {
    // Active (dt < filter_period=30)
    const active = meteoraDlmmFeeBps({
      baseFactor: 10000,
      binStep: 10,
      powerFactor: 0,
      variableFeeControl: 40000,
      volatilityAccumulator: 10636,
      filterPeriod: 30,
      decayPeriod: 600,
      reductionFactor: 5000,
      elapsedSeconds: 5,
      protocolShare: 1000,
    });
    expect(active.decayState).toBe("ACTIVE");
    expect(active.baseFeeBps.toString()).toBe("10");
    // ceil(452497984000000 / 1e11) = 4525
    expect(active.variableFee1e9).toBe(4525n);
    expect(active.netLpFeeBps.toString()).toBe("9.040725");

    // Step decayed (30 <= dt < 600): va_eff = floor(10636 * 5000 / 10000) = 5318 -> var_num is 1/4!
    const step = meteoraDlmmFeeBps({
      baseFactor: 10000,
      binStep: 10,
      powerFactor: 0,
      variableFeeControl: 40000,
      volatilityAccumulator: 10636,
      filterPeriod: 30,
      decayPeriod: 600,
      reductionFactor: 5000,
      elapsedSeconds: 120,
      protocolShare: 1000,
    });
    expect(step.decayState).toBe("STEP_DECAYED");
    expect(step.volatilityAccumulatorEffective).toBe(5318n);
    expect(step.variableFee1e9).toBe(1132n);

    // Fully decayed (dt >= 600): va_eff = 0
    const decayed = meteoraDlmmFeeBps({
      baseFactor: 10000,
      binStep: 4,
      powerFactor: 0,
      variableFeeControl: 120000,
      volatilityAccumulator: 46401,
      filterPeriod: 30,
      decayPeriod: 600,
      reductionFactor: 5000,
      elapsedSeconds: 600,
      protocolShare: 1000,
    });
    expect(decayed.decayState).toBe("DECAYED_ZERO");
    expect(decayed.variableFee1e9).toBe(0n);
    expect(decayed.netLpFeeBps.toString()).toBe("3.6");
  });
});

describe("lvr.ts — SPYx/USDC 3-level trap sign flip, MMR 400ms & vol guards (BR-11, CP-01)", () => {
  it("reproduces exact SPYx/USDC 4-level yield trap & sign flip (+15.70% vs -1.16% live, +15.74% vs -1.14% at s0=27)", () => {
    const vol1 = new D("535500");
    const tvl1 = new D("1929000");
    const vol2 = new D("2633000");
    const tvl2 = new D("239400");
    const turnoverRatio = vol2.div(tvl2).div(vol1.div(tvl1));
    expectClose(turnoverRatio, "39.61863107816226", 1e-10);

    const feeRate1 = raydiumClmmNetLpFeeBps(1000, 120000, 40000).div(10000);
    const feeRate2 = raydiumClmmNetLpFeeBps(100, 120000, 40000).div(10000);
    const fee1 = vol1.mul(feeRate1);
    const fee2 = vol2.mul(feeRate2);
    expect(fee1.toString()).toBe("449.82");
    expect(fee2.toString()).toBe("221.172");
    expect(fee1.minus(fee2).toString()).toBe("228.648");

    const l1 = poolLiquidityRawToHuman("4280975837197", 8, 6);
    const l2 = poolLiquidityRawToHuman("3791045828739", 8, 6);
    const yieldPerLRatio = fee1.div(l1).div(fee2.div(l2));
    expectClose(yieldPerLRatio, "1.80104628544442", 1e-10);

    // Live RPC spots
    const s1 = new D("730.705006").sqrt();
    const s2 = new D("730.272935").sqrt();
    const lu1 = clmmLiquidityFromUsd(10000, s1, "26.5", "27.5");
    const lu2 = clmmLiquidityFromUsd(10000, s2, "26.5", "27.5");
    const netDay1 = fee1.mul(lu1.div(l1.plus(lu1))).minus(continuousLvrDaily(lu1, s1, "0.18", "26.5", "27.5"));
    const netDay2 = fee2.mul(lu2.div(l2.plus(lu2))).minus(continuousLvrDaily(lu2, s2, "0.18", "26.5", "27.5"));
    const apr1 = netDay1.div(10000).mul(36500);
    const apr2 = netDay2.div(10000).mul(36500);
    expectClose(apr1, "15.70", 0.02);
    expectClose(apr2, "-1.16", 0.02);
    expect(apr1.gt(0) && apr2.lt(0)).toBe(true);

    // Break-even sigma
    const be1 = breakEvenSigma({ poolDailyNetFeeUsd: fee1, poolLiquidityHuman: l1, userLiquidityHuman: lu1, sSpot: s1 }).mul(100);
    const be2 = breakEvenSigma({ poolDailyNetFeeUsd: fee2, poolLiquidityHuman: l2, userLiquidityHuman: lu2, sSpot: s2 }).mul(100);
    expectClose(be1, "23.55", 0.01);
    expectClose(be2, "17.52", 0.01);

    // Common s0 = 27
    const luCommon = clmmLiquidityFromUsd(10000, 27, "26.5", "27.5");
    const apr1c = fee1.mul(luCommon.div(l1.plus(luCommon))).minus(continuousLvrDaily(luCommon, 27, "0.18", "26.5", "27.5")).div(10000).mul(36500);
    const apr2c = fee2.mul(luCommon.div(l2.plus(luCommon))).minus(continuousLvrDaily(luCommon, 27, "0.18", "26.5", "27.5")).div(10000).mul(36500);
    expectClose(apr1c, "15.74191228846253", 1e-10);
    expectClose(apr2c, "-1.13817280429669", 1e-10);

    // MMR 400ms Poisson P_trade (linear gamma & exact -ln(1-f))
    const p1 = mmrPoissonTradeProb("0.001", "0.18");
    const p2 = mmrPoissonTradeProb("0.0001", "0.18");
    expectClose(p1, "0.014132", 1e-5);
    expectClose(p2, "0.125374", 1e-5);
    expectClose(p2.div(p1), "8.87163604316009", 1e-8);

    const p1Exact = mmrPoissonTradeProb("0.001", "0.18", { exactLogSpread: true });
    expect(p1Exact.lt(p1)).toBe(true); // -ln(1-f) > f => slightly lower trade prob
  });

  it("replays OHLCV candles with dilution and guards realizedVolEstimators against Low <= 0", () => {
    const candles: OhlcvCandle[] = [
      [1700000000, 730, 732, 729, 731, 20000],
      [1700003600, 731, 733, 730, 730.5, 25000],
      [1700007200, 730.5, 731, 728, 729.5, 30000],
      [1700010800, 729.5, 731.5, 729, 730.7, 22000],
    ];
    const replay = replayClmmOhlcv({
      candles,
      depositUsd: 10000,
      priceLower: "702.25",
      priceUpper: "756.25",
      poolLiquidityHuman: "428097.5837197",
      netLpFeeRate: "0.00084",
      grossTradeFeeRate: "0.001",
      sigmaAnnual: "0.18",
    });
    expect(replay.barCount).toBe(4);
    expect(replay.timeInRangeFrac.toString()).toBe("1");
    expect(replay.cumFeeUsd.gt(0)).toBe(true);
    expect(replay.cumLvrUsd.gt(0)).toBe(true);
    expect(replay.userShareDiluted.lt(new D("0.03"))).toBe(true);

    // Guard against Low_t <= 0 and N < 2
    const badCandles: OhlcvCandle[] = [
      [1700000000, 100, 105, 0, 102, 1000],
      [1700003600, 102, 106, -5, 104, 1000],
      [1700007200, 104, 108, 101, 107, 1000],
    ];
    const vBad = realizedVolEstimators(badCandles, 8760);
    expect(vBad.validBars).toBe(1);
    expect(vBad.rejectedBars).toBe(2);
    expect(vBad.closeToClose).toBeNull();
    expect(vBad.parkinson).toBeNull();
    expect(vBad.rogersSatchell).toBeNull();

    const vGood = realizedVolEstimators(candles, 8760);
    expect(vGood.validBars).toBe(4);
    expect(vGood.closeToClose?.gt(0)).toBe(true);
    expect(vGood.parkinson?.gt(0)).toBe(true);
    expect(vGood.rogersSatchell?.gte(0)).toBe(true);
  });

  it("P1-06: replayClmmOhlcv uses overlap midpoint on partial-overlap exits & preserves exact sClose on flat in-range bars", () => {
    // Wide range [100, 400] (sa=10, sb=20, full-band midpoint=15)
    // Bar 0: flat in-range at P=144 (sClose=12 exactly)
    // Bar 1: partial overlap at lower edge [79, 121], close=90 <= pa=100 -> overlap=[100, 121], sMid=(10+11)/2=10.5
    // Bar 2: partial overlap at upper edge [361, 441], close=420 >= pb=400 -> overlap=[361, 400], sMid=(19+20)/2=19.5
    const candles: OhlcvCandle[] = [
      [1700000000, "144", "144", "144", "144", "10000"],
      [1700086400, "110", "121", "79", "90", "10000"],
      [1700172800, "380", "441", "361", "420", "10000"],
    ];
    const replay = replayClmmOhlcv({
      candles,
      depositUsd: "10000",
      priceLower: "100",
      priceUpper: "400",
      poolLiquidityHuman: "100000",
      netLpFeeRate: "0.001",
      sigmaAnnual: "0.4",
      barSeconds: 86400,
      daysPerYear: 365,
      entryPrice: "144",
    });

    const lUser = replay.userLiquidityHuman;
    const sigmaSq = new D("0.4").mul("0.4");
    const denom = new D(4).mul(365);

    // Bar 0: flat in-range bar preserves exact sClose = 12 (RedTeam FLAW-03)
    const pt0 = replay.equityCurve[0]!;
    expect(pt0.inRangeFraction.toString()).toBe("1");
    const expectedLvr0 = lUser.mul(12).mul(sigmaSq).div(denom);
    expect(pt0.barLvrUsd.toString()).toBe(expectedLvr0.toString());

    // Bar 1: lower partial overlap [100, 121] -> frac = 21/42 = 0.5, sMid = 10.5 (strictly inside (10, 11), NOT 15!)
    const pt1 = replay.equityCurve[1]!;
    expect(pt1.inRangeFraction.toString()).toBe("0.5");
    const impliedSMid1 = pt1.barLvrUsd.mul(denom).div(lUser.mul(sigmaSq).mul(pt1.inRangeFraction));
    expectClose(impliedSMid1, "10.5", 1e-40);
    expect(impliedSMid1.gt(10) && impliedSMid1.lt(11)).toBe(true);
    const fullBandLvr1 = lUser.mul(15).mul(sigmaSq).div(denom).mul("0.5");
    expect(pt1.barLvrUsd.lt(fullBandLvr1)).toBe(true);

    // Bar 2: upper partial overlap [361, 400] -> frac = 39/80 = 0.4875, sMid = 19.5 (strictly inside (19, 20), NOT 15!)
    const pt2 = replay.equityCurve[2]!;
    expect(pt2.inRangeFraction.toString()).toBe("0.4875");
    const impliedSMid2 = pt2.barLvrUsd.mul(denom).div(lUser.mul(sigmaSq).mul(pt2.inRangeFraction));
    expectClose(impliedSMid2, "19.5", 1e-40);
    expect(impliedSMid2.gt(19) && impliedSMid2.lt(20)).toBe(true);
    const fullBandLvr2 = lUser.mul(15).mul(sigmaSq).div(denom).mul("0.4875");
    expect(pt2.barLvrUsd.gt(fullBandLvr2)).toBe(true);
  });
});

describe("rwa.ts — Token-2022 ScaledUiAmount, ROUND_FLOOR, USD invariance & NYSE 65.5h (BR-10, CP-02/06/08)", () => {
  it("NVDAx phantom drift (+40.13 -> +11.90 bps) & SPYx USD invariance (diff == 0) + ROUND_FLOOR", () => {
    const mSpyx = activeScaledUiMultiplier("1.0057321559499792", "1.007474126658766", 1793454300, 1796485527);
    expect(mSpyx.toString()).toBe("1.007474126658766");
    expect(scaledPhantomPremiumBps(mSpyx).toString()).toBe("74.74126658766");

    // Pre-effective returns previous multiplier
    const mPrev = activeScaledUiMultiplier("1.0057321559499792", "1.007474126658766", 1793454300, 1790000000);
    expect(mPrev.toString()).toBe("1.0057321559499792");

    // CP-08 ROUND_FLOOR check: 1294.27599099 * 1.007474126658766 = 1303.949573678059... -> 1303.94957367
    const floored = token2022UiAmountFloor("129427599099", 8, "1.007474126658766");
    expect(floored.toString()).toBe("1303.94957367");

    // CP-06 m15 USD invariance
    const inv = vaultUsdInvarianceCheck("129427599099", 8, "730.705006", "1.007474126658766");
    expectClose(inv.invariantDiffExact, 0, 1e-40);
    expect(inv.doubleCountErrUsd.gt(7068)).toBe(true);

    // Two-sided scaling check
    const twoSided = scaledUiPrice("100", "1.05", "1.05");
    expect(twoSided.toString()).toBe("100");

    // NVDAx basis decomp
    const nvdax = computeXstockBasis({
      poolRawPriceUsd: "133.092",
      refSpotUsd: "132.56",
      m0: "1.0028200945446666",
      roundTripFeeBps: 20,
    });
    expectClose(nvdax.naiveBasisBps, "40.13277006638503", 1e-9);
    expectClose(nvdax.trueBasisBps, "11.898270372351", 1e-9);
    expectClose(nvdax.phantomDividendBps, "28.200945446666", 1e-9);
    expect(nvdax.exceedsRoundTripFee).toBe(false);
  });

  it("NYSE session status handles Saturday 2026-12-05 (EST) and DST summer session deterministically", () => {
    const sat = getNyseSessionStatus("2026-12-05T15:45:00Z");
    expect(sat.status).toBe("WEEKEND_CLOSED");
    expect(sat.isDst).toBe(false);
    expect(sat.closureHours).toBe(65.5);
    expect(sat.nextOpenUtc).toBe("2026-12-07T14:30:00Z");

    const openEdt = getNyseSessionStatus("2026-07-08T15:00:00Z"); // Wed 11:00 EDT
    expect(openEdt.status).toBe("OPEN");
    expect(openEdt.isDst).toBe(true);
    expect(openEdt.closureHours).toBe(0);

    // 14 daily candles (~2 weekends)
    const startTs = Math.floor(Date.UTC(2026, 10, 2, 0, 0, 0) / 1000); // Mon Nov 2 2026
    const daily: OhlcvCandle[] = [];
    for (let i = 0; i < 21; i++) {
      const p = 100 + (i % 5) * 1.2 - (i % 7 === 0 ? 2.5 : 0);
      daily.push([startTs + i * 86400, p, p + 1, p - 1, p + 0.3, 100000]);
    }
    const gap = nyseWeekendGapRisk(daily);
    expect(gap.closureHours).toBe(65.5);
    expect(gap.sampleSizeWeekends).toBeGreaterThanOrEqual(2);
    expect(gap.lowSampleWarning).toBe(true);
    expect(gap.parametricCvar99Pct!.gt(gap.parametricVar99Pct!)).toBe(true);
    expect(gap.parametricVar99Pct!.gt(gap.parametricVar95Pct!)).toBe(true);
  });

  it("P1-05: activeScaledUiMultiplier aligns with SPL Token-2022 i64 spec at effectiveTs <= 0", () => {
    expect(activeScaledUiMultiplier("1.0", "1.05", 0, 100).toString()).toBe("1.05");
    expect(activeScaledUiMultiplier("1.0", "1.05", 0, 0).toString()).toBe("1.05");
    expect(activeScaledUiMultiplier("1.0", "1.05", -10, -5).toString()).toBe("1.05");
    expect(activeScaledUiMultiplier("1.0", "1.05", 0, -1).toString()).toBe("1");
    // Non-positive newMultiplier falls back to mOld
    expect(activeScaledUiMultiplier("1.0", "0", 0, 100).toString()).toBe("1");
  });

  it("P0-11: vaultUsdInvarianceCheck exact Decimal(50) floorDiff on live NVDAx & SPYx", () => {
    // Live NVDAx (GT base_token_price_usd = 132.51847843633297): raw crosses half-cent .705 vs ui_floor
    const nv = vaultUsdInvarianceCheck(
      "1502037095873",
      8,
      "132.51847843633297",
      "1.0028200945446666"
    );
    expect(nv.invariantDiffExact.eq(ZERO)).toBe(true);
    expect(nv.usdFromRaw.gt(new D("1990476.705"))).toBe(true);
    expect(nv.usdFromUiFloored.lt(new D("1990476.705"))).toBe(true);
    const nvFloorDiff = nv.usdFromRaw.minus(nv.usdFromUiFloored);
    expect(nvFloorDiff.toString()).toBe("0.0000012663667489225842145104332847367053639");

    // Live SPYx 10bps (GT base_token_price_usd)
    const spy = vaultUsdInvarianceCheck(
      "130951464503",
      8,
      "731.6063065416971914812928149494013767760225",
      "1.007474126658766"
    );
    expect(spy.invariantDiffExact.eq(ZERO)).toBe(true);
    const spyFloorDiff = spy.usdFromRaw.minus(spy.usdFromUiFloored);
    expect(spyFloorDiff.toString()).toBe("0.00000614580941743596246891119509706178771308");
  });
});

describe("perpHedge.ts — funding APR/APY, cadence table, Whalley-Wilmott & AR(1) guard (BR-12)", () => {
  it("computes Binance & Gate SOL perp simple APR and compounded APY from CoinGecko % units", () => {
    const binance = fundingSimpleAprAndCompoundedApy("0.008875", 8);
    expect(binance.fundingRateDecimalPerPeriod.toString()).toBe("0.00008875");
    expect(binance.simpleAprPct.toString()).toBe("9.718125");
    expectClose(binance.compoundedApyPct, "10.2055", 1e-3);

    const gate = fundingSimpleAprAndCompoundedApy("-0.02225", 8);
    expect(gate.simpleAprPct.toString()).toBe("-24.36375");
    expectClose(gate.compoundedApyPct, "-21.6250", 1e-3);

    expect(binance.simpleAprPct.minus(gate.simpleAprPct).toString()).toBe("34.081875");

    expect(lookupFundingIntervalHours("Hyperliquid (Futures)")).toMatchObject({ intervalHours: 1, unmapped: false });
    expect(lookupFundingIntervalHours("Binance (Futures)")).toMatchObject({ intervalHours: 8, unmapped: false });
    expect(lookupFundingIntervalHours("UnknownExoticDex")).toMatchObject({ intervalHours: 8, unmapped: true });

    const carry = deltaHedgeCarrySummary({
      lpDeltaBase: 100,
      spotUsd: 55,
      lpCapitalUsd: 10000,
      fundingRatePct: "0.008875",
      intervalHours: 8,
    });
    expect(carry.hedgeNotionalUsd.toString()).toBe("5500");
    expect(carry.dailyCarryUsd.gt(0)).toBe(true);
  });

  it("computes corrected Whalley-Wilmott band without sigma^2 & guards AR(1) half-life", () => {
    const ww = whalleyWilmottBand({
      costRate: "0.0005",
      gamma: "-0.078125",
      riskAversion: "0.001",
      spotPrice: "400",
    });
    // (1.5 * 0.0005 * 400 * 0.078125^2 / 0.001)^(1/3) = (0.3 * 0.006103515625 / 0.001)^(1/3) = 1.8310546875^(1/3)
    expectClose(ww.deltaHalfWidth.pow(3), "1.8310546875", 1e-30);

    // Insufficient sample (<30) -> null
    const shortRes = ar1HalfLife([1, 0.8, 0.64, 0.512]);
    expect(shortRes.sufficient).toBe(false);
    expect(shortRes.halfLifePeriods).toBeNull();
    expect(shortRes.reason).toBe("INSUFFICIENT_SAMPLES");

    // Oscillatory phi <= 0 -> null (G01)
    const osc = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 1 : -1));
    const oscRes = ar1HalfLife(osc);
    expect(oscRes.phi!.lt(0)).toBe(true);
    expect(oscRes.halfLifePeriods).toBeNull();
    expect(oscRes.reason).toBe("NON_POSITIVE_PHI");

    // Stationary mean-reverting AR(1) phi = 0.5 -> half-life = 1.0 exactly!
    const geo = Array.from({ length: 35 }, (_, i) => Math.pow(0.5, i).toString());
    const geoRes = ar1HalfLife(geo);
    expectClose(geoRes.phi!, "0.5", 1e-12);
    expectClose(geoRes.halfLifePeriods!, "1", 1e-12);
  });

  it("P0-07: lookupFundingIntervalHours enforces boundary-safe matching, 8h Paradex, 1h Kraken & unmapped Toobit", () => {
    // Substring collisions eliminated
    expect(lookupFundingIntervalHours("MasterDEX")).toMatchObject({
      intervalHours: 8,
      unmapped: true,
      matchedKey: null,
    });
    expect(lookupFundingIntervalHours("Stargate Perps")).toMatchObject({
      intervalHours: 8,
      unmapped: true,
      matchedKey: null,
    });
    expect(lookupFundingIntervalHours("mygate")).toMatchObject({
      intervalHours: 8,
      unmapped: true,
      matchedKey: null,
    });

    // Aligned cadences
    expect(lookupFundingIntervalHours("Kraken (Futures)")).toMatchObject({
      intervalHours: 1,
      unmapped: false,
    });
    expect(lookupFundingIntervalHours("kraken_futures")).toMatchObject({
      intervalHours: 1,
      unmapped: false,
    });
    expect(lookupFundingIntervalHours("Paradex")).toMatchObject({
      intervalHours: 8,
      unmapped: false,
    });

    // Toobit Futures intentionally unmapped (worker parity)
    expect(lookupFundingIntervalHours("Toobit Futures")).toMatchObject({
      intervalHours: 8,
      unmapped: true,
      matchedKey: null,
    });

    // Valid token-boundary matches still resolve
    expect(lookupFundingIntervalHours("Aster (Futures)")).toMatchObject({
      intervalHours: 4,
      unmapped: false,
      matchedKey: "aster",
    });
    expect(lookupFundingIntervalHours("Gate.io Perpetual")).toMatchObject({
      intervalHours: 8,
      unmapped: false,
      matchedKey: "gate",
    });
    expect(lookupFundingIntervalHours("OrangeX Futures")).toMatchObject({
      intervalHours: 8,
      unmapped: false,
      matchedKey: "orangex",
    });
    expect(Object.prototype.hasOwnProperty.call(EXCHANGE_FUNDING_INTERVAL_HOURS, "orangeX")).toBe(false);
  });
});

describe("receipt.ts & metrics.ts — RFC-8785 JCS SHA-256, 86B SPL Memo v2 & CP-09", () => {
  it("produces canonical sorted-key SHA-256 identical across key orderings and exact 86B Memo v2", async () => {
    const a = { z: 1, a: { c: "hi", b: [3, 2, 1] }, drop: undefined };
    const b = { a: { b: [3, 2, 1], c: "hi" }, z: 1 };
    expect(canonicalizeJson(a)).toBe('{"a":{"b":[3,2,1],"c":"hi"},"z":1}');
    const ha = await canonicalReceiptSha256(a);
    const hb = await canonicalReceiptSha256(b);
    expect(ha).toBe(hb);
    expect(ha).toHaveLength(64);

    const memo = buildSplMemoPayload(ha, "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE");
    expect(memo.memo).toBe(`TICKPROOF:v1:${ha}:6truu3rZ`);
    expect(memo.byteLength).toBe(86);

    expect(() => buildSplMemoPayload("not-hex", "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE")).toThrow(RangeError);
    expect(() => buildSplMemoPayload(ha, "../bad-addr")).toThrow(RangeError);
  });

  it("CP-09 equityMaxDdAndDownsideVar, psrVariance (m17/m18) & fail-closed N <= 2 guard", () => {
    const res = equityMaxDdAndDownsideVar(["0.10", "-0.20", "0.05", "-0.10"]);
    expectClose(res.maxDrawdown.plus(res.downsideVariance), "0.2565", 1e-30);

    const v = psrVariance("2", "-1", "5", 101);
    expect(v!.toString()).toBe("0.07");

    // Fail-closed guards
    expect(psrVariance("2", "-1", "5", 2)).toBeNull();
    expect(psrVariance("2", "-1", "5", 1)).toBeNull();
    // Unstable negative numerator (e.g. sr=2, g3=5, g4=1 -> 1 - 10 + 0 = -9 <= 0)
    expect(psrVariance("2", "5", "1", 50)).toBeNull();

    const ss = sharpeAndSortino(["0.01", "-0.005", "0.02", "0.004", "-0.01"], { periodsPerYear: 365 });
    expect(ss.sharpePerPeriod).not.toBeNull();
    expect(ss.sortinoPerPeriod).not.toBeNull();
    expect(ss.psrVariancePerPeriod).not.toBeNull();

    // Constant returns -> zero std, no NaN
    const flat = sharpeAndSortino(["0", "0", "0", "0"]);
    expect(flat.sharpePerPeriod).toBeNull();
    expect(flat.sortinoPerPeriod).toBeNull();
    expect(flat.psrVariancePerPeriod).toBeNull();
  });
});

describe("hygiene.ts — partial-null dual-ref guard & non-anchor Q1 parity", () => {
  it("omits vault ratio on partial-null dual-ref calls instead of falling through to 2x single-anchor (Orca 6.14x / Meteora 7.29x)", () => {
    // Asymmetric Orca SOL/USDC missing SOL vault (~$11.79M), leaving $1.045M USDC.
    // A buggy fallthrough to 2x single-anchor computes 12.84M / 2.09M = 6.14x (> 5x CPMM cap!).
    for (const poolKind of ["CLMM", "CPMM"] as const) {
      const orcaPartial = classifyPoolHygiene({
        mint0: CANONICAL_WSOL_MINT,
        mint1: CANONICAL_USDC_MINT,
        poolKind,
        reportedTvlUsd: "12840000",
        vol24hUsd: "142600000",
        createdAtUtc: "2023-03-01T00:00:00Z",
        referenceTsUtc: "2026-12-05T15:53:01Z",
        vault0RefUsd: null,
        vault1RefUsd: "1045000",
        bothRefPriced: true,
        uniqueTraders24h: 14_698,
      });
      expect(orcaPartial.bothRefPriced).toBe(true);
      expect(orcaPartial.refVaultTotalUsd).toBeNull();
      expect(orcaPartial.anchorVaultUsd).toBeNull();
      expect(orcaPartial.inflationRatio).toBeNull();
      expect(orcaPartial.status).toBe("VERIFIED");
      expect(orcaPartial.blockExecution).toBe(false);
      expect(orcaPartial.flags).toEqual([]);
    }

    // Meteora DLMM SOL/USDC missing SOL vault (~7.29x naive 2x single-anchor ratio)
    const meteoraPartial = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: CANONICAL_USDC_MINT,
      poolKind: "DLMM",
      reportedTvlUsd: "2279845.8553",
      vol24hUsd: "18500000",
      createdAtUtc: "2024-06-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: null,
      vault1RefUsd: "156437.412907",
      bothRefPriced: true,
      uniqueTraders24h: 4200,
    });
    expect(meteoraPartial.refVaultTotalUsd).toBeNull();
    expect(meteoraPartial.anchorVaultUsd).toBeNull();
    expect(meteoraPartial.inflationRatio).toBeNull();
    expect(meteoraPartial.status).toBe("VERIFIED");
    expect(meteoraPartial.flags).toEqual([]);
  });

  it("omits dust-anchor false quarantine when vault1RefUsd is null on dual-ref pool", () => {
    const dustSideOnly = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: CANONICAL_USDC_MINT,
      poolKind: "CLMM",
      reportedTvlUsd: "500000",
      vol24hUsd: "2500000",
      createdAtUtc: "2024-01-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "1000", // < $5,000 dust threshold if it had fallen through to single-anchor
      vault1RefUsd: null,
      bothRefPriced: true,
      uniqueTraders24h: 500,
    });
    expect(dustSideOnly.refVaultTotalUsd).toBeNull();
    expect(dustSideOnly.anchorVaultUsd).toBeNull();
    expect(dustSideOnly.inflationRatio).toBeNull();
    expect(dustSideOnly.status).toBe("VERIFIED");
    expect(dustSideOnly.blockExecution).toBe(false);
  });

  it("preserves Q1_ANCHOR_RESERVE_INFLATION CRITICAL when neither mint is a canonical anchor and reported TVL > $50k", () => {
    const noAnchorHighTvl = classifyPoolHygiene({
      mint0: "FakeMintAlpha1111111111111111111111111111111",
      mint1: "FakeMintBravo1111111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "100000",
      vol24hUsd: "50000",
      createdAtUtc: "2024-01-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "50000",
      vault1RefUsd: "50000",
      uniqueTraders24h: 200,
    });
    expect(noAnchorHighTvl.bothRefPriced).toBe(false);
    expect(noAnchorHighTvl.status).toBe("QUARANTINED");
    expect(noAnchorHighTvl.blockExecution).toBe(true);
    expect(noAnchorHighTvl.flags).toContain("Q1_ANCHOR_RESERVE_INFLATION");

    const noAnchorLowTvl = classifyPoolHygiene({
      mint0: "FakeMintAlpha1111111111111111111111111111111",
      mint1: "FakeMintBravo1111111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "40000",
      vol24hUsd: "20000",
      createdAtUtc: "2024-01-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "20000",
      vault1RefUsd: "20000",
      uniqueTraders24h: 200,
    });
    expect(noAnchorLowTvl.flags).not.toContain("Q1_ANCHOR_RESERVE_INFLATION");
  });
});
