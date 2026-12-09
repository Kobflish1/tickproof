/**
 * Deterministic Token-2022 mint extension byte-anatomy diagram (plain English labels, zero jargon).
 * Exact byte lengths come directly from the pinned mainnet golden snapshot for Backed xStocks.
 */
export function Token2022AnatomySvg() {
  const segments = [
    { label: "Base SPL Mint", range: "0..81", size: "82 B", color: "#1B2128", desc: "Authorities, supply, decimals" },
    { label: "Padding", range: "82..164", size: "83 B", color: "#808A93", desc: "Account alignment buffer" },
    { label: "Account Type", range: "165", size: "1 B", color: "#4E422E", desc: "Mint marker (value = 1)" },
    { label: "Scaled-UI Multiplier", range: "TLV", size: "56 B", color: "#104386", desc: "Corporate-action rebase factor" },
    { label: "Pausable Mint", range: "TLV", size: "33 B", color: "#861C0B", desc: "Issuer emergency halt boolean" },
    { label: "Permanent Delegate", range: "TLV", size: "32 B", color: "#4E422E", desc: "Regulated issuer authority" },
    { label: "Transfer Hook", range: "TLV", size: "64 B", color: "#1F2933", desc: "Unassigned compliance hook slot" },
  ] as const;

  const vw = 384;
  const rowStride = 31;
  const boxH = 26;
  const startY = 21;
  const vh = startY + segments.length * rowStride + 2;

  return (
    <div className="tp-plot-well" style={{ padding: "10px 12px" }}>
      <div className="tp-kicker" style={{ marginBottom: 6 }}>
        Token-2022 Mint Byte Anatomy
      </div>
      <svg
        viewBox={`0 0 ${vw} ${vh}`}
        className="tp-chart-svg"
        role="img"
        aria-label="Diagram of a Solana Token-2022 mint account showing 82-byte base mint, 1-byte account type at offset 165, and extension stream starting at byte 166 including scaled-UI multiplier (56 bytes), pausable mint (33 bytes), permanent delegate (32 bytes), and transfer hook (64 bytes, unassigned program)."
      >
        <text x={1} y={13} fontSize={12} fontWeight={600} fill="#1F2933">
          Offset 0 to 166+ TLV Stream (676 B SPYx mint)
        </text>

        {segments.map((seg, i) => {
          const y = startY + i * rowStride;
          const isExtension = seg.range === "TLV";
          const rx = isExtension ? 15 : 1;
          const rw = vw - rx - 2;
          return (
            <g key={seg.label}>
              <rect
                x={rx}
                y={y}
                width={rw}
                height={boxH}
                rx={3}
                fill="#EAEFF2"
                stroke="#808A93"
                strokeWidth={1}
              />
              <rect
                x={rx}
                y={y}
                width={8}
                height={boxH}
                rx={1}
                fill={seg.color}
              />
              <text
                x={rx + 15}
                y={y + 11.5}
                fontSize={12}
                fontWeight={700}
                fill="#101419"
              >
                {seg.label}
              </text>
              <text
                x={rx + 15}
                y={y + 22.5}
                fontSize={11}
                fill="#1F2933"
              >
                {seg.desc}
              </text>
              <text
                x={vw - 12}
                y={y + 16.5}
                textAnchor="end"
                fontSize={12}
                fontWeight={700}
                className="tp-svg-mono"
                fill={seg.color}
              >
                {seg.size}
              </text>
            </g>
          );
        })}

        {/* Vertical bracket line connecting TLV stream from byte 166 */}
        <line x1={6} y1={startY + 3 * rowStride + 8} x2={6} y2={startY + 6 * rowStride + boxH - 8} stroke="#104386" strokeWidth={2} />
        <line x1={6} y1={startY + 3 * rowStride + 8} x2={13} y2={startY + 3 * rowStride + 8} stroke="#104386" strokeWidth={2} />
        <line x1={6} y1={startY + 6 * rowStride + boxH - 8} x2={13} y2={startY + 6 * rowStride + boxH - 8} stroke="#104386" strokeWidth={2} />
      </svg>
      <p style={{ fontSize: 12, lineHeight: 1.38, color: "var(--tp-ink-muted)", marginTop: 6 }}>
        TLV extensions begin at byte <span className="tp-mono">166</span> (alongside confidential
        transfer, default state, and metadata records). Raw DEX price divides by the active
        scaled-UI multiplier.
      </p>
    </div>
  );
}
