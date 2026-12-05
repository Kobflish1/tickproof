import { describe, expect, it } from "vitest";
import { EdgeCacheManager, TIER_PACING_MS, isCustomZoneCacheEligible } from "../src/cache.js";
import type { Env, KVLike } from "../src/types.js";

function createMockKv(): KVLike & { reads: number; writes: number; store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    reads: 0,
    writes: 0,
    store,
    async get(key: string, type?: "json" | "text") {
      this.reads++;
      const val = store.get(key);
      if (val === undefined) return null;
      return type === "json" ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      this.writes++;
      store.set(key, value);
    }
  } as KVLike & { reads: number; writes: number; store: Map<string, string> };
}

describe("EdgeCacheManager (4-layer anti-429 cache, BR-04)", () => {
  it("collapses 15 concurrent cold requests into strictly 1 upstream call (single-flight)", async () => {
    const cache = new EdgeCacheManager();
    const kv = createMockKv();
    const env: Env = { CACHE_KV: kv };

    let upstreamCalls = 0;
    const loader = async () => {
      upstreamCalls++;
      await new Promise((r) => setTimeout(r, 25));
      return { price: 54.56, seq: upstreamCalls };
    };

    const url = "https://tickproof-edge.example.workers.dev/api/v1/overview";
    const results = await Promise.all(
      Array.from({ length: 15 }, () =>
        cache.getOrLoad({ key: "overview", ttlMs: 60_000, swrMs: 120_000, requestUrl: url }, loader, env)
      )
    );

    expect(upstreamCalls).toBe(1);
    expect(kv.reads).toBe(1);
    expect(kv.writes).toBe(1);
    expect(results).toHaveLength(15);
    expect(results.every((r) => r.value.price === 54.56)).toBe(true);
    expect(results.filter((r) => r.cacheStatus === "MISS")).toHaveLength(1);
    expect(results.filter((r) => r.cacheStatus === "HIT_L1")).toHaveLength(14);
    // Never falsely report HIT_EDGE on *.workers.dev
    expect(results.some((r) => r.cacheStatus === "HIT_EDGE")).toBe(false);

    // Follow-up 15 sequential/parallel reads are all L1 hits with zero upstream calls
    const warm = await Promise.all(
      Array.from({ length: 15 }, () =>
        cache.getOrLoad({ key: "overview", ttlMs: 60_000, swrMs: 120_000, requestUrl: url }, loader, env)
      )
    );
    expect(upstreamCalls).toBe(1);
    expect(warm.every((r) => r.cacheStatus === "HIT_L1")).toBe(true);
  });

  it("serves shared HIT_KV across cold isolates without calling upstream", async () => {
    const kv = createMockKv();
    const env: Env = { CACHE_KV: kv };
    const isolateA = new EdgeCacheManager();
    const isolateB = new EdgeCacheManager();

    let upstreamCalls = 0;
    const loader = async () => {
      upstreamCalls++;
      return { ok: true, id: 42 };
    };

    const r1 = await isolateA.getOrLoad(
      {
        key: "shared:pool",
        ttlMs: 60_000,
        swrMs: 180_000,
        requestUrl: "https://tickproof-edge.example.workers.dev/api/v1/pool/abc"
      },
      loader,
      env
    );
    expect(r1.cacheStatus).toBe("MISS");
    expect(upstreamCalls).toBe(1);

    // Brand-new isolate with empty L1 hits shared KV
    const r2 = await isolateB.getOrLoad(
      {
        key: "shared:pool",
        ttlMs: 60_000,
        swrMs: 180_000,
        requestUrl: "https://tickproof-edge.example.workers.dev/api/v1/pool/abc"
      },
      loader,
      env
    );
    expect(r2.cacheStatus).toBe("HIT_KV");
    expect(r2.value).toEqual({ ok: true, id: 42 });
    expect(upstreamCalls).toBe(1);

    // Subsequent call in isolateB is promoted to L1
    const r3 = await isolateB.getOrLoad(
      {
        key: "shared:pool",
        ttlMs: 60_000,
        swrMs: 180_000,
        requestUrl: "https://tickproof-edge.example.workers.dev/api/v1/pool/abc"
      },
      loader,
      env
    );
    expect(r3.cacheStatus).toBe("HIT_L1");
    expect(upstreamCalls).toBe(1);
  });

  it("rejects custom-zone Cache API eligibility on *.workers.dev and localhost", () => {
    expect(isCustomZoneCacheEligible("https://tickproof-edge.abc.workers.dev/api/v1/overview")).toBe(false);
    expect(isCustomZoneCacheEligible("http://localhost:8787/api/v1/overview")).toBe(false);
    expect(isCustomZoneCacheEligible("http://127.0.0.1:8787/api/v1/overview")).toBe(false);
    // In Node without global `caches.default`, custom zone also safely returns false
    expect(isCustomZoneCacheEligible("https://api.tickproof.finance/api/v1/overview")).toBe(false);
  });

  it("performs stale-while-revalidate refresh via ctx.waitUntil", async () => {
    let fakeNow = 1_000_000;
    const cache = new EdgeCacheManager({ now: () => fakeNow });
    const env: Env = {};
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(p: Promise<unknown>) {
        pending.push(p);
      }
    };

    let version = 1;
    const loader = async () => ({ v: version++ });

    const r1 = await cache.getOrLoad({ key: "swr", ttlMs: 1000, swrMs: 5000 }, loader, env, ctx);
    expect(r1.value.v).toBe(1);
    expect(r1.stale).toBe(false);

    // Move into SWR window (age = 2000ms > ttl 1000ms, <= 6000ms)
    fakeNow += 2000;
    const r2 = await cache.getOrLoad({ key: "swr", ttlMs: 1000, swrMs: 5000 }, loader, env, ctx);
    expect(r2.cacheStatus).toBe("HIT_L1");
    expect(r2.stale).toBe(true);
    expect(r2.value.v).toBe(1);

    await Promise.all(pending);

    const r3 = await cache.getOrLoad({ key: "swr", ttlMs: 1000, swrMs: 5000 }, loader, env, ctx);
    expect(r3.cacheStatus).toBe("HIT_L1");
    expect(r3.stale).toBe(false);
    expect(r3.value.v).toBe(2);
  });

  it("paces upstream requests according to tier spacing (2000ms public, 250ms demo, 130ms pro)", async () => {
    let fakeNow = 10_000;
    const waits: number[] = [];
    const cache = new EdgeCacheManager({
      now: () => fakeNow,
      sleep: async (ms: number) => {
        waits.push(ms);
        fakeNow += ms;
      }
    });

    expect(TIER_PACING_MS.public).toBe(2000);
    expect(TIER_PACING_MS.demo).toBe(250);
    expect(TIER_PACING_MS.pro).toBe(130);

    await cache.paceUpstream("cg:public", TIER_PACING_MS.public);
    await cache.paceUpstream("cg:public", TIER_PACING_MS.public);
    await cache.paceUpstream("cg:public", TIER_PACING_MS.public);
    expect(waits).toEqual([2000, 2000]);

    const demoWaitsStart = waits.length;
    await cache.paceUpstream("cg:demo", TIER_PACING_MS.demo);
    await cache.paceUpstream("cg:demo", TIER_PACING_MS.demo);
    expect(waits.slice(demoWaitsStart)).toEqual([250]);

    const proWaitsStart = waits.length;
    await cache.paceUpstream("cg:pro", TIER_PACING_MS.pro);
    await cache.paceUpstream("cg:pro", TIER_PACING_MS.pro);
    expect(waits.slice(proWaitsStart)).toEqual([130]);
  });

  it("allows burst traffic up to 120 req/min and throttles excess with Retry-After", () => {
    let fakeNow = 50_000;
    const cache = new EdgeCacheManager({ now: () => fakeNow });

    for (let i = 0; i < 120; i++) {
      const r = cache.checkIpRateLimit("203.0.113.9");
      expect(r.allowed).toBe(true);
    }
    const blocked = cache.checkIpRateLimit("203.0.113.9");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);

    // Different IP is unaffected
    expect(cache.checkIpRateLimit("203.0.113.10").allowed).toBe(true);

    // After window elapses, IP is allowed again
    fakeNow += 61_000;
    expect(cache.checkIpRateLimit("203.0.113.9").allowed).toBe(true);
  });
});
