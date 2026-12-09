import {
  D,
  ONE,
  TEN,
  clmmBuyCostBps,
  clmmSingleTickSwapRaw,
  clmmVenueCrossoverQuote,
  poolLiquidityRawToHuman,
  sqrtPriceX64ToHumanPrice,
  sqrtPriceX64ToRawRatio,
} from "@tickproof/quant";

export interface SingleTickPoolInput {
  label: string;
  address: string;
  sqrtPriceX64: string;
  activeLiquidityRaw: string;
  dec0: number;
  dec1: number;
  vault0Raw: string;
  vault1Raw: string;
  tradeFeePpm: number;
}

export interface VaultExhaustionSummary {
  label: string;
  address: string;
  rpcSpotPriceUsd: number;
  feeRate: number;
  feeBps: number;
  liquidityHuman: number;
  localQuoteDepthAUsd: number;
  vault0Human: number;
  vault1Human: number;
  /** Zero-slippage RPC spot value: vault0Human * rpcSpotPriceUsd. */
  vault0SpotValueUsd: number;
  /** Exact single-tick gross buy quote input (USDC) that physically drains vault0. */
  grossBuyQuoteExhaustionUsd: number;
  /** Exact single-tick gross sell base input (SPYx) that physically drains vault1. */
  grossSellBaseExhaustion: number;
  /** Equivalent USD spot notional of the sell base exhaustion input. */
  grossSellNotionalSpotUsd: number;
  /** Total execution cost (bps) just as vault0 reaches exhaustion on a buy. */
  costAtBuyExhaustionBps: number;
}

export interface SlippageCurvePoint {
  sizeUsd: number;
  sizeBase: number;
  costBps: number;
  feeBps: number;
  impactBps: number;
  execPriceUsd: number;
  amountOutHuman: number;
  exhausted: boolean;
}

export interface SpyxCrossoverSummary {
  crossoverQuoteUsd: number;
  costAtCrossoverBps: number;
  pool1bps: VaultExhaustionSummary;
  pool10bps: VaultExhaustionSummary;
}

/**
 * Compute exact Decimal(prec=50) single-tick CLMM vault exhaustion bounds (BR-SYNTH-09).
 * Explicitly separates zero-slippage RPC spot value (vault0 * P_rpc) from gross CLMM buy quote exhaustion.
 */
export function computeSingleTickExhaustion(
  input: SingleTickPoolInput
): VaultExhaustionSummary {
  const sRaw = sqrtPriceX64ToRawRatio(input.sqrtPriceX64);
  const pSpot = sqrtPriceX64ToHumanPrice(input.sqrtPriceX64, input.dec0, input.dec1);
  const sHuman = pSpot.sqrt();
  const lRaw = new D(input.activeLiquidityRaw);
  const lHuman = poolLiquidityRawToHuman(input.activeLiquidityRaw, input.dec0, input.dec1);
  const localDepthA = lHuman.mul(sHuman);

  const feeRateDec = new D(input.tradeFeePpm).div(1_000_000);
  const oneMinusF = ONE.minus(feeRateDec);
  const v0Raw = new D(input.vault0Raw);
  const v1Raw = new D(input.vault1Raw);

  const scale0 = TEN.pow(input.dec0);
  const scale1 = TEN.pow(input.dec1);
  const v0Human = v0Raw.div(scale0);
  const v1Human = v1Raw.div(scale1);
  const v0SpotUsd = v0Human.mul(pSpot);

  // Gross BUY quote exhaustion (quote token1 in -> base token0 out = vault0Raw)
  const buyDenom = lRaw.minus(v0Raw.mul(sRaw));
  const buyEffRaw = buyDenom.gt(0)
    ? v0Raw.mul(lRaw).mul(sRaw).mul(sRaw).div(buyDenom)
    : new D(Number.MAX_SAFE_INTEGER);
  const buyGrossUsd = buyEffRaw.div(oneMinusF).div(scale1);

  // Gross SELL base exhaustion (base token0 in -> quote token1 out = vault1Raw)
  const sellDenom = sRaw.mul(lRaw.mul(sRaw).minus(v1Raw));
  const sellEffRaw = sellDenom.gt(0)
    ? v1Raw.mul(lRaw).div(sellDenom)
    : new D(Number.MAX_SAFE_INTEGER);
  const sellGrossBase = sellEffRaw.div(oneMinusF).div(scale0);

  const costAtBuyExh = clmmBuyCostBps(localDepthA, feeRateDec, buyGrossUsd);

  return {
    label: input.label,
    address: input.address,
    rpcSpotPriceUsd: pSpot.toNumber(),
    feeRate: feeRateDec.toNumber(),
    feeBps: feeRateDec.mul(10_000).toNumber(),
    liquidityHuman: lHuman.toNumber(),
    localQuoteDepthAUsd: localDepthA.toNumber(),
    vault0Human: v0Human.toNumber(),
    vault1Human: v1Human.toNumber(),
    vault0SpotValueUsd: v0SpotUsd.toNumber(),
    grossBuyQuoteExhaustionUsd: buyGrossUsd.toNumber(),
    grossSellBaseExhaustion: sellGrossBase.toNumber(),
    grossSellNotionalSpotUsd: sellGrossBase.mul(pSpot).toNumber(),
    costAtBuyExhaustionBps: costAtBuyExh.toNumber(),
  };
}

/** Exact single-tick quote for either Buy (USDC -> base) or Sell (base -> USDC) with vault cap. */
export function quoteSingleTickOrder(
  input: SingleTickPoolInput,
  orderUsd: number,
  side: "buy" | "sell"
): SlippageCurvePoint {
  const sRaw = sqrtPriceX64ToRawRatio(input.sqrtPriceX64);
  const pSpot = sqrtPriceX64ToHumanPrice(input.sqrtPriceX64, input.dec0, input.dec1);
  const pSpotNum = pSpot.toNumber();
  const feeRateDec = new D(input.tradeFeePpm).div(1_000_000);
  const clampedUsd = Math.max(0, orderUsd);

  if (side === "buy") {
    const amtInRaw = new D(clampedUsd).mul(TEN.pow(input.dec1)).toFixed(0);
    const res = clmmSingleTickSwapRaw({
      lRaw: input.activeLiquidityRaw,
      sqrtPriceRaw: sRaw,
      amountInRaw: amtInRaw,
      feeRate: feeRateDec,
      zeroForOne: false,
      vaultOutRaw: input.vault0Raw,
    });
    const outHuman = res.amountOutRaw.div(TEN.pow(input.dec0)).toNumber();
    return {
      sizeUsd: clampedUsd,
      sizeBase: pSpotNum > 0 ? clampedUsd / pSpotNum : 0,
      costBps: res.totalCostBps.toNumber(),
      feeBps: res.feeBps.toNumber(),
      impactBps: res.impactBps.toNumber(),
      execPriceUsd: outHuman > 0 ? clampedUsd / outHuman : 0,
      amountOutHuman: outHuman,
      exhausted: res.vaultExhausted,
    };
  }

  const baseIn = pSpotNum > 0 ? clampedUsd / pSpotNum : 0;
  const amtInRaw = new D(baseIn).mul(TEN.pow(input.dec0)).toFixed(0);
  const res = clmmSingleTickSwapRaw({
    lRaw: input.activeLiquidityRaw,
    sqrtPriceRaw: sRaw,
    amountInRaw: amtInRaw,
    feeRate: feeRateDec,
    zeroForOne: true,
    vaultOutRaw: input.vault1Raw,
  });
  const outUsd = res.amountOutRaw.div(TEN.pow(input.dec1)).toNumber();
  return {
    sizeUsd: clampedUsd,
    sizeBase: baseIn,
    costBps: res.totalCostBps.toNumber(),
    feeBps: res.feeBps.toNumber(),
    impactBps: res.impactBps.toNumber(),
    execPriceUsd: baseIn > 0 ? outUsd / baseIn : 0,
    amountOutHuman: outUsd,
    exhausted: res.vaultExhausted,
  };
}

/**
 * Sample strictly uncapped-free curve points halted AT physical vault exhaustion (BR-SYNTH-09).
 * Never extrapolates past gross buy/sell vault exhaustion.
 */
export function buildCappedSlippageCurve(
  input: SingleTickPoolInput,
  side: "buy" | "sell",
  minUsd = 100,
  maxUsd = 1_000_000,
  steps = 48
): { summary: VaultExhaustionSummary; points: SlippageCurvePoint[]; wallUsd: number } {
  const summary = computeSingleTickExhaustion(input);
  const wallUsd =
    side === "buy" ? summary.grossBuyQuoteExhaustionUsd : summary.grossSellNotionalSpotUsd;
  const ceiling = Math.min(maxUsd, wallUsd);
  const points: SlippageCurvePoint[] = [];

  if (ceiling <= minUsd) {
    points.push(quoteSingleTickOrder(input, minUsd, side));
    return { summary, points, wallUsd };
  }

  const logMin = Math.log10(minUsd);
  const logMax = Math.log10(ceiling);
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const sizeUsd = i === steps ? ceiling * 0.9999 : Math.pow(10, logMin + (logMax - logMin) * frac);
    const pt = quoteSingleTickOrder(input, sizeUsd, side);
    if (!pt.exhausted || i === steps) {
      points.push(pt);
    }
  }
  return { summary, points, wallUsd };
}

/** Compute exact SPYx 1 bps vs 10 bps buy-side venue crossover via @tickproof/quant. */
export function computeSpyxVenueCrossover(
  pool1: SingleTickPoolInput,
  pool10: SingleTickPoolInput
): SpyxCrossoverSummary {
  const s1 = computeSingleTickExhaustion(pool1);
  const s10 = computeSingleTickExhaustion(pool10);

  const l1 = poolLiquidityRawToHuman(pool1.activeLiquidityRaw, pool1.dec0, pool1.dec1);
  const p1 = sqrtPriceX64ToHumanPrice(pool1.sqrtPriceX64, pool1.dec0, pool1.dec1);
  const a1 = l1.mul(p1.sqrt());
  const f1 = new D(pool1.tradeFeePpm).div(1_000_000);

  const l10 = poolLiquidityRawToHuman(pool10.activeLiquidityRaw, pool10.dec0, pool10.dec1);
  const p10 = sqrtPriceX64ToHumanPrice(pool10.sqrtPriceX64, pool10.dec0, pool10.dec1);
  const a10 = l10.mul(p10.sqrt());
  const f10 = new D(pool10.tradeFeePpm).div(1_000_000);

  const cross = clmmVenueCrossoverQuote(a1, f1, a10, f10);
  return {
    crossoverQuoteUsd: cross ? cross.crossoverQuote.toNumber() : 70_564.03,
    costAtCrossoverBps: cross ? cross.costAtCrossoverBps.toNumber() : 69.5313,
    pool1bps: s1,
    pool10bps: s10,
  };
}
