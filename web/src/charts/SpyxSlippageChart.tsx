import React, { useMemo, useState } from "react";
import { InlineLegendRow } from "../components/InlineLegendChip";
import {
  type SingleTickPoolInput,
  buildCappedSlippageCurve,
  computeSpyxVenueCrossover,
  quoteSingleTickOrder,
} from "../lib/clmmExhaustion";
import { formatBps, formatNum, formatUsd } from "../lib/format";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface SpyxSlippageChartProps {
  pool1Input: SingleTickPoolInput;
  pool10Input: SingleTickPoolInput;
  side: "buy" | "sell";
  orderUsd: number;
  compact?: boolean;
  onOrderUsdChange?: (usd: number) => void;
}

const X_LOG_TICKS = [100, 1_000, 10_000, 100_000, 1_000_000] as const;
const SQRT_Y_TICKS_1000 = [0, 25, 100, 250, 500, 1000] as const;
const SQRT_Y_TICKS_1500 = [0, 25, 100, 250, 500, 1000, 1500] as const;

function formatLogUsdTick(usd: number): string {
  if (usd >= 1_000_000) return `$${usd / 1_000_000}M`;
  if (usd >= 1_000) return `$${usd / 1_000}k`;
  return `$${usd}`;
}

export function SpyxSlippageChart({
  pool1Input,
  pool10Input,
  side,
  orderUsd,
  compact = false,
  onOrderUsdChange,
}: SpyxSlippageChartProps) {
  const [hoverUsd, setHoverUsd] = useState<number | null>(null);

  const curve1 = useMemo(
    () => buildCappedSlippageCurve(pool1Input, side, 100, 1_000_000, 56),
    [pool1Input, side]
  );
  const curve10 = useMemo(
    () => buildCappedSlippageCurve(pool10Input, side, 100, 1_000_000, 56),
    [pool10Input, side]
  );
  const crossover = useMemo(
    () => computeSpyxVenueCrossover(pool1Input, pool10Input),
    [pool1Input, pool10Input]
  );

  const yScaleMeta = useMemo(() => {
    const max1 = Math.max(...curve1.points.map((p) => p.costBps), 10);
    const max10 = Math.max(...curve10.points.map((p) => p.costBps), 10);
    const hi = Math.max(max1, max10);
    const ticks = hi > 1000 ? [...SQRT_Y_TICKS_1500] : [...SQRT_Y_TICKS_1000];
    return {
      min: 0,
      max: ticks[ticks.length - 1]!,
      ticks,
      isNice: true,
    };
  }, [curve1.points, curve10.points]);

  const width = 760;
  const height = compact ? 304 : 340;
  const padTop = 26;
  const padBottom = 42;
  const padLeft = 64;
  const padRight = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xPos = (usd: number) => {
    const safe = Math.min(1_000_000, Math.max(100, usd));
    const frac = (Math.log10(safe) - 2) / (6 - 2);
    return padLeft + frac * plotW;
  };
  /** Square-root vertical scale spreads 0..100 bps cleanly so 1 bps vs 10 bps separation is legible. */
  const yPos = (bps: number) => {
    const clamped = Math.min(yScaleMeta.max, Math.max(0, bps));
    const frac = Math.sqrt(clamped) / Math.sqrt(yScaleMeta.max);
    return padTop + (1 - frac) * plotH;
  };

  const toPath = (pts: typeof curve1.points) =>
    pts
      .map((pt, i) => `${i === 0 ? "M" : "L"}${xPos(pt.sizeUsd).toFixed(2)},${yPos(pt.costBps).toFixed(2)}`)
      .join(" ");

  const activeUsd = hoverUsd ?? orderUsd;
  const q1 = useMemo(
    () => quoteSingleTickOrder(pool1Input, activeUsd, side),
    [pool1Input, activeUsd, side]
  );
  const q10 = useMemo(
    () => quoteSingleTickOrder(pool10Input, activeUsd, side),
    [pool10Input, activeUsd, side]
  );

  const { metaAttr } = useChartTelemetry({
    id: compact ? "hero-spyx-slippage" : "compare-spyx-slippage",
    kind: "slippage_curve",
    title: `SPYx 1 bps vs 10 bps Single-Tick ${side === "buy" ? "Buy" : "Sell"} Slippage`,
    width,
    height,
    series_count: 2,
    x_ticks: [...X_LOG_TICKS],
    y_ticks: yScaleMeta.ticks,
    is_nice_y_ticks: yScaleMeta.isNice,
    unit: "bps",
  });

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    if (svgX < padLeft || svgX > padLeft + plotW) {
      setHoverUsd(null);
      return;
    }
    const frac = (svgX - padLeft) / plotW;
    setHoverUsd(Math.pow(10, 2 + frac * 4));
  };

  const handleSvgClick = () => {
    if (hoverUsd && onOrderUsdChange) {
      onOrderUsdChange(Math.round(hoverUsd));
    }
  };

  const wall1X = xPos(curve1.wallUsd);
  const crossX = xPos(crossover.crossoverQuoteUsd);
  const crossY = yPos(crossover.costAtCrossoverBps);
  const cursorX = xPos(activeUsd);

  // Anchor the active SVG readout tooltip cleanly beside the active cursor point with a leader line
  const anchorBps = !q1.exhausted && !q10.exhausted
    ? Math.max(q1.costBps, q10.costBps)
    : !q10.exhausted
      ? q10.costBps
      : !q1.exhausted
        ? q1.costBps
        : yScaleMeta.max * 0.5;
  const anchorY = yPos(anchorBps);
  const tipW = q1.exhausted || q10.exhausted ? 228 : 186;
  const tipH = 74;
  const placeLeft = cursorX - tipW - 34 >= padLeft + 6;
  const tipX = placeLeft
    ? Math.max(padLeft + 8, cursorX - tipW - 34)
    : Math.min(padLeft + plotW - tipW - 8, cursorX + 34);
  const desiredTipY = anchorY - tipH - 26;
  const tipY = Math.min(
    padTop + plotH - tipH - 14,
    Math.max(padTop + 14, desiredTipY)
  );
  const leaderStartX = placeLeft ? tipX + tipW : tipX;
  const leaderStartY = tipY + tipH - 14;
  const nearCrossover =
    side === "buy" && Math.abs(Math.log10(Math.max(1, activeUsd)) - Math.log10(crossover.crossoverQuoteUsd)) < 0.08;

  return (
    <div
      className="tp-plot-well tp-anim-shutter"
      data-craft-chart-meta={metaAttr}
      data-chart-id={compact ? "hero-spyx-slippage" : "compare-spyx-slippage"}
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
            { label: "SPYx 1 bps (gross fee)", color: "#104386", kind: "line" },
            { label: "SPYx 10 bps (gross fee)", color: "#1B2128", kind: "line" },
            { label: "1 bps Vault Exhaustion Wall", color: "#861C0B", kind: "vtick" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }} className="tp-num">
          {side === "buy"
            ? `Crossover $70,564.03 at ${crossover.costAtCrossoverBps.toFixed(2)} bps`
            : `1 bps sell vault wall ${formatNum(curve1.summary.grossSellBaseExhaustion, 2)} SPYx`}
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          onMouseMove={handleSvgMove}
          onMouseLeave={() => setHoverUsd(null)}
          onClick={handleSvgClick}
          style={{ cursor: onOrderUsdChange ? "crosshair" : "default" }}
          role="img"
          aria-label="Single-tick CLMM total execution cost curve for SPYx 1 bps versus 10 bps, capped strictly at physical vault exhaustion."
        >
          {/* Shaded 1 bps depleted zone beyond physical vault exhaustion wall */}
          {curve1.wallUsd < 1_000_000 && (
            <rect
              x={wall1X}
              y={padTop}
              width={padLeft + plotW - wall1X}
              height={plotH}
              fill="rgba(134, 28, 11, 0.085)"
            />
          )}

          {/* Y-axis nice ticks */}
          {yScaleMeta.ticks.map((tick) => {
            const y = yPos(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke={tick === 0 ? "#5C656E" : "#B8C2CA"}
                  strokeWidth={tick === 0 ? 1.2 : 1}
                />
                <text x={padLeft - 10} y={y + 4} textAnchor="end" fontSize={12} fill="#333C45">
                  {tick}
                </text>
              </g>
            );
          })}

          {/* X-axis log ticks */}
          {X_LOG_TICKS.map((usd) => {
            const x = xPos(usd);
            return (
              <g key={usd}>
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={padTop + plotH}
                  stroke="#B8C2CA"
                  strokeWidth={1}
                />
                <text x={x} y={padTop + plotH + 20} textAnchor="middle" fontSize={12} fill="#333C45">
                  {formatLogUsdTick(usd)}
                </text>
              </g>
            );
          })}

          <text
            x={16}
            y={padTop + plotH / 2}
            transform={`rotate(-90 16 ${padTop + plotH / 2})`}
            textAnchor="middle"
            fontSize={11.5}
            fontWeight={600}
            fill="#1F2933"
          >
            Total Execution Cost (bps, sqrt scale)
          </text>
          <text
            x={padLeft + plotW / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="#1F2933"
          >
            Order Notional (USDC, log scale)
          </text>

          {/* 1 bps physical vault exhaustion vertical wall (solid machined line) */}
          {curve1.wallUsd < 1_000_000 && (
            <g>
              <line
                x1={wall1X}
                y1={padTop}
                x2={wall1X}
                y2={padTop + plotH}
                stroke="#861C0B"
                strokeWidth={1.8}
              />
              <rect x={wall1X - 4} y={padTop - 4} width={8} height={8} fill="#861C0B" />
              <text
                x={Math.min(padLeft + plotW - 4, wall1X + 6)}
                y={padTop + 16}
                textAnchor="start"
                fontSize={12}
                fontWeight={700}
                fill="#861C0B"
              >
                {side === "buy" ? "1 bps empty: $202k" : "1 bps empty: $40.5k"}
              </text>
            </g>
          )}

          {/* 10 bps curve (carbon graphite) */}
          <path d={toPath(curve10.points)} fill="none" stroke="#1B2128" strokeWidth={2.5} />

          {/* 1 bps curve (cobalt — strictly capped at vault exhaustion) */}
          <path d={toPath(curve1.points)} fill="none" stroke="#104386" strokeWidth={2.75} />

          {/* Buy-side exact crossover marker ($70,564.03 at 69.53 bps) */}
          {side === "buy" && (
            <g>
              <line
                x1={crossX}
                y1={padTop}
                x2={crossX}
                y2={padTop + plotH}
                stroke="#104386"
                strokeWidth={1}
                opacity={0.7}
              />
              <rect
                x={crossX - 5}
                y={crossY - 5}
                width={10}
                height={10}
                transform={`rotate(45 ${crossX} ${crossY})`}
                fill="#EAEFF2"
                stroke="#104386"
                strokeWidth={2}
              />
              <text
                x={crossX + 10}
                y={crossY + 20}
                textAnchor="start"
                fontSize={11.5}
                fontWeight={700}
                fill="#104386"
              >
                $70.6k (69.5 bps)
              </text>
            </g>
          )}

          {/* Active order vertical vernier pointer */}
          <line
            x1={cursorX}
            y1={padTop}
            x2={cursorX}
            y2={padTop + plotH}
            stroke="#101419"
            strokeWidth={1.25}
          />
          {!q1.exhausted && (
            <circle cx={cursorX} cy={yPos(q1.costBps)} r={4.5} fill="#104386" stroke="#EAEFF2" strokeWidth={1.5} />
          )}
          {!q10.exhausted && (
            <circle cx={cursorX} cy={yPos(q10.costBps)} r={4.5} fill="#1B2128" stroke="#EAEFF2" strokeWidth={1.5} />
          )}

          {/* Attached active readout card with crisp leader line (never overlaps 1000 gridline) */}
          <g style={{ pointerEvents: "none" }}>
            <line
              x1={leaderStartX}
              y1={leaderStartY}
              x2={cursorX}
              y2={anchorY}
              stroke="#1B2128"
              strokeWidth={1.15}
              opacity={0.78}
            />
            <circle cx={leaderStartX} cy={leaderStartY} r={2.5} fill="#1B2128" />
            <rect
              x={tipX}
              y={tipY}
              width={tipW}
              height={tipH}
              rx={4}
              fill="#1B2128"
              fillOpacity={0.95}
              stroke="#101419"
              strokeWidth={1}
            />
            <text x={tipX + 10} y={tipY + 17} fontSize={11.5} fontWeight={700} fill="#F2F5F7">
              {side === "buy" ? "Buy" : "Sell"} {formatUsd(activeUsd, 0)}
              {nearCrossover ? " (crossover)" : ""}
            </text>
            <text x={tipX + 10} y={tipY + 34} fontSize={11} fill={q1.exhausted ? "#F2A89C" : "#EAEFF2"}>
              1 bps:{" "}
              {q1.exhausted
                ? "Capped (vault depleted)"
                : formatBps(q1.costBps, 2)}
            </text>
            <text x={tipX + 10} y={tipY + 49} fontSize={11} fill={q10.exhausted ? "#F2A89C" : "#EAEFF2"}>
              10 bps:{" "}
              {q10.exhausted
                ? "Capped (vault depleted)"
                : formatBps(q10.costBps, 2)}
            </text>
            <text x={tipX + 10} y={tipY + 64} fontSize={10.5} fill="#CBD3DA">
              Winner:{" "}
              {q1.exhausted
                ? "10 bps (only full fill)"
                : q1.costBps <= q10.costBps
                  ? "1 bps tier"
                  : "10 bps tier"}
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}
