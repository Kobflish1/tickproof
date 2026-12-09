import { describe, expect, it } from "vitest";
import { heckbertTicks, isNiceStep, isNiceTickSet, niceNum } from "../lib/heckbert";
import { buildChartMeta } from "../telemetry/chartRegistry";

describe("Paul Heckbert Nice-Tick Generator & Chart Telemetry", () => {
  it("rounds positive ranges into {1, 2, 5, 10} * 10^k increments", () => {
    expect(niceNum(7.3, true)).toBe(10);
    expect(niceNum(2.4, true)).toBe(2);
    expect(niceNum(4.1, true)).toBe(5);
    expect(niceNum(1.2, true)).toBe(1);
  });

  it("produces nice uniform tick sets across positive, negative, and zero-crossing domains", () => {
    const pos = heckbertTicks(0, 120.3, 5, { includeZero: true });
    expect(pos.isNice).toBe(true);
    expect(pos.min).toBe(0);
    expect(pos.max).toBeGreaterThanOrEqual(120.3);

    const mixed = heckbertTicks(-7.88, 120.3, 6, { includeZero: true });
    expect(mixed.isNice).toBe(true);
    expect(mixed.ticks).toContain(0);
    expect(mixed.min).toBeLessThanOrEqual(-7.88);
    expect(mixed.max).toBeGreaterThanOrEqual(120.3);

    const neg = heckbertTicks(-18.4, -1.2, 4, { includeZero: true });
    expect(neg.isNice).toBe(true);
    expect(neg.max).toBe(0);
  });

  it("handles flat / degenerate inputs safely without NaN", () => {
    const flat = heckbertTicks(100, 100, 5);
    expect(flat.ticks.length).toBeGreaterThanOrEqual(2);
    expect(flat.isNice).toBe(true);
    expect(flat.ticks.every(Number.isFinite)).toBe(true);
  });

  it("detects ugly non-nice tick sequences", () => {
    expect(isNiceStep(20)).toBe(true);
    expect(isNiceStep(37)).toBe(false);
    expect(isNiceTickSet([0, 37, 74, 111])).toBe(false);
    expect(isNiceTickSet([0, 25, 50, 75, 100])).toBe(true);
  });

  it("builds valid __GUARD_CHART_TELEMETRY__ descriptors", () => {
    const meta = buildChartMeta({
      id: "test-chart",
      kind: "basis_waterfall",
      title: "Basis",
      width: 760,
      height: 320,
      series_count: 2,
      x_ticks: ["SPYx", "NVDAx"],
      y_ticks: [-20, 0, 20, 40, 60],
      unit: "bps",
    });
    expect(meta.tick_values).toEqual([-20, 0, 20, 40, 60]);
    expect(meta.is_nice_y_ticks).toBe(true);
    expect(meta.y_range_rel).toBeGreaterThan(1);
  });
});
