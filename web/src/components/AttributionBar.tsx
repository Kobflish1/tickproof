import { ExternalLink, Scale } from "lucide-react";
import { OFFICIAL_ATTRIBUTION } from "../lib/constants";

export function AttributionBar() {
  return (
    <footer className="mt-10 border-t border-[#1E293B] bg-[#0D1320]">
      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 text-[12px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <a
            href={OFFICIAL_ATTRIBUTION.coingeckoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#141C2B] border border-[#2B3B54] text-[#F1F5F9] hover:border-[#38BDF8] hover:text-[#38BDF8] font-medium transition-colors"
          >
            <span>{OFFICIAL_ATTRIBUTION.coingeckoText}</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />
          </a>

          <a
            href={OFFICIAL_ATTRIBUTION.geckoTerminalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#141C2B] border border-[#2B3B54] text-[#F1F5F9] hover:border-[#2DD4BF] hover:text-[#2DD4BF] font-medium transition-colors"
          >
            <span>{OFFICIAL_ATTRIBUTION.geckoTerminalText}</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />
          </a>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#111827] border border-[#1E293B] text-[#CBD5E1]">
            <span className="w-2 h-2 rounded-full bg-[#38BDF8]" aria-hidden="true" />
            <span>{OFFICIAL_ATTRIBUTION.solanaRpcText}</span>
            <span className="text-[#94A3B8]">(binary layouts &amp; TLV)</span>
          </span>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#111827] border border-[#1E293B] text-[#CBD5E1]">
            <span className="w-2 h-2 rounded-full bg-[#FBBF24]" aria-hidden="true" />
            <span>{OFFICIAL_ATTRIBUTION.jupiterText}</span>
            <span className="text-[#94A3B8]">(pre-trade routing)</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[#CBD5E1]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#111827] border border-[#263348] font-mono-num">
            <Scale className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span>Deterministic Decimal(prec=50) · Analytical tool, not financial advice</span>
          </span>
        </div>
      </div>

      <div className="border-t border-[#1E293B]/70 bg-[#0B0F17]">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#94A3B8]">
          <span>
            TickProof is independent open-source analytical software. CoinGecko API supplies spot
            references, tokenized-stock markets, and derivatives funding; GeckoTerminal supplies DEX
            pool summaries, OHLCV, and trades; RPC accounts and swap quotes are sourced separately
            from Solana Mainnet RPC and Jupiter Swap API v1.
          </span>
          <span className="font-mono-num text-[#CBD5E1]">Read-only · Zero custodial funds</span>
        </div>
      </div>
    </footer>
  );
}
