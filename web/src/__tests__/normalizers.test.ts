import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DERIVATIVES_EXCHANGE_ALIASES,
  buildNormalizedHygieneMatrix,
  filterDerivativesClientSide,
  normalizeCandlesAscending,
  normalizeExchangeId,
  normalizeHygieneFlagCode,
  normalizeSnapshotTrades,
} from "../api/normalizers";
import type { GoldenReplayDump, GoldenSnapshotFixture } from "../api/types";
import { FLAGSHIP_ADDRESSES } from "../lib/constants";

const dump = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/data/golden_replay_dump.json"), "utf8")
) as GoldenReplayDump;

const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/snapshots/mainnet_golden_snapshot.json"), "utf8")
) as GoldenSnapshotFixture;

describe("Worker vs Quant Normalizers (BR-SYNTH-08)", () => {
  it("contains all 5 verified derivatives exchange alias mappings", () => {
    expect(DERIVATIVES_EXCHANGE_ALIASES).toEqual({
      gate_futures: "gate",
      "tapbit-futures": "tapbit_futures",
      toobit_derivatives: "toobit_futures",
      "weex-futures": "weex_futures",
      xt_derivatives: "xt_com_derivatives",
    });
    expect(normalizeExchangeId("gate_futures")).toBe("gate");
    expect(normalizeExchangeId("tapbit-futures")).toBe("tapbit_futures");
    expect(normalizeExchangeId("toobit_derivatives")).toBe("toobit_futures");
    expect(normalizeExchangeId("weex-futures")).toBe("weex_futures");
    expect(normalizeExchangeId("xt_derivatives")).toBe("xt_com_derivatives");
    expect(normalizeExchangeId("binance_futures")).toBe("binance_futures");
  });

  it("filters golden replay derivatives client-side using every alias slug", () => {
    const rows = dump.derivatives.rows;
    expect(rows.length).toBe(59);
    for (const [slug, canonical] of Object.entries(DERIVATIVES_EXCHANGE_ALIASES)) {
      const matched = filterDerivativesClientSide(rows, { asset: "ALL", exchange: slug });
      const direct = rows.filter((r) => r.exchange_id === canonical);
      expect(matched.length).toBe(direct.length);
      expect(matched.length).toBeGreaterThan(0);
    }
  });

  it("filters exactly 5 RWA perp contracts when asset=RWA", () => {
    const rwaRows = filterDerivativesClientSide(dump.derivatives.rows, { asset: "RWA" });
    expect(rwaRows.length).toBe(5);
  });

  it("unifies Q8_HIGH_TRANSFER_FEE and Q8_TRANSFER_FEE_OR_HOOK_WARN into one canonical code", () => {
    expect(normalizeHygieneFlagCode("Q8_HIGH_TRANSFER_FEE")).toBe("Q8_TRANSFER_FEE_OR_HOOK");
    expect(normalizeHygieneFlagCode("Q8_TRANSFER_FEE_OR_HOOK_WARN")).toBe("Q8_TRANSFER_FEE_OR_HOOK");
  });

  it("consumes authoritative Worker Q4 flag on MONERO/SOL with dual-threshold note", () => {
    const monero = dump.pools[FLAGSHIP_ADDRESSES.moneroSpoof]!.pool;
    const matrix = buildNormalizedHygieneMatrix(monero.hygiene, monero.hygiene_flags);
    expect(matrix.length).toBe(8);
    const triggered = matrix.filter((r) => r.triggered).map((r) => r.shortCode);
    expect(triggered).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5"]);
    const q4 = matrix.find((r) => r.shortCode === "Q4")!;
    expect(q4.triggered).toBe(true);
    expect(q4.divergenceNote).toContain("$479,009.54");
    expect(q4.divergenceNote).toContain("$500k");
    expect(q4.divergenceNote).toContain("$1M");
  });

  it("sorts descending snapshot OHLCV candles into strictly ascending order", () => {
    const raw = fixture.ohlcv_hour[FLAGSHIP_ADDRESSES.spyx10bps]!;
    expect(raw[0]![0]).toBeGreaterThan(raw[raw.length - 1]![0]);
    const sorted = normalizeCandlesAscending(raw);
    expect(sorted.length).toBe(168);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]![0]).toBeGreaterThan(sorted[i - 1]![0]);
    }
  });

  it("normalizes raw GeckoTerminal snapshot trades into PoolTrade objects", () => {
    const rawTrades = fixture.trades[FLAGSHIP_ADDRESSES.spyx10bps]!;
    const norm = normalizeSnapshotTrades(rawTrades);
    expect(norm.length).toBe(50);
    expect(norm[0]!.volume_usd).toBeGreaterThan(0);
    expect(norm[0]!.price_usd).toBeGreaterThan(100);
    expect(norm[0]!.trader.length).toBeGreaterThan(20);
  });
});
