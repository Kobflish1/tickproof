import { FROZEN_CORE_LOCK } from "../lib/constants";

export type ForceReplayPolicy = "eligible" | "forbidden" | "not_needed";
export type HttpMethod = "GET" | "POST";

export interface WorkerRouteSpec {
  id: string;
  index: number;
  method: HttpMethod;
  template: string;
  description: string;
  forceReplayPolicy: ForceReplayPolicy;
  reason: string;
}

/**
 * Exact 13-route frozen Cloudflare Worker contract with 3-way ?force_replay=1 matrix (BR-SYNTH-07).
 * Note: /api/actions/guard-swap/:pool has distinct GET (eligible) vs POST (forbidden) semantics.
 */
export const WORKER_ROUTE_SPECS: readonly WorkerRouteSpec[] = [
  {
    id: "health",
    index: 1,
    method: "GET",
    template: "/api/v1/health",
    description: "Service health, CoinGecko tier, snapshot SHA-256, and Solana slot",
    forceReplayPolicy: "not_needed",
    reason: "Seed-first diagnostic route; no upstream fetch required.",
  },
  {
    id: "overview",
    index: 2,
    method: "GET",
    template: "/api/v1/overview",
    description: "Spot prices, 9 flagship pools, 40 RWA rows, and derivatives summary",
    forceReplayPolicy: "eligible",
    reason: "Returns deterministic golden replay when ?force_replay=1 is supplied.",
  },
  {
    id: "pool_detail",
    index: 3,
    method: "GET",
    template: "/api/v1/pool/:addr",
    description: "Pool dossier, decoded RPC account state, Token-2022 TLV, and Q1-Q8 hygiene",
    forceReplayPolicy: "eligible",
    reason: "Replays embedded RPC & market snapshot deterministically.",
  },
  {
    id: "pool_ohlcv",
    index: 4,
    method: "GET",
    template: "/api/v1/pool/:addr/ohlcv",
    description: "Hourly (168h) or daily (180d) OHLCV candles from GeckoTerminal",
    forceReplayPolicy: "eligible",
    reason: "Supports ?tf=hour|day&limit=168|180 in snapshot replay mode.",
  },
  {
    id: "pool_trades",
    index: 5,
    method: "GET",
    template: "/api/v1/pool/:addr/trades",
    description: "Recent 50 on-chain trades for pools with recorded replay flow",
    forceReplayPolicy: "eligible",
    reason: "Returns embedded 50-trade ledger or honest empty list in replay.",
  },
  {
    id: "compare_spyx",
    index: 6,
    method: "GET",
    template: "/api/v1/compare/spyx",
    description: "SPYx/USDC 1 bps vs 10 bps fee-tier duel with dual 168h OHLCV",
    forceReplayPolicy: "eligible",
    reason: "Deterministic side-by-side comparison payload.",
  },
  {
    id: "rwa_markets",
    index: 7,
    method: "GET",
    template: "/api/v1/rwa/markets",
    description: "25 Solana xStocks, 7 EVM bStocks, 8 other tokenized stocks, NYSE status",
    forceReplayPolicy: "eligible",
    reason: "Pins NYSE session to snapshot capture timestamp in replay.",
  },
  {
    id: "derivatives",
    index: 8,
    method: "GET",
    template: "/api/v1/derivatives",
    description: "Perpetual funding contracts (59 replay rows, 15 exchanges, 5 RWA refs)",
    forceReplayPolicy: "eligible",
    reason: "Client normalizes exchange aliases because replay ignores ?exchange=.",
  },
  {
    id: "jupiter_quote",
    index: 9,
    method: "GET",
    template: "/api/v1/jupiter/quote",
    description: "Live hygiene-vetoed Jupiter Swap API v1 quote proxy",
    forceReplayPolicy: "forbidden",
    reason: "Worker rejects ?force_replay=1 with HTTP 400 FORCE_REPLAY_NOT_ALLOWED.",
  },
  {
    id: "actions_json",
    index: 10,
    method: "GET",
    template: "/actions.json",
    description: "Origin-root Solana Actions v2.2.1 discovery rules (sRFC 31)",
    forceReplayPolicy: "not_needed",
    reason: "Static Actions discovery manifest; never needs replay flag.",
  },
  {
    id: "action_attest_get",
    index: 11,
    method: "GET",
    template: "/api/actions/attest/:pool",
    description: "Solana Action metadata card for SPL Memo v2 risk receipt attestation",
    forceReplayPolicy: "eligible",
    reason: "Deterministic card preview with ?force_replay=1.",
  },
  {
    id: "action_attest_post",
    index: 11,
    method: "POST",
    template: "/api/actions/attest/:pool",
    description: "Unsigned legacy tx containing exact 86-byte SPL Memo v2 attestation",
    forceReplayPolicy: "eligible",
    reason: "Supports ?attest_quarantine=1 for quarantined pool attestation.",
  },
  {
    id: "action_guard_swap_get",
    index: 12,
    method: "GET",
    template: "/api/actions/guard-swap/:pool",
    description: "Solana Action metadata card for hygiene-vetoed swap execution",
    forceReplayPolicy: "eligible",
    reason: "GET metadata inspection supports deterministic replay.",
  },
  {
    id: "action_guard_swap_post",
    index: 12,
    method: "POST",
    template: "/api/actions/guard-swap/:pool",
    description: "Build guarded swap tx (enforces HTTP 400 HYGIENE_VETO on spoof pools)",
    forceReplayPolicy: "forbidden",
    reason: "Worker rejects ?force_replay=1 with HTTP 400 FORCE_REPLAY_NOT_ALLOWED.",
  },
  {
    id: "action_icon",
    index: 13,
    method: "GET",
    template: "/api/actions/icon/:pool.svg",
    description: "Dynamic crisp SVG Blink card icon rendered by frozen Worker",
    forceReplayPolicy: "not_needed",
    reason: "Stateless SVG badge route; no replay flag required.",
  },
] as const;

export function classifyForceReplayPolicy(
  method: HttpMethod,
  pathname: string
): ForceReplayPolicy {
  const clean = pathname.split("?")[0] ?? pathname;
  if (clean === "/api/v1/jupiter/quote") return "forbidden";
  if (method === "POST" && clean.startsWith("/api/actions/guard-swap/")) return "forbidden";

  if (
    clean === "/" ||
    clean === "/api/v1/health" ||
    clean === "/actions.json" ||
    clean.startsWith("/api/actions/icon/")
  ) {
    return "not_needed";
  }

  if (
    clean === "/api/v1/overview" ||
    clean === "/api/v1/compare/spyx" ||
    clean === "/api/v1/rwa/markets" ||
    clean === "/api/v1/derivatives" ||
    clean.startsWith("/api/v1/pool/") ||
    clean.startsWith("/api/actions/attest/") ||
    (method === "GET" && clean.startsWith("/api/actions/guard-swap/"))
  ) {
    return "eligible";
  }

  return "not_needed";
}

/**
 * Construct a Worker URL strictly enforcing the 3-way ?force_replay=1 guard (BR-SYNTH-07).
 * Any caller-supplied force_replay param on a forbidden route is stripped automatically.
 */
export function buildWorkerUrl(
  baseUrl: string,
  method: HttpMethod,
  pathname: string,
  query?: Record<string, string | number | boolean | undefined | null>,
  wantReplay = false
): string {
  const trimmedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const url = new URL(`${trimmedBase}${normalizedPath}`);
  const policy = classifyForceReplayPolicy(method, normalizedPath);

  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue;
      if (k === "force_replay" && policy === "forbidden") continue;
      url.searchParams.set(k, String(v));
    }
  }

  if (policy === "forbidden") {
    url.searchParams.delete("force_replay");
  } else if (policy === "eligible" && wantReplay) {
    url.searchParams.set("force_replay", "1");
  }

  return url.toString();
}

export function assertActionPostBodyWithinLimit(payload: unknown): string {
  const serialized = typeof payload === "string" ? payload : JSON.stringify(payload);
  const bytes = new TextEncoder().encode(serialized).byteLength;
  if (bytes > FROZEN_CORE_LOCK.maxActionPostBytes) {
    throw new RangeError(
      `Solana Action POST body (${bytes} B) exceeds frozen Worker cap of ${FROZEN_CORE_LOCK.maxActionPostBytes} B`
    );
  }
  return serialized;
}

export function resolveApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const override = params.get("api");
    if (override && /^https?:\/\//i.test(override.trim())) {
      return override.trim().replace(/\/+$/, "");
    }
  }
  const envBase =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_API_BASE_URL ?? "";
  if (envBase && /^https?:\/\//i.test(envBase.trim())) {
    return envBase.trim().replace(/\/+$/, "");
  }
  return FROZEN_CORE_LOCK.defaultWorkerUrl;
}
