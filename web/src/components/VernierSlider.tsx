import React, { useCallback, useRef, useState } from "react";
import { emitSfx } from "../telemetry/sfx";

export interface VernierSliderProps {
  id: string;
  label: string;
  min: number;
  max: number;
  value: number;
  step?: number;
  scale?: "linear" | "log";
  danger?: boolean;
  onChange: (next: number) => void;
  formatValue: (val: number) => string;
  scaleLabels?: readonly [string, string, string?];
  tickCount?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function valueToRatio(value: number, min: number, max: number, scale: "linear" | "log"): number {
  if (max <= min) return 0;
  const v = clamp(value, min, max);
  if (scale === "log" && min > 0 && max > 0) {
    const lMin = Math.log10(min);
    const lMax = Math.log10(max);
    return clamp((Math.log10(v) - lMin) / (lMax - lMin), 0, 1);
  }
  return clamp((v - min) / (max - min), 0, 1);
}

function ratioToValue(
  ratio: number,
  min: number,
  max: number,
  scale: "linear" | "log",
  step?: number
): number {
  const r = clamp(ratio, 0, 1);
  let raw: number;
  if (scale === "log" && min > 0 && max > 0) {
    const lMin = Math.log10(min);
    const lMax = Math.log10(max);
    raw = Math.pow(10, lMin + r * (lMax - lMin));
  } else {
    raw = min + r * (max - min);
  }
  if (step && step > 0 && scale === "linear") {
    raw = Math.round((raw - min) / step) * step + min;
  }
  return clamp(Number(raw.toPrecision(8)), min, max);
}

/**
 * Custom machined Braun-inspired caliper slider replacing raw <input type="range"> (V5_HV_04).
 * Full pointer drag, click-to-seek, and Arrow/Page/Home/End keyboard accessibility.
 */
export function VernierSlider({
  id,
  label,
  min,
  max,
  value,
  step,
  scale = "linear",
  danger = false,
  onChange,
  formatValue,
  scaleLabels,
  tickCount = 17,
}: VernierSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratio = valueToRatio(value, min, max, scale);
  const pct = (ratio * 100).toFixed(3);
  const formatted = formatValue(value);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const r = (clientX - rect.left) / rect.width;
      onChange(ratioToValue(r, min, max, scale, step));
    },
    [max, min, onChange, scale, step]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(false);
    emitSfx("slider_settle", id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const fineRatioStep = scale === "linear" && step ? step / Math.max(max - min, 1e-9) : 0.02;
    const coarseRatioStep = Math.max(fineRatioStep * 5, 0.1);
    let nextRatio: number | null = null;

    if (e.key === "ArrowRight" || e.key === "ArrowUp") nextRatio = ratio + fineRatioStep;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") nextRatio = ratio - fineRatioStep;
    else if (e.key === "PageUp") nextRatio = ratio + coarseRatioStep;
    else if (e.key === "PageDown") nextRatio = ratio - coarseRatioStep;
    else if (e.key === "Home") nextRatio = 0;
    else if (e.key === "End") nextRatio = 1;

    if (nextRatio !== null) {
      e.preventDefault();
      onChange(ratioToValue(nextRatio, min, max, scale, step));
      emitSfx("slider_settle", id);
    }
  };

  const ticks = Array.from({ length: tickCount }, (_, i) => i);

  return (
    <div className="tp-vernier" data-custom-slider="true" data-slider-id={id}>
      <div className="tp-vernier-head">
        <span id={`${id}-label`} className="tp-vernier-label">
          {label}
        </span>
        <span className={`tp-vernier-value tp-num${danger ? " tp-text-vermilion" : ""}`}>
          {formatted}
        </span>
      </div>

      <div
        ref={trackRef}
        id={id}
        role="slider"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(6))}
        aria-valuetext={formatted}
        className={`tp-vernier-track-wrap${dragging ? " is-dragging" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
      >
        <div className="tp-vernier-slot">
          <div
            className={`tp-vernier-fill${danger ? " is-danger" : ""}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="tp-vernier-ticks" aria-hidden="true">
          {ticks.map((i) => (
            <span
              key={i}
              className={`tp-vernier-tick${i === 0 || i === tickCount - 1 || i % 4 === 0 ? " is-major" : ""}`}
            />
          ))}
        </div>
        <div className="tp-vernier-thumb" style={{ left: `${pct}%` }} aria-hidden="true" />
      </div>

      {scaleLabels && (
        <div className="tp-vernier-scale tp-num">
          <span>{scaleLabels[0]}</span>
          {scaleLabels[2] !== undefined && <span>{scaleLabels[2]}</span>}
          <span>{scaleLabels[1]}</span>
        </div>
      )}
    </div>
  );
}
