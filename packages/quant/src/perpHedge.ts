import {
  D,
  type Dec,
  HUNDRED,
  type NumericInput,
  ONE,
  TWO,
  ZERO,
  assertNonNegative,
  assertPositive,
  toDec,
} from "./decimal.js";

/**
 * Explicit perpetual-futures funding settlement cadence lookup (hours) per venue (BR-12).
 * Never assume 8h blindly: unlisted venues return unmapped=true so the UI displays an explicit badge.
 */
export const EXCHANGE_FUNDING_INTERVAL_HOURS: Readonly<Record<string, 1 | 4 | 8>> = {
  // 1-hour funding venues (on-chain CLOB/perp DEXs & continuous-accrual venues)
  hyperliquid: 1,
  dydx: 1,
  "dydx v4": 1,
  drift: 1,
  "drift protocol": 1,
  vertex: 1,
  aevo: 1,
  zeta: 1,
  "zeta markets": 1,
  jupiter: 1,
  "jupiter perpetuals": 1,
  gmx: 1,
  lighter: 1,
  extended: 1,
  edgex: 1,
  "coinbase international": 1,
  "kraken (futures)": 1,
  "kraken futures": 1,
  kraken_futures: 1,
  backpack: 1,
  pacifica: 1,
  // 4-hour funding venues
  "aster": 4,
  "aster futures": 4,
  "bluefin": 1,
  "gains network": 1,
  "bitstamp": 4,
  "bullish": 4,
  "gemini": 1,
  // 8-hour funding venues (major CEX perpetual linear/inverse schedules)
  binance: 8,
  "binance (futures)": 8,
  bybit: 8,
  "bybit (futures)": 8,
  okx: 8,
  "okx (futures)": 8,
  gate: 8,
  "gate.io (futures)": 8,
  "gate (futures)": 8,
  bitget: 8,
  "bitget futures": 8,
  htx: 8,
  "htx futures": 8,
  "huobi": 8,
  kucoin: 8,
  "kucoin futures": 8,
  mexc: 8,
  "mexc (futures)": 8,
  deribit: 8,
  bitmex: 8,
  bingx: 8,
  "bingx (futures)": 8,
  phemex: 8,
  "phemex (futures)": 8,
  "crypto.com": 8,
  "crypto.com exchange (futures)": 8,
  bitfinex: 8,
  "bitfinex (futures)": 8,
  whitebit: 8,
  "whitebit futures": 8,
  woo: 8,
  "woo x (futures)": 8,
  coinex: 8,
  "coinex (futures)": 8,
  lbank: 8,
  xt: 8,
  "xt.com (derivatives)": 8,
  // Note: Toobit Futures intentionally kept unmapped (parity with worker cadence map)
  // Paradex funding_rate is quoted per 8h window on CoinGecko /api/v3/derivatives
  paradex: 8,
  blofin: 8,
  bitunix: 8,
  bitmart: 8,
  "bitmart futures": 8,
  "deepcoin": 8,
  "ourbit": 8,
  "orangex": 8,
  "pionex": 8,
  "weex": 8,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const SORTED_FUNDING_KEY_PATTERNS: ReadonlyArray<{
  readonly key: string;
  readonly hours: 1 | 4 | 8;
  readonly pattern: RegExp;
}> = Object.keys(EXCHANGE_FUNDING_INTERVAL_HOURS)
  .filter((key) => key.length >= 3)
  .sort((a, b) => b.length - a.length)
  .map((key) => ({
    key,
    hours: EXCHANGE_FUNDING_INTERVAL_HOURS[key]!,
    pattern: new RegExp(`(^|[^a-z0-9])${escapeRegExp(key)}([^a-z0-9]|$)`),
  }));

export interface FundingIntervalLookup {
  intervalHours: 1 | 4 | 8;
  unmapped: boolean;
  matchedKey: string | null;
  badgeLabel: string;
}

/**
 * Resolve funding interval hours for a CoinGecko /derivatives `market` name.
 * Uses exact lookup first, then longest token-boundary-safe match to prevent
 * substring collisions (e.g. "MasterDEX" vs "aster", "Stargate Perps" vs "gate").
 * Returns `unmapped: true` (defaulting math display cadence to 8h with explicit badge) if unlisted.
 */
export function lookupFundingIntervalHours(marketName: string): FundingIntervalLookup {
  const norm = marketName.trim().toLowerCase();
  const exact = EXCHANGE_FUNDING_INTERVAL_HOURS[norm];
  if (exact !== undefined) {
    return {
      intervalHours: exact,
      unmapped: false,
      matchedKey: norm,
      badgeLabel: `${exact}h`,
    };
  }
  for (const entry of SORTED_FUNDING_KEY_PATTERNS) {
    if (entry.pattern.test(norm)) {
      return {
        intervalHours: entry.hours,
        unmapped: false,
        matchedKey: entry.key,
        badgeLabel: `${entry.hours}h`,
      };
    }
  }
  return {
    intervalHours: 8,
    unmapped: true,
    matchedKey: null,
    badgeLabel: "unmapped cadence (8h ref)",
  };
}

export interface FundingAnnualizationResult {
  /** Input funding rate per settlement period in CoinGecko PERCENTAGE units (e.g. 0.008875 = +0.008875%). */
  fundingRatePctPerPeriod: Dec;
  /** Converted decimal rate per period (e.g. 0.00008875). */
  fundingRateDecimalPerPeriod: Dec;
  intervalHours: number;
  periodsPerYear: Dec;
  /** Simple annualized APR in percentage points: f * N_yr * 100. */
  simpleAprPct: Dec;
  /** Compounded annualized APY in percentage points: ((1 + f)^N_yr - 1) * 100. */
  compoundedApyPct: Dec;
  /** Difference APY - APR in percentage points. */
  compoundingSpreadPct: Dec;
}

/**
 * Convert CoinGecko `/api/v3/derivatives` `funding_rate` (which is in PERCENTAGE units,
 * e.g. `+0.008875` = `+0.008875%` = `0.00008875` decimal) into BOTH simple APR and compounded APY (BR-12).
 */
export function fundingSimpleAprAndCompoundedApy(
  fundingRatePct: NumericInput,
  intervalHours: number,
  daysPerYear = 365
): FundingAnnualizationResult {
  if (!Number.isFinite(intervalHours) || intervalHours <= 0) {
    throw new RangeError(`intervalHours must be positive, got ${intervalHours}`);
  }
  if (!Number.isFinite(daysPerYear) || daysPerYear <= 0) {
    throw new RangeError(`daysPerYear must be positive, got ${daysPerYear}`);
  }
  const fPct = toDec(fundingRatePct, "fundingRatePct");
  const fDec = fPct.div(HUNDRED);
  const periodsPerYear = new D(daysPerYear).mul(24).div(new D(intervalHours));
  const simpleAprPct = fDec.mul(periodsPerYear).mul(HUNDRED);

  const onePlusF = ONE.plus(fDec);
  const compoundedApyPct = onePlusF.lte(ZERO)
    ? new D(-100)
    : onePlusF.pow(periodsPerYear).minus(ONE).mul(HUNDRED);

  return {
    fundingRatePctPerPeriod: fPct,
    fundingRateDecimalPerPeriod: fDec,
    intervalHours,
    periodsPerYear,
    simpleAprPct,
    compoundedApyPct,
    compoundingSpreadPct: compoundedApyPct.minus(simpleAprPct),
  };
}

export interface DeltaHedgeCarryParams {
  /** Positive LP base-asset delta x(s) in human token units. */
  lpDeltaBase: NumericInput;
  spotUsd: NumericInput;
  lpCapitalUsd: NumericInput;
  /** CoinGecko funding_rate in PERCENTAGE units (e.g. +0.008875). */
  fundingRatePct: NumericInput;
  intervalHours: number;
  /** True for short perp hedging long LP delta (default true: positive funding = short receives carry). */
  shortPerp?: boolean;
  /** Optional annual borrow/collateral/margin financing cost in % on hedge notional. */
  borrowOrMarginCostAprPct?: NumericInput;
  unmappedCadence?: boolean;
  daysPerYear?: number;
}

export interface DeltaHedgeCarryResult {
  hedgeNotionalUsd: Dec;
  hedgeRatioOfLpCapital: Dec;
  directionSign: 1 | -1;
  grossSimpleAprOnHedgePct: Dec;
  grossCompoundedApyOnHedgePct: Dec;
  netSimpleAprOnHedgePct: Dec;
  /** Daily funding carry USD (positive = received by hedger, negative = paid). */
  dailyCarryUsd: Dec;
  /** Net carry contribution expressed as APR (%) on total LP capital. */
  carryAprOnLpCapitalPct: Dec;
  /** Net compounded carry APY contribution scaled by hedge ratio (%). */
  carryApyOnLpCapitalPct: Dec;
  unmappedCadence: boolean;
  disclosures: string[];
}

/**
 * Compute delta-neutral perpetual hedge funding carry for a CLMM LP position (BR-12).
 */
export function deltaHedgeCarrySummary(params: DeltaHedgeCarryParams): DeltaHedgeCarryResult {
  const delta = toDec(params.lpDeltaBase, "lpDeltaBase");
  const spot = toDec(params.spotUsd, "spotUsd");
  const capital = toDec(params.lpCapitalUsd, "lpCapitalUsd");
  const borrowCost = toDec(params.borrowOrMarginCostAprPct ?? 0, "borrowOrMarginCostAprPct");
  const daysPerYear = params.daysPerYear ?? 365;
  assertNonNegative(delta, "lpDeltaBase");
  assertPositive(spot, "spotUsd");
  assertNonNegative(capital, "lpCapitalUsd");
  assertNonNegative(borrowCost, "borrowOrMarginCostAprPct");

  const shortPerp = params.shortPerp ?? true;
  const directionSign: 1 | -1 = shortPerp ? 1 : -1;
  const effectiveRatePct = toDec(params.fundingRatePct, "fundingRatePct").mul(directionSign);
  const ann = fundingSimpleAprAndCompoundedApy(effectiveRatePct, params.intervalHours, daysPerYear);

  const hedgeNotionalUsd = delta.mul(spot);
  const hedgeRatioOfLpCapital = capital.gt(ZERO) ? hedgeNotionalUsd.div(capital) : ZERO;
  const netSimpleAprOnHedgePct = ann.simpleAprPct.minus(borrowCost);
  const dailyCarryUsd = hedgeNotionalUsd.mul(netSimpleAprOnHedgePct).div(HUNDRED).div(daysPerYear);
  const carryAprOnLpCapitalPct = netSimpleAprOnHedgePct.mul(hedgeRatioOfLpCapital);
  const carryApyOnLpCapitalPct = ann.compoundedApyPct.minus(borrowCost).mul(hedgeRatioOfLpCapital);

  const disclosures = [
    "CoinGecko /derivatives funding_rate is quoted in percentage units per settlement period; positive rate = longs pay shorts.",
    "USDT-margined perpetual quotes include USDT/USD FX offset relative to Solana USDC spot pools.",
    "CoinGecko basis field reflects ((index - mark) / index) or venue-reported convention; verify contract quote currency before sizing.",
  ];
  if (params.unmappedCadence) {
    disclosures.push(
      `Unmapped venue cadence: defaulted to ${params.intervalHours}h reference interval; verify exchange settlement schedule.`
    );
  }

  return {
    hedgeNotionalUsd,
    hedgeRatioOfLpCapital,
    directionSign,
    grossSimpleAprOnHedgePct: ann.simpleAprPct,
    grossCompoundedApyOnHedgePct: ann.compoundedApyPct,
    netSimpleAprOnHedgePct,
    dailyCarryUsd,
    carryAprOnLpCapitalPct,
    carryApyOnLpCapitalPct,
    unmappedCadence: params.unmappedCadence ?? false,
    disclosures,
  };
}

export interface WhalleyWilmottParams {
  /** Proportional one-way transaction cost rate (e.g. 0.0005 for 5 bps). */
  costRate: NumericInput;
  /** Position gamma d2V/dP2 (sign ignored; squared inside formula). */
  gamma: NumericInput;
  /** Absolute CARA risk aversion parameter lambda > 0 (in 1/USD units). */
  riskAversion: NumericInput;
  /** Underlying spot price S > 0. */
  spotPrice: NumericInput;
}

export interface WhalleyWilmottResult {
  /** Asymptotic no-trade delta half-width H (in base asset units): (1.5 * k * S * Gamma^2 / lambda)^(1/3). */
  deltaHalfWidth: Dec;
  /** Dollar notional half-width H * S. */
  notionalHalfWidthUsd: Dec;
  /** Approximate spot price move |dP| = H / |Gamma| triggering a rebalance, or null if Gamma == 0. */
  priceMoveToRebalanceUsd: Dec | null;
}

/**
 * Corrected Whalley-Wilmott (1997) asymptotic delta-hedge no-transaction band half-width (BR-12).
 * Deliberately omits the erroneous sigma^2 factor (sigma^2 cancels identically in the HJB asymptotics).
 *   H = ((3 / 2) * costRate * spotPrice * gamma^2 / riskAversion)^(1/3)
 */
export function whalleyWilmottBand(params: WhalleyWilmottParams): WhalleyWilmottResult {
  const k = toDec(params.costRate, "costRate");
  const gamma = toDec(params.gamma, "gamma");
  const lambda = toDec(params.riskAversion, "riskAversion");
  const spot = toDec(params.spotPrice, "spotPrice");
  assertNonNegative(k, "costRate");
  assertPositive(lambda, "riskAversion");
  assertPositive(spot, "spotPrice");

  const absGamma = gamma.abs();
  if (k.eq(ZERO) || absGamma.eq(ZERO)) {
    return {
      deltaHalfWidth: ZERO,
      notionalHalfWidthUsd: ZERO,
      priceMoveToRebalanceUsd: null,
    };
  }
  const inner = new D("1.5").mul(k).mul(spot).mul(absGamma).mul(absGamma).div(lambda);
  const deltaHalfWidth = inner.cbrt();
  const notionalHalfWidthUsd = deltaHalfWidth.mul(spot);
  const priceMoveToRebalanceUsd = deltaHalfWidth.div(absGamma);

  return {
    deltaHalfWidth,
    notionalHalfWidthUsd,
    priceMoveToRebalanceUsd,
  };
}

export type Ar1FailureReason =
  | "INSUFFICIENT_SAMPLES"
  | "ZERO_VARIANCE"
  | "NON_POSITIVE_PHI"
  | "NON_STATIONARY_UNIT_ROOT";

export interface Ar1HalfLifeResult {
  phi: Dec | null;
  intercept: Dec | null;
  halfLifePeriods: Dec | null;
  sampleSize: number;
  minSamples: number;
  sufficient: boolean;
  reason: Ar1FailureReason | null;
}

const LN_2 = TWO.ln();

/**
 * Guarded OLS AR(1) mean-reversion half-life estimator: x_t = c + phi * x_{t-1} (BR-12, G01).
 * Returns halfLifePeriods = null whenever N < minSamples (default 30), var(x) == 0,
 * phi <= 0 (oscillatory / anti-persistent), or phi >= 1 (unit root / explosive).
 */
export function ar1HalfLife(
  series: readonly NumericInput[],
  minSamples = 30
): Ar1HalfLifeResult {
  if (!Number.isSafeInteger(minSamples) || minSamples < 3) {
    throw new RangeError("minSamples must be a safe integer >= 3");
  }
  const n = series.length;
  if (n < minSamples) {
    return {
      phi: null,
      intercept: null,
      halfLifePeriods: null,
      sampleSize: n,
      minSamples,
      sufficient: false,
      reason: "INSUFFICIENT_SAMPLES",
    };
  }

  const xs = series.map((v, i) => toDec(v, `series[${i}]`));
  const pairs = n - 1;
  const pairsDec = new D(pairs);

  let sumX = ZERO;
  let sumY = ZERO;
  for (let i = 0; i < pairs; i++) {
    sumX = sumX.plus(xs[i]!);
    sumY = sumY.plus(xs[i + 1]!);
  }
  const meanX = sumX.div(pairsDec);
  const meanY = sumY.div(pairsDec);

  let cov = ZERO;
  let varX = ZERO;
  for (let i = 0; i < pairs; i++) {
    const dx = xs[i]!.minus(meanX);
    const dy = xs[i + 1]!.minus(meanY);
    cov = cov.plus(dx.mul(dy));
    varX = varX.plus(dx.mul(dx));
  }

  if (varX.eq(ZERO)) {
    return {
      phi: null,
      intercept: meanY,
      halfLifePeriods: null,
      sampleSize: n,
      minSamples,
      sufficient: true,
      reason: "ZERO_VARIANCE",
    };
  }

  const phi = cov.div(varX);
  const intercept = meanY.minus(phi.mul(meanX));

  if (phi.lte(ZERO)) {
    return {
      phi,
      intercept,
      halfLifePeriods: null,
      sampleSize: n,
      minSamples,
      sufficient: true,
      reason: "NON_POSITIVE_PHI",
    };
  }
  if (phi.gte(ONE)) {
    return {
      phi,
      intercept,
      halfLifePeriods: null,
      sampleSize: n,
      minSamples,
      sufficient: true,
      reason: "NON_STATIONARY_UNIT_ROOT",
    };
  }

  const halfLifePeriods = LN_2.neg().div(phi.ln());
  return {
    phi,
    intercept,
    halfLifePeriods,
    sampleSize: n,
    minSamples,
    sufficient: true,
    reason: null,
  };
}
