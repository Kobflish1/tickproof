import {
  assertActionPostBodyWithinLimit,
  buildWorkerUrl,
  resolveApiBaseUrl,
} from "./routes";
import { normalizeCandlesAscending, normalizeSnapshotTrades } from "./normalizers";
import type {
  ActionGetPayload,
  ActionsJsonResponse,
  CompareSpyxResponse,
  DataTierMode,
  DerivativesResponse,
  GoldenReplayDump,
  GoldenSnapshotFixture,
  HealthResponse,
  OhlcvCandleTuple,
  OverviewResponse,
  PoolDetailResponse,
  PoolTrade,
  RwaMarketsResponse,
} from "./types";

async function fetchJsonWithTimeout<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 7500
): Promise<{ ok: boolean; status: number; data: T | null; errorText?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let parsed: T | null = null;
    try {
      parsed = text ? (JSON.parse(text) as T) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      return { ok: false, status: res.status, data: parsed, errorText: text.slice(0, 240) };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      errorText: err instanceof Error ? err.message : "Network error",
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface LiveBundleResult {
  dump: GoldenReplayDump;
  tier: DataTierMode;
  warning: string | null;
}

/** Fetch core views live from Worker; cleanly falls back to OFFLINE_BUNDLE on any outage. */
export async function fetchLiveWorkerBundle(
  fallback: GoldenReplayDump,
  baseUrl = resolveApiBaseUrl()
): Promise<LiveBundleResult> {
  const [healthR, overviewR, compareR, rwaR, derivR, actionsR] = await Promise.all([
    fetchJsonWithTimeout<HealthResponse>(buildWorkerUrl(baseUrl, "GET", "/api/v1/health")),
    fetchJsonWithTimeout<OverviewResponse>(buildWorkerUrl(baseUrl, "GET", "/api/v1/overview")),
    fetchJsonWithTimeout<CompareSpyxResponse>(
      buildWorkerUrl(baseUrl, "GET", "/api/v1/compare/spyx")
    ),
    fetchJsonWithTimeout<RwaMarketsResponse>(buildWorkerUrl(baseUrl, "GET", "/api/v1/rwa/markets")),
    fetchJsonWithTimeout<DerivativesResponse>(
      buildWorkerUrl(baseUrl, "GET", "/api/v1/derivatives", { asset: "ALL" })
    ),
    fetchJsonWithTimeout<ActionsJsonResponse>(buildWorkerUrl(baseUrl, "GET", "/actions.json")),
  ]);

  if (!overviewR.ok || !overviewR.data) {
    return {
      dump: fallback,
      tier: "OFFLINE_BUNDLE",
      warning: `Edge Worker (${baseUrl}) unreachable or rate-limited (HTTP ${overviewR.status || "timeout"}). Serving local deterministic offline bundle.`,
    };
  }

  return {
    tier: "LIVE",
    warning: null,
    dump: {
      health: healthR.ok && healthR.data ? healthR.data : fallback.health,
      overview: overviewR.data,
      compare_spyx: compareR.ok && compareR.data ? compareR.data : fallback.compare_spyx,
      rwa_markets: rwaR.ok && rwaR.data ? rwaR.data : fallback.rwa_markets,
      derivatives: derivR.ok && derivR.data ? derivR.data : fallback.derivatives,
      actions_json: actionsR.ok && actionsR.data ? actionsR.data : fallback.actions_json,
      pools: { ...fallback.pools },
    },
  };
}

export async function fetchPoolDetailAdaptive(
  addr: string,
  mode: DataTierMode,
  fallbackDump: GoldenReplayDump,
  baseUrl = resolveApiBaseUrl()
): Promise<PoolDetailResponse | null> {
  if (mode === "LIVE") {
    const url = buildWorkerUrl(baseUrl, "GET", `/api/v1/pool/${addr}`);
    const r = await fetchJsonWithTimeout<PoolDetailResponse>(url);
    if (r.ok && r.data) return r.data;
  }
  return fallbackDump.pools[addr] ?? null;
}

export async function fetchPoolOhlcvAdaptive(
  addr: string,
  tf: "hour" | "day",
  mode: DataTierMode,
  fixture: GoldenSnapshotFixture | null,
  fallbackDump: GoldenReplayDump,
  baseUrl = resolveApiBaseUrl()
): Promise<OhlcvCandleTuple[]> {
  if (mode === "LIVE") {
    const url = buildWorkerUrl(baseUrl, "GET", `/api/v1/pool/${addr}/ohlcv`, {
      tf,
      limit: tf === "hour" ? 168 : 180,
    });
    const r = await fetchJsonWithTimeout<{ candles?: OhlcvCandleTuple[] }>(url);
    if (r.ok && r.data?.candles) {
      return normalizeCandlesAscending(r.data.candles);
    }
  }

  if (fixture) {
    const map = tf === "hour" ? fixture.ohlcv_hour : fixture.ohlcv_day;
    const raw = map?.[addr];
    if (raw && raw.length > 0) return normalizeCandlesAscending(raw);
  }

  if (tf === "hour") {
    if (addr === fallbackDump.compare_spyx.pool_10bps.address) {
      return normalizeCandlesAscending(fallbackDump.compare_spyx.ohlcv_10bps.candles);
    }
    if (addr === fallbackDump.compare_spyx.pool_1bps.address) {
      return normalizeCandlesAscending(fallbackDump.compare_spyx.ohlcv_1bps.candles);
    }
  }
  return [];
}

export async function fetchPoolTradesAdaptive(
  addr: string,
  mode: DataTierMode,
  fixture: GoldenSnapshotFixture | null,
  baseUrl = resolveApiBaseUrl()
): Promise<PoolTrade[]> {
  if (mode === "LIVE") {
    const url = buildWorkerUrl(baseUrl, "GET", `/api/v1/pool/${addr}/trades`);
    const r = await fetchJsonWithTimeout<{ trades?: PoolTrade[] }>(url);
    if (r.ok && Array.isArray(r.data?.trades)) {
      return r.data.trades;
    }
  }
  const raw = fixture?.trades?.[addr];
  return raw ? normalizeSnapshotTrades(raw) : [];
}

export async function fetchLiveActionGet(
  kind: "attest" | "guard-swap",
  poolAddr: string,
  wantReplay: boolean,
  baseUrl = resolveApiBaseUrl()
): Promise<{ ok: boolean; status: number; url: string; data: ActionGetPayload | null; errorText?: string }> {
  const path = `/api/actions/${kind}/${poolAddr}`;
  const url = buildWorkerUrl(baseUrl, "GET", path, undefined, wantReplay);
  const res = await fetchJsonWithTimeout<ActionGetPayload>(url, { method: "GET" });
  return { ...res, url };
}

/**
 * Execute POST /api/actions/attest/:pool or /api/actions/guard-swap/:pool.
 * Enforces <= 16,384 B cap and NEVER appends ?force_replay=1 to POST guard-swap (BR-SYNTH-07).
 */
export async function postLiveAction(
  kind: "attest" | "guard-swap",
  poolAddr: string,
  accountPubkey: string,
  options?: { attestQuarantine?: boolean; amountUsd?: number; wantReplay?: boolean },
  baseUrl = resolveApiBaseUrl()
): Promise<{
  ok: boolean;
  status: number;
  url: string;
  data: Record<string, unknown> | null;
  errorText?: string;
}> {
  const path = `/api/actions/${kind}/${poolAddr}`;
  const query: Record<string, string | number | undefined> = {};
  if (kind === "attest" && options?.attestQuarantine) {
    query.attest_quarantine = "1";
  }
  if (kind === "guard-swap" && options?.amountUsd) {
    query.amount = String(options.amountUsd);
  }
  // buildWorkerUrl strips/refuses force_replay on POST guard-swap automatically
  const url = buildWorkerUrl(baseUrl, "POST", path, query, Boolean(options?.wantReplay));
  const body = assertActionPostBodyWithinLimit({ account: accountPubkey });
  const res = await fetchJsonWithTimeout<Record<string, unknown>>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { ...res, url };
}
