export function formatUsd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatUsdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function formatBps(
  value: number | null | undefined,
  digits = 2,
  showPlus = false
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const prefix = showPlus && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(digits)} bps`;
}

export function formatPct(
  value: number | null | undefined,
  digits = 2,
  showPlus = false
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const prefix = showPlus && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(digits)}%`;
}

export function formatNum(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString("en-US");
}

export function formatShortAddr(addr: string | null | undefined, head = 4, tail = 4): string {
  if (!addr) return "—";
  if (addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function formatShortHex(hex: string | null | undefined, len = 12): string {
  if (!hex) return "—";
  return hex.length <= len ? hex : `${hex.slice(0, len)}...`;
}

export function formatUtcShort(isoOrSec: string | number | null | undefined): string {
  if (isoOrSec === null || isoOrSec === undefined) return "—";
  const d =
    typeof isoOrSec === "number"
      ? new Date(isoOrSec > 1e12 ? isoOrSec : isoOrSec * 1000)
      : new Date(isoOrSec);
  if (Number.isNaN(d.getTime())) return String(isoOrSec);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatDateShort(sec: number): string {
  const d = new Date(sec * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[d.getUTCMonth()] ?? ""} ${d.getUTCDate()}`;
}

/** Round half-away-from-zero safely (avoids IEEE-754 truncation like 50.15 -> 50.1). */
export function formatFixedHalfUp(value: number, digits = 1, showPlus = false): string {
  const factor = Math.pow(10, digits);
  const absRounded = Math.round(Math.abs(value) * factor + 1e-9) / factor;
  const formatted = absRounded.toFixed(digits);
  if (value < 0 && absRounded > 0) return `-${formatted}`;
  if (showPlus && value > 0 && absRounded > 0) return `+${formatted}`;
  return formatted;
}

/** Strip internal fixture demo suffixes from displayed pool names without mutating fixtures. */
export function formatPoolLabel(label: string): string {
  return label.replace(/\s*\(Spoof Demo\)\s*/gi, "").trim();
}

/** Format an ISO UTC open timestamp into clean human ET + concise UTC (no raw ISO noise). */
export function formatNyseNextOpen(isoUtc: string): { etLabel: string; utcLabel: string } {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) {
    return { etLabel: isoUtc, utcLabel: "" };
  }
  const etParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const get = (t: string) => etParts.find((p) => p.type === t)?.value ?? "";
  const etLabel = `${get("weekday")} ${get("month")} ${get("day")}, ${get("hour")}:${get("minute")} ${get("dayPeriod")} ET`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const utcLabel = `${hh}:${mi} UTC`;
  return { etLabel, utcLabel };
}

export function formatStatusLabel(status: string): string {
  switch (status) {
    case "VERIFIED":
      return "Verified";
    case "ISSUER_REGULATED_RWA":
      return "Regulated RWA";
    case "QUARANTINED":
      return "Quarantined — Mainnet";
    case "PAUSED_MINT_HALT":
      return "Paused Halt";
    case "WARN":
      return "Warning";
    default:
      return status;
  }
}

export function statusStampClass(status: string): string {
  switch (status) {
    case "VERIFIED":
      return "tp-stamp tp-stamp-verified";
    case "ISSUER_REGULATED_RWA":
      return "tp-stamp tp-stamp-rwa";
    case "QUARANTINED":
    case "PAUSED_MINT_HALT":
      return "tp-stamp tp-stamp-quarantined";
    default:
      return "tp-stamp";
  }
}
