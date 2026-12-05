import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  FileCheck2,
  Info,
  Layers,
  Lock,
  SlidersHorizontal,
  TrendingUp
} from "lucide-react";
import type { OhlcvCandle, PoolDetail, PoolSummary, Provenance, ReceiptDraft } from "../types/api";
import { isAbortError, tickproofApi } from "../api/client";
import { ALL_FLAGSHIP_POOL_ADDRESSES, POOL_ADDRESSES, POOL_QUICK_LABELS } from "../lib/constants";
import {
  formatBps,
  formatCandleLabel,
  formatCompactNum,
  formatCompactUsd,
  formatPct,
  formatPrice,
  formatSignedUsd,
  formatUsd,
  truncateAddress
} from "../lib/format";
import {
  computeSingleTickImpact,
  runRangeLvrSimulation,
  sortCandlesAsc
} from "../lib/quantAdapters";
import { CopyButton } from "../components/CopyButton";
import { HygieneBadge } from "../components/HygieneBadge";
import { KpiCard } from "../components/KpiCard";
import { MultiLineChart } from "../components/Charts";

interface RangeLvrPlannerViewProps {
  selectedPoolAddr: string;
  onSelectPool: (addr: string) => void;
  poolSummaries: PoolSummary[];
  poolDetails: Record<string, PoolDetail>;
  ensurePoolDetail: (addr: string) => Promise<PoolDetail | null>;
  forceReplay: boolean;
  refreshNonce: number;
  onProvenance: (p: Provenance) => void;
  onOpenReceipt: (draft: ReceiptDraft) => void;
  onNavigateFirewall: (poolAddr?: string) => void;
}

const CAPITAL_PRESETS = [10_000, 50_000, 100_000, 250_000] as const;
const SYMMETRIC_RANGE_PRESETS = [1, 2, 5, 10, 20] as const;

export function RangeLvrPlannerView({
  selectedPoolAddr,
  onSelectPool,
  poolSummaries,
  poolDetails,
  ensurePoolDetail,
  forceReplay,
  refreshNonce,
  onProvenance,
  onOpenReceipt,
  onNavigateFirewall
}: RangeLvrPlannerViewProps) {
  const safeSelected =
    selectedPoolAddr === POOL_ADDRESSES.MONERO_SOL_SPOOF
      ? POOL_ADDRESSES.SPYX_10BPS
      : selectedPoolAddr;

  const [capitalUsd, setCapitalUsd] = useState<number>(100_000);
  const [lowerPct, setLowerPct] = useState<number>(-5);
  const [upperPct, setUpperPct] = useState<number>(5);
  const [timeframe, setTimeframe] = useState<"hour" | "day">("hour");
  const [applyDilution, setApplyDilution] = useState<boolean>(true);
  const [volMode, setVolMode] = useState<"cc" | "rs" | "bench18">("cc");
  const [tradeSizeUsd, setTradeSizeUsd] = useState<number>(50_000);
  const [dlmmElapsedSec, setDlmmElapsedSec] = useState<number>(0);

  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [clampNote, setClampNote] = useState<string | null>(null);
  const [loadingOhlcv, setLoadingOhlcv] = useState<boolean>(false);
  const [ohlcvErr, setOhlcvErr] = useState<string | null>(null);

  const pool = poolDetails[safeSelected] ?? null;

  useEffect(() => {
    void ensurePoolDetail(safeSelected);
  }, [safeSelected, ensurePoolDetail, refreshNonce, forceReplay]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingOhlcv(true);
    setOhlcvErr(null);
    const limit = timeframe === "day" ? 180 : 168;

    tickproofApi
      .getPoolOhlcv(safeSelected, timeframe, limit, {
        forceReplay,
        signal: controller.signal,
        onProvenance
      })
      .then((res) => {
        if (!controller.signal.aborted) {
          setCandles(res.candles);
          setClampNote(res.clamp_note);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setCandles([]);
          setClampNote(null);
          setOhlcvErr(err instanceof Error ? err.message : "Failed to load OHLCV history.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingOhlcv(false);
      });

    return () => {
      controller.abort();
    };
  }, [safeSelected, timeframe, forceReplay, refreshNonce, onProvenance]);

  const sortedCandles = useMemo(() => sortCandlesAsc(candles), [candles]);

  const sim = useMemo(() => {
    if (!pool) return null;
    try {
      const base = runRangeLvrSimulation({
        pool,
        candles,
        timeframe,
        depositUsd: capitalUsd,
        lowerPct,
        upperPct,
        applyDilution,
        dlmmElapsedSec
      });
      if (volMode === "bench18") {
        return runRangeLvrSimulation({
          pool,
          candles,
          timeframe,
          depositUsd: capitalUsd,
          lowerPct,
          upperPct,
          applyDilution,
          dlmmElapsedSec,
          sigmaOverridePct: 18
        });
      }
      if (volMode === "rs" && base.volEstimators.rogersSatchellPct !== null) {
        return runRangeLvrSimulation({
          pool,
          candles,
          timeframe,
          depositUsd: capitalUsd,
          lowerPct,
          upperPct,
          applyDilution,
          dlmmElapsedSec,
          sigmaOverridePct: base.volEstimators.rogersSatchellPct
        });
      }
      return base;
    } catch {
      return null;
    }
  }, [pool, candles, timeframe, capitalUsd, lowerPct, upperPct, applyDilution, dlmmElapsedSec, volMode]);

  const singleTick = useMemo(() => {
    if (!pool || !sim) return null;
    const shareFrac = applyDilution ? sim.dilutedSharePct / 100 : sim.naiveSharePct / 100;
    return computeSingleTickImpact({
      pool,
      tradeSizeUsd,
      userShareFrac: shareFrac,
      grossFeeBps: sim.feeInfo.grossFeeBps,
      netLpFeeBps: sim.feeInfo.netLpFeeBps,
      liquidityHumanStr: sim.liquidityInfo.liquidityHumanStr
    });
  }, [pool, sim, tradeSizeUsd, applyDilution]);

  const chartAData = useMemo(() => {
    if (!sim) return null;
    const curve = sim.replay.equityCurve;
    const scale =
      !applyDilution && sim.dilutionRatio > 0 ? 1 / sim.dilutionRatio : 1;
    const xLabels = curve.map((pt) => formatCandleLabel(pt.timestampSec, timeframe));
    const grossFees = curve.map((pt) => pt.cumFeeUsd.toNumber() * scale);
    const lvrDrag = curve.map((pt) => -pt.cumLvrUsd.toNumber());
    const ilSeries = curve.map((pt) => pt.ilUsd.toNumber());
    const netVsHodl = curve.map((pt) => pt.cumFeeUsd.toNumber() * scale + pt.ilUsd.toNumber());
    return { xLabels, grossFees, lvrDrag, ilSeries, netVsHodl };
  }, [sim, timeframe, applyDilution]);

  const chartBData = useMemo(() => {
    if (!sim) return null;
    const src =
      sortedCandles.length > 0
        ? sortedCandles
        : sim.replay.equityCurve.map(
            (pt) =>
              [
                pt.timestampSec,
                pt.closePrice.toNumber(),
                pt.closePrice.toNumber(),
                pt.closePrice.toNumber(),
                pt.closePrice.toNumber(),
                0
              ] as OhlcvCandle
          );
    const xLabels = src.map((c) => formatCandleLabel(c[0], timeframe));
    const closes = src.map((c) => c[4]);
    let inCount = 0;
    for (const c of src) {
      if (c[2] >= sim.priceLower && c[3] <= sim.priceUpper) inCount++;
    }
    return {
      xLabels,
      closes,
      inCount,
      outCount: src.length - inCount,
      total: src.length
    };
  }, [sim, sortedCandles, timeframe]);

  const activeFeeApr = sim
    ? applyDilution
      ? sim.replay.feeAprPct.toNumber()
      : sim.naiveUndilutedFeeAprPct
    : 0;
  const activeNetApr = sim
    ? applyDilution
      ? sim.replay.netAprPct.toNumber()
      : sim.naiveUndilutedNetAprPct
    : 0;
  const lvrApr = sim ? sim.replay.lvrAprPct.toNumber() : 0;
  const finalIlPct =
    sim && capitalUsd > 0 ? (sim.replay.finalIlUsd.toNumber() / capitalUsd) * 100 : 0;
  const timeInRangePct = sim ? sim.replay.timeInRangeFrac.mul(100).toNumber() : 0;

  const isDlmm = pool?.rpc_state?.protocol === "meteora_dlmm";
  const gtHeuristicBps =
    pool?.gt_pool_fee_percentage !== null && pool?.gt_pool_fee_percentage !== undefined
      ? pool.gt_pool_fee_percentage * 100
      : null;

  const handleOpenReceipt = () => {
    if (!pool || !sim) return;
    onOpenReceipt({
      title: `LP Range & LVR Replay · ${pool.base_token.symbol}/${pool.quote_token.symbol}`,
      subtitle: `${pool.dex_name} · ${formatUsd(capitalUsd, 0)} · [${lowerPct}%, +${upperPct}%] · ${timeframe === "day" ? "180d" : "7d/168h"}`,
      poolAddress: pool.address,
      poolLabel: pool.label,
      hygieneStatus: pool.hygiene_status,
      payload: {
        schema: "tickproof.receipt.v1",
        view: "range_lvr_planner",
        pool_address: pool.address,
        pool_label: pool.label,
        dex_protocol: pool.rpc_state?.protocol ?? pool.dex_id,
        hygiene_status: pool.hygiene_status,
        deposit_usd: capitalUsd.toFixed(2),
        timeframe,
        bar_count: sim.replay.barCount,
        range_lower_pct: lowerPct.toFixed(2),
        range_upper_pct: upperPct.toFixed(2),
        price_lower_usd: sim.priceLower.toFixed(6),
        price_upper_usd: sim.priceUpper.toFixed(6),
        spot_price_usd: sim.spotPrice.toFixed(6),
        dilution_applied: applyDilution,
        user_share_diluted_pct: sim.dilutedSharePct.toFixed(6),
        pool_liquidity_raw: pool.rpc_state?.active_liquidity_raw ?? null,
        pool_liquidity_human: sim.liquidityInfo.liquidityHumanStr,
        gross_fee_bps: sim.feeInfo.grossFeeBps.toFixed(6),
        net_lp_fee_bps: sim.feeInfo.netLpFeeBps.toFixed(6),
        sigma_estimator_mode: volMode,
        sigma_used_annual_pct: sim.sigmaUsedAnnualPct.toFixed(4),
        break_even_sigma_annual_pct: sim.breakEvenSigmaAnnualPct.toFixed(4),
        fee_apr_pct: activeFeeApr.toFixed(4),
        lvr_apr_pct: lvrApr.toFixed(4),
        net_apr_pct: activeNetApr.toFixed(4),
        final_il_usd: sim.replay.finalIlUsd.toFixed(4),
        time_in_range_pct: timeInRangePct.toFixed(2),
        mmr_p_trade_400ms: sim.replay.mmrPTrade400ms.toFixed(8),
        max_drawdown_pct: sim.riskMetrics.maxDrawdownPct.toFixed(4),
        reference_ts_utc: pool.hygiene.reference_ts_utc
      }
    });
  };

  const spoofPoolSummary = poolSummaries.find(
    (s) => s.address === POOL_ADDRESSES.MONERO_SOL_SPOOF
  );

  return (
    <div className="space-y-6">
      {/* Page Header Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono-num text-[#38BDF8]">
            <span className="uppercase tracking-wider font-semibold">
              View 01 · Flagship CLMM / DLMM Replay
            </span>
            <span className="text-[#475569]">•</span>
            <span className="text-[#CBD5E1]">Decimal(prec=50) · ROUND_HALF_EVEN</span>
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#F1F5F9]">
            Range &amp; LVR Planner
          </h1>
          <p className="text-[13px] text-[#CBD5E1] max-w-3xl">
            Simulate diluted concentrated liquidity fee accrual against Milionis continuous LVR,
            exact divergence loss, and atomic single-tick price impact using verified on-chain fee
            tiers and GeckoTerminal OHLCV history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {pool && <HygieneBadge status={pool.hygiene_status} compact />}
          <button
            type="button"
            onClick={handleOpenReceipt}
            disabled={!pool || !sim}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#2563EB] text-white text-[13px] font-semibold transition-colors disabled:opacity-50 shadow-sm"
          >
            <FileCheck2 className="w-4 h-4" aria-hidden="true" />
            <span>Generate Risk Receipt</span>
          </button>
        </div>
      </div>

      {/* Pool Selector Ribbon */}
      <div className="tp-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Select Flagship Solana Pool (8 Verified / Regulated · 1 Quarantined)
          </span>
          {pool && (
            <div className="flex items-center gap-2 text-[12px] font-mono-num text-[#CBD5E1]">
              <span>{truncateAddress(pool.address, 6, 6)}</span>
              <CopyButton value={pool.address} label="Address" iconOnly className="!px-1.5 !py-0.5" />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
          {ALL_FLAGSHIP_POOL_ADDRESSES.map((addr) => {
            const meta = POOL_QUICK_LABELS[addr];
            const summary = poolSummaries.find((p) => p.address === addr);
            const detail = poolDetails[addr];
            const isQuarantined = addr === POOL_ADDRESSES.MONERO_SOL_SPOOF;
            const isSelected = addr === safeSelected;
            const feeNet = detail?.net_lp_fee_bps ?? summary?.net_lp_fee_bps;

            if (isQuarantined) {
              return (
                <div
                  key={addr}
                  className="rounded-lg border border-[#F43F5E]/50 bg-[#261019] px-3 py-2 flex flex-col justify-between gap-1.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#FDA4AF] truncate">
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>MONERO / SOL</span>
                    </span>
                    <span className="text-[12px] font-mono-num text-[#FDA4AF] font-semibold">
                      LOCKED
                    </span>
                  </div>
                  <div className="text-[12px] text-[#CBD5E1] font-mono-num truncate">
                    {formatCompactUsd(spoofPoolSummary?.reserve_in_usd ?? 1_776_460_783)} fake TVL
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateFirewall(addr)}
                    className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#3C1624] hover:bg-[#521D30] border border-[#F43F5E]/55 text-[12px] font-semibold text-[#FDA4AF] transition-colors"
                  >
                    <span>Redirect to Firewall</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            }

            return (
              <button
                key={addr}
                type="button"
                onClick={() => onSelectPool(addr)}
                aria-pressed={isSelected}
                className={`text-left rounded-lg border px-3 py-2 transition-all min-w-0 ${
                  isSelected
                    ? "bg-[#13253A] border-[#38BDF8] shadow-[0_0_0_1px_rgba(56,189,248,0.4)]"
                    : "bg-[#0E1523] border-[#1E293B] hover:border-[#334155] hover:bg-[#141E30]"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-[13px] font-semibold truncate ${
                      isSelected ? "text-[#38BDF8]" : "text-[#F1F5F9]"
                    }`}
                  >
                    {meta?.short ?? summary?.label ?? truncateAddress(addr)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[12px] font-mono-num text-[#CBD5E1]">
                  <span className="truncate text-[#94A3B8]">
                    {meta?.protocol ?? summary?.dex_name}
                  </span>
                  <span className="text-[#2DD4BF] shrink-0">
                    {feeNet !== null && feeNet !== undefined
                      ? `${
                          addr === POOL_ADDRESSES.METEORA_SOL_USDC
                            ? (detail?.rpc_state?.net_lp_fee_bps_exact ?? feeNet.toFixed(6))
                            : feeNet.toFixed(2)
                        } bps`
                      : "RPC"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Controls + Hero KPI Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Interactive Parameter Panel */}
        <div className="xl:col-span-4 tp-card p-4 sm:p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div className="flex items-center gap-2 text-[#F1F5F9] font-semibold text-[14px]">
              <SlidersHorizontal className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Position Parameters</span>
            </div>
            <div className="text-right text-[12px] font-mono-num">
              <div className="text-[#CBD5E1]">
                Raw Spot (last bar):{" "}
                <strong className="text-[#F1F5F9]">
                  {formatPrice(sim?.spotPrice ?? pool?.price_usd)}
                </strong>
              </div>
              {((pool?.ui_adjusted_price_usd !== null &&
                pool?.ui_adjusted_price_usd !== undefined) ||
                (pool?.cg_spot_ref_usd !== null && pool?.cg_spot_ref_usd !== undefined)) && (
                <div className="text-[#94A3B8]">
                  {pool?.ui_adjusted_price_usd !== null &&
                  pool?.ui_adjusted_price_usd !== undefined
                    ? `UI (÷m): ${formatPrice(pool.ui_adjusted_price_usd)}`
                    : ""}
                  {pool?.ui_adjusted_price_usd !== null &&
                  pool?.ui_adjusted_price_usd !== undefined &&
                  pool?.cg_spot_ref_usd !== null &&
                  pool?.cg_spot_ref_usd !== undefined
                    ? " · "
                    : ""}
                  {pool?.cg_spot_ref_usd !== null && pool?.cg_spot_ref_usd !== undefined
                    ? `CG Ref: ${formatPrice(pool.cg_spot_ref_usd)}`
                    : ""}
                </div>
              )}
            </div>
          </div>

          {/* Capital USD */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="planner-capital-usd"
                className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]"
              >
                Capital Deployed (USD)
              </label>
              <span className="text-[13px] font-mono-num font-semibold text-[#F1F5F9]">
                {formatUsd(capitalUsd, 0)}
              </span>
            </div>
            <input
              id="planner-capital-usd"
              type="number"
              min={100}
              max={10_000_000}
              step={1000}
              value={capitalUsd}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 100) setCapitalUsd(Math.min(10_000_000, v));
              }}
              className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] px-3 py-2 font-mono-num text-[14px] text-[#F1F5F9]"
            />
            <div className="grid grid-cols-4 gap-1.5">
              {CAPITAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCapitalUsd(preset)}
                  className={`py-1.5 rounded-md border text-[12px] font-mono-num font-medium transition-colors ${
                    capitalUsd === preset
                      ? "bg-[#13253A] border-[#38BDF8] text-[#38BDF8]"
                      : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
                  }`}
                >
                  ${preset / 1000}k
                </button>
              ))}
            </div>
          </div>

          {/* Symmetric Quick Range Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Active Price Range
              </span>
              <span className="text-[12px] font-mono-num text-[#2DD4BF]">
                {sim ? `${sim.capitalEfficiency.toFixed(2)}× cap eff` : "—"}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {SYMMETRIC_RANGE_PRESETS.map((pct) => {
                const active =
                  Math.abs(lowerPct + pct) < 0.01 && Math.abs(upperPct - pct) < 0.01;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setLowerPct(-pct);
                      setUpperPct(pct);
                    }}
                    className={`py-1.5 rounded-md border text-[12px] font-mono-num font-medium transition-colors ${
                      active
                        ? "bg-[#0D2A29] border-[#14B8A6] text-[#2DD4BF]"
                        : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
                    }`}
                  >
                    ±{pct}%
                  </button>
                );
              })}
            </div>

            {/* Custom Asymmetric Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="tp-inset p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[12px] font-mono-num">
                  <label htmlFor="range-lower-slider" className="text-[#94A3B8]">
                    Min %
                  </label>
                  <span className="text-[#FDA4AF] font-semibold">{lowerPct.toFixed(1)}%</span>
                </div>
                <input
                  id="range-lower-slider"
                  type="range"
                  min={-40}
                  max={-0.5}
                  step={0.5}
                  value={lowerPct}
                  onChange={(e) => setLowerPct(Number(e.target.value))}
                  className="tp-slider"
                />
                <div className="text-[12px] font-mono-num text-[#CBD5E1]">
                  Pₐ = {formatPrice(sim?.priceLower)}
                </div>
              </div>

              <div className="tp-inset p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[12px] font-mono-num">
                  <label htmlFor="range-upper-slider" className="text-[#94A3B8]">
                    Max %
                  </label>
                  <span className="text-[#2DD4BF] font-semibold">+{upperPct.toFixed(1)}%</span>
                </div>
                <input
                  id="range-upper-slider"
                  type="range"
                  min={0.5}
                  max={60}
                  step={0.5}
                  value={upperPct}
                  onChange={(e) => setUpperPct(Number(e.target.value))}
                  className="tp-slider"
                />
                <div className="text-[12px] font-mono-num text-[#CBD5E1]">
                  P_b = {formatPrice(sim?.priceUpper)}
                </div>
              </div>
            </div>
          </div>

          {/* Timeframe & Dilution Controls */}
          <div className="space-y-3 pt-1 border-t border-[#1E293B]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                OHLCV Replay Window
              </span>
              <div className="inline-flex rounded-md border border-[#2B3B54] bg-[#0B0F17] p-0.5">
                <button
                  type="button"
                  onClick={() => setTimeframe("hour")}
                  className={`px-2.5 py-1 rounded text-[12px] font-mono-num font-medium transition-colors ${
                    timeframe === "hour"
                      ? "bg-[#1D4ED8] text-white"
                      : "text-[#CBD5E1] hover:text-[#F1F5F9]"
                  }`}
                >
                  7d / 168h
                </button>
                <button
                  type="button"
                  onClick={() => setTimeframe("day")}
                  className={`px-2.5 py-1 rounded text-[12px] font-mono-num font-medium transition-colors ${
                    timeframe === "day"
                      ? "bg-[#1D4ED8] text-white"
                      : "text-[#CBD5E1] hover:text-[#F1F5F9]"
                  }`}
                >
                  180d Daily
                </button>
              </div>
            </div>

            {/* LVR Volatility Estimator Toggle */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]"
                  title="Hourly 168h realized σ (~38.9% typical on short volatile windows) captures microstructure & NYSE open jumps; 180d daily σ (~17.0%) smooths multi-month equity volatility."
                >
                  LVR <span className="normal-case">σ</span> Source
                </span>
                <div className="inline-flex rounded-md border border-[#2B3B54] bg-[#0B0F17] p-0.5 font-mono-num">
                  {(
                    [
                      {
                        id: "cc",
                        label: "CC",
                        hint: "Close-to-close realized σ annualized from active window"
                      },
                      {
                        id: "rs",
                        label: "RS Wick",
                        hint: "Rogers-Satchell drift-independent OHLC wick volatility"
                      },
                      {
                        id: "bench18",
                        label: "18%",
                        hint: "Fixed 18% annualized equity reference σ"
                      }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.hint}
                      onClick={() => setVolMode(opt.id)}
                      className={`px-2 py-1 rounded text-[12px] font-medium transition-colors ${
                        volMode === opt.id
                          ? "bg-[#13253A] text-[#38BDF8]"
                          : "text-[#CBD5E1] hover:text-[#F1F5F9]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[12px] text-[#94A3B8] leading-snug">
                Hourly (168h, e.g. ~38.9%) reflects short-window jumps &amp; microstructure; daily
                (180d, e.g. ~17.0%) reflects smoother multi-month σ.
              </p>
            </div>

            {/* Dilution Toggle — Default ON */}
            <div className="tp-inset p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-semibold text-[#F1F5F9]">
                    Liquidity Dilution Guard
                  </div>
                  <div className="text-[12px] font-mono-num text-[#94A3B8]">
                    share = Lᵤ / (L_pool + Lᵤ)
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={applyDilution}
                  onClick={() => setApplyDilution((prev) => !prev)}
                  className={`px-3 py-1 rounded-full border text-[12px] font-mono-num font-semibold transition-colors ${
                    applyDilution
                      ? "bg-[#0D2A29] border-[#14B8A6] text-[#2DD4BF]"
                      : "bg-[#2C200C] border-[#F59E0B] text-[#FBBF24]"
                  }`}
                >
                  {applyDilution ? "ON (Realistic)" : "OFF (Naive)"}
                </button>
              </div>
              {sim && (
                <>
                  <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#1E293B] text-[12px] font-mono-num">
                    <div>
                      <div className="text-[#94A3B8]">Naive Lᵤ / L_pool</div>
                      <div className="text-[#FBBF24] font-semibold">
                        {sim.naiveSharePct.toFixed(2)}% ({formatPct(sim.naiveUndilutedFeeAprPct, 2)})
                      </div>
                    </div>
                    <div>
                      <div className="text-[#94A3B8]">Diluted Share</div>
                      <div className="text-[#2DD4BF] font-semibold">
                        {sim.dilutedSharePct.toFixed(2)}% (
                        {formatPct(sim.replay.feeAprPct.toNumber(), 2)})
                      </div>
                    </div>
                  </div>
                  <div className="text-[12px] text-[#94A3B8] font-mono-num">
                    {sim.feeDilutionDisclosure}
                    {Math.abs(sim.replayUserLiquidityHuman - sim.spotUserLiquidityHuman) > 0.01
                      ? ` · Entry Lᵤ ${formatCompactNum(sim.replayUserLiquidityHuman, 2)} (spot ${formatCompactNum(sim.spotUserLiquidityHuman, 2)})`
                      : ""}
                  </div>
                </>
              )}
            </div>

            {/* Exact Decoded Fee Tier vs GT Heuristic */}
            {sim && pool && (
              <div className="tp-inset p-3 space-y-2 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Decoded On-Chain Fee Tier
                  </span>
                  <span className="font-mono-num text-[#38BDF8]">Solana Mainnet RPC</span>
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono-num">
                  <span className="text-[#CBD5E1]">Net LP Fee</span>
                  <span className="text-[15px] font-bold text-[#2DD4BF]">
                    {sim.feeInfo.netLpFeeBps.toFixed(isDlmm ? 6 : 2)} bps
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono-num text-[#CBD5E1]">
                  <span>Gross / Protocol Cut</span>
                  <span>
                    {sim.feeInfo.grossFeeBps.toFixed(isDlmm ? 5 : 2)} bps /{" "}
                    {sim.feeInfo.protocolCutBps.toFixed(isDlmm ? 5 : 2)} bps
                  </span>
                </div>
                {gtHeuristicBps !== null &&
                  Math.abs(gtHeuristicBps - sim.feeInfo.grossFeeBps) > 0.01 && (
                    <div className="flex items-center justify-between gap-2 font-mono-num text-[#FBBF24]">
                      <span>GeckoTerminal heuristic</span>
                      <span>{gtHeuristicBps.toFixed(2)} bps (differs!)</span>
                    </div>
                  )}
                <div className="text-[#94A3B8] font-mono-num break-words">
                  {sim.feeInfo.formulaLabel}
                </div>

                {isDlmm && pool.rpc_state?.meteora_dlmm && (
                  <div className="pt-2 border-t border-[#1E293B] space-y-1.5">
                    <div className="flex items-center justify-between font-mono-num">
                      <label htmlFor="dlmm-decay-slider" className="text-[#CBD5E1]">
                        Variable Fee Decay Δt
                      </label>
                      <span className="text-[#FBBF24] font-semibold">
                        {dlmmElapsedSec}s ({sim.feeInfo.dlmmResult?.decayState})
                      </span>
                    </div>
                    <input
                      id="dlmm-decay-slider"
                      type="range"
                      min={0}
                      max={pool.rpc_state.meteora_dlmm.decay_period + 60}
                      step={10}
                      value={dlmmElapsedSec}
                      onChange={(e) => setDlmmElapsedSec(Number(e.target.value))}
                      className="tp-slider"
                    />
                    <div className="text-[#94A3B8] font-mono-num">
                      bin_step={pool.rpc_state.meteora_dlmm.bin_step} · filter=
                      {pool.rpc_state.meteora_dlmm.filter_period}s · decay=
                      {pool.rpc_state.meteora_dlmm.decay_period}s
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Hero KPIs + Dual Interactive Charts */}
        <div className="xl:col-span-8 space-y-5 min-w-0">
          {/* 6-Card Hero KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <KpiCard
              label="Net Replay APR"
              value={sim ? formatPct(activeNetApr, 2, true) : "—"}
              sublabel={
                sim
                  ? `Fees − LVR (${applyDilution ? "diluted" : "naive"})`
                  : "Loading…"
              }
              tone={sim ? (activeNetApr >= 0 ? "teal" : "coral") : "neutral"}
            />
            <KpiCard
              label={applyDilution ? "Gross Fee APR (Diluted)" : "Gross Fee APR (Naive)"}
              value={sim ? formatPct(activeFeeApr, 2) : "—"}
              sublabel={
                sim
                  ? `Cum: ${formatSignedUsd(
                      sim.replay.cumFeeUsd.toNumber() *
                        (!applyDilution && sim.dilutionRatio > 0 ? 1 / sim.dilutionRatio : 1)
                    )}`
                  : "—"
              }
              tone="teal"
            />
            <KpiCard
              label="Milionis LVR Drag APR"
              value={sim ? formatPct(-lvrApr, 2) : "—"}
              sublabel={
                sim
                  ? `Cum: ${formatSignedUsd(-sim.replay.cumLvrUsd.toNumber())} · σ=${sim.sigmaUsedAnnualPct.toFixed(1)}%`
                  : "—"
              }
              tone="coral"
            />
            <KpiCard
              label="Impermanent Loss"
              value={sim ? formatPct(finalIlPct, 3, true) : "—"}
              sublabel={sim ? formatSignedUsd(sim.replay.finalIlUsd.toNumber()) : "—"}
              tone={finalIlPct < -0.5 ? "gold" : "neutral"}
            />
            <KpiCard
              label={
                <>
                  Break-Even <span className="normal-case">σ</span> (Ann / Day)
                </>
              }
              value={sim ? `${sim.breakEvenSigmaAnnualPct.toFixed(2)}%` : "—"}
              sublabel={
                sim
                  ? `Daily: ${sim.breakEvenSigmaDailyPct.toFixed(2)}% · ${
                      sim.sigmaUsedAnnualPct <= sim.breakEvenSigmaAnnualPct
                        ? "Positive edge"
                        : "LVR exceeds fee"
                    }`
                  : "—"
              }
              tone={
                sim
                  ? sim.sigmaUsedAnnualPct <= sim.breakEvenSigmaAnnualPct
                    ? "cyan"
                    : "coral"
                  : "neutral"
              }
            />
            <KpiCard
              label="In-Range Time"
              value={sim ? formatPct(timeInRangePct, 1) : "—"}
              sublabel={
                chartBData
                  ? `${chartBData.inCount}/${chartBData.total} ${timeframe === "day" ? "daily" : "hourly"} bars`
                  : "—"
              }
              tone={timeInRangePct >= 75 ? "teal" : timeInRangePct >= 40 ? "gold" : "coral"}
            />
          </div>

          {(clampNote || ohlcvErr || sim?.usedSyntheticSnapshotBar) && (
            <div className="rounded-lg border border-[#F59E0B]/45 bg-[#2C200C]/65 px-3.5 py-2.5 text-[12px] text-[#FBBF24] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {ohlcvErr ||
                  clampNote ||
                  "Live OHLCV candles are absent from the offline seed for this pool; displaying 24h steady-spot volume run-rate from snapshot reserve/volume metrics."}
              </span>
            </div>
          )}

          {/* Chart A: Cumulative Equity Decomposition Curve */}
          <div className="tp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#2DD4BF]" aria-hidden="true" />
                  <span>Cumulative Equity Decomposition Curve (USD)</span>
                </h2>
                <p className="text-[12px] text-[#94A3B8]">
                  Hover across bars to inspect fee accrual vs HODL divergence &amp; frictionless LVR
                  drag · Source: GeckoTerminal OHLCV
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12px] font-mono-num">
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="w-3 h-0.5 bg-[#14B8A6] inline-block" /> Gross Fees
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="w-3 h-0.5 bg-[#38BDF8] inline-block" /> Net vs HODL
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="w-3 h-0.5 bg-[#F43F5E] inline-block" /> LVR Drag
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-[#F59E0B] inline-block" />{" "}
                  IL
                </span>
              </div>
            </div>

            {loadingOhlcv && !chartAData ? (
              <div className="h-[270px] tp-chart-shell flex items-center justify-center text-[13px] text-[#94A3B8]">
                Loading OHLCV replay curve…
              </div>
            ) : (
              <MultiLineChart
                ariaLabel="Cumulative equity decomposition curve comparing gross fees, net LP PnL vs HODL, Milionis LVR drag, and impermanent loss"
                xLabels={chartAData?.xLabels ?? []}
                height={270}
                yFormatter={(v) => formatSignedUsd(v, Math.abs(v) >= 1000 ? 0 : 1)}
                zeroLine
                series={
                  chartAData
                    ? [
                        {
                          id: "fees",
                          label: "Gross Fees",
                          color: "#14B8A6",
                          areaFill: "rgba(20, 184, 166, 0.10)",
                          values: chartAData.grossFees
                        },
                        {
                          id: "net",
                          label: "Net vs HODL",
                          color: "#38BDF8",
                          strokeWidth: 2.3,
                          values: chartAData.netVsHodl
                        },
                        {
                          id: "lvr",
                          label: "LVR Drag",
                          color: "#F43F5E",
                          areaFill: "rgba(244, 63, 94, 0.08)",
                          values: chartAData.lvrDrag
                        },
                        {
                          id: "il",
                          label: "IL (Divergence)",
                          color: "#F59E0B",
                          dashed: true,
                          values: chartAData.ilSeries
                        }
                      ]
                    : []
                }
              />
            )}
          </div>

          {/* Chart B: Price Path & Active Liquidity Band Overlay */}
          <div className="tp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>Price Path &amp; Active Liquidity Band Overlay</span>
                </h2>
                <p className="text-[12px] text-[#94A3B8] font-mono-num">
                  Band [{formatPrice(sim?.priceLower)}, {formatPrice(sim?.priceUpper)}]
                  {pool?.rpc_state
                    ? ` · Active ${isDlmm ? "bin" : "tick"}: ${
                        isDlmm
                          ? pool.rpc_state.meteora_dlmm?.active_id
                          : pool.rpc_state.tick_current
                      }`
                    : ""}
                </p>
              </div>
              {chartBData && (
                <div className="flex items-center gap-2 text-[12px] font-mono-num">
                  <span className="tp-badge bg-[#0D2A29] text-[#2DD4BF] border border-[#14B8A6]/40">
                    In: {chartBData.inCount}
                  </span>
                  <span className="tp-badge bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/40">
                    Out: {chartBData.outCount}
                  </span>
                </div>
              )}
            </div>

            <MultiLineChart
              ariaLabel="Pool spot price path overlaid on active CLMM liquidity lower and upper bounds"
              xLabels={chartBData?.xLabels ?? []}
              height={240}
              yFormatter={(v) => formatPrice(v)}
              zeroLine={false}
              bandRange={
                sim
                  ? {
                      lower: sim.priceLower,
                      upper: sim.priceUpper,
                      color: "rgba(20, 184, 166, 0.14)"
                    }
                  : undefined
              }
              series={
                chartBData
                  ? [
                      {
                        id: "price",
                        label: `${pool?.base_token.symbol ?? "Token"} Price`,
                        color: "#38BDF8",
                        strokeWidth: 2.2,
                        values: chartBData.closes
                      }
                    ]
                  : []
              }
            />
          </div>
        </div>
      </div>

      {/* Bottom Row: Risk-Adjusted Replay Metrics (CP-09) + Atomic Single-Tick Impact (CP-07) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Risk-Adjusted Replay Metrics Card (CP-09) */}
        <div className="tp-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
                Risk-Adjusted Replay Metrics
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Guarded zero-NaN estimators · Non-annualized Bailey &amp; López de Prado PSR
              </p>
            </div>
            <span className="tp-badge bg-[#182235] text-[#CBD5E1] border border-[#2B3B54] font-mono-num">
              N = {sim?.riskMetrics.sampleSize ?? 0} bars
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono-num">
            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Realized σ (CC)</div>
              <div className="text-[17px] font-semibold text-[#F1F5F9] mt-0.5">
                {sim?.volEstimators.closeToClosePct !== null &&
                sim?.volEstimators.closeToClosePct !== undefined
                  ? formatPct(sim.volEstimators.closeToClosePct, 2)
                  : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                PK: {formatPct(sim?.volEstimators.parkinsonPct, 1)} · RS:{" "}
                {formatPct(sim?.volEstimators.rogersSatchellPct, 1)}
              </div>
            </div>

            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Max Drawdown</div>
              <div className="text-[17px] font-semibold text-[#FDA4AF] mt-0.5">
                {sim ? `-${sim.riskMetrics.maxDrawdownPct.toFixed(2)}%` : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">Peak-to-trough LP</div>
            </div>

            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Sharpe (Ann.)</div>
              <div className="text-[17px] font-semibold text-[#38BDF8] mt-0.5">
                {sim?.usedSyntheticSnapshotBar
                  ? "Withheld"
                  : sim?.riskMetrics.sharpeAnnualized
                    ? sim.riskMetrics.sharpeAnnualized.toFixed(2)
                    : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {sim?.usedSyntheticSnapshotBar ? "Synthetic snapshot bar" : "rf = 0%"}
              </div>
            </div>

            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Sortino (Ann.)</div>
              <div className="text-[17px] font-semibold text-[#2DD4BF] mt-0.5">
                {sim?.usedSyntheticSnapshotBar
                  ? "Withheld"
                  : sim?.riskMetrics.sortinoAnnualized
                    ? sim.riskMetrics.sortinoAnnualized.toFixed(2)
                    : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {sim?.usedSyntheticSnapshotBar ? "Synthetic snapshot bar" : "Downside semi-dev"}
              </div>
            </div>

            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">PSR (SR &gt; 0)</div>
              <div className="text-[17px] font-semibold text-[#FBBF24] mt-0.5">
                {sim?.usedSyntheticSnapshotBar
                  ? "Withheld"
                  : sim?.psrProbPct !== null && sim?.psrProbPct !== undefined
                    ? formatPct(sim.psrProbPct, 1)
                    : "N/A"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {sim?.usedSyntheticSnapshotBar
                  ? "Flat 24h bar"
                  : `γ₃=${sim?.riskMetrics.skewnessGamma3?.toFixed(2) ?? "—"} · γ₄=${sim?.riskMetrics.rawKurtosisGamma4?.toFixed(2) ?? "—"}`}
              </div>
            </div>

            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Position Greeks</div>
              <div className="text-[14px] font-semibold text-[#F1F5F9] mt-1">
                Δ {formatCompactNum(sim?.deltaBase, 2)}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                Γ {sim ? sim.gamma.toExponential(2) : "—"}
              </div>
            </div>
          </div>

          <div className="text-[12px] text-[#94A3B8] space-y-1">
            <p>
              <strong className="text-[#CBD5E1]">Sample-size disclosure:</strong> PSR variance is
              evaluated per bar over{" "}
              <span className="font-mono-num text-[#F1F5F9]">
                N = {sim?.riskMetrics.sampleSize ?? 0}
              </span>{" "}
              {timeframe === "day" ? "daily" : "hourly"} returns (valid OHLCV bars:{" "}
              {sim?.volEstimators.validBars ?? 0}, rejected: {sim?.volEstimators.rejectedBars ?? 0}
              ). Close-only OHLCV masks intra-bar mean-reverting flow and LVR slippage.
            </p>
            {sim && (
              <p className="font-mono-num">
                Active L scaling: {sim.liquidityInfo.scaleDisclosure} · Constant active-L
                approximation (TickArray PDAs not traversed).
              </p>
            )}
          </div>
        </div>

        {/* Atomic Single-Tick Impact & Fee Earned Panel (CP-07) */}
        <div className="tp-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                <span>Atomic Single-Tick Swap Impact</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                {singleTick?.mode === "exact_clmm_raw"
                  ? "Exact atomic-unit CLMM Δ√P curve quote (USDC → Base)"
                  : "Local quote-depth impact & bin-step approximation"}
              </p>
            </div>
            <span className="tp-badge bg-[#182235] text-[#38BDF8] border border-[#38BDF8]/35 font-mono-num">
              {formatUsd(tradeSizeUsd, 0)} trade
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12px] font-mono-num">
              <label htmlFor="single-tick-slider" className="text-[#CBD5E1]">
                Simulated Incoming Swap Size ($1k – $500k)
              </label>
              <span className="text-[#F1F5F9] font-semibold">{formatUsd(tradeSizeUsd, 0)}</span>
            </div>
            <input
              id="single-tick-slider"
              type="range"
              min={1_000}
              max={500_000}
              step={1_000}
              value={tradeSizeUsd}
              onChange={(e) => setTradeSizeUsd(Number(e.target.value))}
              className="tp-slider"
            />
            <div className="flex justify-between text-[12px] font-mono-num text-[#94A3B8]">
              <span>$1k</span>
              <span>$100k</span>
              <span>$250k</span>
              <span>$500k</span>
            </div>
          </div>

          {singleTick && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono-num">
              <div className="tp-inset p-3">
                <div className="text-[12px] text-[#94A3B8]">Total Cost</div>
                <div className="text-[17px] font-semibold text-[#F1F5F9] mt-0.5">
                  {formatBps(singleTick.totalCostBps, 2)}
                </div>
                <div className="text-[12px] text-[#CBD5E1] mt-0.5">Fee + impact</div>
              </div>
              <div className="tp-inset p-3">
                <div className="text-[12px] text-[#94A3B8]">Price Impact</div>
                <div className="text-[17px] font-semibold text-[#FBBF24] mt-0.5">
                  {formatBps(singleTick.impactBps, 2)}
                </div>
                <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                  |Δ√P| {singleTick.deltaSqrtPricePct.toFixed(3)}%
                </div>
              </div>
              <div className="tp-inset p-3">
                <div className="text-[12px] text-[#94A3B8]">Gross Trade Fee</div>
                <div className="text-[17px] font-semibold text-[#38BDF8] mt-0.5">
                  {formatBps(singleTick.feeBps, isDlmm ? 4 : 2)}
                </div>
                <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                  Proto: {formatUsd(singleTick.protocolFeeUsd, 2)}
                </div>
              </div>
              <div className="tp-inset p-3">
                <div className="text-[12px] text-[#94A3B8]">Pool Net LP Fee</div>
                <div className="text-[16px] font-semibold text-[#CBD5E1] mt-0.5">
                  {formatUsd(singleTick.poolNetLpFeeUsd, 2)}
                </div>
                <div className="text-[12px] text-[#94A3B8] mt-0.5">
                  {sim?.feeInfo.netLpFeeBps.toFixed(isDlmm ? 4 : 2)} bps net
                </div>
              </div>
              <div className="tp-inset p-3 col-span-2 border-[#14B8A6]/35">
                <div className="text-[12px] text-[#94A3B8]">
                  Your Position&apos;s Fee on This Single Trade
                </div>
                <div className="text-[18px] font-bold text-[#2DD4BF] mt-0.5">
                  +{formatUsd(singleTick.userFeeEarnedUsd, 2)}
                </div>
                <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                  Share:{" "}
                  {sim
                    ? `${(applyDilution ? sim.dilutedSharePct : sim.naiveSharePct).toFixed(2)}% (${
                        applyDilution ? "diluted" : "naive"
                      })`
                    : "—"}
                  {singleTick.vaultExhausted ? " · ⚠ Vault cap reached!" : ""}
                </div>
              </div>
            </div>
          )}

          {pool?.rpc_state && (
            <div className="space-y-1 text-[12px] text-[#94A3B8] pt-1 border-t border-[#1E293B]">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono-num">
                <span>
                  Raw L:{" "}
                  <code className="text-[#CBD5E1]">{pool.rpc_state.active_liquidity_raw}</code>
                </span>
                <span>
                  Pool TVL:{" "}
                  <code className="text-[#CBD5E1]">{formatCompactUsd(pool.reserve_in_usd)}</code> ·
                  24h Vol:{" "}
                  <code className="text-[#CBD5E1]">{formatCompactUsd(pool.volume_24h_usd)}</code>
                </span>
              </div>
              <p>
                Single-tick constant-L extrapolation vs physical next-{isDlmm ? "bin" : "tick"}{" "}
                boundary ({isDlmm ? "BinArray" : "TickArray"} PDAs not traversed).
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
