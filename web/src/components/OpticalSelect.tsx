import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { emitSfx } from "../telemetry/sfx";

export interface OpticalSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export interface OpticalSelectProps {
  id: string;
  label?: string;
  value: string;
  options: readonly OpticalSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Custom machined listbox selector replacing raw HTML <select> (V5_HV_04).
 */
export function OpticalSelect({
  id,
  label,
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
}: OpticalSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDocPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocPointer);
    document.addEventListener("keydown", onDocKey);
    return () => {
      document.removeEventListener("mousedown", onDocPointer);
      document.removeEventListener("keydown", onDocKey);
    };
  }, [open]);

  const commit = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    emitSfx("lens_iris_detent", `${id}:${nextValue}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setHighlightIdx(Math.max(0, options.findIndex((o) => o.value === value)));
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const target = options[highlightIdx];
      if (target) commit(target.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div
      ref={rootRef}
      className={`tp-optselect ${className}`.trim()}
      data-custom-select="true"
      data-select-id={id}
    >
      {label && (
        <span id={`${id}-label`} className="tp-optselect-label">
          {label}
        </span>
      )}
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={`${id}-listbox`}
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-label={!label ? ariaLabel ?? "Select option" : undefined}
        className="tp-optselect-trigger"
        onClick={() => {
          setHighlightIdx(Math.max(0, options.findIndex((o) => o.value === value)));
          setOpen((v) => !v);
          emitSfx("ui_click_soft", `${id}:toggle`);
        }}
        onKeyDown={handleKeyDown}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {selected?.label ?? "Select"}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          style={{
            flexShrink: 0,
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 140ms cubic-bezier(0.12, 0.88, 0.20, 1.00)",
          }}
        />
      </button>

      {open && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-label={label ?? ariaLabel ?? "Options"}
          className="tp-optselect-menu tp-anim-shutter"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightIdx;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                className={`tp-optselect-option${isSelected ? " is-selected" : ""}${isHighlighted && !isSelected ? " is-highlighted" : ""}`}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => commit(opt.value)}
              >
                <span>{opt.label}</span>
                {opt.sublabel && <span className="tp-optselect-sub tp-num">{opt.sublabel}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
