import { useMemo, useState } from "react";
import type { PoolDetail } from "../api/types";
import { InlineLegendRow } from "../components/InlineLegendChip";
import { formatBps, formatFixedHalfUp, formatNum, formatPoolLabel, formatUsd } from "../lib/format";
import { heckbertTicks } from "../lib/heckbert";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface BasisWaterfallChartProps {
  pools: readonly PoolDetail[];
  displayMode?: "both" | "raw" | "ui";
  compact?: boolean;
  onSelectPool?: (address: string) => void;
}

export function BasisWaterfallChart({
  pools,
  displayMode = "both",
  compact = false,
  onSelectPool,
}: BasisWaterfallChartProps) {
  const [hoveredAddr, setHoveredAddr] = useState<string | null>(null);

  const xstockPools = useMemo(() => {
    return pools
      .filter((p) => p.category === "xstock" && p.raw_basis_bps !== null && p.true_ui_basis_bps !== null)
      .sort((a, b) => (b.phantom_basis_bps ?? 0) - (a.phantom_basis_bps ?? 0) || (b.raw_basis_bps ?? 0) - (a.raw_basis_bps ?? 0));
  }, [pools]);

  const yScaleMeta = useMemo(() => {
    const vals: number[] = [0];
    for (const p of xstockPools) {
      if (displayMode !== "ui" && p.raw_basis_bps !== null) vals.push(p.raw_basis_bps);
      if (displayMode !== "raw" && p.true_ui_basis_bps !== null) vals.push(p.true_ui_basis_bps);
    }
    return heckbertTicks(Math.min(...vals), Math.max(...vals), 6, {
      includeZero: true,
      paddingFrac: 0.12,
    });
  }, [xstockPools, displayMode]);

  const width = 760;
  const height = compact ? 320 : 370;
  const padTop = 30;
  const padBottom = 56;
  const padLeft = 64;
  const padRight = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yPos = (val: number) => {
    const span = yScaleMeta.max - yScaleMeta.min || 1;
    return padTop + ((yScaleMeta.max - val) / span) * plotH;
  };
  const zeroY = yPos(0);

  const { metaAttr } = useChartTelemetry({
    id: compact ? "hero-xstock-basis" : "xstocks-basis-waterfall",
    kind: "basis_waterfall",
    title: "Token-2022 Raw DEX vs Scaled-UI Adjusted Basis (bps)",
    width,
    height,
    series_count: displayMode === "both" ? 2 : 1,
    x_ticks: xstockPools.map((p) => p.base_token.symbol),
    y_ticks: yScaleMeta.ticks,
    is_nice_y_ticks: yScaleMeta.isNice,
    unit: "bps",
  });

  const colW = xstockPools.length > 0 ? plotW / xstockPools.length : plotW;
  const hovered = xstockPools.find((p) => p.address === hoveredAddr) ?? null;

  return (
    <div
      className="tp-plot-well tp-anim-shutter"
      data-craft-chart-meta={metaAttr}
      data-chart-id={compact ? "hero-xstock-basis" : "xstocks-basis-waterfall"}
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
            { label: "Raw DEX Basis (m > 1)", color: "#C43E22", kind: "block" },
            { label: "Unadjusted (m = 1.000)", color: "#5C656E", kind: "block" },
            { label: "True Scaled-UI Basis", color: "#104386", kind: "block" },
            { label: "Multiplier Phantom Shift", color: "#101419", kind: "line" },
          ]}
        />
        <span style={{ fontSize: 12, color: "var(--tp-vermilion)", fontWeight: 600 }}>
          NVDAx flips +20.30 to -7.88 bps
        </span>
      </div>

      <div style={{ position: "relative" }}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="tp-chart-svg"
          role="img"
          aria-label="Bar waterfall comparing raw DEX basis against Token-2022 scaled-UI adjusted basis for six Solana xStock pools, highlighting NVDAx flipping sign from +20.30 to -7.88 bps."
        >
          {/* Y-axis nice ticks */}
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
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={12}
                  fontWeight={isZero ? 700 : 400}
                  fill="#333C45"
                >
                  {tick > 0 ? `+${tick}` : String(tick)}
                </text>
              </g>
            );
          })}

          <text
            x={16}
            y={padTop + plotH / 2}
            transform={`rotate(-90 16 ${padTop + plotH / 2})`}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="#333C45"
          >
            Basis vs CoinGecko Spot (bps)
          </text>

          {xstockPools.map((pool, i) => {
            const rawBps = pool.raw_basis_bps ?? 0;
            const uiBps = pool.true_ui_basis_bps ?? 0;
            const phantom = pool.phantom_basis_bps ?? 0;
            const isFlip = rawBps > 0 && uiBps < 0;
            const cx = padLeft + i * colW + colW / 2;
            const barW = displayMode === "both" ? Math.min(34, colW * 0.28) : Math.min(44, colW * 0.42);
            const rawX = displayMode === "both" ? cx - barW - 3 : cx - barW / 2;
            const uiX = displayMode === "both" ? cx + 3 : cx - barW / 2;

            const rawTop = Math.min(zeroY, yPos(rawBps));
            const rawH = Math.max(2, Math.abs(yPos(rawBps) - zeroY));
            const uiTop = Math.min(zeroY, yPos(uiBps));
            const uiH = Math.max(2, Math.abs(yPos(uiBps) - zeroY));
            const shortLbl = formatPoolLabel(pool.label).replace("/USDC", "");

            return (
              <g
                key={pool.address}
                style={{ cursor: onSelectPool ? "pointer" : "default" }}
                onMouseEnter={() => setHoveredAddr(pool.address)}
                onMouseLeave={() => setHoveredAddr(null)}
                onClick={() => onSelectPool?.(pool.address)}
              >
                <rect
                  x={padLeft + i * colW + 4}
                  y={padTop - 8}
                  width={colW - 8}
                  height={plotH + 12}
                  fill={
                    hoveredAddr === pool.address
                      ? "rgba(16, 67, 134, 0.08)"
                      : isFlip
                        ? "rgba(134, 28, 11, 0.06)"
                        : "transparent"
                  }
                />

                {isFlip && (
                  <text
                    x={cx}
                    y={padTop + 14}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight={700}
                    letterSpacing="0.06em"
                    fill="#861C0B"
                  >
                    SIGN FLIP
                  </text>
                )}

                {displayMode !== "ui" && (
                  <g>
                    <rect
                      x={rawX}
                      y={rawTop}
                      width={barW}
                      height={rawH}
                      rx={2}
                      fill={phantom > 0 ? "#C43E22" : "#5C656E"}
                    />
                    <text
                      x={rawX + barW / 2}
                      y={rawBps >= 0 ? rawTop - 6 : rawTop + rawH + 13}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight={600}
                      fill={phantom > 0 ? "#861C0B" : "#1F2933"}
                    >
                      {formatFixedHalfUp(rawBps, 1, true)}
                    </text>
                  </g>
                )}

                {displayMode !== "raw" && (
                  <g>
                    <rect
                      x={uiX}
                      y={uiTop}
                      width={barW}
                      height={uiH}
                      rx={2}
                      fill="#104386"
                    />
                    <text
                      x={uiX + barW / 2}
                      y={uiBps >= 0 ? uiTop - 6 : uiTop + uiH + 14}
                      textAnchor="middle"
                      fontSize={12}
                      fontWeight={700}
                      fill="#104386"
                    >
                      {formatFixedHalfUp(uiBps, 1, true)}
                    </text>
                  </g>
                )}

                {/* Connecting slope hairline when both visible & multiplier > 1 */}
                {displayMode === "both" && phantom > 0 && (
                  <line
                    x1={rawX + barW}
                    y1={yPos(rawBps)}
                    x2={uiX}
                    y2={yPos(uiBps)}
                    stroke="#101419"
                    strokeWidth={1.6}
                  />
                )}

                {/* X-axis label — full "bps" unit & consistent numeric shift on NVDAx */}
                <text
                  x={cx}
                  y={height - 26}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={isFlip ? 700 : 600}
                  fill={isFlip ? "#861C0B" : "#101419"}
                >
                  {shortLbl}
                </text>
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={isFlip ? 600 : 400}
                  fill={isFlip ? "#861C0B" : "#1F2933"}
                >
                  {phantom > 0 ? `-${formatFixedHalfUp(phantom, 1)} bps` : "m = 1.000"}
                </text>
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="tp-chart-tooltip" style={{ top: 8, right: 8 }}>
            <div style={{ fontWeight: 700, marginBottom: 3 }}>{formatPoolLabel(hovered.label)}</div>
            <div className="tp-num">Raw DEX: {formatUsd(hovered.price_usd)}</div>
            <div className="tp-num">UI-Adjusted: {formatUsd(hovered.ui_adjusted_price_usd)}</div>
            <div className="tp-num">CG Spot Ref: {formatUsd(hovered.cg_spot_ref_usd)}</div>
            <div className="tp-num">
              Multiplier: {formatNum(hovered.scaled_ui_multiplier ?? 1, 6)}x
            </div>
            <div className="tp-num">
              Raw / UI: {formatBps(hovered.raw_basis_bps, 2, true)} /{" "}
              {formatBps(hovered.true_ui_basis_bps, 2, true)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
