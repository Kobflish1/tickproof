import { useMemo, useState } from "react";
import {
  getNyseSessionStatus,
  nyseWeekendGapRisk,
  vaultUsdInvarianceCheck,
} from "@tickproof/quant";
import { normalizeCandlesAscending } from "../api/normalizers";
import type {
  DataTierMode,
  GoldenReplayDump,
  GoldenSnapshotFixture,
  PoolDetail,
} from "../api/types";
import { BasisWaterfallChart } from "../charts/BasisWaterfallChart";
import { RwaDispersionChart } from "../charts/RwaDispersionChart";
import { Token2022AnatomySvg } from "../charts/Token2022AnatomySvg";
import { OpticalSelect } from "../components/OpticalSelect";
import { VernierSlider } from "../components/VernierSlider";
import { FLAGSHIP_ADDRESSES, FROZEN_CORE_LOCK } from "../lib/constants";
import {
  formatBps,
  formatNum,
  formatNyseNextOpen,
  formatPct,
  formatShortAddr,
  formatUsd,
  formatUsdCompact,
} from "../lib/format";
import {
  attributeRwaRows,
  buildCrossVenueSpreadMatrix,
  countOtherIssuers,
} from "../lib/rwaSpread";
import { emitSfx } from "../telemetry/sfx";

interface XStocksViewProps {
  dump: GoldenReplayDump;
  fixture: GoldenSnapshotFixture | null;
  mode: DataTierMode;
  onNavigate: (hash: string) => void;
}

const GAP_POOL_OPTIONS = [
  { value: FLAGSHIP_ADDRESSES.spyx10bps, label: "SPYx/USDC (S&P 500)", sublabel: "180d daily" },
  { value: FLAGSHIP_ADDRESSES.nvdax10bps, label: "NVDAx/USDC (NVIDIA)", sublabel: "180d daily" },
  { value: FLAGSHIP_ADDRESSES.tslax10bps, label: "TSLAx/USDC (Tesla)", sublabel: "180d daily" },
  { value: FLAGSHIP_ADDRESSES.crclx10bps, label: "CRCLx/USDC (Circle)", sublabel: "180d daily" },
] as const;

export function XStocksView({ dump, fixture, mode, onNavigate }: XStocksViewProps) {
  const [basisMode, setBasisMode] = useState<"both" | "raw" | "ui">("both");
  const [issuerTab, setIssuerTab] = useState<"xstocks" | "bstocks" | "other">("xstocks");
  const [invPoolAddr, setInvPoolAddr] = useState<string>(FLAGSHIP_ADDRESSES.spyx10bps);
  const [invTokens, setInvTokens] = useState<number>(1_000);
  const [gapPoolAddr, setGapPoolAddr] = useState<string>(FLAGSHIP_ADDRESSES.spyx10bps);

  const detailedPools = useMemo(() => {
    const out: PoolDetail[] = [];
    for (const s of dump.overview.flagship_pools) {
      const p = dump.pools[s.address]?.pool;
      if (p) out.push(p);
    }
    return out;
  }, [dump]);

  // Pin NYSE session strictly to snapshot timestamp in replay/offline mode for determinism
  const nyseStatus = useMemo(() => {
    const refDate =
      mode === "LIVE" ? new Date() : new Date(FROZEN_CORE_LOCK.capturedAtUtc);
    return getNyseSessionStatus(refDate);
  }, [mode]);

  const nextOpenFormatted = useMemo(
    () => formatNyseNextOpen(nyseStatus.nextOpenUtc),
    [nyseStatus.nextOpenUtc]
  );

  const invPool = dump.pools[invPoolAddr]?.pool ?? dump.pools[FLAGSHIP_ADDRESSES.spyx10bps]!.pool;
  const invCheck = useMemo(() => {
    const dec = invPool.rpc_state?.dec0 ?? 8;
    const rawAtomic = BigInt(Math.max(1, Math.round(invTokens))) * 10n ** BigInt(dec);
    const mult = invPool.scaled_ui_multiplier ?? 1;
    return vaultUsdInvarianceCheck(rawAtomic, dec, invPool.price_usd, mult);
  }, [invPool, invTokens]);

  const gapRisk = useMemo(() => {
    const raw = fixture?.ohlcv_day?.[gapPoolAddr];
    if (!raw || raw.length < 10) return null;
    const sorted = normalizeCandlesAscending(raw);
    return nyseWeekendGapRisk(sorted);
  }, [fixture, gapPoolAddr]);

  const attributedX = useMemo(
    () => attributeRwaRows(dump.rwa_markets.xstocks),
    [dump.rwa_markets.xstocks]
  );
  const attributedB = useMemo(
    () => attributeRwaRows(dump.rwa_markets.bstocks_evm_refs),
    [dump.rwa_markets.bstocks_evm_refs]
  );
  const attributedOther = useMemo(
    () => attributeRwaRows(dump.rwa_markets.other_tokenized_stock_refs),
    [dump.rwa_markets.other_tokenized_stock_refs]
  );

  const otherCounts = useMemo(
    () => countOtherIssuers(dump.rwa_markets.other_tokenized_stock_refs),
    [dump.rwa_markets.other_tokenized_stock_refs]
  );

  const spreadRows = useMemo(
    () =>
      buildCrossVenueSpreadMatrix(
        dump.rwa_markets.xstocks,
        dump.rwa_markets.bstocks_evm_refs,
        dump.rwa_markets.other_tokenized_stock_refs
      ),
    [dump.rwa_markets]
  );

  const activeIssuerRows =
    issuerTab === "xstocks"
      ? attributedX
      : issuerTab === "bstocks"
        ? attributedB
        : attributedOther;

  return (
    <div className="tp-anim-plate">
      <section className="tp-page-banner">
        <div>
          <div className="tp-kicker">Token-2022 Scaled-UI &amp; Cross-Venue RWA Desk</div>
          <h1 className="tp-page-h1">Solana xStocks &amp; Weekend Gap Risk</h1>
          <p style={{ fontSize: 15, color: "var(--tp-ink-muted)", marginTop: 6, maxWidth: "68ch" }}>
            Corporate-action multipliers inflate naive raw DEX pool quotes. Dividing raw pool price
            by the on-chain scaled-UI multiplier strips <strong className="tp-num">+74.74 bps</strong>{" "}
            from SPYx, <strong className="tp-num">+34.56 bps</strong> from QQQx, and flips NVDAx from{" "}
            <strong className="tp-num">+20.30 bps</strong> to{" "}
            <strong className="tp-num">-7.88 bps</strong>.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="tp-stamp tp-stamp-rwa">
            {attributedX.length} xStocks / {attributedB.length} bStocks / {attributedOther.length}{" "}
            Other
          </span>
        </div>
      </section>

      {/* 30 / 70 editorial_broadsheet_rail */}
      <section className="tp-split-30-70" aria-label="NYSE status rail and xStocks analysis">
        <aside className="tp-broadsheet-rail" aria-label="Session status and mint anatomy">
          <div className="tp-rail-sticky">
            <div className="tp-surface-plate" style={{ padding: "12px 15px" }}>
              <div className="tp-kicker">NYSE Primary Session</div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginTop: 4,
                  marginBottom: 8,
                }}
              >
                <span className="tp-section-h3">
                  {nyseStatus.status === "OPEN" ? "Regular Trading" : "Market Closed"}
                </span>
                <span
                  data-session-status={nyseStatus.status}
                  className={`tp-stamp ${
                    nyseStatus.status === "OPEN" ? "tp-stamp-verified" : "tp-stamp-rwa"
                  }`}
                >
                  {nyseStatus.status === "WEEKEND_CLOSED"
                    ? "Weekend Closed"
                    : nyseStatus.status === "PRE_MARKET"
                      ? "Pre-Market"
                      : nyseStatus.status === "AFTER_HOURS"
                        ? "After Hours"
                        : "Open"}
                </span>
              </div>
              <div className="tp-kv-list">
                <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                  <span className="tp-kv-key">Closure Window</span>
                  <span className="tp-kv-val tp-num">{nyseStatus.closureHours} hours</span>
                </div>
                <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                  <span className="tp-kv-key">ET Reference</span>
                  <span className="tp-kv-val tp-num">
                    {dump.rwa_markets.nyse_session.et_time_label ?? nyseStatus.etLocalIso.slice(0, 16)}
                  </span>
                </div>
                <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                  <span className="tp-kv-key">Next Regular Open</span>
                  <span className="tp-kv-val tp-num" style={{ lineHeight: 1.3 }}>
                    <span>{nextOpenFormatted.etLabel}</span>
                    {nextOpenFormatted.utcLabel && (
                      <span
                        style={{
                          display: "block",
                          fontSize: 12,
                          fontWeight: 500,
                          color: "var(--tp-ink-muted)",
                        }}
                      >
                        {nextOpenFormatted.utcLabel}
                      </span>
                    )}
                  </span>
                </div>
                <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                  <span className="tp-kv-key">Clock Source</span>
                  <span className="tp-kv-val">
                    {mode === "LIVE" ? "Live UTC clock" : "Snapshot pinned"}
                  </span>
                </div>
              </div>
            </div>

            <Token2022AnatomySvg />

            <div className="tp-surface-plate">
              <div className="tp-kicker">Verified Other-Issuer Split (8 Refs)</div>
              <div className="tp-kv-list" style={{ marginTop: 6 }}>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Ondo Tokenized Stocks</span>
                  <span className="tp-kv-val tp-num">{otherCounts.ondo} assets</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Reality Protocol (rSPCx)</span>
                  <span className="tp-kv-val tp-num">{otherCounts.realityProtocol} asset</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Securitize (secz)</span>
                  <span className="tp-kv-val tp-num">{otherCounts.securitize} asset</span>
                </div>
              </div>
              <p style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 8 }}>
                <span className="tp-mono">spacex-reality-protocol</span> (rSPCx, $130.74) is
                attributed strictly to Reality Protocol, separate from Ondo references.
              </p>
            </div>
          </div>
        </aside>

        <div className="tp-broadsheet-main">
          {/* Basis Waterfall */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 12 }}>
              <div>
                <div className="tp-kicker">Multiplier Phantom Premium Removal</div>
                <h2 className="tp-section-h2">Raw DEX vs Scaled-UI Basis Waterfall</h2>
              </div>
              <div className="tp-seg tp-seg-lg" role="group" aria-label="Basis display mode">
                {(
                  [
                    ["both", "Both"],
                    ["raw", "Raw DEX"],
                    ["ui", "Scaled-UI"],
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    className={`tp-seg-btn${basisMode === key ? " is-active" : ""}`}
                    aria-pressed={basisMode === key}
                    onClick={() => {
                      setBasisMode(key);
                      emitSfx("lens_iris_detent", `basis_mode:${key}`);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <BasisWaterfallChart
              pools={detailedPools}
              displayMode={basisMode}
              onSelectPool={(addr) => onNavigate(`#/pool/${addr}`)}
            />
            <p style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 6 }}>
              Multiplicative scaling:{" "}
              <span className="tp-mono">
                (P<sub>raw</sub> / m − P<sub>ref</sub>) / P<sub>ref</sub>
              </span>{" "}
              — e.g. SPYx 10 bps (<span className="tp-num">m = 1.007474</span>) shifts{" "}
              <span className="tp-num">+120.30 → +45.22 bps</span> (not naive additive subtraction).
            </p>
          </div>

          {/* Double-Count Invariance Calculator */}
          <div className="tp-surface-plate">
            <div className="tp-band-head" style={{ marginBottom: 14 }}>
              <div>
                <div className="tp-kicker">Vault Valuation Invariance Check</div>
                <h2 className="tp-section-h2">Double-Count Bug Calculator</h2>
              </div>
              <OpticalSelect
                id="inv-pool-select"
                value={invPoolAddr}
                ariaLabel="Choose xStock pool"
                options={[
                  { value: FLAGSHIP_ADDRESSES.spyx10bps, label: "SPYx (m = 1.007474x)" },
                  { value: FLAGSHIP_ADDRESSES.qqqx10bps, label: "QQQx (m = 1.003456x)" },
                  { value: FLAGSHIP_ADDRESSES.nvdax10bps, label: "NVDAx (m = 1.002820x)" },
                ]}
                onChange={setInvPoolAddr}
              />
            </div>

            <VernierSlider
              id="inv-raw-tokens"
              label={`Raw Vault Balance (${invPool.base_token.symbol} atomic-decoded)`}
              min={10}
              max={10_000}
              scale="log"
              value={invTokens}
              onChange={setInvTokens}
              formatValue={(v) => `${Math.round(v).toLocaleString("en-US")} raw tokens`}
              scaleLabels={["10", "10,000", "300"]}
            />

            <div className="tp-grid-3" style={{ marginTop: 16 }}>
              <div className="tp-plot-well">
                <div className="tp-kpi-label">True Value (raw * P_raw)</div>
                <div className="tp-kpi-value tp-num" style={{ fontSize: 20, marginTop: 4 }}>
                  {formatUsd(invCheck.usdFromRaw.toNumber())}
                </div>
                <div className="tp-kpi-sub tp-num">
                  Exact invariance diff: {formatUsd(invCheck.invariantDiffExact.toNumber(), 6)}
                </div>
              </div>
              <div className="tp-plot-well">
                <div className="tp-kpi-label">Scaled UI Amount</div>
                <div className="tp-kpi-value tp-num tp-text-cobalt" style={{ fontSize: 20, marginTop: 4 }}>
                  {formatNum(invCheck.uiHumanExact.toNumber(), 4)}
                </div>
                <div className="tp-kpi-sub tp-num">
                  P_ui = {formatUsd(invCheck.uiPrice.toNumber())}
                </div>
              </div>
              <div
                className="tp-plot-well"
                style={{
                  backgroundColor: "var(--tp-vermilion-tint)",
                  borderColor: "var(--tp-vermilion)",
                }}
              >
                <div className="tp-kpi-label tp-text-vermilion">Erroneous Double-Count Error</div>
                <div
                  className="tp-kpi-value tp-num tp-text-vermilion"
                  style={{ fontSize: 20, marginTop: 4 }}
                >
                  +{formatUsd(invCheck.doubleCountErrUsd.toNumber())}
                </div>
                <div className="tp-kpi-sub tp-text-vermilion">
                  If uiAmount is multiplied by raw pool price
                </div>
              </div>
            </div>
          </div>

          {/* 180d NYSE Weekend Gap Risk */}
          <div className="tp-surface-plate">
            <div className="tp-band-head" style={{ marginBottom: 14 }}>
              <div>
                <div className="tp-kicker">180-Day Daily Candle Tail Risk (65.5h Closure)</div>
                <h2 className="tp-section-h2">NYSE Weekend Gap VaR / CVaR</h2>
              </div>
              <OpticalSelect
                id="gap-pool-select"
                value={gapPoolAddr}
                ariaLabel="Choose daily gap-risk pool"
                options={GAP_POOL_OPTIONS}
                onChange={setGapPoolAddr}
              />
            </div>

            {gapRisk ? (
              <div className="tp-grid-4">
                <div className="tp-plot-well">
                  <div className="tp-kpi-label">Parametric VaR 95%</div>
                  <div className="tp-kpi-value tp-num" style={{ fontSize: 20, marginTop: 4 }}>
                    {formatPct(gapRisk.parametricVar95Pct?.toNumber(), 2)}
                  </div>
                  <div className="tp-kpi-sub tp-num">
                    CVaR95: {formatPct(gapRisk.parametricCvar95Pct?.toNumber(), 2)}
                  </div>
                </div>
                <div className="tp-plot-well">
                  <div className="tp-kpi-label">Parametric VaR 99%</div>
                  <div className="tp-kpi-value tp-num tp-text-vermilion" style={{ fontSize: 20, marginTop: 4 }}>
                    {formatPct(gapRisk.parametricVar99Pct?.toNumber(), 2)}
                  </div>
                  <div className="tp-kpi-sub tp-num">
                    CVaR99: {formatPct(gapRisk.parametricCvar99Pct?.toNumber(), 2)}
                  </div>
                </div>
                <div className="tp-plot-well">
                  <div className="tp-kpi-label">Empirical |Gap| VaR 95%</div>
                  <div className="tp-kpi-value tp-num" style={{ fontSize: 20, marginTop: 4 }}>
                    {formatPct(gapRisk.empiricalAbsVar95Pct?.toNumber(), 2)}
                  </div>
                  <div className="tp-kpi-sub tp-num">
                    CVaR95: {formatPct(gapRisk.empiricalAbsCvar95Pct?.toNumber(), 2)}
                  </div>
                </div>
                <div className="tp-plot-well">
                  <div className="tp-kpi-label">Empirical |Gap| VaR 99%</div>
                  <div className="tp-kpi-value tp-num tp-text-vermilion" style={{ fontSize: 20, marginTop: 4 }}>
                    {formatPct(gapRisk.empiricalAbsVar99Pct?.toNumber(), 2)}
                  </div>
                  <div className="tp-kpi-sub tp-num">
                    n = {gapRisk.sampleSizeWeekends} weekends, sqrt(65.5/24) ={" "}
                    {gapRisk.scalingFactorSqrt.toFixed(3)}
                  </div>
                </div>
              </div>
            ) : (
              <p style={{ fontSize: 13.5, color: "var(--tp-ink-muted)" }}>
                Loading 180-day daily snapshot candles for parametric and empirical weekend gap
                estimation...
              </p>
            )}
          </div>

          {/* Cross-venue dispersion chart */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 12 }}>
              <div>
                <div className="tp-kicker">Multi-Issuer Price Convergence</div>
                <h2 className="tp-section-h2">Cross-Venue Tokenized Stock Dispersion</h2>
              </div>
            </div>
            <RwaDispersionChart rows={spreadRows} />
          </div>

          {/* 3-Tier Tabbed Issuer Matrix */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 12 }}>
              <div>
                <div className="tp-kicker">Complete 40-Asset CoinGecko RWA Catalog</div>
                <h2 className="tp-section-h2">3-Tier Issuer Attribution Matrix</h2>
              </div>
              <div className="tp-seg tp-seg-lg" role="tablist" aria-label="RWA asset tier">
                <button
                  type="button"
                  role="tab"
                  aria-selected={issuerTab === "xstocks"}
                  className={`tp-seg-btn${issuerTab === "xstocks" ? " is-active" : ""}`}
                  onClick={() => {
                    setIssuerTab("xstocks");
                    emitSfx("lens_iris_detent", "rwa_tab:xstocks");
                  }}
                >
                  Solana xStocks ({attributedX.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={issuerTab === "bstocks"}
                  className={`tp-seg-btn${issuerTab === "bstocks" ? " is-active" : ""}`}
                  onClick={() => {
                    setIssuerTab("bstocks");
                    emitSfx("lens_iris_detent", "rwa_tab:bstocks");
                  }}
                >
                  EVM bStocks ({attributedB.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={issuerTab === "other"}
                  className={`tp-seg-btn${issuerTab === "other" ? " is-active" : ""}`}
                  onClick={() => {
                    setIssuerTab("other");
                    emitSfx("lens_iris_detent", "rwa_tab:other");
                  }}
                >
                  Other Tokenized ({attributedOther.length})
                </button>
              </div>
            </div>

            <div className="tp-table-wrap tp-table-scroll-y">
              <table className="tp-table">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Asset</th>
                    <th>Issuer</th>
                    <th className="is-right">Spot Price</th>
                    <th className="is-right">24h Change</th>
                    <th className="is-right">24h Volume</th>
                    <th>Mint / Chain</th>
                  </tr>
                </thead>
                <tbody>
                  {activeIssuerRows.map((row) => {
                    const spread = spreadRows.find((s) => s.ticker === row.underlyingTicker);
                    return (
                      <tr key={row.id}>
                        <td style={{ fontWeight: 700 }}>{row.symbol.toUpperCase()}</td>
                        <td>
                          <div>{row.name}</div>
                          {spread && (
                            <div style={{ fontSize: 12, color: "var(--tp-ink-muted)" }} className="tp-num">
                              Cross-venue spread {formatBps(spread.spreadBps, 1)}
                            </div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`tp-stamp ${
                              row.issuer === "Reality Protocol"
                                ? "tp-stamp-cobalt"
                                : row.issuer === "Securitize"
                                  ? "tp-stamp-verified"
                                  : "tp-stamp-rwa"
                            }`}
                          >
                            {row.issuer}
                          </span>
                        </td>
                        <td className="is-right tp-num" style={{ fontWeight: 600 }}>
                          {formatUsd(row.current_price)}
                        </td>
                        <td
                          className={`is-right tp-num ${
                            (row.price_change_percentage_24h ?? 0) < 0
                              ? "tp-text-vermilion"
                              : "tp-text-pine"
                          }`}
                        >
                          {formatPct(row.price_change_percentage_24h, 2, true)}
                        </td>
                        <td className="is-right tp-num">{formatUsdCompact(row.total_volume)}</td>
                        <td className="tp-mono">
                          {row.solana_mint ? formatShortAddr(row.solana_mint, 5, 4) : row.chain_label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
