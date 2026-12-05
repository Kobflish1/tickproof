import type { CacheStatus, CoinGeckoTier, Env, ExecutionContextLike, KVLike } from "./types.js";

export interface CachedRecord<T> {
  value: T;
  storedAt: number;
  ttlMs: number;
  swrMs: number;
}

export interface CacheReadResult<T> {
  value: T;
  cacheStatus: CacheStatus;
  stale: boolean;
  storedAt: number;
}

export interface CacheOptions<T = unknown> {
  key: string;
  ttlMs: number;
  swrMs: number;
  requestUrl?: string;
  bypassRead?: boolean;
  shouldPersist?: (value: T) => boolean;
  degradedL1TtlMs?: number;
}

export interface IpRateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSec: number;
}

const MAX_L1_ENTRIES = 256;
const MAX_IP_ENTRIES = 2048;
const DEFAULT_IP_RPM = 120;
const EDGE_CACHE_MARKER_HEADER = "X-TickProof-Edge-Stored";

export const TIER_PACING_MS: Record<CoinGeckoTier, number> = {
  pro: 130,
  demo: 250,
  public: 2000
};

/**
 * Determine if Cloudflare's `caches.default` can actually persist responses.
 * Per BR-04, `caches.default` is a silent no-op on unzoned `*.workers.dev` subdomains
 * and unavailable in local Node/localhost processes.
 */
export function isCustomZoneCacheEligible(requestUrl?: string): boolean {
  if (!requestUrl) return false;
  try {
    const u = new URL(requestUrl);
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".workers.dev") ||
      host.endsWith(".local")
    ) {
      return false;
    }
    const g = globalThis as unknown as { caches?: { default?: Cache } };
    return Boolean(g.caches && g.caches.default);
  } catch {
    return false;
  }
}

function getEdgeCache(): Cache | null {
  const g = globalThis as unknown as { caches?: { default?: Cache } };
  return g.caches?.default ?? null;
}

function makeEdgeCacheKey(requestUrl: string, key: string): Request {
  const u = new URL(requestUrl);
  u.pathname = `/__tp_cache/${encodeURIComponent(key)}`;
  u.search = "";
  return new Request(u.toString(), { method: "GET" });
}

/**
 * 4-Layer Anti-429 Edge Cache (BR-04):
 * - L1: Bounded in-isolate LRU Map with TTL + stale-while-revalidate (SWR).
 * - L2: Single-flight in-flight Promise deduplication (15 concurrent cold hits -> 1 upstream call).
 * - L3: Shared Cloudflare KV namespace (`env.CACHE_KV`) + strictly custom-zone `caches.default`.
 *       NEVER falsely reports `HIT_EDGE` on unzoned `*.workers.dev`.
 * - L4: Per-bucket minimum-interval upstream pacer + per-IP sliding-window spam throttle.
 */
export class EdgeCacheManager {
  private readonly l1 = new Map<string, CachedRecord<unknown>>();
  private readonly inFlight = new Map<string, Promise<CacheReadResult<unknown>>>();
  private readonly bgRefreshing = new Set<string>();
  private readonly pacerNextAllowed = new Map<string, number>();
  private readonly ipWindows = new Map<string, number[]>();
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(deps?: { now?: () => number; sleep?: (ms: number) => Promise<void> }) {
    this.nowFn = deps?.now ?? (() => Date.now());
    this.sleepFn = deps?.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  }

  public describeBackend(env: Env, requestUrl?: string): string {
    const parts = ["l1_swr", "single_flight"];
    if (env.CACHE_KV) parts.push("kv_shared");
    if (isCustomZoneCacheEligible(requestUrl)) parts.push("zone_cache_api");
    return parts.join("+");
  }

  public clearAll(): void {
    this.l1.clear();
    this.inFlight.clear();
    this.bgRefreshing.clear();
    this.pacerNextAllowed.clear();
    this.ipWindows.clear();
  }

  public getL1Size(): number {
    return this.l1.size;
  }

  private l1Get<T>(key: string): CachedRecord<T> | null {
    const rec = this.l1.get(key);
    if (!rec) return null;
    // Touch for LRU recency
    this.l1.delete(key);
    this.l1.set(key, rec);
    return rec as CachedRecord<T>;
  }

  private l1Set<T>(key: string, rec: CachedRecord<T>): void {
    if (this.l1.has(key)) {
      this.l1.delete(key);
    } else if (this.l1.size >= MAX_L1_ENTRIES) {
      const oldest = this.l1.keys().next().value;
      if (oldest !== undefined) this.l1.delete(oldest);
    }
    this.l1.set(key, rec as CachedRecord<unknown>);
  }

  private async kvGet<T>(kv: KVLike | undefined, key: string): Promise<CachedRecord<T> | null> {
    if (!kv) return null;
    try {
      const parsed = (await kv.get(`tp:v1:${key}`, "json")) as CachedRecord<T> | null;
      if (parsed && typeof parsed.storedAt === "number" && "value" in parsed) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async kvSet<T>(kv: KVLike | undefined, key: string, rec: CachedRecord<T>): Promise<void> {
    if (!kv) return;
    try {
      const expirationTtl = Math.max(60, Math.ceil((rec.ttlMs + rec.swrMs) / 1000));
      await kv.put(`tp:v1:${key}`, JSON.stringify(rec), { expirationTtl });
    } catch {
      // Non-fatal: L1 already holds the entry
    }
  }

  private async edgeGet<T>(requestUrl: string | undefined, key: string): Promise<CachedRecord<T> | null> {
    if (!isCustomZoneCacheEligible(requestUrl) || !requestUrl) return null;
    const edge = getEdgeCache();
    if (!edge) return null;
    try {
      const match = await edge.match(makeEdgeCacheKey(requestUrl, key));
      if (!match || match.headers.get(EDGE_CACHE_MARKER_HEADER) !== "1") return null;
      const parsed = (await match.json()) as CachedRecord<T>;
      if (parsed && typeof parsed.storedAt === "number" && "value" in parsed) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async edgeSet<T>(requestUrl: string | undefined, key: string, rec: CachedRecord<T>): Promise<void> {
    if (!isCustomZoneCacheEligible(requestUrl) || !requestUrl) return;
    const edge = getEdgeCache();
    if (!edge) return;
    try {
      const maxAge = Math.max(10, Math.ceil((rec.ttlMs + rec.swrMs) / 1000));
      const resp = new Response(JSON.stringify(rec), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, s-maxage=${maxAge}, max-age=${maxAge}`,
          [EDGE_CACHE_MARKER_HEADER]: "1"
        }
      });
      await edge.put(makeEdgeCacheKey(requestUrl, key), resp);
    } catch {
      // Non-fatal
    }
  }

  /**
   * L4 upstream token-bucket / min-interval pacer.
   * Ensures concurrent calls serialize their upstream dispatch by at least `minIntervalMs`.
   */
  public async paceUpstream(bucket: string, minIntervalMs: number, disabled = false): Promise<number> {
    if (disabled || minIntervalMs <= 0) return 0;
    const now = this.nowFn();
    const prevNext = this.pacerNextAllowed.get(bucket) ?? 0;
    const scheduled = Math.max(now, prevNext);
    this.pacerNextAllowed.set(bucket, scheduled + minIntervalMs);
    const waitMs = scheduled - now;
    if (waitMs > 0) {
      await this.sleepFn(waitMs);
    }
    return waitMs;
  }

  /**
   * L4 per-IP in-isolate sliding-window request throttle (BR-16).
   * Default 120 req/min so normal burst tests (15 cached hits) pass 15/15 HTTP 200,
   * while abusive spam >120 req/min gets HTTP 429 + Retry-After.
   */
  public checkIpRateLimit(ip: string, env?: Env): IpRateLimitResult {
    const parsedLimit = env?.MAX_IP_RPM ? Number.parseInt(env.MAX_IP_RPM, 10) : DEFAULT_IP_RPM;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_IP_RPM;
    const now = this.nowFn();
    const windowMs = 60_000;
    const cutoff = now - windowMs;

    let stamps = this.ipWindows.get(ip);
    if (!stamps) {
      if (this.ipWindows.size >= MAX_IP_ENTRIES) {
        const oldest = this.ipWindows.keys().next().value;
        if (oldest !== undefined) this.ipWindows.delete(oldest);
      }
      stamps = [];
    } else {
      stamps = stamps.filter((t) => t > cutoff);
    }

    if (stamps.length >= limit) {
      this.ipWindows.set(ip, stamps);
      const oldestInWindow = stamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, limit, retryAfterSec };
    }

    stamps.push(now);
    this.ipWindows.set(ip, stamps);
    return { allowed: true, remaining: Math.max(0, limit - stamps.length), limit, retryAfterSec: 0 };
  }

  private scheduleBackgroundRefresh<T>(
    opts: CacheOptions<T>,
    loader: () => Promise<T>,
    env: Env,
    ctx?: ExecutionContextLike
  ): void {
    if (this.bgRefreshing.has(opts.key)) return;
    this.bgRefreshing.add(opts.key);
    const work = (async () => {
      try {
        const fresh = await loader();
        const persistable = opts.shouldPersist ? opts.shouldPersist(fresh) : true;
        if (!persistable) {
          // Do not overwrite an existing stale healthy entry with a degraded response
          return;
        }
        const rec: CachedRecord<T> = {
          value: fresh,
          storedAt: this.nowFn(),
          ttlMs: opts.ttlMs,
          swrMs: opts.swrMs
        };
        this.l1Set(opts.key, rec);
        await Promise.all([
          this.kvSet(env.CACHE_KV, opts.key, rec),
          this.edgeSet(opts.requestUrl, opts.key, rec)
        ]);
      } catch {
        // Retain stale record until expiry
      } finally {
        this.bgRefreshing.delete(opts.key);
      }
    })();
    if (ctx) {
      ctx.waitUntil(work);
    }
  }

  public async getOrLoad<T>(
    opts: CacheOptions<T>,
    loader: () => Promise<T>,
    env: Env,
    ctx?: ExecutionContextLike
  ): Promise<CacheReadResult<T>> {
    const now = this.nowFn();

    if (!opts.bypassRead) {
      // L1: fast in-isolate check
      const l1Hit = this.l1Get<T>(opts.key);
      if (l1Hit) {
        const age = now - l1Hit.storedAt;
        if (age <= l1Hit.ttlMs) {
          return { value: l1Hit.value, cacheStatus: "HIT_L1", stale: false, storedAt: l1Hit.storedAt };
        }
        if (age <= l1Hit.ttlMs + l1Hit.swrMs) {
          this.scheduleBackgroundRefresh(opts, loader, env, ctx);
          return { value: l1Hit.value, cacheStatus: "HIT_L1", stale: true, storedAt: l1Hit.storedAt };
        }
      }
    }

    // L2: Single-flight deduplication BEFORE awaiting L3 KV / upstream so concurrent cold
    // requests collapse strictly to 1 KV lookup + 1 upstream fetch!
    const existing = this.inFlight.get(opts.key);
    if (existing && !opts.bypassRead) {
      const res = (await existing) as CacheReadResult<T>;
      return {
        ...res,
        cacheStatus: res.cacheStatus === "MISS" ? "HIT_L1" : res.cacheStatus
      };
    }

    const flight = (async (): Promise<CacheReadResult<T>> => {
      if (!opts.bypassRead) {
        // L3a: Shared KV namespace (cross-isolate / cross-PoP on *.workers.dev!)
        const kvHit = await this.kvGet<T>(env.CACHE_KV, opts.key);
        if (kvHit) {
          const age = this.nowFn() - kvHit.storedAt;
          if (age <= kvHit.ttlMs + kvHit.swrMs) {
            this.l1Set(opts.key, kvHit);
            const stale = age > kvHit.ttlMs;
            if (stale) {
              this.scheduleBackgroundRefresh(opts, loader, env, ctx);
            }
            return { value: kvHit.value, cacheStatus: "HIT_KV", stale, storedAt: kvHit.storedAt };
          }
        }

        // L3b: Custom-zone Cache API (ONLY when eligible; skipped on *.workers.dev)
        const edgeHit = await this.edgeGet<T>(opts.requestUrl, opts.key);
        if (edgeHit) {
          const age = this.nowFn() - edgeHit.storedAt;
          if (age <= edgeHit.ttlMs + edgeHit.swrMs) {
            this.l1Set(opts.key, edgeHit);
            const stale = age > edgeHit.ttlMs;
            if (stale) {
              this.scheduleBackgroundRefresh(opts, loader, env, ctx);
            }
            return { value: edgeHit.value, cacheStatus: "HIT_EDGE", stale, storedAt: edgeHit.storedAt };
          }
        }
      }

      // Cold MISS -> call upstream loader once
      const value = await loader();
      const storedAt = this.nowFn();
      const persistable = opts.shouldPersist ? opts.shouldPersist(value) : true;
      if (!persistable) {
        const degradedTtl = Math.min(opts.ttlMs, Math.max(0, opts.degradedL1TtlMs ?? 10_000));
        if (degradedTtl > 0) {
          this.l1Set(opts.key, {
            value,
            storedAt,
            ttlMs: degradedTtl,
            swrMs: 0
          });
        }
        return { value, cacheStatus: "MISS", stale: false, storedAt };
      }
      const rec: CachedRecord<T> = {
        value,
        storedAt,
        ttlMs: opts.ttlMs,
        swrMs: opts.swrMs
      };
      this.l1Set(opts.key, rec);
      const persistPromise = Promise.all([
        this.kvSet(env.CACHE_KV, opts.key, rec),
        this.edgeSet(opts.requestUrl, opts.key, rec)
      ]);
      if (ctx) {
        ctx.waitUntil(persistPromise);
      } else {
        await persistPromise;
      }
      return { value, cacheStatus: "MISS", stale: false, storedAt };
    })();

    if (!opts.bypassRead) {
      this.inFlight.set(opts.key, flight as Promise<CacheReadResult<unknown>>);
    }

    try {
      return await flight;
    } finally {
      if (!opts.bypassRead) {
        this.inFlight.delete(opts.key);
      }
    }
  }
}

export const defaultEdgeCache = new EdgeCacheManager();
