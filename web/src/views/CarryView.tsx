import { useMemo, useState } from "react";
import {
  clmmDeltaGamma,
  clmmLiquidityFromUsd,
  deltaHedgeCarrySummary,
  whalleyWilmottBand,
} from "@tickproof/quant";
import {
  DERIVATIVES_EXCHANGE_ALIASES,
  filterDerivativesClientSide,
  normalizeExchangeId,
} from "../api/normalizers";
import type { GoldenReplayDump } from "../api/types";
import { FundingCarryChart } from "../charts/FundingCarryChart";
import { OpticalSelect } from "../components/OpticalSelect";
import { VernierSlider } from "../components/VernierSlider";
import { formatNum, formatPct, formatUsd, formatUsdCompact } from "../lib/format";
import { emitSfx } from "../telemetry/sfx";

interface CarryViewProps {
  dump: GoldenReplayDump;
}

const ASSET_FILTERS = ["ALL", "SOL", "BTC", "ETH", "RWA"] as const;

export function CarryView({ dump }: CarryViewProps) {
  const [asset, setAsset] = useState<(typeof ASSET_FILTERS)[number]>("ALL");
  const [exchange, setExchange] = useState<string>("all");

  // Interactive delta-hedge & Whalley-Wilmott rebalance band sliders
  const [lpCapitalUsd, setLpCapitalUsd] = useState<number>(50_000);
  const [hedgeRatioPct, setHedgeRatioPct] = useState<number>(100);
  const [fundingRatePct, setFundingRatePct] = useState<number>(0.008);
  const [intervalHours, setIntervalHours] = useState<number>(8);
  const [rangeHalfPct, setRangeHalfPct] = useState<number>(12);
  const [feeBps, setFeeBps] = useState<number>(5);
  const [riskAversionExp, setRiskAversionExp] = useState<number>(-4); // 10^-4 1/USD

  const solSpot = useMemo(() => {
    const raw = dump.overview.spot_prices.solana;
    if (typeof raw === "number") return raw;
    if (raw && typeof raw.usd === "number") return raw.usd;
    return 54.45;
  }, [dump.overview.spot_prices]);

  const exchangeOptions = useMemo(() => {
    const opts = [{ value: "all", label: "All Exchanges (15 catalog)", sublabel: "59 rows" }];
    for (const ex of dump.derivatives.exchanges) {
      const aliasTarget = DERIVATIVES_EXCHANGE_ALIASES[ex.id.toLowerCase()];
      const count = dump.derivatives.rows.filter(
        (r) => normalizeExchangeId(r.exchange_id) === normalizeExchangeId(ex.id)
      ).length;
      opts.push({
        value: ex.id,
        label: ex.name,
        sublabel: aliasTarget ? `${count} rows -> ${aliasTarget}` : `${count} rows`,
      });
    }
    return opts;
  }, [dump.derivatives.exchanges, dump.derivatives.rows]);

  const filteredRows = useMemo(
    () =>
      filterDerivativesClientSide(dump.derivatives.rows, {
        asset,
        exchange,
      }).sort((a, b) => (b.open_interest_usd ?? 0) - (a.open_interest_usd ?? 0)),
    [asset, dump.derivatives.rows, exchange]
  );

  const mappedCount = useMemo(
    () => filteredRows.filter((r) => r.cadence_mapped).length,
    [filteredRows]
  );

  const hedgeCalc = useMemo(() => {
    const s0 = Math.sqrt(solSpot);
    const sa = Math.sqrt(solSpot * (1 - rangeHalfPct / 100));
    const sb = Math.sqrt(solSpot * (1 + rangeHalfPct / 100));
    const liq = clmmLiquidityFromUsd(lpCapitalUsd, s0, sa, sb);
    const dg = clmmDeltaGamma(liq, s0, sa, sb);
    const hedgedDeltaBase = dg.delta.mul(hedgeRatioPct / 100);

    const carry = deltaHedgeCarrySummary({
      lpDeltaBase: hedgedDeltaBase,
      spotUsd: solSpot,
      lpCapitalUsd,
      fundingRatePct,
      intervalHours,
      shortPerp: true,
      borrowOrMarginCostAprPct: 0,
    });

    const lambda = Math.pow(10, riskAversionExp);
    const ww = whalleyWilmottBand({
      costRate: feeBps / 10_000,
      gamma: dg.gamma,
      riskAversion: lambda,
      spotPrice: solSpot,
    });

    return { dg, carry, ww, lambda };
  }, [feeBps, fundingRatePct, hedgeRatioPct, intervalHours, lpCapitalUsd, rangeHalfPct, riskAversionExp, solSpot]);

  const activeAlias = DERIVATIVES_EXCHANGE_ALIASES[exchange.toLowerCase()] ?? null;

  return (
    <div className="tp-anim-plate">
      <section className="tp-page-banner">
        <div>
          <div className="tp-kicker">Cross-Venue Perpetual Funding &amp; Delta-Hedge Lab</div>
          <h1 className="tp-page-h1">Perp Funding Carry &amp; Rebalance Bands</h1>
          <p style={{ fontSize: 15, color: "var(--tp-ink-muted)", marginTop: 6, maxWidth: "66ch" }}>
            <strong className="tp-num">{dump.derivatives.rows.length}</strong> deterministic replay
            contracts across <strong className="tp-num">{dump.derivatives.exchanges.length}</strong>{" "}
            exchanges (<strong className="tp-num">{dump.derivatives.total_row_count}</strong> total
            indexed, <strong className="tp-num">{dump.derivatives.rwa_row_count}</strong> RWA perp
            refs). Unmapped exchange cadences are never annualized speculatively.
          </p>
        </div>
        <div className="tp-stamp tp-stamp-cobalt tp-num">
          SOL Funding Spread:{" "}
          {formatPct(dump.overview.derivatives_summary.sol_funding_spread_apr_pct, 2)} APR
        </div>
      </section>

      {/* 42 / 58 ledger_dossier_columns */}
      <section className="tp-split-42-58" aria-label="Delta-hedge lab and perpetual contracts">
        <div className="tp-carry-left">
          <div className="tp-surface-plate" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <div className="tp-kicker">Whalley-Wilmott Asymptotic Control</div>
              <h2 className="tp-section-h2">Delta-Hedge Carry Calculator</h2>
              <p style={{ fontSize: 13, color: "var(--tp-ink-muted)", marginTop: 4 }}>
                Anchored to SOL spot <strong className="tp-num">{formatUsd(solSpot)}</strong>. Short
                perp hedges long CLMM base delta <span className="tp-mono">x(s)</span>.
              </p>
            </div>

            <VernierSlider
              id="carry-capital"
              label="LP Position Capital (USD)"
              min={1_000}
              max={500_000}
              scale="log"
              value={lpCapitalUsd}
              onChange={setLpCapitalUsd}
              formatValue={(v) => formatUsd(v, 0)}
              scaleLabels={["$1k", "$500k", "$25k"]}
            />
            <VernierSlider
              id="carry-hedge-ratio"
              label="Delta Hedge Ratio (%)"
              min={0}
              max={125}
              step={5}
              value={hedgeRatioPct}
              onChange={setHedgeRatioPct}
              formatValue={(v) => `${v}% hedged`}
              scaleLabels={["0%", "125%", "100%"]}
            />
            <VernierSlider
              id="carry-funding-rate"
              label="Per-Interval Funding Rate (%)"
              min={-0.03}
              max={0.05}
              step={0.001}
              value={fundingRatePct}
              danger={fundingRatePct < 0}
              onChange={setFundingRatePct}
              formatValue={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}%`}
              scaleLabels={["-0.03%", "+0.05%", "0%"]}
            />

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <span className="tp-vernier-label">Funding Interval</span>
              <div className="tp-seg" role="group" aria-label="Funding cadence hours">
                {[1, 4, 8].map((h) => (
                  <button
                    key={h}
                    type="button"
                    className={`tp-seg-btn tp-num${intervalHours === h ? " is-active" : ""}`}
                    onClick={() => {
                      setIntervalHours(h);
                      emitSfx("lens_iris_detent", `cadence:${h}h`);
                    }}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>

            <VernierSlider
              id="carry-range"
              label="LP Symmetric Range (+/- %)"
              min={2}
              max={40}
              step={1}
              value={rangeHalfPct}
              onChange={setRangeHalfPct}
              formatValue={(v) => `+/- ${v}%`}
              scaleLabels={["+/- 2%", "+/- 40%"]}
            />
            <VernierSlider
              id="carry-fee-bps"
              label="One-Way Perp Execution Cost (bps)"
              min={1}
              max={20}
              step={0.5}
              value={feeBps}
              onChange={setFeeBps}
              formatValue={(v) => `${v.toFixed(1)} bps`}
              scaleLabels={["1 bps", "20 bps"]}
            />
            <VernierSlider
              id="carry-risk-aversion"
              label="CARA Risk Aversion (log10 lambda)"
              min={-6}
              max={-2}
              step={0.25}
              value={riskAversionExp}
              onChange={setRiskAversionExp}
              formatValue={(v) => `1e${v.toFixed(2)} / USD`}
              scaleLabels={["Low (1e-6)", "High (1e-2)"]}
            />
          </div>

          <div className="tp-surface-plate">
            <h3 className="tp-section-h3" style={{ marginBottom: 10 }}>
              Output Telemetry (@tickproof/quant)
            </h3>
            <div className="tp-kv-list">
              <div className="tp-kv-row">
                <span className="tp-kv-key">Short Perp Hedge Notional</span>
                <span className="tp-kv-val tp-num">
                  {formatUsd(hedgeCalc.carry.hedgeNotionalUsd.toNumber())}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">LP Position Delta (SOL)</span>
                <span className="tp-kv-val tp-num">
                  {formatNum(hedgeCalc.dg.delta.toNumber(), 2)} SOL
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Daily Funding Carry</span>
                <span
                  className={`tp-kv-val tp-num ${
                    hedgeCalc.carry.dailyCarryUsd.gte(0) ? "tp-text-cobalt" : "tp-text-vermilion"
                  }`}
                >
                  {hedgeCalc.carry.dailyCarryUsd.gte(0) ? "+" : ""}
                  {formatUsd(hedgeCalc.carry.dailyCarryUsd.toNumber())} / day
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Gross Simple APR (on hedge)</span>
                <span className="tp-kv-val tp-num">
                  {formatPct(hedgeCalc.carry.grossSimpleAprOnHedgePct.toNumber(), 2, true)}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Compounded APY (on hedge)</span>
                <span className="tp-kv-val tp-num">
                  {formatPct(hedgeCalc.carry.grossCompoundedApyOnHedgePct.toNumber(), 2, true)}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Carry APR on Total LP Capital</span>
                <span className="tp-kv-val tp-num">
                  {formatPct(hedgeCalc.carry.carryAprOnLpCapitalPct.toNumber(), 2, true)}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">No-Trade Half-Width H</span>
                <span className="tp-kv-val tp-num">
                  {formatNum(hedgeCalc.ww.deltaHalfWidth.toNumber(), 2)} SOL (
                  {formatUsd(hedgeCalc.ww.notionalHalfWidthUsd.toNumber())})
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Spot Move |dP| to Rebalance</span>
                <span className="tp-kv-val tp-num tp-text-cobalt">
                  {hedgeCalc.ww.priceMoveToRebalanceUsd
                    ? `+/- ${formatUsd(hedgeCalc.ww.priceMoveToRebalanceUsd.toNumber())}`
                    : "Out of range"}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="tp-carry-right">
          {/* Asset & Exchange Controls */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 14,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div className="tp-optselect-label" style={{ marginBottom: 6 }}>
                Underlying Asset
              </div>
              <div className="tp-seg tp-seg-lg" role="group" aria-label="Filter perpetuals by asset">
                {ASSET_FILTERS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    className={`tp-seg-btn${asset === sym ? " is-active" : ""}`}
                    aria-pressed={asset === sym}
                    onClick={() => {
                      setAsset(sym);
                      emitSfx("lens_iris_detent", `carry_asset:${sym}`);
                    }}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>

            <OpticalSelect
              id="carry-exchange-filter"
              label="Exchange Filter (alias-normalized)"
              value={exchange}
              options={exchangeOptions}
              onChange={setExchange}
            />
          </div>

          {activeAlias && (
            <div style={{ fontSize: 12.5, color: "var(--tp-cobalt)", fontWeight: 600 }}>
              Replay alias applied: <span className="tp-mono">{exchange}</span> normalized to{" "}
              <span className="tp-mono">{activeAlias}</span> for exact ticker matching.
            </div>
          )}

          <FundingCarryChart rows={filteredRows} assetLabel={asset} />

          <div>
            <div className="tp-band-head" style={{ marginBottom: 10 }}>
              <div>
                <div className="tp-kicker">
                  Showing {filteredRows.length} Contracts ({mappedCount} cadence-mapped)
                </div>
                <h2 className="tp-section-h2">Perpetual Futures Ledger</h2>
              </div>
            </div>

            <div className="tp-table-wrap tp-table-scroll-y">
              <table className="tp-table tp-table-compact" style={{ fontSize: 12.25 }}>
                <thead>
                  <tr>
                    <th>Contract</th>
                    <th>Exchange</th>
                    <th>Cadence</th>
                    <th className="is-right">Rate (%)</th>
                    <th className="is-right">Simple APR</th>
                    <th className="is-right">Comp. APY</th>
                    <th className="is-right">Open Interest</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "var(--tp-ink-muted)" }}>
                        No contracts match asset {asset} on exchange {exchange}.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row, i) => (
                      <tr key={`${row.exchange_id}-${row.symbol}-${i}`}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{row.symbol}</div>
                          {(row.is_rwa_ref || row.rwa_id) && (
                            <span style={{ fontSize: 12, color: "var(--tp-bronze-muted)", fontWeight: 600 }}>
                              RWA Perp Ref
                            </span>
                          )}
                        </td>
                        <td>
                          <div>{row.market}</div>
                          <div className="tp-mono tp-text-muted" style={{ fontSize: 12 }}>
                            {row.exchange_id}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`tp-stamp ${
                              row.cadence_mapped ? "tp-stamp-cobalt" : ""
                            }`}
                          >
                            {row.cadence_mapped ? `${row.funding_interval_hours}h` : "Unmapped"}
                          </span>
                        </td>
                        <td
                          className={`is-right tp-num ${
                            (row.funding_rate_pct ?? 0) < 0 ? "tp-text-vermilion" : ""
                          }`}
                        >
                          {row.funding_rate_pct !== null
                            ? `${row.funding_rate_pct >= 0 ? "+" : ""}${row.funding_rate_pct.toFixed(5)}%`
                            : "—"}
                        </td>
                        <td
                          className={`is-right tp-num ${
                            (row.simple_apr_pct ?? 0) < 0
                              ? "tp-text-vermilion"
                              : row.simple_apr_pct !== null
                                ? "tp-text-cobalt"
                                : "tp-text-muted"
                          }`}
                        >
                          {row.cadence_mapped ? formatPct(row.simple_apr_pct, 2, true) : "Unmapped"}
                        </td>
                        <td className="is-right tp-num">
                          {row.cadence_mapped
                            ? formatPct(row.compounded_apy_pct, 2, true)
                            : "Unmapped"}
                        </td>
                        <td className="is-right tp-num">
                          {formatUsdCompact(row.open_interest_usd)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
