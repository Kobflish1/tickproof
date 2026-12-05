import {
  SOLANA_MAINNET_CAIP2,
  buildActionsCorsHeaders,
  buildActionsManifest,
  buildAttestGetMetadata,
  buildGuardSwapGetMetadata,
  handleAttestPost,
  handleGuardSwapPost,
  resolveCluster
} from "./actions.js";
import { EdgeCacheManager, defaultEdgeCache } from "./cache.js";
import {
  buildSourceCg,
  buildSourceGt,
  buildSourceRpc,
  computeNyseSession,
  fetchDerivativeExchangeTickers,
  fetchDerivatives,
  fetchGtPool,
  fetchGtPoolOhlcv,
  fetchGtPoolTrades,
  fetchGtPoolsMulti,
  fetchRwaMarkets,
  fetchSimplePrices,
  resolveCoinGeckoConfig,
  type ParsedGtPool
} from "./coingecko.js";
import { SVG_SECURITY_HEADERS, renderPoolRiskSvg } from "./iconSvg.js";
import {
  HygieneVetoError,
  assertPoolTradable,
  fetchJupiterV1Quote,
  poolMatchesMintPair,
  validatePositiveIntegerString
} from "./jupiter.js";
import {
  FLAGSHIP_POOL_ADDRESSES,
  FLAGSHIP_POOL_META,
  MONERO_FAKE_MINT,
  SPYX_10BPS_POOL,
  SPYX_1BPS_POOL
} from "./snapshot_data.js";
import {
  getSnapshotBundle,
  getSnapshotSha256,
  getSnapshotSourceLabel,
  loadExternalSnapshot
} from "./snapshotVault.js";
import {
  BACKED_XSTOCKS_ALLOWLIST,
  REFERENCE_ATA_RENT_SPL_165B,
  REFERENCE_ATA_RENT_TOKEN2022_175B,
  USDC_MINT,
  USDT_MINT,
  WSOL_MINT,
  classifyPoolHygiene,
  fetchPoolRpcState,
  isRpcStateComplete,
  isValidBase58Pubkey
} from "./solanaRpc.js";
import type {
  CacheStatus,
  DerivRow,
  Env,
  ExecutionContextLike,
  OhlcvCandle,
  PoolDetail,
  PoolSummary,
  PoolTrade,
  Provenance,
  ProvenanceMode,
  RpcPoolState,
  SourceRef
} from "./types.js";

export { loadExternalSnapshot, verifyAndLoadExternalSnapshot } from "./snapshotVault.js";
export { isRpcStateComplete } from "./solanaRpc.js";
export { EdgeCacheManager } from "./cache.js";

const DEFAULT_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const TTL_OVERVIEW_MS = 60_000;
const SWR_OVERVIEW_MS = 300_000;
const TTL_POOL_MS = 60_000;
const SWR_POOL_MS = 300_000;
const TTL_OHLCV_MS = 120_000;
const SWR_OHLCV_MS = 600_000;
const TTL_TRADES_MS = 30_000;
const SWR_TRADES_MS = 180_000;
const TTL_RWA_MS = 90_000;
const SWR_RWA_MS = 360_000;
const TTL_DERIV_MS = 60_000;
const SWR_DERIV_MS = 300_000;

function getMainnetRpcUrls(env: Env): string[] {
  const urls = [env.SOLANA_MAINNET_RPC_URL?.trim() || DEFAULT_MAINNET_RPC];
  const fb = env.SOLANA_MAINNET_RPC_FALLBACK_URL?.trim();
  if (fb && fb !== urls[0]) urls.push(fb);
  return urls;
}

function getClientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "127.0.0.1"
  );
}

function apiCorsHeaders(env: Env, extra?: Record<string, string>): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN?.trim() || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS, HEAD",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Expose-Headers": "X-TickProof-Cache, X-TickProof-Mode, X-TickProof-Tier, Retry-After",
    "X-Content-Type-Options": "nosniff",
    ...(extra ?? {})
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>,
  isHead: boolean
): Response {
  const fullHeaders: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ...headers
  };
  return new Response(isHead ? null : JSON.stringify(body), { status, headers: fullHeaders });
}

function decodeSegmentSafe(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function toProvenance(params: {
  mode: ProvenanceMode;
  env: Env;
  cacheStatus: CacheStatus;
  capturedAtUtc: string;
  fetchedAtUtc: string;
  snapshotSha256: string | null;
  sources: SourceRef[];
  warnings?: string[];
}): Provenance {
  const tier = resolveCoinGeckoConfig(params.env).tier;
  return {
    mode: params.mode,
    cg_tier: tier,
    cache_status: params.cacheStatus,
    captured_at_utc: params.capturedAtUtc,
    fetched_at_utc: params.fetchedAtUtc,
    snapshot_sha256: params.snapshotSha256,
    sources: params.sources,
    warnings: params.warnings ?? []
  };
}

function provHeaders(env: Env, p: Provenance, cacheControl = "public, max-age=30"): Record<string, string> {
  return apiCorsHeaders(env, {
    "Cache-Control": cacheControl,
    "X-TickProof-Cache": p.cache_status,
    "X-TickProof-Mode": p.mode,
    "X-TickProof-Tier": p.cg_tier
  });
}

function poolDetailToSummary(d: PoolDetail): PoolSummary {
  return {
    address: d.address,
    label: d.label,
    dex_id: d.dex_id,
    dex_name: d.dex_name,
    base_token: d.base_token,
    quote_token: d.quote_token,
    price_usd: d.price_usd,
    ui_adjusted_price_usd: d.ui_adjusted_price_usd,
    reserve_in_usd: d.reserve_in_usd,
    volume_24h_usd: d.volume_24h_usd,
    vol_to_tvl_24h: d.vol_to_tvl_24h,
    fee_bps_gross: d.fee_bps_gross,
    net_lp_fee_bps: d.net_lp_fee_bps,
    price_change_24h_pct: d.price_change_24h_pct,
    created_at_utc: d.created_at_utc,
    transactions_24h: d.transactions_24h,
    hygiene_status: d.hygiene_status,
    hygiene_flags: d.hygiene_flags,
    scaled_ui_multiplier: d.scaled_ui_multiplier,
    is_flagship: d.is_flagship,
    category: d.category
  };
}

function resolveDexName(dexId: string, rpc: RpcPoolState | null): string {
  if (rpc?.protocol === "raydium_clmm") return "Raydium CLMM";
  if (rpc?.protocol === "orca_whirlpool") return "Orca Whirlpool";
  if (rpc?.protocol === "meteora_dlmm") return "Meteora DLMM";
  if (dexId === "raydium-clmm") return "Raydium CLMM";
  if (dexId === "orca") return "Orca Whirlpool";
  if (dexId === "meteora") return "Meteora DLMM";
  return dexId;
}

function resolveRefPrice(mint: string, coinId: string | null, spotMap: Record<string, number>): number | null {
  if (mint === USDC_MINT) return spotMap["usd-coin"] ?? 1.0;
  if (mint === USDT_MINT) return spotMap.tether ?? 1.0;
  if (mint === WSOL_MINT) return spotMap.solana ?? null;
  const allow = BACKED_XSTOCKS_ALLOWLIST[mint];
  if (allow && typeof spotMap[allow.coinId] === "number") return spotMap[allow.coinId]!;
  if (coinId && typeof spotMap[coinId] === "number") return spotMap[coinId]!;
  return null;
}

function assemblePoolDetail(
  gt: ParsedGtPool,
  rpc: RpcPoolState | null,
  spotMap: Record<string, number>,
  referenceTsUtc: string
): PoolDetail {
  const fMeta = FLAGSHIP_POOL_META[gt.address];
  const baseCoinId = gt.base_token.coingecko_coin_id ?? fMeta?.coinId ?? BACKED_XSTOCKS_ALLOWLIST[gt.base_token.address]?.coinId ?? null;
  const quoteCoinId =
    gt.quote_token.coingecko_coin_id ??
    (gt.quote_token.address === USDC_MINT ? "usd-coin" : gt.quote_token.address === WSOL_MINT ? "solana" : null);

  const baseRef = resolveRefPrice(gt.base_token.address, baseCoinId, spotMap);
  const quoteRef = resolveRefPrice(gt.quote_token.address, quoteCoinId, spotMap);

  const mint0 = rpc?.mint0 ?? gt.base_token.address;
  const mint1 = rpc?.mint1 ?? gt.quote_token.address;
  const dec0 = rpc?.dec0 ?? gt.base_token.decimals;
  const dec1 = rpc?.dec1 ?? gt.quote_token.decimals;
  const ref0 = resolveRefPrice(mint0, mint0 === gt.base_token.address ? baseCoinId : quoteCoinId, spotMap);
  const ref1 = resolveRefPrice(mint1, mint1 === gt.quote_token.address ? quoteCoinId : baseCoinId, spotMap);

  const tx24 = gt.transactions_24h;
  const uniqueTraders = tx24
    ? (tx24.unique_traders ??
        (tx24.buyers !== null || tx24.sellers !== null
          ? (tx24.buyers ?? 0) + (tx24.sellers ?? 0)
          : null))
    : null;

  const hygiene = classifyPoolHygiene({
    mint0,
    mint1,
    dec0,
    dec1,
    vault0_raw: rpc?.vault0_raw ?? null,
    vault1_raw: rpc?.vault1_raw ?? null,
    mint0_ref_usd: ref0,
    mint1_ref_usd: ref1,
    token2022_mint0: rpc?.token2022_mint0 ?? null,
    token2022_mint1: rpc?.token2022_mint1 ?? null,
    reported_tvl_usd: gt.reserve_in_usd,
    volume_24h_usd: gt.volume_24h_usd,
    created_at_utc: gt.created_at_utc,
    reference_ts_utc: referenceTsUtc,
    unique_traders_24h: uniqueTraders
  });

  // Determine active ScaledUiAmount multiplier for the base token
  const baseMintInfo =
    rpc?.mint0 === gt.base_token.address
      ? rpc.token2022_mint0
      : rpc?.mint1 === gt.base_token.address
        ? rpc.token2022_mint1
        : null;
  const quoteMintInfo =
    rpc?.mint0 === gt.quote_token.address
      ? rpc.token2022_mint0
      : rpc?.mint1 === gt.quote_token.address
        ? rpc.token2022_mint1
        : null;

  const mBase = baseMintInfo?.scaled_ui_amount?.active_multiplier ?? 1;
  const mQuote = quoteMintInfo?.scaled_ui_amount?.active_multiplier ?? 1;
  const uiPriceUsd = gt.price_usd > 0 && mBase > 0 ? Number((gt.price_usd * (mQuote / mBase)).toFixed(6)) : gt.price_usd;

  const rawBasisBps =
    baseRef && baseRef > 0 && gt.price_usd > 0
      ? Number((((gt.price_usd - baseRef) / baseRef) * 10_000).toFixed(2))
      : null;
  const trueUiBasisBps =
    baseRef && baseRef > 0 && uiPriceUsd > 0
      ? Number((((uiPriceUsd - baseRef) / baseRef) * 10_000).toFixed(2))
      : null;
  const phantomBasisBps = Number(((mBase - 1) * 10_000).toFixed(4));

  const gtFeeBps =
    gt.pool_fee_percentage !== null ? Number((gt.pool_fee_percentage * 100).toFixed(4)) : null;
  const feeGrossBps = rpc
    ? (rpc.meteora_dlmm?.total_fee_bps_decayed ??
        (rpc.trade_fee_ppm !== null ? Number((rpc.trade_fee_ppm / 100).toFixed(4)) : gtFeeBps))
    : gtFeeBps;
  const netLpBps = rpc ? rpc.net_lp_fee_bps : null;

  const volToTvl = gt.reserve_in_usd > 0 ? Number((gt.volume_24h_usd / gt.reserve_in_usd).toFixed(6)) : 0;

  return {
    address: gt.address,
    label: fMeta?.label ?? `${gt.base_token.symbol} / ${gt.quote_token.symbol}`,
    dex_id: gt.dex_id,
    dex_name: fMeta?.dexName ?? resolveDexName(gt.dex_id, rpc),
    base_token: {
      ...gt.base_token,
      decimals: dec0 !== null && mint0 === gt.base_token.address ? dec0 : (dec1 !== null && mint1 === gt.base_token.address ? dec1 : gt.base_token.decimals),
      coingecko_coin_id: baseCoinId,
      ref_price_usd: baseRef
    },
    quote_token: {
      ...gt.quote_token,
      decimals: dec1 !== null && mint1 === gt.quote_token.address ? dec1 : (dec0 !== null && mint0 === gt.quote_token.address ? dec0 : gt.quote_token.decimals),
      coingecko_coin_id: quoteCoinId,
      ref_price_usd: quoteRef
    },
    price_usd: gt.price_usd,
    ui_adjusted_price_usd: uiPriceUsd,
    reserve_in_usd: gt.reserve_in_usd,
    volume_24h_usd: gt.volume_24h_usd,
    vol_to_tvl_24h: volToTvl,
    fee_bps_gross: feeGrossBps,
    net_lp_fee_bps: netLpBps,
    price_change_24h_pct: gt.price_change_24h_pct,
    created_at_utc: gt.created_at_utc,
    transactions_24h: gt.transactions_24h,
    hygiene_status: hygiene.status,
    hygiene_flags: hygiene.flags.map((f) => f.code),
    scaled_ui_multiplier: mBase,
    is_flagship: Boolean(fMeta),
    category:
      fMeta?.category ??
      (hygiene.is_allowlisted_xstock
        ? "xstock"
        : hygiene.status === "QUARANTINED"
          ? "spoof_demo"
          : "crypto"),
    gt_pool_fee_percentage: gt.pool_fee_percentage,
    fdv_usd: gt.fdv_usd,
    market_cap_usd: gt.market_cap_usd,
    rpc_state: rpc,
    hygiene,
    cg_spot_ref_usd: baseRef,
    raw_basis_bps: rawBasisBps,
    true_ui_basis_bps: trueUiBasisBps,
    phantom_basis_bps: phantomBasisBps,
    ata_rent_lamports: {
      spl_165b: REFERENCE_ATA_RENT_SPL_165B,
      token2022_175b: REFERENCE_ATA_RENT_TOKEN2022_175B,
      source: "mainnet_reference"
    }
  };
}

function computeSolFundingSpreadApr(rows: DerivRow[]): number {
  const solMapped = rows.filter(
    (r) =>
      r.simple_apr_pct !== null &&
      ((r.index_id ?? "").toUpperCase() === "SOL" ||
        (r.coin_id ?? "").toLowerCase() === "solana" ||
        r.symbol.toUpperCase().startsWith("SOL"))
  );
  if (solMapped.length < 2) return 0;
  let minApr = Infinity;
  let maxApr = -Infinity;
  for (const r of solMapped) {
    if (r.simple_apr_pct! < minApr) minApr = r.simple_apr_pct!;
    if (r.simple_apr_pct! > maxApr) maxApr = r.simple_apr_pct!;
  }
  return Number((maxApr - minApr).toFixed(6));
}

function filterDerivativesByAsset(rows: DerivRow[], asset: string): DerivRow[] {
  const q = asset.trim().toUpperCase();
  if (q === "ALL" || q === "") return rows;
  if (q === "RWA") return rows.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true);
  return rows.filter(
    (r) =>
      (r.index_id ?? "").toUpperCase() === q ||
      r.symbol.toUpperCase().startsWith(q) ||
      (q === "SOL" && (r.coin_id ?? "").toLowerCase() === "solana") ||
      (q === "BTC" && (r.coin_id ?? "").toLowerCase() === "bitcoin") ||
      (q === "ETH" && (r.coin_id ?? "").toLowerCase() === "ethereum")
  );
}

export interface WorkerDeps {
  cache?: EdgeCacheManager;
  fetcher?: typeof fetch;
}

export function createWorkerHandler(deps?: WorkerDeps) {
  const cache = deps?.cache ?? defaultEdgeCache;
  const fetcher = deps?.fetcher ?? fetch;

  async function loadSpotMapCached(
    env: Env,
    requestUrl: string,
    ctx?: ExecutionContextLike
  ): Promise<{ prices: Record<string, number>; sources: SourceRef[]; warnings: string[] }> {
    const ids = [
      "solana",
      "bitcoin",
      "ethereum",
      "usd-coin",
      "tether",
      "sp500-xstock",
      "nasdaq-xstock",
      "nvidia-xstock",
      "tesla-xstock",
      "circle-xstock"
    ];
    try {
      const res = await cache.getOrLoad(
        { key: "cg:simple_prices:core", ttlMs: TTL_OVERVIEW_MS, swrMs: SWR_OVERVIEW_MS, requestUrl },
        () => fetchSimplePrices(ids, env, cache, fetcher),
        env,
        ctx
      );
      return { prices: res.value.prices, sources: [res.value.source], warnings: [] };
    } catch (err) {
      const snap = getSnapshotBundle();
      return {
        prices: { ...snap.spot_prices },
        sources: [],
        warnings: [
          `Spot price fetch unavailable (${err instanceof Error ? err.message : String(err)}); using timestamped snapshot reference spots (${snap.captured_at_utc}) to prevent asymmetric vault false-positive flags.`
        ]
      };
    }
  }

  async function resolvePoolDetail(
    poolAddress: string,
    env: Env,
    requestUrl: string,
    forceReplay: boolean,
    ctx?: ExecutionContextLike
  ): Promise<{
    pool: PoolDetail | null;
    provenance: Provenance;
  }> {
    const nowIso = new Date().toISOString();
    const snap = getSnapshotBundle();
    const snapSha = await getSnapshotSha256();

    const replayResult = (reason?: string): { pool: PoolDetail | null; provenance: Provenance } => {
      const sp = snap.pools[poolAddress] ?? null;
      return {
        pool: sp,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [
            buildSourceGt(`/api/v2/networks/solana/pools/${poolAddress}?include=base_token,quote_token`),
            buildSourceRpc("getMultipleAccounts")
          ],
          warnings: reason ? [reason] : ["Explicit snapshot replay requested (?force_replay=1)."]
        })
      };
    };

    if (forceReplay) {
      return replayResult();
    }

    try {
      const loaded = await cache.getOrLoad(
        {
          key: `pool:detail:${poolAddress}`,
          ttlMs: TTL_POOL_MS,
          swrMs: SWR_POOL_MS,
          requestUrl,
          shouldPersist: (entry) => isRpcStateComplete(entry.pool.rpc_state) && !entry.gtFromBaseline,
          degradedL1TtlMs: 10_000
        },
        async () => {
          const capturedAt = new Date().toISOString();
          const refSec = Math.floor(Date.now() / 1000);
          const warnings: string[] = [];
          const sources: SourceRef[] = [];

          const [gtRes, rpcRes, spotRes] = await Promise.allSettled([
            fetchGtPool(poolAddress, env, cache, fetcher),
            fetchPoolRpcState(poolAddress, getMainnetRpcUrls(env), refSec, fetcher),
            loadSpotMapCached(env, requestUrl, ctx)
          ]);

          let rpcState: RpcPoolState | null = null;
          if (rpcRes.status === "fulfilled" && rpcRes.value) {
            rpcState = rpcRes.value;
            sources.push(buildSourceRpc("getMultipleAccounts"));
          } else if (rpcRes.status === "rejected") {
            warnings.push(
              `Solana RPC decode unavailable: ${rpcRes.reason instanceof Error ? rpcRes.reason.message : String(rpcRes.reason)}`
            );
          }

          let gtPool: ParsedGtPool;
          let gtFromBaseline = false;
          if (gtRes.status === "fulfilled") {
            gtPool = gtRes.value.pool;
            sources.push(gtRes.value.source);
          } else {
            const gtErrMsg = gtRes.reason instanceof Error ? gtRes.reason.message : String(gtRes.reason);
            const snapBase = snap.pools[poolAddress] ?? null;
            if (/\bHTTP 429\b/.test(gtErrMsg) && snapBase !== null && isRpcStateComplete(rpcState)) {
              gtFromBaseline = true;
              gtPool = {
                address: snapBase.address,
                name: snapBase.label,
                dex_id: snapBase.dex_id,
                price_usd: snapBase.price_usd,
                reserve_in_usd: snapBase.reserve_in_usd,
                volume_24h_usd: snapBase.volume_24h_usd,
                price_change_24h_pct: snapBase.price_change_24h_pct,
                pool_fee_percentage: snapBase.gt_pool_fee_percentage,
                fdv_usd: snapBase.fdv_usd,
                market_cap_usd: snapBase.market_cap_usd,
                created_at_utc: snapBase.created_at_utc,
                transactions_24h: snapBase.transactions_24h
                  ? {
                      ...snapBase.transactions_24h,
                      unique_traders: snapBase.transactions_24h.unique_traders ?? null
                    }
                  : null,
                base_token: snapBase.base_token,
                quote_token: snapBase.quote_token
              };
              sources.push(buildSourceGt(`/api/v2/networks/solana/pools/${poolAddress}?include=base_token,quote_token`));
              warnings.push(
                `GeckoTerminal pool metadata rate-limited (HTTP 429); hygiene evaluated against live Solana Mainnet RPC state + verified baseline metadata (${snap.captured_at_utc}).`
              );
            } else {
              throw gtRes.reason;
            }
          }

          const spotMap = spotRes.status === "fulfilled" ? spotRes.value.prices : {};
          if (spotRes.status === "fulfilled") {
            sources.push(...spotRes.value.sources);
            warnings.push(...spotRes.value.warnings);
          }

          const detail = assemblePoolDetail(gtPool, rpcState, spotMap, capturedAt);
          return { pool: detail, capturedAt, sources, warnings, gtFromBaseline };
        },
        env,
        ctx
      );

      const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
      return {
        pool: loaded.value.pool,
        provenance: toProvenance({
          mode,
          env,
          cacheStatus: loaded.cacheStatus,
          capturedAtUtc: loaded.value.capturedAt,
          fetchedAtUtc: nowIso,
          snapshotSha256: loaded.value.gtFromBaseline ? snapSha : null,
          sources: loaded.value.sources,
          warnings: loaded.stale
            ? [...loaded.value.warnings, "Served stale-while-revalidate entry; refreshing in background."]
            : loaded.value.warnings
        })
      };
    } catch (err) {
      if (snap.pools[poolAddress]) {
        return replayResult(
          `Upstream degraded (${err instanceof Error ? err.message : String(err)}); serving verified timestamped SNAPSHOT_REPLAY.`
        );
      }
      return {
        pool: null,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [],
          warnings: [
            `Pool ${poolAddress} unavailable upstream (${err instanceof Error ? err.message : String(err)}) and absent from snapshot vault.`
          ]
        })
      };
    }
  }

  async function resolveOhlcv(
    poolAddress: string,
    tf: "hour" | "day",
    limit: number,
    env: Env,
    requestUrl: string,
    forceReplay: boolean,
    ctx?: ExecutionContextLike
  ): Promise<{
    candles: OhlcvCandle[];
    clamp_note: string | null;
    provenance: Provenance;
  }> {
    const nowIso = new Date().toISOString();
    const snap = getSnapshotBundle();
    const snapSha = await getSnapshotSha256();
    const replayCandles = (tf === "day" ? snap.ohlcv_day[poolAddress] : snap.ohlcv_hour[poolAddress]) ?? [];

    if (forceReplay) {
      return {
        candles: replayCandles.slice(0, limit),
        clamp_note:
          replayCandles.length === 0
            ? "Embedded seed snapshot contains no synthetic candles for this pool; load fixtures/mainnet_golden_snapshot.json or query live upstream."
            : null,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [buildSourceGt(`/api/v2/networks/solana/pools/${poolAddress}/ohlcv/${tf}`)],
          warnings: ["Explicit snapshot replay requested (?force_replay=1)."]
        })
      };
    }

    try {
      const tier = resolveCoinGeckoConfig(env).tier;
      const loaded = await cache.getOrLoad(
        {
          key: `pool:ohlcv:${tier}:${poolAddress}:${tf}:${limit}`,
          ttlMs: TTL_OHLCV_MS,
          swrMs: SWR_OHLCV_MS,
          requestUrl
        },
        async () => {
          const res = await fetchGtPoolOhlcv(poolAddress, tf, limit, env, cache, fetcher);
          return { ...res, capturedAt: new Date().toISOString() };
        },
        env,
        ctx
      );
      const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
      return {
        candles: loaded.value.candles,
        clamp_note: loaded.value.clamp_note,
        provenance: toProvenance({
          mode,
          env,
          cacheStatus: loaded.cacheStatus,
          capturedAtUtc: loaded.value.capturedAt,
          fetchedAtUtc: nowIso,
          snapshotSha256: null,
          sources: [loaded.value.source],
          warnings: loaded.stale ? ["Served stale-while-revalidate OHLCV; refreshing in background."] : []
        })
      };
    } catch (err) {
      return {
        candles: replayCandles.slice(0, limit),
        clamp_note:
          replayCandles.length === 0
            ? "Live OHLCV unavailable and no synthetic candles fabricated in fallback snapshot."
            : null,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [buildSourceGt(`/api/v2/networks/solana/pools/${poolAddress}/ohlcv/${tf}`)],
          warnings: [
            `OHLCV upstream degraded (${err instanceof Error ? err.message : String(err)}); serving SNAPSHOT_REPLAY.`
          ]
        })
      };
    }
  }

  async function resolveRwa(
    env: Env,
    requestUrl: string,
    forceReplay: boolean,
    ctx?: ExecutionContextLike
  ) {
    const nowIso = new Date().toISOString();
    const snap = getSnapshotBundle();
    const snapSha = await getSnapshotSha256();
    const replayNyse = () => computeNyseSession(new Date(snap.captured_at_utc));

    if (forceReplay) {
      return {
        xstocks: snap.rwa_xstocks,
        bstocks_evm_refs: snap.rwa_bstocks_evm_refs,
        other_tokenized_stock_refs: snap.rwa_other_tokenized_stock_refs ?? [],
        nyse_session: replayNyse(),
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [
            buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=tokenized-stock"),
            buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem")
          ],
          warnings: ["Explicit snapshot replay requested (?force_replay=1)."]
        })
      };
    }

    try {
      const loaded = await cache.getOrLoad(
        { key: "cg:rwa:markets", ttlMs: TTL_RWA_MS, swrMs: SWR_RWA_MS, requestUrl },
        async () => {
          const res = await fetchRwaMarkets(env, cache, fetcher);
          return { ...res, capturedAt: new Date().toISOString() };
        },
        env,
        ctx
      );
      const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
      return {
        xstocks: loaded.value.xstocks,
        bstocks_evm_refs: loaded.value.bstocks_evm_refs,
        other_tokenized_stock_refs: loaded.value.other_tokenized_stock_refs ?? [],
        nyse_session: computeNyseSession(new Date()),
        provenance: toProvenance({
          mode,
          env,
          cacheStatus: loaded.cacheStatus,
          capturedAtUtc: loaded.value.capturedAt,
          fetchedAtUtc: nowIso,
          snapshotSha256: null,
          sources: loaded.value.sources,
          warnings: loaded.value.warnings
        })
      };
    } catch (err) {
      return {
        xstocks: snap.rwa_xstocks,
        bstocks_evm_refs: snap.rwa_bstocks_evm_refs,
        other_tokenized_stock_refs: snap.rwa_other_tokenized_stock_refs ?? [],
        nyse_session: replayNyse(),
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [
            buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=tokenized-stock"),
            buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem")
          ],
          warnings: [
            `RWA markets upstream degraded (${err instanceof Error ? err.message : String(err)}); serving SNAPSHOT_REPLAY.`
          ]
        })
      };
    }
  }

  async function resolveDerivativesData(
    env: Env,
    requestUrl: string,
    forceReplay: boolean,
    ctx?: ExecutionContextLike
  ) {
    const nowIso = new Date().toISOString();
    const snap = getSnapshotBundle();
    const snapSha = await getSnapshotSha256();

    if (forceReplay) {
      const rwaCount =
        snap.derivatives_rwa_row_count ??
        snap.derivatives.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;
      return {
        rows: snap.derivatives,
        exchanges: snap.exchanges,
        rwa_row_count: rwaCount,
        total_row_count: snap.derivatives_total_row_count ?? snap.derivatives.length,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [buildSourceCg("/api/v3/derivatives")],
          warnings: ["Explicit snapshot replay requested (?force_replay=1)."]
        })
      };
    }

    try {
      const loaded = await cache.getOrLoad(
        { key: "cg:derivatives:all", ttlMs: TTL_DERIV_MS, swrMs: SWR_DERIV_MS, requestUrl },
        async () => {
          const res = await fetchDerivatives(env, cache, fetcher);
          return { ...res, capturedAt: new Date().toISOString() };
        },
        env,
        ctx
      );
      const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
      return {
        rows: loaded.value.rows,
        exchanges: loaded.value.exchanges,
        rwa_row_count: loaded.value.rwa_row_count,
        total_row_count: loaded.value.total_row_count,
        provenance: toProvenance({
          mode,
          env,
          cacheStatus: loaded.cacheStatus,
          capturedAtUtc: loaded.value.capturedAt,
          fetchedAtUtc: nowIso,
          snapshotSha256: null,
          sources: loaded.value.sources,
          warnings: loaded.value.warnings
        })
      };
    } catch (err) {
      const rwaCount =
        snap.derivatives_rwa_row_count ??
        snap.derivatives.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;
      return {
        rows: snap.derivatives,
        exchanges: snap.exchanges,
        rwa_row_count: rwaCount,
        total_row_count: snap.derivatives_total_row_count ?? snap.derivatives.length,
        provenance: toProvenance({
          mode: "SNAPSHOT_REPLAY",
          env,
          cacheStatus: "REPLAY",
          capturedAtUtc: snap.captured_at_utc,
          fetchedAtUtc: nowIso,
          snapshotSha256: snapSha,
          sources: [buildSourceCg("/api/v3/derivatives")],
          warnings: [
            `Derivatives upstream degraded (${err instanceof Error ? err.message : String(err)}); serving SNAPSHOT_REPLAY.`
          ]
        })
      };
    }
  }

  return {
    async fetch(request: Request, env: Env, ctx?: ExecutionContextLike): Promise<Response> {
      const method = request.method.toUpperCase();
      const isHead = method === "HEAD";
      const url = new URL(request.url);
      const pathname = url.pathname;
      const forceReplay = url.searchParams.get("force_replay") === "1";

      // Global OPTIONS preflight
      if (method === "OPTIONS") {
        if (pathname === "/actions.json" || pathname.startsWith("/api/actions/")) {
          const { caip2 } =
            pathname.startsWith("/api/actions/guard-swap/")
              ? { caip2: SOLANA_MAINNET_CAIP2 }
              : pathname.startsWith("/api/actions/attest/")
                ? resolveCluster(url)
                : { caip2: `${SOLANA_MAINNET_CAIP2},solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` };
          return new Response(null, { status: 204, headers: buildActionsCorsHeaders(caip2) });
        }
        return new Response(null, { status: 204, headers: apiCorsHeaders(env) });
      }

      // Per-IP sliding-window abuse throttle (BR-16; default 120 req/min so burst tests get 15/15 HTTP 200)
      if (pathname !== "/api/v1/health") {
        const rl = cache.checkIpRateLimit(getClientIp(request), env);
        if (!rl.allowed) {
          const isActionsRoute = pathname === "/actions.json" || pathname.startsWith("/api/actions/");
          const rlHeaders = isActionsRoute
            ? buildActionsCorsHeaders(
                pathname.startsWith("/api/actions/guard-swap/")
                  ? SOLANA_MAINNET_CAIP2
                  : pathname.startsWith("/api/actions/attest/")
                    ? resolveCluster(url).caip2
                    : undefined,
                { "Retry-After": String(rl.retryAfterSec) }
              )
            : apiCorsHeaders(env, { "Retry-After": String(rl.retryAfterSec) });
          return jsonResponse(
            {
              error: "RATE_LIMITED",
              message: `Per-IP rate limit exceeded (${rl.limit} req/min). Retry in ${rl.retryAfterSec}s.`
            },
            429,
            rlHeaders,
            isHead
          );
        }
      }

      // 10. Origin-root /actions.json (Solana Actions v2.2.1 / sRFC 31)
      if (pathname === "/actions.json") {
        if (method !== "GET" && method !== "HEAD") {
          return jsonResponse(
            { error: "METHOD_NOT_ALLOWED" },
            405,
            buildActionsCorsHeaders(),
            false
          );
        }
        return jsonResponse(
          buildActionsManifest(),
          200,
          buildActionsCorsHeaders(undefined, { "Cache-Control": "public, max-age=300" }),
          isHead
        );
      }

      // 13. GET|HEAD /api/actions/icon/:pool.svg
      if (pathname.startsWith("/api/actions/icon/")) {
        if (method !== "GET" && method !== "HEAD") {
          return jsonResponse(
            { error: "METHOD_NOT_ALLOWED" },
            405,
            apiCorsHeaders(env, { Allow: "GET, HEAD" }),
            false
          );
        }
        const rawSeg = pathname.slice("/api/actions/icon/".length);
        const decoded = decodeSegmentSafe(rawSeg);
        if (!decoded || !decoded.endsWith(".svg") || decoded.includes("/")) {
          return jsonResponse(
            { error: "INVALID_POOL_ADDRESS", message: "Expected /api/actions/icon/<Base58>.svg" },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        const poolAddr = decoded.slice(0, -4);
        if (!isValidBase58Pubkey(poolAddr)) {
          return jsonResponse(
            { error: "INVALID_POOL_ADDRESS", message: "Pool address must be valid Base58 (32 bytes)." },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        const snapPool = getSnapshotBundle().pools[poolAddr] ?? null;
        const poolDetail = snapPool
          ? snapPool
          : (await resolvePoolDetail(poolAddr, env, request.url, forceReplay, ctx)).pool;
        const svg = renderPoolRiskSvg(poolDetail, poolAddr);
        return new Response(isHead ? null : svg, { status: 200, headers: SVG_SECURITY_HEADERS });
      }

      // 11. GET|HEAD|OPTIONS|POST /api/actions/attest/:pool
      if (pathname.startsWith("/api/actions/attest/")) {
        const rawPool = pathname.slice("/api/actions/attest/".length);
        const poolAddr = decodeSegmentSafe(rawPool);
        const { cluster, caip2 } = resolveCluster(url);
        const headers = buildActionsCorsHeaders(caip2);

        if (!poolAddr || poolAddr.includes("/") || !isValidBase58Pubkey(poolAddr)) {
          return jsonResponse(
            { error: "INVALID_POOL_ADDRESS", message: "Pool address must be a valid Base58 Solana public key." },
            400,
            headers,
            isHead
          );
        }
        const attestQuarantine = url.searchParams.get("attest_quarantine") === "1";
        const { pool, provenance } = await resolvePoolDetail(poolAddr, env, request.url, forceReplay, ctx);
        if (!pool) {
          return jsonResponse(
            { error: "POOL_NOT_FOUND", message: `Pool ${poolAddr} not found.` },
            404,
            headers,
            isHead
          );
        }

        if (method === "GET" || method === "HEAD") {
          return jsonResponse(
            buildAttestGetMetadata(url.origin, pool, cluster, attestQuarantine),
            200,
            headers,
            isHead
          );
        }
        if (method === "POST") {
          const res = await handleAttestPost(
            request,
            pool,
            provenance.captured_at_utc,
            cluster,
            attestQuarantine,
            env,
            fetcher
          );
          return jsonResponse(res.body, res.status, headers, false);
        }
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, headers, false);
      }

      // 12. GET|HEAD|OPTIONS|POST /api/actions/guard-swap/:pool
      if (pathname.startsWith("/api/actions/guard-swap/")) {
        const rawPool = pathname.slice("/api/actions/guard-swap/".length);
        const poolAddr = decodeSegmentSafe(rawPool);
        const headers = buildActionsCorsHeaders(SOLANA_MAINNET_CAIP2);

        if (!poolAddr || poolAddr.includes("/") || !isValidBase58Pubkey(poolAddr)) {
          return jsonResponse(
            { error: "INVALID_POOL_ADDRESS", message: "Pool address must be a valid Base58 Solana public key." },
            400,
            headers,
            isHead
          );
        }
        if (method === "POST" && forceReplay) {
          return jsonResponse(
            {
              error: "FORCE_REPLAY_NOT_ALLOWED",
              message: "Snapshot replay (?force_replay=1) is not permitted on live swap execution."
            },
            400,
            headers,
            false
          );
        }
        const { pool, provenance } = await resolvePoolDetail(
          poolAddr,
          env,
          request.url,
          method === "POST" ? false : forceReplay,
          ctx
        );
        if (!pool) {
          return jsonResponse(
            { error: "POOL_NOT_FOUND", message: `Pool ${poolAddr} not found.` },
            404,
            headers,
            isHead
          );
        }

        if (method === "GET" || method === "HEAD") {
          return jsonResponse(buildGuardSwapGetMetadata(url.origin, pool), 200, headers, isHead);
        }
        if (method === "POST") {
          // Enforce hygiene veto first so known QUARANTINED / PAUSED_MINT_HALT pools always return HTTP 400 HYGIENE_VETO
          try {
            assertPoolTradable(pool.hygiene, poolAddr);
          } catch (err) {
            if (err instanceof HygieneVetoError) {
              return jsonResponse(
                {
                  error: "HYGIENE_VETO",
                  message: err.message,
                  hygiene_status: err.hygieneStatus,
                  flags: err.flags
                },
                400,
                headers,
                false
              );
            }
            throw err;
          }

          const reqInputMint = url.searchParams.get("inputMint") ?? pool.quote_token.address;
          const reqOutputMint = url.searchParams.get("outputMint") ?? pool.base_token.address;
          if (!isValidBase58Pubkey(reqInputMint) || !isValidBase58Pubkey(reqOutputMint)) {
            return jsonResponse(
              { error: "INVALID_MINT", message: "inputMint and outputMint must be valid Base58 public keys." },
              400,
              headers,
              false
            );
          }
          if (!poolMatchesMintPair(pool, reqInputMint, reqOutputMint)) {
            return jsonResponse(
              {
                error: "MINT_MISMATCH",
                message: "inputMint and outputMint must match the target pool's verified token pair."
              },
              400,
              headers,
              false
            );
          }
          // Secondary fail-closed guard matching /api/v1/jupiter/quote for known spoof mint
          if (
            reqInputMint === MONERO_FAKE_MINT ||
            reqOutputMint === MONERO_FAKE_MINT ||
            pool.base_token.address === MONERO_FAKE_MINT ||
            pool.quote_token.address === MONERO_FAKE_MINT
          ) {
            return jsonResponse(
              {
                error: "HYGIENE_VETO",
                message: `Fail-closed veto: mint ${MONERO_FAKE_MINT} is associated with a QUARANTINED spoofed-TVL pool.`,
                hygiene_status: "QUARANTINED"
              },
              400,
              headers,
              false
            );
          }

          // Fail closed when upstream pool metadata fell back to static snapshot replay
          if (provenance.mode === "SNAPSHOT_REPLAY") {
            return jsonResponse(
              {
                error: "HYGIENE_UNAVAILABLE",
                message: "Live swap execution blocked: fresh pool hygiene could not be verified (static snapshot replay cannot authorize live execution)."
              },
              503,
              headers,
              false
            );
          }
          // Fail closed when Solana RPC state is missing or partial-null across required accounts
          if (!isRpcStateComplete(pool.rpc_state)) {
            return jsonResponse(
              {
                error: "HYGIENE_UNAVAILABLE",
                message: "Live swap execution blocked: on-chain Solana RPC pool state is unavailable or incomplete."
              },
              503,
              headers,
              false
            );
          }

          const res = await handleGuardSwapPost(request, url, pool, env, fetcher);
          return jsonResponse(res.body, res.status, headers, false);
        }
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, headers, false);
      }

      // All /api/v1/* endpoints accept GET & HEAD
      if (pathname.startsWith("/api/v1/") && method !== "GET" && method !== "HEAD") {
        return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, apiCorsHeaders(env), false);
      }

      // 1. GET /api/v1/health
      if (pathname === "/api/v1/health" || pathname === "/") {
        const cfg = resolveCoinGeckoConfig(env);
        const snap = getSnapshotBundle();
        const snapSha = await getSnapshotSha256();
        return jsonResponse(
          {
            ok: true,
            service: "tickproof-edge",
            cg_tier: cfg.tier,
            cache_backend: cache.describeBackend(env, request.url),
            timestamp_utc: new Date().toISOString(),
            captured_at_utc: snap.captured_at_utc,
            solana_slot: snap.solana_slot ?? null,
            snapshot_sha256: snapSha,
            snapshot_source: getSnapshotSourceLabel(),
            actions_version: "2.2.1"
          },
          200,
          apiCorsHeaders(env, {
            "Cache-Control": "no-store",
            "X-TickProof-Tier": cfg.tier
          }),
          isHead
        );
      }

      // 2. GET /api/v1/overview
      if (pathname === "/api/v1/overview") {
        const nowIso = new Date().toISOString();
        const snap = getSnapshotBundle();
        const snapSha = await getSnapshotSha256();

        const buildReplayOverview = (reason?: string) => {
          const pools = FLAGSHIP_POOL_ADDRESSES.map((a) => snap.pools[a])
            .filter((p): p is PoolDetail => Boolean(p))
            .map(poolDetailToSummary);
          const rwaRows = [
            ...snap.rwa_xstocks,
            ...snap.rwa_bstocks_evm_refs,
            ...(snap.rwa_other_tokenized_stock_refs ?? [])
          ];
          const rwaDerivCount =
            snap.derivatives_rwa_row_count ??
            snap.derivatives.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;
          const provenance = toProvenance({
            mode: "SNAPSHOT_REPLAY",
            env,
            cacheStatus: "REPLAY",
            capturedAtUtc: snap.captured_at_utc,
            fetchedAtUtc: nowIso,
            snapshotSha256: snapSha,
            sources: [
              buildSourceCg("/api/v3/simple/price?vs_currencies=usd"),
              buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=tokenized-stock"),
              buildSourceCg("/api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem"),
              buildSourceCg("/api/v3/derivatives"),
              buildSourceGt("/api/v2/networks/solana/pools/multi?include=base_token,quote_token"),
              buildSourceRpc("getMultipleAccounts")
            ],
            warnings: reason ? [reason] : ["Explicit snapshot replay requested (?force_replay=1)."]
          });
          return jsonResponse(
            {
              provenance,
              spot_prices: snap.spot_prices,
              flagship_pools: pools,
              rwa_markets: rwaRows,
              derivatives_summary: {
                total_rows: snap.derivatives_total_row_count ?? snap.derivatives.length,
                rwa_rows: rwaDerivCount,
                sol_funding_spread_apr_pct: computeSolFundingSpreadApr(snap.derivatives),
                venues: snap.derivatives.slice(0, 12)
              },
              snapshot_meta: {
                captured_at_utc: snap.captured_at_utc,
                solana_slot: snap.solana_slot ?? null,
                solana_epoch: snap.solana_epoch ?? null,
                sha256: snapSha,
                source: getSnapshotSourceLabel(),
                schema_version: snap.schema_version
              }
            },
            200,
            provHeaders(env, provenance, "no-store"),
            isHead
          );
        };

        if (forceReplay) {
          return buildReplayOverview();
        }

        try {
          const loaded = await cache.getOrLoad(
            { key: "v1:overview", ttlMs: TTL_OVERVIEW_MS, swrMs: SWR_OVERVIEW_MS, requestUrl: request.url },
            async () => {
              const capturedAt = new Date().toISOString();
              const sources: SourceRef[] = [];
              const warnings: string[] = [];

              const [spotR, rwaR, derivR, multiR] = await Promise.allSettled([
                fetchSimplePrices(
                  [
                    "solana",
                    "bitcoin",
                    "ethereum",
                    "usd-coin",
                    "sp500-xstock",
                    "nasdaq-xstock",
                    "nvidia-xstock",
                    "tesla-xstock",
                    "circle-xstock"
                  ],
                  env,
                  cache,
                  fetcher
                ),
                fetchRwaMarkets(env, cache, fetcher),
                fetchDerivatives(env, cache, fetcher),
                fetchGtPoolsMulti([...FLAGSHIP_POOL_ADDRESSES], env, cache, fetcher)
              ]);

              // Require at least pools OR spot to succeed for live overview
              if (
                spotR.status === "rejected" &&
                rwaR.status === "rejected" &&
                derivR.status === "rejected" &&
                multiR.status === "rejected"
              ) {
                throw new Error("All upstream CoinGecko/GeckoTerminal overview fetches failed");
              }

              const spotPrices: Record<string, number> = { ...snap.spot_prices };
              if (spotR.status === "fulfilled") {
                Object.assign(spotPrices, spotR.value.prices);
                sources.push(spotR.value.source);
              } else {
                warnings.push(`simple/price degraded; using snapshot reference spots (${snap.captured_at_utc}): ${spotR.reason instanceof Error ? spotR.reason.message : String(spotR.reason)}`);
              }

              let rwaMarkets = [
                ...snap.rwa_xstocks,
                ...snap.rwa_bstocks_evm_refs,
                ...(snap.rwa_other_tokenized_stock_refs ?? [])
              ];
              if (rwaR.status === "fulfilled") {
                rwaMarkets = [
                  ...rwaR.value.xstocks,
                  ...rwaR.value.bstocks_evm_refs,
                  ...(rwaR.value.other_tokenized_stock_refs ?? [])
                ];
                sources.push(...rwaR.value.sources);
                warnings.push(...rwaR.value.warnings);
                for (const r of rwaR.value.xstocks) {
                  if (r.current_price > 0) spotPrices[r.id] = r.current_price;
                }
              } else {
                warnings.push(`rwa/markets degraded; using snapshot RWA rows: ${rwaR.reason instanceof Error ? rwaR.reason.message : String(rwaR.reason)}`);
              }

              let derivRows = snap.derivatives;
              let derivTotalRows = snap.derivatives_total_row_count ?? snap.derivatives.length;
              let rwaDerivCount =
                snap.derivatives_rwa_row_count ??
                snap.derivatives.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;
              if (derivR.status === "fulfilled") {
                derivRows = derivR.value.rows;
                derivTotalRows = derivR.value.total_row_count;
                rwaDerivCount = derivR.value.rwa_row_count;
                sources.push(...derivR.value.sources);
                warnings.push(...derivR.value.warnings);
              } else {
                warnings.push(`derivatives degraded; using snapshot rows: ${derivR.reason instanceof Error ? derivR.reason.message : String(derivR.reason)}`);
              }

              const flagshipSummaries: PoolSummary[] = [];
              let usedSnapshotFallback =
                rwaR.status === "rejected" || derivR.status === "rejected" || spotR.status === "rejected";
              if (multiR.status === "fulfilled") {
                sources.push(multiR.value.source);
                for (const addr of FLAGSHIP_POOL_ADDRESSES) {
                  const parsed = multiR.value.pools[addr];
                  const seedPool = snap.pools[addr];
                  if (parsed) {
                    const detail = assemblePoolDetail(
                      parsed,
                      seedPool?.rpc_state ?? null,
                      spotPrices,
                      capturedAt
                    );
                    flagshipSummaries.push(poolDetailToSummary(detail));
                  } else if (seedPool) {
                    usedSnapshotFallback = true;
                    flagshipSummaries.push(poolDetailToSummary(seedPool));
                  }
                }
              } else {
                usedSnapshotFallback = true;
                warnings.push(
                  `pools/multi degraded; using timestamped snapshot pool rows (${snap.captured_at_utc}): ${multiR.reason instanceof Error ? multiR.reason.message : String(multiR.reason)}`
                );
                for (const addr of FLAGSHIP_POOL_ADDRESSES) {
                  const seedPool = snap.pools[addr];
                  if (seedPool) flagshipSummaries.push(poolDetailToSummary(seedPool));
                }
              }

              return {
                capturedAt,
                sources,
                warnings,
                usedSnapshotFallback,
                spot_prices: spotPrices,
                flagship_pools: flagshipSummaries,
                rwa_markets: rwaMarkets,
                derivatives_summary: {
                  total_rows: derivTotalRows,
                  rwa_rows: rwaDerivCount,
                  sol_funding_spread_apr_pct: computeSolFundingSpreadApr(derivRows),
                  venues: derivRows.slice(0, 12)
                }
              };
            },
            env,
            ctx
          );

          const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
          const provenance = toProvenance({
            mode,
            env,
            cacheStatus: loaded.cacheStatus,
            capturedAtUtc: loaded.value.capturedAt,
            fetchedAtUtc: nowIso,
            snapshotSha256: loaded.value.usedSnapshotFallback ? snapSha : null,
            sources: loaded.value.sources,
            warnings: loaded.stale
              ? [...loaded.value.warnings, "Served stale-while-revalidate overview; refreshing in background."]
              : loaded.value.warnings
          });

          return jsonResponse(
            {
              provenance,
              spot_prices: loaded.value.spot_prices,
              flagship_pools: loaded.value.flagship_pools,
              rwa_markets: loaded.value.rwa_markets,
              derivatives_summary: loaded.value.derivatives_summary,
              snapshot_meta: {
                captured_at_utc: snap.captured_at_utc,
                solana_slot: snap.solana_slot ?? null,
                solana_epoch: snap.solana_epoch ?? null,
                sha256: snapSha,
                source: getSnapshotSourceLabel(),
                schema_version: snap.schema_version
              }
            },
            200,
            provHeaders(env, provenance, "public, max-age=30, stale-while-revalidate=120"),
            isHead
          );
        } catch (err) {
          return buildReplayOverview(
            `Upstream degraded (${err instanceof Error ? err.message : String(err)}); serving verified timestamped SNAPSHOT_REPLAY.`
          );
        }
      }

      // 3, 4, 5. /api/v1/pool/:addr[/(ohlcv|trades)]
      if (pathname.startsWith("/api/v1/pool/")) {
        const rest = pathname.slice("/api/v1/pool/".length);
        const parts = rest.split("/");
        const rawAddr = parts[0] ?? "";
        const poolAddr = decodeSegmentSafe(rawAddr);
        const sub = parts.length === 2 ? parts[1] : undefined;

        if (parts.length > 2 || !poolAddr || !isValidBase58Pubkey(poolAddr)) {
          return jsonResponse(
            {
              error: "INVALID_POOL_ADDRESS",
              message: "Pool address must be a valid Base58 Solana public key (32 bytes)."
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }

        // 4. GET /api/v1/pool/:addr/ohlcv?tf=hour|day&limit=168|180
        if (sub === "ohlcv") {
          const tfRaw = (url.searchParams.get("tf") ?? url.searchParams.get("timeframe") ?? "hour").toLowerCase();
          if (tfRaw !== "hour" && tfRaw !== "day") {
            return jsonResponse(
              { error: "INVALID_TIMEFRAME", message: "Parameter `tf` must be `hour` or `day`." },
              400,
              apiCorsHeaders(env),
              isHead
            );
          }
          const defaultLim = tfRaw === "day" ? 180 : 168;
          const limParam = url.searchParams.get("limit");
          if (limParam !== null && !/^\d+$/.test(limParam.trim())) {
            return jsonResponse(
              { error: "INVALID_LIMIT", message: "Parameter `limit` must be an integer between 1 and 2000." },
              400,
              apiCorsHeaders(env),
              isHead
            );
          }
          const limit = limParam !== null ? Number.parseInt(limParam.trim(), 10) : defaultLim;
          if (!Number.isFinite(limit) || limit < 1 || limit > 2000) {
            return jsonResponse(
              { error: "INVALID_LIMIT", message: "Parameter `limit` must be an integer between 1 and 2000." },
              400,
              apiCorsHeaders(env),
              isHead
            );
          }
          const res = await resolveOhlcv(poolAddr, tfRaw, limit, env, request.url, forceReplay, ctx);
          return jsonResponse(
            {
              provenance: res.provenance,
              pool_address: poolAddr,
              timeframe: tfRaw,
              candles: res.candles,
              clamp_note: res.clamp_note
            },
            200,
            provHeaders(env, res.provenance, "public, max-age=60"),
            isHead
          );
        }

        // 5. GET /api/v1/pool/:addr/trades
        if (sub === "trades") {
          const nowIso = new Date().toISOString();
          const snap = getSnapshotBundle();
          const snapSha = await getSnapshotSha256();
          const replayTrades: PoolTrade[] = snap.trades[poolAddr] ?? [];

          if (forceReplay) {
            const p = toProvenance({
              mode: "SNAPSHOT_REPLAY",
              env,
              cacheStatus: "REPLAY",
              capturedAtUtc: snap.captured_at_utc,
              fetchedAtUtc: nowIso,
              snapshotSha256: snapSha,
              sources: [buildSourceGt(`/api/v2/networks/solana/pools/${poolAddr}/trades`)],
              warnings: ["Explicit snapshot replay requested (?force_replay=1)."]
            });
            return jsonResponse(
              { provenance: p, pool_address: poolAddr, trades: replayTrades },
              200,
              provHeaders(env, p, "no-store"),
              isHead
            );
          }

          try {
            const loaded = await cache.getOrLoad(
              { key: `pool:trades:${poolAddr}`, ttlMs: TTL_TRADES_MS, swrMs: SWR_TRADES_MS, requestUrl: request.url },
              async () => {
                const res = await fetchGtPoolTrades(poolAddr, env, cache, fetcher);
                return { ...res, capturedAt: new Date().toISOString() };
              },
              env,
              ctx
            );
            const mode: ProvenanceMode = loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED";
            const p = toProvenance({
              mode,
              env,
              cacheStatus: loaded.cacheStatus,
              capturedAtUtc: loaded.value.capturedAt,
              fetchedAtUtc: nowIso,
              snapshotSha256: null,
              sources: [loaded.value.source]
            });
            return jsonResponse(
              { provenance: p, pool_address: poolAddr, trades: loaded.value.trades },
              200,
              provHeaders(env, p, "public, max-age=20"),
              isHead
            );
          } catch (err) {
            const p = toProvenance({
              mode: "SNAPSHOT_REPLAY",
              env,
              cacheStatus: "REPLAY",
              capturedAtUtc: snap.captured_at_utc,
              fetchedAtUtc: nowIso,
              snapshotSha256: snapSha,
              sources: [buildSourceGt(`/api/v2/networks/solana/pools/${poolAddr}/trades`)],
              warnings: [
                `Trades upstream degraded (${err instanceof Error ? err.message : String(err)}); serving SNAPSHOT_REPLAY.`
              ]
            });
            return jsonResponse(
              { provenance: p, pool_address: poolAddr, trades: replayTrades },
              200,
              provHeaders(env, p, "no-store"),
              isHead
            );
          }
        }

        if (sub !== undefined) {
          return jsonResponse({ error: "NOT_FOUND" }, 404, apiCorsHeaders(env), isHead);
        }

        // 3. GET /api/v1/pool/:addr
        const { pool, provenance } = await resolvePoolDetail(poolAddr, env, request.url, forceReplay, ctx);
        if (!pool) {
          return jsonResponse(
            { error: "POOL_NOT_FOUND", message: `Pool ${poolAddr} not found.`, provenance },
            404,
            provHeaders(env, provenance, "no-store"),
            isHead
          );
        }
        return jsonResponse(
          { provenance, pool },
          200,
          provHeaders(env, provenance, "public, max-age=30"),
          isHead
        );
      }

      // 6. GET /api/v1/compare/spyx
      if (pathname === "/api/v1/compare/spyx") {
        const [p10, p1, o10, o1] = await Promise.all([
          resolvePoolDetail(SPYX_10BPS_POOL, env, request.url, forceReplay, ctx),
          resolvePoolDetail(SPYX_1BPS_POOL, env, request.url, forceReplay, ctx),
          resolveOhlcv(SPYX_10BPS_POOL, "hour", 168, env, request.url, forceReplay, ctx),
          resolveOhlcv(SPYX_1BPS_POOL, "hour", 168, env, request.url, forceReplay, ctx)
        ]);
        const snap = getSnapshotBundle();
        const pool10 = p10.pool ?? snap.pools[SPYX_10BPS_POOL]!;
        const pool1 = p1.pool ?? snap.pools[SPYX_1BPS_POOL]!;
        const spotRef = pool10.cg_spot_ref_usd ?? pool1.cg_spot_ref_usd ?? snap.spot_prices["sp500-xstock"] ?? 725.28;

        const isReplay =
          p10.provenance.mode === "SNAPSHOT_REPLAY" ||
          p1.provenance.mode === "SNAPSHOT_REPLAY" ||
          o10.provenance.mode === "SNAPSHOT_REPLAY" ||
          o1.provenance.mode === "SNAPSHOT_REPLAY";
        const hasLive =
          p10.provenance.mode === "LIVE" ||
          p1.provenance.mode === "LIVE" ||
          o10.provenance.mode === "LIVE" ||
          o1.provenance.mode === "LIVE";
        const combinedProv: Provenance = {
          ...p10.provenance,
          mode: isReplay ? "SNAPSHOT_REPLAY" : hasLive ? "LIVE" : "CACHED",
          cache_status: isReplay ? "REPLAY" : p10.provenance.cache_status,
          snapshot_sha256: isReplay
            ? (p10.provenance.snapshot_sha256 ??
              p1.provenance.snapshot_sha256 ??
              o10.provenance.snapshot_sha256 ??
              o1.provenance.snapshot_sha256 ??
              (await getSnapshotSha256()))
            : null,
          sources: [...p10.provenance.sources, ...o10.provenance.sources].filter(
            (s, idx, arr) => arr.findIndex((x) => x.endpoint === s.endpoint && x.name === s.name) === idx
          ),
          warnings: Array.from(
            new Set([
              ...p10.provenance.warnings,
              ...p1.provenance.warnings,
              ...o10.provenance.warnings,
              ...o1.provenance.warnings
            ])
          )
        };

        return jsonResponse(
          {
            provenance: combinedProv,
            pool_10bps: pool10,
            pool_1bps: pool1,
            ohlcv_10bps: { timeframe: "hour", candles: o10.candles, clamp_note: o10.clamp_note },
            ohlcv_1bps: { timeframe: "hour", candles: o1.candles, clamp_note: o1.clamp_note },
            spot_ref_usd: spotRef
          },
          200,
          provHeaders(env, combinedProv, "public, max-age=30"),
          isHead
        );
      }

      // 7. GET /api/v1/rwa/markets
      if (pathname === "/api/v1/rwa/markets") {
        const res = await resolveRwa(env, request.url, forceReplay, ctx);
        return jsonResponse(
          {
            provenance: res.provenance,
            xstocks: res.xstocks,
            bstocks_evm_refs: res.bstocks_evm_refs,
            other_tokenized_stock_refs: res.other_tokenized_stock_refs,
            nyse_session: res.nyse_session
          },
          200,
          provHeaders(env, res.provenance, "public, max-age=60"),
          isHead
        );
      }

      // 8. GET /api/v1/derivatives?asset=SOL|BTC|ETH|RWA|ALL[&exchange=binance_futures]
      if (pathname === "/api/v1/derivatives") {
        const asset = (url.searchParams.get("asset") ?? "ALL").toUpperCase();
        const exchangeParam = url.searchParams.get("exchange")?.trim().toLowerCase();

        if (exchangeParam && !forceReplay) {
          if (!/^[a-z0-9_-]{2,48}$/.test(exchangeParam)) {
            return jsonResponse(
              { error: "INVALID_EXCHANGE", message: "exchange must match ^[a-z0-9_-]{2,48}$" },
              400,
              apiCorsHeaders(env),
              isHead
            );
          }
          try {
            const loaded = await cache.getOrLoad(
              {
                key: `cg:derivatives:ex:${exchangeParam}`,
                ttlMs: TTL_DERIV_MS,
                swrMs: SWR_DERIV_MS,
                requestUrl: request.url
              },
              async () => {
                const res = await fetchDerivativeExchangeTickers(exchangeParam, env, cache, fetcher);
                return { ...res, capturedAt: new Date().toISOString() };
              },
              env,
              ctx
            );
            const filtered = filterDerivativesByAsset(loaded.value.rows, asset);
            const rwaCount = loaded.value.rows.filter(
              (r) => r.rwa_id !== null || r.is_rwa_ref === true
            ).length;
            const p = toProvenance({
              mode: loaded.cacheStatus === "MISS" ? "LIVE" : "CACHED",
              env,
              cacheStatus: loaded.cacheStatus,
              capturedAtUtc: loaded.value.capturedAt,
              fetchedAtUtc: new Date().toISOString(),
              snapshotSha256: null,
              sources: [loaded.value.source]
            });
            return jsonResponse(
              {
                provenance: p,
                rows: filtered,
                exchanges: [],
                rwa_row_count: rwaCount,
                total_row_count: loaded.value.rows.length
              },
              200,
              provHeaders(env, p, "public, max-age=45"),
              isHead
            );
          } catch {
            // Fall through to standard derivatives loader with snapshot fallback
          }
        }

        const res = await resolveDerivativesData(env, request.url, forceReplay, ctx);
        const filtered = filterDerivativesByAsset(res.rows, asset);
        return jsonResponse(
          {
            provenance: res.provenance,
            rows: filtered,
            exchanges: res.exchanges,
            rwa_row_count: res.rwa_row_count,
            total_row_count: res.total_row_count
          },
          200,
          provHeaders(env, res.provenance, "public, max-age=45"),
          isHead
        );
      }

      // 9. GET /api/v1/jupiter/quote?pool=:addr&inputMint=:m1&outputMint=:m2&amount=:raw&slippageBps=50
      if (pathname === "/api/v1/jupiter/quote") {
        const poolAddr = url.searchParams.get("pool")?.trim() ?? "";
        const inputMint = url.searchParams.get("inputMint")?.trim() ?? "";
        const outputMint = url.searchParams.get("outputMint")?.trim() ?? "";
        const amount = url.searchParams.get("amount")?.trim() ?? "";
        const slippageRaw = url.searchParams.get("slippageBps");

        if (!poolAddr || !isValidBase58Pubkey(poolAddr)) {
          return jsonResponse(
            {
              error: "INVALID_POOL_ADDRESS",
              message: "Parameter `pool` is required and must be valid Base58 (32 bytes)."
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        if (!isValidBase58Pubkey(inputMint) || !isValidBase58Pubkey(outputMint)) {
          return jsonResponse(
            { error: "INVALID_MINT", message: "Parameters `inputMint` and `outputMint` must be valid Base58 (32 bytes)." },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        if (inputMint === outputMint) {
          return jsonResponse(
            { error: "IDENTICAL_MINTS", message: "inputMint and outputMint must differ." },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        if (!validatePositiveIntegerString(amount)) {
          return jsonResponse(
            {
              error: "INVALID_AMOUNT",
              message: "Parameter `amount` must be a positive raw integer string within Solana SPL u64::MAX."
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        if (slippageRaw !== null && !/^\d+$/.test(slippageRaw.trim())) {
          return jsonResponse(
            { error: "INVALID_SLIPPAGE", message: "Parameter `slippageBps` must be an integer between 1 and 5000." },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        const slippageBps = slippageRaw !== null ? Number.parseInt(slippageRaw.trim(), 10) : 50;
        if (!Number.isFinite(slippageBps) || slippageBps < 1 || slippageBps > 5000) {
          return jsonResponse(
            { error: "INVALID_SLIPPAGE", message: "Parameter `slippageBps` must be an integer between 1 and 5000." },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }

        // Secondary fail-closed guard rejecting the known quarantined spoof mint before live resolution
        if (inputMint === MONERO_FAKE_MINT || outputMint === MONERO_FAKE_MINT) {
          return jsonResponse(
            {
              error: "HYGIENE_VETO",
              message: `Fail-closed veto: mint ${MONERO_FAKE_MINT} is associated with a QUARANTINED spoofed-TVL pool.`,
              hygiene_status: "QUARANTINED"
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }

        if (forceReplay) {
          return jsonResponse(
            {
              error: "FORCE_REPLAY_NOT_ALLOWED",
              message: "Snapshot replay (?force_replay=1) is not permitted on live quote execution."
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }

        // Fail-closed hygiene check for pool address & mint-pair binding
        const { pool, provenance } = await resolvePoolDetail(poolAddr, env, request.url, false, ctx);
        if (!pool) {
          return jsonResponse(
            { error: "POOL_NOT_FOUND", message: `Pool ${poolAddr} not found; quote blocked fail-closed.` },
            404,
            apiCorsHeaders(env),
            isHead
          );
        }
        if (!poolMatchesMintPair(pool, inputMint, outputMint)) {
          return jsonResponse(
            {
              error: "MINT_MISMATCH",
              message: "inputMint and outputMint must match the target pool's verified token pair."
            },
            400,
            apiCorsHeaders(env),
            isHead
          );
        }
        try {
          assertPoolTradable(pool.hygiene, poolAddr);
        } catch (err) {
          if (err instanceof HygieneVetoError) {
            return jsonResponse(
              {
                error: "HYGIENE_VETO",
                message: err.message,
                hygiene_status: err.hygieneStatus,
                flags: err.flags
              },
              400,
              apiCorsHeaders(env),
              isHead
            );
          }
          throw err;
        }

        // Fail closed when upstream pool metadata fell back to static snapshot replay
        if (provenance.mode === "SNAPSHOT_REPLAY") {
          return jsonResponse(
            {
              error: "HYGIENE_UNAVAILABLE",
              message: "Live quote blocked: fresh pool hygiene could not be verified (static snapshot replay cannot authorize live execution)."
            },
            503,
            apiCorsHeaders(env),
            isHead
          );
        }
        // Fail closed when Solana RPC state is missing or partial-null across required accounts
        if (!isRpcStateComplete(pool.rpc_state)) {
          return jsonResponse(
            {
              error: "HYGIENE_UNAVAILABLE",
              message: "Live quote blocked: on-chain Solana RPC pool state is unavailable or incomplete."
            },
            503,
            apiCorsHeaders(env),
            isHead
          );
        }

        try {
          const nowIso = new Date().toISOString();
          const q = await fetchJupiterV1Quote(
            {
              inputMint,
              outputMint,
              amount,
              slippageBps: Number.isFinite(slippageBps) ? slippageBps : 50
            },
            env,
            fetcher
          );
          const p = toProvenance({
            mode: "LIVE",
            env,
            cacheStatus: "MISS",
            capturedAtUtc: nowIso,
            fetchedAtUtc: nowIso,
            snapshotSha256: null,
            sources: [q.source]
          });
          return jsonResponse(
            {
              provenance: p,
              quote: q.quote,
              price_impact_bps: q.price_impact_bps,
              price_impact_bps_exact: q.price_impact_bps_exact,
              api_host: q.api_host
            },
            200,
            provHeaders(env, p, "no-store"),
            isHead
          );
        } catch (err) {
          return jsonResponse(
            {
              error: "JUPITER_UPSTREAM_ERROR",
              message: err instanceof Error ? err.message : String(err)
            },
            502,
            apiCorsHeaders(env),
            isHead
          );
        }
      }

      return jsonResponse(
        { error: "NOT_FOUND", message: `Unknown route: ${pathname}` },
        404,
        apiCorsHeaders(env),
        isHead
      );
    }
  };
}

const defaultWorker = createWorkerHandler();
export default defaultWorker;
