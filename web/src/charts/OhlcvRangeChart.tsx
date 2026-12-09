import React, { useMemo, useState } from "react";
import type { OhlcvCandleTuple } from "../api/types";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatDateShort, formatUsd, formatUtcShort } from "../lib/format";
import { heckbertTicks } from "../lib/heckbert";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface OhlcvRangeChartProps {
  poolLabel: string;
  candles: readonly OhlcvCandleTuple[];
  spotPrice: number;
  priceLower: number;
  priceUpper: number;
}

export function OhlcvRangeChart({
  poolLabel,
  candles,
  spotPrice,
  priceLower,
  priceUpper,
}: OhlcvRangeChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const hasCandles = candles.length >= 2;

  const yScaleMeta = useMemo(() => {
    const vals = [spotPrice, priceLower, priceUpper];
    for (const c of candles) {
      vals.push(c[2], c[3]);
    }
    const lo = Math.min(...vals.filter((v) => Number.isFinite(v) && v > 0));
    const hi = Math.max(...vals.filter((v) => Number.isFinite(v) && v > 0));
    return heckbertTicks(lo, hi, 5, { paddingFrac: 0.08 });
  }, [candles, priceLower, priceUpper, spotPrice]);

  const width = 760;
  const height = 296;
  const padTop = 20;
  const padBottom = 38;
  const padLeft = 72;
  const padRight = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xPos = (i: number) => {
    const denom = Math.max(1, candles.length - 1);
    return padLeft + (i / denom) * plotW;
  };
  const yPos = (p: number) => {
    const span = yScaleMeta.max - yScaleMeta.min || 1;
    const clamped = Math.min(yScaleMeta.max, Math.max(yScaleMeta.min, p));
    return padTop + ((yScaleMeta.max - clamped) / span) * plotH;
  };

  /** Even 48-hour UTC date ticks (e.g. Nov 28, Nov 30, Dec 2, Dec 4) for 168h hourly series. */
  const xTickIndices = useMemo(() => {
    if (!hasCandles) return [];
    const firstTs = candles[0]![0];
    const lastTs = candles[candles.length - 1]![0];
    const spanSec = lastTs - firstTs;
    if (spanSec >= 96 * 3600) {
      const stepSec = 48 * 3600;
      const picked: number[] = [];
      for (let target = firstTs; target <= lastTs - 6 * 3600; target += stepSec) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < candles.length; i++) {
          const dist = Math.abs(candles[i]![0] - target);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        if (picked[picked.length - 1] !== bestIdx) {
          picked.push(bestIdx);
        }
      }
      if (picked.length >= 2) return picked;
    }
    const count = Math.min(5, candles.length);
    return Array.from({ length: count }, (_, k) =>
      Math.round((k / (count - 1)) * (candles.length - 1))
    );
  }, [candles, hasCandles]);

  const { metaAttr } = useChartTelemetry({
    id: "pool-ohlcv-range",
    kind: "ohlcv_range",
    title: `${poolLabel} 168h OHLCV & Active LP Range`,
    width,
    height,
    series_count: hasCandles ? 2 : 1,
    x_ticks: hasCandles
      ? xTickIndices.map((idx) => (candles[idx] ? formatDateShort(candles[idx]![0]) : ""))
      : ["Lower", "Spot", "Upper"],
    y_ticks: yScaleMeta.ticks,
    is_nice_y_ticks: yScaleMeta.isNice,
    unit: "usd",
  });

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!hasCandles) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const frac = Math.min(1, Math.max(0, (svgX - padLeft) / plotW));
    setHoverIdx(Math.round(frac * (candles.length - 1)));
  };

  const yUpper = yPos(priceUpper);
  const yLower = yPos(priceLower);
  const ySpot = yPos(spotPrice);
  const hovered = hoverIdx !== null ? candles[hoverIdx] : null;

  return (
    <div className="tp-plot-well" data-craft-chart-meta={metaAttr} data-chart-id="pool-ohlcv-range">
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
            { label: hasCandles ? "Hourly High-Low & Close" : "Active Tick Profile", color: "#1B2128", kind: "line" },
            { label: "Selected [Pa, Pb] Range", color: "#1C5FB8", kind: "block" },
            { label: "Current Spot", color: "#861C0B", kind: "line" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }} className="tp-num">
          {hasCandles
            ? `${candles.length}h GeckoTerminal OHLCV`
            : "No embedded hourly OHLCV in replay — showing active-tick range"}
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`Price and active concentrated liquidity range chart for ${poolLabel}`}
        >
          {/* Active LP [Pa, Pb] shaded band */}
          <rect
            x={padLeft}
            y={Math.min(yUpper, yLower)}
            width={plotW}
            height={Math.max(2, Math.abs(yLower - yUpper))}
            fill="rgba(28, 95, 184, 0.14)"
          />

          {/* Y ticks */}
          {yScaleMeta.ticks.map((tick) => {
            const y = yPos(tick);
            return (
              <g key={tick}>
                <line x1={padLeft} y1={y} x2={padLeft + plotW} y2={y} stroke="#B8C2CA" strokeWidth={1} />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize={12} fill="#333C45">
                  ${tick >= 100 ? tick.toLocaleString("en-US", { maximumFractionDigits: 0 }) : tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Range boundary lines */}
          <line x1={padLeft} y1={yUpper} x2={padLeft + plotW} y2={yUpper} stroke="#104386" strokeWidth={1.6} />
          <line x1={padLeft} y1={yLower} x2={padLeft + plotW} y2={yLower} stroke="#104386" strokeWidth={1.6} />
          <text x={padLeft + 6} y={Math.max(padTop + 13, yUpper - 5)} fontSize={12} fontWeight={600} fill="#104386">
            Pb {formatUsd(priceUpper)}
          </text>
          <text x={padLeft + 6} y={Math.min(padTop + plotH - 4, yLower + 14)} fontSize={12} fontWeight={600} fill="#104386">
            Pa {formatUsd(priceLower)}
          </text>

          {/* Current spot reference */}
          <line x1={padLeft} y1={ySpot} x2={padLeft + plotW} y2={ySpot} stroke="#861C0B" strokeWidth={1.25} />

          {hasCandles ? (
            <>
              {/* High-Low wicks */}
              {candles.map((c, i) => {
                const x = xPos(i);
                const isUp = c[4] >= c[1];
                return (
                  <line
                    key={c[0]}
                    x1={x}
                    y1={yPos(c[2])}
                    x2={x}
                    y2={yPos(c[3])}
                    stroke={isUp ? "#1B2128" : "#861C0B"}
                    strokeWidth={1.3}
                    opacity={0.72}
                  />
                );
              })}

              {/* Close polyline */}
              <path
                d={candles
                  .map((c, i) => `${i === 0 ? "M" : "L"}${xPos(i).toFixed(2)},${yPos(c[4]).toFixed(2)}`)
                  .join(" ")}
                fill="none"
                stroke="#101419"
                strokeWidth={2}
              />

              {/* X-axis dates (exact uniform 48h UTC spacing) */}
              {xTickIndices.map((idx) => {
                const c = candles[idx];
                if (!c) return null;
                const tx = xPos(idx);
                return (
                  <g key={idx}>
                    <line
                      x1={tx}
                      y1={padTop + plotH}
                      x2={tx}
                      y2={padTop + plotH + 5}
                      stroke="#5C656E"
                      strokeWidth={1.2}
                    />
                    <text
                      x={tx}
                      y={padTop + plotH + 22}
                      textAnchor={idx === 0 ? "start" : "middle"}
                      fontSize={12}
                      fill="#1F2933"
                    >
                      {formatDateShort(c[0])}
                    </text>
                  </g>
                );
              })}

              {hoverIdx !== null && hovered && (
                <g>
                  <line
                    x1={xPos(hoverIdx)}
                    y1={padTop}
                    x2={xPos(hoverIdx)}
                    y2={padTop + plotH}
                    stroke="#104386"
                    strokeWidth={1.2}
                  />
                  <circle
                    cx={xPos(hoverIdx)}
                    cy={yPos(hovered[4])}
                    r={4}
                    fill="#104386"
                    stroke="#EAEFF2"
                    strokeWidth={1.5}
                  />
                </g>
              )}
            </>
          ) : (
            /* Honest active-tick density schematic when OHLCV is absent in snapshot */
            <g>
              {Array.from({ length: 19 }, (_, k) => {
                const frac = k / 18;
                const price = yScaleMeta.min + frac * (yScaleMeta.max - yScaleMeta.min);
                const inRange = price >= priceLower && price <= priceUpper;
                const dist = Math.abs(price - spotPrice) / Math.max(spotPrice * 0.15, 0.01);
                const barLen = inRange ? Math.max(36, plotW * 0.4 * Math.exp(-dist * 1.4)) : 16;
                const y = yPos(price);
                return (
                  <rect
                    key={k}
                    x={padLeft + plotW - barLen - 8}
                    y={y - 4}
                    width={barLen}
                    height={8}
                    rx={1}
                    fill={inRange ? "#104386" : "#808A93"}
                    opacity={inRange ? 0.72 : 0.35}
                  />
                );
              })}
              <rect
                x={padLeft + 6}
                y={ySpot - 23}
                width={318}
                height={19}
                rx={2}
                fill="#EAEFF2"
                fillOpacity={0.86}
              />
              <text
                x={padLeft + 12}
                y={ySpot - 9}
                textAnchor="start"
                fontSize={12}
                fontWeight={600}
                fill="#861C0B"
              >
                DEX Feed Spot {formatUsd(spotPrice)} (single active slice)
              </text>
              <text
                x={padLeft + plotW / 2}
                y={padTop + plotH + 22}
                textAnchor="middle"
                fontSize={12}
                fill="#1F2933"
              >
                Switch to Live mode to request fresh hourly candles from GeckoTerminal
              </text>
            </g>
          )}
        </svg>

        {hovered && (
          <div className="tp-chart-tooltip" style={{ top: 8, right: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{formatUtcShort(hovered[0])} UTC</div>
            <div className="tp-num">Open: {formatUsd(hovered[1])}</div>
            <div className="tp-num">High: {formatUsd(hovered[2])}</div>
            <div className="tp-num">Low: {formatUsd(hovered[3])}</div>
            <div className="tp-num">Close: {formatUsd(hovered[4])}</div>
            <div className="tp-num">Vol: {formatUsd(hovered[5], 0)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
