import { useMemo, useState } from "react";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatBps, formatUsd } from "../lib/format";
import { heckbertTicks } from "../lib/heckbert";
import type { CrossVenueSpreadRow } from "../lib/rwaSpread";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface RwaDispersionChartProps {
  rows: readonly CrossVenueSpreadRow[];
}

export function RwaDispersionChart({ rows }: RwaDispersionChartProps) {
  const [hoveredTicker, setHoveredTicker] = useState<string | null>(null);

  const scale = useMemo(() => {
    const maxBps = Math.max(...rows.map((r) => r.spreadBps), 10);
    return heckbertTicks(0, maxBps, 5, { includeZero: true, paddingFrac: 0.08 });
  }, [rows]);

  const width = 760;
  const rowH = 34;
  const padTop = 24;
  const padBottom = 34;
  const padLeft = 104;
  const padRight = 96;
  const plotW = width - padLeft - padRight;
  const plotH = Math.max(1, rows.length) * rowH;
  const height = padTop + plotH + padBottom;

  const xPos = (bps: number) => padLeft + (bps / (scale.max || 1)) * plotW;

  const { metaAttr } = useChartTelemetry({
    id: "rwa-cross-venue-dispersion",
    kind: "dispersion_bar",
    title: "Cross-Venue Tokenized Stock Dispersion (bps)",
    width,
    height,
    series_count: 1,
    x_ticks: scale.ticks,
    y_ticks: scale.ticks,
    is_nice_y_ticks: scale.isNice,
    unit: "bps",
  });

  const hovered = rows.find((r) => r.ticker === hoveredTicker) ?? null;

  return (
    <div
      className="tp-plot-well"
      data-craft-chart-meta={metaAttr}
      data-chart-id="rwa-cross-venue-dispersion"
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
            { label: "Tight Spread (< 50 bps)", color: "#1C5FB8", kind: "block" },
            { label: "Wide Dispersion (>= 50 bps)", color: "#C4351B", kind: "block" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }}>
          Formula: (max - min) / min * 10,000 bps
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          role="img"
          aria-label="Cross-venue price dispersion in basis points across overlapping tokenized stocks on Solana xStocks, EVM bStocks, Ondo, and Reality Protocol."
        >
          {scale.ticks.map((t) => {
            const x = xPos(t);
            return (
              <g key={t}>
                <line x1={x} y1={padTop} x2={x} y2={padTop + plotH} stroke="#B8C2CA" strokeWidth={1} />
                <text x={x} y={padTop + plotH + 20} textAnchor="middle" fontSize={12} fill="#333C45">
                  {t} bps
                </text>
              </g>
            );
          })}

          {rows.map((r, i) => {
            const y = padTop + i * rowH;
            const cy = y + rowH / 2;
            const barW = Math.max(4, xPos(r.spreadBps) - padLeft);
            const isWide = r.spreadBps >= 50;
            return (
              <g
                key={r.ticker}
                onMouseEnter={() => setHoveredTicker(r.ticker)}
                onMouseLeave={() => setHoveredTicker(null)}
              >
                <rect
                  x={0}
                  y={y}
                  width={width}
                  height={rowH}
                  fill={hoveredTicker === r.ticker ? "rgba(16, 67, 134, 0.08)" : "transparent"}
                />
                <text x={padLeft - 10} y={cy + 4} textAnchor="end" fontSize={12} fontWeight={700} fill="#101419">
                  {r.ticker}
                </text>
                <rect
                  x={padLeft}
                  y={cy - 8}
                  width={barW}
                  height={16}
                  rx={2}
                  fill={isWide ? "#C4351B" : "#1C5FB8"}
                />
                <text
                  x={padLeft + plotW + 8}
                  y={cy + 4}
                  fontSize={12}
                  fontWeight={600}
                  fill={isWide ? "#861C0B" : "#101419"}
                >
                  {r.spreadBps.toFixed(1)} bps
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="tp-chart-tooltip" style={{ top: 8, right: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 3 }}>
              {hovered.ticker} ({hovered.venueCount} venues)
            </div>
            {hovered.xStockPrice !== null && (
              <div className="tp-num">
                {hovered.xStockSymbol}: {formatUsd(hovered.xStockPrice)}
              </div>
            )}
            {hovered.bStockPrice !== null && (
              <div className="tp-num">
                {hovered.bStockSymbol}: {formatUsd(hovered.bStockPrice)}
              </div>
            )}
            {hovered.otherPrice !== null && (
              <div className="tp-num">
                {hovered.otherSymbol} ({hovered.otherIssuer}): {formatUsd(hovered.otherPrice)}
              </div>
            )}
            {hovered.xVsBBps !== null && (
              <div className="tp-num" style={{ color: "#CBD3DA", marginTop: 2 }}>
                xStock vs bStock: {formatBps(hovered.xVsBBps, 2, true)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
