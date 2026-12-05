import React, { useEffect, useMemo, useRef, useState } from "react";

/**
 * Measure container pixel width via ResizeObserver with a safe non-zero frame-0 fallback
 * so SVG charts render with exact 1:1 CSS pixels (preserving crisp >= 12px text at both
 * 1440×900 desktop and 390×844 mobile with zero ResizeObserver console warnings).
 */
export function useChartWidth(fallback = 580): {
  ref: React.RefObject<HTMLDivElement>;
  width: number;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next >= 220) {
        setWidth(next);
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { ref, width };
}

function niceTicks(minVal: number, maxVal: number, count = 5): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0];
  if (Math.abs(maxVal - minVal) < 1e-9) {
    const pad = Math.abs(minVal) > 0 ? Math.abs(minVal) * 0.1 : 1;
    minVal -= pad;
    maxVal += pad;
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(minVal + ((maxVal - minVal) * i) / (count - 1));
  }
  return out;
}

export interface LineSeriesDef {
  id: string;
  label: string;
  color: string;
  dashed?: boolean;
  areaFill?: string;
  strokeWidth?: number;
  values: number[];
}

export interface MultiLineChartProps {
  title?: string;
  ariaLabel: string;
  xLabels: string[];
  series: LineSeriesDef[];
  height?: number;
  yFormatter: (v: number) => string;
  zeroLine?: boolean;
  bandRange?: { lower: number; upper: number; label?: string; color?: string };
  vMarker?: { index: number; label: string; color?: string };
}

export function MultiLineChart({
  ariaLabel,
  xLabels,
  series,
  height = 285,
  yFormatter,
  zeroLine = true,
  bandRange,
  vMarker
}: MultiLineChartProps) {
  const { ref, width } = useChartWidth(560);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const isNarrow = width < 440;
  const padL = isNarrow ? 58 : 70;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = Math.max(100, width - padL - padR);
  const plotH = Math.max(80, height - padT - padB);
  const n = xLabels.length;

  const { yMin, yMax, ticks } = useMemo(() => {
    const all: number[] = [];
    for (const s of series) {
      for (const v of s.values) {
        if (Number.isFinite(v)) all.push(v);
      }
    }
    if (bandRange) {
      if (Number.isFinite(bandRange.lower)) all.push(bandRange.lower);
      if (Number.isFinite(bandRange.upper)) all.push(bandRange.upper);
    }
    if (zeroLine) all.push(0);
    if (all.length === 0) return { yMin: -1, yMax: 1, ticks: [-1, 0, 1] };
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    const span = hi - lo || Math.max(Math.abs(hi) * 0.1, 1);
    lo -= span * 0.08;
    hi += span * 0.08;
    return { yMin: lo, yMax: hi, ticks: niceTicks(lo, hi, 5) };
  }, [series, bandRange, zeroLine]);

  const xOf = (i: number) => (n <= 1 ? padL : padL + (i / (n - 1)) * plotW);
  const yOf = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;

  const xTickIndices = useMemo(() => {
    if (n <= 1) return n === 1 ? [0] : [];
    const maxTicks = isNarrow ? 3 : 5;
    const idxs: number[] = [];
    for (let k = 0; k < maxTicks; k++) {
      const idx = Math.round((k / (maxTicks - 1)) * (n - 1));
      if (!idxs.includes(idx)) idxs.push(idx);
    }
    return idxs;
  }, [n, isNarrow]);

  const handlePointer = (clientX: number, rect: DOMRect) => {
    if (n <= 0) return;
    const relX = clientX - rect.left - padL;
    const frac = Math.max(0, Math.min(1, relX / plotW));
    setHoverIdx(Math.round(frac * (n - 1)));
  };

  if (n === 0 || series.length === 0) {
    return (
      <div
        ref={ref}
        style={{ height }}
        className="tp-chart-shell flex items-center justify-center text-[13px] text-[#94A3B8]"
      >
        No data series available for selected pool.
      </div>
    );
  }

  const clampedHover = hoverIdx !== null ? Math.min(n - 1, Math.max(0, hoverIdx)) : null;
  const tooltipOnLeft = clampedHover !== null && xOf(clampedHover) > padL + plotW * 0.56;

  return (
    <div ref={ref} className="relative tp-chart-shell w-full select-none overflow-hidden">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={ariaLabel}
        className="block w-full"
        onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setHoverIdx(null)}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) handlePointer(t.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onTouchEnd={() => setHoverIdx(null)}
      >
        {/* Horizontal gridlines + Y labels (>= 12px!) */}
        {ticks.map((tv, i) => {
          const y = yOf(tv);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={padL + plotW}
                y1={y}
                y2={y}
                stroke="#1E293B"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
              >
                {yFormatter(tv)}
              </text>
            </g>
          );
        })}

        {/* Optional active CLMM range band */}
        {bandRange && (
          <g>
            <rect
              x={padL}
              y={Math.min(yOf(bandRange.upper), yOf(bandRange.lower))}
              width={plotW}
              height={Math.max(2, Math.abs(yOf(bandRange.lower) - yOf(bandRange.upper)))}
              fill={bandRange.color ?? "rgba(20, 184, 166, 0.13)"}
            />
            <line
              x1={padL}
              x2={padL + plotW}
              y1={yOf(bandRange.upper)}
              y2={yOf(bandRange.upper)}
              stroke="#14B8A6"
              strokeWidth="1.25"
              strokeDasharray="5 4"
            />
            <line
              x1={padL}
              x2={padL + plotW}
              y1={yOf(bandRange.lower)}
              y2={yOf(bandRange.lower)}
              stroke="#14B8A6"
              strokeWidth="1.25"
              strokeDasharray="5 4"
            />
          </g>
        )}

        {/* Zero reference line */}
        {zeroLine && yMin < 0 && yMax > 0 && (
          <line
            x1={padL}
            x2={padL + plotW}
            y1={yOf(0)}
            y2={yOf(0)}
            stroke="#475569"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
        )}

        {/* Optional vertical marker (e.g. crossover threshold) */}
        {vMarker && vMarker.index >= 0 && vMarker.index < n && (
          <g>
            <line
              x1={xOf(vMarker.index)}
              x2={xOf(vMarker.index)}
              y1={padT}
              y2={padT + plotH}
              stroke={vMarker.color ?? "#FBBF24"}
              strokeWidth="1.4"
              strokeDasharray="4 3"
            />
            <text
              x={Math.min(padL + plotW - 4, Math.max(padL + 4, xOf(vMarker.index) + 6))}
              y={padT + 14}
              textAnchor={xOf(vMarker.index) > padL + plotW * 0.72 ? "end" : "start"}
              fill={vMarker.color ?? "#FBBF24"}
              fontSize="12"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
            >
              {vMarker.label}
            </text>
          </g>
        )}

        {/* Optional area fills */}
        {series.map((s) => {
          if (!s.areaFill || s.values.length < 2) return null;
          const baseY = zeroLine && yMin <= 0 && yMax >= 0 ? yOf(0) : padT + plotH;
          const pts = s.values
            .map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
            .join(" ");
          const poly = `${xOf(0).toFixed(1)},${baseY.toFixed(1)} ${pts} ${xOf(s.values.length - 1).toFixed(1)},${baseY.toFixed(1)}`;
          return <polygon key={`area-${s.id}`} points={poly} fill={s.areaFill} />;
        })}

        {/* Lines */}
        {series.map((s) => {
          const d = s.values
            .map((v, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
            .join(" ");
          return (
            <path
              key={s.id}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={s.strokeWidth ?? 2}
              strokeDasharray={s.dashed ? "6 4" : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          );
        })}

        {/* X axis ticks (>= 12px!) */}
        {xTickIndices.map((idx) => {
          const anchor =
            idx === 0 ? "start" : idx === n - 1 ? "end" : "middle";
          return (
            <text
              key={`x-${idx}`}
              x={xOf(idx)}
              y={height - 10}
              textAnchor={anchor}
              fill="#CBD5E1"
              fontSize="12"
              fontFamily="IBM Plex Mono, monospace"
            >
              {xLabels[idx]}
            </text>
          );
        })}

        {/* Interactive Hover Crosshair */}
        {clampedHover !== null && (
          <g>
            <line
              x1={xOf(clampedHover)}
              x2={xOf(clampedHover)}
              y1={padT}
              y2={padT + plotH}
              stroke="#94A3B8"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {series.map((s) => {
              const v = s.values[clampedHover];
              if (v === undefined || !Number.isFinite(v)) return null;
              return (
                <circle
                  key={`dot-${s.id}`}
                  cx={xOf(clampedHover)}
                  cy={yOf(v)}
                  r="4"
                  fill={s.color}
                  stroke="#0B0F17"
                  strokeWidth="1.6"
                />
              );
            })}
          </g>
        )}
      </svg>

      {/* Floating Tooltip */}
      {clampedHover !== null && (
        <div
          className={`pointer-events-none absolute top-3 z-10 rounded-lg border border-[#2B3B54] bg-[#0B0F17]/95 px-3 py-2 shadow-xl text-[12px] font-mono-num min-w-[168px] ${
            tooltipOnLeft ? "left-3" : "right-3"
          }`}
        >
          <div className="text-[#F1F5F9] font-semibold mb-1 border-b border-[#1E293B] pb-1">
            {xLabels[clampedHover]}
          </div>
          {series.map((s) => {
            const v = s.values[clampedHover];
            return (
              <div key={s.id} className="flex items-center justify-between gap-3 py-0.5">
                <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  {s.label}
                </span>
                <span className="text-[#F1F5F9] font-medium">
                  {v !== undefined && Number.isFinite(v) ? yFormatter(v) : "—"}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface GroupedBarItem {
  category: string;
  bars: Array<{
    label: string;
    value: number;
    color: string;
    displayValue?: string;
  }>;
}

export function GroupedBarChart({
  ariaLabel,
  items,
  height = 250,
  yFormatter
}: {
  ariaLabel: string;
  items: GroupedBarItem[];
  height?: number;
  yFormatter: (v: number) => string;
}) {
  const { ref, width } = useChartWidth(560);
  const [hoverCat, setHoverCat] = useState<number | null>(null);

  const isNarrow = width < 440;
  const padL = isNarrow ? 54 : 66;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = Math.max(100, width - padL - padR);
  const plotH = Math.max(80, height - padT - padB);

  const { yMin, yMax, ticks } = useMemo(() => {
    const vals: number[] = [0];
    for (const it of items) {
      for (const b of it.bars) {
        if (Number.isFinite(b.value)) vals.push(b.value);
      }
    }
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const span = hi - lo || 1;
    if (lo < 0) lo -= span * 0.14;
    hi += span * 0.14;
    return { yMin: lo, yMax: hi, ticks: niceTicks(lo, hi, 5) };
  }, [items]);

  const yOf = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;
  const zeroY = yOf(0);
  const groupW = items.length > 0 ? plotW / items.length : plotW;

  return (
    <div ref={ref} className="relative tp-chart-shell w-full overflow-hidden">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block w-full">
        {ticks.map((tv, i) => {
          const y = yOf(tv);
          return (
            <g key={i}>
              <line x1={padL} x2={padL + plotW} y1={y} y2={y} stroke="#1E293B" strokeWidth="1" />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
              >
                {yFormatter(tv)}
              </text>
            </g>
          );
        })}

        <line
          x1={padL}
          x2={padL + plotW}
          y1={zeroY}
          y2={zeroY}
          stroke="#475569"
          strokeWidth="1.2"
        />

        {items.map((it, gi) => {
          const gx = padL + gi * groupW;
          const innerPad = Math.min(18, groupW * 0.18);
          const avail = Math.max(12, groupW - innerPad * 2);
          const gap = it.bars.length > 1 ? 5 : 0;
          const barW = Math.max(8, (avail - gap * (it.bars.length - 1)) / Math.max(1, it.bars.length));

          return (
            <g
              key={it.category}
              onMouseEnter={() => setHoverCat(gi)}
              onMouseLeave={() => setHoverCat(null)}
            >
              <rect
                x={gx}
                y={padT}
                width={groupW}
                height={plotH}
                fill={hoverCat === gi ? "rgba(56, 189, 248, 0.06)" : "transparent"}
              />
              {it.bars.map((b, bi) => {
                const bx = gx + innerPad + bi * (barW + gap);
                const yVal = yOf(b.value);
                const top = Math.min(yVal, zeroY);
                const bh = Math.max(2, Math.abs(zeroY - yVal));
                return (
                  <rect
                    key={`${it.category}-${b.label}`}
                    x={bx}
                    y={top}
                    width={barW}
                    height={bh}
                    rx="3"
                    fill={b.color}
                    fillOpacity={hoverCat === null || hoverCat === gi ? 0.92 : 0.5}
                  />
                );
              })}
              <text
                x={gx + groupW / 2}
                y={height - 10}
                textAnchor="middle"
                fill="#CBD5E1"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
              >
                {it.category}
              </text>
            </g>
          );
        })}
      </svg>

      {hoverCat !== null && items[hoverCat] && (
        <div className="pointer-events-none absolute top-2.5 right-3 z-10 rounded-lg border border-[#2B3B54] bg-[#0B0F17]/95 px-3 py-2 text-[12px] font-mono-num shadow-xl">
          <div className="text-[#F1F5F9] font-semibold mb-1 border-b border-[#1E293B] pb-1">
            {items[hoverCat]!.category}
          </div>
          {items[hoverCat]!.bars.map((b) => (
            <div key={b.label} className="flex items-center justify-between gap-3 py-0.5">
              <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: b.color }} />
                {b.label}
              </span>
              <span className="text-[#F1F5F9] font-medium">
                {b.displayValue ?? yFormatter(b.value)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function HistogramChart({
  ariaLabel,
  bins,
  height = 220
}: {
  ariaLabel: string;
  bins: Array<{ label: string; midPct: number; count: number; isTail95: boolean; isTail99: boolean }>;
  height?: number;
}) {
  const { ref, width } = useChartWidth(520);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = Math.max(100, width - padL - padR);
  const plotH = Math.max(80, height - padT - padB);

  const maxCount = Math.max(1, ...bins.map((b) => b.count));
  const yTicks = niceTicks(0, maxCount, 4).map((v) => Math.round(v));
  const bw = bins.length > 0 ? plotW / bins.length : plotW;

  if (bins.length === 0) {
    return (
      <div
        ref={ref}
        style={{ height }}
        className="tp-chart-shell flex items-center justify-center text-[13px] text-[#94A3B8]"
      >
        Insufficient daily bars to build empirical return histogram.
      </div>
    );
  }

  return (
    <div ref={ref} className="relative tp-chart-shell w-full overflow-hidden">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block w-full">
        {yTicks.map((tv, i) => {
          const y = padT + (1 - tv / maxCount) * plotH;
          return (
            <g key={i}>
              <line x1={padL} x2={padL + plotW} y1={y} y2={y} stroke="#1E293B" strokeWidth="1" />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
              >
                {tv}
              </text>
            </g>
          );
        })}

        {bins.map((b, i) => {
          const x = padL + i * bw + 2;
          const w = Math.max(4, bw - 4);
          const h = (b.count / maxCount) * plotH;
          const y = padT + plotH - h;
          const fill = b.isTail99 ? "#F43F5E" : b.isTail95 ? "#F59E0B" : "#38BDF8";
          const showLabel = i === 0 || i === Math.floor(bins.length / 2) || i === bins.length - 1;
          return (
            <g
              key={i}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <rect
                x={x}
                y={y}
                width={w}
                height={Math.max(b.count > 0 ? 3 : 0, h)}
                rx="2.5"
                fill={fill}
                fillOpacity={hoverIdx === null || hoverIdx === i ? 0.88 : 0.45}
              />
              {showLabel && (
                <text
                  x={x + w / 2}
                  y={height - 10}
                  textAnchor={i === 0 ? "start" : i === bins.length - 1 ? "end" : "middle"}
                  fill="#CBD5E1"
                  fontSize="12"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {b.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && bins[hoverIdx] && (
        <div className="pointer-events-none absolute top-2.5 right-3 z-10 rounded-lg border border-[#2B3B54] bg-[#0B0F17]/95 px-3 py-1.5 text-[12px] font-mono-num">
          <span className="text-[#CBD5E1]">Bin center {bins[hoverIdx]!.label}: </span>
          <span className="text-[#F1F5F9] font-semibold">{bins[hoverIdx]!.count} days</span>
        </div>
      )}
    </div>
  );
}
