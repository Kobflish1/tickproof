import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  title?: string;
  className?: string;
  iconOnly?: boolean;
}

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  title,
  className = "",
  iconOnly = false
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback textarea copy for restricted/non-secure contexts
      try {
        const el = document.createElement("textarea");
        el.value = value;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore
      }
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={title ?? `Copy ${label}`}
      aria-label={title ?? `Copy ${label}`}
      className={`inline-flex items-center gap-1.5 rounded-md border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#CBD5E1] hover:text-[#F1F5F9] text-[12px] font-medium px-2 py-1 transition-colors ${className}`}
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" aria-hidden="true" />
      ) : (
        <Copy className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" aria-hidden="true" />
      )}
      {!iconOnly && <span>{copied ? copiedLabel : label}</span>}
    </button>
  );
}
