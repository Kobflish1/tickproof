export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div
        className="w-9 h-9 rounded-lg bg-[#0E1626] border border-[#38BDF8]/40 flex items-center justify-center shrink-0 shadow-[0_0_20px_-6px_rgba(56,189,248,0.55)]"
        aria-hidden="true"
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Precision tick-band frame */}
          <rect
            x="2.5"
            y="10.5"
            width="19"
            height="6.5"
            rx="1.2"
            fill="rgba(56, 189, 248, 0.14)"
            stroke="rgba(56, 189, 248, 0.4)"
            strokeWidth="0.9"
          />
          {/* Liquidity depth ticks */}
          <line x1="6" y1="19" x2="6" y2="12" stroke="#94A3B8" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="10" y1="19" x2="10" y2="8.5" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
          <line x1="14" y1="19" x2="14" y2="5.5" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
          <line x1="18" y1="19" x2="18" y2="10.5" stroke="#14B8A6" strokeWidth="2" strokeLinecap="round" />
          {/* Verification check vertex */}
          <circle cx="14" cy="5.5" r="2.1" fill="#14B8A6" stroke="#0B0F17" strokeWidth="0.8" />
          <line x1="3.5" y1="19.5" x2="20.5" y2="19.5" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-1.5">
          <span className="text-[17px] font-bold tracking-tight text-[#F1F5F9]">
            Tick<span className="text-[#38BDF8]">Proof</span>
          </span>
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[#182235] border border-[#2B3B54] text-[12px] font-mono-num font-medium text-[#CBD5E1]">
            v1
          </span>
        </div>
        {!compact && (
          <p className="hidden xl:block text-[12px] text-[#94A3B8] truncate max-w-[330px]">
            Exact fee tiers. Dividend-adjusted basis. Zero spoofed TVL.
          </p>
        )}
      </div>
    </div>
  );
}
