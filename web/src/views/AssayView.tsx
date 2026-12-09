import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink } from "lucide-react";
import type { GoldenReplayDump, PoolDetail } from "../api/types";
import { BasisWaterfallChart } from "../charts/BasisWaterfallChart";
import { CounterweightTvlChart } from "../charts/CounterweightTvlChart";
import { SpyxSlippageChart } from "../charts/SpyxSlippageChart";
import type { SingleTickPoolInput } from "../lib/clmmExhaustion";
import { FLAGSHIP_ADDRESSES, HEADLINE_METRICS } from "../lib/constants";
import {
  formatBps,
  formatNum,
  formatPoolLabel,
  formatStatusLabel,
  formatUsd,
  formatUsdCompact,
  statusStampClass,
} from "../lib/format";
import { emitSfx } from "../telemetry/sfx";

interface AssayViewProps {
  dump: GoldenReplayDump;
  onNavigate: (hash: string) => void;
}

type HeroTab = "tvl" | "basis" | "spyx";
type FilterKind = "all" | "xstock" | "crypto" | "quarantined";
type SortField = "trusted" | "reported" | "volume" | "fee" | "basis" | "label";

function extractSingleTickInput(pool: PoolDetail): SingleTickPoolInput {
  const rpc = pool.rpc_state!;
  return {
    label: pool.label,
    address: pool.address,
    sqrtPriceX64: rpc.sqrt_price_x64,
    activeLiquidityRaw: rpc.active_liquidity_raw,
    dec0: rpc.dec0,
    dec1: rpc.dec1,
    vault0Raw: rpc.vault0_raw ?? "0",
    vault1Raw: rpc.vault1_raw ?? "0",
    tradeFeePpm: rpc.trade_fee_ppm ?? Math.round((pool.fee_bps_gross ?? 0) * 100),
  };
}

export function AssayView({ dump, onNavigate }: AssayViewProps) {
  const [heroTab, setHeroTab] = useState<HeroTab>("tvl");
  const [filter, setFilter] = useState<FilterKind>("all");
  const [sortField, setSortField] = useState<SortField>("volume");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [previewOrderUsd, setPreviewOrderUsd] = useState<number>(70_564);

  const detailedPools = useMemo(() => {
    const list: PoolDetail[] = [];
    for (const summary of dump.overview.flagship_pools) {
      const entry = dump.pools[summary.address]?.pool;
      if (entry) list.push(entry);
    }
    return list;
  }, [dump]);

  const spoofPool = dump.pools[FLAGSHIP_ADDRESSES.moneroSpoof]?.pool;
  const spyx1 = dump.compare_spyx.pool_1bps;
  const spyx10 = dump.compare_spyx.pool_10bps;

  const spyx1Input = useMemo(() => extractSingleTickInput(spyx1), [spyx1]);
  const spyx10Input = useMemo(() => extractSingleTickInput(spyx10), [spyx10]);

  const filteredPools = useMemo(() => {
    const base = detailedPools.filter((p) => {
      if (filter === "xstock") return p.category === "xstock";
      if (filter === "crypto") return p.category === "crypto";
      if (filter === "quarantined") return p.hygiene_status === "QUARANTINED";
      return true;
    });
    const mult = sortDir === "desc" ? -1 : 1;
    return [...base].sort((a, b) => {
      switch (sortField) {
        case "label":
          return a.label.localeCompare(b.label) * -mult;
        case "reported":
          return (a.reserve_in_usd - b.reserve_in_usd) * mult;
        case "trusted":
          return (
            ((a.hygiene.trusted_tvl_usd ?? a.reserve_in_usd) -
              (b.hygiene.trusted_tvl_usd ?? b.reserve_in_usd)) *
            mult
          );
        case "volume":
          return (a.volume_24h_usd - b.volume_24h_usd) * mult;
        case "fee":
          return ((a.net_lp_fee_bps ?? 0) - (b.net_lp_fee_bps ?? 0)) * mult;
        case "basis":
          return ((a.true_ui_basis_bps ?? -9999) - (b.true_ui_basis_bps ?? -9999)) * mult;
        default:
          return 0;
      }
    });
  }, [detailedPools, filter, sortDir, sortField]);

  const toggleSort = (field: SortField) => {
    emitSfx("ui_click_soft", `sort:${field}`);
    if (sortField === field) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={13} aria-hidden="true" />;
    return sortDir === "desc" ? (
      <ArrowDown size={13} aria-hidden="true" />
    ) : (
      <ArrowUp size={13} aria-hidden="true" />
    );
  };

  const scrollToLedger = () => {
    emitSfx("ui_click_soft", "scroll:ledger");
    const el = document.getElementById("assay-ledger");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const reportedSpoof = spoofPool?.reserve_in_usd ?? HEADLINE_METRICS.spoofReportedTvlUsd;
  const trustedSpoof = spoofPool?.hygiene.trusted_tvl_usd ?? HEADLINE_METRICS.spoofTrustedTvlUsd;
  const ratioSpoof = spoofPool?.hygiene.inflation_ratio ?? HEADLINE_METRICS.spoofInflationRatio;

  return (
    <div className="tp-anim-plate">
      {/* 38 / 62 swiss_asymmetric_split hero — framed to fit 100% above the fold at 1440x900 */}
      <section className="tp-hero-split" aria-label="Liquidity assay overview">
        <div className="tp-hero-left">
          <div className="tp-hero-photo-frame">
            <img
              src="./art/hero_caliper_stone.webp"
              alt="Macro studio photograph of brushed aluminum vernier caliper beside a glass counterweight on slate stone"
              className="tp-hero-photo"
              width={1280}
              height={720}
              loading="eager"
              decoding="async"
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h1 className="tp-hero-h1">Proof before every price.</h1>
            <p className="tp-hero-tagline">
              Verify real Solana liquidity, xStock multipliers, and net LP fees before you trade.
            </p>
          </div>

          <div className="tp-hero-actions">
            <button type="button" className="tp-btn tp-btn-primary" onClick={scrollToLedger}>
              Inspect Pools
            </button>
            <a
              href="#/verify"
              className="tp-btn"
              onClick={(e) => {
                e.preventDefault();
                onNavigate("#/verify");
              }}
            >
              Open Blink
            </a>
          </div>

          <div className="tp-hero-facts" aria-label="Verified empirical findings">
            <div className="tp-hero-fact-row">
              <span className="tp-hero-fact-label">NVDAx basis flip</span>
              <span className="tp-hero-fact-val tp-num tp-text-cobalt">+20.30 to -7.88 bps</span>
            </div>
            <div className="tp-hero-fact-row">
              <span className="tp-hero-fact-label">SPYx crossover</span>
              <span className="tp-hero-fact-val tp-num">$70,564 at 69.53 bps</span>
            </div>
            <div className="tp-hero-fact-row">
              <span className="tp-hero-fact-label">Orca SOL/USDC</span>
              <span className="tp-hero-fact-val tp-num">3.48 bps net LP</span>
            </div>
          </div>
        </div>

        <div className="tp-hero-right">
          <div className="tp-assay-sheet">
            <div className="tp-sheet-head">
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span className="tp-kpi-label">Headline Counterweight Readout — MONERO/SOL</span>
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="tp-kpi-value tp-text-vermilion">
                    {formatUsd(reportedSpoof, 2)}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--tp-ink-muted)" }}>reported vs</span>
                  <span className="tp-kpi-value">{formatUsd(trustedSpoof, 2)}</span>
                  <span style={{ fontSize: 13, color: "var(--tp-ink-muted)" }}>
                    trusted (2× anchor)
                  </span>
                </div>
                <span className="tp-num" style={{ fontSize: 12, color: "var(--tp-ink-muted)" }}>
                  $217.31 single-side SOL reserve (3.991070538 SOL × $54.45) → $434.63 (2× symmetric two-sided anchor estimate)
                </span>
              </div>

              <div className="tp-sheet-status">
                <span className="tp-stamp tp-stamp-quarantined">Quarantined — Mainnet</span>
                <span className="tp-num" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--tp-vermilion)" }}>
                  {Math.round(ratioSpoof).toLocaleString("en-US")}x inflated
                </span>
              </div>
            </div>

            <div className="tp-sheet-body">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div className="tp-seg tp-seg-lg" role="tablist" aria-label="Hero assay view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={heroTab === "tvl"}
                    className={`tp-seg-btn${heroTab === "tvl" ? " is-active" : ""}`}
                    onClick={() => {
                      setHeroTab("tvl");
                      emitSfx("lens_iris_detent", "hero:tvl");
                    }}
                  >
                    TVL Assay
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={heroTab === "basis"}
                    className={`tp-seg-btn${heroTab === "basis" ? " is-active" : ""}`}
                    onClick={() => {
                      setHeroTab("basis");
                      emitSfx("lens_iris_detent", "hero:basis");
                    }}
                  >
                    xStock Basis Flip
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={heroTab === "spyx"}
                    className={`tp-seg-btn${heroTab === "spyx" ? " is-active" : ""}`}
                    onClick={() => {
                      setHeroTab("spyx");
                      emitSfx("lens_iris_detent", "hero:spyx");
                    }}
                  >
                    SPYx Curve
                  </button>
                </div>

                <a
                  href={
                    heroTab === "tvl"
                      ? `#/pool/${FLAGSHIP_ADDRESSES.moneroSpoof}`
                      : heroTab === "basis"
                        ? "#/xstocks"
                        : "#/compare"
                  }
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(
                      heroTab === "tvl"
                        ? `#/pool/${FLAGSHIP_ADDRESSES.moneroSpoof}`
                        : heroTab === "basis"
                          ? "#/xstocks"
                          : "#/compare"
                    );
                  }}
                >
                  {heroTab === "tvl"
                    ? "Open spoof dossier"
                    : heroTab === "basis"
                      ? "Open xStocks desk"
                      : "Open SPYx duel"}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>

              {heroTab === "tvl" && (
                <CounterweightTvlChart
                  pools={detailedPools}
                  compact
                  onSelectPool={(addr) => onNavigate(`#/pool/${addr}`)}
                />
              )}
              {heroTab === "basis" && (
                <BasisWaterfallChart
                  pools={detailedPools}
                  displayMode="both"
                  compact
                  onSelectPool={(addr) => onNavigate(`#/pool/${addr}`)}
                />
              )}
              {heroTab === "spyx" && (
                <SpyxSlippageChart
                  pool1Input={spyx1Input}
                  pool10Input={spyx10Input}
                  side="buy"
                  orderUsd={previewOrderUsd}
                  compact
                  onOrderUsdChange={setPreviewOrderUsd}
                />
              )}
            </div>

            <div className="tp-sheet-foot">
              <span className="tp-num">254/254 verified tests (210 core + 44 web)</span>
              <span className="tp-num">107/107 exact 50-digit parity</span>
              <span>0 browser API keys</span>
              <span>Powered by CoinGecko API</span>
            </div>
          </div>
        </div>
      </section>

      {/* Below-fold ruled 9-pool Assay Ledger */}
      <section id="assay-ledger" className="tp-band" aria-label="Nine-pool flagship assay ledger">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">Mainnet Binary RPC &amp; Market Assay</div>
            <h2 className="tp-section-h2">Flagship Solana Pool Ledger (9 Pools)</h2>
          </div>

          <div className="tp-seg tp-seg-lg" role="group" aria-label="Filter pools by category">
            {(
              [
                ["all", "All (9)"],
                ["xstock", "xStocks (6)"],
                ["crypto", "Crypto (2)"],
                ["quarantined", "Quarantined (1)"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`tp-seg-btn${filter === key ? " is-active" : ""}`}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  emitSfx("lens_iris_detent", `filter:${key}`);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="tp-table-wrap">
          <table className="tp-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="tp-sort-btn" onClick={() => toggleSort("label")}>
                    Pool {renderSortIcon("label")}
                  </button>
                </th>
                <th>Protocol</th>
                <th className="is-right">Raw / UI Price</th>
                <th className="is-right">
                  <button type="button" className="tp-sort-btn" onClick={() => toggleSort("basis")}>
                    Basis (bps) {renderSortIcon("basis")}
                  </button>
                </th>
                <th className="is-right">
                  <button
                    type="button"
                    className="tp-sort-btn"
                    onClick={() => toggleSort("reported")}
                  >
                    Reported TVL {renderSortIcon("reported")}
                  </button>
                </th>
                <th className="is-right">
                  <button
                    type="button"
                    className="tp-sort-btn"
                    onClick={() => toggleSort("trusted")}
                  >
                    Trusted TVL {renderSortIcon("trusted")}
                  </button>
                </th>
                <th className="is-right">
                  <button
                    type="button"
                    className="tp-sort-btn"
                    onClick={() => toggleSort("volume")}
                  >
                    24h Vol {renderSortIcon("volume")}
                  </button>
                </th>
                <th className="is-right">
                  <button type="button" className="tp-sort-btn" onClick={() => toggleSort("fee")}>
                    Net LP Fee {renderSortIcon("fee")}
                  </button>
                </th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredPools.map((pool) => {
                const isQuarantined = pool.hygiene_status === "QUARANTINED";
                const hasMultiplier =
                  pool.scaled_ui_multiplier !== null && Math.abs(pool.scaled_ui_multiplier - 1) > 1e-6;
                const isFlip =
                  pool.raw_basis_bps !== null &&
                  pool.true_ui_basis_bps !== null &&
                  pool.raw_basis_bps > 0 &&
                  pool.true_ui_basis_bps < 0;

                return (
                  <tr
                    key={pool.address}
                    className={`is-clickable${isQuarantined ? " is-quarantined" : ""}`}
                    onClick={() => onNavigate(`#/pool/${pool.address}`)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onNavigate(`#/pool/${pool.address}`);
                      }
                    }}
                  >
                    <td>
                      <div style={{ fontWeight: 700 }}>{formatPoolLabel(pool.label)}</div>
                      <div className="tp-mono tp-text-muted" style={{ fontSize: 12 }}>
                        {pool.address.slice(0, 6)}...{pool.address.slice(-4)}
                      </div>
                    </td>
                    <td>
                      <div>{pool.dex_name}</div>
                      <div className="tp-text-muted tp-num" style={{ fontSize: 12 }}>
                        {pool.rpc_state?.account_bytes.toLocaleString("en-US") ?? "—"} B
                      </div>
                    </td>
                    <td className="is-right tp-num">
                      <div style={{ fontWeight: 600 }}>{formatUsd(pool.price_usd)}</div>
                      <div className="tp-text-muted" style={{ fontSize: 12 }}>
                        {hasMultiplier
                          ? `UI ${formatUsd(pool.ui_adjusted_price_usd)}`
                          : "m = 1.000"}
                      </div>
                    </td>
                    <td className="is-right tp-num">
                      {pool.true_ui_basis_bps !== null ? (
                        <>
                          <div
                            style={{ fontWeight: 700 }}
                            className={isFlip ? "tp-text-cobalt" : undefined}
                          >
                            {formatBps(pool.true_ui_basis_bps, 2, true)}
                          </div>
                          {hasMultiplier && (
                            <div className="tp-text-vermilion" style={{ fontSize: 12 }}>
                              raw {formatBps(pool.raw_basis_bps, 2, true)}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="tp-text-muted">No spot ref</span>
                      )}
                    </td>
                    <td className={`is-right tp-num${isQuarantined ? " tp-text-vermilion" : ""}`}>
                      <span style={{ fontWeight: isQuarantined ? 700 : 500 }}>
                        {formatUsdCompact(pool.reserve_in_usd)}
                      </span>
                    </td>
                    <td className="is-right tp-num">
                      <span style={{ fontWeight: 700 }}>
                        {isQuarantined
                          ? formatUsd(pool.hygiene.trusted_tvl_usd)
                          : formatUsdCompact(pool.hygiene.trusted_tvl_usd ?? pool.reserve_in_usd)}
                      </span>
                      {isQuarantined && (
                        <div className="tp-text-muted" style={{ fontSize: 12 }}>
                          2× $217.31 SOL
                        </div>
                      )}
                    </td>
                    <td className="is-right tp-num">{formatUsdCompact(pool.volume_24h_usd)}</td>
                    <td className="is-right tp-num">
                      <div style={{ fontWeight: 600 }}>{formatNum(pool.net_lp_fee_bps, 2)} bps</div>
                      <div className="tp-text-muted" style={{ fontSize: 12 }}>
                        gross {formatNum(pool.fee_bps_gross, 2)}
                      </div>
                    </td>
                    <td>
                      <span className={statusStampClass(pool.hygiene_status)}>
                        {formatStatusLabel(pool.hygiene_status)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div
          className="tp-grid-3"
          style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--tp-rule)" }}
        >
          <div>
            <div className="tp-kicker">Token-2022 Rebase Accounting</div>
            <p style={{ fontSize: 14, color: "var(--tp-ink)" }}>
              SPYx carries a <strong className="tp-num">1.007474x</strong> scaled-UI multiplier (
              <strong className="tp-num">+74.74 bps</strong> phantom premium). Adjusting NVDAx flips
              its basis sign from <strong className="tp-num">+20.30 bps</strong> to{" "}
              <strong className="tp-num">-7.88 bps</strong>.
            </p>
          </div>
          <div>
            <div className="tp-kicker">SPYx Fee-Tier Microstructure</div>
            <p style={{ fontSize: 14, color: "var(--tp-ink)" }}>
              The <strong className="tp-num">1 bps</strong> pool processes{" "}
              <strong className="tp-num">4.98x</strong> more daily volume on{" "}
              <strong className="tp-num">8.14x</strong> thinner TVL than the{" "}
              <strong className="tp-num">10 bps</strong> tier, crossing over at{" "}
              <strong className="tp-num">$70,564.03</strong>.
            </p>
          </div>
          <div>
            <div className="tp-kicker">Anchor-Reserve Quarantine</div>
            <p style={{ fontSize: 14, color: "var(--tp-ink)" }}>
              MONERO/SOL holds only <strong className="tp-num">$217.31</strong> single-side SOL
              reserve (<strong className="tp-num">3.991070538 SOL × $54.45</strong>) →{" "}
              <strong className="tp-num">$434.63</strong> (2× symmetric two-sided anchor estimate)
              while advertising <strong className="tp-num">$1.78B</strong> across 8 daily traders.
              Swaps fail closed with HTTP 400 <span className="tp-mono">HYGIENE_VETO</span>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
