import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown
} from "lucide-react";
import type {
  DerivRow,
  DerivativesResponse,
  OhlcvCandle,
  PoolDetail,
  Provenance,
  ReceiptDraft,
  RwaMarketRow,
  RwaMarketsResponse
} from "../types/api";
import { isAbortError, tickproofApi } from "../api/client";
import { EQUITY_COMMODITY_PERP_SYMBOLS, XSTOCK_POOL_LIST } from "../lib/constants";
import {
  formatBps,
  formatCompactUsd,
  formatPct,
  formatPrice,
  formatSignedUsd,
  formatUnixSecUtc,
  formatUsd,
  formatUtcShort,
  truncateAddress
} from "../lib/format";
import {
  computeHedgeBandAndCarry,
  computePoolXstockBasis,
  computeWeekendGapAnalysis,
  lookupFundingIntervalHours
} from "../lib/quantAdapters";
import { CopyButton } from "../components/CopyButton";
import { GroupedBarChart, HistogramChart } from "../components/Charts";

interface RwaBasisHedgeViewProps {
  poolDetails: Record<string, PoolDetail>;
  ensurePoolDetail: (addr: string) => Promise<PoolDetail | null>;
  forceReplay: boolean;
  refreshNonce: number;
  onProvenance: (p: Provenance) => void;
  onOpenReceipt: (draft: ReceiptDraft) => void;
}

type RwaTabKey = "solana_xstock" | "evm_bstock_ref" | "other_tokenized_stock";
type SortCol = "current_price" | "price_change_percentage_24h" | "market_cap" | "total_volume";

export function RwaBasisHedgeView({
  poolDetails,
  ensurePoolDetail,
  forceReplay,
  refreshNonce,
  onProvenance,
  onOpenReceipt
}: RwaBasisHedgeViewProps) {
  const [selectedSymbol, setSelectedSymbol] = useState<string>("NVDAx");
  const [rwaResp, setRwaResp] = useState<RwaMarketsResponse | null>(null);
  const [derivResp, setDerivResp] = useState<DerivativesResponse | null>(null);
  const [dailyCandles, setDailyCandles] = useState<OhlcvCandle[]>([]);
  const [dailyClampNote, setDailyClampNote] = useState<string | null>(null);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // Market table state
  const [rwaTab, setRwaTab] = useState<RwaTabKey>("solana_xstock");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortCol, setSortCol] = useState<SortCol>("market_cap");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  // Gap-VaR state
  const [confidence, setConfidence] = useState<95 | 99>(95);
  const [gapNotionalUsd, setGapNotionalUsd] = useState<number>(100_000);

  // Perp Hedge & Whalley-Wilmott state
  const [derivFilter, setDerivFilter] = useState<"ALL" | "SOL" | "BTC" | "ETH" | "RWA">("ALL");
  const [selectedPerpKey, setSelectedPerpKey] = useState<string>("");
  const [wwCapitalUsd, setWwCapitalUsd] = useState<number>(100_000);
  const [wwRangeHalfPct, setWwRangeHalfPct] = useState<number>(5);
  const [wwCostBps, setWwCostBps] = useState<number>(5);
  const [wwRiskAversion, setWwRiskAversion] = useState<number>(0.0005);
  const [wwBorrowAprPct, setWwBorrowAprPct] = useState<number>(2.0);

  // Hydrate all 5 flagship xStock pool details for the cross-token basis decomposition chart
  useEffect(() => {
    for (const item of XSTOCK_POOL_LIST) {
      void ensurePoolDetail(item.poolAddress);
    }
  }, [ensurePoolDetail, forceReplay, refreshNonce]);

  // Fetch RWA markets + Derivatives
  useEffect(() => {
    const controller = new AbortController();
    tickproofApi
      .getRwaMarkets({ forceReplay, signal: controller.signal, onProvenance })
      .then((res) => {
        if (!controller.signal.aborted) setRwaResp(res);
      })
      .catch((err) => {
        if (!isAbortError(err)) {
          // Retain last known markets cleanly
        }
      });

    tickproofApi
      .getDerivatives("ALL", { forceReplay, signal: controller.signal, onProvenance })
      .then((res) => {
        if (!controller.signal.aborted) setDerivResp(res);
      })
      .catch((err) => {
        if (!isAbortError(err)) {
          // Retain last known derivatives cleanly
        }
      });

    return () => {
      controller.abort();
    };
  }, [forceReplay, refreshNonce, onProvenance]);

  const activeMeta = useMemo(
    () => XSTOCK_POOL_LIST.find((x) => x.symbol === selectedSymbol) ?? XSTOCK_POOL_LIST[0]!,
    [selectedSymbol]
  );

  // Fetch 180d daily OHLCV for Weekend Gap-VaR (BR-11)
  useEffect(() => {
    const controller = new AbortController();
    setLoadingDaily(true);
    tickproofApi
      .getPoolOhlcv(activeMeta.poolAddress, "day", 180, {
        forceReplay,
        signal: controller.signal,
        onProvenance
      })
      .then((res) => {
        if (!controller.signal.aborted) {
          setDailyCandles(res.candles);
          setDailyClampNote(res.clamp_note);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setDailyCandles([]);
          setDailyClampNote("Daily OHLCV unavailable for this pool.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDaily(false);
      });
    return () => {
      controller.abort();
    };
  }, [activeMeta.poolAddress, forceReplay, refreshNonce, onProvenance]);

  const allBasis = useMemo(() => {
    return XSTOCK_POOL_LIST.map((item) => {
      const p = poolDetails[item.poolAddress];
      return p ? computePoolXstockBasis(p) : null;
    }).filter((x): x is NonNullable<typeof x> => x !== null);
  }, [poolDetails]);

  const activeBasis = useMemo(
    () => allBasis.find((b) => b.symbol === activeMeta.symbol) ?? null,
    [allBasis, activeMeta.symbol]
  );

  const spyxBasis = useMemo(
    () => allBasis.find((b) => b.symbol === "SPYx") ?? null,
    [allBasis]
  );

  const basisChartItems = useMemo(() => {
    return allBasis.map((b) => ({
      category: b.symbol,
      bars: [
        {
          label: "Raw Basis",
          value: b.naiveBasisBps,
          color: "#F59E0B",
          displayValue: formatBps(b.naiveBasisBps, 2, true)
        },
        {
          label: "Phantom m",
          value: b.phantomDividendBps,
          color: "#F43F5E",
          displayValue: formatBps(b.phantomDividendBps, 2, true)
        },
        {
          label: "True UI Basis",
          value: b.trueBasisBps,
          color: "#14B8A6",
          displayValue: formatBps(b.trueBasisBps, 2, true)
        }
      ]
    }));
  }, [allBasis]);

  // Partition RWA market rows cleanly: 25 Solana xStocks | 7 EVM bStocks | 8 Other Tokenized Stocks
  const partitionedRwa = useMemo(() => {
    const xstocks = rwaResp?.xstocks ?? [];
    const rawBstocks = rwaResp?.bstocks_evm_refs ?? [];
    const bstocks = rawBstocks.filter((r) => r.asset_class === "evm_bstock_ref");
    const otherMap = new Map<string, RwaMarketRow>();
    for (const r of rawBstocks) {
      if (r.asset_class !== "evm_bstock_ref") otherMap.set(r.id, r);
    }
    for (const r of rwaResp?.other_tokenized_stock_refs ?? []) {
      otherMap.set(r.id, r);
    }
    return { xstocks, bstocks, others: Array.from(otherMap.values()) };
  }, [rwaResp]);

  const filteredRwaRows = useMemo(() => {
    const src: RwaMarketRow[] =
      rwaTab === "solana_xstock"
        ? partitionedRwa.xstocks
        : rwaTab === "evm_bstock_ref"
          ? partitionedRwa.bstocks
          : partitionedRwa.others;
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? src.filter(
          (r) =>
            r.symbol.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q) ||
            (r.solana_mint ?? "").toLowerCase().includes(q)
        )
      : src;
    return [...matched].sort((a, b) => {
      const av = a[sortCol] ?? -Infinity;
      const bv = b[sortCol] ?? -Infinity;
      return sortDir === "desc" ? bv - av : av - bv;
    });
  }, [rwaTab, partitionedRwa, searchQuery, sortCol, sortDir]);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortCol(col);
      setSortDir("desc");
    }
  };

  // Weekend Gap-VaR / CVaR
  const gapAnalysis = useMemo(() => computeWeekendGapAnalysis(dailyCandles), [dailyCandles]);

  // Derivatives filtering & selected contract (P0-06: include is_rwa_ref === true when CG omits rwa_id)
  const isRwaDerivRow = (r: DerivRow) =>
    r.rwa_id !== null ||
    r.is_rwa_ref === true ||
    EQUITY_COMMODITY_PERP_SYMBOLS.has((r.index_id ?? "").trim().toUpperCase());

  const rwaDerivCount = useMemo(() => {
    const localCount = (derivResp?.rows ?? []).filter(isRwaDerivRow).length;
    return Math.max(derivResp?.rwa_row_count ?? 0, localCount);
  }, [derivResp]);

  const filteredDerivRows = useMemo(() => {
    const all = derivResp?.rows ?? [];
    if (derivFilter === "ALL") return all;
    if (derivFilter === "RWA") return all.filter(isRwaDerivRow);
    return all.filter(
      (r) =>
        (r.index_id ?? "").toUpperCase() === derivFilter ||
        r.symbol.toUpperCase().startsWith(derivFilter)
    );
  }, [derivResp, derivFilter]);

  const selectedPerp: DerivRow | null = useMemo(() => {
    const rows = derivResp?.rows ?? [];
    if (rows.length === 0) return null;
    if (selectedPerpKey) {
      const hit = rows.find((r) => `${r.exchange_id}:${r.symbol}` === selectedPerpKey);
      if (hit) return hit;
    }
    return rows.find((r) => r.funding_rate_pct !== null && r.cadence_mapped) ?? rows[0]!;
  }, [derivResp, selectedPerpKey]);

  const hedgeCalc = useMemo(() => {
    const fallbackSpot = activeBasis?.uiPriceUsd ?? 132.0;
    const spot = selectedPerp && selectedPerp.price > 0 ? selectedPerp.price : fallbackSpot;
    const fPct = selectedPerp?.funding_rate_pct ?? 0.008875;
    const cadenceLookup = selectedPerp
      ? lookupFundingIntervalHours(selectedPerp.market)
      : { intervalHours: 8 as const, unmapped: false, badgeLabel: "8h" };
    const interval = selectedPerp?.funding_interval_hours ?? cadenceLookup.intervalHours;
    const unmapped = selectedPerp ? !selectedPerp.cadence_mapped && cadenceLookup.unmapped : false;
    const workerUnmappedQuantResolved = selectedPerp
      ? !selectedPerp.cadence_mapped && !cadenceLookup.unmapped
      : false;
    return {
      ...computeHedgeBandAndCarry({
        lpCapitalUsd: wwCapitalUsd,
        spotUsd: spot,
        rangeHalfPct: wwRangeHalfPct,
        fundingRatePctPerPeriod: fPct,
        intervalHours: interval,
        costBpsOneWay: wwCostBps,
        riskAversionLambda: wwRiskAversion,
        borrowCostAprPct: wwBorrowAprPct,
        unmappedCadence: unmapped
      }),
      intervalHours: interval,
      unmapped,
      workerUnmappedQuantResolved,
      fundingRatePct: fPct,
      spot
    };
  }, [
    selectedPerp,
    activeBasis,
    wwCapitalUsd,
    wwRangeHalfPct,
    wwCostBps,
    wwRiskAversion,
    wwBorrowAprPct
  ]);

  const paramVarPct =
    confidence === 99
      ? gapAnalysis.risk.parametricVar99Pct?.toNumber() ?? null
      : gapAnalysis.risk.parametricVar95Pct?.toNumber() ?? null;
  const paramCvarPct =
    confidence === 99
      ? gapAnalysis.risk.parametricCvar99Pct?.toNumber() ?? null
      : gapAnalysis.risk.parametricCvar95Pct?.toNumber() ?? null;
  const empVarPct =
    confidence === 99
      ? gapAnalysis.risk.empiricalAbsVar99Pct?.toNumber() ?? null
      : gapAnalysis.risk.empiricalAbsVar95Pct?.toNumber() ?? null;
  const empCvarPct =
    confidence === 99
      ? gapAnalysis.risk.empiricalAbsCvar99Pct?.toNumber() ?? null
      : gapAnalysis.risk.empiricalAbsCvar95Pct?.toNumber() ?? null;

  const handleOpenReceipt = () => {
    const p = poolDetails[activeMeta.poolAddress];
    if (!activeBasis || !p) return;
    onOpenReceipt({
      title: `RWA ScaledUI Basis & Gap-VaR Receipt · ${activeBasis.symbol}`,
      subtitle: `TLV 25 m=${activeBasis.activeMultiplier.toFixed(6)} · True basis ${formatBps(activeBasis.trueBasisBps, 2, true)} · NYSE 65.5h`,
      poolAddress: activeBasis.poolAddress,
      poolLabel: p.label,
      hygieneStatus: p.hygiene_status,
      payload: {
        schema: "tickproof.receipt.v1",
        view: "rwa_basis_hedge",
        symbol: activeBasis.symbol,
        pool_address: activeBasis.poolAddress,
        mint_address: activeBasis.mintAddress,
        token2022_tlv25_active_multiplier: activeBasis.activeMultiplier.toFixed(12),
        raw_pool_price_usd: activeBasis.rawPriceUsd.toFixed(6),
        ui_adjusted_price_usd: activeBasis.uiPriceUsd.toFixed(6),
        coingecko_spot_ref_usd: activeBasis.refSpotUsd.toFixed(6),
        naive_raw_basis_bps: activeBasis.naiveBasisBps.toFixed(4),
        phantom_dividend_bps: activeBasis.phantomDividendBps.toFixed(4),
        true_ui_basis_bps: activeBasis.trueBasisBps.toFixed(4),
        tlv26_paused: activeBasis.paused,
        usd_invariance_diff: activeBasis.invariance?.invariantDiffExact ?? null,
        usd_invariance_floor_dust_usd: activeBasis.invariance
          ? activeBasis.invariance.floorDustDiffUsd.toFixed(12)
          : null,
        nyse_closure_hours: 65.5,
        gap_risk_confidence_pct: confidence,
        gap_risk_daily_sample_n: gapAnalysis.risk.sampleSizeDailyReturns,
        gap_risk_weekend_sample_n: gapAnalysis.risk.sampleSizeWeekends,
        parametric_var_pct: paramVarPct !== null ? paramVarPct.toFixed(4) : null,
        parametric_cvar_pct: paramCvarPct !== null ? paramCvarPct.toFixed(4) : null,
        selected_perp_hedge: selectedPerp
          ? {
              market: selectedPerp.market,
              symbol: selectedPerp.symbol,
              funding_interval_hours: hedgeCalc.intervalHours,
              cadence_mapped: !hedgeCalc.unmapped,
              simple_apr_pct: hedgeCalc.grossSimpleAprPct.toFixed(4),
              compounded_apy_pct: hedgeCalc.grossCompoundedApyPct.toFixed(4),
              ww_delta_half_width_base: hedgeCalc.deltaHalfWidthBase.toFixed(6)
            }
          : null,
        reference_ts_utc: p.hygiene.reference_ts_utc
      }
    });
  };

  const nyse = rwaResp?.nyse_session;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono-num text-[#FBBF24]">
            <span className="uppercase tracking-wider font-semibold">
              View 03 · Empirical Flagship Proof #2
            </span>
            <span className="text-[#475569]">•</span>
            <span className="text-[#CBD5E1]">Token-2022 TLV Type 25 (56B @166)</span>
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#F1F5F9]">
            24/7 xStocks Basis, Weekend Gap-VaR &amp; Perp Hedge
          </h1>
          <p className="text-[13px] text-[#CBD5E1] max-w-3xl">
            Eliminate phantom dividend/split basis drift on Backed Finance Solana Token-2022{" "}
            <strong className="text-[#FBBF24]">xStocks</strong>, isolate cross-venue EVM{" "}
            <strong className="text-[#CBD5E1]">bStocks</strong> spot references, measure{" "}
            <strong className="font-mono-num text-[#F1F5F9]">65.5h</strong> NYSE weekend closure
            tail risk, and price perpetual delta-hedge carry with exact cadence compounding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {nyse && (
            <span
              className={`tp-badge font-mono-num border ${
                nyse.status === "OPEN"
                  ? "bg-[#0D2A29] text-[#2DD4BF] border-[#14B8A6]/45"
                  : "bg-[#2C200C] text-[#FBBF24] border-[#F59E0B]/45"
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              NYSE: {nyse.status} ({nyse.closure_hours}h wknd)
            </span>
          )}
          <button
            type="button"
            onClick={handleOpenReceipt}
            disabled={!activeBasis}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#2563EB] text-white text-[13px] font-semibold transition-colors disabled:opacity-50"
          >
            <FileCheck2 className="w-4 h-4" aria-hidden="true" />
            <span>Attest RWA Basis Receipt</span>
          </button>
        </div>
      </div>

      {/* Section 1: Token-2022 ScaledUiAmount Phantom Premium Decomposition */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 tp-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                <span>ScaledUiAmount (TLV 25) Phantom Basis Decomposition</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                P_ui = P_raw × (m₁ / m₀) · Source: Solana Mainnet RPC + CoinGecko API
              </p>
            </div>
          </div>

          {/* 5 xStock Selector Pills */}
          <div className="flex flex-wrap gap-2">
            {XSTOCK_POOL_LIST.map((item) => {
              const active = item.symbol === selectedSymbol;
              const b = allBasis.find((x) => x.symbol === item.symbol);
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(item.symbol)}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-lg border text-[12px] font-mono-num font-semibold transition-colors ${
                    active
                      ? "bg-[#2C200C] border-[#F59E0B] text-[#FBBF24]"
                      : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
                  }`}
                >
                  {item.symbol}
                  {b ? ` (m=${b.activeMultiplier.toFixed(4)})` : ""}
                </button>
              );
            })}
          </div>

          {activeBasis ? (
            <>
              {/* 3-Step Visual Decomposition */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono-num">
                <div className="tp-inset p-3 border-[#F59E0B]/40">
                  <div className="text-[12px] text-[#94A3B8]">1. Raw Pool Basis</div>
                  <div className="text-[20px] font-bold text-[#FBBF24] mt-0.5">
                    {formatBps(activeBasis.naiveBasisBps, 2, true)}
                  </div>
                  <div className="text-[12px] text-[#CBD5E1] mt-1">
                    Raw {formatPrice(activeBasis.rawPriceUsd)}
                  </div>
                  <div className="text-[12px] text-[#94A3B8]">
                    vs CG {formatPrice(activeBasis.refSpotUsd)}
                  </div>
                </div>

                <div className="tp-inset p-3 border-[#F43F5E]/40">
                  <div className="text-[12px] text-[#94A3B8]">2. Phantom Div (m−1)</div>
                  <div className="text-[20px] font-bold text-[#FDA4AF] mt-0.5">
                    {formatBps(activeBasis.phantomDividendBps, 2, true)}
                  </div>
                  <div className="text-[12px] text-[#CBD5E1] mt-1">
                    m = {activeBasis.activeMultiplier.toFixed(6)}
                  </div>
                  <div className="text-[12px] text-[#94A3B8]">
                    Eff: {formatUnixSecUtc(activeBasis.effectiveTimestamp).slice(0, 10)}
                  </div>
                </div>

                <div className="tp-inset p-3 border-[#14B8A6]/45">
                  <div className="text-[12px] text-[#94A3B8]">3. True UI Basis</div>
                  <div className="text-[20px] font-bold text-[#2DD4BF] mt-0.5">
                    {formatBps(activeBasis.trueBasisBps, 2, true)}
                  </div>
                  <div className="text-[12px] text-[#CBD5E1] mt-1">
                    UI {formatPrice(activeBasis.uiPriceUsd)}
                  </div>
                  <div className="text-[12px] text-[#94A3B8]">
                    {activeBasis.exceedsRoundTripFee ? "Exceeds RT fee" : "Inside 20 bps RT fee"}
                  </div>
                </div>
              </div>

              {/* Raw-vs-UI USD Invariance Proof Box */}
              {activeBasis.invariance && (
                <div className="rounded-lg border border-[#14B8A6]/35 bg-[#0A1E21]/80 p-3.5 space-y-2 text-[12px] font-mono-num">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[#2DD4BF] font-semibold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        Exact USD Invariance Check ({activeBasis.symbol}{" "}
                        {activeBasis.invariance.vaultSlotLabel} @64)
                      </span>
                    </span>
                    <span className="text-[#2DD4BF]">
                      |diff_exact| = {activeBasis.invariance.invariantDiffExact}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#CBD5E1]">
                    <div>
                      raw u64:{" "}
                      <strong className="text-[#F1F5F9]">
                        {activeBasis.invariance.rawHumanAmount.toFixed(6)}
                      </strong>{" "}
                      × P_raw = {formatUsd(activeBasis.invariance.usdFromRaw, 2)}
                    </div>
                    <div>
                      ui exact (raw × m):{" "}
                      <strong className="text-[#F1F5F9]">
                        {activeBasis.invariance.uiHumanExact.toFixed(6)}
                      </strong>{" "}
                      × P_ui = {formatUsd(activeBasis.invariance.usdFromUiExact, 2)}
                    </div>
                  </div>
                  <div className="text-[#CBD5E1]">
                    ui floor (SPL u64 truncate):{" "}
                    <strong className="text-[#F1F5F9]">
                      {activeBasis.invariance.uiHumanFloored.toFixed(6)}
                    </strong>{" "}
                    × P_ui = {formatUsd(activeBasis.invariance.usdFromUiFloored, 2)} · dust{" "}
                    <strong className="text-[#2DD4BF]">
                      ${activeBasis.invariance.floorDustDiffUsd.toFixed(9)}
                    </strong>
                    {activeBasis.invariance.floorDustDiffUsd < 0.00001 ? " (< $0.00001)" : ""}
                  </div>
                  <div className="text-[#FDA4AF]">
                    Naive double-count error (uiAmount × P_raw):{" "}
                    <strong>+{formatUsd(activeBasis.invariance.doubleCountErrUsd, 2)}</strong>{" "}
                    phantom vault inflation prevented!
                  </div>
                </div>
              )}

              <div className="text-[12px] text-[#94A3B8] flex flex-wrap items-center justify-between gap-2">
                <span>
                  TLV 26 Pausable:{" "}
                  <strong className={activeBasis.paused ? "text-[#FDA4AF]" : "text-[#2DD4BF]"}>
                    {activeBasis.paused ? "PAUSED (HALT)" : "ACTIVE (paused=false)"}
                  </strong>
                  {spyxBasis && activeBasis.symbol !== "SPYx" && (
                    <span className="ml-2">
                      · SPYx m={spyxBasis.activeMultiplier.toFixed(6)} (+
                      {spyxBasis.phantomDividendBps.toFixed(2)} bps)
                    </span>
                  )}
                </span>
                <span className="font-mono-num">
                  TLV 25 stores only last 2 multipliers (m_prev, m_new).
                </span>
              </div>
            </>
          ) : (
            <div className="tp-inset p-6 text-center text-[13px] text-[#94A3B8]">
              Decoding Token-2022 ScaledUiAmountConfig (TLV 25)…
            </div>
          )}
        </div>

        {/* Comparison Bar Chart across all 5 flagship xStocks */}
        <div className="xl:col-span-6 tp-card p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
                5 Flagship xStocks · Raw vs Phantom vs True UI Basis (bps)
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Note: NVDAx shifts by −28.20 bps (e.g. +40.13 → +11.90 bps in 13:51Z ref, or live
                sign flip)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[12px] font-mono-num">
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Raw
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" /> Phantom m
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#14B8A6]" /> True UI
              </span>
            </div>
          </div>

          <GroupedBarChart
            ariaLabel="Comparison of naive raw basis, phantom dividend multiplier premium, and true UI-adjusted economic basis across 5 flagship Solana xStocks"
            items={basisChartItems}
            height={230}
            yFormatter={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(0)}`}
          />

          <div className="grid grid-cols-5 gap-1.5 text-center text-[12px] font-mono-num">
            {allBasis.map((b) => (
              <div
                key={b.symbol}
                className={`rounded border px-1.5 py-1 ${
                  b.paused
                    ? "bg-[#31121D] border-[#F43F5E]/50 text-[#FDA4AF]"
                    : "bg-[#0E1523] border-[#1E293B] text-[#CBD5E1]"
                }`}
              >
                <div className="font-semibold text-[#F1F5F9]">{b.symbol}</div>
                <div className="text-[#2DD4BF]">{b.paused ? "PAUSED" : "TLV26 OK"}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 2: NYSE 65.5h Weekend Gap-VaR & CVaR Panel */}
      <div className="tp-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[#FDA4AF]" aria-hidden="true" />
              <span>NYSE 65.5h Weekend Closure Gap-VaR &amp; CVaR · {activeMeta.symbol}</span>
            </h2>
            <p className="text-[12px] text-[#94A3B8]">
              Fri 16:00 ET → Mon 09:30 ET (65.5h = √(65.5/24) ={" "}
              <span className="font-mono-num text-[#CBD5E1]">1.6520×</span> daily σ) · Source:
              GeckoTerminal 180d daily OHLCV
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="tp-badge bg-[#182235] text-[#38BDF8] border border-[#38BDF8]/40 font-mono-num">
              N_daily = {gapAnalysis.risk.sampleSizeDailyReturns} · N_wknd ={" "}
              {gapAnalysis.risk.sampleSizeWeekends}
            </span>
            <div className="inline-flex rounded-md border border-[#2B3B54] bg-[#0B0F17] p-0.5">
              {([95, 99] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setConfidence(lvl)}
                  className={`px-2.5 py-1 rounded text-[12px] font-mono-num font-semibold ${
                    confidence === lvl ? "bg-[#1D4ED8] text-white" : "text-[#CBD5E1]"
                  }`}
                >
                  {lvl}%
                </button>
              ))}
            </div>
            <select
              aria-label="Position notional for Gap-VaR"
              value={gapNotionalUsd}
              onChange={(e) => setGapNotionalUsd(Number(e.target.value))}
              className="rounded-md border border-[#2B3B54] bg-[#0B0F17] px-2.5 py-1 text-[12px] font-mono-num text-[#F1F5F9]"
            >
              <option value={10_000}>$10,000</option>
              <option value={50_000}>$50,000</option>
              <option value={100_000}>$100,000</option>
              <option value={250_000}>$250,000</option>
              <option value={1_000_000}>$1,000,000</option>
            </select>
          </div>
        </div>

        {!loadingDaily && (dailyClampNote || gapAnalysis.risk.warning) && (
          <div className="rounded-md border border-[#F59E0B]/40 bg-[#2C200C]/60 px-3 py-2 text-[12px] text-[#FBBF24]">
            {dailyClampNote || gapAnalysis.risk.warning}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 grid grid-cols-2 gap-3 font-mono-num content-start">
            <div className="tp-inset p-3.5 border-[#F59E0B]/35">
              <div className="text-[12px] text-[#94A3B8]">Parametric {confidence}% VaR</div>
              <div className="text-[19px] font-bold text-[#FBBF24] mt-0.5">
                {paramVarPct !== null ? `${(paramVarPct * 100).toFixed(0)} bps` : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {paramVarPct !== null
                  ? `${paramVarPct.toFixed(2)}% · −${formatUsd((gapNotionalUsd * paramVarPct) / 100, 0)}`
                  : "Needs daily OHLCV"}
              </div>
            </div>

            <div className="tp-inset p-3.5 border-[#F43F5E]/40">
              <div className="text-[12px] text-[#94A3B8]">Parametric {confidence}% CVaR</div>
              <div className="text-[19px] font-bold text-[#FDA4AF] mt-0.5">
                {paramCvarPct !== null ? `${(paramCvarPct * 100).toFixed(0)} bps` : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {paramCvarPct !== null
                  ? `${paramCvarPct.toFixed(2)}% · −${formatUsd((gapNotionalUsd * paramCvarPct) / 100, 0)}`
                  : "Expected shortfall"}
              </div>
            </div>

            <div className="tp-inset p-3.5">
              <div className="text-[12px] text-[#94A3B8]">Empirical |Gap| {confidence}% VaR</div>
              <div className="text-[18px] font-bold text-[#38BDF8] mt-0.5">
                {empVarPct !== null ? `${(empVarPct * 100).toFixed(0)} bps` : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                {empVarPct !== null
                  ? `${empVarPct.toFixed(2)}% · −${formatUsd((gapNotionalUsd * empVarPct) / 100, 0)}`
                  : "Fri→Mon moves"}
              </div>
            </div>

            <div className="tp-inset p-3.5">
              <div className="text-[12px] text-[#94A3B8]">Empirical |Gap| {confidence}% CVaR</div>
              <div className="text-[18px] font-bold text-[#F1F5F9] mt-0.5">
                {empCvarPct !== null ? `${(empCvarPct * 100).toFixed(0)} bps` : "—"}
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                Max obs:{" "}
                {gapAnalysis.risk.maxObservedAbsGapPct
                  ? `${gapAnalysis.risk.maxObservedAbsGapPct.toFixed(2)}%`
                  : "—"}
              </div>
            </div>

            <div className="tp-inset p-3 col-span-2 text-[12px] text-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
              <span>
                σ_daily:{" "}
                <strong className="text-[#F1F5F9]">
                  {gapAnalysis.risk.sigmaDaily
                    ? `${gapAnalysis.risk.sigmaDaily.mul(100).toFixed(2)}%`
                    : "—"}
                </strong>
              </span>
              <span>
                σ_65.5h:{" "}
                <strong className="text-[#FBBF24]">
                  {gapAnalysis.risk.sigmaWeekend65_5h
                    ? `${gapAnalysis.risk.sigmaWeekend65_5h.mul(100).toFixed(2)}%`
                    : "—"}
                </strong>
              </span>
              {nyse && <span>Next open: {formatUtcShort(nyse.next_open_utc)}</span>}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="text-[#CBD5E1] font-medium">
                Historical Daily Return Tail Distribution ({activeMeta.symbol})
              </span>
              <div className="flex items-center gap-3 font-mono-num text-[#CBD5E1]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" /> Core
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> ≥95% tail
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F43F5E]" /> ≥99% tail
                </span>
              </div>
            </div>
            {loadingDaily ? (
              <div className="h-[220px] tp-chart-shell flex items-center justify-center text-[13px] text-[#94A3B8]">
                Loading 180d daily OHLCV distribution…
              </div>
            ) : (
              <HistogramChart
                ariaLabel={`Daily return tail distribution histogram for ${activeMeta.symbol}`}
                bins={gapAnalysis.dailyReturnBins}
                height={220}
              />
            )}
          </div>
        </div>
      </div>

      {/* Section 3: 24/7 Solana xStocks vs EVM bStocks Markets Table */}
      <div className="tp-card overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#1E293B] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
                Tokenized Equity Spot Universe — Strict Chain Separation
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Solana Token-2022 Backed Finance xStocks are strictly separated from EVM bStocks
                (cross-venue spot references only) · Source: CoinGecko API
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter symbol, name, mint…"
                aria-label="Filter tokenized equity markets"
                className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] pl-9 pr-3 py-1.5 text-[13px] text-[#F1F5F9] placeholder:text-[#94A3B8]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRwaTab("solana_xstock")}
              aria-pressed={rwaTab === "solana_xstock"}
              className={`px-3 py-1.5 rounded-md border text-[12px] font-mono-num font-semibold transition-colors ${
                rwaTab === "solana_xstock"
                  ? "bg-[#0D2A29] border-[#14B8A6] text-[#2DD4BF]"
                  : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
              }`}
            >
              Solana xStocks · Token-2022 ({partitionedRwa.xstocks.length})
            </button>
            <button
              type="button"
              onClick={() => setRwaTab("evm_bstock_ref")}
              aria-pressed={rwaTab === "evm_bstock_ref"}
              className={`px-3 py-1.5 rounded-md border text-[12px] font-mono-num font-semibold transition-colors ${
                rwaTab === "evm_bstock_ref"
                  ? "bg-[#2C200C] border-[#F59E0B] text-[#FBBF24]"
                  : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
              }`}
            >
              EVM bStocks · Spot Ref Only ({partitionedRwa.bstocks.length})
            </button>
            <button
              type="button"
              onClick={() => setRwaTab("other_tokenized_stock")}
              aria-pressed={rwaTab === "other_tokenized_stock"}
              className={`px-3 py-1.5 rounded-md border text-[12px] font-mono-num font-semibold transition-colors ${
                rwaTab === "other_tokenized_stock"
                  ? "bg-[#13253A] border-[#38BDF8] text-[#38BDF8]"
                  : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
              }`}
            >
              Other Tokenized Stocks ({partitionedRwa.others.length})
            </button>
          </div>

          {rwaTab === "evm_bstock_ref" && (
            <div className="rounded-md border border-[#F59E0B]/45 bg-[#2C200C]/65 px-3 py-2 text-[12px] text-[#FBBF24]">
              <strong>Cross-venue EVM spot reference:</strong> These BTech Holdings{" "}
              <code>bStocks</code> are EVM/BNB Chain assets — NEVER included in the Solana
              Token-2022 <code>Q6</code> allowlist.
            </div>
          )}
        </div>

        <div className="tp-table-wrap tp-scroll max-h-[360px] overflow-y-auto">
          <table className="tp-table w-full text-left border-collapse">
            <thead className="sticky top-0 z-10">
              <tr>
                <th>Symbol / Asset</th>
                <th>Chain Classification</th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort("current_price")}
                    className="inline-flex items-center gap-1 hover:text-[#38BDF8]"
                  >
                    Spot USD <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort("price_change_percentage_24h")}
                    className="inline-flex items-center gap-1 hover:text-[#38BDF8]"
                  >
                    24h % <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort("market_cap")}
                    className="inline-flex items-center gap-1 hover:text-[#38BDF8]"
                  >
                    Mkt Cap <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort("total_volume")}
                    className="inline-flex items-center gap-1 hover:text-[#38BDF8]"
                  >
                    24h Vol <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th>Solana Mint / Ref</th>
              </tr>
            </thead>
            <tbody className="font-mono-num">
              {filteredRwaRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-[#94A3B8] py-6 font-sans">
                    No tokenized equity rows match the current filter.
                  </td>
                </tr>
              ) : (
                filteredRwaRows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-sans">
                      <div className="font-semibold text-[#F1F5F9]">
                        {row.symbol.toUpperCase()}
                      </div>
                      <div className="text-[12px] text-[#94A3B8] truncate max-w-[220px]">
                        {row.name}
                      </div>
                    </td>
                    <td>
                      {row.asset_class === "solana_xstock" ? (
                        <span className="tp-badge bg-[#0D2A29] text-[#2DD4BF] border border-[#14B8A6]/40">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Solana Token-2022
                        </span>
                      ) : row.asset_class === "evm_bstock_ref" ? (
                        <span className="tp-badge bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45">
                          Cross-venue EVM spot reference
                        </span>
                      ) : (
                        <span className="tp-badge bg-[#182235] text-[#CBD5E1] border border-[#2B3B54]">
                          {row.chain_label || "Cross-venue spot reference"}
                        </span>
                      )}
                    </td>
                    <td className="text-[#F1F5F9] font-semibold">
                      {formatPrice(row.current_price)}
                    </td>
                    <td
                      className={
                        (row.price_change_percentage_24h ?? 0) >= 0
                          ? "text-[#2DD4BF]"
                          : "text-[#FDA4AF]"
                      }
                    >
                      {formatPct(row.price_change_percentage_24h, 2, true)}
                    </td>
                    <td className="text-[#CBD5E1]">{formatCompactUsd(row.market_cap)}</td>
                    <td className="text-[#CBD5E1]">{formatCompactUsd(row.total_volume)}</td>
                    <td className="text-[12px] text-[#94A3B8]">
                      {row.solana_mint ? (
                        <div className="inline-flex items-center gap-1">
                          <span className="text-[#38BDF8]">
                            {truncateAddress(row.solana_mint, 5, 4)}
                          </span>
                          <CopyButton
                            value={row.solana_mint}
                            iconOnly
                            className="!px-1 !py-0.5"
                          />
                        </div>
                      ) : (
                        <span>Not in SOL allowlist</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 4: CoinGecko /derivatives Perp Delta-Hedge Carry & Whalley-Wilmott Band */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Perp Funding Table */}
        <div className="xl:col-span-8 tp-card overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 border-b border-[#1E293B] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
                  Perp Delta-Hedge Funding Carry · Simple APR &amp; Compounded APY
                </h2>
                <p className="text-[12px] text-[#94A3B8]">
                  Click any contract row to load it into the Whalley-Wilmott hedge band calculator ·
                  Source: CoinGecko API <code>/api/v3/derivatives</code>
                </p>
              </div>
              <span className="tp-badge bg-[#182235] text-[#CBD5E1] border border-[#2B3B54] font-mono-num">
                total={derivResp?.total_row_count ?? 0} · rwa_row_count={rwaDerivCount}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "ALL", label: `All (${derivResp?.total_row_count ?? 0})` },
                  { id: "SOL", label: "SOL" },
                  { id: "BTC", label: "BTC" },
                  { id: "ETH", label: "ETH" },
                  { id: "RWA", label: `RWA Relevant (${rwaDerivCount})` }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setDerivFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md border text-[12px] font-mono-num font-medium transition-colors ${
                    derivFilter === f.id
                      ? "bg-[#13253A] border-[#38BDF8] text-[#38BDF8]"
                      : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="tp-table-wrap tp-scroll max-h-[380px] overflow-y-auto">
            <table className="tp-table w-full text-left border-collapse">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th>Venue / Contract</th>
                  <th>Cadence</th>
                  <th>Rate / Period</th>
                  <th>Simple APR</th>
                  <th>Compounded APY</th>
                  <th>Basis %</th>
                  <th>24h Vol</th>
                </tr>
              </thead>
              <tbody className="font-mono-num">
                {filteredDerivRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center text-[#94A3B8] py-6 font-sans">
                      No perpetual derivative contracts match the selected asset filter.
                    </td>
                  </tr>
                ) : (
                  filteredDerivRows.slice(0, 100).map((row) => {
                    const key = `${row.exchange_id}:${row.symbol}`;
                    const isSel =
                      selectedPerp &&
                      `${selectedPerp.exchange_id}:${selectedPerp.symbol}` === key;
                    return (
                      <tr
                        key={`${key}-${row.price}`}
                        onClick={() => setSelectedPerpKey(key)}
                        className={`cursor-pointer ${
                          isSel ? "bg-[#13253A]/85" : ""
                        }`}
                      >
                        <td className="font-sans">
                          <div className="font-semibold text-[#F1F5F9] flex items-center gap-1.5">
                            <span>{row.symbol}</span>
                            {isRwaDerivRow(row) && (
                              <span className="px-1.5 py-0.5 rounded bg-[#2C200C] border border-[#F59E0B]/45 text-[#FBBF24] text-[12px] font-mono-num leading-none">
                                RWA
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#94A3B8] truncate max-w-[165px]">
                            {row.market}
                          </div>
                        </td>
                        <td>
                          {row.cadence_mapped && row.funding_interval_hours ? (
                            <span
                              className={`tp-badge border ${
                                row.funding_interval_hours === 1
                                  ? "bg-[#13253A] text-[#38BDF8] border-[#38BDF8]/40"
                                  : row.funding_interval_hours === 4
                                    ? "bg-[#0D2A29] text-[#2DD4BF] border-[#14B8A6]/40"
                                    : "bg-[#182235] text-[#CBD5E1] border-[#2B3B54]"
                              }`}
                            >
                              {row.funding_interval_hours}h
                            </span>
                          ) : (
                            <span className="tp-badge bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45">
                              unmapped
                            </span>
                          )}
                        </td>
                        <td className="text-[#CBD5E1]">
                          {row.funding_rate_pct !== null
                            ? `${row.funding_rate_pct >= 0 ? "+" : ""}${row.funding_rate_pct.toFixed(5)}%`
                            : "—"}
                        </td>
                        <td
                          className={`font-semibold ${
                            (row.simple_apr_pct ?? 0) >= 0 ? "text-[#2DD4BF]" : "text-[#FDA4AF]"
                          }`}
                        >
                          {formatPct(row.simple_apr_pct, 2, true)}
                        </td>
                        <td
                          className={`font-semibold ${
                            (row.compounded_apy_pct ?? 0) >= 0 ? "text-[#2DD4BF]" : "text-[#FDA4AF]"
                          }`}
                        >
                          {formatPct(row.compounded_apy_pct, 2, true)}
                        </td>
                        <td className="text-[#CBD5E1]">
                          {formatPct(row.basis_pct, 3, true)}
                        </td>
                        <td className="text-[#94A3B8]">{formatCompactUsd(row.volume_24h_usd)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-[#1E293B] bg-[#0D1320] text-[12px] text-[#94A3B8]">
            Positive funding rate ⇒ short perp hedge receives carry. Basis sign follows CoinGecko{" "}
            <code>(index − price) / price</code> convention; USDT-settled contracts include USDT/USD
            FX offset. AR(1) funding half-life requires N ≥ 30 historical funding observations
            (withheld when absent).
          </div>
        </div>

        {/* Whalley-Wilmott Optimal Delta-Rebalance Band Calculator */}
        <div className="xl:col-span-4 tp-card p-5 space-y-4">
          <div className="border-b border-[#1E293B] pb-3">
            <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
              Whalley-Wilmott Hedge Band
            </h2>
            <p className="text-[12px] text-[#94A3B8]">
              Corrected HJB asymptotics (σ² cancels identically)
            </p>
            {selectedPerp && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] font-mono-num">
                <span className="tp-badge bg-[#13253A] text-[#38BDF8] border border-[#38BDF8]/40">
                  {selectedPerp.symbol} · {selectedPerp.market}
                </span>
                <span className="text-[#CBD5E1]">{formatPrice(hedgeCalc.spot)}</span>
              </div>
            )}
          </div>

          <div className="space-y-3 text-[12px] font-mono-num">
            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="ww-cap" className="text-[#CBD5E1]">
                  LP Capital (USD)
                </label>
                <span className="text-[#F1F5F9] font-semibold">{formatUsd(wwCapitalUsd, 0)}</span>
              </div>
              <input
                id="ww-cap"
                type="range"
                min={10_000}
                max={500_000}
                step={10_000}
                value={wwCapitalUsd}
                onChange={(e) => setWwCapitalUsd(Number(e.target.value))}
                className="tp-slider"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="ww-range" className="text-[#CBD5E1]">
                  CLMM Range Half-Width
                </label>
                <span className="text-[#2DD4BF] font-semibold">±{wwRangeHalfPct}%</span>
              </div>
              <input
                id="ww-range"
                type="range"
                min={1}
                max={25}
                step={0.5}
                value={wwRangeHalfPct}
                onChange={(e) => setWwRangeHalfPct(Number(e.target.value))}
                className="tp-slider"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="ww-cost" className="text-[#CBD5E1]">
                  One-Way Perp Cost (k)
                </label>
                <span className="text-[#FBBF24] font-semibold">{wwCostBps} bps</span>
              </div>
              <input
                id="ww-cost"
                type="range"
                min={1}
                max={25}
                step={1}
                value={wwCostBps}
                onChange={(e) => setWwCostBps(Number(e.target.value))}
                className="tp-slider"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="ww-lambda" className="block text-[#94A3B8] mb-1">
                  Risk Aversion λ
                </label>
                <select
                  id="ww-lambda"
                  value={wwRiskAversion}
                  onChange={(e) => setWwRiskAversion(Number(e.target.value))}
                  className="w-full rounded border border-[#2B3B54] bg-[#0B0F17] px-2 py-1.5 text-[12px] text-[#F1F5F9]"
                >
                  <option value={0.0001}>0.0001 (Low)</option>
                  <option value={0.0005}>0.0005 (Balanced)</option>
                  <option value={0.002}>0.0020 (Tight)</option>
                  <option value={0.01}>0.0100 (Strict)</option>
                </select>
              </div>
              <div>
                <label htmlFor="ww-borrow" className="block text-[#94A3B8] mb-1">
                  Margin Cost APR
                </label>
                <input
                  id="ww-borrow"
                  type="number"
                  min={0}
                  max={25}
                  step={0.5}
                  value={wwBorrowAprPct}
                  onChange={(e) => setWwBorrowAprPct(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded border border-[#2B3B54] bg-[#0B0F17] px-2 py-1.5 text-[12px] text-[#F1F5F9]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono-num pt-1">
            <div className="tp-inset p-3 border-[#38BDF8]/35">
              <div className="text-[12px] text-[#94A3B8]">Band ±Δ (Base)</div>
              <div className="text-[16px] font-bold text-[#38BDF8] mt-0.5">
                ±{hedgeCalc.deltaHalfWidthBase.toFixed(3)}
              </div>
              <div className="text-[12px] text-[#CBD5E1]">
                {hedgeCalc.deltaBandPctOfHedge.toFixed(1)}% of Δ
              </div>
            </div>
            <div className="tp-inset p-3">
              <div className="text-[12px] text-[#94A3B8]">Band ±$ Notional</div>
              <div className="text-[16px] font-bold text-[#F1F5F9] mt-0.5">
                ±{formatUsd(hedgeCalc.notionalHalfWidthUsd, 0)}
              </div>
              <div className="text-[12px] text-[#CBD5E1]">
                |ΔP|:{" "}
                {hedgeCalc.priceMoveToRebalancePct !== null
                  ? `${hedgeCalc.priceMoveToRebalancePct.toFixed(2)}%`
                  : "—"}
              </div>
            </div>
            <div className="tp-inset p-3 col-span-2 border-[#14B8A6]/35">
              <div className="flex items-center justify-between text-[12px] text-[#94A3B8]">
                <span>Net Short-Perp Carry on LP Capital</span>
                <span>{hedgeCalc.intervalHours}h cadence</span>
              </div>
              <div
                className={`text-[18px] font-bold mt-0.5 ${
                  hedgeCalc.carryAprOnLpPct >= 0 ? "text-[#2DD4BF]" : "text-[#FDA4AF]"
                }`}
              >
                {formatPct(hedgeCalc.carryAprOnLpPct, 2, true)} APR ·{" "}
                {formatPct(hedgeCalc.carryApyOnLpPct, 2, true)} APY
              </div>
              <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                Daily: {formatSignedUsd(hedgeCalc.dailyCarryUsd, 2)} · Short{" "}
                {formatUsd(hedgeCalc.hedgeNotionalUsd, 0)} ({hedgeCalc.hedgeRatioPct.toFixed(1)}%
                of LP)
              </div>
            </div>
          </div>

          {hedgeCalc.unmapped && (
            <div className="rounded-md border border-[#F59E0B]/45 bg-[#2C200C] p-2.5 text-[12px] text-[#FBBF24] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Unmapped venue funding cadence — defaulting calculation to{" "}
                {hedgeCalc.intervalHours}h reference intervals.
              </span>
            </div>
          )}

          {hedgeCalc.workerUnmappedQuantResolved && (
            <div className="rounded-md border border-[#38BDF8]/40 bg-[#0F2438] p-2.5 text-[12px] text-[#CBD5E1] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#38BDF8]" aria-hidden="true" />
              <span>
                Unmapped in worker feed — resolved via @tickproof/quant to{" "}
                {hedgeCalc.intervalHours}h reference intervals.
              </span>
            </div>
          )}

          <div className="text-[12px] font-mono-num text-[#94A3B8]">
            H = ((3/2) · k · S · Γ² / λ)^(1/3) · No erroneous σ² term.
          </div>
        </div>
      </div>
    </div>
  );
}
