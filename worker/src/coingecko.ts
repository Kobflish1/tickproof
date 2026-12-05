import { TIER_PACING_MS, type EdgeCacheManager } from "./cache.js";
import { BACKED_XSTOCKS_ALLOWLIST, USDC_MINT, USDT_MINT, WSOL_MINT } from "./solanaRpc.js";
import type {
  CoinGeckoTier,
  DerivRow,
  Env,
  ExchangeRow,
  NyseSession,
  OhlcvCandle,
  PoolTokenMeta,
  PoolTrade,
  RwaMarketRow,
  SourceRef
} from "./types.js";

export const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
export const CG_PUBLIC_BASE = "https://api.coingecko.com/api/v3";
export const GT_PUBLIC_BASE = "https://api.geckoterminal.com/api/v2";
export const GT_ACCEPT_HEADER = "application/json;version=20230302";
export const WORKER_USER_AGENT = "TickProof-Edge/1.0 (+https://kobflish1.github.io/tickproof/)";

export const DEFAULT_XSTOCK_FALLBACK_IDS = [
  "sp500-xstock",
  "nasdaq-xstock",
  "nvidia-xstock",
  "tesla-xstock",
  "circle-xstock",
  "spacex-xstocks",
  "strategy-pp-variable-xstock"
] as const;

export const XSTOCK_ID_TO_SOLANA_MINT: Record<string, string> = Object.fromEntries(
  Object.entries(BACKED_XSTOCKS_ALLOWLIST).map(([mint, meta]) => [meta.coinId, mint])
);

export const KNOWN_BSTOCK_IDS = new Set<string>([
  "nvidia-bstocks",
  "circle-internet-group-bstock",
  "spacex-bstocks-tokenized-stock",
  "alphabet-bstocks-tokenized-stock"
]);

/**
 * BR-12: Explicit funding interval hours lookup by CoinGecko derivatives `exchange_id`.
 * Unlisted exchanges are NEVER blindly assumed to be 8h — they get `cadence_mapped: false`.
 */
export const EXCHANGE_FUNDING_INTERVAL_HOURS: Record<string, number> = {
  binance_futures: 8,
  bybit: 8,
  okex_swap: 8,
  bitget_futures: 8,
  gate: 8,
  gate_futures: 8,
  deribit: 8,
  kucoin_futures: 8,
  mxc_futures: 8,
  huobi_dm: 8,
  bingx_futures: 8,
  phemex_futures: 8,
  bitmex: 8,
  crypto_com_futures: 8,
  kraken_futures: 1,
  coinbase_international_derivatives: 1,
  dydx_perpetual: 1,
  hyperliquid: 1,
  drift_protocol: 1,
  vertex_protocol_derivatives: 1,
  aevo: 1,
  aster: 4,
  jupiter_perpetual: 1,
  paradex: 8,
  backpack_futures: 1,
  woofi_pro: 8
};

/**
 * CoinGecko `/api/v3/derivatives` returns display `market` names without `exchange_id`.
 * Map verified display names to canonical `exchange_id` keys for `EXCHANGE_FUNDING_INTERVAL_HOURS`.
 */
export const MARKET_NAME_TO_EXCHANGE_ID: Record<string, string> = {
  "binance (futures)": "binance_futures",
  "bybit (futures)": "bybit",
  "okx (futures)": "okex_swap",
  "bitget futures": "bitget_futures",
  "gate.io (futures)": "gate",
  "gate (futures)": "gate",
  deribit: "deribit",
  "kucoin futures": "kucoin_futures",
  "mexc (futures)": "mxc_futures",
  "htx futures": "huobi_dm",
  "huobi futures": "huobi_dm",
  "bingx (futures)": "bingx_futures",
  "phemex (futures)": "phemex_futures",
  bitmex: "bitmex",
  "crypto.com exchange (futures)": "crypto_com_futures",
  "kraken (futures)": "kraken_futures",
  "coinbase international exchange (derivatives)": "coinbase_international_derivatives",
  "dydx perpetual": "dydx_perpetual",
  "dydx chain": "dydx_perpetual",
  hyperliquid: "hyperliquid",
  "hyperliquid (futures)": "hyperliquid",
  "drift protocol": "drift_protocol",
  "vertex protocol (derivatives)": "vertex_protocol_derivatives",
  aevo: "aevo",
  aster: "aster",
  "aster (futures)": "aster",
  "jupiter perpetual exchange": "jupiter_perpetual",
  paradex: "paradex",
  "backpack exchange (futures)": "backpack_futures",
  "woofi pro": "woofi_pro"
};

export interface CoinGeckoClientConfig {
  tier: CoinGeckoTier;
  cgBaseUrl: string;
  onchainBaseUrl: string;
  useProOnchain: boolean;
  cgHeaders: Record<string, string>;
  gtHeaders: Record<string, string>;
  minIntervalMs: number;
  pacingDisabled: boolean;
}

export function resolveCoinGeckoConfig(env: Env): CoinGeckoClientConfig {
  const proKey = env.COINGECKO_PRO_API_KEY?.trim();
  const demoKey = env.COINGECKO_DEMO_API_KEY?.trim();
  const pacingDisabled = env.DISABLE_UPSTREAM_PACING === "1";

  if (proKey) {
    return {
      tier: "pro",
      cgBaseUrl: CG_PRO_BASE,
      onchainBaseUrl: `${CG_PRO_BASE}/onchain`,
      useProOnchain: true,
      cgHeaders: {
        Accept: "application/json",
        "User-Agent": WORKER_USER_AGENT,
        "x-cg-pro-api-key": proKey
      },
      gtHeaders: {
        Accept: "application/json",
        "User-Agent": WORKER_USER_AGENT,
        "x-cg-pro-api-key": proKey
      },
      minIntervalMs: TIER_PACING_MS.pro,
      pacingDisabled
    };
  }

  if (demoKey) {
    return {
      tier: "demo",
      cgBaseUrl: CG_PUBLIC_BASE,
      onchainBaseUrl: GT_PUBLIC_BASE,
      useProOnchain: false,
      cgHeaders: {
        Accept: "application/json",
        "User-Agent": WORKER_USER_AGENT,
        "x-cg-demo-api-key": demoKey
      },
      gtHeaders: {
        Accept: GT_ACCEPT_HEADER,
        "User-Agent": WORKER_USER_AGENT
      },
      minIntervalMs: TIER_PACING_MS.demo,
      pacingDisabled
    };
  }

  return {
    tier: "public",
    cgBaseUrl: CG_PUBLIC_BASE,
    onchainBaseUrl: GT_PUBLIC_BASE,
    useProOnchain: false,
    cgHeaders: {
      Accept: "application/json",
      "User-Agent": WORKER_USER_AGENT
    },
    gtHeaders: {
      Accept: GT_ACCEPT_HEADER,
      "User-Agent": WORKER_USER_AGENT
    },
    minIntervalMs: TIER_PACING_MS.public,
    pacingDisabled
  };
}

export function redactUrlHostAndPath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return `${u.host}${u.pathname}`;
  } catch {
    return "<redacted-upstream>";
  }
}

export class UpstreamHttpError extends Error {
  public readonly status: number;
  public readonly url: string;
  constructor(status: number, url: string, message?: string) {
    const safeUrl = redactUrlHostAndPath(url);
    super(message ?? `Upstream HTTP ${status} for ${safeUrl}`);
    this.status = status;
    this.url = safeUrl;
  }
}

async function fetchJsonPaced<T>(
  url: string,
  headers: Record<string, string>,
  bucket: string,
  cfg: CoinGeckoClientConfig,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch,
  timeoutMs = 10_000
): Promise<T> {
  await cache.paceUpstream(bucket, cfg.minIntervalMs, cfg.pacingDisabled);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetcher(url, {
      method: "GET",
      headers,
      signal: controller.signal
    });
    if (!resp.ok) {
      throw new UpstreamHttpError(resp.status, url);
    }
    return (await resp.json()) as T;
  } catch (err) {
    if (err instanceof UpstreamHttpError) throw err;
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeUrl = redactUrlHostAndPath(url);
    const sanitized = rawMsg
      .split(url)
      .join(safeUrl)
      .replace(/https?:\/\/[^\s"'<>]+/gi, (m) => redactUrlHostAndPath(m));
    throw new Error(sanitized);
  } finally {
    clearTimeout(timer);
  }
}

export function buildSourceCg(endpoint: string): SourceRef {
  return {
    name: "CoinGecko API",
    endpoint,
    url: "https://www.coingecko.com/en/api/"
  };
}

export function buildSourceGt(endpoint: string, isProOnchain = false): SourceRef {
  return {
    name: isProOnchain ? "CoinGecko API" : "GeckoTerminal",
    endpoint,
    url: isProOnchain ? "https://www.coingecko.com/en/api/" : "https://www.geckoterminal.com"
  };
}

export function buildSourceRpc(endpoint: string): SourceRef {
  return {
    name: "Solana Mainnet RPC",
    endpoint,
    url: "https://solana.com/docs/rpc"
  };
}

/**
 * BR-06(b): Pass `&vs_currencies=usd` on `/api/v3/simple/price`.
 */
export async function fetchSimplePrices(
  ids: string[],
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ prices: Record<string, number>; changes24h: Record<string, number>; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  const cleanIds = Array.from(new Set(ids.map((s) => s.trim()).filter(Boolean)));
  const qs = `ids=${encodeURIComponent(cleanIds.join(","))}&vs_currencies=usd&include_24hr_change=true`;
  const url = `${cfg.cgBaseUrl}/simple/price?${qs}`;
  const raw = await fetchJsonPaced<Record<string, { usd?: number; usd_24h_change?: number }>>(
    url,
    cfg.cgHeaders,
    `cg:${cfg.tier}`,
    cfg,
    cache,
    fetcher
  );
  const prices: Record<string, number> = {};
  const changes24h: Record<string, number> = {};
  for (const [id, row] of Object.entries(raw ?? {})) {
    if (typeof row?.usd === "number" && Number.isFinite(row.usd)) {
      prices[id] = row.usd;
    }
    if (typeof row?.usd_24h_change === "number" && Number.isFinite(row.usd_24h_change)) {
      changes24h[id] = row.usd_24h_change;
    }
  }
  return {
    prices,
    changes24h,
    source: buildSourceCg("/api/v3/simple/price?vs_currencies=usd")
  };
}

interface CgMarketRaw {
  id: string;
  symbol: string;
  name: string;
  current_price?: number | null;
  market_cap?: number | null;
  total_volume?: number | null;
  price_change_percentage_24h?: number | null;
  last_updated?: string | null;
}

function classifyRwaRow(row: CgMarketRaw, sourceCategory: string): RwaMarketRow {
  const idLower = (row.id ?? "").toLowerCase();
  const symLower = (row.symbol ?? "").toLowerCase();
  const solMint = XSTOCK_ID_TO_SOLANA_MINT[idLower] ?? null;

  const isBstock =
    KNOWN_BSTOCK_IDS.has(idLower) ||
    idLower.includes("bstock") ||
    (symLower.endsWith("b") && row.name.toLowerCase().includes("bstock"));
  const isXstock =
    !isBstock &&
    (solMint !== null ||
      sourceCategory === "xstocks-ecosystem" ||
      sourceCategory === "xstocks" ||
      idLower.endsWith("-xstock") ||
      idLower.endsWith("-xstocks") ||
      row.name.toLowerCase().includes("xstock"));

  if (isBstock) {
    return {
      id: row.id,
      symbol: row.symbol,
      name: row.name,
      current_price: Number(row.current_price ?? 0),
      market_cap: row.market_cap ?? null,
      total_volume: row.total_volume ?? null,
      price_change_percentage_24h: row.price_change_percentage_24h ?? null,
      last_updated: row.last_updated ?? null,
      asset_class: "evm_bstock_ref",
      chain_label: "Cross-venue EVM spot reference",
      solana_mint: null,
      in_solana_allowlist: false,
      source_category: sourceCategory
    };
  }

  if (isXstock) {
    return {
      id: row.id,
      symbol: row.symbol,
      name: row.name,
      current_price: Number(row.current_price ?? 0),
      market_cap: row.market_cap ?? null,
      total_volume: row.total_volume ?? null,
      price_change_percentage_24h: row.price_change_percentage_24h ?? null,
      last_updated: row.last_updated ?? null,
      asset_class: "solana_xstock",
      chain_label: "Solana Token-2022 (Backed xStock)",
      solana_mint: solMint,
      in_solana_allowlist: solMint !== null,
      source_category: sourceCategory
    };
  }

  return {
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    current_price: Number(row.current_price ?? 0),
    market_cap: row.market_cap ?? null,
    total_volume: row.total_volume ?? null,
    price_change_percentage_24h: row.price_change_percentage_24h ?? null,
    last_updated: row.last_updated ?? null,
    asset_class: "other_tokenized_stock",
    chain_label: "Cross-venue tokenized stock reference",
    solana_mint: null,
    in_solana_allowlist: false,
    source_category: sourceCategory
  };
}

/**
 * BR-03 & BR-06(d): Dual fetch `category=tokenized-stock` + `category=xstocks-ecosystem`
 * (live verified HTTP 200 slug; `category=xstocks` returned HTTP 404 on CoinGecko API v3)
 * PLUS explicit coin-ID lookup fallback so `sp500-xstock` (SPYx) and `nasdaq-xstock` (QQQx)
 * ALWAYS resolve! Strictly separates Solana xStocks from EVM bStocks cross-venue spot refs.
 */
export async function fetchRwaMarkets(
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{
  xstocks: RwaMarketRow[];
  bstocks_evm_refs: RwaMarketRow[];
  other_tokenized_stock_refs: RwaMarketRow[];
  sources: SourceRef[];
  warnings: string[];
}> {
  const cfg = resolveCoinGeckoConfig(env);
  const byId = new Map<string, RwaMarketRow>();
  const sources: SourceRef[] = [];
  const warnings: string[] = [];
  let succeededCount = 0;

  try {
    const url1 = `${cfg.cgBaseUrl}/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=50&page=1`;
    const list1 = await fetchJsonPaced<CgMarketRaw[]>(
      url1,
      cfg.cgHeaders,
      `cg:${cfg.tier}`,
      cfg,
      cache,
      fetcher
    );
    succeededCount++;
    sources.push(buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=tokenized-stock"));
    for (const r of Array.isArray(list1) ? list1 : []) {
      if (r?.id && typeof r.current_price === "number") {
        byId.set(r.id.toLowerCase(), classifyRwaRow(r, "tokenized-stock"));
      }
    }
  } catch (err) {
    warnings.push(`tokenized-stock fetch degraded: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const url2 = `${cfg.cgBaseUrl}/coins/markets?vs_currency=usd&category=xstocks-ecosystem&order=market_cap_desc&per_page=50&page=1`;
    const list2 = await fetchJsonPaced<CgMarketRaw[]>(
      url2,
      cfg.cgHeaders,
      `cg:${cfg.tier}`,
      cfg,
      cache,
      fetcher
    );
    succeededCount++;
    sources.push(buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem"));
    for (const r of Array.isArray(list2) ? list2 : []) {
      if (r?.id && typeof r.current_price === "number") {
        const key = r.id.toLowerCase();
        const prev = byId.get(key);
        const mapped = classifyRwaRow(r, "xstocks-ecosystem");
        byId.set(key, prev && prev.asset_class === "evm_bstock_ref" ? prev : mapped);
      }
    }
  } catch (err) {
    warnings.push(`xstocks-ecosystem category fetch degraded: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Explicit ID fallback for any missing flagship xStocks (e.g. sp500-xstock, nasdaq-xstock)
  const missingIds = DEFAULT_XSTOCK_FALLBACK_IDS.filter((id) => !byId.has(id));
  if (missingIds.length > 0) {
    try {
      const url3 = `${cfg.cgBaseUrl}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(missingIds.join(","))}&per_page=20&page=1`;
      const list3 = await fetchJsonPaced<CgMarketRaw[]>(
        url3,
        cfg.cgHeaders,
        `cg:${cfg.tier}`,
        cfg,
        cache,
        fetcher
      );
      succeededCount++;
      sources.push(buildSourceCg(`/api/v3/coins/markets?vs_currency=usd&ids=${missingIds.join(",")}`));
      for (const r of Array.isArray(list3) ? list3 : []) {
        if (r?.id && typeof r.current_price === "number") {
          byId.set(r.id.toLowerCase(), classifyRwaRow(r, "ids-fallback"));
        }
      }
    } catch (err) {
      warnings.push(`xstocks explicit-ID fallback degraded: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (succeededCount === 0 || byId.size === 0) {
    throw new Error("All RWA CoinGecko market queries failed");
  }

  const all = Array.from(byId.values());
  const xstocks = all
    .filter((r) => r.asset_class === "solana_xstock")
    .sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0));
  const bstocks_evm_refs = all
    .filter((r) => r.asset_class === "evm_bstock_ref")
    .sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0));
  const other_tokenized_stock_refs = all
    .filter((r) => r.asset_class === "other_tokenized_stock")
    .sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0));

  return { xstocks, bstocks_evm_refs, other_tokenized_stock_refs, sources, warnings };
}

/**
 * Compute simple APR & compounded APY from CoinGecko percentage funding_rate (BR-12).
 * CoinGecko returns e.g. `+0.008875` meaning `+0.008875%` -> decimal `0.00008875`.
 */
export function computeFundingAnnualized(
  fundingRatePct: number | null,
  intervalHours: number | null
): { decimal: number | null; simpleAprPct: number | null; compoundedApyPct: number | null } {
  if (fundingRatePct === null || !Number.isFinite(fundingRatePct)) {
    return { decimal: null, simpleAprPct: null, compoundedApyPct: null };
  }
  const decimal = fundingRatePct / 100;
  if (intervalHours === null || intervalHours <= 0) {
    return { decimal, simpleAprPct: null, compoundedApyPct: null };
  }
  const periodsPerYear = (365 * 24) / intervalHours;
  const simpleAprPct = decimal * periodsPerYear * 100;
  // Guard 1 + decimal > 0 before Math.pow
  const compoundedApyPct =
    1 + decimal > 0 ? (Math.pow(1 + decimal, periodsPerYear) - 1) * 100 : -100;
  return {
    decimal: Number(decimal.toPrecision(12)),
    simpleAprPct: Number(simpleAprPct.toFixed(6)),
    compoundedApyPct: Number(compoundedApyPct.toFixed(4))
  };
}

interface CgDerivRaw {
  market?: string;
  exchange_id?: string;
  symbol?: string;
  index_id?: string | null;
  coin_id?: string | null;
  rwa_id?: string | null;
  contract_type?: string;
  price?: string | number | null;
  index?: number | null;
  basis?: number | null;
  spread?: number | null;
  funding_rate?: number | null;
  open_interest?: number | null;
  volume_24h?: number | null;
  last_traded_at?: number | null;
  expired_at?: number | null;
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim().length > 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Live CoinGecko `/api/v3/derivatives` frequently omits `rwa_id` (`null`) on commodity & equity
 * perpetual contracts (`XAUUSDT`, `NVDAUSDT`, `GOOGLUSDT`, etc.). Classify verified RWA reference
 * index symbols explicitly so `rwa_row_count` and `?asset=RWA` work accurately on live Edge feeds.
 */
export const EQUITY_COMMODITY_PERP_SYMBOLS = new Set<string>([
  "XAU",
  "XAG",
  "NVDA",
  "GOOGL",
  "GOOG",
  "AAPL",
  "TSLA",
  "SPY",
  "QQQ",
  "AMZN",
  "META",
  "MSFT",
  "MSTR",
  "COIN",
  "CRCL",
  "HOOD"
]);

function mapDerivRow(r: CgDerivRaw, fallbackExchangeId?: string, fallbackMarket?: string): DerivRow {
  const marketName = r.market ?? fallbackMarket ?? "";
  const explicitExId =
    typeof r.exchange_id === "string" && r.exchange_id.trim().length > 0
      ? r.exchange_id.trim().toLowerCase()
      : fallbackExchangeId?.trim().toLowerCase();
  const exchangeId =
    explicitExId ||
    MARKET_NAME_TO_EXCHANGE_ID[marketName.trim().toLowerCase()] ||
    marketName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
  const interval = EXCHANGE_FUNDING_INTERVAL_HOURS[exchangeId] ?? null;
  const frPct = toFiniteNumber(r.funding_rate);
  const ann = computeFundingAnnualized(frPct, interval);
  const rwaId = r.rwa_id && String(r.rwa_id).trim().length > 0 ? String(r.rwa_id) : null;
  const isRwaRef =
    rwaId !== null || EQUITY_COMMODITY_PERP_SYMBOLS.has((r.index_id ?? "").trim().toUpperCase());
  return {
    market: r.market ?? fallbackMarket ?? exchangeId,
    exchange_id: exchangeId,
    symbol: r.symbol ?? "",
    index_id: r.index_id ?? null,
    coin_id: r.coin_id ?? null,
    rwa_id: rwaId,
    ...(isRwaRef ? { is_rwa_ref: true } : {}),
    contract_type: r.contract_type ?? "perpetual",
    price: toFiniteNumber(r.price) ?? 0,
    index: toFiniteNumber(r.index),
    basis_pct: toFiniteNumber(r.basis),
    spread_pct: toFiniteNumber(r.spread),
    funding_rate_pct: frPct,
    funding_rate_decimal: ann.decimal,
    funding_interval_hours: interval,
    cadence_mapped: interval !== null,
    simple_apr_pct: ann.simpleAprPct,
    compounded_apy_pct: ann.compoundedApyPct,
    open_interest_usd: toFiniteNumber(r.open_interest),
    volume_24h_usd: toFiniteNumber(r.volume_24h),
    last_traded_at: toFiniteNumber(r.last_traded_at),
    expired_at: toFiniteNumber(r.expired_at)
  };
}

interface CgExchangeRaw {
  id: string;
  name: string;
  open_interest_btc?: number | null;
  trade_volume_24h_btc?: string | number | null;
  number_of_perpetual_pairs?: number | null;
  number_of_futures_pairs?: number | null;
}

/**
 * Fetch CoinGecko `/derivatives` + `/derivatives/exchanges`.
 * Dynamically computes `rwa_row_count` (BR-06(g): NEVER hardcode 17!).
 */
export async function fetchDerivatives(
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{
  rows: DerivRow[];
  exchanges: ExchangeRow[];
  rwa_row_count: number;
  total_row_count: number;
  sources: SourceRef[];
  warnings: string[];
}> {
  const cfg = resolveCoinGeckoConfig(env);
  const sources: SourceRef[] = [];
  const warnings: string[] = [];

  const derivUrl = `${cfg.cgBaseUrl}/derivatives`;
  const rawRows = await fetchJsonPaced<CgDerivRaw[]>(
    derivUrl,
    cfg.cgHeaders,
    `cg:${cfg.tier}`,
    cfg,
    cache,
    fetcher
  );
  sources.push(buildSourceCg("/api/v3/derivatives"));

  const rows = (Array.isArray(rawRows) ? rawRows : []).map((r) => mapDerivRow(r));
  let exchanges: ExchangeRow[] = [];

  try {
    const exUrl = `${cfg.cgBaseUrl}/derivatives/exchanges?order=open_interest_btc_desc&per_page=15&page=1`;
    const rawEx = await fetchJsonPaced<CgExchangeRaw[]>(
      exUrl,
      cfg.cgHeaders,
      `cg:${cfg.tier}`,
      cfg,
      cache,
      fetcher
    );
    sources.push(buildSourceCg("/api/v3/derivatives/exchanges?order=open_interest_btc_desc"));
    exchanges = (Array.isArray(rawEx) ? rawEx : []).map((e) => {
      const id = (e.id ?? "").toLowerCase();
      const interval = EXCHANGE_FUNDING_INTERVAL_HOURS[id] ?? null;
      return {
        id,
        name: e.name ?? id,
        open_interest_btc: toFiniteNumber(e.open_interest_btc),
        trade_volume_24h_btc: toFiniteNumber(e.trade_volume_24h_btc),
        number_of_perpetual_pairs: toFiniteNumber(e.number_of_perpetual_pairs),
        number_of_futures_pairs: toFiniteNumber(e.number_of_futures_pairs),
        funding_interval_hours: interval,
        cadence_mapped: interval !== null
      };
    });
  } catch (err) {
    warnings.push(`derivatives/exchanges fetch degraded: ${err instanceof Error ? err.message : String(err)}`);
  }

  const rwaRowCount = rows.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;
  return {
    rows,
    exchanges,
    rwa_row_count: rwaRowCount,
    total_row_count: rows.length,
    sources,
    warnings
  };
}

/**
 * BR-06(e): Expanded per-exchange unexpired derivatives tickers helper:
 * `GET /api/v3/derivatives/exchanges/{id}?include_tickers=unexpired`
 */
export async function fetchDerivativeExchangeTickers(
  exchangeId: string,
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ exchange_id: string; name: string; rows: DerivRow[]; source: SourceRef }> {
  const safeId = exchangeId.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,48}$/.test(safeId)) {
    throw new Error(`Invalid derivatives exchange id: ${exchangeId}`);
  }
  const cfg = resolveCoinGeckoConfig(env);
  const url = `${cfg.cgBaseUrl}/derivatives/exchanges/${encodeURIComponent(safeId)}?include_tickers=unexpired`;
  const raw = await fetchJsonPaced<{ name?: string; tickers?: CgDerivRaw[] }>(
    url,
    cfg.cgHeaders,
    `cg:${cfg.tier}`,
    cfg,
    cache,
    fetcher
  );
  const name = raw?.name ?? safeId;
  const rows = (Array.isArray(raw?.tickers) ? raw.tickers : []).map((t) =>
    mapDerivRow(
      {
        ...t,
        price: (t as unknown as { last?: number }).last ?? t.price,
        open_interest: (t as unknown as { open_interest_usd?: number }).open_interest_usd ?? t.open_interest,
        volume_24h: (t as unknown as { converted_volume?: { usd?: number } }).converted_volume?.usd ?? t.volume_24h
      },
      safeId,
      name
    )
  );
  return {
    exchange_id: safeId,
    name,
    rows,
    source: buildSourceCg(`/api/v3/derivatives/exchanges/${safeId}?include_tickers=unexpired`)
  };
}

export interface ParsedGtPool {
  address: string;
  name: string;
  dex_id: string;
  price_usd: number;
  reserve_in_usd: number;
  volume_24h_usd: number;
  price_change_24h_pct: number | null;
  pool_fee_percentage: number | null;
  fdv_usd: number | null;
  market_cap_usd: number | null;
  created_at_utc: string | null;
  transactions_24h: {
    buys: number;
    sells: number;
    buyers: number | null;
    sellers: number | null;
    unique_traders: number | null;
  } | null;
  base_token: PoolTokenMeta;
  quote_token: PoolTokenMeta;
}

interface GtIncludedItem {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    decimals?: number;
    coingecko_coin_id?: string | null;
  };
}

interface GtPoolItem {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    base_token_price_usd?: string | number | null;
    quote_token_price_usd?: string | number | null;
    reserve_in_usd?: string | number | null;
    volume_usd?: { h24?: string | number | null };
    price_change_percentage?: { h24?: string | number | null };
    pool_fee_percentage?: string | number | null;
    fdv_usd?: string | number | null;
    market_cap_usd?: string | number | null;
    pool_created_at?: string | null;
    transactions?: {
      h24?: {
        buys?: number;
        sells?: number;
        buyers?: number | null;
        sellers?: number | null;
        unique_traders?: number | null;
      };
    };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

function stripNetworkPrefix(id?: string): string {
  if (!id) return "";
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) : id;
}

function parseGtPoolItem(item: GtPoolItem, includedMap: Map<string, GtIncludedItem>): ParsedGtPool {
  const attrs = item.attributes ?? {};
  const baseRelId = item.relationships?.base_token?.data?.id ?? "";
  const quoteRelId = item.relationships?.quote_token?.data?.id ?? "";
  const baseInc = includedMap.get(baseRelId)?.attributes;
  const quoteInc = includedMap.get(quoteRelId)?.attributes;
  const dexRaw = item.relationships?.dex?.data?.id ?? "raydium-clmm";
  // BR-06(c): normalize raydium_clmm -> raydium-clmm
  const dexId = dexRaw === "raydium_clmm" ? "raydium-clmm" : dexRaw;

  const baseAddr = baseInc?.address ?? stripNetworkPrefix(baseRelId);
  const quoteAddr = quoteInc?.address ?? stripNetworkPrefix(quoteRelId);
  const tx24 = attrs.transactions?.h24;

  return {
    address: attrs.address ?? stripNetworkPrefix(item.id),
    name: attrs.name ?? `${baseInc?.symbol ?? "?"} / ${quoteInc?.symbol ?? "?"}`,
    dex_id: dexId,
    price_usd: toFiniteNumber(attrs.base_token_price_usd) ?? 0,
    reserve_in_usd: toFiniteNumber(attrs.reserve_in_usd) ?? 0,
    volume_24h_usd: toFiniteNumber(attrs.volume_usd?.h24) ?? 0,
    price_change_24h_pct: toFiniteNumber(attrs.price_change_percentage?.h24),
    pool_fee_percentage: toFiniteNumber(attrs.pool_fee_percentage),
    fdv_usd: toFiniteNumber(attrs.fdv_usd),
    market_cap_usd: toFiniteNumber(attrs.market_cap_usd),
    created_at_utc: attrs.pool_created_at ?? null,
    transactions_24h: tx24
      ? {
          buys: Number(tx24.buys ?? 0),
          sells: Number(tx24.sells ?? 0),
          buyers: toFiniteNumber(tx24.buyers),
          sellers: toFiniteNumber(tx24.sellers),
          unique_traders: toFiniteNumber(tx24.unique_traders)
        }
      : null,
    base_token: {
      address: baseAddr,
      symbol: baseInc?.symbol ?? (baseAddr === WSOL_MINT ? "SOL" : baseAddr.slice(0, 5)),
      name: baseInc?.name ?? baseInc?.symbol ?? baseAddr.slice(0, 8),
      decimals: typeof baseInc?.decimals === "number" ? baseInc.decimals : null,
      coingecko_coin_id: baseInc?.coingecko_coin_id ?? null,
      ref_price_usd: null
    },
    quote_token: {
      address: quoteAddr,
      symbol:
        quoteInc?.symbol ??
        (quoteAddr === USDC_MINT ? "USDC" : quoteAddr === USDT_MINT ? "USDT" : quoteAddr === WSOL_MINT ? "SOL" : quoteAddr.slice(0, 5)),
      name: quoteInc?.name ?? quoteInc?.symbol ?? quoteAddr.slice(0, 8),
      decimals: typeof quoteInc?.decimals === "number" ? quoteInc.decimals : null,
      coingecko_coin_id: quoteInc?.coingecko_coin_id ?? null,
      ref_price_usd: null
    }
  };
}

/**
 * BR-06(a): Pass `?include=base_token,quote_token` and join `included`.
 */
export async function fetchGtPool(
  poolAddress: string,
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ pool: ParsedGtPool; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  const path = `/networks/solana/pools/${encodeURIComponent(poolAddress)}?include=base_token,quote_token`;
  const url = `${cfg.onchainBaseUrl}${path}`;
  const raw = await fetchJsonPaced<{ data?: GtPoolItem; included?: GtIncludedItem[] }>(
    url,
    cfg.gtHeaders,
    cfg.useProOnchain ? `cg:${cfg.tier}` : "gt:public",
    cfg,
    cache,
    fetcher
  );
  if (!raw?.data) {
    throw new Error(`Pool ${poolAddress} not found in on-chain feed`);
  }
  const incMap = new Map<string, GtIncludedItem>();
  for (const inc of raw.included ?? []) {
    incMap.set(inc.id, inc);
  }
  return {
    pool: parseGtPoolItem(raw.data, incMap),
    source: buildSourceGt(cfg.useProOnchain ? `/api/v3/onchain${path}` : `/api/v2${path}`, cfg.useProOnchain)
  };
}

/**
 * Batch fetch up to 30 Solana pools in a SINGLE upstream request with `?include=base_token,quote_token`.
 */
export async function fetchGtPoolsMulti(
  addresses: string[],
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ pools: Record<string, ParsedGtPool>; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  const joined = addresses.join(",");
  const path = `/networks/solana/pools/multi/${encodeURIComponent(joined)}?include=base_token,quote_token`;
  const url = `${cfg.onchainBaseUrl}${path}`;
  const raw = await fetchJsonPaced<{ data?: GtPoolItem[]; included?: GtIncludedItem[] }>(
    url,
    cfg.gtHeaders,
    cfg.useProOnchain ? `cg:${cfg.tier}` : "gt:public",
    cfg,
    cache,
    fetcher
  );
  const incMap = new Map<string, GtIncludedItem>();
  for (const inc of raw?.included ?? []) {
    incMap.set(inc.id, inc);
  }
  const pools: Record<string, ParsedGtPool> = {};
  for (const item of raw?.data ?? []) {
    const parsed = parseGtPoolItem(item, incMap);
    pools[parsed.address] = parsed;
  }
  return {
    pools,
    source: buildSourceGt(
      cfg.useProOnchain
        ? "/api/v3/onchain/networks/solana/pools/multi?include=base_token,quote_token"
        : "/api/v2/networks/solana/pools/multi?include=base_token,quote_token",
      cfg.useProOnchain
    )
  };
}

/**
 * BR-06(f): Clamp OHLCV cleanly to <= 180 candles on public/demo tier for daily timeframe
 * (up to 365 on Pro tier) with explicit `clamp_note` disclosure & HTTP 401 fallback handling.
 */
export async function fetchGtPoolOhlcv(
  poolAddress: string,
  timeframe: "hour" | "day",
  requestedLimit: number,
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ candles: OhlcvCandle[]; clamp_note: string | null; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  const safeReq = Math.max(1, Math.floor(Number.isFinite(requestedLimit) ? requestedLimit : timeframe === "day" ? 180 : 168));
  const maxAllowed = cfg.useProOnchain
    ? timeframe === "day" ? 365 : 1000
    : timeframe === "day" ? 180 : 180;
  let effectiveLimit = Math.min(safeReq, maxAllowed);
  let clampNote: string | null = null;

  if (safeReq > maxAllowed) {
    clampNote = `Requested ${safeReq} ${timeframe} candles; clamped to ${maxAllowed} on ${cfg.tier} tier${cfg.useProOnchain ? "" : " (set COINGECKO_PRO_API_KEY for up to 365d / 1000h history)"}.`;
  }

  const doFetch = async (lim: number) => {
    const path = `/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/${timeframe}?aggregate=1&limit=${lim}&currency=usd`;
    const url = `${cfg.onchainBaseUrl}${path}`;
    const raw = await fetchJsonPaced<{
      data?: { attributes?: { ohlcv_list?: unknown[] } };
    }>(
      url,
      cfg.gtHeaders,
      cfg.useProOnchain ? `cg:${cfg.tier}` : "gt:public",
      cfg,
      cache,
      fetcher
    );
    const list = raw?.data?.attributes?.ohlcv_list ?? [];
    const candles: OhlcvCandle[] = [];
    for (const row of list) {
      if (Array.isArray(row) && row.length >= 6) {
        candles.push([
          Number(row[0]),
          Number(row[1]),
          Number(row[2]),
          Number(row[3]),
          Number(row[4]),
          Number(row[5])
        ]);
      }
    }
    return {
      candles,
      source: buildSourceGt(
        cfg.useProOnchain ? `/api/v3/onchain${path}` : `/api/v2${path}`,
        cfg.useProOnchain
      )
    };
  };

  try {
    const res = await doFetch(effectiveLimit);
    return { candles: res.candles, clamp_note: clampNote, source: res.source };
  } catch (err) {
    // Graceful HTTP 401/403 retry with smaller window if deep history rejected
    if (err instanceof UpstreamHttpError && (err.status === 401 || err.status === 403) && effectiveLimit > 90) {
      effectiveLimit = 90;
      const res = await doFetch(effectiveLimit);
      clampNote = `Upstream returned HTTP ${err.status} for deeper ${timeframe} OHLCV; fell back to ${effectiveLimit} candles.`;
      return { candles: res.candles, clamp_note: clampNote, source: res.source };
    }
    throw err;
  }
}

export async function fetchGtPoolTrades(
  poolAddress: string,
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ trades: PoolTrade[]; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  const path = `/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades`;
  const url = `${cfg.onchainBaseUrl}${path}`;
  const raw = await fetchJsonPaced<{
    data?: Array<{
      attributes?: {
        block_number?: number;
        block_timestamp?: string;
        tx_hash?: string;
        kind?: string;
        volume_in_usd?: string | number;
        price_from_in_usd?: string | number;
        price_to_in_usd?: string | number;
        from_token_amount?: string;
        to_token_amount?: string;
        tx_from_address?: string;
      };
    }>;
  }>(
    url,
    cfg.gtHeaders,
    cfg.useProOnchain ? `cg:${cfg.tier}` : "gt:public",
    cfg,
    cache,
    fetcher
  );
  const trades: PoolTrade[] = (raw?.data ?? []).map((item) => {
    const a = item.attributes ?? {};
    const kind = a.kind ?? "buy";
    const px = kind === "buy" ? toFiniteNumber(a.price_to_in_usd) : toFiniteNumber(a.price_from_in_usd);
    return {
      block_number: Number(a.block_number ?? 0),
      block_timestamp: a.block_timestamp ?? "",
      tx_hash: a.tx_hash ?? "",
      kind,
      volume_usd: toFiniteNumber(a.volume_in_usd) ?? 0,
      price_usd: px ?? toFiniteNumber(a.price_from_in_usd) ?? 0,
      from_amount: String(a.from_token_amount ?? "0"),
      to_amount: String(a.to_token_amount ?? "0"),
      trader: a.tx_from_address ?? ""
    };
  });
  return {
    trades,
    source: buildSourceGt(cfg.useProOnchain ? `/api/v3/onchain${path}` : `/api/v2${path}`, cfg.useProOnchain)
  };
}

/**
 * BR-06(c,e): Pro-tier exclusive `GET /api/v3/onchain/pools/megafilter`
 * Strictly hyphenates DEX ID `raydium-clmm` (never `raydium_clmm`).
 */
export async function fetchProMegafilter(
  params: {
    dexes?: string[];
    page?: number;
    sort?: string;
    reserveMinUsd?: number;
  },
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ pools: ParsedGtPool[]; url: string; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  if (!cfg.useProOnchain) {
    throw new Error("CoinGecko Pro/Analyst API key required for /onchain/pools/megafilter");
  }
  const dexList = (params.dexes && params.dexes.length > 0 ? params.dexes : ["raydium-clmm", "orca"])
    .map((d) => (d === "raydium_clmm" ? "raydium-clmm" : d.trim()));
  const qs = new URLSearchParams({
    networks: "solana",
    dexes: dexList.join(","),
    include: "base_token,quote_token",
    page: String(params.page ?? 1),
    sort: params.sort ?? "h24_volume_usd_desc"
  });
  if (params.reserveMinUsd !== undefined && params.reserveMinUsd > 0) {
    qs.set("reserve_in_usd_min", String(params.reserveMinUsd));
  }
  const url = `${cfg.onchainBaseUrl}/pools/megafilter?${qs.toString()}`;
  const raw = await fetchJsonPaced<{ data?: GtPoolItem[]; included?: GtIncludedItem[] }>(
    url,
    cfg.cgHeaders,
    `cg:${cfg.tier}`,
    cfg,
    cache,
    fetcher
  );
  const incMap = new Map<string, GtIncludedItem>();
  for (const inc of raw?.included ?? []) incMap.set(inc.id, inc);
  return {
    pools: (raw?.data ?? []).map((item) => parseGtPoolItem(item, incMap)),
    url,
    source: buildSourceCg("/api/v3/onchain/pools/megafilter")
  };
}

/**
 * BR-06(e): Pro-tier exclusive `GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders`
 * (strictly `/top_holders`, NOT `/holders`).
 */
export async function fetchProTokenTopHolders(
  tokenAddress: string,
  env: Env,
  cache: EdgeCacheManager,
  fetcher: typeof fetch = fetch
): Promise<{ holders: unknown[]; url: string; source: SourceRef }> {
  const cfg = resolveCoinGeckoConfig(env);
  if (!cfg.useProOnchain) {
    throw new Error("CoinGecko Pro/Analyst API key required for /top_holders");
  }
  const url = `${cfg.onchainBaseUrl}/networks/solana/tokens/${encodeURIComponent(tokenAddress)}/top_holders`;
  const raw = await fetchJsonPaced<{ data?: { attributes?: { holders?: unknown[] } } }>(
    url,
    cfg.cgHeaders,
    `cg:${cfg.tier}`,
    cfg,
    cache,
    fetcher
  );
  return {
    holders: raw?.data?.attributes?.holders ?? [],
    url,
    source: buildSourceCg(`/api/v3/onchain/networks/solana/tokens/${tokenAddress}/top_holders`)
  };
}

const NYSE_WEEKEND_CLOSURE_HOURS = 65.5;
const ET_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Deterministic US Eastern DST rule (post-2007: 2nd Sunday Mar 07:00 UTC -> 1st Sunday Nov 06:00 UTC). */
function isUsEasternDst(utcMs: number): boolean {
  const year = new Date(utcMs).getUTCFullYear();
  const mar1Day = new Date(Date.UTC(year, 2, 1, 0, 0, 0)).getUTCDay();
  const secondSunMar = 1 + ((7 - mar1Day) % 7) + 7;
  const dstStartUtc = Date.UTC(year, 2, secondSunMar, 7, 0, 0); // 02:00 EST = 07:00 UTC

  const nov1Day = new Date(Date.UTC(year, 10, 1, 0, 0, 0)).getUTCDay();
  const firstSunNov = 1 + ((7 - nov1Day) % 7);
  const dstEndUtc = Date.UTC(year, 10, firstSunNov, 6, 0, 0); // 02:00 EDT = 06:00 UTC

  return utcMs >= dstStartUtc && utcMs < dstEndUtc;
}

/** Convert an ET wall-clock date + 09:30 to exact UTC ISO string using target-date DST offset. */
function etOpenToUtcIso(year: number, monthIdx: number, day: number): string {
  const probe = Date.UTC(year, monthIdx, day, 14, 0, 0);
  const offsetHours = isUsEasternDst(probe) ? 4 : 5;
  return new Date(Date.UTC(year, monthIdx, day, 9 + offsetHours, 30, 0)).toISOString();
}

/**
 * Deterministic NYSE equity trading session and next regular open UTC (no ICU/locale drift).
 * BR-11: Preserves backward-compatible `closure_hours: 65.5` (Fri 16:00 ET -> Mon 09:30 ET),
 * plus exposes active `session_closure_hours` (`0 | 17.5 | 65.5`) matching `packages/quant/src/rwa.ts`.
 */
export function computeNyseSession(nowDate: Date = new Date()): NyseSession {
  const utcMs = nowDate.getTime();
  const safeMs = Number.isFinite(utcMs) ? utcMs : Date.now();
  const offsetHours = isUsEasternDst(safeMs) ? 4 : 5;
  const et = new Date(safeMs - offsetHours * 3_600_000);

  const etYear = et.getUTCFullYear();
  const etMonth = et.getUTCMonth();
  const etDay = et.getUTCDate();
  const dow = et.getUTCDay(); // 0=Sun..6=Sat
  const weekday = ET_WEEKDAYS[dow] ?? "Mon";
  const hour = et.getUTCHours();
  const minute = et.getUTCMinutes();
  const minsOfDay = hour * 60 + minute;

  let status: NyseSession["status"];
  let daysToNextOpen = 0;
  let sessionClosureHours: 0 | 17.5 | 65.5 = NYSE_WEEKEND_CLOSURE_HOURS;

  if (dow === 6) {
    status = "WEEKEND_CLOSED";
    daysToNextOpen = 2;
    sessionClosureHours = 65.5;
  } else if (dow === 0) {
    status = "WEEKEND_CLOSED";
    daysToNextOpen = 1;
    sessionClosureHours = 65.5;
  } else if (minsOfDay >= 9 * 60 + 30 && minsOfDay < 16 * 60) {
    status = "OPEN";
    daysToNextOpen = dow === 5 ? 3 : 1;
    sessionClosureHours = 0;
  } else if (minsOfDay >= 4 * 60 && minsOfDay < 9 * 60 + 30) {
    status = "PRE_MARKET";
    daysToNextOpen = 0;
    sessionClosureHours = dow === 1 ? 65.5 : 17.5;
  } else if (minsOfDay >= 16 * 60 && minsOfDay < 20 * 60) {
    status = "AFTER_HOURS";
    daysToNextOpen = dow === 5 ? 3 : 1;
    sessionClosureHours = dow === 5 ? 65.5 : 17.5;
  } else if (dow === 5 && minsOfDay >= 20 * 60) {
    status = "WEEKEND_CLOSED";
    daysToNextOpen = 3;
    sessionClosureHours = 65.5;
  } else if (dow === 1 && minsOfDay < 4 * 60) {
    status = "WEEKEND_CLOSED";
    daysToNextOpen = 0;
    sessionClosureHours = 65.5;
  } else {
    // Tue–Fri 00:00–03:59 ET -> same day open (daysToNextOpen = 0); Mon–Thu 20:00–23:59 ET -> next day
    status = "AFTER_HOURS";
    daysToNextOpen = minsOfDay < 4 * 60 ? 0 : 1;
    sessionClosureHours = 17.5;
  }

  const shifted = new Date(Date.UTC(etYear, etMonth, etDay + daysToNextOpen));
  const nextOpenUtc = etOpenToUtcIso(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate()
  );

  return {
    status,
    next_open_utc: nextOpenUtc,
    closure_hours: NYSE_WEEKEND_CLOSURE_HOURS,
    session_closure_hours: sessionClosureHours,
    et_time_label: `${weekday} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ET`
  };
}
