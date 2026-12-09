import { useEffect, useMemo } from "react";
import { isNiceTickSet } from "../lib/heckbert";

export interface ChartTelemetryEntry {
  id: string;
  kind:
    | "counterweight_bar"
    | "basis_waterfall"
    | "slippage_curve"
    | "ohlcv_range"
    | "lp_replay"
    | "protocol_bytemap"
    | "funding_bar"
    | "dispersion_bar";
  title: string;
  width: number;
  height: number;
  series_count: number;
  x_ticks: Array<number | string>;
  y_ticks: number[];
  tick_values: number[];
  is_nice_y_ticks: boolean;
  y_range_rel: number;
  unit?: string;
}

declare global {
  interface Window {
    __GUARD_CHART_TELEMETRY__?: Record<string, ChartTelemetryEntry>;
  }
}

function computeYRangeRel(yTicks: readonly number[]): number {
  if (yTicks.length < 2) return 0;
  const lo = Math.min(...yTicks);
  const hi = Math.max(...yTicks);
  const denom = Math.max(Math.abs(hi), Math.abs(lo), 1e-9);
  return Number(((hi - lo) / denom).toFixed(4));
}

export function buildChartMeta(
  params: Omit<ChartTelemetryEntry, "tick_values" | "is_nice_y_ticks" | "y_range_rel"> & {
    is_nice_y_ticks?: boolean;
  }
): ChartTelemetryEntry {
  const yTicks = params.y_ticks.filter((v) => Number.isFinite(v));
  return {
    ...params,
    y_ticks: yTicks,
    tick_values: yTicks,
    is_nice_y_ticks: params.is_nice_y_ticks ?? isNiceTickSet(yTicks),
    y_range_rel: computeYRangeRel(yTicks),
  };
}

/**
 * Registers a chart descriptor in `window.__GUARD_CHART_TELEMETRY__` and returns
 * a serialized JSON string for `data-craft-chart-meta` on the wrapper container.
 */
export function useChartTelemetry(
  params: Omit<ChartTelemetryEntry, "tick_values" | "is_nice_y_ticks" | "y_range_rel"> & {
    is_nice_y_ticks?: boolean;
  }
): { meta: ChartTelemetryEntry; metaAttr: string } {
  const xKey = params.x_ticks.join("|");
  const yKey = params.y_ticks.join("|");

  const meta = useMemo(
    () => buildChartMeta(params),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      params.id,
      params.kind,
      params.title,
      params.width,
      params.height,
      params.series_count,
      params.unit,
      params.is_nice_y_ticks,
      xKey,
      yKey,
    ]
  );

  const metaAttr = useMemo(() => JSON.stringify(meta), [meta]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.__GUARD_CHART_TELEMETRY__) {
      window.__GUARD_CHART_TELEMETRY__ = {};
    }
    window.__GUARD_CHART_TELEMETRY__[meta.id] = meta;
    return () => {
      if (window.__GUARD_CHART_TELEMETRY__) {
        delete window.__GUARD_CHART_TELEMETRY__[meta.id];
      }
    };
  }, [meta]);

  return { meta, metaAttr };
}
