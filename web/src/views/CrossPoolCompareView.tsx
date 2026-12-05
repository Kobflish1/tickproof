import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FileCheck2,
  Scale,
  Zap
} from "lucide-react";
import type { CompareSpyxResponse, Provenance, ReceiptDraft } from "../types/api";
import { isAbortError, tickproofApi } from "../api/client";
import { POOL_ADDRESSES, SPYX_BENCHMARK_1351Z } from "../lib/constants";
import {
  formatBps,
  formatCompactUsd,
  formatPct,
  formatPrice,
  formatRatio,
  formatUsd,
  truncateAddress
} from "../lib/format";
import { computeSpyxComparison } from "../lib/quantAdapters";
import { CopyButton } from "../components/CopyButton";
import { MultiLineChart } from "../components/Charts";

export function getNullCrossoverLabel(
  pool1: { grossFeeBps: number; localQuoteDepthUsd: number },
  pool10: { grossFeeBps: number; localQuoteDepthUsd: number }
): string {
  const f1 = pool1.grossFeeBps;
  const f10 = pool10.grossFeeBps;
  const a1 = pool1.localQuoteDepthUsd;
  const a10 = pool10.localQuoteDepthUsd;
  if (!Number.isFinite(f1) || !Number.isFinite(f10) || !Number.isFinite(a1) || !Number.isFinite(a10)) {
    return "No crossover";
  }
  if ((f1 < f10 && a1 >= a10) || (f1 <= f10 && a1 > a10)) {
    return "1 bps dominates";
  }
  if ((f10 < f1 && a10 >= a1) || (f10 <= f1 && a10 > a1)) {
    return "10 bps dominates";
  }
  return "Parity (no cross)";
}

interface CrossPoolCompareViewProps {
  forceReplay: boolean;
  refreshNonce: number;
  onProvenance: (p: Provenance) => void;
  onSlotDiscovered: (slot: number) => void;
  onOpenReceipt: (draft: ReceiptDraft) => void;
}

export function CrossPoolCompareView({
  forceReplay,
  refreshNonce,
  onProvenance,
  onSlotDiscovered,
  onOpenReceipt
}: CrossPoolCompareViewProps) {
  const [data, setData] = useState<CompareSpyxResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [mode, setMode] = useState<"live_rpc" | "common_s0_27" | "benchmark_1351z">("live_rpc");
  const [depositUsd, setDepositUsd] = useState<number>(10_000);
  const [rangeHalfPct, setRangeHalfPct] = useState<number>(3.7);
  const [sigmaPct, setSigmaPct] = useState<number>(18);
  const [exactLogSpread, setExactLogSpread] = useState<boolean>(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErr(null);
    tickproofApi
      .getCompareSpyx({ forceReplay, signal: controller.signal, onProvenance })
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          const sl = res.pool_10bps.rpc_state?.slot ?? res.pool_1bps.rpc_state?.slot;
          if (typeof sl === "number" && sl > 0) onSlotDiscovered(sl);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted && !isAbortError(e)) {
          setErr(e instanceof Error ? e.message : "Failed to load SPYx comparison.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [forceReplay, refreshNonce, onProvenance, onSlotDiscovered]);

  const cmp = useMemo(() => {
    if (!data) return null;
    return computeSpyxComparison({
      pool10: data.pool_10bps,
      pool1: data.pool_1bps,
      mode,
      depositUsd,
      rangeHalfPct,
      sigmaAnnualPct: sigmaPct,
      exactLogSpread
    });
  }, [data, mode, depositUsd, rangeHalfPct, sigmaPct, exactLogSpread]);

  const crossoverMarkerIdx = useMemo(() => {
    if (!cmp || cmp.crossoverUsd === null) return undefined;
    let bestIdx = 0;
    let bestDiff = Infinity;
    cmp.crossoverCurve.forEach((pt, idx) => {
      const diff = Math.abs(pt.sizeUsd - cmp.crossoverUsd!);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    if (cmp.crossoverUsd > 250_000 || cmp.crossoverUsd < 1_000) return undefined;
    return {
      index: bestIdx,
      label: `Q* ≈ ${formatCompactUsd(cmp.crossoverUsd)}`,
      color: "#FBBF24"
    };
  }, [cmp]);

  const handleOpenReceipt = () => {
    if (!cmp || !data) return;
    onOpenReceipt({
      title: "SPYx / USDC 3-Level Yield Trap Receipt",
      subtitle: `${mode === "live_rpc" ? "Live RPC L" : mode === "common_s0_27" ? "Common s₀=27" : "13:51Z Benchmark"} · ${formatUsd(depositUsd, 0)} · σ=${sigmaPct}%`,
      poolAddress: POOL_ADDRESSES.SPYX_10BPS,
      poolLabel: "SPYx/USDC (10 bps vs 1 bps)",
      hygieneStatus: data.pool_10bps.hygiene_status,
      payload: {
        schema: "tickproof.receipt.v1",
        view: "cross_pool_compare_spyx",
        mode,
        deposit_usd: depositUsd.toFixed(2),
        range_half_pct: rangeHalfPct.toFixed(2),
        sigma_annual_pct: sigmaPct.toFixed(2),
        exact_log_spread: exactLogSpread,
        pool_10bps: {
          address: cmp.pool10.address,
          active_liquidity_raw: cmp.pool10.activeLRaw,
          net_lp_fee_bps: cmp.pool10.netLpFeeBps.toFixed(4),
          tvl_usd: cmp.pool10.tvlUsd.toFixed(2),
          vol_24h_usd: cmp.pool10.vol24hUsd.toFixed(2),
          gross_fee_apr_diluted_pct: cmp.pool10.grossFeeAprDilutedPct.toFixed(4),
          lvr_drag_apr_pct: cmp.pool10.lvrDragAprPct.toFixed(4),
          net_apr_pct: cmp.pool10.netAprPct.toFixed(4),
          break_even_sigma_pct: cmp.pool10.breakEvenSigmaPct.toFixed(4),
          mmr_p_trade_400ms: cmp.pool10.mmrPTrade400ms.toFixed(6)
        },
        pool_1bps: {
          address: cmp.pool1.address,
          active_liquidity_raw: cmp.pool1.activeLRaw,
          net_lp_fee_bps: cmp.pool1.netLpFeeBps.toFixed(4),
          tvl_usd: cmp.pool1.tvlUsd.toFixed(2),
          vol_24h_usd: cmp.pool1.vol24hUsd.toFixed(2),
          gross_fee_apr_diluted_pct: cmp.pool1.grossFeeAprDilutedPct.toFixed(4),
          lvr_drag_apr_pct: cmp.pool1.lvrDragAprPct.toFixed(4),
          net_apr_pct: cmp.pool1.netAprPct.toFixed(4),
          break_even_sigma_pct: cmp.pool1.breakEvenSigmaPct.toFixed(4),
          mmr_p_trade_400ms: cmp.pool1.mmrPTrade400ms.toFixed(6)
        },
        ratios: {
          level0_vol_tvl_1_over_10: cmp.level0Ratio1Over10.toFixed(4),
          level1_fee_tvl_1_over_10: cmp.level1Ratio1Over10.toFixed(4),
          level2_yield_per_l_10_over_1: cmp.level2Ratio10Over1.toFixed(4),
          mmr_p_trade_1_over_10: cmp.mmrRatio1Over10.toFixed(4)
        },
        swap_crossover_quote_usd: cmp.crossoverUsd !== null ? cmp.crossoverUsd.toFixed(2) : null,
        reference_ts_utc: data.provenance.captured_at_utc
      }
    });
  };

  if (loading && !cmp) {
    return (
      <div className="tp-card p-10 text-center text-[14px] text-[#CBD5E1]">
        Loading live Solana Mainnet SPYx/USDC 10 bps vs 1 bps comparator…
      </div>
    );
  }

  if (err && !cmp) {
    return (
      <div className="tp-card p-6 border-[#F43F5E]/50 text-[#FDA4AF] text-[14px]">{err}</div>
    );
  }

  if (!cmp || !data) return null;

  const p10Mmr = exactLogSpread ? cmp.pool10.mmrPTradeExactLog : cmp.pool10.mmrPTrade400ms;
  const p1Mmr = exactLogSpread ? cmp.pool1.mmrPTradeExactLog : cmp.pool1.mmrPTrade400ms;

  const stages = [
    {
      step: "Level 0",
      title: "Naive Vol / TVL",
      badge: `1 bps looks ${formatRatio(cmp.level0Ratio1Over10, 2)} better`,
      badgeCls: "bg-[#31121D] text-[#FDA4AF] border-[#F43F5E]/50",
      tag: "SCREENER TRAP",
      val10: cmp.pool10.volToTvl,
      val1: cmp.pool1.volToTvl,
      fmt: (v: number) => `${v.toFixed(2)}×`,
      winner: "1bps" as const,
      note: "Ignores 10× fee-tier gap and active tick concentration."
    },
    {
      step: "Level 1",
      title: "Fee-Adjusted / TVL",
      badge: `Shrinks 10× → ${formatRatio(cmp.level1Ratio1Over10, 2)}`,
      badgeCls: "bg-[#2C200C] text-[#FBBF24] border-[#F59E0B]/45",
      tag: "STILL MISLEADING",
      val10: cmp.pool10.feeToTvlAprPct,
      val1: cmp.pool1.feeToTvlAprPct,
      fmt: (v: number) => `${v.toFixed(1)}%`,
      winner: "1bps" as const,
      note: "Uses exact 8.4 vs 0.84 bps net LP fee, but still divides by total TVL."
    },
    {
      step: "Level 2",
      title: "Active L Gross APR",
      badge: `FLIPS → 10 bps wins ${formatRatio(cmp.level2Ratio10Over1, 3)}`,
      badgeCls: "bg-[#0F2438] text-[#38BDF8] border-[#38BDF8]/45",
      tag: "RANKING FLIP",
      val10: cmp.pool10.grossFeeAprDilutedPct,
      val1: cmp.pool1.grossFeeAprDilutedPct,
      fmt: (v: number) => `${v.toFixed(2)}%`,
      winner: "10bps" as const,
      note: "Divides by real decoded RPC active_liquidity_raw (10 bps & 1 bps share similar active L!)."
    },
    {
      step: "Level 3",
      title: "Net APR After LVR",
      badge: cmp.signFlipActive ? "FULL SIGN FLIP" : "10 BPS DOMINATES",
      badgeCls: "bg-[#0D2A29] text-[#2DD4BF] border-[#14B8A6]/50",
      tag: cmp.signFlipActive ? "+ / − SIGN FLIP" : "POST-LVR NET",
      val10: cmp.pool10.netAprPct,
      val1: cmp.pool1.netAprPct,
      fmt: (v: number) => formatPct(v, 2, true),
      winner: "10bps" as const,
      note: `Subtracts Milionis continuous LVR drag at σ = ${sigmaPct.toFixed(0)}%.`
    }
  ];

  const pt100k = cmp.crossoverCurve.find((c) => c.sizeUsd === 100_000);

  return (
    <div className="space-y-6">
      {/* Header + Empirical Discovery Banner */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono-num text-[#38BDF8]">
            <span className="uppercase tracking-wider font-semibold">
              View 02 · Empirical Flagship Proof #1
            </span>
            <span className="text-[#475569]">•</span>
            <span className="text-[#CBD5E1]">Same-Pair Raydium CLMM (Solana Mainnet)</span>
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#F1F5F9]">
            SPYx / USDC 3-Level Yield Trap &amp; Sign Flip
          </h1>
          <p className="text-[13px] text-[#CBD5E1] max-w-3xl">
            Standard DEX screeners rank the <strong className="text-[#FDA4AF]">1 bps</strong> pool{" "}
            <strong className="font-mono-num text-[#FDA4AF]">
              {formatRatio(cmp.level0Ratio1Over10, 2)}
            </strong>{" "}
            higher on Vol/TVL — yet after decoding exact Raydium{" "}
            <code className="font-mono-num text-[#F1F5F9]">AmmConfig</code> fee tiers, RPC active{" "}
            <code className="font-mono-num text-[#F1F5F9]">L</code>, and Milionis continuous LVR,{" "}
            <strong className="text-[#2DD4BF]">10 bps</strong> delivers{" "}
            <strong className="font-mono-num text-[#2DD4BF]">
              {formatPct(cmp.pool10.netAprPct, 2, true)}
            </strong>{" "}
            net APR vs{" "}
            <strong
              className={`font-mono-num ${
                cmp.pool1.netAprPct < 0 ? "text-[#FDA4AF]" : "text-[#FBBF24]"
              }`}
            >
              {formatPct(cmp.pool1.netAprPct, 2, true)}
            </strong>{" "}
            on 1 bps.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenReceipt}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#2563EB] text-white text-[13px] font-semibold transition-colors shrink-0 self-start lg:self-auto"
        >
          <FileCheck2 className="w-4 h-4" aria-hidden="true" />
          <span>Attest Comparison Receipt</span>
        </button>
      </div>

      {/* Controls Strip: Mode Toggle + Range + Capital + Volatility */}
      <div className="tp-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-[#2B3B54] bg-[#0B0F17] p-1 gap-1">
            {(
              [
                { id: "live_rpc", label: "Live / Snapshot RPC L" },
                { id: "common_s0_27", label: "Common s₀ = 27" },
                { id: "benchmark_1351z", label: "13:51Z Reference Benchmark" }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                aria-pressed={mode === opt.id}
                className={`px-3 py-1.5 rounded-md text-[12px] font-mono-num font-medium transition-colors ${
                  mode === opt.id
                    ? "bg-[#1D4ED8] text-white"
                    : "text-[#CBD5E1] hover:text-[#F1F5F9] hover:bg-[#141C2B]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="text-[12px] font-mono-num text-[#CBD5E1] flex flex-wrap items-center gap-3">
            <span>
              CG Spot Ref:{" "}
              <strong className="text-[#F1F5F9]">{formatPrice(data.spot_ref_usd)}</strong>
            </span>
            <span>
              Range: <strong className="text-[#38BDF8]">{cmp.rangeDesc}</strong>
            </span>
            {mode !== "benchmark_1351z" && (
              <span className="text-[#94A3B8]">
                (13:51Z ref: {SPYX_BENCHMARK_1351Z.volTvlRatio}× → +{SPYX_BENCHMARK_1351Z.pool10.netAprLiveSpotPct.toFixed(2)}% vs{" "}
                {SPYX_BENCHMARK_1351Z.pool1.netAprLiveSpotPct.toFixed(2)}%)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[#1E293B]">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] font-mono-num">
              <label htmlFor="cmp-deposit" className="text-[#94A3B8] uppercase font-semibold">
                Capital (USD)
              </label>
              <span className="text-[#F1F5F9] font-semibold">{formatUsd(depositUsd, 0)}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[10_000, 50_000, 100_000, 250_000].map((v) => (
                <button
                  key={v}
                  id={v === 10_000 ? "cmp-deposit" : undefined}
                  type="button"
                  onClick={() => setDepositUsd(v)}
                  className={`py-1 rounded border text-[12px] font-mono-num ${
                    depositUsd === v
                      ? "bg-[#13253A] border-[#38BDF8] text-[#38BDF8]"
                      : "bg-[#0E1523] border-[#263348] text-[#CBD5E1]"
                  }`}
                >
                  ${v / 1000}k
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] font-mono-num">
              <label htmlFor="cmp-range-slider" className="text-[#94A3B8] uppercase font-semibold">
                Symmetric Range Width
              </label>
              <span className="text-[#2DD4BF] font-semibold">±{rangeHalfPct.toFixed(1)}%</span>
            </div>
            <input
              id="cmp-range-slider"
              type="range"
              min={1}
              max={20}
              step={0.1}
              value={rangeHalfPct}
              onChange={(e) => setRangeHalfPct(Number(e.target.value))}
              className="tp-slider"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] font-mono-num">
              <label htmlFor="cmp-sigma-slider" className="text-[#94A3B8] uppercase font-semibold">
                Annualized Volatility (<span className="normal-case">σ</span>)
              </label>
              <span className="text-[#FBBF24] font-semibold">{sigmaPct.toFixed(0)}%</span>
            </div>
            <input
              id="cmp-sigma-slider"
              type="range"
              min={6}
              max={60}
              step={1}
              value={sigmaPct}
              onChange={(e) => setSigmaPct(Number(e.target.value))}
              className="tp-slider"
            />
          </div>
        </div>
      </div>

      {/* 4-Stage Escalation / Waterfall Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {stages.map((st) => {
          const maxMag = Math.max(Math.abs(st.val10), Math.abs(st.val1), 0.0001);
          const w10 = Math.max(6, Math.round((Math.abs(st.val10) / maxMag) * 100));
          const w1 = Math.max(6, Math.round((Math.abs(st.val1) / maxMag) * 100));
          return (
            <div
              key={st.step}
              className={`tp-card-elevated p-4 flex flex-col justify-between gap-3 ${
                st.step === "Level 3" ? "border-[#14B8A6]/50" : ""
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-mono-num uppercase tracking-wider text-[#94A3B8] font-semibold">
                    {st.step}
                  </span>
                  <span className={`tp-badge border font-mono-num ${st.badgeCls}`}>{st.tag}</span>
                </div>
                <h2 className="text-[15px] font-bold text-[#F1F5F9]">{st.title}</h2>
                <div className="text-[12px] font-mono-num text-[#CBD5E1] font-medium">
                  {st.badge}
                </div>
              </div>

              <div className="space-y-2.5 pt-1 font-mono-num">
                {/* Pool A: 10 bps */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#CBD5E1] font-medium">10 bps (8.4 net)</span>
                    <span
                      className={`font-bold ${
                        st.val10 < 0
                          ? "text-[#FDA4AF]"
                          : st.winner === "10bps"
                            ? "text-[#2DD4BF]"
                            : "text-[#F1F5F9]"
                      }`}
                    >
                      {st.fmt(st.val10)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#0B0F17] overflow-hidden border border-[#1E293B]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${w10}%`,
                        backgroundColor: st.val10 < 0 ? "#F43F5E" : "#14B8A6"
                      }}
                    />
                  </div>
                </div>

                {/* Pool B: 1 bps */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#CBD5E1] font-medium">1 bps (0.84 net)</span>
                    <span
                      className={`font-bold ${
                        st.val1 < 0
                          ? "text-[#FDA4AF]"
                          : st.winner === "1bps"
                            ? "text-[#FBBF24]"
                            : "text-[#CBD5E1]"
                      }`}
                    >
                      {st.fmt(st.val1)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#0B0F17] overflow-hidden border border-[#1E293B]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${w1}%`,
                        backgroundColor:
                          st.val1 < 0
                            ? "#F43F5E"
                            : st.winner === "1bps"
                              ? "#F59E0B"
                              : "#64748B"
                      }}
                    />
                  </div>
                </div>
              </div>

              <p className="text-[12px] text-[#94A3B8] border-t border-[#1E293B] pt-2">{st.note}</p>
            </div>
          );
        })}
      </div>

      {/* Middle Row: 400ms MMR P_trade Card + $100k Swap Venue Crossover Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 400ms Solana Block-Time MMR Card */}
        <div className="lg:col-span-5 tp-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                <span>400ms Slot Arbitrage (MMR P_trade)</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Milionis-Moallemi-Roughgarden (2023) Theorem 1
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExactLogSpread((v) => !v)}
              className="px-2.5 py-1 rounded-md border border-[#2B3B54] bg-[#0E1523] hover:bg-[#182235] text-[12px] font-mono-num text-[#38BDF8]"
            >
              {exactLogSpread ? "γ = −ln(1−f)" : "γ = f (linear)"}
            </button>
          </div>

          <div className="tp-inset p-3.5 text-center space-y-1">
            <div className="text-[12px] uppercase tracking-wider text-[#94A3B8] font-semibold">
              Arbitrage Frequency Multiplier (1 bps vs 10 bps)
            </div>
            <div className="text-[32px] font-bold font-mono-num text-[#FDA4AF] leading-none py-1">
              {cmp.mmrRatio1Over10.toFixed(2)}×
            </div>
            <div className="text-[12px] text-[#CBD5E1]">
              more frequent 400ms Solana slot arbitrage against 1 bps LPs
            </div>
          </div>

          <div className="space-y-3 font-mono-num">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-[#CBD5E1]">1 bps Pool P_trade / slot</span>
                <span className="text-[#FDA4AF] font-bold">
                  {p1Mmr.toFixed(5)} ({(p1Mmr * 100).toFixed(2)}%)
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-[#0B0F17] border border-[#1E293B] overflow-hidden">
                <div
                  className="h-full bg-[#F43F5E] rounded-full"
                  style={{ width: `${Math.min(100, Math.max(4, p1Mmr * 400))}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-[#CBD5E1]">10 bps Pool P_trade / slot</span>
                <span className="text-[#2DD4BF] font-bold">
                  {p10Mmr.toFixed(5)} ({(p10Mmr * 100).toFixed(2)}%)
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-[#0B0F17] border border-[#1E293B] overflow-hidden">
                <div
                  className="h-full bg-[#14B8A6] rounded-full"
                  style={{ width: `${Math.min(100, Math.max(4, p10Mmr * 400))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="tp-inset p-3 text-[12px] font-mono-num text-[#CBD5E1] space-y-1">
            <div>
              P_trade = 1 / (1 + γ·√2 / σ_b), &nbsp; σ_b = σ · √(0.4 / 31,536,000)
            </div>
            <div className="text-[#94A3B8]">
              Break-even σ:{" "}
              <span className="text-[#2DD4BF]">{cmp.pool10.breakEvenSigmaPct.toFixed(2)}%</span>{" "}
              {"(10\u00A0bps)"} vs{" "}
              <span className="text-[#FDA4AF]">{cmp.pool1.breakEvenSigmaPct.toFixed(2)}%</span>{" "}
              {"(1\u00A0bps)."} Current σ = {sigmaPct.toFixed(0)}%.
            </div>
          </div>
        </div>

        {/* $100k Swap Venue Crossover Curve */}
        <div className="lg:col-span-7 tp-card p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                <span>Swap Venue Execution Cost Crossover ($1k – $250k)</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Total trader cost = gross fee + single-tick CLMM slippage impact (bps) · Trader vs
                LP incentive divergence
              </p>
            </div>
            <div className="flex items-center gap-3 text-[12px] font-mono-num">
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-3 h-0.5 bg-[#14B8A6] inline-block" /> 10 bps
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-3 h-0.5 bg-[#F43F5E] inline-block" /> 1 bps
              </span>
            </div>
          </div>

          <MultiLineChart
            ariaLabel="Swap execution cost crossover curve comparing 1 bps and 10 bps SPYx/USDC pools from $1k to $250k"
            xLabels={cmp.crossoverCurve.map((c) => `$${c.sizeUsd / 1000}k`)}
            height={250}
            yFormatter={(v) => `${v.toFixed(0)} bps`}
            zeroLine={false}
            vMarker={crossoverMarkerIdx}
            series={[
              {
                id: "cost10",
                label: "10 bps Pool Cost",
                color: "#14B8A6",
                strokeWidth: 2.3,
                values: cmp.crossoverCurve.map((c) => c.cost10Bps)
              },
              {
                id: "cost1",
                label: "1 bps Pool Cost",
                color: "#F43F5E",
                strokeWidth: 2.3,
                values: cmp.crossoverCurve.map((c) => c.cost1Bps)
              }
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px] font-mono-num">
            <div className="tp-inset px-3 py-2">
              <div className="text-[#94A3B8]">Exact Crossover Q*</div>
              <div className="text-[#FBBF24] font-bold text-[14px]">
                {cmp.crossoverUsd !== null
                  ? formatCompactUsd(cmp.crossoverUsd)
                  : getNullCrossoverLabel(cmp.pool1, cmp.pool10)}
              </div>
              <div className="text-[#CBD5E1]">
                {cmp.crossoverCostBps !== null
                  ? `Cost: ${formatBps(cmp.crossoverCostBps, 2)}`
                  : "Constant single-tick L"}
              </div>
            </div>
            <div className="tp-inset px-3 py-2">
              <div className="text-[#94A3B8]">$100k Buy on 1 bps</div>
              <div className="text-[#FDA4AF] font-bold text-[14px]">
                {pt100k ? formatBps(pt100k.cost1Bps, 2) : "—"}
              </div>
              <div className="text-[#CBD5E1]">
                Depth A = {formatCompactUsd(cmp.pool1.localQuoteDepthUsd)}
              </div>
            </div>
            <div className="tp-inset px-3 py-2">
              <div className="text-[#94A3B8]">$100k Buy on 10 bps</div>
              <div className="text-[#2DD4BF] font-bold text-[14px]">
                {pt100k ? formatBps(pt100k.cost10Bps, 2) : "—"}
              </div>
              <div className="text-[#CBD5E1]">
                Depth A = {formatCompactUsd(cmp.pool10.localQuoteDepthUsd)}
              </div>
            </div>
          </div>
          <p className="text-[12px] text-[#94A3B8]">
            Single-tick constant-L extrapolation: Q* assumes active liquidity holds beyond the
            physical next-tick boundary (TickArray PDAs not traversed).
          </p>
        </div>
      </div>

      {/* Full Side-by-Side Pool Comparison Table */}
      <div className="tp-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[#F1F5F9]">
            <Scale className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
            <span>Side-by-Side On-Chain Specification &amp; Yield Table</span>
          </div>
          <span className="text-[12px] text-[#94A3B8]">
            Sources: GeckoTerminal (TVL/Vol) + Solana Mainnet RPC (AmmConfig/PoolState)
          </span>
        </div>

        <div className="tp-table-wrap tp-scroll">
          <table className="tp-table w-full text-left border-collapse">
            <thead>
              <tr>
                <th>Metric</th>
                <th>Pool A · 10 bps (LP Winner)</th>
                <th>Pool B · 1 bps (Trap)</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody className="font-mono-num">
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Pool Address</td>
                <td>
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[#F1F5F9]">{truncateAddress(cmp.pool10.address, 8, 6)}</span>
                    <CopyButton value={cmp.pool10.address} iconOnly className="!px-1.5 !py-0.5" />
                  </div>
                </td>
                <td>
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[#F1F5F9]">{truncateAddress(cmp.pool1.address, 8, 6)}</span>
                    <CopyButton value={cmp.pool1.address} iconOnly className="!px-1.5 !py-0.5" />
                  </div>
                </td>
                <td className="text-[#94A3B8] font-sans text-[12px]">Solana Mainnet RPC</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">AmmConfig (117B)</td>
                <td className="text-[#CBD5E1]">{truncateAddress(cmp.pool10.ammConfig, 8, 6)}</td>
                <td className="text-[#CBD5E1]">{truncateAddress(cmp.pool1.ammConfig, 8, 6)}</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">Solana Mainnet RPC</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Gross / Net LP Fee</td>
                <td className="text-[#2DD4BF] font-semibold">
                  {cmp.pool10.grossFeeBps.toFixed(2)} / {cmp.pool10.netLpFeeBps.toFixed(2)} bps
                </td>
                <td className="text-[#FBBF24] font-semibold">
                  {cmp.pool1.grossFeeBps.toFixed(2)} / {cmp.pool1.netLpFeeBps.toFixed(2)} bps
                </td>
                <td className="text-[#94A3B8] font-sans text-[12px]">Raydium AmmConfig</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Protocol + Fund Cut</td>
                <td className="text-[#CBD5E1]">{cmp.pool10.protocolCutPct.toFixed(1)}% (12% + 4%)</td>
                <td className="text-[#CBD5E1]">{cmp.pool1.protocolCutPct.toFixed(1)}% (12% + 4%)</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">Solana Mainnet RPC</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Tick Spacing</td>
                <td className="text-[#F1F5F9]">{cmp.pool10.tickSpacing}</td>
                <td className="text-[#F1F5F9]">{cmp.pool1.tickSpacing}</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">
                  AmmConfig @51 / PoolState @235
                </td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Active Liquidity (raw u128)</td>
                <td className="text-[#38BDF8]">{cmp.pool10.activeLRaw}</td>
                <td className="text-[#38BDF8]">{cmp.pool1.activeLRaw}</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">Exact string transport</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Active L (human, ÷10⁷)</td>
                <td className="text-[#F1F5F9]">{cmp.pool10.activeLHuman.toFixed(4)}</td>
                <td className="text-[#F1F5F9]">{cmp.pool1.activeLHuman.toFixed(4)}</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">@tickproof/quant</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Reported TVL / 24h Vol</td>
                <td className="text-[#F1F5F9]">
                  {formatCompactUsd(cmp.pool10.tvlUsd)} / {formatCompactUsd(cmp.pool10.vol24hUsd)}
                </td>
                <td className="text-[#F1F5F9]">
                  {formatCompactUsd(cmp.pool1.tvlUsd)} / {formatCompactUsd(cmp.pool1.vol24hUsd)}
                </td>
                <td className="text-[#94A3B8] font-sans text-[12px]">GeckoTerminal</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">Daily Pool Net LP Fee</td>
                <td className="text-[#2DD4BF] font-semibold">
                  {formatUsd(cmp.pool10.dailyNetFeeUsd, 2)}/day
                </td>
                <td className="text-[#CBD5E1]">{formatUsd(cmp.pool1.dailyNetFeeUsd, 2)}/day</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">@tickproof/quant</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">
                  Gross Fee APR (Diluted, {formatUsd(depositUsd, 0)})
                </td>
                <td className="text-[#2DD4BF] font-semibold">
                  {formatPct(cmp.pool10.grossFeeAprDilutedPct, 2)}
                </td>
                <td className="text-[#CBD5E1]">{formatPct(cmp.pool1.grossFeeAprDilutedPct, 2)}</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">@tickproof/quant</td>
              </tr>
              <tr>
                <td className="text-[#CBD5E1] font-sans font-medium">
                  Milionis LVR Drag APR (σ={sigmaPct}%)
                </td>
                <td className="text-[#FDA4AF]">-{cmp.pool10.lvrDragAprPct.toFixed(2)}%</td>
                <td className="text-[#FDA4AF]">-{cmp.pool1.lvrDragAprPct.toFixed(2)}%</td>
                <td className="text-[#94A3B8] font-sans text-[12px]">@tickproof/quant</td>
              </tr>
              <tr className="bg-[#0D1A2A]/70">
                <td className="text-[#F1F5F9] font-sans font-bold">Net LP APR (Post-LVR)</td>
                <td
                  className={`font-bold text-[14px] ${
                    cmp.pool10.netAprPct >= 0 ? "text-[#2DD4BF]" : "text-[#FDA4AF]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {formatPct(cmp.pool10.netAprPct, 2, true)}
                  </span>
                </td>
                <td
                  className={`font-bold text-[14px] ${
                    cmp.pool1.netAprPct < 0 ? "text-[#FDA4AF]" : "text-[#FBBF24]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {cmp.pool1.netAprPct < 0 && (
                      <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    {formatPct(cmp.pool1.netAprPct, 2, true)}
                  </span>
                </td>
                <td className="text-[#38BDF8] font-sans text-[12px] font-medium">
                  Decimal(prec=50)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
