import { AlertTriangle, Building2, OctagonAlert, PauseOctagon, ShieldCheck } from "lucide-react";
import type { HygieneFlag, HygieneFlagCode, HygieneStatus } from "../types/api";

export type HygieneFlagSeverity = HygieneFlag["severity"] | "INFO_RWA";

const CRITICAL_FLAG_CLS = "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50";
const HALT_FLAG_CLS = "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/60";
const WARN_FLAG_CLS = "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45";
const NEUTRAL_FLAG_CLS = "bg-[#182235] text-[#CBD5E1] border border-[#2B3B54]";

const STATUS_STYLE: Record<
  HygieneStatus,
  { label: string; short: string; cls: string; Icon: typeof ShieldCheck }
> = {
  VERIFIED: {
    label: "VERIFIED",
    short: "VERIFIED",
    cls: "bg-[#0D2A29] text-[#2DD4BF] border border-[#14B8A6]/45",
    Icon: ShieldCheck
  },
  ISSUER_REGULATED_RWA: {
    label: "ISSUER_REGULATED_RWA",
    short: "REGULATED RWA",
    cls: "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45",
    Icon: Building2
  },
  WARN: {
    label: "WARN",
    short: "WARN",
    cls: "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45",
    Icon: AlertTriangle
  },
  PAUSED_MINT_HALT: {
    label: "PAUSED_MINT_HALT",
    short: "PAUSED HALT",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/60",
    Icon: PauseOctagon
  },
  QUARANTINED: {
    label: "QUARANTINED",
    short: "QUARANTINED",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/65",
    Icon: OctagonAlert
  }
};

export function HygieneBadge({
  status,
  compact = false,
  className = ""
}: {
  status: HygieneStatus;
  compact?: boolean;
  className?: string;
}) {
  const cfg = STATUS_STYLE[status] ?? STATUS_STYLE.WARN;
  const Icon = cfg.Icon;
  return (
    <span className={`tp-badge font-mono-num ${cfg.cls} ${className}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? cfg.short : cfg.label}</span>
    </span>
  );
}

const FLAG_META: Record<
  string,
  { short: string; cls: string; tip: string }
> = {
  Q1_ANCHOR_RESERVE_INFLATION: {
    short: "Q1 · TVL Spoof",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50",
    tip: "Reported TVL far exceeds verified on-chain anchor vault reserve."
  },
  Q2_VOL_TVL_ANOMALY: {
    short: "Q2 · Vol/TVL",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50",
    tip: "Non-expiring ultra-low 24h Vol/TVL ratio on high reported TVL."
  },
  Q3_IMMATURE_HIGH_TVL: {
    short: "Q3 · Immature",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50",
    tip: "Pool age is short relative to extreme reported TVL."
  },
  Q4_LOW_UNIQUE_TRADERS: {
    short: "Q4 · Low Traders",
    cls: "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45",
    tip: "Very few unique 24h traders backing reported TVL."
  },
  Q5_SINGLE_VAULT_SUPPLY_CONC: {
    short: "Q5 · Vault Conc",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50",
    tip: ">99% of token supply sits inside a single pool vault (catches revoked-authority spoofs)."
  },
  Q6_ISSUER_REGULATED_RWA: {
    short: "Q6 · Backed RWA",
    cls: "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45",
    tip: "Allowlisted Solana Token-2022 Backed Finance xStock with regulated issuer extensions."
  },
  Q7_PAUSED_MINT_HALT: {
    short: "Q7 · Mint Paused",
    cls: "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/60",
    tip: "Token-2022 TLV 26 PausableConfig paused = true; execution halted."
  },
  Q8_TRANSFER_FEE_OR_HOOK_WARN: {
    short: "Q8 · Hook/Fee",
    cls: "bg-[#182235] text-[#CBD5E1] border border-[#2B3B54]",
    tip: "Active Token-2022 TransferFee or TransferHook extension detected."
  },
  Q8_HIGH_TRANSFER_FEE: {
    short: "Q8 · High Fee",
    cls: "bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/45",
    tip: "Elevated Token-2022 transfer fee basis points detected."
  }
};

export function resolveFlagPillClass(
  code: HygieneFlagCode | string,
  severity?: HygieneFlagSeverity
): string {
  if (severity === "CRITICAL") return CRITICAL_FLAG_CLS;
  if (severity === "HALT") return HALT_FLAG_CLS;
  if (severity === "WARN" && code !== "Q8_TRANSFER_FEE_OR_HOOK_WARN") return WARN_FLAG_CLS;
  return FLAG_META[code]?.cls ?? NEUTRAL_FLAG_CLS;
}

export function HygieneFlagPill({
  code,
  severity,
  showCode = false
}: {
  code: HygieneFlagCode | string;
  severity?: HygieneFlagSeverity;
  showCode?: boolean;
}) {
  const m = FLAG_META[code] ?? {
    short: code,
    cls: NEUTRAL_FLAG_CLS,
    tip: code
  };
  const pillCls = resolveFlagPillClass(code, severity);
  return (
    <span
      title={m.tip}
      className={`inline-flex items-center px-2 py-0.5 rounded text-[12px] font-mono-num font-medium whitespace-nowrap ${pillCls}`}
    >
      {showCode ? code : m.short}
    </span>
  );
}
