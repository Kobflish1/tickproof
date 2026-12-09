import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { GoldenReplayDump, PoolDetail } from "../api/types";
import {
  type SingleTickPoolInput,
  buildCappedSlippageCurve,
  computeSingleTickExhaustion,
  computeSpyxVenueCrossover,
  quoteSingleTickOrder,
} from "../lib/clmmExhaustion";

const dump = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/data/golden_replay_dump.json"), "utf8")
) as GoldenReplayDump;

function toInput(pool: PoolDetail): SingleTickPoolInput {
  const rpc = pool.rpc_state!;
  return {
    label: pool.label,
    address: pool.address,
    sqrtPriceX64: rpc.sqrt_price_x64,
    activeLiquidityRaw: rpc.active_liquidity_raw,
    dec0: rpc.dec0,
    dec1: rpc.dec1,
    vault0Raw: rpc.vault0_raw!,
    vault1Raw: rpc.vault1_raw!,
    tradeFeePpm: rpc.trade_fee_ppm!,
  };
}

describe("Exact SPYx Single-Tick Vault Exhaustion & Crossover (BR-SYNTH-09)", () => {
  const p1 = toInput(dump.compare_spyx.pool_1bps);
  const p10 = toInput(dump.compare_spyx.pool_10bps);

  it("computes distinct spot vault0 vs gross buy quote exhaustion on SPYx 1 bps", () => {
    const s1 = computeSingleTickExhaustion(p1);
    expect(s1.vault0SpotValueUsd).toBeCloseTo(198_068.99, 1);
    expect(s1.grossBuyQuoteExhaustionUsd).toBeCloseTo(202_002.17, 1);
    expect(s1.grossSellBaseExhaustion).toBeCloseTo(55.5277, 3);
    expect(s1.grossBuyQuoteExhaustionUsd).toBeGreaterThan(s1.vault0SpotValueUsd);
  });

  it("computes distinct spot vault0 vs gross buy quote exhaustion on SPYx 10 bps", () => {
    const s10 = computeSingleTickExhaustion(p10);
    expect(s10.vault0SpotValueUsd).toBeCloseTo(954_894.46, 1);
    expect(s10.grossBuyQuoteExhaustionUsd).toBeCloseTo(1_040_330.26, 1);
    expect(s10.grossSellBaseExhaustion).toBeCloseTo(1_476.7713, 3);
  });

  it("matches exact $70,564.03 crossover at 69.5313 bps", () => {
    const cross = computeSpyxVenueCrossover(p1, p10);
    expect(cross.crossoverQuoteUsd).toBeCloseTo(70_564.03, 1);
    expect(cross.costAtCrossoverBps).toBeCloseTo(69.5313, 3);
  });

  it("favors 1 bps below crossover and 10 bps above crossover on buy orders", () => {
    const small1 = quoteSingleTickOrder(p1, 20_000, "buy");
    const small10 = quoteSingleTickOrder(p10, 20_000, "buy");
    expect(small1.costBps).toBeLessThan(small10.costBps);

    const large1 = quoteSingleTickOrder(p1, 150_000, "buy");
    const large10 = quoteSingleTickOrder(p10, 150_000, "buy");
    expect(large10.costBps).toBeLessThan(large1.costBps);
  });

  it("flags vaultExhausted=true beyond $202,002.17 buy on 1 bps", () => {
    const below = quoteSingleTickOrder(p1, 200_000, "buy");
    const above = quoteSingleTickOrder(p1, 205_000, "buy");
    expect(below.exhausted).toBe(false);
    expect(above.exhausted).toBe(true);
  });

  it("strictly halts capped buy slippage curve at physical vault exhaustion wall", () => {
    const { points, wallUsd } = buildCappedSlippageCurve(p1, "buy", 100, 1_000_000, 48);
    const maxSampled = Math.max(...points.map((pt) => pt.sizeUsd));
    expect(wallUsd).toBeCloseTo(202_002.17, 1);
    expect(maxSampled).toBeLessThanOrEqual(wallUsd);
    expect(points.length).toBeGreaterThan(20);
  });
});
