import {
  BPS_SCALE,
  D,
  type Dec,
  ONE,
  PPM_SCALE,
  assertNonNegativeSafeInt,
} from "./decimal.js";

const RAYDIUM_BPS_DIVISOR = new D(100_000_000);
const METEORA_FEE_PRECISION_BIG = 1_000_000_000n;
const METEORA_MAX_FEE_RATE_BIG = 100_000_000n; // 10% = 1,000 bps
const METEORA_VAR_DIVISOR_BIG = 100_000_000_000n;
const METEORA_BPS_SCALE = new D(100_000); // 1e9 / 1e4
const METEORA_FEE_PRECISION = new D(METEORA_FEE_PRECISION_BIG.toString());

export interface RaydiumFeeBreakdown {
  tradeFeePpm: number;
  protocolFeePpm: number;
  fundFeePpm: number;
  creatorFeePpm: number;
  lpShare: Dec;
  grossFeeBps: Dec;
  netLpFeeBps: Dec;
  protocolFeeBps: Dec;
  fundFeeBps: Dec;
  creatorFeeBps: Dec;
  grossFeeRate: Dec;
  netLpFeeRate: Dec;
}

/**
 * Raydium CLMM net LP fee in basis points (BR-09).
 * net_lp_bps = trade_ppm * (1_000_000 - proto_ppm - fund_ppm) / 100_000_000
 */
export function raydiumClmmNetLpFeeBps(
  tradeFeePpm: number,
  protocolFeePpm: number,
  fundFeePpm: number
): Dec {
  assertNonNegativeSafeInt(tradeFeePpm, "tradeFeePpm");
  assertNonNegativeSafeInt(protocolFeePpm, "protocolFeePpm");
  assertNonNegativeSafeInt(fundFeePpm, "fundFeePpm");
  if (protocolFeePpm + fundFeePpm > 1_000_000) {
    throw new RangeError("protocolFeePpm + fundFeePpm cannot exceed 1,000,000");
  }
  return new D(tradeFeePpm)
    .mul(new D(1_000_000 - protocolFeePpm - fundFeePpm))
    .div(RAYDIUM_BPS_DIVISOR);
}

/** Full Raydium CLMM fee decomposition including optional creator_fee_rate disclosure (BR-09). */
export function raydiumClmmFeeBreakdown(
  tradeFeePpm: number,
  protocolFeePpm: number,
  fundFeePpm: number,
  creatorFeePpm = 0
): RaydiumFeeBreakdown {
  assertNonNegativeSafeInt(creatorFeePpm, "creatorFeePpm");
  const netLpFeeBps = raydiumClmmNetLpFeeBps(tradeFeePpm, protocolFeePpm, fundFeePpm);
  const grossFeeBps = new D(tradeFeePpm).div(100);
  const lpShare = new D(1_000_000 - protocolFeePpm - fundFeePpm).div(PPM_SCALE);
  const protocolFeeBps = new D(tradeFeePpm).mul(protocolFeePpm).div(RAYDIUM_BPS_DIVISOR);
  const fundFeeBps = new D(tradeFeePpm).mul(fundFeePpm).div(RAYDIUM_BPS_DIVISOR);
  const creatorFeeBps = new D(creatorFeePpm).div(100);
  return {
    tradeFeePpm,
    protocolFeePpm,
    fundFeePpm,
    creatorFeePpm,
    lpShare,
    grossFeeBps,
    netLpFeeBps,
    protocolFeeBps,
    fundFeeBps,
    creatorFeeBps,
    grossFeeRate: grossFeeBps.div(BPS_SCALE),
    netLpFeeRate: netLpFeeBps.div(BPS_SCALE),
  };
}

export interface OrcaFeeBreakdown {
  feeRatePpm: number;
  protocolFeeBpsOfFee: number;
  lpShare: Dec;
  grossFeeBps: Dec;
  netLpFeeBps: Dec;
  protocolFeeBps: Dec;
  grossFeeRate: Dec;
  netLpFeeRate: Dec;
}

/**
 * Orca Whirlpool net LP fee in basis points (BR-09).
 * protocol_fee_rate uses denominator 10,000 (bps of fee_rate):
 * net_lp_bps = fee_ppm * (10_000 - proto_bps) / 1_000_000
 */
export function orcaWhirlpoolNetLpFeeBps(
  feeRatePpm: number,
  protocolFeeBpsOfFee: number
): Dec {
  assertNonNegativeSafeInt(feeRatePpm, "feeRatePpm");
  assertNonNegativeSafeInt(protocolFeeBpsOfFee, "protocolFeeBpsOfFee");
  if (protocolFeeBpsOfFee > 10_000) {
    throw new RangeError("protocolFeeBpsOfFee cannot exceed 10,000");
  }
  return new D(feeRatePpm).mul(new D(10_000 - protocolFeeBpsOfFee)).div(PPM_SCALE);
}

/** Full Orca Whirlpool fee decomposition. */
export function orcaWhirlpoolFeeBreakdown(
  feeRatePpm: number,
  protocolFeeBpsOfFee: number
): OrcaFeeBreakdown {
  const netLpFeeBps = orcaWhirlpoolNetLpFeeBps(feeRatePpm, protocolFeeBpsOfFee);
  const grossFeeBps = new D(feeRatePpm).div(100);
  const lpShare = ONE.minus(new D(protocolFeeBpsOfFee).div(BPS_SCALE));
  const protocolFeeBps = grossFeeBps.minus(netLpFeeBps);
  return {
    feeRatePpm,
    protocolFeeBpsOfFee,
    lpShare,
    grossFeeBps,
    netLpFeeBps,
    protocolFeeBps,
    grossFeeRate: grossFeeBps.div(BPS_SCALE),
    netLpFeeRate: netLpFeeBps.div(BPS_SCALE),
  };
}

export interface MeteoraDlmmFeeParams {
  baseFactor: number;
  binStep: number;
  /** base_fee_power_factor u8 at LbPair byte offset 34 (default 0). */
  powerFactor?: number;
  variableFeeControl: number;
  volatilityAccumulator: number;
  filterPeriod: number;
  decayPeriod: number;
  /** reduction_factor per 10,000 bps. */
  reductionFactor: number;
  /** Elapsed seconds since last_update_timestamp: max(0, nowTs - lastUpdateTs). */
  elapsedSeconds: number;
  /** protocol_share per 10,000 bps of total fee. */
  protocolShare: number;
}

export type MeteoraDecayState = "ACTIVE" | "STEP_DECAYED" | "DECAYED_ZERO";

export interface MeteoraDlmmFeeResult {
  baseFeeBps: Dec;
  variableFeeBps: Dec;
  grossFeeBps: Dec;
  netLpFeeBps: Dec;
  grossFeeRate: Dec;
  netLpFeeRate: Dec;
  baseFee1e9: bigint;
  variableFee1e9: bigint;
  grossFee1e9: bigint;
  volatilityAccumulatorEffective: bigint;
  decayState: MeteoraDecayState;
  capped: boolean;
}

/**
 * Exact Meteora DLMM LbPair dynamic fee calculator (base + decaying variable fee) (BR-09).
 * Uses BigInt integer arithmetic matching the on-chain Meteora Rust program:
 *   - base_fee = base_factor * bin_step * 10 * 10^power_factor  (precision 1e9)
 *   - va_eff = 0 if dt >= decay_period; floor(va * reduction_factor / 10_000) if dt >= filter_period; else va
 *   - var_fee = ceil((va_eff * bin_step)^2 * variable_fee_control / 1e11)
 *   - gross = min(1e8, base_fee + var_fee)
 *   - net_lp = gross * (10_000 - protocol_share) / 10_000
 */
export function meteoraDlmmFeeBps(params: MeteoraDlmmFeeParams): MeteoraDlmmFeeResult {
  const baseFactor = assertNonNegativeSafeInt(params.baseFactor, "baseFactor");
  const binStep = assertNonNegativeSafeInt(params.binStep, "binStep");
  const powerFactor = assertNonNegativeSafeInt(params.powerFactor ?? 0, "powerFactor");
  const vfc = assertNonNegativeSafeInt(params.variableFeeControl, "variableFeeControl");
  const volAcc = assertNonNegativeSafeInt(params.volatilityAccumulator, "volatilityAccumulator");
  const filterPeriod = assertNonNegativeSafeInt(params.filterPeriod, "filterPeriod");
  const decayPeriod = assertNonNegativeSafeInt(params.decayPeriod, "decayPeriod");
  const reductionFactor = assertNonNegativeSafeInt(params.reductionFactor, "reductionFactor");
  const protocolShare = assertNonNegativeSafeInt(params.protocolShare, "protocolShare");

  if (!Number.isFinite(params.elapsedSeconds)) {
    throw new RangeError("elapsedSeconds must be finite");
  }
  if (reductionFactor > 10_000) {
    throw new RangeError("reductionFactor cannot exceed 10,000");
  }
  if (protocolShare > 10_000) {
    throw new RangeError("protocolShare cannot exceed 10,000");
  }
  if (powerFactor > 18) {
    throw new RangeError("powerFactor out of safe range (>18)");
  }

  const dt = Math.max(0, Math.trunc(params.elapsedSeconds));
  const baseFee1e9 = BigInt(baseFactor) * BigInt(binStep) * 10n * 10n ** BigInt(powerFactor);

  let vaEff: bigint;
  let decayState: MeteoraDecayState;
  if (dt >= decayPeriod) {
    vaEff = 0n;
    decayState = "DECAYED_ZERO";
  } else if (dt >= filterPeriod) {
    vaEff = (BigInt(volAcc) * BigInt(reductionFactor)) / 10_000n;
    decayState = "STEP_DECAYED";
  } else {
    vaEff = BigInt(volAcc);
    decayState = "ACTIVE";
  }

  const vProd = vaEff * BigInt(binStep);
  const varNum = vProd * vProd * BigInt(vfc);
  const variableFee1e9 =
    varNum > 0n ? (varNum + METEORA_VAR_DIVISOR_BIG - 1n) / METEORA_VAR_DIVISOR_BIG : 0n;

  const uncapped = baseFee1e9 + variableFee1e9;
  const capped = uncapped > METEORA_MAX_FEE_RATE_BIG;
  const grossFee1e9 = capped ? METEORA_MAX_FEE_RATE_BIG : uncapped;

  const baseFeeBps = new D(baseFee1e9.toString()).div(METEORA_BPS_SCALE);
  const variableFeeBps = new D(variableFee1e9.toString()).div(METEORA_BPS_SCALE);
  const grossDec = new D(grossFee1e9.toString());
  const grossFeeBps = grossDec.div(METEORA_BPS_SCALE);
  const lpShare = new D(10_000 - protocolShare).div(BPS_SCALE);
  const netLpFeeBps = grossFeeBps.mul(lpShare);
  const grossFeeRate = grossDec.div(METEORA_FEE_PRECISION);
  const netLpFeeRate = grossFeeRate.mul(lpShare);

  return {
    baseFeeBps,
    variableFeeBps,
    grossFeeBps,
    netLpFeeBps,
    grossFeeRate,
    netLpFeeRate,
    baseFee1e9,
    variableFee1e9,
    grossFee1e9,
    volatilityAccumulatorEffective: vaEff,
    decayState,
    capped,
  };
}
