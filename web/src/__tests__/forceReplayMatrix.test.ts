import { describe, expect, it } from "vitest";
import {
  WORKER_ROUTE_SPECS,
  assertActionPostBodyWithinLimit,
  buildWorkerUrl,
  classifyForceReplayPolicy,
} from "../api/routes";
import { FLAGSHIP_ADDRESSES } from "../lib/constants";

const BASE = "https://tickproof-edge.pulsepm-actions.workers.dev";
const POOL = FLAGSHIP_ADDRESSES.spyx10bps;

describe("13-Route Worker Contract & 3-Way ?force_replay=1 Matrix (BR-SYNTH-07)", () => {
  it("documents all 13 distinct frozen Worker route indices", () => {
    const distinctIndices = new Set(WORKER_ROUTE_SPECS.map((s) => s.index));
    expect(distinctIndices.size).toBe(13);
  });

  it("NEVER appends ?force_replay=1 to GET /api/v1/jupiter/quote even when requested or passed", () => {
    expect(classifyForceReplayPolicy("GET", "/api/v1/jupiter/quote")).toBe("forbidden");
    const u1 = buildWorkerUrl(BASE, "GET", "/api/v1/jupiter/quote", { pool: POOL }, true);
    const u2 = buildWorkerUrl(
      BASE,
      "GET",
      "/api/v1/jupiter/quote",
      { pool: POOL, force_replay: "1" },
      true
    );
    expect(u1).not.toContain("force_replay");
    expect(u2).not.toContain("force_replay");
  });

  it("NEVER appends ?force_replay=1 to POST /api/actions/guard-swap/:pool", () => {
    const path = `/api/actions/guard-swap/${POOL}`;
    expect(classifyForceReplayPolicy("POST", path)).toBe("forbidden");
    const u = buildWorkerUrl(BASE, "POST", path, { amount: 250, force_replay: 1 }, true);
    expect(u).not.toContain("force_replay");
    expect(u).toContain("amount=250");
  });

  it("ALLOWS ?force_replay=1 on GET /api/actions/guard-swap/:pool metadata route", () => {
    const path = `/api/actions/guard-swap/${POOL}`;
    expect(classifyForceReplayPolicy("GET", path)).toBe("eligible");
    const u = buildWorkerUrl(BASE, "GET", path, undefined, true);
    expect(u).toContain("force_replay=1");
  });

  it("appends ?force_replay=1 on every eligible replay route when wantReplay=true", () => {
    const eligible: Array<["GET" | "POST", string]> = [
      ["GET", "/api/v1/overview"],
      ["GET", `/api/v1/pool/${POOL}`],
      ["GET", `/api/v1/pool/${POOL}/ohlcv`],
      ["GET", `/api/v1/pool/${POOL}/trades`],
      ["GET", "/api/v1/compare/spyx"],
      ["GET", "/api/v1/rwa/markets"],
      ["GET", "/api/v1/derivatives"],
      ["GET", `/api/actions/attest/${POOL}`],
      ["POST", `/api/actions/attest/${POOL}`],
      ["GET", `/api/actions/guard-swap/${POOL}`],
    ];
    for (const [method, path] of eligible) {
      expect(classifyForceReplayPolicy(method, path)).toBe("eligible");
      const withReplay = buildWorkerUrl(BASE, method, path, undefined, true);
      const withoutReplay = buildWorkerUrl(BASE, method, path, undefined, false);
      expect(withReplay).toContain("force_replay=1");
      expect(withoutReplay).not.toContain("force_replay");
    }
  });

  it("omits ?force_replay=1 on seed-first / stateless routes", () => {
    const noReplay = ["/api/v1/health", "/", "/actions.json", `/api/actions/icon/${POOL}.svg`];
    for (const path of noReplay) {
      expect(classifyForceReplayPolicy("GET", path)).toBe("not_needed");
      const u = buildWorkerUrl(BASE, "GET", path, undefined, true);
      expect(u).not.toContain("force_replay");
    }
  });

  it("enforces <= 16,384-byte Solana Actions POST body limit", () => {
    const small = assertActionPostBodyWithinLimit({ account: POOL });
    expect(new TextEncoder().encode(small).byteLength).toBeLessThan(128);
    const oversized = { account: "A".repeat(16_400) };
    expect(() => assertActionPostBodyWithinLimit(oversized)).toThrow(/16384/);
  });
});
