export type SfxEventKind =
  | "ui_click_soft"
  | "lens_iris_detent"
  | "slider_settle"
  | "trade_confirm"
  | "low_felt_impact";

export interface SfxTelemetryEvent {
  t_ms: number;
  kind: SfxEventKind;
  detail?: string;
}

declare global {
  interface Window {
    __TICKPROOF_SFX_EVENTS__?: SfxTelemetryEvent[];
  }
}

export function initSfxRegistry(): void {
  if (typeof window === "undefined") return;
  if (!Array.isArray(window.__TICKPROOF_SFX_EVENTS__)) {
    window.__TICKPROOF_SFX_EVENTS__ = [];
  }
}

export function emitSfx(kind: SfxEventKind, detail?: string): void {
  if (typeof window === "undefined") return;
  if (!Array.isArray(window.__TICKPROOF_SFX_EVENTS__)) {
    window.__TICKPROOF_SFX_EVENTS__ = [];
  }
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const entry: SfxTelemetryEvent = detail
    ? { t_ms: Number(now.toFixed(2)), kind, detail }
    : { t_ms: Number(now.toFixed(2)), kind };
  window.__TICKPROOF_SFX_EVENTS__.push(entry);
  if (window.__TICKPROOF_SFX_EVENTS__.length > 500) {
    window.__TICKPROOF_SFX_EVENTS__.splice(0, window.__TICKPROOF_SFX_EVENTS__.length - 500);
  }
}
