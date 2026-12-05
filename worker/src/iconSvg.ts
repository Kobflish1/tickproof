import type { HygieneStatus, PoolDetail } from "./types.js";

/**
 * Strict XML 1.0 entity escaping + control-char stripping to eliminate SVG XSS (BR-16).
 */
export function escapeXml(raw: string): string {
  return String(raw)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const SVG_SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "public, max-age=120",
  "Access-Control-Allow-Origin": "*"
};

function statusPalette(status: HygieneStatus): { fg: string; bg: string; label: string } {
  switch (status) {
    case "QUARANTINED":
      return { fg: "#F43F5E", bg: "#2B111A", label: "QUARANTINED" };
    case "PAUSED_MINT_HALT":
      return { fg: "#F43F5E", bg: "#2B111A", label: "PAUSED MINT HALT" };
    case "ISSUER_REGULATED_RWA":
      return { fg: "#F59E0B", bg: "#291F0B", label: "REGULATED RWA (xSTOCK)" };
    case "WARN":
      return { fg: "#F59E0B", bg: "#291F0B", label: "ADVISORY WARN" };
    case "VERIFIED":
    default:
      return { fg: "#14B8A6", bg: "#0B2624", label: "VERIFIED POOL" };
  }
}

function fmtUsdCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0.00";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

/**
 * Render a 600x600 institutional TickProof Blink risk badge SVG using the locked
 * slate-navy (#0B0F17), alabaster (#F1F5F9), cobalt-cyan (#38BDF8), copper-gold (#F59E0B),
 * coral (#F43F5E), and teal (#14B8A6) palette (BR-01, BR-16).
 */
export function renderPoolRiskSvg(pool: PoolDetail | null, poolAddress: string): string {
  const safeAddr = escapeXml(poolAddress);
  const shortAddr = escapeXml(
    poolAddress.length > 16 ? `${poolAddress.slice(0, 8)}...${poolAddress.slice(-6)}` : poolAddress
  );

  const status: HygieneStatus = pool?.hygiene.status ?? "WARN";
  const pal = statusPalette(status);
  const rawPairTitle = pool ? `${pool.base_token.symbol} / ${pool.quote_token.symbol}` : "Solana Pool";
  const pairTitle = escapeXml(rawPairTitle.slice(0, 28));
  const pairAriaLabel = escapeXml(rawPairTitle.slice(0, 64));
  const dexName = escapeXml((pool?.dex_name ?? "On-Chain CLMM / DLMM").slice(0, 28));
  const feeText = escapeXml(
    pool?.net_lp_fee_bps !== null && pool?.net_lp_fee_bps !== undefined
      ? `${pool.net_lp_fee_bps.toFixed(2)} bps net LP`
      : "RPC fee pending"
  );
  const tvlText = escapeXml(pool ? fmtUsdCompact(pool.reserve_in_usd) : "N/A");
  const volText = escapeXml(pool ? fmtUsdCompact(pool.volume_24h_usd) : "N/A");
  const multVal = pool?.scaled_ui_multiplier;
  const multText = escapeXml(
    multVal && multVal !== 1
      ? `${multVal.toFixed(6)}x (+${((multVal - 1) * 10000).toFixed(1)} bps)`
      : "1.000000x (none)"
  );
  const flagLine = escapeXml(
    (pool && pool.hygiene_flags.length > 0
      ? pool.hygiene_flags.slice(0, 3).join(" · ")
      : "ZERO CRITICAL FLAGS"
    ).slice(0, 28)
  );
  const guardLine = escapeXml(
    status === "QUARANTINED" || status === "PAUSED_MINT_HALT"
      ? "SWAP EXECUTION BLOCKED (FAIL-CLOSED)"
      : "UNSIGNED SOLANA ACTION v2.2.1"
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600" role="img" aria-label="TickProof risk card for ${pairAriaLabel}">
  <rect width="600" height="600" rx="28" fill="#0B0F17"/>
  <rect x="20" y="20" width="560" height="560" rx="22" fill="#111827" stroke="#1E293B" stroke-width="2"/>
  <rect x="20" y="20" width="560" height="8" rx="4" fill="${pal.fg}"/>

  <!-- Brand Header -->
  <text x="52" y="84" fill="#38BDF8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" font-weight="700" letter-spacing="2">TICKPROOF</text>
  <text x="548" y="84" text-anchor="end" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14">ACTIONS v2.2.1</text>

  <!-- Status Pill -->
  <rect x="52" y="114" width="496" height="48" rx="10" fill="${pal.bg}" stroke="${pal.fg}" stroke-width="1.5"/>
  <circle cx="80" cy="138" r="7" fill="${pal.fg}"/>
  <text x="102" y="144" fill="${pal.fg}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="17" font-weight="700" letter-spacing="1">${escapeXml(pal.label)}</text>

  <!-- Pool Title -->
  <text x="52" y="224" fill="#F1F5F9" font-family="system-ui, -apple-system, sans-serif" font-size="42" font-weight="700">${pairTitle}</text>
  <text x="52" y="258" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16">${dexName} · ${shortAddr}</text>

  <!-- Metrics Grid -->
  <rect x="52" y="290" width="238" height="92" rx="12" fill="#0B0F17" stroke="#1E293B" stroke-width="1"/>
  <text x="72" y="320" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">REPORTED TVL</text>
  <text x="72" y="360" fill="#F1F5F9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="28" font-weight="700">${tvlText}</text>

  <rect x="310" y="290" width="238" height="92" rx="12" fill="#0B0F17" stroke="#1E293B" stroke-width="1"/>
  <text x="330" y="320" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">24H VOLUME</text>
  <text x="330" y="360" fill="#38BDF8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="28" font-weight="700">${volText}</text>

  <rect x="52" y="400" width="238" height="84" rx="12" fill="#0B0F17" stroke="#1E293B" stroke-width="1"/>
  <text x="72" y="428" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">ON-CHAIN LP FEE</text>
  <text x="72" y="462" fill="#14B8A6" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" font-weight="700">${feeText}</text>

  <rect x="310" y="400" width="238" height="84" rx="12" fill="#0B0F17" stroke="#1E293B" stroke-width="1"/>
  <text x="330" y="428" fill="#94A3B8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">TOKEN-2022 TLV 25</text>
  <text x="330" y="462" fill="#F59E0B" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15" font-weight="700">${multText}</text>

  <!-- Flags & Footer -->
  <text x="52" y="518" fill="#CBD5E1" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">${flagLine}</text>
  <line x1="52" y1="534" x2="548" y2="534" stroke="#1E293B" stroke-width="1"/>
  <text x="52" y="558" fill="${pal.fg}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700">${guardLine}</text>
  <title>TickProof Risk Card ${safeAddr}</title>
</svg>`;
}
