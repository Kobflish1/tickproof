import { useEffect, useMemo, useState } from "react";
import { ShieldAlert, Zap } from "lucide-react";
import {
  breakEvenSigma,
  clmmCapitalEfficiency,
  clmmLiquidityFromUsd,
  clmmValueAndIl,
  continuousLvrDaily,
  meteoraDlmmFeeBps,
  orcaWhirlpoolFeeBreakdown,
  poolLiquidityRawToHuman,
  raydiumClmmFeeBreakdown,
  realizedVolEstimators,
  replayClmmOhlcv,
  sqrtPriceX64ToHumanPrice,
} from "@tickproof/quant";
import {
  fetchPoolDetailAdaptive,
  fetchPoolOhlcvAdaptive,
  fetchPoolTradesAdaptive,
} from "../api/client";
import { buildNormalizedHygieneMatrix } from "../api/normalizers";
import type {
  DataTierMode,
  GoldenReplayDump,
  GoldenSnapshotFixture,
  OhlcvCandleTuple,
  PoolDetail,
  PoolTrade,
} from "../api/types";
import { LpReplayChart, type ReplaySeriesPoint } from "../charts/LpReplayChart";
import { OhlcvRangeChart } from "../charts/OhlcvRangeChart";
import { ProtocolByteMapChart } from "../charts/ProtocolByteMapChart";
import { BlinkDrawer } from "../components/BlinkDrawer";
import { OpticalSelect } from "../components/OpticalSelect";
import { VernierSlider } from "../components/VernierSlider";
import { FLAGSHIP_ADDRESSES } from "../lib/constants";
import {
  formatBps,
  formatInt,
  formatNum,
  formatPct,
  formatPoolLabel,
  formatShortAddr,
  formatStatusLabel,
  formatUsd,
  formatUsdCompact,
  formatUtcShort,
  statusStampClass,
} from "../lib/format";
import { emitSfx } from "../telemetry/sfx";

interface PoolDetailViewProps {
  address: string;
  dump: GoldenReplayDump;
  fixture: GoldenSnapshotFixture | null;
  mode: DataTierMode;
  apiBaseUrl: string;
  onNavigate: (hash: string) => void;
}

export function PoolDetailView({
  address,
  dump,
  fixture,
  mode,
  apiBaseUrl,
  onNavigate,
}: PoolDetailViewProps) {
  const fallbackPool =
    dump.pools[address]?.pool ?? dump.pools[FLAGSHIP_ADDRESSES.spyx10bps]!.pool;

  const [pool, setPool] = useState<PoolDetail>(fallbackPool);
  const [candles, setCandles] = useState<OhlcvCandleTuple[]>([]);
  const [trades, setTrades] = useState<PoolTrade[]>([]);
  const [depositUsd, setDepositUsd] = useState<number>(10_000);
  const [lowerPct, setLowerPct] = useState<number>(6);
  const [upperPct, setUpperPct] = useState<number>(6);
  const [shockPct, setShockPct] = useState<number>(0);
  const [meteoraElapsedSec, setMeteoraElapsedSec] = useState<number>(120);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  useEffect(() => {
    setPool(dump.pools[address]?.pool ?? dump.pools[FLAGSHIP_ADDRESSES.spyx10bps]!.pool);
    let active = true;
    void fetchPoolDetailAdaptive(address, mode, dump, apiBaseUrl).then((res) => {
      if (active && res?.pool) setPool(res.pool);
    });
    void fetchPoolOhlcvAdaptive(address, "hour", mode, fixture, dump, apiBaseUrl).then((c) => {
      if (active) setCandles(c);
    });
    void fetchPoolTradesAdaptive(address, mode, fixture, apiBaseUrl).then((t) => {
      if (active) setTrades(t);
    });
    return () => {
      active = false;
    };
  }, [address, apiBaseUrl, dump, fixture, mode]);

  const poolOptions = useMemo(
    () =>
      dump.overview.flagship_pools.map((p) => ({
        value: p.address,
        label: formatPoolLabel(p.label),
        sublabel: formatStatusLabel(p.hygiene_status),
      })),
    [dump.overview.flagship_pools]
  );

  const spot = pool.price_usd > 0 ? pool.price_usd : 1;
  const priceLower = Math.max(spot * 0.1, spot * (1 - lowerPct / 100));
  const priceUpper = spot * (1 + upperPct / 100);
  const shockedSpot = Math.max(spot * 0.05, spot * (1 + shockPct / 100));

  const lpMath = useMemo(() => {
    const s0 = Math.sqrt(spot);
    const sa = Math.sqrt(priceLower);
    const sb = Math.sqrt(priceUpper);
    const s1 = Math.sqrt(shockedSpot);
    const lUser = clmmLiquidityFromUsd(depositUsd, s0, sa, sb);
    const capEff = clmmCapitalEfficiency(s0, sa, sb);
    const ilRes = clmmValueAndIl(lUser, s0, s1, sa, sb);

    const volEst = candles.length >= 3 ? realizedVolEstimators(candles, 8760) : null;
    const sigmaSource: "rogers_satchell" | "parkinson" | "close_to_close" | "fallback_prior" =
      volEst?.rogersSatchell != null
        ? "rogers_satchell"
        : volEst?.parkinson != null
          ? "parkinson"
          : volEst?.closeToClose != null
            ? "close_to_close"
            : "fallback_prior";
    const sigma =
      volEst?.rogersSatchell?.toNumber() ??
      volEst?.parkinson?.toNumber() ??
      volEst?.closeToClose?.toNumber() ??
      (pool.category === "crypto" ? 0.68 : 0.18);
    const safeSigma = Math.min(3.5, Math.max(0.03, sigma));

    const dailyLvr = continuousLvrDaily(lUser, s0, safeSigma, sa, sb, 365);

    const lPoolHuman =
      pool.rpc_state && BigInt(pool.rpc_state.active_liquidity_raw || "0") > 0n
        ? poolLiquidityRawToHuman(
            pool.rpc_state.active_liquidity_raw,
            pool.rpc_state.dec0,
            pool.rpc_state.dec1
          )
        : lUser.mul(100);

    const poolDailyNetFee = pool.volume_24h_usd * ((pool.net_lp_fee_bps ?? 0) / 10_000);
    const beSigma =
      lPoolHuman.gt(0) && lUser.gt(0) && poolDailyNetFee > 0
        ? breakEvenSigma({
            poolDailyNetFeeUsd: poolDailyNetFee,
            poolLiquidityHuman: lPoolHuman,
            userLiquidityHuman: lUser,
            sSpot: s0,
          }).toNumber() * 100
        : 0;

    let replay: ReturnType<typeof replayClmmOhlcv> | null = null;
    let replaySeries: ReplaySeriesPoint[] = [];
    if (candles.length >= 3 && lPoolHuman.gt(0)) {
      replay = replayClmmOhlcv({
        candles,
        depositUsd,
        priceLower,
        priceUpper,
        poolLiquidityHuman: lPoolHuman,
        netLpFeeRate: (pool.net_lp_fee_bps ?? 0) / 10_000,
        grossTradeFeeRate: (pool.fee_bps_gross ?? 0) / 10_000,
        sigmaAnnual: safeSigma,
        barSeconds: 3600,
        inRangeMode: "overlap",
      });
      replaySeries = replay.equityCurve.map((pt) => ({
        ts: pt.timestampSec,
        feeUsd: pt.cumFeeUsd.toNumber(),
        lvrUsd: pt.cumLvrUsd.toNumber(),
        netUsd: pt.netPnlVsLvrUsd.toNumber(),
      }));
    }

    return {
      capEff: capEff.toNumber(),
      ilPct: ilRes.ilPct.toNumber(),
      ilUsd: ilRes.ilUsd.toNumber(),
      vLp: ilRes.vLp.toNumber(),
      vHodl: ilRes.vHodl.toNumber(),
      dailyLvrUsd: dailyLvr.toNumber(),
      sigmaPct: safeSigma * 100,
      sigmaSource,
      closeToClosePct: volEst?.closeToClose ? volEst.closeToClose.toNumber() * 100 : null,
      volEst,
      beSigmaPct: beSigma,
      replay,
      replaySeries,
    };
  }, [candles, depositUsd, pool, priceLower, priceUpper, shockedSpot, spot]);

  const feeModel = useMemo(() => {
    const rpc = pool.rpc_state;
    if (!rpc) return null;
    if (rpc.protocol === "raydium_clmm" && rpc.trade_fee_ppm !== null) {
      const b = raydiumClmmFeeBreakdown(
        rpc.trade_fee_ppm,
        rpc.protocol_fee_ppm ?? 120_000,
        rpc.fund_fee_ppm ?? 40_000
      );
      return {
        kind: "raydium" as const,
        gross: b.grossFeeBps.toNumber(),
        netLp: b.netLpFeeBps.toNumber(),
        proto: b.protocolFeeBps.toNumber(),
        fund: b.fundFeeBps.toNumber(),
        lpSharePct: b.lpShare.mul(100).toNumber(),
      };
    }
    if (rpc.protocol === "orca_whirlpool" && rpc.trade_fee_ppm !== null) {
      const b = orcaWhirlpoolFeeBreakdown(rpc.trade_fee_ppm, rpc.protocol_fee_ppm ?? 1300);
      return {
        kind: "orca" as const,
        gross: b.grossFeeBps.toNumber(),
        netLp: b.netLpFeeBps.toNumber(),
        proto: b.protocolFeeBps.toNumber(),
        fund: 0,
        lpSharePct: b.lpShare.mul(100).toNumber(),
      };
    }
    if (rpc.protocol === "meteora_dlmm" && rpc.meteora_dlmm) {
      const m = rpc.meteora_dlmm;
      const calc = meteoraDlmmFeeBps({
        baseFactor: m.base_factor,
        binStep: m.bin_step,
        powerFactor: m.base_fee_power_factor,
        variableFeeControl: m.variable_fee_control,
        volatilityAccumulator: m.volatility_accumulator,
        filterPeriod: m.filter_period,
        decayPeriod: m.decay_period,
        reductionFactor: m.reduction_factor,
        elapsedSeconds: meteoraElapsedSec,
        protocolShare: m.protocol_share_bps,
      });
      return {
        kind: "meteora" as const,
        base: calc.baseFeeBps.toNumber(),
        variable: calc.variableFeeBps.toNumber(),
        gross: calc.grossFeeBps.toNumber(),
        netLp: calc.netLpFeeBps.toNumber(),
        decayState: calc.decayState,
        protoSharePct: m.protocol_share_bps / 100,
        lpSharePct: (10_000 - m.protocol_share_bps) / 100,
        filterPeriod: m.filter_period,
        decayPeriod: m.decay_period,
      };
    }
    return null;
  }, [meteoraElapsedSec, pool.rpc_state]);

  const hygieneRows = useMemo(
    () => buildNormalizedHygieneMatrix(pool.hygiene, pool.hygiene_flags),
    [pool.hygiene, pool.hygiene_flags]
  );

  const isQuarantined = pool.hygiene_status === "QUARANTINED";
  const displayLabel = formatPoolLabel(pool.label);
  const rpcSpotUsd = useMemo(() => {
    const rpc = pool.rpc_state;
    if (!rpc?.sqrt_price_x64 || rpc.is_reversed_orientation || !pool.label.includes("/USDC")) {
      return null;
    }
    try {
      const p = sqrtPriceX64ToHumanPrice(rpc.sqrt_price_x64, rpc.dec0, rpc.dec1).toNumber();
      if (Number.isFinite(p) && p > 0 && Math.abs(p - pool.price_usd) / Math.max(pool.price_usd, 1e-6) < 0.05) {
        return p;
      }
    } catch {
      return null;
    }
    return null;
  }, [pool]);

  return (
    <div className="tp-anim-plate">
      {/* Top Architectural Dossier Banner */}
      <section className="tp-page-banner">
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className={statusStampClass(pool.hygiene_status)}>
              {formatStatusLabel(pool.hygiene_status)}
            </span>
            <span className="tp-kicker" style={{ marginBottom: 0 }}>
              {pool.dex_name}
            </span>
            <span className="tp-mono tp-text-muted">{formatShortAddr(pool.address, 8, 8)}</span>
          </div>
          <h1 className="tp-page-h1">{displayLabel}</h1>
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <OpticalSelect
            id="pool-dossier-switcher"
            label="Switch Flagship Pool"
            value={pool.address}
            options={poolOptions}
            onChange={(nextAddr) => onNavigate(`#/pool/${nextAddr}`)}
          />
          <button
            type="button"
            className={`tp-btn ${isQuarantined ? "tp-btn-danger" : "tp-btn-primary"}`}
            data-modal-trigger="blink-drawer"
            onClick={() => {
              setDrawerOpen(true);
              emitSfx("lens_iris_detent", "open_blink_drawer");
            }}
          >
            <Zap size={16} aria-hidden="true" />
            Open Blink Drawer
          </button>
        </div>
      </section>

      {isQuarantined && (
        <div className="tp-warning-strip" role="alert">
          <div className="tp-warning-strip-inner">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
              <ShieldAlert size={16} aria-hidden="true" />
              Quarantined mainnet pool: reported {formatUsd(pool.reserve_in_usd)} vs $217.31
              single-side SOL reserve (3.991070538 SOL × $54.45) →{" "}
              {formatUsd(pool.hygiene.trusted_tvl_usd)} (2× symmetric two-sided anchor estimate;{" "}
              {Math.round(pool.hygiene.inflation_ratio ?? 0).toLocaleString("en-US")}x inflation).
              Guarded swaps fail closed with HTTP 400 HYGIENE_VETO.
            </span>
          </div>
        </div>
      )}

      {/* 6-Cell Metric Band */}
      <section className="tp-metric-strip" aria-label="Key pool metrics">
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">DEX Feed Price</span>
          <span className="tp-kpi-value tp-num" style={{ fontSize: 22 }}>
            {formatUsd(pool.price_usd)}
          </span>
          <span className="tp-kpi-sub tp-num">
            {pool.scaled_ui_multiplier && pool.scaled_ui_multiplier !== 1
              ? rpcSpotUsd !== null
                ? `UI ${formatUsd(pool.ui_adjusted_price_usd)} / RPC ${formatUsd(rpcSpotUsd)}`
                : `UI ${formatUsd(pool.ui_adjusted_price_usd)}`
              : rpcSpotUsd !== null
                ? `RPC ${formatUsd(rpcSpotUsd)} (1.000x)`
                : "Unscaled (1.000x)"}
          </span>
        </div>
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">True UI Basis</span>
          <span className="tp-kpi-value tp-num tp-text-cobalt" style={{ fontSize: 22 }}>
            {pool.true_ui_basis_bps !== null ? formatBps(pool.true_ui_basis_bps, 2, true) : "—"}
          </span>
          <span className="tp-kpi-sub tp-num">
            {pool.raw_basis_bps !== null ? `Raw ${formatBps(pool.raw_basis_bps, 2, true)}` : "No ref price"}
          </span>
        </div>
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">Reported TVL</span>
          <span
            className={`tp-kpi-value tp-num${isQuarantined ? " tp-text-vermilion" : ""}`}
            style={{ fontSize: 22 }}
          >
            {formatUsdCompact(pool.reserve_in_usd)}
          </span>
          <span className="tp-kpi-sub tp-num">
            Age {pool.hygiene.age_days !== null ? `${pool.hygiene.age_days.toFixed(1)}d` : "—"}
          </span>
        </div>
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">Trusted Anchor TVL</span>
          <span className="tp-kpi-value tp-num" style={{ fontSize: 22 }}>
            {isQuarantined
              ? formatUsd(pool.hygiene.trusted_tvl_usd)
              : formatUsdCompact(pool.hygiene.trusted_tvl_usd ?? pool.reserve_in_usd)}
          </span>
          <span className="tp-kpi-sub tp-num">
            {isQuarantined
              ? "2× $217.31 SOL (4,087,317.19×)"
              : `Ratio ${formatNum(pool.hygiene.inflation_ratio ?? 1, 2)}x`}
          </span>
        </div>
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">24h Volume</span>
          <span className="tp-kpi-value tp-num" style={{ fontSize: 22 }}>
            {formatUsdCompact(pool.volume_24h_usd)}
          </span>
          <span className="tp-kpi-sub tp-num">
            {formatInt(pool.transactions_24h?.unique_traders ?? pool.hygiene.unique_traders_24h)} traders
          </span>
        </div>
        <div className="tp-metric-cell">
          <span className="tp-kpi-label">Net LP Fee</span>
          <span className="tp-kpi-value tp-num" style={{ fontSize: 22 }}>
            {formatNum(
              pool.net_lp_fee_bps,
              pool.rpc_state?.protocol === "meteora_dlmm" ? 6 : 4
            )}{" "}
            bps
          </span>
          <span className="tp-kpi-sub tp-num">Gross {formatNum(pool.fee_bps_gross, 4)} bps</span>
        </div>
      </section>

      {/* Band 1: Full-width OHLCV + Interactive Concentrated LP Workbench */}
      <section className="tp-band" aria-label="OHLCV price chart and LP workbench">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">Interactive Concentrated Liquidity Workbench</div>
            <h2 className="tp-section-h2">Price Range, Impermanent Loss &amp; LVR Replay</h2>
          </div>
        </div>

        <div className="tp-pool-workbench-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <OhlcvRangeChart
              poolLabel={displayLabel}
              candles={candles}
              spotPrice={spot}
              priceLower={priceLower}
              priceUpper={priceUpper}
            />
            {lpMath.replaySeries.length >= 2 && (
              <LpReplayChart
                id="pool-lp-fee-vs-lvr"
                title={`${displayLabel} Cumulative Net LP Fees vs LVR`}
                primaryLabel={displayLabel}
                primary={lpMath.replaySeries}
                showFeeAndLvr
              />
            )}
          </div>

          <div
            className="tp-surface-plate"
            style={{ display: "flex", flexDirection: "column", gap: isQuarantined ? 9 : 9, padding: isQuarantined ? undefined : "16px 18px" }}
          >
            <h3 className="tp-section-h3">Calibrate Position</h3>

            <VernierSlider
              id="pool-deposit"
              label="Deposit Capital (USD)"
              min={1_000}
              max={250_000}
              scale="log"
              value={depositUsd}
              onChange={setDepositUsd}
              formatValue={(v) => formatUsd(v, 0)}
              scaleLabels={["$1k", "$250k"]}
            />
            <VernierSlider
              id="pool-lower-pct"
              label="Lower Bound Pa (% below spot)"
              min={1}
              max={40}
              step={0.5}
              value={lowerPct}
              onChange={setLowerPct}
              formatValue={(v) => `-${v.toFixed(1)}% (${formatUsd(priceLower)})`}
              scaleLabels={["-1%", "-40%"]}
            />
            <VernierSlider
              id="pool-upper-pct"
              label="Upper Bound Pb (% above spot)"
              min={1}
              max={40}
              step={0.5}
              value={upperPct}
              onChange={setUpperPct}
              formatValue={(v) => `+${v.toFixed(1)}% (${formatUsd(priceUpper)})`}
              scaleLabels={["+1%", "+40%"]}
            />
            <VernierSlider
              id="pool-shock-pct"
              label="Hypothetical Spot Price Shock"
              min={-30}
              max={30}
              step={1}
              value={shockPct}
              onChange={setShockPct}
              formatValue={(v) => `${v > 0 ? "+" : ""}${v}% (${formatUsd(shockedSpot)})`}
              scaleLabels={["-30%", "+30%", "0%"]}
            />

            <div className="tp-kv-list" style={{ borderTop: "1px solid var(--tp-rule)", paddingTop: 10 }}>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Capital Efficiency vs v2</span>
                <span className="tp-kv-val tp-num tp-text-cobalt">
                  {formatNum(lpMath.capEff, 2)}x
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">IL at Shock ({shockPct >= 0 ? `+${shockPct}` : shockPct}%)</span>
                <span className="tp-kv-val tp-num tp-text-vermilion">
                  {formatUsd(lpMath.ilUsd)} ({formatPct(lpMath.ilPct, 2)})
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Est. Daily Continuous LVR</span>
                <span className="tp-kv-val tp-num tp-text-vermilion">
                  -{formatUsd(lpMath.dailyLvrUsd)} / day
                </span>
              </div>
              <div className="tp-kv-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span className="tp-kv-key">
                    {lpMath.sigmaSource === "fallback_prior"
                      ? "Fallback Volatility Prior (ann.)"
                      : "Realized Volatility (ann.)"}
                  </span>
                  <span className="tp-kv-val tp-num">{formatPct(lpMath.sigmaPct, 2)}</span>
                </div>
                <span style={{ fontSize: 11, lineHeight: 1.25, color: "var(--tp-ink-muted)" }}>
                  {lpMath.sigmaSource === "fallback_prior"
                    ? "Fallback prior (no hourly OHLCV in snapshot; not realized pool vol)."
                    : lpMath.sigmaSource === "rogers_satchell"
                      ? `${candles.length}h Rogers-Satchell DEX bars (bid-ask bounce${
                          lpMath.closeToClosePct !== null
                            ? `; CC ${formatPct(lpMath.closeToClosePct, 2)}`
                            : ""
                        }).`
                      : `${candles.length}h ${
                          lpMath.sigmaSource === "parkinson" ? "Parkinson" : "close-to-close"
                        } hourly DEX bars.`}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Break-Even Volatility</span>
                <span className="tp-kv-val tp-num">{formatPct(lpMath.beSigmaPct, 2)}</span>
              </div>
              {lpMath.replay && (
                <>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">168h Fees / LVR</span>
                    <span className="tp-kv-val tp-num">
                      +{formatUsd(lpMath.replay.cumFeeUsd.toNumber())} / -
                      {formatUsd(lpMath.replay.cumLvrUsd.toNumber())}
                    </span>
                  </div>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">168h Time In Range</span>
                    <span className="tp-kv-val tp-num">
                      {formatPct(lpMath.replay.timeInRangeFrac.mul(100).toNumber(), 1)}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Band 2: 3-Protocol Binary RPC Byte-Map & Fee Decomposition */}
      <section className="tp-band tp-band-mid" aria-label="Binary RPC account layout and fees">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">Zero-SDK Binary Account Decoder</div>
            <h2 className="tp-section-h2">3-Protocol RPC Byte-Map &amp; Net LP Fee Decomposition</h2>
          </div>
        </div>

        <div className="tp-pool-workbench-grid">
          <ProtocolByteMapChart activeProtocol={pool.rpc_state?.protocol ?? "raydium_clmm"} />

          <div className="tp-surface-plate" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h3 className="tp-section-h3">Active Fee Schedule</h3>
            {feeModel?.kind === "meteora" ? (
              <>
                <VernierSlider
                  id="meteora-decay-elapsed"
                  label="Elapsed Seconds Since Last Swap"
                  min={0}
                  max={Math.max(900, feeModel.decayPeriod + 120)}
                  step={10}
                  value={meteoraElapsedSec}
                  onChange={setMeteoraElapsedSec}
                  formatValue={(v) => `${v} s (${feeModel.decayState.replace("_", " ")})`}
                  scaleLabels={["0 s (active)", `${Math.max(900, feeModel.decayPeriod + 120)} s`]}
                />
                <div className="tp-kv-list">
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Base Fee</span>
                    <span className="tp-kv-val tp-num">{formatBps(feeModel.base, 4)}</span>
                  </div>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Variable Fee (decayed)</span>
                    <span className="tp-kv-val tp-num tp-text-cobalt">
                      {formatBps(feeModel.variable, 6)}
                    </span>
                  </div>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Gross Total Fee</span>
                    <span className="tp-kv-val tp-num">{formatBps(feeModel.gross, 6)}</span>
                  </div>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Net LP Fee ({feeModel.lpSharePct.toFixed(0)}%)</span>
                    <span className="tp-kv-val tp-num" style={{ fontWeight: 700 }}>
                      {formatBps(feeModel.netLp, 6)}
                    </span>
                  </div>
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Filter / Decay Window</span>
                    <span className="tp-kv-val tp-num">
                      {feeModel.filterPeriod}s / {feeModel.decayPeriod}s
                    </span>
                  </div>
                </div>
              </>
            ) : feeModel ? (
              <div className="tp-kv-list">
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Gross Trade Fee</span>
                  <span className="tp-kv-val tp-num">{formatBps(feeModel.gross, 4)}</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Protocol Share</span>
                  <span className="tp-kv-val tp-num">-{formatBps(feeModel.proto, 4)}</span>
                </div>
                {feeModel.fund > 0 && (
                  <div className="tp-kv-row">
                    <span className="tp-kv-key">Treasury Fund Share</span>
                    <span className="tp-kv-val tp-num">-{formatBps(feeModel.fund, 4)}</span>
                  </div>
                )}
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Net LP Fee ({feeModel.lpSharePct.toFixed(1)}%)</span>
                  <span className="tp-kv-val tp-num tp-text-cobalt">
                    {formatBps(feeModel.netLp, 4)}
                  </span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Discriminator</span>
                  <span className="tp-kv-val tp-mono">
                    {pool.rpc_state?.discriminator_hex ?? "—"}
                  </span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Account Size / Orientation</span>
                  <span className="tp-kv-val tp-num">
                    {pool.rpc_state?.account_bytes ?? "—"} B (
                    {pool.rpc_state?.is_reversed_orientation ? "Inverted quote-first" : "Standard"})
                  </span>
                </div>
              </div>
            ) : (
              <p style={{ fontSize: 13.5, color: "var(--tp-ink-muted)" }}>
                RPC account state unavailable for this pool.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Band 3: Q1-Q8 Hygiene Forensic Matrix */}
      <section className="tp-band" aria-label="Q1 through Q8 anti-spoofing hygiene matrix">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">Anti-Spoofing Gate (Normalized Worker + Quant Adapter)</div>
            <h2 className="tp-section-h2">Q1–Q8 Hygiene Forensic Matrix</h2>
          </div>
          <span className={statusStampClass(pool.hygiene_status)}>
            {pool.hygiene.tradable ? "Tradable" : "Execution Vetoed"}
          </span>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Check</th>
                <th>State</th>
                <th>Observed Rule / Adapter Disclosure</th>
              </tr>
            </thead>
            <tbody>
              {hygieneRows.map((row) => (
                <tr key={row.canonicalCode} className={row.triggered && row.severity === "CRITICAL" ? "is-quarantined" : undefined}>
                  <td className="tp-mono" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                    {row.shortCode}
                  </td>
                  <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{row.title}</td>
                  <td>
                    <span
                      className={
                        !row.triggered
                          ? "tp-stamp tp-stamp-verified"
                          : row.severity === "INFO"
                            ? "tp-stamp tp-stamp-rwa"
                            : "tp-stamp tp-stamp-quarantined"
                      }
                    >
                      {!row.triggered ? "Clear" : row.severity}
                    </span>
                  </td>
                  <td>
                    <div>{row.message}</div>
                    {row.divergenceNote && (
                      <div style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 3 }}>
                        {row.divergenceNote}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Band 4: Recent 50 Trades Ledger */}
      <section className="tp-band tp-band-mid" aria-label="Recent on-chain trades">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">GeckoTerminal On-Chain Flow</div>
            <h2 className="tp-section-h2">Recent Trades ({trades.length})</h2>
          </div>
        </div>

        {trades.length === 0 ? (
          <div className="tp-surface-plate">
            <p style={{ fontSize: 14, color: "var(--tp-ink-muted)" }}>
              Zero embedded trades are recorded for <strong>{displayLabel}</strong> in the golden
              snapshot fixture (50-trade ledgers are embedded for SPYx 10 bps, NVDAx 10 bps, and
              Orca SOL/USDC to keep the verbatim snapshot at 414,042 bytes). Switch to{" "}
              <strong>Live</strong> mode in the calibration bar to fetch live trade flow.
            </p>
          </div>
        ) : (
          <div className="tp-table-wrap tp-table-scroll-y">
            <table className="tp-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Side</th>
                  <th className="is-right">Volume (USD)</th>
                  <th className="is-right">Price (USD)</th>
                  <th>Trader</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {trades.slice(0, 50).map((t, i) => (
                  <tr key={`${t.tx_hash}-${i}`}>
                    <td className="tp-num" style={{ whiteSpace: "nowrap" }}>
                      {formatUtcShort(t.block_timestamp)}
                    </td>
                    <td>
                      <span
                        className={`tp-stamp ${t.kind === "buy" ? "tp-stamp-cobalt" : "tp-stamp-quarantined"}`}
                      >
                        {t.kind.toUpperCase()}
                      </span>
                    </td>
                    <td className="is-right tp-num">{formatUsd(t.volume_usd)}</td>
                    <td className="is-right tp-num">{formatUsd(t.price_usd)}</td>
                    <td className="tp-mono">{formatShortAddr(t.trader, 5, 4)}</td>
                    <td className="tp-mono">{formatShortAddr(t.tx_hash, 6, 5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BlinkDrawer
        open={drawerOpen}
        pool={pool}
        mode={mode}
        apiBaseUrl={apiBaseUrl}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
