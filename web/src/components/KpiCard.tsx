import React from "react";

export type KpiTone = "neutral" | "teal" | "coral" | "cyan" | "gold";

const TONE_VALUE: Record<KpiTone, string> = {
  neutral: "text-[#F1F5F9]",
  teal: "text-[#2DD4BF]",
  coral: "text-[#FDA4AF]",
  cyan: "text-[#38BDF8]",
  gold: "text-[#FBBF24]"
};

const TONE_BORDER: Record<KpiTone, string> = {
  neutral: "border-[#1E293B]",
  teal: "border-[#14B8A6]/35",
  coral: "border-[#F43F5E]/35",
  cyan: "border-[#38BDF8]/35",
  gold: "border-[#F59E0B]/35"
};

interface KpiCardProps {
  label: React.ReactNode;
  value: string;
  sublabel?: string;
  tone?: KpiTone;
  badge?: React.ReactNode;
  className?: string;
}

export function KpiCard({
  label,
  value,
  sublabel,
  tone = "neutral",
  badge,
  className = ""
}: KpiCardProps) {
  return (
    <div className={`tp-card px-4 py-3.5 min-w-0 ${TONE_BORDER[tone]} ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-[12px] font-medium uppercase tracking-wider text-[#94A3B8] truncate">
          {label}
        </span>
        {badge}
      </div>
      <div
        className={`text-[21px] sm:text-[23px] font-semibold font-mono-num leading-tight tracking-tight truncate ${TONE_VALUE[tone]}`}
      >
        {value}
      </div>
      {sublabel && (
        <div className="mt-1 text-[12px] text-[#CBD5E1] font-mono-num truncate">
          {sublabel}
        </div>
      )}
    </div>
  );
}
