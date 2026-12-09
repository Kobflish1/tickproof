import { useState } from "react";
import type { PoolProtocol } from "../api/types";
import { useChartTelemetry } from "../telemetry/chartRegistry";

interface FieldSlice {
  name: string;
  offset: number;
  bytes: number;
  role: "disc" | "price" | "liq" | "mint" | "fee" | "pad";
  note: string;
}

interface ProtocolLayout {
  id: PoolProtocol;
  name: string;
  totalBytes: number;
  discriminator: string;
  formula: string;
  slices: readonly FieldSlice[];
}

const LAYOUTS: readonly ProtocolLayout[] = [
  {
    id: "raydium_clmm",
    name: "Raydium CLMM",
    totalBytes: 1544,
    discriminator: "f7ede3f5d7c3de46",
    formula: "net = trade_ppm * (1,000,000 - proto_ppm - fund_ppm) / 10^8",
    slices: [
      { name: "Disc", offset: 0, bytes: 8, role: "disc", note: "Anchor 8-byte account discriminator f7ede3f5d7c3de46" },
      { name: "AmmConfig + Mints", offset: 9, bytes: 128, role: "mint", note: "bump, amm_config pubkey (external fee PDA), pool_creator, mint0, mint1" },
      { name: "Vaults + Decimals", offset: 137, bytes: 98, role: "pad", note: "vault0, vault1, observation_key, mint0/mint1 decimals, tick_spacing" },
      { name: "Liquidity u128", offset: 237, bytes: 16, role: "liq", note: "Active u128 raw liquidity L at tick_current" },
      { name: "sqrtPriceX64", offset: 253, bytes: 16, role: "price", note: "Q64.64 fixed-point sqrt(atomic1 / atomic0)" },
      { name: "Tick + Fee Growth", offset: 269, bytes: 120, role: "fee", note: "tick_current (i32), fee growth globals, protocol/fund fees owed" },
      { name: "Rewards + Bitmap", offset: 389, bytes: 1155, role: "pad", note: "Reward infos, tick_array_bitmap (16 x u64), reserved alignment" },
    ],
  },
  {
    id: "orca_whirlpool",
    name: "Orca Whirlpool",
    totalBytes: 653,
    discriminator: "3f95d10ce1806309",
    formula: "net = fee_ppm * (10,000 - proto_bps) / 10^6",
    slices: [
      { name: "Disc", offset: 0, bytes: 8, role: "disc", note: "Anchor 8-byte account discriminator 3f95d10ce1806309" },
      { name: "Config + Fees", offset: 8, bytes: 41, role: "fee", note: "whirlpools_config, bump, tick_spacing, inline fee_rate (ppm) & protocol_fee_rate (bps)" },
      { name: "Liquidity u128", offset: 49, bytes: 16, role: "liq", note: "Active u128 raw liquidity L" },
      { name: "sqrtPriceX64", offset: 65, bytes: 16, role: "price", note: "Q64.64 fixed-point sqrt(atomic1 / atomic0)" },
      { name: "tick_current", offset: 81, bytes: 20, role: "pad", note: "i32 tick index and protocol fee owed" },
      { name: "Mints + Vaults", offset: 101, bytes: 160, role: "mint", note: "token_mint_a, token_vault_a, token_mint_b, token_vault_b, fee growth" },
      { name: "Rewards", offset: 261, bytes: 392, role: "pad", note: "Three WhirlpoolRewardInfo slots and padding" },
    ],
  },
  {
    id: "meteora_dlmm",
    name: "Meteora DLMM",
    totalBytes: 904,
    discriminator: "210b3162b565b10d",
    formula: "net = (base + variable_decayed) * (10,000 - proto_share) / 10,000",
    slices: [
      { name: "Disc", offset: 0, bytes: 8, role: "disc", note: "Anchor 8-byte LbPair discriminator 210b3162b565b10d" },
      { name: "Static Fee Params", offset: 8, bytes: 32, role: "fee", note: "base_factor, filter_period, decay_period, reduction_factor, power_factor @34" },
      { name: "Var Fee Accum", offset: 40, bytes: 32, role: "liq", note: "volatility_accumulator, volatility_reference, last_update_timestamp" },
      { name: "active_id + step", offset: 76, bytes: 12, role: "price", note: "active_id (i32, e.g. -2916) and bin_step (u16, e.g. 10 bps)" },
      { name: "Mints + Reserves", offset: 88, bytes: 128, role: "mint", note: "token_x_mint, token_y_mint, reserve_x, reserve_y" },
      { name: "Oracle + Bitmap", offset: 216, bytes: 688, role: "pad", note: "Protocol fee, oracle pubkey, bin_array_bitmap, reward slots" },
    ],
  },
];

const ROLE_COLORS: Record<FieldSlice["role"], string> = {
  disc: "#1B2128",
  price: "#104386",
  liq: "#1C5FB8",
  fee: "#861C0B",
  mint: "#4E422E",
  pad: "#B0BAC2",
};

interface ProtocolByteMapChartProps {
  activeProtocol: PoolProtocol;
}

export function ProtocolByteMapChart({ activeProtocol }: ProtocolByteMapChartProps) {
  const [hovered, setHovered] = useState<{ proto: string; slice: FieldSlice } | null>(null);

  const width = 760;
  const height = 248;
  const padLeft = 144;
  const padRight = 84;
  const plotW = width - padLeft - padRight;
  const maxBytes = 1600;
  const xTicks = [0, 400, 800, 1200, 1600];

  const { metaAttr } = useChartTelemetry({
    id: "protocol-rpc-bytemap",
    kind: "protocol_bytemap",
    title: "Solana Binary RPC Account Layouts (Bytes)",
    width,
    height,
    series_count: 3,
    x_ticks: xTicks,
    y_ticks: xTicks,
    is_nice_y_ticks: true,
    unit: "bytes",
  });

  return (
    <div
      className="tp-plot-well"
      data-craft-chart-meta={metaAttr}
      data-chart-id="protocol-rpc-bytemap"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          marginBottom: 8,
          fontSize: 12,
        }}
      >
        <div className="tp-legend-row">
          {[
            { label: "Discriminator", color: ROLE_COLORS.disc },
            { label: "Price / active_id", color: ROLE_COLORS.price },
            { label: "Liquidity / Vol", color: ROLE_COLORS.liq },
            { label: "Fee Params", color: ROLE_COLORS.fee },
            { label: "Mints / Vaults", color: ROLE_COLORS.mint },
            { label: "Bitmap / Other", color: ROLE_COLORS.pad },
          ].map((it) => (
            <span key={it.label} className="tp-legend-chip">
              <span className="tp-legend-swatch-block" style={{ backgroundColor: it.color }} />
              <span>{it.label}</span>
            </span>
          ))}
        </div>
        <span style={{ color: "var(--tp-ink-muted)" }}>
          Hover any byte slice for offset notes
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="tp-chart-svg"
        role="img"
        aria-label="Comparison of Solana binary RPC account byte layouts for Raydium CLMM 1544 bytes, Orca Whirlpool 653 bytes, and Meteora DLMM 904 bytes."
      >
        {xTicks.map((b) => {
          const x = padLeft + (b / maxBytes) * plotW;
          return (
            <g key={b}>
              <line x1={x} y1={16} x2={x} y2={208} stroke="#B8C2CA" strokeWidth={1} />
              <text x={x} y={228} textAnchor="middle" fontSize={12} fill="#333C45">
                {b} B
              </text>
            </g>
          );
        })}

        {LAYOUTS.map((layout, idx) => {
          const y = 26 + idx * 60;
          const barH = 26;
          const isCurrent = layout.id === activeProtocol;

          // Ensure narrow critical slices stay visible (>= 12px) while preserving exact proportional end
          const totalPx = (layout.totalBytes / maxBytes) * plotW;
          let cursor = padLeft;

          return (
            <g key={layout.id}>
              {isCurrent && (
                <rect
                  x={2}
                  y={y - 8}
                  width={width - 4}
                  height={50}
                  rx={3}
                  fill="rgba(16, 67, 134, 0.08)"
                  stroke="#104386"
                  strokeWidth={1}
                />
              )}
              <text
                x={padLeft - 10}
                y={y + 12}
                textAnchor="end"
                fontSize={12}
                fontWeight={isCurrent ? 700 : 600}
                fill={isCurrent ? "#104386" : "#101419"}
              >
                {layout.name}
              </text>
              <text
                x={padLeft - 10}
                y={y + 27}
                textAnchor="end"
                fontSize={12}
                className="tp-svg-mono"
                fill="#333C45"
              >
                {layout.discriminator.slice(0, 8)}...
              </text>

              {layout.slices.map((sl, sIdx) => {
                const isLast = sIdx === layout.slices.length - 1;
                const rawW = (sl.bytes / layout.totalBytes) * totalPx;
                const w = isLast
                  ? Math.max(8, padLeft + totalPx - cursor)
                  : Math.max(10, rawW);
                const sx = cursor;
                cursor += w;
                return (
                  <rect
                    key={sl.name}
                    x={sx}
                    y={y}
                    width={Math.max(2, w - 1)}
                    height={barH}
                    fill={ROLE_COLORS[sl.role]}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={() => setHovered({ proto: layout.name, slice: sl })}
                    onMouseLeave={() => setHovered(null)}
                  />
                );
              })}

              <text
                x={padLeft + totalPx + 8}
                y={y + 17}
                fontSize={12}
                fontWeight={700}
                fill={isCurrent ? "#104386" : "#101419"}
              >
                {layout.totalBytes.toLocaleString("en-US")} B
              </text>
              <text x={padLeft} y={y + 39} fontSize={12} fill="#333C45">
                {layout.formula}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        style={{
          marginTop: 8,
          paddingTop: 8,
          borderTop: "1px solid var(--tp-rule-soft)",
          fontSize: 12.5,
          minHeight: 24,
          color: "var(--tp-ink)",
        }}
      >
        {hovered ? (
          <span>
            <strong>{hovered.proto}</strong>{" "}
            <span className="tp-mono">
              @{hovered.slice.offset} (+{hovered.slice.bytes} B)
            </span>{" "}
            {hovered.slice.name}: {hovered.slice.note}
          </span>
        ) : (
          <span style={{ color: "var(--tp-ink-muted)" }}>
            All 9 flagship pools decoded directly from raw Solana Mainnet RPC account bytes (zero
            third-party fee assumptions).
          </span>
        )}
      </div>
    </div>
  );
}
