import React, { useMemo, useState } from "react";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatDateShort, formatUsd, formatUtcShort } from "../lib/format";
import { heckbertTicks } from "../lib/heckbert";
import { useChartTelemetry } from "../telemetry/chartRegistry";

export interface ReplaySeriesPoint {
  ts: number;
  feeUsd: number;
  lvrUsd: number;
  netUsd: number;
}

interface LpReplayChartProps {
  id: string;
  title: string;
  primaryLabel: string;
  primary: readonly ReplaySeriesPoint[];
  secondaryLabel?: string;
  secondary?: readonly ReplaySeriesPoint[];
  showFeeAndLvr?: boolean;
}

export function LpReplayChart({
  id,
  title,
  primaryLabel,
  primary,
  secondaryLabel,
  secondary,
  showFeeAndLvr = false,
}: LpReplayChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const yScaleMeta = useMemo(() => {
    const vals: number[] = [0];
    for (const p of primary) {
      vals.push(p.netUsd);
      if (showFeeAndLvr) {
        vals.push(p.feeUsd, -p.lvrUsd);
      }
    }
    if (secondary) {
      for (const s of secondary) vals.push(s.netUsd);
    }
    return heckbertTicks(Math.min(...vals), Math.max(...vals), 5, {
      includeZero: true,
      paddingFrac: 0.12,
    });
  }, [primary, secondary, showFeeAndLvr]);

  const width = 760;
  const height = 270;
  const padTop = 22;
  const padBottom = 38;
  const padLeft = 68;
  const padRight = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const n = Math.max(primary.length, 2);
  const xPos = (i: number) => padLeft + (i / (n - 1)) * plotW;
  const yPos = (v: number) => {
    const span = yScaleMeta.max - yScaleMeta.min || 1;
    return padTop + ((yScaleMeta.max - v) / span) * plotH;
  };
  const zeroY = yPos(0);

  const xTickIndices = useMemo(() => {
    if (primary.length < 2) return [0];
    const count = Math.min(5, primary.length);
    return Array.from({ length: count }, (_, k) =>
      Math.round((k / (count - 1)) * (primary.length - 1))
    );
  }, [primary.length]);

  const { metaAttr } = useChartTelemetry({
    id,
    kind: "lp_replay",
    title,
    width,
    height,
    series_count: showFeeAndLvr ? 3 : secondary ? 2 : 1,
    x_ticks: xTickIndices.map((idx) => (primary[idx] ? formatDateShort(primary[idx]!.ts) : "")),
    y_ticks: yScaleMeta.ticks,
    is_nice_y_ticks: yScaleMeta.isNice,
    unit: "usd",
  });

  if (primary.length < 2) {
    return (
      <div className="tp-plot-well" data-craft-chart-meta={metaAttr} data-chart-id={id}>
        <p style={{ fontSize: 13, color: "var(--tp-ink-muted)" }}>
          Hourly OHLCV replay series is unavailable for this pool in the golden snapshot.
        </p>
      </div>
    );
  }

  const buildPath = (pts: readonly ReplaySeriesPoint[], pick: (p: ReplaySeriesPoint) => number) =>
    pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${xPos(i).toFixed(2)},${yPos(pick(p)).toFixed(2)}`)
      .join(" ");

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const frac = Math.min(1, Math.max(0, (svgX - padLeft) / plotW));
    setHoverIdx(Math.round(frac * (primary.length - 1)));
  };

  const active = hoverIdx !== null ? primary[hoverIdx] : primary[primary.length - 1];
  const activeSec =
    secondary && hoverIdx !== null
      ? secondary[Math.min(hoverIdx, secondary.length - 1)]
      : secondary?.[secondary.length - 1];

  const legendItems = showFeeAndLvr
    ? [
        { label: "Cum. Net LP Fees", color: "#1C5FB8", kind: "line" as const },
        { label: "Cum. Continuous LVR Drag", color: "#861C0B", kind: "line" as const },
        { label: "Net (Fees - LVR)", color: "#1B2128", kind: "line" as const },
      ]
    : [
        { label: primaryLabel, color: "#1C5FB8", kind: "line" as const },
        ...(secondaryLabel ? [{ label: secondaryLabel, color: "#1B2128", kind: "line" as const }] : []),
      ];

  return (
    <div className="tp-plot-well" data-craft-chart-meta={metaAttr} data-chart-id={id}>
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
        <InlineLegendRow items={legendItems} />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }} className="tp-num">
          {primary.length} hourly bars (USD)
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          onMouseMove={onMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={title}
        >
          {yScaleMeta.ticks.map((tick) => {
            const y = yPos(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke={tick === 0 ? "#1B2128" : "#B8C2CA"}
                  strokeWidth={tick === 0 ? 1.4 : 1}
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize={12} fill="#333C45">
                  {tick === 0 ? "$0" : `${tick < 0 ? "-" : "+"}$${Math.abs(tick).toLocaleString("en-US")}`}
                </text>
              </g>
            );
          })}

          {xTickIndices.map((idx) => {
            const pt = primary[idx];
            if (!pt) return null;
            const x = xPos(idx);
            return (
              <text key={idx} x={x} y={padTop + plotH + 22} textAnchor="middle" fontSize={12} fill="#333C45">
                {formatDateShort(pt.ts)}
              </text>
            );
          })}

          {showFeeAndLvr ? (
            <>
              <path d={buildPath(primary, (p) => p.feeUsd)} fill="none" stroke="#1C5FB8" strokeWidth={2.2} />
              <path d={buildPath(primary, (p) => -p.lvrUsd)} fill="none" stroke="#861C0B" strokeWidth={2.1} />
              <path d={buildPath(primary, (p) => p.netUsd)} fill="none" stroke="#1B2128" strokeWidth={2.6} />
            </>
          ) : (
            <>
              <path
                d={`${buildPath(primary, (p) => p.netUsd)} L${xPos(primary.length - 1).toFixed(2)},${zeroY.toFixed(2)} L${xPos(0).toFixed(2)},${zeroY.toFixed(2)} Z`}
                fill="rgba(28, 95, 184, 0.09)"
              />
              <path d={buildPath(primary, (p) => p.netUsd)} fill="none" stroke="#1C5FB8" strokeWidth={2.5} />
              {secondary && secondary.length >= 2 && (
                <path d={buildPath(secondary, (p) => p.netUsd)} fill="none" stroke="#1B2128" strokeWidth={2.25} />
              )}
            </>
          )}

          {hoverIdx !== null && active && (
            <line
              x1={xPos(hoverIdx)}
              y1={padTop}
              x2={xPos(hoverIdx)}
              y2={padTop + plotH}
              stroke="#101419"
              strokeWidth={1}
            />
          )}
        </svg>

        {active && hoverIdx !== null && (
          <div className="tp-chart-tooltip" style={{ top: 8, right: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{formatUtcShort(active.ts)} UTC</div>
            {showFeeAndLvr ? (
              <>
                <div className="tp-num">Fees: +{formatUsd(active.feeUsd)}</div>
                <div className="tp-num">LVR Drag: -{formatUsd(active.lvrUsd)}</div>
                <div className="tp-num">Net: {formatUsd(active.netUsd)}</div>
              </>
            ) : (
              <>
                <div className="tp-num">
                  {primaryLabel}: {formatUsd(active.netUsd)}
                </div>
                {activeSec && secondaryLabel && (
                  <div className="tp-num">
                    {secondaryLabel}: {formatUsd(activeSec.netUsd)}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
