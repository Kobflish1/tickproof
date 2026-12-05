import type {
  ActionAttestPostResponse,
  ActionGetMetadata,
  ActionGuardSwapPostResponse,
  ActionsManifestResponse,
  ApiErrorBody,
  CompareSpyxResponse,
  DerivativesResponse,
  HealthResponse,
  JupiterQuoteApiResponse,
  OhlcvResponse,
  OverviewResponse,
  PoolDetailResponse,
  Provenance,
  RwaMarketsResponse,
  TradesResponse
} from "../types/api";

/**
 * TickProof Browser API Client (`BR-05` / `G08` strict zero-key boundary).
 *
 * ALL HTTP requests are routed strictly through `VITE_API_BASE_URL`
 * (our Cloudflare Worker `tickproof-edge` or zero-account `local-proxy/server.mjs`).
 * Configure `VITE_API_BASE_URL` in your shell / build env (default: `http://127.0.0.1:8787`).
 * Zero upstream API keys and zero direct CoinGecko / Jupiter browser calls ever exist here.
 */
export const DEFAULT_API_BASE_URL = "http://127.0.0.1:8787";

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function resolveApiBaseUrl(override?: string): string {
  const envUrl =
    typeof import.meta !== "undefined" && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : undefined;
  const raw = (override ?? envUrl ?? DEFAULT_API_BASE_URL).trim();
  const normalized = raw.replace(/\/+$/, "");
  return normalized.length > 0 ? normalized : DEFAULT_API_BASE_URL;
}

export function isValidSolanaBase58(value: string): boolean {
  return BASE58_RE.test(value.trim());
}

export class TickProofApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly body: ApiErrorBody | null;

  constructor(status: number, message: string, code = "API_ERROR", body: ApiErrorBody | null = null) {
    super(message);
    this.name = "TickProofApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof TickProofApiError && err.code === "ABORTED";
}

export interface RequestOptions {
  forceReplay?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  onProvenance?: (p: Provenance) => void;
}

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<T> {
  const base = resolveApiBaseUrl();
  const url = new URL(`${base}${path.startsWith("/") ? path : `/${path}`}`);
  if (options.forceReplay && !url.searchParams.has("force_replay")) {
    url.searchParams.set("force_replay", "1");
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new TickProofApiError(0, "Request cancelled", "ABORTED");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const resp = await fetch(url.toString(), {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.headers ?? {})
      },
      signal: controller.signal
    });

    const text = await resp.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!resp.ok) {
      const errBody =
        parsed && typeof parsed === "object" ? (parsed as ApiErrorBody) : null;
      throw new TickProofApiError(
        resp.status,
        errBody?.message || `HTTP ${resp.status} from ${path}`,
        errBody?.error || `HTTP_${resp.status}`,
        errBody
      );
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      "provenance" in parsed &&
      (parsed as { provenance?: Provenance }).provenance &&
      options.onProvenance
    ) {
      options.onProvenance((parsed as { provenance: Provenance }).provenance);
    }

    return parsed as T;
  } catch (err) {
    if (err instanceof TickProofApiError) throw err;
    if (externalSignal?.aborted) {
      throw new TickProofApiError(0, "Request cancelled", "ABORTED");
    }
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw new TickProofApiError(
        408,
        `Edge proxy timeout after ${Math.round(timeoutMs / 1000)}s (${path})`,
        "TIMEOUT"
      );
    }
    throw new TickProofApiError(
      0,
      `Cannot reach TickProof edge proxy at ${base}. Ensure local-proxy/server.mjs or tickproof-edge Worker is running.`,
      "NETWORK_ERROR"
    );
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export const tickproofApi = {
  getBaseUrl(): string {
    return resolveApiBaseUrl();
  },

  getActionIconUrl(poolAddress: string): string {
    return `${resolveApiBaseUrl()}/api/actions/icon/${encodeURIComponent(poolAddress)}.svg`;
  },

  getActionAttestUrl(
    poolAddress: string,
    cluster: "devnet" | "mainnet" = "devnet",
    attestQuarantine = false
  ): string {
    const qs = new URLSearchParams({ cluster });
    if (attestQuarantine) qs.set("attest_quarantine", "1");
    return `${resolveApiBaseUrl()}/api/actions/attest/${encodeURIComponent(poolAddress)}?${qs.toString()}`;
  },

  getActionGuardSwapUrl(poolAddress: string): string {
    return `${resolveApiBaseUrl()}/api/actions/guard-swap/${encodeURIComponent(poolAddress)}`;
  },

  getDialToPreviewUrl(actionUrl: string): string {
    return `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}`;
  },

  getHealth(options?: RequestOptions): Promise<HealthResponse> {
    return fetchJson<HealthResponse>("/api/v1/health", { method: "GET" }, options);
  },

  getOverview(options?: RequestOptions): Promise<OverviewResponse> {
    return fetchJson<OverviewResponse>("/api/v1/overview", { method: "GET" }, options);
  },

  getPool(addr: string, options?: RequestOptions): Promise<PoolDetailResponse> {
    return fetchJson<PoolDetailResponse>(
      `/api/v1/pool/${encodeURIComponent(addr)}`,
      { method: "GET" },
      options
    );
  },

  getPoolOhlcv(
    addr: string,
    tf: "hour" | "day",
    limit?: number,
    options?: RequestOptions
  ): Promise<OhlcvResponse> {
    const qs = new URLSearchParams({
      tf,
      limit: String(limit ?? (tf === "day" ? 180 : 168))
    });
    return fetchJson<OhlcvResponse>(
      `/api/v1/pool/${encodeURIComponent(addr)}/ohlcv?${qs.toString()}`,
      { method: "GET" },
      options
    );
  },

  getPoolTrades(addr: string, options?: RequestOptions): Promise<TradesResponse> {
    return fetchJson<TradesResponse>(
      `/api/v1/pool/${encodeURIComponent(addr)}/trades`,
      { method: "GET" },
      options
    );
  },

  getCompareSpyx(options?: RequestOptions): Promise<CompareSpyxResponse> {
    return fetchJson<CompareSpyxResponse>("/api/v1/compare/spyx", { method: "GET" }, options);
  },

  getRwaMarkets(options?: RequestOptions): Promise<RwaMarketsResponse> {
    return fetchJson<RwaMarketsResponse>("/api/v1/rwa/markets", { method: "GET" }, options);
  },

  getDerivatives(
    asset: "ALL" | "SOL" | "BTC" | "ETH" | "RWA" = "ALL",
    options?: RequestOptions
  ): Promise<DerivativesResponse> {
    const qs = new URLSearchParams({ asset });
    return fetchJson<DerivativesResponse>(
      `/api/v1/derivatives?${qs.toString()}`,
      { method: "GET" },
      options
    );
  },

  getJupiterQuote(
    params: {
      pool: string;
      inputMint: string;
      outputMint: string;
      amount: string;
      slippageBps?: number;
    },
    options?: RequestOptions
  ): Promise<JupiterQuoteApiResponse> {
    const qs = new URLSearchParams({
      pool: params.pool,
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      amount: params.amount,
      slippageBps: String(params.slippageBps ?? 50)
    });
    return fetchJson<JupiterQuoteApiResponse>(
      `/api/v1/jupiter/quote?${qs.toString()}`,
      { method: "GET" },
      { ...options, timeoutMs: 12_000 }
    );
  },

  getActionsManifest(options?: RequestOptions): Promise<ActionsManifestResponse> {
    return fetchJson<ActionsManifestResponse>("/actions.json", { method: "GET" }, options);
  },

  getAttestBlinkMetadata(
    poolAddress: string,
    cluster: "devnet" | "mainnet" = "devnet",
    attestQuarantine = false,
    options?: RequestOptions
  ): Promise<ActionGetMetadata> {
    const qs = new URLSearchParams({ cluster });
    if (attestQuarantine) qs.set("attest_quarantine", "1");
    return fetchJson<ActionGetMetadata>(
      `/api/actions/attest/${encodeURIComponent(poolAddress)}?${qs.toString()}`,
      { method: "GET" },
      options
    );
  },

  postAttestBlink(
    poolAddress: string,
    account: string,
    cluster: "devnet" | "mainnet" = "devnet",
    attestQuarantine = false,
    options?: RequestOptions,
    receiptSha256?: string
  ): Promise<ActionAttestPostResponse> {
    const qs = new URLSearchParams({ cluster });
    if (attestQuarantine) qs.set("attest_quarantine", "1");
    const body: { account: string; receipt_sha256?: string } = { account };
    if (receiptSha256 && /^[0-9a-f]{64}$/i.test(receiptSha256.trim())) {
      body.receipt_sha256 = receiptSha256.trim().toLowerCase();
    }
    return fetchJson<ActionAttestPostResponse>(
      `/api/actions/attest/${encodeURIComponent(poolAddress)}?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      },
      options
    );
  },

  getGuardSwapBlinkMetadata(
    poolAddress: string,
    options?: RequestOptions
  ): Promise<ActionGetMetadata> {
    return fetchJson<ActionGetMetadata>(
      `/api/actions/guard-swap/${encodeURIComponent(poolAddress)}`,
      { method: "GET" },
      options
    );
  },

  postGuardSwapBlink(
    poolAddress: string,
    account: string,
    amountHuman: string,
    slippageBps = 50,
    options?: RequestOptions
  ): Promise<ActionGuardSwapPostResponse> {
    const qs = new URLSearchParams({
      amount: amountHuman,
      slippageBps: String(slippageBps)
    });
    return fetchJson<ActionGuardSwapPostResponse>(
      `/api/actions/guard-swap/${encodeURIComponent(poolAddress)}?${qs.toString()}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account })
      },
      { ...options, timeoutMs: 14_000 }
    );
  }
};
