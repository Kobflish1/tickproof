#!/usr/bin/env python3
"""Exact TypeScript (@tickproof/quant) <-> Python Decimal(prec=50) parity verifier (G01).

Invokes Node.js against built `packages/quant/dist/index.js` and asserts `|diff| <= 1e-12`
across 28 core mathematical identities + live Mainnet golden snapshot pools (including
Raydium CLMM, Orca Whirlpool, Meteora DLMM, and Token-2022 ScaledUiAmount TLV 25).
"""

from __future__ import annotations

from decimal import Decimal
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
ORACLE_DIR = Path(__file__).resolve().parent
DIST_ENTRY = ROOT / "packages" / "quant" / "dist" / "index.js"
SNAPSHOT_PATH = ROOT / "fixtures" / "mainnet_golden_snapshot.json"

sys.path.insert(0, str(ORACLE_DIR))
import tickproof_quant_oracle as pyo  # noqa: E402

TOL = Decimal("1e-12")

NODE_RUNNER = r"""
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const [distPath, snapPath] = process.argv.slice(1);
const q = await import(pathToFileURL(distPath).href);
const snap = JSON.parse(fs.readFileSync(snapPath, "utf-8"));

const s1 = new q.D("730.705006").sqrt();
const s2 = new q.D("730.272935").sqrt();
const l1 = q.poolLiquidityRawToHuman("4280975837197", 8, 6);
const l2 = q.poolLiquidityRawToHuman("3791045828739", 8, 6);
const lu1 = q.clmmLiquidityFromUsd(10000, s1, "26.5", "27.5");
const lu2 = q.clmmLiquidityFromUsd(10000, s2, "26.5", "27.5");
const luC = q.clmmLiquidityFromUsd(10000, 27, "26.5", "27.5");
const fee1 = new q.D("535500").mul(q.raydiumClmmNetLpFeeBps(1000, 120000, 40000)).div(10000);
const fee2 = new q.D("2633000").mul(q.raydiumClmmNetLpFeeBps(100, 120000, 40000)).div(10000);
const lvr1 = q.continuousLvrDaily(lu1, s1, "0.18", "26.5", "27.5");
const lvr2 = q.continuousLvrDaily(lu2, s2, "0.18", "26.5", "27.5");
const lvrC = q.continuousLvrDaily(luC, 27, "0.18", "26.5", "27.5");
const apr1Live = fee1.mul(lu1.div(l1.plus(lu1))).minus(lvr1).div(10000).mul(36500);
const apr2Live = fee2.mul(lu2.div(l2.plus(lu2))).minus(lvr2).div(10000).mul(36500);
const apr1S27 = fee1.mul(luC.div(l1.plus(luC))).minus(lvrC).div(10000).mul(36500);
const apr2S27 = fee2.mul(luC.div(l2.plus(luC))).minus(lvrC).div(10000).mul(36500);

const mmrP1 = q.mmrPoissonTradeProb("0.001", "0.18");
const mmrP2 = q.mmrPoissonTradeProb("0.0001", "0.18");
const mmrP1Log = q.mmrPoissonTradeProb("0.001", "0.18", { exactLogSpread: true });

const swap01 = q.clmmSingleTickSwapRaw({
  lRaw: "140000000000000",
  sqrtPriceRaw: "0.25",
  amountInRaw: "1000000000000",
  feeRate: "0.0004",
  zeroForOne: true,
  vaultOutRaw: "1000000000000000",
});
const swap10 = q.clmmSingleTickSwapRaw({
  lRaw: "140000000000000",
  sqrtPriceRaw: "0.25",
  amountInRaw: "62500000000",
  feeRate: "0.0004",
  zeroForOne: false,
  vaultOutRaw: "1000000000000000",
});
const swapZeroL = q.clmmSingleTickSwapRaw({
  lRaw: "0",
  sqrtPriceRaw: "0.25",
  amountInRaw: "1000",
  feeRate: "0.0004",
  zeroForOne: true,
  vaultOutRaw: "1000000",
});
const swapClamp01 = q.clmmSingleTickSwapRaw({
  lRaw: "140000000000000",
  sqrtPriceRaw: "0.25",
  amountInRaw: "1000000000000",
  feeRate: "0.0004",
  zeroForOne: true,
  vaultOutRaw: "10000000000",
});
const swapClamp10 = q.clmmSingleTickSwapRaw({
  lRaw: "140000000000000",
  sqrtPriceRaw: "0.25",
  amountInRaw: "62500000000",
  feeRate: "0.0004",
  zeroForOne: false,
  vaultOutRaw: "100000000000",
});
const overlapReplay = q.replayClmmOhlcv({
  candles: [
    [1700000000, "144", "144", "144", "144", "10000"],
    [1700086400, "110", "121", "79", "90", "10000"],
    [1700172800, "380", "441", "361", "420", "10000"],
  ],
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
const nvdaxInv = q.vaultUsdInvarianceCheck(
  "1502037095873",
  8,
  "132.51847843633297",
  "1.0028200945446666"
);
const tickRoundtrip = [-85099, -8949, -1, 0, 1, 10, 100, 1000, 2799, 13980, 18725, 19859, 19868, 50000, 100000]
  .map((t) => q.priceToTick(q.tickToPrice(t, 8, 6), 8, 6));
const cross = q.clmmVenueCrossoverQuote("11572143.70", "0.001", "10244756.42", "0.0001");
const cpmm = q.cpmmSwapExactIn("100000", "5500000", "1000", "0.0025");

const metActive = q.meteoraDlmmFeeBps({
  baseFactor: 10000, binStep: 10, powerFactor: 0, variableFeeControl: 40000,
  volatilityAccumulator: 10636, filterPeriod: 30, decayPeriod: 600,
  reductionFactor: 5000, elapsedSeconds: 5, protocolShare: 1000,
});
const metStep = q.meteoraDlmmFeeBps({
  baseFactor: 10000, binStep: 10, powerFactor: 0, variableFeeControl: 40000,
  volatilityAccumulator: 10636, filterPeriod: 30, decayPeriod: 600,
  reductionFactor: 5000, elapsedSeconds: 120, protocolShare: 1000,
});
const metZero = q.meteoraDlmmFeeBps({
  baseFactor: 10000, binStep: 4, powerFactor: 0, variableFeeControl: 120000,
  volatilityAccumulator: 46401, filterPeriod: 30, decayPeriod: 600,
  reductionFactor: 5000, elapsedSeconds: 600, protocolShare: 1000,
});

const binFund = q.fundingSimpleAprAndCompoundedApy("0.008875", 8);
const gateFund = q.fundingSimpleAprAndCompoundedApy("-0.02225", 8);
const hlFund = q.fundingSimpleAprAndCompoundedApy("0.00125", 1);

const ww = q.whalleyWilmottBand({ costRate: "0.0005", gamma: "-0.078125", riskAversion: "0.001", spotPrice: "400" });
const geoSeries = Array.from({ length: 35 }, (_, i) => new q.D("0.75").pow(i).toString());
const ar1Geo = q.ar1HalfLife(geoSeries);
const ar1Osc = q.ar1HalfLife(Array.from({ length: 35 }, (_, i) => (i % 2 === 0 ? "1" : "-1")));

const ddRes = q.equityMaxDdAndDownsideVar(["0.10", "-0.20", "0.05", "-0.10"]);
const psrOk = q.psrVariance("2", "-1", "5", 101);
const psrNull = q.psrVariance("2", "-1", "5", 2);

const volCandles = [
  [1700000000, "730", "732.5", "728.8", "731.1", "20000"],
  [1700003600, "731.1", "734.0", "730.2", "730.5", "25000"],
  [1700007200, "730.5", "731.8", "727.4", "729.0", "30000"],
  [1700010800, "729.0", "732.2", "728.5", "731.6", "22000"],
  [1700014400, "731.6", "735.0", "730.9", "733.4", "19000"],
];
const vol = q.realizedVolEstimators(volCandles, 8760);

const receiptObj = {
  schema: "tickproof.receipt.v1",
  pool: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
  deposit_usd: "10000",
  net_apr_pct: "15.70",
  nested: { z: 2, a: "x" },
};
const receiptSha = await q.canonicalReceiptSha256(receiptObj);
const memo = q.buildSplMemoPayload(receiptSha, "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE");

const spyxDaily = snap.ohlcv_day["6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"];
const gap = q.nyseWeekendGapRisk(spyxDaily);

const livePools = {};
for (const pl of snap.flagship_pools) {
  const rs = pl.rpc_state;
  if (rs.layout === "raydium_clmm_pool_state" || rs.layout === "orca_whirlpool") {
    livePools[pl.address] = {
      layout: rs.layout,
      price_raw: q.sqrtPriceX64ToHumanPrice(rs.sqrt_price_x64, rs.dec0, rs.dec1).toString(),
      price_inv: q.sqrtPriceX64ToHumanPrice(rs.sqrt_price_x64, rs.dec0, rs.dec1, { invert: true }).toString(),
      l_human: q.poolLiquidityRawToHuman(rs.active_liquidity_raw, rs.dec0, rs.dec1).toString(),
      net_fee_bps: rs.layout === "raydium_clmm_pool_state"
        ? q.raydiumClmmNetLpFeeBps(rs.trade_fee_ppm, rs.protocol_fee_ppm, rs.fund_fee_ppm).toString()
        : q.orcaWhirlpoolNetLpFeeBps(rs.trade_fee_ppm, rs.protocol_fee_bps_of_fee).toString(),
    };
  } else if (rs.layout === "meteora_dlmm_lbpair") {
    const mf = q.meteoraDlmmFeeBps({
      baseFactor: rs.base_factor,
      binStep: rs.bin_step,
      powerFactor: rs.base_fee_power_factor,
      variableFeeControl: rs.variable_fee_control,
      volatilityAccumulator: rs.volatility_accumulator,
      filterPeriod: rs.filter_period,
      decayPeriod: rs.decay_period,
      reductionFactor: rs.reduction_factor,
      elapsedSeconds: rs.snapshot_dt_s,
      protocolShare: rs.protocol_share,
    });
    livePools[pl.address] = {
      layout: rs.layout,
      gross_fee_bps: mf.grossFeeBps.toString(),
      net_fee_bps: mf.netLpFeeBps.toString(),
      var_fee_bps: mf.variableFeeBps.toString(),
    };
  }
}

const out = {
  tslax_L: q.clmmLiquidityFromUsd(10000, 20, 16, 25).toString(),
  tslax_cap_eff: q.clmmCapitalEfficiency(20, 16, 25).toString(),
  tslax_il_up: q.clmmValueAndIl(1250, 20, 25, 16, 25).ilUsd.toString(),
  tslax_il_dn: q.clmmValueAndIl(1250, 20, 16, 16, 25).ilUsd.toString(),
  tslax_gamma: q.clmmDeltaGamma(1250, 20, 16, 25).gamma.toString(),
  tslax_dead_ret: q.clmmValueAndIl(1250, 20, 0, 16, 25).totalReturnPct.toString(),
  vhodl_zero_il: q.clmmValueAndIl(1250, 16, 0, 16, 25).ilRel.toString(),
  odd_scale_9_6: q.liquidityScaleFactor(9, 6).toString(),
  odd_l_human: q.poolLiquidityRawToHuman("141647616201564", 9, 6).toString(),
  sqrt_p_orca: q.sqrtPriceX64ToHumanPrice("4334183922019900499", 9, 6).toString(),
  ray_fee_10bps: q.raydiumClmmNetLpFeeBps(1000, 120000, 40000).toString(),
  orca_fee_4bps: q.orcaWhirlpoolNetLpFeeBps(400, 1300).toString(),
  met_active_net: metActive.netLpFeeBps.toString(),
  met_step_net: metStep.netLpFeeBps.toString(),
  met_zero_net: metZero.netLpFeeBps.toString(),
  spyx_apr1_live: apr1Live.toString(),
  spyx_apr2_live: apr2Live.toString(),
  spyx_apr1_s27: apr1S27.toString(),
  spyx_apr2_s27: apr2S27.toString(),
  spyx_be_sigma1: q.breakEvenSigma({ poolDailyNetFeeUsd: fee1, poolLiquidityHuman: l1, userLiquidityHuman: lu1, sSpot: s1 }).toString(),
  spyx_be_sigma2: q.breakEvenSigma({ poolDailyNetFeeUsd: fee2, poolLiquidityHuman: l2, userLiquidityHuman: lu2, sSpot: s2 }).toString(),
  mmr_p1: mmrP1.toString(),
  mmr_p2: mmrP2.toString(),
  mmr_ratio: mmrP2.div(mmrP1).toString(),
  mmr_p1_log: mmrP1Log.toString(),
  nvdax_ui_price: q.scaledUiPrice("133.092", "1.0028200945446666").toString(),
  spyx_phantom_bps: q.scaledPhantomPremiumBps("1.007474126658766").toString(),
  spyx_ui_floor: q.token2022UiAmountFloor("129427599099", 8, "1.007474126658766").toString(),
  spyx_inv_diff: q.vaultUsdInvarianceCheck("129427599099", 8, "730.705006", "1.007474126658766").invariantDiffExact.toString(),
  swap01_out: swap01.amountOutRaw.toString(),
  swap10_snext: swap10.sqrtPriceNextRaw.toString(),
  swap_zero_l_bps: swapZeroL.totalCostBps.toString(),
  swap_zero_l_impact: swapZeroL.impactBps.toString(),
  swap_zero_l_exhausted: swapZeroL.vaultExhausted,
  swap_clamp01_snext: swapClamp01.sqrtPriceNextRaw.toString(),
  swap_clamp01_bps: swapClamp01.totalCostBps.toString(),
  swap_clamp01_exhausted: swapClamp01.vaultExhausted,
  swap_clamp10_snext: swapClamp10.sqrtPriceNextRaw.toString(),
  swap_clamp10_bps: swapClamp10.totalCostBps.toString(),
  swap_clamp10_exhausted: swapClamp10.vaultExhausted,
  active_mult_eff0: q.activeScaledUiMultiplier("1.0", "1.05", 0, 100).toString(),
  nvdax_floor_diff: nvdaxInv.usdFromRaw.minus(nvdaxInv.usdFromUiFloored).toString(),
  nvdax_tick_2799: q.priceToTick(q.tickToPrice(2799, 8, 6), 8, 6),
  tick_roundtrip_8_6: tickRoundtrip,
  overlap_lvr_flat: overlapReplay.equityCurve[0].barLvrUsd.toString(),
  overlap_lvr_lo: overlapReplay.equityCurve[1].barLvrUsd.toString(),
  overlap_lvr_hi: overlapReplay.equityCurve[2].barLvrUsd.toString(),
  overlap_lvr_cum: overlapReplay.cumLvrUsd.toString(),
  crossover_q: cross.crossoverQuote.toString(),
  crossover_cost_bps: cross.costAtCrossoverBps.toString(),
  cpmm_out: cpmm.amountOut.toString(),
  cpmm_total_bps: cpmm.totalBps.toString(),
  bin_apr: binFund.simpleAprPct.toString(),
  bin_apy: binFund.compoundedApyPct.toString(),
  gate_apr: gateFund.simpleAprPct.toString(),
  gate_apy: gateFund.compoundedApyPct.toString(),
  hl_apy: hlFund.compoundedApyPct.toString(),
  ww_half_width: ww.deltaHalfWidth.toString(),
  ar1_geo_phi: ar1Geo.phi.toString(),
  ar1_geo_hl: ar1Geo.halfLifePeriods.toString(),
  ar1_osc_hl: ar1Osc.halfLifePeriods,
  dd_max: ddRes.maxDrawdown.toString(),
  dd_dsvar: ddRes.downsideVariance.toString(),
  psr_ok: psrOk.toString(),
  psr_null: psrNull,
  vol_cc: vol.closeToClose.toString(),
  vol_pk: vol.parkinson.toString(),
  vol_rs: vol.rogersSatchell.toString(),
  gap_sig_daily: gap.sigmaDaily.toString(),
  gap_var95: gap.parametricVar95Pct.toString(),
  gap_cvar99: gap.parametricCvar99Pct.toString(),
  receipt_sha: receiptSha,
  memo_str: memo.memo,
  memo_bytes: memo.byteLength,
  live_pools: livePools,
};
process.stdout.write(JSON.stringify(out));
"""


def main() -> None:
    if not DIST_ENTRY.exists():
        raise SystemExit(f"Missing built quant package: {DIST_ENTRY}. Run npm run build first.")
    if not SNAPSHOT_PATH.exists():
        raise SystemExit(f"Missing golden snapshot: {SNAPSHOT_PATH}.")

    proc = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_RUNNER, str(DIST_ENTRY), str(SNAPSHOT_PATH)],
        capture_output=True,
        text=True,
        check=True,
    )
    ts = json.loads(proc.stdout)
    snap = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))

    # Compute independent Python Decimal(prec=50) reference values
    s1 = Decimal("730.705006").sqrt()
    s2 = Decimal("730.272935").sqrt()
    l1 = pyo.pool_liquidity_raw_to_human("4280975837197", 8, 6)
    l2 = pyo.pool_liquidity_raw_to_human("3791045828739", 8, 6)
    lu1 = pyo.clmm_liquidity_from_usd(10000, s1, "26.5", "27.5")
    lu2 = pyo.clmm_liquidity_from_usd(10000, s2, "26.5", "27.5")
    lu_c = pyo.clmm_liquidity_from_usd(10000, 27, "26.5", "27.5")
    fee1 = Decimal("535500") * pyo.raydium_clmm_net_lp_fee_bps(1000, 120000, 40000) / Decimal(10000)
    fee2 = Decimal("2633000") * pyo.raydium_clmm_net_lp_fee_bps(100, 120000, 40000) / Decimal(10000)
    lvr1 = pyo.continuous_lvr_daily(lu1, s1, "0.18", "26.5", "27.5")
    lvr2 = pyo.continuous_lvr_daily(lu2, s2, "0.18", "26.5", "27.5")
    lvr_c = pyo.continuous_lvr_daily(lu_c, 27, "0.18", "26.5", "27.5")

    mmr_p1 = pyo.mmr_poisson_trade_prob("0.001", "0.18")
    mmr_p2 = pyo.mmr_poisson_trade_prob("0.0001", "0.18")
    mmr_p1_log = pyo.mmr_poisson_trade_prob("0.001", "0.18", exact_log_spread=True)

    sw01 = pyo.clmm_single_tick_swap_raw("140000000000000", "0.25", "1000000000000", "0.0004", True, "1000000000000000")
    sw10 = pyo.clmm_single_tick_swap_raw("140000000000000", "0.25", "62500000000", "0.0004", False, "1000000000000000")
    sw_zero_l = pyo.clmm_single_tick_swap_raw("0", "0.25", "1000", "0.0004", True, "1000000")
    sw_clamp01 = pyo.clmm_single_tick_swap_raw("140000000000000", "0.25", "1000000000000", "0.0004", True, "10000000000")
    sw_clamp10 = pyo.clmm_single_tick_swap_raw("140000000000000", "0.25", "62500000000", "0.0004", False, "100000000000")
    py_overlap = pyo.replay_clmm_ohlcv(
        candles=[
            [1700000000, "144", "144", "144", "144", "10000"],
            [1700086400, "110", "121", "79", "90", "10000"],
            [1700172800, "380", "441", "361", "420", "10000"],
        ],
        deposit_usd="10000",
        price_lower="100",
        price_upper="400",
        pool_liquidity_human="100000",
        net_lp_fee_rate="0.001",
        sigma_annual="0.4",
        bar_seconds=86400,
        days_per_year=365,
        entry_price="144",
    )
    nv_raw_h = Decimal("1502037095873") / (Decimal(10) ** 8)
    nv_p_raw = Decimal("132.51847843633297")
    nv_m = Decimal("1.0028200945446666")
    nv_ui_floor = pyo.token2022_ui_amount_floor("1502037095873", 8, nv_m)
    nv_floor_diff_py = (nv_raw_h * nv_p_raw) - (nv_ui_floor * (nv_p_raw / nv_m))
    cross_q, cross_bps = pyo.clmm_venue_crossover_quote("11572143.70", "0.001", "10244756.42", "0.0001")  # type: ignore[misc]
    cp_out, cp_bps, _, _ = pyo.cpmm_swap_exact_in("100000", "5500000", "1000", "0.0025")

    _, bin_apr, bin_apy = pyo.funding_simple_apr_and_compounded_apy("0.008875", 8)
    _, gate_apr, gate_apy = pyo.funding_simple_apr_and_compounded_apy("-0.02225", 8)
    _, _, hl_apy = pyo.funding_simple_apr_and_compounded_apy("0.00125", 1)

    geo = [Decimal("0.75") ** i for i in range(35)]
    ar1_phi, ar1_hl, _ = pyo.ar1_half_life(geo)
    _, ar1_osc_hl, _ = pyo.ar1_half_life([1 if i % 2 == 0 else -1 for i in range(35)])

    _, dd_max, dd_ds = pyo.equity_max_dd_and_downside_var(["0.10", "-0.20", "0.05", "-0.10"])

    vol_candles = [
        [1700000000, "730", "732.5", "728.8", "731.1", "20000"],
        [1700003600, "731.1", "734.0", "730.2", "730.5", "25000"],
        [1700007200, "730.5", "731.8", "727.4", "729.0", "30000"],
        [1700010800, "729.0", "732.2", "728.5", "731.6", "22000"],
        [1700014400, "731.6", "735.0", "730.9", "733.4", "19000"],
    ]
    vol = pyo.realized_vol_estimators(vol_candles, 8760)
    gap = pyo.nyse_weekend_gap_parametric(snap["ohlcv_day"]["6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"])

    raw_checks: list[tuple[str, str, Decimal]] = [
        ("tslax_L", ts["tslax_L"], pyo.clmm_liquidity_from_usd(10000, 20, 16, 25)),
        ("tslax_cap_eff", ts["tslax_cap_eff"], pyo.clmm_capital_efficiency(20, 16, 25)),
        ("tslax_il_up", ts["tslax_il_up"], pyo.clmm_value_and_il(1250, 20, 25, 16, 25)["il_usd"]),
        ("tslax_il_dn", ts["tslax_il_dn"], pyo.clmm_value_and_il(1250, 20, 16, 16, 25)["il_usd"]),
        ("tslax_gamma", ts["tslax_gamma"], pyo.clmm_delta_gamma(1250, 20, 16, 25)[1]),
        ("tslax_dead_ret", ts["tslax_dead_ret"], pyo.clmm_value_and_il(1250, 20, 0, 16, 25)["total_return_pct"]),
        ("vhodl_zero_il", ts["vhodl_zero_il"], pyo.clmm_value_and_il(1250, 16, 0, 16, 25)["il_rel"]),
        ("odd_scale_9_6", ts["odd_scale_9_6"], pyo.liquidity_scale_factor(9, 6)),
        ("odd_l_human", ts["odd_l_human"], pyo.pool_liquidity_raw_to_human("141647616201564", 9, 6)),
        ("sqrt_p_orca", ts["sqrt_p_orca"], pyo.sqrt_price_x64_to_human_price("4334183922019900499", 9, 6)),
        ("ray_fee_10bps", ts["ray_fee_10bps"], pyo.raydium_clmm_net_lp_fee_bps(1000, 120000, 40000)),
        ("orca_fee_4bps", ts["orca_fee_4bps"], pyo.orca_whirlpool_net_lp_fee_bps(400, 1300)),
        ("met_active_net", ts["met_active_net"], pyo.meteora_dlmm_fee_bps(10000, 10, 0, 40000, 10636, 30, 600, 5000, 5, 1000)["net_lp_fee_bps"]),
        ("met_step_net", ts["met_step_net"], pyo.meteora_dlmm_fee_bps(10000, 10, 0, 40000, 10636, 30, 600, 5000, 120, 1000)["net_lp_fee_bps"]),
        ("met_zero_net", ts["met_zero_net"], pyo.meteora_dlmm_fee_bps(10000, 4, 0, 120000, 46401, 30, 600, 5000, 600, 1000)["net_lp_fee_bps"]),
        ("spyx_apr1_live", ts["spyx_apr1_live"], (fee1 * (lu1 / (l1 + lu1)) - lvr1) / Decimal(10000) * Decimal(36500)),
        ("spyx_apr2_live", ts["spyx_apr2_live"], (fee2 * (lu2 / (l2 + lu2)) - lvr2) / Decimal(10000) * Decimal(36500)),
        ("spyx_apr1_s27", ts["spyx_apr1_s27"], (fee1 * (lu_c / (l1 + lu_c)) - lvr_c) / Decimal(10000) * Decimal(36500)),
        ("spyx_apr2_s27", ts["spyx_apr2_s27"], (fee2 * (lu_c / (l2 + lu_c)) - lvr_c) / Decimal(10000) * Decimal(36500)),
        ("spyx_be_sigma1", ts["spyx_be_sigma1"], pyo.break_even_sigma(fee1, l1, lu1, s1)),
        ("spyx_be_sigma2", ts["spyx_be_sigma2"], pyo.break_even_sigma(fee2, l2, lu2, s2)),
        ("mmr_p1", ts["mmr_p1"], mmr_p1),
        ("mmr_p2", ts["mmr_p2"], mmr_p2),
        ("mmr_ratio", ts["mmr_ratio"], mmr_p2 / mmr_p1),
        ("mmr_p1_log", ts["mmr_p1_log"], mmr_p1_log),
        ("nvdax_ui_price", ts["nvdax_ui_price"], pyo.scaled_ui_price("133.092", "1.0028200945446666")),
        ("spyx_phantom_bps", ts["spyx_phantom_bps"], pyo.scaled_phantom_premium_bps("1.007474126658766")),
        ("spyx_ui_floor", ts["spyx_ui_floor"], pyo.token2022_ui_amount_floor("129427599099", 8, "1.007474126658766")),
        ("spyx_inv_diff", ts["spyx_inv_diff"], Decimal("0")),
        ("swap01_out", ts["swap01_out"], sw01["amount_out_raw"]),
        ("swap10_snext", ts["swap10_snext"], sw10["sqrt_price_next_raw"]),
        ("swap_zero_l_bps", ts["swap_zero_l_bps"], sw_zero_l["total_cost_bps"]),
        ("swap_zero_l_impact", ts["swap_zero_l_impact"], sw_zero_l["impact_bps"]),
        ("swap_clamp01_snext", ts["swap_clamp01_snext"], sw_clamp01["sqrt_price_next_raw"]),
        ("swap_clamp01_bps", ts["swap_clamp01_bps"], sw_clamp01["total_cost_bps"]),
        ("swap_clamp10_snext", ts["swap_clamp10_snext"], sw_clamp10["sqrt_price_next_raw"]),
        ("swap_clamp10_bps", ts["swap_clamp10_bps"], sw_clamp10["total_cost_bps"]),
        ("active_mult_eff0", ts["active_mult_eff0"], pyo.active_scaled_ui_multiplier("1.0", "1.05", 0, 100)),
        ("nvdax_floor_diff", ts["nvdax_floor_diff"], nv_floor_diff_py),
        ("overlap_lvr_flat", ts["overlap_lvr_flat"], py_overlap["bar_lvrs"][0]),
        ("overlap_lvr_lo", ts["overlap_lvr_lo"], py_overlap["bar_lvrs"][1]),
        ("overlap_lvr_hi", ts["overlap_lvr_hi"], py_overlap["bar_lvrs"][2]),
        ("overlap_lvr_cum", ts["overlap_lvr_cum"], py_overlap["cum_lvr_usd"]),
        ("crossover_q", ts["crossover_q"], cross_q),
        ("crossover_cost_bps", ts["crossover_cost_bps"], cross_bps),
        ("cpmm_out", ts["cpmm_out"], cp_out),
        ("cpmm_total_bps", ts["cpmm_total_bps"], cp_bps),
        ("bin_apr", ts["bin_apr"], bin_apr),
        ("bin_apy", ts["bin_apy"], bin_apy),
        ("gate_apr", ts["gate_apr"], gate_apr),
        ("gate_apy", ts["gate_apy"], gate_apy),
        ("hl_apy", ts["hl_apy"], hl_apy),
        ("ww_half_width", ts["ww_half_width"], pyo.whalley_wilmott_band("0.0005", "-0.078125", "0.001", "400")),
        ("ar1_geo_phi", ts["ar1_geo_phi"], ar1_phi),  # type: ignore[arg-type]
        ("ar1_geo_hl", ts["ar1_geo_hl"], ar1_hl),  # type: ignore[arg-type]
        ("dd_max", ts["dd_max"], dd_max),
        ("dd_dsvar", ts["dd_dsvar"], dd_ds),
        ("psr_ok", ts["psr_ok"], pyo.psr_variance("2", "-1", "5", 101)),  # type: ignore[arg-type]
        ("vol_cc", ts["vol_cc"], vol["close_to_close"]),  # type: ignore[arg-type]
        ("vol_pk", ts["vol_pk"], vol["parkinson"]),  # type: ignore[arg-type]
        ("vol_rs", ts["vol_rs"], vol["rogers_satchell"]),  # type: ignore[arg-type]
        ("gap_sig_daily", ts["gap_sig_daily"], gap["sigma_daily"]),  # type: ignore[arg-type]
        ("gap_var95", ts["gap_var95"], gap["var95"]),  # type: ignore[arg-type]
        ("gap_cvar99", ts["gap_cvar99"], gap["cvar99"]),  # type: ignore[arg-type]
    ]

    # Add live golden snapshot pool parity checks (all 9 Mainnet pools!)
    for pl in snap["flagship_pools"]:
        addr = pl["address"]
        rs = pl["rpc_state"]
        ts_p = ts["live_pools"][addr]
        tag = f"live_{addr[:8]}"
        if rs["layout"] in ("raydium_clmm_pool_state", "orca_whirlpool"):
            raw_checks.append((f"{tag}_price_raw", ts_p["price_raw"], pyo.sqrt_price_x64_to_human_price(rs["sqrt_price_x64"], rs["dec0"], rs["dec1"])))
            raw_checks.append((f"{tag}_price_inv", ts_p["price_inv"], pyo.sqrt_price_x64_to_human_price(rs["sqrt_price_x64"], rs["dec0"], rs["dec1"], invert=True)))
            raw_checks.append((f"{tag}_l_human", ts_p["l_human"], pyo.pool_liquidity_raw_to_human(rs["active_liquidity_raw"], rs["dec0"], rs["dec1"])))
            if rs["layout"] == "raydium_clmm_pool_state":
                py_fee = pyo.raydium_clmm_net_lp_fee_bps(rs["trade_fee_ppm"], rs["protocol_fee_ppm"], rs["fund_fee_ppm"])
            else:
                py_fee = pyo.orca_whirlpool_net_lp_fee_bps(rs["trade_fee_ppm"], rs["protocol_fee_bps_of_fee"])
            raw_checks.append((f"{tag}_net_fee_bps", ts_p["net_fee_bps"], py_fee))
        elif rs["layout"] == "meteora_dlmm_lbpair":
            py_m = pyo.meteora_dlmm_fee_bps(
                rs["base_factor"],
                rs["bin_step"],
                rs["base_fee_power_factor"],
                rs["variable_fee_control"],
                rs["volatility_accumulator"],
                rs["filter_period"],
                rs["decay_period"],
                rs["reduction_factor"],
                rs["snapshot_dt_s"],
                rs["protocol_share"],
            )
            raw_checks.append((f"{tag}_gross_fee_bps", ts_p["gross_fee_bps"], py_m["gross_fee_bps"]))
            raw_checks.append((f"{tag}_net_fee_bps", ts_p["net_fee_bps"], py_m["net_lp_fee_bps"]))
            raw_checks.append((f"{tag}_var_fee_bps", ts_p["var_fee_bps"], py_m["variable_fee_bps"]))

    max_diff = Decimal("0")
    max_key = ""
    failures: list[str] = []

    nonzero_count = 0
    for name, ts_val_str, py_val in raw_checks:
        ts_val = Decimal(ts_val_str)
        diff = abs(ts_val - py_val)
        if diff > 0:
            nonzero_count += 1
        if diff > max_diff:
            max_diff = diff
            max_key = name
        if diff > TOL:
            failures.append(f"FAIL {name}: ts={ts_val} py={py_val} diff={diff}")

    # Exact discrete / hash checks
    discrete_checks = 0
    assert ts["ar1_osc_hl"] is None and ar1_osc_hl is None, "AR(1) oscillatory phi <= 0 must return null"
    discrete_checks += 1
    assert ts["psr_null"] is None and pyo.psr_variance("2", "-1", "5", 2) is None, "PSR N<=2 must return null"
    discrete_checks += 1
    assert ts["nvdax_tick_2799"] == 2799 and pyo.price_to_tick(pyo.tick_to_price(2799, 8, 6), 8, 6) == 2799, "P0-10 NVDAx tick 2799 mismatch"
    discrete_checks += 1
    expected_ticks = [-85099, -8949, -1, 0, 1, 10, 100, 1000, 2799, 13980, 18725, 19859, 19868, 50000, 100000]
    py_ticks = [pyo.price_to_tick(pyo.tick_to_price(t, 8, 6), 8, 6) for t in expected_ticks]
    assert ts["tick_roundtrip_8_6"] == expected_ticks and py_ticks == expected_ticks, "P0-10 tick roundtrip mismatch"
    discrete_checks += 1
    assert ts["swap_zero_l_exhausted"] is True and sw_zero_l["vault_exhausted"] is True, "P1-07 zero-L exhausted flag mismatch"
    assert ts["swap_clamp01_exhausted"] is True and sw_clamp01["vault_exhausted"] is True, "P1-07 clamp01 exhausted flag mismatch"
    assert ts["swap_clamp10_exhausted"] is True and sw_clamp10["vault_exhausted"] is True, "P1-07 clamp10 exhausted flag mismatch"
    discrete_checks += 1

    py_sha = pyo.canonical_receipt_sha256({
        "schema": "tickproof.receipt.v1",
        "pool": "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
        "deposit_usd": "10000",
        "net_apr_pct": "15.70",
        "nested": {"z": 2, "a": "x"},
    })
    assert ts["receipt_sha"] == py_sha, f"Receipt SHA mismatch: ts={ts['receipt_sha']} py={py_sha}"
    discrete_checks += 1

    py_memo, py_memo_len = pyo.build_spl_memo_payload(py_sha, "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE")
    assert ts["memo_str"] == py_memo and ts["memo_bytes"] == 86 and py_memo_len == 86, "SPL Memo v2 mismatch"
    discrete_checks += 1

    # Verify snapshot canonical SHA-256 independently
    rec_sha = snap["snapshot_sha256"]
    snap_body = {k: v for k, v in snap.items() if k != "snapshot_sha256"}
    assert pyo.canonical_receipt_sha256(snap_body) == rec_sha, "Golden snapshot SHA-256 mismatch!"
    discrete_checks += 1

    if failures:
        for f in failures:
            print(f, file=sys.stderr)
        raise SystemExit(1)

    total = len(raw_checks) + discrete_checks
    max_str = "0 (exact 50-digit match)" if max_diff == 0 else f"{float(max_diff):.3e} (at {max_key}, decimal={max_diff})"
    print(f"[PASS] TS <-> Python Decimal(prec=50) parity: {total}/{total} checks passed ({len(raw_checks)} numeric [{nonzero_count} nonzero <= tol] + {discrete_checks} exact hash/guard)")
    print(f"[PASS] Max absolute diff across all {len(raw_checks)} numeric checks: {max_str}; tol={TOL:.1e}")


if __name__ == "__main__":
    main()
