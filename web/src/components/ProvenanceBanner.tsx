import { AlertCircle, Database, Radio, RefreshCw } from "lucide-react";
import type { Provenance } from "../types/api";
import { formatUtcShort, truncateHash } from "../lib/format";
import { CopyButton } from "./CopyButton";

interface ProvenanceBannerProps {
  provenance: Provenance | null;
  solanaSlot: number | null;
  snapshotShaFallback: string | null;
  forceReplay: boolean;
  onToggleForceReplay: () => void;
  onRefresh: () => void;
  loading: boolean;
  errorMessage: string | null;
}

export function ProvenanceBanner({
  provenance,
  solanaSlot,
  snapshotShaFallback,
  forceReplay,
  onToggleForceReplay,
  onRefresh,
  loading,
  errorMessage
}: ProvenanceBannerProps) {
  const mode = provenance?.mode ?? (forceReplay ? "SNAPSHOT_REPLAY" : "LIVE");
  const modeStyle =
    mode === "LIVE"
      ? {
          cls: "bg-[#0D2A29] text-[#2DD4BF] border-[#14B8A6]/50",
          dot: "bg-[#14B8A6]",
          label: "LIVE"
        }
      : mode === "CACHED"
        ? {
            cls: "bg-[#0F2438] text-[#38BDF8] border-[#38BDF8]/45",
            dot: "bg-[#38BDF8]",
            label: "CACHED"
          }
        : {
            cls: "bg-[#2C200C] text-[#FBBF24] border-[#F59E0B]/50",
            dot: "bg-[#F59E0B]",
            label: "SNAPSHOT_REPLAY"
          };

  const displayHash = provenance?.snapshot_sha256 ?? snapshotShaFallback;

  return (
    <section
      aria-label="Data provenance and cache telemetry"
      className="border-b border-[#1E293B] bg-[#0D1320]/95"
    >
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border font-mono-num font-semibold ${modeStyle.cls}`}
          >
            <span className={`w-2 h-2 rounded-full ${modeStyle.dot}`} aria-hidden="true" />
            {modeStyle.label}
          </span>

          <span className="inline-flex items-center gap-1 text-[#CBD5E1] font-mono-num">
            <Radio className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
            <span className="text-[#94A3B8]">cache:</span>
            <span className="text-[#F1F5F9] font-medium">
              {provenance?.cache_status ?? "INIT"}
            </span>
          </span>

          <span className="inline-flex items-center gap-1 text-[#CBD5E1] font-mono-num">
            <span className="text-[#94A3B8]">tier:</span>
            <span className="text-[#F1F5F9] uppercase">{provenance?.cg_tier ?? "public"}</span>
          </span>

          <span className="inline-flex items-center gap-1 text-[#CBD5E1] font-mono-num">
            <span className="text-[#94A3B8]">captured:</span>
            <span className="text-[#F1F5F9]">
              {formatUtcShort(provenance?.captured_at_utc)}
            </span>
          </span>

          {solanaSlot !== null && solanaSlot > 0 && (
            <span className="inline-flex items-center gap-1 text-[#CBD5E1] font-mono-num">
              <span className="text-[#94A3B8]">slot:</span>
              <span className="text-[#38BDF8] font-medium">
                {solanaSlot.toLocaleString("en-US")}
              </span>
            </span>
          )}

          {displayHash && (
            <span className="inline-flex items-center gap-1.5 text-[#CBD5E1] font-mono-num">
              <Database className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" aria-hidden="true" />
              <span className="text-[#94A3B8] hidden md:inline">sha256:</span>
              <code className="text-[#F1F5F9]">{truncateHash(displayHash, 8, 6)}</code>
              <CopyButton
                value={displayHash}
                label="SHA-256"
                title="Copy full snapshot SHA-256 digest"
                iconOnly
                className="!px-1.5 !py-0.5"
              />
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleForceReplay}
            aria-pressed={forceReplay}
            title="Toggle deterministic golden mainnet snapshot replay (?force_replay=1)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[12px] font-medium transition-colors ${
              forceReplay
                ? "bg-[#2C200C] text-[#FBBF24] border-[#F59E0B]/55"
                : "bg-[#141C2B] text-[#CBD5E1] border-[#2B3B54] hover:bg-[#1D293E] hover:text-[#F1F5F9]"
            }`}
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{forceReplay ? "Replay: ON" : "Golden Replay"}</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#F1F5F9] text-[12px] font-medium transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#38BDF8] ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{loading ? "Syncing…" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="border-t border-[#F43F5E]/35 bg-[#2A111A] px-3 sm:px-6 py-2"
        >
          <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#FDA4AF]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="px-2.5 py-1 rounded border border-[#F43F5E]/50 bg-[#3C1624] hover:bg-[#4E1C2F] text-[#F1F5F9] font-medium"
            >
              Retry
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
