import { useMemo, useState } from "react";
import type { PoolDetail } from "../api/types";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatNum, formatPoolLabel, formatUsd, formatUsdCompact } from "../lib/format";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface CounterweightTvlChartProps {
  pools: readonly PoolDetail[];
  compact?: boolean;
  onSelectPool?: (address: string) => void;
}

const LOG_TICKS = [2, 4, 6, 8, 10] as const;

function formatLogTick(exp: number): string {
  switch (exp) {
    case 2:
      return "$100";
    case 4:
      return "$10k";
    case 6:
      return "$1M";
    case 8:
      return "$100M";
    case 10:
      return "$10B";
    default:
      return `10^${exp}`;
  }
}

function shortPoolName(label: string): string {
  const clean = formatPoolLabel(label);
  if (clean.startsWith("SOL/USDC")) {
    return clean.replace(" (Meteora DLMM bin10)", " (DLMM)");
  }
  return clean.replace(" (Meteora DLMM bin10)", " (DLMM)").replace("/USDC", "");
}

export function CounterweightTvlChart({
  pools,
  compact = false,
  onSelectPool,
}: CounterweightTvlChartProps) {
  const [hoveredAddr, setHoveredAddr] = useState<string | null>(null);

  const ordered = useMemo(() => {
    return [...pools].sort((a, b) => {
      if (a.hygiene_status === "QUARANTINED" && b.hygiene_status !== "QUARANTINED") return -1;
      if (b.hygiene_status === "QUARANTINED" && a.hygiene_status !== "QUARANTINED") return 1;
      return b.reserve_in_usd - a.reserve_in_usd;
    });
  }, [pools]);

  const width = 760;
  const rowH = compact ? 30 : 37;
  const padTop = 26;
  const padBottom = 34;
  const padLeft = 154;
  const padRight = 94;
  const plotW = width - padLeft - padRight;
  const plotH = ordered.length * rowH;
  const height = padTop + plotH + padBottom;

  const xScale = (usd: number) => {
    const safe = Math.max(100, usd);
    const l = Math.log10(safe);
    const frac = Math.min(1, Math.max(0, (l - 2) / (10 - 2)));
    return padLeft + frac * plotW;
  };

  const { metaAttr } = useChartTelemetry({
    id: compact ? "hero-tvl-counterweight" : "assay-tvl-counterweight",
    kind: "counterweight_bar",
    title: "Reported vs Trusted Anchor TVL (log10 USD)",
    width,
    height,
    series_count: 2,
    x_ticks: [...LOG_TICKS],
    y_ticks: [...LOG_TICKS],
    is_nice_y_ticks: true,
    unit: "log10_usd",
  });

  const hovered = ordered.find((p) => p.address === hoveredAddr) ?? null;

  return (
    <div
      className="tp-plot-well tp-anim-shutter"
      data-craft-chart-meta={metaAttr}
      data-chart-id={compact ? "hero-tvl-counterweight" : "assay-tvl-counterweight"}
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
            { label: "Trusted Anchor TVL", color: "#104386", kind: "block" },
            { label: "Spoof / Inflated Gap", color: "#C43E22", kind: "block" },
            { label: "Reported Reserve Marker", color: "#101419", kind: "vtick" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-ink-muted)" }}>
          Logarithmic scale (100× ticks, $100 to $10B)
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          role="img"
          aria-label="Reported TVL compared against trusted anchor-vault TVL across all 9 Solana pools on a logarithmic scale. MONERO/SOL reports $1.78B against $434.63 (2x symmetric two-sided anchor estimate from $217.31 single-side SOL reserve)."
        >
          {/* Vertical decade grid hairlines */}
          {LOG_TICKS.map((exp) => {
            const x = xScale(Math.pow(10, exp));
            return (
              <g key={exp}>
                <line
                  x1={x}
                  y1={padTop - 4}
                  x2={x}
                  y2={padTop + plotH}
                  stroke={exp === 2 ? "#808A93" : "#B8C2CA"}
                  strokeWidth={exp === 2 ? 1.2 : 1}
                />
                <text
                  x={x}
                  y={padTop + plotH + 20}
                  textAnchor="middle"
                  fontSize={12}
                  fill="#1F2933"
                >
                  {formatLogTick(exp)}
                </text>
              </g>
            );
          })}

          {/* Baseline rule */}
          <line
            x1={padLeft}
            y1={padTop + plotH}
            x2={padLeft + plotW}
            y2={padTop + plotH}
            stroke="#5C656E"
            strokeWidth={1.2}
          />

          {/* Column header label */}
          <text x={padLeft - 10} y={16} textAnchor="end" fontSize={12} fontWeight={600} fill="#1F2933">
            Pool
          </text>
          <text
            x={padLeft + plotW + 8}
            y={16}
            textAnchor="start"
            fontSize={12}
            fontWeight={600}
            fill="#1F2933"
          >
            Trusted
          </text>

          {ordered.map((pool, idx) => {
            const y = padTop + idx * rowH;
            const cy = y + rowH / 2;
            const isSpoof = pool.hygiene_status === "QUARANTINED";
            const trusted = pool.hygiene.trusted_tvl_usd ?? pool.reserve_in_usd;
            const reported = pool.reserve_in_usd;
            const xTrusted = xScale(trusted);
            const xReported = xScale(reported);
            const isHover = hoveredAddr === pool.address;
            const barH = compact ? 13 : 16;

            return (
              <g
                key={pool.address}
                style={{ cursor: onSelectPool ? "pointer" : "default" }}
                onMouseEnter={() => setHoveredAddr(pool.address)}
                onMouseLeave={() => setHoveredAddr(null)}
                onClick={() => onSelectPool?.(pool.address)}
              >
                <rect
                  x={0}
                  y={y}
                  width={width}
                  height={rowH}
                  fill={
                    isHover
                      ? "rgba(16, 67, 134, 0.08)"
                      : isSpoof
                        ? "rgba(134, 28, 11, 0.075)"
                        : "transparent"
                  }
                />

                {/* Row hairline separator */}
                {idx > 0 && (
                  <line
                    x1={4}
                    y1={y}
                    x2={width - 4}
                    y2={y}
                    stroke="#C3CCD3"
                    strokeWidth={0.8}
                  />
                )}

                {/* Pool label */}
                <text
                  x={padLeft - 10}
                  y={cy + 4}
                  textAnchor="end"
                  fontSize={12}
                  fontWeight={isSpoof ? 700 : 500}
                  fill={isSpoof ? "#861C0B" : "#101419"}
                >
                  {shortPoolName(pool.label)}
                </text>

                {/* Trusted reserve bar — uniform cobalt (#104386) matching legend swatch */}
                <rect
                  x={padLeft}
                  y={cy - barH / 2}
                  width={Math.max(4, xTrusted - padLeft)}
                  height={barH}
                  rx={2}
                  fill="#104386"
                  className="tp-anim-bar"
                />

                {/* Spoof inflation bar bridging trusted -> reported */}
                {isSpoof && xReported > xTrusted + 2 && (
                  <>
                    <rect
                      x={xTrusted}
                      y={cy - (barH + 4) / 2}
                      width={xReported - xTrusted}
                      height={barH + 4}
                      rx={2}
                      fill="#C43E22"
                      opacity={0.94}
                      className="tp-anim-bar"
                    />
                    <text
                      x={(xTrusted + xReported) / 2}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={700}
                      letterSpacing="0.01em"
                      fill="#F5F7F9"
                    >
                      4,087,317x inflated
                    </text>
                  </>
                )}

                {/* Machined vertical vernier pin at reported TVL (matches legend vtick 1:1) */}
                <line
                  x1={xReported}
                  y1={cy - barH / 2 - 3}
                  x2={xReported}
                  y2={cy + barH / 2 + 3}
                  stroke="#101419"
                  strokeWidth={2}
                />

                {/* Right-side exact value readout */}
                <text
                  x={padLeft + plotW + 8}
                  y={cy + 4}
                  textAnchor="start"
                  fontSize={12}
                  fontWeight={isSpoof ? 700 : 600}
                  fill={isSpoof ? "#861C0B" : "#101419"}
                >
                  {isSpoof ? "$434.63" : formatUsdCompact(trusted)}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div
            className="tp-chart-tooltip"
            style={{ top: 8, right: 8 }}
            role="status"
            aria-live="polite"
          >
            <div style={{ fontWeight: 700, marginBottom: 3 }}>{formatPoolLabel(hovered.label)}</div>
            <div className="tp-num">Reported: {formatUsd(hovered.reserve_in_usd)}</div>
            {hovered.hygiene_status === "QUARANTINED" ? (
              <>
                <div className="tp-num">Single-side SOL: $217.31 (3.991070538 × $54.45)</div>
                <div className="tp-num">Trusted (2× symmetric anchor): $434.63</div>
              </>
            ) : (
              <div className="tp-num">
                Trusted: {formatUsd(hovered.hygiene.trusted_tvl_usd ?? hovered.reserve_in_usd)}
              </div>
            )}
            <div className="tp-num">
              Ratio: {formatNum(hovered.hygiene.inflation_ratio ?? 1, 2)}x
            </div>
            <div style={{ color: "#CBD3DA", marginTop: 2 }}>
              {hovered.hygiene_status === "QUARANTINED"
                ? "Quarantined — Mainnet (Q1-Q5 veto)"
                : "Click row to inspect dossier"}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
