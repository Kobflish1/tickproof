import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { GoldenReplayDump } from "../api/types";
import {
  attributeRwaIssuer,
  buildCrossVenueSpreadMatrix,
  computeDirectionalSpreadBps,
  computeUnsignedSpreadBps,
  countOtherIssuers,
} from "../lib/rwaSpread";

const dump = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/data/golden_replay_dump.json"), "utf8")
) as GoldenReplayDump;

describe("RWA Issuer Attribution & Cross-Venue Dispersion (BR-SYNTH-09)", () => {
  it("contains exact 25 xStocks, 7 EVM bStocks, and 8 other tokenized stock refs", () => {
    expect(dump.rwa_markets.xstocks.length).toBe(25);
    expect(dump.rwa_markets.bstocks_evm_refs.length).toBe(7);
    expect(dump.rwa_markets.other_tokenized_stock_refs.length).toBe(8);
  });

  it("attributes spacex-reality-protocol (rSPCx, $130.74) strictly to Reality Protocol, NEVER Ondo", () => {
    const rspcx = dump.rwa_markets.other_tokenized_stock_refs.find(
      (r) => r.id === "spacex-reality-protocol"
    );
    expect(rspcx).toBeDefined();
    expect(rspcx!.symbol.toLowerCase()).toBe("rspcx");
    expect(rspcx!.current_price).toBeCloseTo(130.74, 2);
    expect(attributeRwaIssuer(rspcx!)).toBe("Reality Protocol");
  });

  it("attributes the 8 other_tokenized_stock_refs strictly as 6 Ondo + 1 Reality Protocol + 1 Securitize", () => {
    const counts = countOtherIssuers(dump.rwa_markets.other_tokenized_stock_refs);
    expect(counts).toEqual({
      ondo: 6,
      realityProtocol: 1,
      securitize: 1,
      other: 0,
    });
  });

  it("computes unsigned cross-venue dispersion (max - min) / min * 10,000 bps", () => {
    expect(computeUnsignedSpreadBps([100, 101])).toBeCloseTo(100, 6);
    expect(computeUnsignedSpreadBps([130.74, 130.76, 130.79])).toBeCloseTo(
      ((130.79 - 130.74) / 130.74) * 10_000,
      4
    );
  });

  it("computes signed directional spread (xStock - bStock) / bStock * 10,000 bps", () => {
    expect(computeDirectionalSpreadBps(132.25, 131.88)).toBeCloseTo(
      ((132.25 - 131.88) / 131.88) * 10_000,
      4
    );
    expect(computeDirectionalSpreadBps(56.16, 56.23)).toBeLessThan(0);
  });

  it("pairs overlapping SpaceX references across Backed xStocks, bStocks, and Reality Protocol", () => {
    const matrix = buildCrossVenueSpreadMatrix(
      dump.rwa_markets.xstocks,
      dump.rwa_markets.bstocks_evm_refs,
      dump.rwa_markets.other_tokenized_stock_refs
    );
    const spacex = matrix.find((r) => r.ticker === "SPACEX");
    expect(spacex).toBeDefined();
    expect(spacex!.venueCount).toBe(3);
    expect(spacex!.otherIssuer).toBe("Reality Protocol");
    expect(matrix.length).toBeGreaterThanOrEqual(7);
  });
});
