import { useMemo, useState } from "react";
import type { DerivRow } from "../api/types";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatPct, formatUsdCompact } from "../lib/format";
import { heckbertTicks } from "../lib/heckbert";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface FundingCarryChartProps {
  rows: readonly DerivRow[];
  assetLabel: string;
}

export function FundingCarryChart({ rows, assetLabel }: FundingCarryChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const charted = useMemo(() => {
    return rows
      .filter((r) => r.cadence_mapped && r.simple_apr_pct !== null && r.compounded_apy_pct !== null)
      .sort((a, b) => (b.open_interest_usd ?? 0) - (a.open_interest_usd ?? 0))
      .slice(0, 12);
  }, [rows]);

  const yScaleMeta = useMemo(() => {
    const vals: number[] = [0];
    for (const r of charted) {
      if (r.simple_apr_pct !== null) vals.push(r.simple_apr_pct);
      if (r.compounded_apy_pct !== null) vals.push(r.compounded_apy_pct);
    }
    return heckbertTicks(Math.min(...vals), Math.max(...vals), 5, {
      includeZero: true,
      paddingFrac: 0.14,
    });
  }, [charted]);

  const width = 760;
  const height = 296;
  const padTop = 26;
  const padBottom = 64;
  const padLeft = 64;
  const padRight = 20;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yPos = (v: number) => {
    const span = yScaleMeta.max - yScaleMeta.min || 1;
    return padTop + ((yScaleMeta.max - v) / span) * plotH;
  };
  const zeroY = yPos(0);

  const { metaAttr } = useChartTelemetry({
    id: "carry-funding-apr-apy",
    kind: "funding_bar",
    title: `${assetLabel} Perpetual Funding Simple APR vs Compounded APY (%)`,
    width,
    height,
    series_count: 2,
    x_ticks: charted.map((r) => `${r.symbol}`),
    y_ticks: yScaleMeta.ticks,
    is_nice_y_ticks: yScaleMeta.isNice,
    unit: "pct",
  });

  if (charted.length === 0) {
    return (
      <div
        className="tp-plot-well"
        data-craft-chart-meta={metaAttr}
        data-chart-id="carry-funding-apr-apy"
      >
        <p style={{ fontSize: 13.5, color: "var(--tp-ink-muted)" }}>
          No contracts with mapped funding intervals match the current filter. Unmapped exchanges
          display raw per-interval funding rates in the table below without speculative
          annualization.
        </p>
      </div>
    );
  }

  const colW = plotW / charted.length;
  const hovered = charted.find((r) => `${r.exchange_id}:${r.symbol}` === hoveredKey) ?? null;

  return (
    <div
      className="tp-plot-well"
      data-craft-chart-meta={metaAttr}
      data-chart-id="carry-funding-apr-apy"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          marginBottom: 8,
        }}
      >
        <InlineLegendRow
          items={[
            { label: "Simple APR (%)", color: "#1C5FB8", kind: "block" },
            { label: "Compounded APY (%)", color: "#1B2128", kind: "block" },
            { label: "Negative Funding (Shorts Pay)", color: "#C4351B", kind: "block" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }}>
          Top {charted.length} cadence-mapped contracts by open interest
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          role="img"
          aria-label="Bar chart comparing simple funding APR and compounded funding APY across perpetual futures exchanges."
        >
          {yScaleMeta.ticks.map((tick) => {
            const y = yPos(tick);
            const isZero = tick === 0;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke={isZero ? "#1B2128" : "#B8C2CA"}
                  strokeWidth={isZero ? 1.5 : 1}
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize={12} fill="#333C45">
                  {tick > 0 ? `+${tick}%` : `${tick}%`}
                </text>
              </g>
            );
          })}

          {charted.map((r, i) => {
            const key = `${r.exchange_id}:${r.symbol}`;
            const apr = r.simple_apr_pct ?? 0;
            const apy = r.compounded_apy_pct ?? 0;
            const cx = padLeft + i * colW + colW / 2;
            const barW = Math.min(20, Math.max(8, colW * 0.32));
            const aprTop = Math.min(zeroY, yPos(apr));
            const aprH = Math.max(2, Math.abs(yPos(apr) - zeroY));
            const apyTop = Math.min(zeroY, yPos(apy));
            const apyH = Math.max(2, Math.abs(yPos(apy) - zeroY));
            const venueShort = r.market
              .replace(" (Futures)", "")
              .replace(" Futures", "")
              .slice(0, 8);
            const symShort = r.symbol.replace(/[-_]?USDT?C?$/i, "").slice(0, 6);

            return (
              <g
                key={key}
                onMouseEnter={() => setHoveredKey(key)}
                onMouseLeave={() => setHoveredKey(null)}
              >
                <rect
                  x={padLeft + i * colW + 2}
                  y={padTop}
                  width={colW - 4}
                  height={plotH}
                  fill={hoveredKey === key ? "rgba(16, 67, 134, 0.08)" : "transparent"}
                />
                <rect
                  x={cx - barW - 1}
                  y={aprTop}
                  width={barW}
                  height={aprH}
                  rx={1.5}
                  fill={apr < 0 ? "#C4351B" : "#1C5FB8"}
                />
                <rect
                  x={cx + 1}
                  y={apyTop}
                  width={barW}
                  height={apyH}
                  rx={1.5}
                  fill={apy < 0 ? "#861C0B" : "#1B2128"}
                />
                <text x={cx} y={height - 34} textAnchor="middle" fontSize={12} fontWeight={600} fill="#101419">
                  {symShort}
                </text>
                <text x={cx} y={height - 18} textAnchor="middle" fontSize={12} fill="#333C45">
                  {venueShort}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="tp-chart-tooltip" style={{ top: 8, right: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>
              {hovered.symbol} ({hovered.market})
            </div>
            <div className="tp-num">Cadence: {hovered.funding_interval_hours}h mapped</div>
            <div className="tp-num">Simple APR: {formatPct(hovered.simple_apr_pct, 2, true)}</div>
            <div className="tp-num">Comp. APY: {formatPct(hovered.compounded_apy_pct, 2, true)}</div>
            <div className="tp-num">Open Interest: {formatUsdCompact(hovered.open_interest_usd)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
