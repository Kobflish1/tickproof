import { afterEach, describe, expect, it } from "vitest";
import {
  buildUnsignedMemoTransaction,
  canonicalJson,
  decodeCompactU16,
  decodeUnsignedLegacyTransaction,
  sha256Hex
} from "../src/actions.js";
import { EdgeCacheManager } from "../src/cache.js";
import {
  EXCHANGE_FUNDING_INTERVAL_HOURS,
  UpstreamHttpError,
  computeFundingAnnualized,
  computeNyseSession,
  fetchDerivativeExchangeTickers,
  fetchProMegafilter,
  fetchProTokenTopHolders,
  resolveCoinGeckoConfig
} from "../src/coingecko.js";
import { renderPoolRiskSvg } from "../src/iconSvg.js";
import { createWorkerHandler } from "../src/index.js";
import { decimalPctToBpsExact, validatePositiveIntegerString } from "../src/jupiter.js";
import {
  METEORA_SOL_USDC_POOL,
  MONERO_FAKE_MINT,
  SEED_SNAPSHOT_BUNDLE,
  SEED_SNAPSHOT_SHA256,
  SPYX_10BPS_POOL,
  SPYX_1BPS_POOL
} from "../src/snapshot_data.js";
import {
  getSnapshotBundle,
  getSnapshotSha256,
  loadExternalSnapshot,
  resetSnapshotToSeed,
  verifyAndLoadExternalSnapshot
} from "../src/snapshotVault.js";
import {
  DISC_ORCA_WHIRLPOOL,
  DISC_RAYDIUM_AMM_CONFIG,
  DISC_RAYDIUM_POOL_STATE,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  RAYDIUM_CLMM_PROGRAM_ID,
  SPL_MEMO_V2_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  USDC_MINT,
  WSOL_MINT,
  base58Decode,
  bytesToBase64,
  classifyPoolHygiene,
  decodeSplMintWithTlv,
  fetchPoolRpcState,
  hexToBytes,
  isRpcStateComplete
} from "../src/solanaRpc.js";
import type { Env } from "../src/types.js";

const VALID_PAYER = "3JzE4WHpycWBL8Azmf3US2VZKcMhsZxV7GjPP1p2QsTw";
const VALID_BLOCKHASH = "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi";
const ORCA_SOL_USDC = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
const MONERO_POOL = "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp";
const SPYX_MINT = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";

afterEach(() => {
  resetSnapshotToSeed();
});

function createUpstreamMock() {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headersObj: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers as HeadersInit);
      h.forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
    }
    const bodyStr = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ url, method, headers: headersObj, body: bodyStr });

    if (url.includes("/simple/price")) {
      return Response.json({
        solana: { usd: 54.56, usd_24h_change: -17.87 },
        bitcoin: { usd: 42035, usd_24h_change: -19.82 },
        "usd-coin": { usd: 0.99964, usd_24h_change: 0 },
        "sp500-xstock": { usd: 725.28 },
        "nvidia-xstock": { usd: 132.56 }
      });
    }

    if (url.includes("category=tokenized-stock")) {
      return Response.json([
        { id: "nvidia-bstocks", symbol: "nvdab", name: "NVIDIA bStock", current_price: 132.37, market_cap: 151860000, total_volume: 99350000 },
        { id: "nvidia-xstock", symbol: "nvdax", name: "NVIDIA xStock", current_price: 132.56, market_cap: 119690000, total_volume: 20120000 }
      ]);
    }

    if (url.includes("category=xstocks-ecosystem")) {
      return Response.json([
        { id: "sp500-xstock", symbol: "spyx", name: "SP500 xStock", current_price: 725.28, market_cap: 69689000, total_volume: 3168500 }
      ]);
    }

    if (url.includes("/coins/markets") && url.includes("ids=")) {
      return Response.json([
        { id: "nasdaq-xstock", symbol: "qqqx", name: "Nasdaq xStock", current_price: 645.67, market_cap: 95890000, total_volume: 1006000 },
        { id: "tesla-xstock", symbol: "tslax", name: "Tesla xStock", current_price: 403.5, market_cap: 199800000, total_volume: 2634000 }
      ]);
    }

    if (url.includes("/derivatives/exchanges/binance_futures")) {
      return Response.json({
        name: "Binance (Futures)",
        tickers: [
          { symbol: "SOLUSDT", index_id: "SOL", coin_id: "solana", rwa_id: null, contract_type: "perpetual", last: 54.26, index: 54.2828, funding_rate: 0.008875, basis: -0.05, open_interest_usd: 555600000 }
        ]
      });
    }

    if (url.includes("/derivatives/exchanges")) {
      return Response.json([
        { id: "binance_futures", name: "Binance (Futures)", open_interest_btc: 250000, trade_volume_24h_btc: "800000", number_of_perpetual_pairs: 310, number_of_futures_pairs: 25 },
        { id: "exotic_unlisted_dex", name: "Exotic DEX", open_interest_btc: 100 }
      ]);
    }

    if (url.includes("/derivatives")) {
      return Response.json([
        { market: "Binance (Futures)", exchange_id: "binance_futures", symbol: "SOLUSDT", index_id: "SOL", coin_id: "solana", rwa_id: null, contract_type: "perpetual", price: "54.26", index: 54.2828, basis: -0.05, spread: 0.01, funding_rate: 0.008875, open_interest: 555600000, volume_24h: 3420000000 },
        { market: "Gate.io (Futures)", exchange_id: "gate", symbol: "SOL_USDT", index_id: "SOL", coin_id: "solana", rwa_id: null, contract_type: "perpetual", price: "54.18", index: 54.322, basis: 0.1696, spread: 0.02, funding_rate: -0.02225, open_interest: 245900000, volume_24h: 980000000 },
        { market: "Exotic DEX", exchange_id: "unmapped_venue", symbol: "NVDAUSDT", index_id: "NVDA", coin_id: null, rwa_id: "nvidia-rwa-1", contract_type: "perpetual", price: "132.5", funding_rate: 0.01 },
        { market: "Aster", exchange_id: "aster", symbol: "TSLAUSDT", index_id: "TSLA", coin_id: null, rwa_id: "tesla-rwa-2", contract_type: "perpetual", price: "403.5", funding_rate: 0.005 }
      ]);
    }

    if (url.includes("/pools/multi/")) {
      return Response.json({
        data: [
          {
            id: `solana_${SPYX_10BPS_POOL}`,
            type: "pool",
            attributes: { address: SPYX_10BPS_POOL, name: "SPYx / USDC", base_token_price_usd: "731.804", reserve_in_usd: "1929000", volume_usd: { h24: "535500" }, pool_created_at: "2026-06-30T14:00:00Z", transactions: { h24: { buys: 214, sells: 198, buyers: 96, sellers: 88 } } },
            relationships: { base_token: { data: { id: `solana_${SPYX_MINT}` } }, quote_token: { data: { id: `solana_${USDC_MINT}` } }, dex: { data: { id: "raydium_clmm" } } }
          },
          {
            id: `solana_${MONERO_POOL}`,
            type: "pool",
            attributes: { address: MONERO_POOL, name: "MONERO / SOL", base_token_price_usd: "279.91", reserve_in_usd: "1816187718.76", volume_usd: { h24: "3073471.3328" }, pool_created_at: "2026-12-03T14:30:19Z", transactions: { h24: { buys: 14, sells: 11, buyers: 8, sellers: 1 } } },
            relationships: { base_token: { data: { id: `solana_${MONERO_FAKE_MINT}` } }, quote_token: { data: { id: `solana_${WSOL_MINT}` } }, dex: { data: { id: "raydium-clmm" } } }
          }
        ],
        included: [
          { id: `solana_${SPYX_MINT}`, type: "token", attributes: { address: SPYX_MINT, symbol: "SPYx", name: "SP500 xStock", decimals: 8, coingecko_coin_id: "sp500-xstock" } },
          { id: `solana_${USDC_MINT}`, type: "token", attributes: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", decimals: 6, coingecko_coin_id: "usd-coin" } },
          { id: `solana_${WSOL_MINT}`, type: "token", attributes: { address: WSOL_MINT, symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingecko_coin_id: "solana" } },
          { id: `solana_${MONERO_FAKE_MINT}`, type: "token", attributes: { address: MONERO_FAKE_MINT, symbol: "MONERO", name: "Fake Monero", decimals: 6, coingecko_coin_id: null } }
        ]
      });
    }

    if (url.includes("/ohlcv/")) {
      return Response.json({
        data: {
          attributes: {
            ohlcv_list: [
              [1796475600, 730.1, 732.0, 729.5, 731.8, 125000],
              [1796472000, 729.4, 730.8, 729.0, 730.1, 98000]
            ]
          }
        }
      });
    }

    if (url.includes("/trades")) {
      return Response.json({
        data: [
          {
            attributes: {
              block_number: 310000100,
              block_timestamp: "2026-12-05T13:50:12Z",
              tx_hash: "5xFakeSigHash1111111111111111111111111111111111111",
              kind: "buy",
              volume_in_usd: "15240.55",
              price_to_in_usd: "731.804",
              from_token_amount: "15240.55",
              to_token_amount: "20.826",
              tx_from_address: VALID_PAYER
            }
          }
        ]
      });
    }

    if (url.includes("/pools/megafilter")) {
      return Response.json({ data: [], included: [] });
    }

    if (url.includes("/top_holders")) {
      return Response.json({ data: { attributes: { holders: [{ address: VALID_PAYER, pct: "12.4" }] } } });
    }

    if (url.includes(`/pools/${ORCA_SOL_USDC}`)) {
      return Response.json({
        data: {
          id: `solana_${ORCA_SOL_USDC}`,
          type: "pool",
          attributes: { address: ORCA_SOL_USDC, name: "SOL / USDC", base_token_price_usd: "54.866", reserve_in_usd: "13551265", volume_usd: { h24: "142600000" }, pool_fee_percentage: "0.04", pool_created_at: "2023-03-01T00:00:00Z", transactions: { h24: { buys: 42000, sells: 44000, buyers: 9000, sellers: 9200 } } },
          relationships: { base_token: { data: { id: `solana_${WSOL_MINT}` } }, quote_token: { data: { id: `solana_${USDC_MINT}` } }, dex: { data: { id: "orca" } } }
        },
        included: [
          { id: `solana_${WSOL_MINT}`, type: "token", attributes: { address: WSOL_MINT, symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingecko_coin_id: "solana" } },
          { id: `solana_${USDC_MINT}`, type: "token", attributes: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", decimals: 6, coingecko_coin_id: "usd-coin" } }
        ]
      });
    }

    if (url.includes(`/pools/${SPYX_10BPS_POOL}`) || url.includes(`/pools/${SPYX_1BPS_POOL}`)) {
      const is10 = url.includes(SPYX_10BPS_POOL);
      const addr = is10 ? SPYX_10BPS_POOL : SPYX_1BPS_POOL;
      return Response.json({
        data: {
          id: `solana_${addr}`,
          type: "pool",
          attributes: { address: addr, name: "SPYx / USDC", base_token_price_usd: is10 ? "731.804" : "731.589", reserve_in_usd: is10 ? "1929000" : "239400", volume_usd: { h24: is10 ? "535500" : "2633000" }, pool_created_at: "2026-06-30T14:00:00Z" },
          relationships: { base_token: { data: { id: `solana_${SPYX_MINT}` } }, quote_token: { data: { id: `solana_${USDC_MINT}` } }, dex: { data: { id: "raydium-clmm" } } }
        },
        included: [
          { id: `solana_${SPYX_MINT}`, type: "token", attributes: { address: SPYX_MINT, symbol: "SPYx", name: "SP500 xStock", decimals: 8, coingecko_coin_id: "sp500-xstock" } },
          { id: `solana_${USDC_MINT}`, type: "token", attributes: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", decimals: 6, coingecko_coin_id: "usd-coin" } }
        ]
      });
    }

    if (url.includes(`/pools/${MONERO_POOL}`)) {
      return Response.json({
        data: {
          id: `solana_${MONERO_POOL}`,
          type: "pool",
          attributes: { address: MONERO_POOL, name: "MONERO / SOL", base_token_price_usd: "279.91", reserve_in_usd: "1816187718.76", volume_usd: { h24: "3073471.3328" }, pool_created_at: "2026-12-03T14:30:19Z", transactions: { h24: { buys: 14, sells: 11, buyers: 8, sellers: 1 } } },
          relationships: { base_token: { data: { id: `solana_${MONERO_FAKE_MINT}` } }, quote_token: { data: { id: `solana_${WSOL_MINT}` } }, dex: { data: { id: "raydium-clmm" } } }
        },
        included: [
          { id: `solana_${MONERO_FAKE_MINT}`, type: "token", attributes: { address: MONERO_FAKE_MINT, symbol: "MONERO", name: "MONERO", decimals: 6, coingecko_coin_id: null } },
          { id: `solana_${WSOL_MINT}`, type: "token", attributes: { address: WSOL_MINT, symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingecko_coin_id: "solana" } }
        ]
      });
    }

    // Jupiter v1 mock: simulate primary 401/503 -> fallback lite-api.jup.ag 200
    if (url.startsWith("https://api.jup.ag/swap/v1/quote")) {
      return new Response("unauthorized without key", { status: 401 });
    }
    if (url.startsWith("https://lite-api.jup.ag/swap/v1/quote")) {
      return Response.json({
        inputMint: USDC_MINT,
        inAmount: "10000000",
        outputMint: WSOL_MINT,
        outAmount: "182262000",
        priceImpactPct: "0.006738",
        slippageBps: 50,
        routePlan: []
      });
    }
    if (url.startsWith("https://api.jup.ag/swap/v1/swap")) {
      return new Response("unauthorized", { status: 401 });
    }
    if (url.startsWith("https://lite-api.jup.ag/swap/v1/swap")) {
      return Response.json({
        swapTransaction: bytesToBase64(new Uint8Array([1, 2, 3, 4])),
        lastValidBlockHeight: 310_000_999
      });
    }

    // Solana JSON-RPC mock
    if (method === "POST" && bodyStr?.includes("getLatestBlockhash")) {
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { value: { blockhash: VALID_BLOCKHASH, lastValidBlockHeight: 310_000_500 } }
      });
    }
    if (method === "POST" && bodyStr?.includes("getMultipleAccounts")) {
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { context: { slot: 310_000_111 }, value: [null] }
      });
    }

    return new Response(`Unhandled mock URL: ${url}`, { status: 404 });
  };

  return { mockFetch, calls };
}

function buildSplMintBuf(decimals: number, supplyRaw: bigint): Uint8Array {
  const buf = new Uint8Array(82);
  const dv = new DataView(buf.buffer);
  dv.setBigUint64(36, supplyRaw, true);
  buf[44] = decimals;
  buf[45] = 1; // isInitialized
  return buf;
}

function buildSplVaultBuf(amountRaw: bigint): Uint8Array {
  const buf = new Uint8Array(165);
  new DataView(buf.buffer).setBigUint64(64, amountRaw, true);
  return buf;
}

function buildOrcaPoolBuf(): Uint8Array {
  const buf = new Uint8Array(653);
  buf.set(hexToBytes(DISC_ORCA_WHIRLPOOL), 0);
  buf.set(base58Decode("2LecshUwdy9xi7meFgHtFJQNSKk4KdTrcpvaB56dP2NQ"), 8);
  const dv = new DataView(buf.buffer);
  dv.setUint16(41, 4, true); // tick_spacing
  dv.setUint16(45, 400, true); // fee_rate_ppm
  dv.setUint16(47, 1300, true); // protocol_fee_rate_bps -> 3.48 bps net LP
  dv.setBigUint64(49, 1_000_000_000n, true); // active_liquidity low
  dv.setBigUint64(65, 1_000_000_000_000_000_000n, true); // sqrt_price_x64 low
  buf.set(base58Decode(WSOL_MINT), 101);
  buf.set(base58Decode("EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9"), 133);
  buf.set(base58Decode(USDC_MINT), 181);
  buf.set(base58Decode("2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXbg9r21p5A4e"), 213);
  return buf;
}

function buildRaydiumPoolBuf(
  ammConfig = "DrdecJVzkaRsf1TQu1g7iFncaokikVTHqpzPjenjRySY",
  mint0 = SPYX_MINT,
  mint1 = USDC_MINT,
  dec0 = 8,
  dec1 = 6
): Uint8Array {
  const buf = new Uint8Array(1544);
  buf.set(hexToBytes(DISC_RAYDIUM_POOL_STATE), 0);
  buf.set(base58Decode(ammConfig), 9);
  buf.set(base58Decode(mint0), 73);
  buf.set(base58Decode(mint1), 105);
  buf.set(base58Decode("EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9"), 137);
  buf.set(base58Decode("2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXbg9r21p5A4e"), 169);
  buf[233] = dec0;
  buf[234] = dec1;
  const dv = new DataView(buf.buffer);
  dv.setUint16(235, 10, true);
  dv.setBigUint64(237, 4_280_975_837_197n, true);
  dv.setBigUint64(253, 1_000_000_000_000_000_000n, true);
  return buf;
}

function buildRaydiumAmmConfigBuf(tradePpm = 1000, protoPpm = 120_000, fundPpm = 40_000): Uint8Array {
  const buf = new Uint8Array(117);
  buf.set(hexToBytes(DISC_RAYDIUM_AMM_CONFIG), 0);
  const dv = new DataView(buf.buffer);
  dv.setUint32(43, protoPpm, true);
  dv.setUint32(47, tradePpm, true);
  dv.setUint16(51, 10, true);
  dv.setUint32(53, fundPpm, true);
  return buf;
}

function withCompleteOrcaRpc(baseFetch: typeof fetch): typeof fetch {
  const orcaBuf = buildOrcaPoolBuf();
  const wsolMint = buildSplMintBuf(9, 0n);
  const usdcMint = buildSplMintBuf(6, 8_058_129_390_497_373n);
  const wsolVault = buildSplVaultBuf(216_548_980_230_458n); // ~$11.81M
  const usdcVault = buildSplVaultBuf(1_045_594_055_764n); // ~$1.05M
  return async (input, init) => {
    const bodyStr = typeof init?.body === "string" ? init.body : "";
    if ((init?.method ?? "GET").toUpperCase() === "POST" && bodyStr.includes("getMultipleAccounts")) {
      const parsed = JSON.parse(bodyStr) as { params: [string[], unknown] };
      const keys = parsed.params[0] ?? [];
      if (keys.length === 1 && keys[0] === ORCA_SOL_USDC) {
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 477_834_446 },
            value: [
              {
                owner: ORCA_WHIRLPOOL_PROGRAM_ID,
                lamports: 1,
                executable: false,
                data: [bytesToBase64(orcaBuf), "base64"]
              }
            ]
          }
        });
      }
      if (keys.length === 4 && keys[0] === WSOL_MINT && keys[1] === USDC_MINT) {
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 477_834_446 },
            value: [
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(wsolMint), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(usdcMint), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(wsolVault), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(usdcVault), "base64"] }
            ]
          }
        });
      }
    }
    return baseFetch(input, init);
  };
}

describe("CoinGecko 3-tier auth & Pro codepaths (BR-05, BR-06, BR-12)", () => {
  it("switches headers and base URLs cleanly across pro, demo, and public tiers", async () => {
    const pro = resolveCoinGeckoConfig({ COINGECKO_PRO_API_KEY: "CG-pro-test" });
    expect(pro.tier).toBe("pro");
    expect(pro.cgBaseUrl).toBe("https://pro-api.coingecko.com/api/v3");
    expect(pro.cgHeaders["x-cg-pro-api-key"]).toBe("CG-pro-test");
    expect(pro.useProOnchain).toBe(true);

    const demo = resolveCoinGeckoConfig({ COINGECKO_DEMO_API_KEY: "CG-demo-test" });
    expect(demo.tier).toBe("demo");
    expect(demo.cgBaseUrl).toBe("https://api.coingecko.com/api/v3");
    expect(demo.cgHeaders["x-cg-demo-api-key"]).toBe("CG-demo-test");

    const pub = resolveCoinGeckoConfig({});
    expect(pub.tier).toBe("public");
    expect(pub.gtHeaders.Accept).toBe("application/json;version=20230302");

    // Verify Pro megafilter hyphenates raydium-clmm and top_holders uses /top_holders (NOT /holders)
    const { mockFetch, calls } = createUpstreamMock();
    const cache = new EdgeCacheManager();
    const proEnv: Env = { COINGECKO_PRO_API_KEY: "CG-pro-test", DISABLE_UPSTREAM_PACING: "1" };

    await fetchProMegafilter({ dexes: ["raydium_clmm", "orca"] }, proEnv, cache, mockFetch);
    const mfCall = calls.find((c) => c.url.includes("/onchain/pools/megafilter"));
    expect(mfCall).toBeDefined();
    expect(mfCall!.url).toContain("dexes=raydium-clmm%2Corca");
    expect(mfCall!.url).toContain("include=base_token%2Cquote_token");
    expect(mfCall!.headers["x-cg-pro-api-key"]).toBe("CG-pro-test");

    await fetchProTokenTopHolders(SPYX_MINT, proEnv, cache, mockFetch);
    const thCall = calls.find((c) => c.url.includes(`/tokens/${SPYX_MINT}/top_holders`));
    expect(thCall).toBeDefined();
    expect(thCall!.headers["x-cg-pro-api-key"]).toBe("CG-pro-test");

    const exRes = await fetchDerivativeExchangeTickers("binance_futures", proEnv, cache, mockFetch);
    expect(exRes.rows).toHaveLength(1);
    expect(calls.some((c) => c.url.includes("/derivatives/exchanges/binance_futures?include_tickers=unexpired"))).toBe(true);

    // Reject Pro-only helpers without key
    await expect(fetchProMegafilter({}, {}, cache, mockFetch)).rejects.toThrow(/Pro\/Analyst/i);
    await expect(fetchProTokenTopHolders(SPYX_MINT, {}, cache, mockFetch)).rejects.toThrow(/Pro\/Analyst/i);
  });

  it("computes exact simple APR and compounded APY for Binance/Gate SOL funding", () => {
    const bin = computeFundingAnnualized(0.008875, 8);
    expect(bin.decimal).toBeCloseTo(0.00008875, 12);
    expect(bin.simpleAprPct).toBeCloseTo(9.718125, 6);
    expect(bin.compoundedApyPct).toBeCloseTo(10.2055, 3);

    const gate = computeFundingAnnualized(-0.02225, 8);
    expect(gate.simpleAprPct).toBeCloseTo(-24.36375, 6);
    expect(gate.compoundedApyPct).toBeCloseTo(-21.625, 3);

    expect(bin.simpleAprPct! - gate.simpleAprPct!).toBeCloseTo(34.081875, 5);
  });

  it("reports NYSE weekend closure as exactly 65.5h on Saturday UTC", () => {
    const sat = computeNyseSession(new Date("2026-12-05T15:00:00Z")); // Sat 10:00 EST
    expect(sat.status).toBe("WEEKEND_CLOSED");
    expect(sat.closure_hours).toBe(65.5);
  });
});

describe("TickProof Worker all 13 endpoints & security gates (G04..G08)", () => {
  it("handles 15 concurrent /api/v1/overview burst with 15/15 HTTP 200 and 1 upstream wave", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const cache = new EdgeCacheManager();
    const worker = createWorkerHandler({ cache, fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const resps = await Promise.all(
      Array.from({ length: 15 }, () =>
        worker.fetch(new Request("https://tickproof-edge.test.workers.dev/api/v1/overview"), env)
      )
    );
    expect(resps.every((r) => r.status === 200)).toBe(true);
    const bodies = (await Promise.all(resps.map((r) => r.json()))) as Array<{
      provenance: { mode: string; cache_status: string; snapshot_sha256: string | null };
      flagship_pools: Array<{ dex_id: string }>;
      derivatives_summary: { rwa_rows: number; total_rows: number; sol_funding_spread_apr_pct: number };
    }>;

    // Healthy cold upstream must NOT serve SNAPSHOT_REPLAY
    expect(bodies.some((b) => b.provenance.mode === "SNAPSHOT_REPLAY")).toBe(false);
    expect(bodies.filter((b) => b.provenance.mode === "LIVE")).toHaveLength(1);
    expect(bodies.filter((b) => b.provenance.mode === "CACHED")).toHaveLength(14);
    expect(bodies[0]!.derivatives_summary.rwa_rows).toBe(2); // dynamic, NOT hardcoded 17!
    expect(bodies[0]!.derivatives_summary.sol_funding_spread_apr_pct).toBeCloseTo(34.081875, 4);
    // Hyphenated raydium-clmm normalized from raydium_clmm
    expect(bodies[0]!.flagship_pools[0]!.dex_id).toBe("raydium-clmm");

    // Strictly 1 multi-pool upstream call across all 15 concurrent requests!
    expect(calls.filter((c) => c.url.includes("/pools/multi/"))).toHaveLength(1);
    expect(calls.filter((c) => c.url.includes("/simple/price"))).toHaveLength(1);
    expect(calls.some((c) => c.url.includes("vs_currencies=usd"))).toBe(true);
    expect(calls.some((c) => c.url.includes("include=base_token,quote_token"))).toBe(true);
  });

  it("honestly serves SNAPSHOT_REPLAY on ?force_replay=1 and upstream 429 without poisoning live cache", async () => {
    const failingFetch: typeof fetch = async () => new Response("429", { status: 429 });
    const cache = new EdgeCacheManager();
    const failWorker = createWorkerHandler({ cache, fetcher: failingFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const rFail = await failWorker.fetch(new Request("https://tickproof-edge.test.workers.dev/api/v1/overview"), env);
    expect(rFail.status).toBe(200);
    expect(rFail.headers.get("X-TickProof-Cache")).toBe("REPLAY");
    expect(rFail.headers.get("X-TickProof-Mode")).toBe("SNAPSHOT_REPLAY");
    const jFail = (await rFail.json()) as { provenance: { mode: string; snapshot_sha256: string; captured_at_utc: string } };
    expect(jFail.provenance.mode).toBe("SNAPSHOT_REPLAY");
    expect(jFail.provenance.snapshot_sha256).toBe(SEED_SNAPSHOT_SHA256);
    expect(jFail.provenance.captured_at_utc).toBe("2026-12-05T15:53:01Z");

    // Now switch to healthy upstream on the SAME cache -> must serve LIVE (not poisoned replay!)
    const { mockFetch } = createUpstreamMock();
    const okWorker = createWorkerHandler({ cache, fetcher: mockFetch });
    const rLive = await okWorker.fetch(new Request("https://tickproof-edge.test.workers.dev/api/v1/overview"), env);
    expect(rLive.headers.get("X-TickProof-Mode")).toBe("LIVE");

    // ?force_replay=1 still returns REPLAY deterministically
    const rForced = await okWorker.fetch(
      new Request("https://tickproof-edge.test.workers.dev/api/v1/overview?force_replay=1"),
      env
    );
    expect(rForced.headers.get("X-TickProof-Mode")).toBe("SNAPSHOT_REPLAY");
  });

  it("covers health, pool detail, OHLCV clamp, trades, compare/spyx, rwa/markets, and derivatives", async () => {
    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const health = await worker.fetch(new Request("https://x.workers.dev/api/v1/health"), env);
    expect(health.status).toBe(200);
    const hJson = (await health.json()) as { ok: boolean; service: string; snapshot_sha256: string };
    expect(hJson.ok).toBe(true);
    expect(hJson.service).toBe("tickproof-edge");
    expect(hJson.snapshot_sha256).toMatch(/^[a-f0-9]{64}$/);

    // Pool detail
    const pRes = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), env);
    expect(pRes.status).toBe(200);

    // OHLCV public tier clamping: 365 -> 180 with clamp_note
    const oRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}/ohlcv?tf=day&limit=365`),
      env
    );
    const oJson = (await oRes.json()) as { candles: unknown[]; clamp_note: string | null };
    expect(oJson.candles).toHaveLength(2);
    expect(oJson.clamp_note).toContain("clamped to 180");

    // Trades
    const tRes = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}/trades`), env);
    const tJson = (await tRes.json()) as { trades: Array<{ block_number: number }> };
    expect(tJson.trades[0]!.block_number).toBe(310000100);

    // Compare SPYx
    const cmp = await worker.fetch(new Request("https://x.workers.dev/api/v1/compare/spyx"), env);
    const cmpJson = (await cmp.json()) as { pool_10bps: { address: string }; pool_1bps: { address: string }; spot_ref_usd: number };
    expect(cmpJson.pool_10bps.address).toBe(SPYX_10BPS_POOL);
    expect(cmpJson.pool_1bps.address).toBe(SPYX_1BPS_POOL);
    expect(cmpJson.spot_ref_usd).toBe(725.28);

    // Dual RWA fetch + explicit ID fallback resolving sp500-xstock & nasdaq-xstock; bStocks separate
    const rwa = await worker.fetch(new Request("https://x.workers.dev/api/v1/rwa/markets"), env);
    const rwaJson = (await rwa.json()) as {
      xstocks: Array<{ id: string }>;
      bstocks_evm_refs: Array<{ id: string; chain_label: string; in_solana_allowlist: boolean }>;
      nyse_session: { closure_hours: number };
    };
    const xIds = rwaJson.xstocks.map((x) => x.id);
    expect(xIds).toEqual(expect.arrayContaining(["nvidia-xstock", "sp500-xstock", "nasdaq-xstock", "tesla-xstock"]));
    expect(rwaJson.bstocks_evm_refs[0]!.id).toBe("nvidia-bstocks");
    expect(rwaJson.bstocks_evm_refs[0]!.chain_label).toBe("Cross-venue EVM spot reference");
    expect(rwaJson.bstocks_evm_refs[0]!.in_solana_allowlist).toBe(false);
    expect(rwaJson.nyse_session.closure_hours).toBe(65.5);

    // Derivatives filtering & unmapped cadence check
    const derivRwa = await worker.fetch(new Request("https://x.workers.dev/api/v1/derivatives?asset=RWA"), env);
    const dJson = (await derivRwa.json()) as {
      rwa_row_count: number;
      total_row_count: number;
      rows: Array<{ exchange_id: string; cadence_mapped: boolean; simple_apr_pct: number | null }>;
    };
    expect(dJson.rwa_row_count).toBe(2);
    expect(dJson.total_row_count).toBe(4);
    const unmapped = dJson.rows.find((r) => r.exchange_id === "unmapped_venue");
    expect(unmapped?.cadence_mapped).toBe(false);
    expect(unmapped?.simple_apr_pct).toBeNull();
  });

  it("rejects invalid Base58 inputs with HTTP 400 across all routes", async () => {
    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const badUrls = [
      "https://x.workers.dev/api/v1/pool/invalid..addr",
      "https://x.workers.dev/api/v1/pool/..%2Fetc%2Fpasswd",
      "https://x.workers.dev/api/v1/pool/%3Cscript%3E/ohlcv",
      "https://x.workers.dev/api/v1/pool/0OIl_bad/trades",
      `https://x.workers.dev/api/v1/jupiter/quote?inputMint=bad&outputMint=${WSOL_MINT}&amount=100`,
      `https://x.workers.dev/api/v1/jupiter/quote?pool=bad&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=100`,
      "https://x.workers.dev/api/actions/attest/not-base58",
      "https://x.workers.dev/api/actions/guard-swap/not-base58",
      "https://x.workers.dev/api/actions/icon/%3Cscript%3E.svg"
    ];
    for (const u of badUrls) {
      const r = await worker.fetch(new Request(u), env);
      expect(r.status, `Expected 400 for ${u}`).toBe(400);
    }
  });

  it("escapes XML entities in SVG risk badge and emits strict CSP + nosniff headers", async () => {
    const svg = renderPoolRiskSvg(
      {
        address: ORCA_SOL_USDC,
        label: "<script>alert(1)</script>",
        dex_id: "orca",
        dex_name: "Orca & <Co>",
        base_token: { address: WSOL_MINT, symbol: '<img src=x onerror="alert(1)">', name: "Evil", decimals: 9, coingecko_coin_id: null, ref_price_usd: null },
        quote_token: { address: USDC_MINT, symbol: "USDC'\"", name: "USDC", decimals: 6, coingecko_coin_id: null, ref_price_usd: null },
        price_usd: 54,
        ui_adjusted_price_usd: 54,
        reserve_in_usd: 1000,
        volume_24h_usd: 500,
        vol_to_tvl_24h: 0.5,
        fee_bps_gross: 4,
        net_lp_fee_bps: 3.48,
        price_change_24h_pct: 0,
        created_at_utc: null,
        transactions_24h: null,
        hygiene_status: "VERIFIED",
        hygiene_flags: [],
        scaled_ui_multiplier: 1,
        is_flagship: false,
        category: "crypto",
        gt_pool_fee_percentage: 0.04,
        fdv_usd: null,
        market_cap_usd: null,
        rpc_state: null,
        cg_spot_ref_usd: null,
        raw_basis_bps: null,
        true_ui_basis_bps: null,
        phantom_basis_bps: 0,
        hygiene: {
          status: "VERIFIED",
          tradable: true,
          both_ref_priced: true,
          reference_ts_utc: "2026-12-05T13:51:00Z",
          age_days: 100,
          trusted_tvl_usd: 1000,
          reported_tvl_usd: 1000,
          inflation_ratio: 1,
          vol_to_tvl_24h: 0.5,
          non_anchor_vault_supply_share: null,
          unique_traders_24h: 100,
          is_reversed_orientation: false,
          is_allowlisted_xstock: false,
          allowlisted_symbols: [],
          flags: [],
          summary: "ok"
        }
      },
      ORCA_SOL_USDC
    );
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("<img");
    expect(svg).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(svg).toContain("Orca &amp; &lt;Co&gt;");
    expect(svg).toContain("USDC&#39;&quot;");

    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const resp = await worker.fetch(new Request(`https://x.workers.dev/api/actions/icon/${ORCA_SOL_USDC}.svg`), {});
    expect(resp.status).toBe(200);
    expect(resp.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
    expect(resp.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(resp.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const headResp = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/icon/${ORCA_SOL_USDC}.svg`, { method: "HEAD" }),
      {}
    );
    expect(headResp.status).toBe(200);
    expect(await headResp.text()).toBe("");
  });

  it("serves Solana Actions v2.2.1 headers, HEAD/OPTIONS, and decodable 86-byte SPL Memo v2 tx", async () => {
    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // GET + HEAD + OPTIONS on /actions.json
    const getManifest = await worker.fetch(new Request("https://x.workers.dev/actions.json"), env);
    expect(getManifest.status).toBe(200);
    expect(getManifest.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(getManifest.headers.get("Access-Control-Expose-Headers")).toBe("X-Action-Version, X-Blockchain-Ids");
    expect(getManifest.headers.get("X-Blockchain-Ids")).toContain("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
    expect(getManifest.headers.get("X-Blockchain-Ids")).toContain("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1");
    const mJson = (await getManifest.json()) as { rules: unknown[] };
    expect(mJson.rules).toHaveLength(3);

    const headManifest = await worker.fetch(
      new Request("https://x.workers.dev/actions.json", { method: "HEAD" }),
      env
    );
    expect(headManifest.status).toBe(200);
    expect(headManifest.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(await headManifest.text()).toBe("");

    const optAttest = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${ORCA_SOL_USDC}`, { method: "OPTIONS" }),
      env
    );
    expect(optAttest.status).toBe(204);
    expect(optAttest.headers.get("Access-Control-Expose-Headers")).toBe("X-Action-Version, X-Blockchain-Ids");

    // POST /api/actions/attest/:pool (devnet default) -> binary legacy tx decode
    const postAttest = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(postAttest.status).toBe(200);
    expect(postAttest.headers.get("X-Blockchain-Ids")).toBe("solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1");
    const aJson = (await postAttest.json()) as { transaction: string; memo: string; memo_bytes: number };
    expect(aJson.memo_bytes).toBe(86);
    expect(new TextEncoder().encode(aJson.memo).length).toBe(86);
    expect(aJson.memo).toMatch(new RegExp(`^TICKPROOF:v1:[a-f0-9]{64}:${SPYX_10BPS_POOL.slice(0, 8)}$`));

    const decoded = decodeUnsignedLegacyTransaction(aJson.transaction);
    expect(decoded.signatureCount).toBe(1);
    expect(decoded.signaturesAllZero).toBe(true);
    expect(decoded.header).toEqual({
      numRequiredSignatures: 1,
      numReadonlySignedAccounts: 0,
      numReadonlyUnsignedAccounts: 1
    });
    expect(decoded.accountKeys).toEqual([VALID_PAYER, SPL_MEMO_V2_PROGRAM_ID]);
    expect(decoded.recentBlockhash).toBe(VALID_BLOCKHASH);
    expect(decoded.instructions).toHaveLength(1);
    expect(decoded.instructions[0]!.programId).toBe(SPL_MEMO_V2_PROGRAM_ID);
    expect(decoded.instructions[0]!.accountIndices).toEqual([0]);
    expect(decoded.instructions[0]!.data.length).toBe(86);
    expect(decoded.instructions[0]!.dataUtf8).toBe(aJson.memo);

    // Quarantined pool: disabled: true on GET, 400 on POST, allowed with ?attest_quarantine=1
    const qGet = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${MONERO_POOL}?force_replay=1`),
      env
    );
    expect(((await qGet.json()) as { disabled: boolean }).disabled).toBe(true);

    const qPostBlocked = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${MONERO_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(qPostBlocked.status).toBe(400);

    const qPostAudit = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${MONERO_POOL}?force_replay=1&attest_quarantine=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(qPostAudit.status).toBe(200);

    // > 16 KB POST body guard -> HTTP 413 Payload Too Large
    const hugeBody = JSON.stringify({ account: VALID_PAYER, pad: "x".repeat(17_000) });
    const tooBig1 = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${ORCA_SOL_USDC}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: hugeBody
      }),
      env
    );
    expect(tooBig1.status).toBe(413);

    const liveWorker = createWorkerHandler({
      cache: new EdgeCacheManager(),
      fetcher: withCompleteOrcaRpc(createUpstreamMock().mockFetch)
    });
    const tooBig2 = await liveWorker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: hugeBody
      }),
      env
    );
    expect(tooBig2.status).toBe(413);
  });

  it("calculates exact Jupiter v1 priceImpactPct * 10000 bps and vetoes quarantined & paused pools (BR-14)", async () => {
    expect(decimalPctToBpsExact("0.006738")).toBe("67.38");
    expect(decimalPctToBpsExact("0.123456789")).toBe("1234.56789");
    expect(decimalPctToBpsExact("-0.00125")).toBe("-12.5");
    expect(decimalPctToBpsExact("1.2e-5")).toBe("0.12");
    expect(decimalPctToBpsExact("0")).toBe("0");

    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: withCompleteOrcaRpc(mockFetch) });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // Verified pool succeeds via lite-api.jup.ag fallback with complete live RPC state
    const okQ = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000&slippageBps=50`
      ),
      env
    );
    expect(okQ.status).toBe(200);
    const qJson = (await okQ.json()) as { price_impact_bps: number; price_impact_bps_exact: string; api_host: string };
    expect(qJson.price_impact_bps).toBe(67.38);
    expect(qJson.price_impact_bps_exact).toBe("67.38");
    expect(qJson.api_host).toBe("lite-api.jup.ag");

    // Guarded swap Blink POST builds tx with wrapAndUnwrapSol: true with complete live RPC state
    const swapOk = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?amount=10`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(swapOk.status).toBe(200);
    const jupSwapCall = calls.find((c) => c.url.includes("lite-api.jup.ag/swap/v1/swap"));
    expect(jupSwapCall?.body).toContain('"wrapAndUnwrapSol":true');

    // Quarantined MONERO/SOL fails closed with HTTP 400 HYGIENE_VETO on quote AND guard-swap
    const badQ = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${MONERO_POOL}&inputMint=${WSOL_MINT}&outputMint=${MONERO_FAKE_MINT}&amount=1000000`
      ),
      env
    );
    expect(badQ.status).toBe(400);
    expect(((await badQ.json()) as { error: string }).error).toBe("HYGIENE_VETO");

    const badSwapGet = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${MONERO_POOL}?force_replay=1`),
      env
    );
    expect(((await badSwapGet.json()) as { disabled: boolean }).disabled).toBe(true);

    const badSwapPost = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${MONERO_POOL}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(badSwapPost.status).toBe(400);
    expect(((await badSwapPost.json()) as { error: string }).error).toBe("HYGIENE_VETO");

    // Paused Token-2022 mint decoded live from RPC -> PAUSED_MINT_HALT -> HTTP 400 fail-closed!
    const pausedPoolBuf = new Uint8Array(1544);
    pausedPoolBuf.set(hexToBytes(DISC_RAYDIUM_POOL_STATE), 0);
    pausedPoolBuf.set(base58Decode("DrdecJVzkaRsf1TQu1g7iFncaokikVTHqpzPjenjRySY"), 9);
    pausedPoolBuf.set(base58Decode(SPYX_MINT), 73);
    pausedPoolBuf.set(base58Decode(USDC_MINT), 105);
    pausedPoolBuf.set(base58Decode(WSOL_MINT), 137);
    pausedPoolBuf.set(base58Decode(USDC_MINT), 169);
    pausedPoolBuf[233] = 8;
    pausedPoolBuf[234] = 6;

    const pausedMintBuf = new Uint8Array(166 + 4 + 33);
    pausedMintBuf[44] = 8;
    pausedMintBuf[45] = 1;
    pausedMintBuf[165] = 1;
    const pmdv = new DataView(pausedMintBuf.buffer);
    pmdv.setUint16(166, 26, true); // TLV 26 PausableConfig
    pmdv.setUint16(168, 33, true);
    pausedMintBuf[170 + 32] = 1; // paused = 1!

    const pausedFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if ((init?.method ?? "GET").toUpperCase() === "POST" && String(init?.body).includes("getMultipleAccounts")) {
        const b = JSON.parse(String(init?.body)) as { params: [string[], unknown] };
        if (b.params[0].length === 1) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              context: { slot: 1 },
              value: [{ owner: RAYDIUM_CLMM_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(pausedPoolBuf), "base64"] }]
            }
          });
        }
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 1 },
            value: [
              null,
              { owner: TOKEN_2022_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(pausedMintBuf), "base64"] },
              null,
              null,
              null
            ]
          }
        });
      }
      return mockFetch(input, init);
    };

    const pausedWorker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: pausedFetch });
    const pausedQuote = await pausedWorker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${SPYX_10BPS_POOL}&inputMint=${USDC_MINT}&outputMint=${SPYX_MINT}&amount=1000000`
      ),
      env
    );
    expect(pausedQuote.status).toBe(400);
    const pqJson = (await pausedQuote.json()) as { hygiene_status: string };
    expect(pqJson.hygiene_status).toBe("PAUSED_MINT_HALT");
  });

  it("supports loadExternalSnapshot hook and updates SHA-256 deterministically", async () => {
    const before = await getSnapshotSha256();
    const res = loadExternalSnapshot(
      {
        captured_at_utc: "2026-12-05T16:00:00Z",
        spot_prices: { solana: 55.12 }
      },
      "test_fixture.json"
    );
    expect(res.loaded).toBe(true);
    expect(res.captured_at_utc).toBe("2026-12-05T16:00:00Z");
    const after = await getSnapshotSha256();
    expect(after).not.toBe(before);
    expect(after).toMatch(/^[a-f0-9]{64}$/);
  });

  it("hydrates full SNAPSHOT_REPLAY datasets (9 pools, 7x168h, 5x180d, 3x50 trades, 25 xStocks, 7 bStocks, 100 deriv total, zero raw b64)", async () => {
    // Verify embedded seed contains zero raw base64 RPC blobs
    const serialized = JSON.stringify(SEED_SNAPSHOT_BUNDLE);
    expect(serialized).not.toContain('"live_rpc_raw_b64"');
    expect(serialized).not.toContain('"b64"');

    // Simulate cold-cache upstream HTTP 429 fallback across every endpoint
    const rateLimitedFetch: typeof fetch = async () => new Response("rate limited", { status: 429 });
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: rateLimitedFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // 1. Health reports pinned golden snapshot SHA-256 & slot
    const hRes = await worker.fetch(new Request("https://x.workers.dev/api/v1/health"), env);
    expect(hRes.status).toBe(200);
    const hJson = (await hRes.json()) as {
      ok: boolean;
      snapshot_sha256: string;
      captured_at_utc: string;
      solana_slot: number;
    };
    expect(hJson.ok).toBe(true);
    expect(hJson.snapshot_sha256).toBe("956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4");
    expect(hJson.captured_at_utc).toBe("2026-12-05T15:53:01Z");
    expect(hJson.solana_slot).toBe(477834446);

    // 2. Overview returns all 9 flagship pools + full provenance
    const ovRes = await worker.fetch(new Request("https://x.workers.dev/api/v1/overview"), env);
    expect(ovRes.status).toBe(200);
    const ovJson = (await ovRes.json()) as {
      provenance: { mode: string; cache_status: string; snapshot_sha256: string };
      flagship_pools: Array<{ address: string; net_lp_fee_bps: number | null; hygiene_status: string }>;
      rwa_markets: unknown[];
      derivatives_summary: { total_rows: number; rwa_rows: number };
      snapshot_meta: { solana_slot: number; sha256: string };
    };
    expect(ovJson.provenance.mode).toBe("SNAPSHOT_REPLAY");
    expect(ovJson.provenance.cache_status).toBe("REPLAY");
    expect(ovJson.provenance.snapshot_sha256).toBe(SEED_SNAPSHOT_SHA256);
    expect(ovJson.flagship_pools).toHaveLength(9);
    expect(ovJson.rwa_markets).toHaveLength(40); // 25 xstocks + 7 bstocks + 8 other
    expect(ovJson.derivatives_summary.total_rows).toBe(100);
    expect(ovJson.derivatives_summary.rwa_rows).toBe(5);
    expect(ovJson.snapshot_meta.solana_slot).toBe(477834446);

    // 3. Meteora DLMM pool exact 9.324522 net_lp_fee_bps & Token-2022 TLV on SPYx
    const metRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${METEORA_SOL_USDC_POOL}?force_replay=1`),
      env
    );
    expect(metRes.status).toBe(200);
    const metJson = (await metRes.json()) as {
      pool: { net_lp_fee_bps: number; fee_bps_gross: number; rpc_state: { net_lp_fee_bps_exact: string } };
    };
    expect(metJson.pool.net_lp_fee_bps).toBe(9.324522);
    expect(metJson.pool.rpc_state.net_lp_fee_bps_exact).toBe("9.324522");
    expect(metJson.pool.fee_bps_gross).toBe(10.36058);

    const spyxRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}?force_replay=1`),
      env
    );
    const spyxJson = (await spyxRes.json()) as {
      pool: {
        rpc_state: {
          token2022_mint0: {
            tlv_offset: number;
            scaled_ui_amount: { active_multiplier: number };
            pausable: { paused: boolean };
          };
        };
      };
    };
    expect(spyxJson.pool.rpc_state.token2022_mint0.tlv_offset).toBe(166);
    expect(spyxJson.pool.rpc_state.token2022_mint0.scaled_ui_amount.active_multiplier).toBe(1.007474126658766);
    expect(spyxJson.pool.rpc_state.token2022_mint0.pausable.paused).toBe(false);

    // 4. All 7x168 hourly candles + ?timeframe=hour alias
    const hourPools = Object.keys(SEED_SNAPSHOT_BUNDLE.ohlcv_hour);
    expect(hourPools).toHaveLength(7);
    for (const addr of hourPools) {
      const r = await worker.fetch(
        new Request(`https://x.workers.dev/api/v1/pool/${addr}/ohlcv?tf=hour`),
        env
      );
      expect(r.status).toBe(200);
      const j = (await r.json()) as { candles: unknown[]; provenance: { mode: string } };
      expect(j.provenance.mode).toBe("SNAPSHOT_REPLAY");
      expect(j.candles).toHaveLength(168);
    }
    const aliasRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}/ohlcv?timeframe=day&force_replay=1`),
      env
    );
    expect(((await aliasRes.json()) as { candles: unknown[] }).candles).toHaveLength(180);

    // 5. All 5x180 daily candles
    const dayPools = Object.keys(SEED_SNAPSHOT_BUNDLE.ohlcv_day);
    expect(dayPools).toHaveLength(5);
    for (const addr of dayPools) {
      const r = await worker.fetch(
        new Request(`https://x.workers.dev/api/v1/pool/${addr}/ohlcv?tf=day`),
        env
      );
      expect(r.status).toBe(200);
      expect(((await r.json()) as { candles: unknown[] }).candles).toHaveLength(180);
    }

    // 6. All 3x50 recent trades
    const tradePools = Object.keys(SEED_SNAPSHOT_BUNDLE.trades);
    expect(tradePools).toHaveLength(3);
    for (const addr of tradePools) {
      const r = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${addr}/trades`), env);
      expect(r.status).toBe(200);
      expect(((await r.json()) as { trades: unknown[] }).trades).toHaveLength(50);
    }

    // 7. RWA markets: strictly 25 Solana xStocks separated from 7 EVM bStocks & 8 other refs
    const rwaRes = await worker.fetch(new Request("https://x.workers.dev/api/v1/rwa/markets"), env);
    expect(rwaRes.status).toBe(200);
    const rwaJson = (await rwaRes.json()) as {
      xstocks: Array<{ asset_class: string }>;
      bstocks_evm_refs: Array<{ asset_class: string; in_solana_allowlist: boolean }>;
      other_tokenized_stock_refs: Array<{ asset_class: string; in_solana_allowlist: boolean }>;
    };
    expect(rwaJson.xstocks).toHaveLength(25);
    expect(rwaJson.xstocks.every((r) => r.asset_class === "solana_xstock")).toBe(true);
    expect(rwaJson.bstocks_evm_refs).toHaveLength(7);
    expect(
      rwaJson.bstocks_evm_refs.every((r) => r.asset_class === "evm_bstock_ref" && !r.in_solana_allowlist)
    ).toBe(true);
    expect(rwaJson.other_tokenized_stock_refs).toHaveLength(8);
    expect(rwaJson.other_tokenized_stock_refs.every((r) => !r.in_solana_allowlist)).toBe(true);

    // 8. Derivatives: 100 total_row_count captured, 59 stored unique rows (zero fabricated), 15 exchanges, 5 RWA
    const dRes = await worker.fetch(new Request("https://x.workers.dev/api/v1/derivatives"), env);
    expect(dRes.status).toBe(200);
    const dJson = (await dRes.json()) as {
      total_row_count: number;
      rwa_row_count: number;
      rows: unknown[];
      exchanges: unknown[];
    };
    expect(dJson.total_row_count).toBe(100);
    expect(dJson.rwa_row_count).toBe(5);
    expect(dJson.rows).toHaveLength(59);
    expect(dJson.exchanges).toHaveLength(15);

    const dRwaRes = await worker.fetch(
      new Request("https://x.workers.dev/api/v1/derivatives?asset=RWA&force_replay=1"),
      env
    );
    expect(((await dRwaRes.json()) as { rows: unknown[] }).rows).toHaveLength(5);

    // 9. Compare SPYx replay returns both pools + 168 hourly candles each
    const cmpRes = await worker.fetch(
      new Request("https://x.workers.dev/api/v1/compare/spyx?force_replay=1"),
      env
    );
    const cmpJson = (await cmpRes.json()) as {
      ohlcv_10bps: { candles: unknown[] };
      ohlcv_1bps: { candles: unknown[] };
    };
    expect(cmpJson.ohlcv_10bps.candles).toHaveLength(168);
    expect(cmpJson.ohlcv_1bps.candles).toHaveLength(168);

    // 10. All 8 decoded RPC mints retained
    expect(Object.keys(SEED_SNAPSHOT_BUNDLE.rpc_mints ?? {})).toHaveLength(8);
  });

  it("maps live CoinGecko /derivatives display market names to exchange_id when exchange_id is omitted", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/derivatives/exchanges")) {
        return Response.json([]);
      }
      return Response.json([
        { market: "Binance (Futures)", symbol: "SOLUSDT", index_id: "SOL", price: "54.83", funding_rate: 0.008875 },
        { market: "Gate (Futures)", symbol: "SOL_USDT", index_id: "SOL", price: "54.86", funding_rate: -0.02225 },
        { market: "Toobit Futures", symbol: "SOL-SWAP-USDT", index_id: "SOL", price: "54.80", funding_rate: -0.0001 }
      ]);
    };
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const res = await worker.fetch(
      new Request("https://x.workers.dev/api/v1/derivatives?asset=SOL"),
      { DISABLE_UPSTREAM_PACING: "1" }
    );
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      rows: Array<{ market: string; exchange_id: string; cadence_mapped: boolean; funding_interval_hours: number | null }>;
    };
    expect(j.rows[0]!.exchange_id).toBe("binance_futures");
    expect(j.rows[0]!.cadence_mapped).toBe(true);
    expect(j.rows[0]!.funding_interval_hours).toBe(8);
    expect(j.rows[1]!.exchange_id).toBe("gate");
    expect(j.rows[1]!.cadence_mapped).toBe(true);
    expect(j.rows[2]!.cadence_mapped).toBe(false);
  });

  it("prevents false Q1 WARN on asymmetric Orca SOL/USDC when CoinGecko /simple/price returns HTTP 429", async () => {
    const { mockFetch } = createUpstreamMock();
    const fs = await import("node:fs");
    const path = await import("node:path");
    const fixture = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "..", "fixtures", "mainnet_golden_snapshot.json"), "utf8")
    ) as { live_rpc_raw_b64: Record<string, { owner: string; b64: string }> };

    const degradedSpotFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/simple/price")) {
        return new Response("rate limited", { status: 429 });
      }
      if ((init?.method ?? "GET").toUpperCase() === "POST" && String(init?.body).includes("getMultipleAccounts")) {
        const body = JSON.parse(String(init?.body)) as { params: [string[], unknown] };
        const value = body.params[0].map((addr) => {
          const item = fixture.live_rpc_raw_b64[addr];
          return item
            ? { owner: item.owner, lamports: 1, executable: false, data: [item.b64, "base64"] }
            : null;
        });
        return Response.json({ jsonrpc: "2.0", id: 1, result: { context: { slot: 477847600 }, value } });
      }
      return mockFetch(input, init);
    };

    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: degradedSpotFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // Orca SOL/USDC remains VERIFIED with both_ref_priced=true despite 429 on /simple/price
    const orcaRes = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), env);
    expect(orcaRes.status).toBe(200);
    const orcaJson = (await orcaRes.json()) as {
      pool: { hygiene: { status: string; both_ref_priced: boolean }; hygiene_flags: string[]; net_lp_fee_bps: number };
      provenance: { warnings: string[] };
    };
    expect(orcaJson.pool.hygiene.both_ref_priced).toBe(true);
    expect(orcaJson.pool.hygiene.status).toBe("VERIFIED");
    expect(orcaJson.pool.hygiene_flags).toHaveLength(0);
    expect(orcaJson.pool.net_lp_fee_bps).toBe(3.48);
    expect(orcaJson.provenance.warnings.some((w) => w.includes("snapshot reference spots"))).toBe(true);

    // MONERO/SOL STILL classifies QUARANTINED under the exact same degraded /simple/price condition
    const monRes = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${MONERO_POOL}`), env);
    expect(monRes.status).toBe(200);
    const monJson = (await monRes.json()) as { pool: { hygiene: { status: string } } };
    expect(monJson.pool.hygiene.status).toBe("QUARANTINED");
  });
});

describe("Stage 3E Pass 2 adversarial security, wire, RWA & router regressions", () => {
  const UNKNOWN_VALID_POOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

  it("P0-01a: rejects POST /api/actions/guard-swap/<ORCA_VERIFIED> with mismatched quarantined outputMint -> 400 MINT_MISMATCH", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: withCompleteOrcaRpc(mockFetch) });
    const res = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?inputMint=${WSOL_MINT}&outputMint=${MONERO_FAKE_MINT}&amount=1`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: VALID_PAYER })
        }
      ),
      { DISABLE_UPSTREAM_PACING: "1" }
    );
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toBe("MINT_MISMATCH");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("P0-01b: rejects GET /api/v1/jupiter/quote without pool parameter -> 400 INVALID_POOL_ADDRESS", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const res = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=1000000`
      ),
      { DISABLE_UPSTREAM_PACING: "1" }
    );
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toBe("INVALID_POOL_ADDRESS");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("P0-01c: fails closed with HTTP 404 POOL_NOT_FOUND when GET /api/v1/jupiter/quote receives unknown valid Base58 pool", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const res = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${UNKNOWN_VALID_POOL}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=1000000`
      ),
      { DISABLE_UPSTREAM_PACING: "1" }
    );
    expect(res.status).toBe(404);
    const j = (await res.json()) as { error: string };
    expect(j.error).toBe("POOL_NOT_FOUND");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("P0-01d: rejects GET /api/v1/jupiter/quote when mint pair does not match target pool -> 400 MINT_MISMATCH", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: withCompleteOrcaRpc(mockFetch) });
    const res = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${WSOL_MINT}&outputMint=${SPYX_MINT}&amount=1000000`
      ),
      { DISABLE_UPSTREAM_PACING: "1" }
    );
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toBe("MINT_MISMATCH");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("P0-01e: rejects amount = u64::MAX + 1 (18446744073709551616) -> 400 INVALID_AMOUNT on both jupiter/quote and guard-swap", async () => {
    expect(validatePositiveIntegerString("18446744073709551615")).toBe(true);
    expect(validatePositiveIntegerString("18446744073709551616")).toBe(false);
    expect(validatePositiveIntegerString("0")).toBe(false);

    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: withCompleteOrcaRpc(mockFetch) });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const qRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=18446744073709551616`
      ),
      env
    );
    expect(qRes.status).toBe(400);
    expect(((await qRes.json()) as { error: string }).error).toBe("INVALID_AMOUNT");

    const gsRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&rawAmount=18446744073709551616`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: VALID_PAYER })
        }
      ),
      env
    );
    expect(gsRes.status).toBe(400);
    expect(((await gsRes.json()) as { error: string }).error).toBe("INVALID_AMOUNT");
  });

  it("P0-02 & P0-01f: redacts keyed Solana RPC URL & upstream query strings, and never writes degraded rpc_state=null to CACHE_KV", async () => {
    const { mockFetch } = createUpstreamMock();
    const rpc503Fetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://rpc.example.com/")) {
        return new Response("service unavailable", { status: 503 });
      }
      return mockFetch(input, init);
    };

    const kvWrites: string[] = [];
    const mockKv = {
      async get() {
        return null;
      },
      async put(key: string) {
        kvWrites.push(key);
      }
    };

    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: rpc503Fetch });
    const res = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), {
      CACHE_KV: mockKv as unknown as Env["CACHE_KV"],
      SOLANA_MAINNET_RPC_URL: "https://rpc.example.com/?api-key=DEMO_SECRET_999",
      DISABLE_UPSTREAM_PACING: "1"
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      pool: { rpc_state: unknown };
      provenance: { warnings: string[] };
    };
    expect(body.pool.rpc_state).toBeNull();
    const joinedWarnings = body.provenance.warnings.join(" | ");
    expect(joinedWarnings).toContain("rpc.example.com");
    expect(joinedWarnings).not.toContain("DEMO_SECRET_999");
    expect(joinedWarnings).not.toContain("api-key");
    // Degraded pool detail (rpc_state === null) must NOT be persisted to CACHE_KV!
    expect(kvWrites.some((k) => k.includes(`pool:detail:${ORCA_SOL_USDC}`))).toBe(false);

    // Network-level throw carrying the full keyed URL is also redacted
    const rpcThrowFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://rpc.example.com/")) {
        throw new Error(`connect ECONNREFUSED ${url}`);
      }
      return mockFetch(input, init);
    };
    const w2 = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: rpcThrowFetch });
    const r2 = await w2.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), {
      SOLANA_MAINNET_RPC_URL: "https://rpc.example.com/secret-token-path?api-key=DEMO_SECRET_999",
      DISABLE_UPSTREAM_PACING: "1"
    });
    const j2 = (await r2.json()) as { provenance: { warnings: string[] } };
    const w2Str = j2.provenance.warnings.join(" | ");
    expect(w2Str).toContain("rpc.example.com");
    expect(w2Str).not.toContain("DEMO_SECRET_999");
    expect(w2Str).not.toContain("secret-token-path");

    // UpstreamHttpError strips query params & credentials (host + pathname only)
    const upErr = new UpstreamHttpError(403, "https://user:pass@api.coingecko.com/api/v3/simple/price?x_cg_demo_api_key=LEAK123");
    expect(upErr.url).toBe("api.coingecko.com/api/v3/simple/price");
    expect(upErr.message).not.toContain("LEAK123");
    expect(upErr.message).not.toContain("user:pass");
  });

  it("P0-04: rejects account=MemoSq4... with 400 INVALID_ACCOUNT and enforces wire/canonicalJson/chunked-413 hardening", async () => {
    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const res = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: SPL_MEMO_V2_PROGRAM_ID })
      }),
      env
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("INVALID_ACCOUNT");

    expect(() =>
      buildUnsignedMemoTransaction({
        feePayerBase58: SPL_MEMO_V2_PROGRAM_ID,
        recentBlockhashBase58: VALID_BLOCKHASH,
        memoText: "test"
      })
    ).toThrow(/Memo v2/i);
    expect(() =>
      buildUnsignedMemoTransaction({
        feePayerBase58: VALID_PAYER,
        recentBlockhashBase58: VALID_BLOCKHASH,
        memoText: "a".repeat(567)
      })
    ).toThrow(/566/);

    // Non-canonical overlong shortvec & overflow rejection
    expect(() => decodeCompactU16(new Uint8Array([0x80, 0x00]), 0)).toThrow(/overlong/i);
    expect(() => decodeCompactU16(new Uint8Array([0x80, 0x80, 0x00]), 0)).toThrow(/overlong/i);
    expect(() => decodeCompactU16(new Uint8Array([0xff, 0xff, 0x04]), 0)).toThrow(/overflow/i);
    expect(decodeCompactU16(new Uint8Array([0xff, 0xff, 0x03]), 0).value).toBe(0xffff);

    // Hardened canonicalJson: array undefined -> null, -0 -> 0, NaN/Infinity throw RangeError
    expect(canonicalJson([1, undefined, -0])).toBe("[1,null,0]");
    expect(() => canonicalJson({ x: Number.NaN })).toThrow(RangeError);
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow(RangeError);

    // Chunked streaming POST without Content-Length cancels above 16KB -> HTTP 413
    let chunksSent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksSent++;
        if (chunksSent > 10) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(4096).fill(0x78));
      }
    });
    const chunkedReq = new Request(
      `https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: stream,
        // @ts-expect-error Node fetch duplex option for ReadableStream body
        duplex: "half"
      }
    );
    const chunkedRes = await worker.fetch(chunkedReq, env);
    expect(chunkedRes.status).toBe(413);
    expect(chunksSent).toBeLessThanOrEqual(6);
  });

  it("P0-11: supports optional receipt_sha256 on POST /api/actions/attest/:pool with view_receipt vs pool_state scope and rejects malformed hashes", async () => {
    const { mockFetch } = createUpstreamMock();
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const customHashUpper = "A1B2C3D4E5F60718293A4B5C6D7E8F90123456789ABCDEF0FEDCBA9876543210";
    const customHash = customHashUpper.toLowerCase();

    const viewRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER, receipt_sha256: customHashUpper })
      }),
      env
    );
    expect(viewRes.status).toBe(200);
    const vj = (await viewRes.json()) as {
      transaction: string;
      memo: string;
      memo_bytes: number;
      receipt_sha256: string;
      server_pool_receipt_sha256: string;
      attestation_scope: string;
    };
    expect(vj.attestation_scope).toBe("view_receipt");
    expect(vj.receipt_sha256).toBe(customHash);
    expect(vj.server_pool_receipt_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(vj.server_pool_receipt_sha256).not.toBe(customHash);
    expect(vj.memo).toBe(`TICKPROOF:v1:${customHash}:6truu3rZ`);
    expect(vj.memo_bytes).toBe(86);
    expect(decodeUnsignedLegacyTransaction(vj.transaction).instructions[0]!.dataUtf8).toBe(vj.memo);

    // Default external Blink caller ({ account } only) -> attestation_scope = "pool_state"
    const poolRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(poolRes.status).toBe(200);
    const pj = (await poolRes.json()) as {
      receipt_sha256: string;
      server_pool_receipt_sha256: string;
      attestation_scope: string;
    };
    expect(pj.attestation_scope).toBe("pool_state");
    expect(pj.receipt_sha256).toBe(pj.server_pool_receipt_sha256);

    // Malformed receipt_sha256 -> HTTP 400 INVALID_RECEIPT_HASH
    const badRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER, receipt_sha256: "not-a-sha256" })
      }),
      env
    );
    expect(badRes.status).toBe(400);
    expect(((await badRes.json()) as { error: string }).error).toBe("INVALID_RECEIPT_HASH");
  });

  it("P0-06 & P0-07: classifies live /api/v3/derivatives RWA rows when rwa_id is null (rwa_row_count=3) and aligns kraken_futures=1h & paradex=8h", async () => {
    expect(EXCHANGE_FUNDING_INTERVAL_HOURS.kraken_futures).toBe(1);
    expect(EXCHANGE_FUNDING_INTERVAL_HOURS.paradex).toBe(8);

    const rwaNullFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/derivatives/exchanges/kraken_futures")) {
        return Response.json({
          name: "Kraken (Futures)",
          tickers: [
            { symbol: "XAUUSDT", index_id: "XAU", rwa_id: null, last: 2700, funding_rate: 0.001 },
            { symbol: "SOLUSDT", index_id: "SOL", rwa_id: null, last: 54.5, funding_rate: 0.002 }
          ]
        });
      }
      if (url.includes("/derivatives/exchanges")) {
        return Response.json([]);
      }
      return Response.json([
        { market: "Kraken (Futures)", symbol: "XAUUSDT", index_id: "XAU", rwa_id: null, price: "2700", funding_rate: 0.001 },
        { market: "Paradex", symbol: "NVDAUSDT", index_id: "NVDA", rwa_id: null, price: "132.5", funding_rate: 0.002 },
        { market: "Binance (Futures)", symbol: "GOOGLUSDT", index_id: "GOOGL", rwa_id: null, price: "190.1", funding_rate: 0.003 },
        { market: "Toobit Futures", symbol: "SOL-SWAP-USDT", index_id: "SOL", rwa_id: null, price: "54.5", funding_rate: -0.0001 }
      ]);
    };

    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: rwaNullFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const rwaRes = await worker.fetch(new Request("https://x.workers.dev/api/v1/derivatives?asset=RWA"), env);
    expect(rwaRes.status).toBe(200);
    const rj = (await rwaRes.json()) as {
      rwa_row_count: number;
      total_row_count: number;
      rows: Array<{ symbol: string; exchange_id: string; funding_interval_hours: number | null; is_rwa_ref?: boolean }>;
    };
    expect(rj.total_row_count).toBe(4);
    expect(rj.rwa_row_count).toBe(3);
    expect(rj.rows).toHaveLength(3);
    expect(rj.rows.every((r) => r.is_rwa_ref === true)).toBe(true);
    expect(rj.rows.find((r) => r.symbol === "XAUUSDT")?.funding_interval_hours).toBe(1);
    expect(rj.rows.find((r) => r.symbol === "NVDAUSDT")?.funding_interval_hours).toBe(8);

    // ?exchange= branch also counts is_rwa_ref
    const exRes = await worker.fetch(
      new Request("https://x.workers.dev/api/v1/derivatives?exchange=kraken_futures&asset=RWA"),
      env
    );
    expect(exRes.status).toBe(200);
    const ej = (await exRes.json()) as { rwa_row_count: number; rows: Array<{ symbol: string }> };
    expect(ej.rwa_row_count).toBe(1);
    expect(ej.rows).toHaveLength(1);
    expect(ej.rows[0]!.symbol).toBe("XAUUSDT");
  });

  it("P1-08, P1-09 & P2-03: emits Actions v2.2.1 headers on 429, keeps JSON CT on icon 405, rejects trailing-garbage numeric params, anchors replay NYSE session, propagates compare/spyx OHLCV replay, and clamps SVG text", async () => {
    const { mockFetch } = createUpstreamMock();
    const cache = new EdgeCacheManager();
    const worker = createWorkerHandler({ cache, fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1", MAX_IP_RPM: "1" };

    // 1st request consumes budget
    const first = await worker.fetch(new Request("https://x.workers.dev/actions.json"), env);
    expect(first.status).toBe(200);
    // 2nd request on /api/actions/attest/:pool -> HTTP 429 WITH Actions v2.2.1 headers + Retry-After
    const rlAttest = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`),
      env
    );
    expect(rlAttest.status).toBe(429);
    expect(rlAttest.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(rlAttest.headers.get("X-Blockchain-Ids")).toContain("solana:");
    expect(rlAttest.headers.get("Access-Control-Expose-Headers")).toBe("X-Action-Version, X-Blockchain-Ids");
    expect(Number(rlAttest.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // Fresh worker for router validation checks
    const w2 = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const openEnv: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // Icon 405 must keep Content-Type: application/json (not image/svg+xml)
    const icon405 = await w2.fetch(
      new Request(`https://x.workers.dev/api/actions/icon/${SPYX_10BPS_POOL}.svg`, { method: "POST" }),
      openEnv
    );
    expect(icon405.status).toBe(405);
    expect(icon405.headers.get("Content-Type")).toBe("application/json; charset=utf-8");

    // Trailing-garbage limit & slippageBps -> HTTP 400
    const badLim = await w2.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}/ohlcv?tf=hour&limit=10abc&force_replay=1`),
      openEnv
    );
    expect(badLim.status).toBe(400);
    const badSlip = await w2.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=1000000&slippageBps=50abc&force_replay=1`
      ),
      openEnv
    );
    expect(badSlip.status).toBe(400);

    // P1-08: replay nyse_session deterministic from snap.captured_at_utc in BOTH forceReplay & catch fallback
    const expectedReplayNyse = computeNyseSession(new Date(SEED_SNAPSHOT_BUNDLE.captured_at_utc));
    expect(expectedReplayNyse.closure_hours).toBe(65.5);
    expect(expectedReplayNyse.session_closure_hours).toBe(65.5);
    expect(expectedReplayNyse.et_time_label).toBe("Sat 10:53 ET");

    const rwaForced = await w2.fetch(new Request("https://x.workers.dev/api/v1/rwa/markets?force_replay=1"), openEnv);
    const rfJson = (await rwaForced.json()) as { nyse_session: typeof expectedReplayNyse };
    expect(rfJson.nyse_session).toEqual(expectedReplayNyse);

    const failW = createWorkerHandler({
      cache: new EdgeCacheManager(),
      fetcher: async () => new Response("503", { status: 503 })
    });
    const rwaCatch = await failW.fetch(new Request("https://x.workers.dev/api/v1/rwa/markets"), openEnv);
    const rcJson = (await rwaCatch.json()) as { nyse_session: typeof expectedReplayNyse };
    expect(rcJson.nyse_session).toEqual(expectedReplayNyse);

    // DST spring-forward weekend (Fri 2026-03-06 17:00 EST -> Mon 2026-03-09 09:30 EDT = 13:30Z)
    const friDst = computeNyseSession(new Date("2026-03-06T22:00:00Z"));
    expect(friDst.status).toBe("AFTER_HOURS");
    expect(friDst.closure_hours).toBe(65.5);
    expect(friDst.session_closure_hours).toBe(65.5);
    expect(friDst.next_open_utc).toBe("2026-03-09T13:30:00.000Z");

    // Tue 02:00 EST -> same-day 09:30 EST (daysToNextOpen = 0)
    const tueEarly = computeNyseSession(new Date("2026-12-08T07:00:00Z"));
    expect(tueEarly.status).toBe("AFTER_HOURS");
    expect(tueEarly.session_closure_hours).toBe(17.5);
    expect(tueEarly.next_open_utc).toBe("2026-12-08T14:30:00.000Z");

    // /api/v1/compare/spyx propagates SNAPSHOT_REPLAY when OHLCV falls back
    const ohlcvFailFetch: typeof fetch = async (input, init) => {
      if (String(input).includes("/ohlcv/")) return new Response("429", { status: 429 });
      return mockFetch(input, init);
    };
    const cmpW = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: ohlcvFailFetch });
    const cmpRes = await cmpW.fetch(new Request("https://x.workers.dev/api/v1/compare/spyx"), openEnv);
    const cmpJson = (await cmpRes.json()) as { provenance: { mode: string; snapshot_sha256: string | null } };
    expect(cmpJson.provenance.mode).toBe("SNAPSHOT_REPLAY");
    expect(cmpJson.provenance.snapshot_sha256).toBe(SEED_SNAPSHOT_SHA256);

    // P2-03: renderPoolRiskSvg clamps adversarial long symbols to 28 chars in visible <text>
    const basePool = SEED_SNAPSHOT_BUNDLE.pools[ORCA_SOL_USDC]!;
    const longSvg = renderPoolRiskSvg(
      {
        ...basePool,
        dex_name: "D".repeat(80),
        base_token: { ...basePool.base_token, symbol: "A".repeat(80) },
        hygiene_flags: ["Q1_ANCHOR_RESERVE_INFLATION", "Q2_VOL_TVL_ANOMALY"]
      },
      ORCA_SOL_USDC
    );
    expect(longSvg).toContain(`>${"A".repeat(28)}</text>`);
    expect(longSvg).not.toContain("A".repeat(65));
    expect(longSvg).not.toContain("D".repeat(29));
    expect(longSvg).not.toContain("Q2_VOL_TVL_ANOMALY");
  });
});

describe("Fail-closed execution hardening, RPC completeness, symmetric allowlist & snapshot integrity", () => {
  const NVDAX_MINT = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
  const FAKE_COUNTERPARTY_MINT = "FakeToken2022Mint111111111111111111111111111";
  const FAKE_ALPHA_MINT = "FakeAlphaMint1111111111111111111111111111111";
  const FAKE_BRAVO_MINT = "FakeBravoMint1111111111111111111111111111111";
  const CODENAME_PATTERN = /\b(?:BR-\d+|RES-P\d+-\d+|G0\d)\b/;

  it("rejects ?force_replay=1 with HTTP 400 on jupiter/quote and POST guard-swap while preserving read-only and attest replay", async () => {
    const { mockFetch, calls } = createUpstreamMock();
    const worker = createWorkerHandler({
      cache: new EdgeCacheManager(),
      fetcher: withCompleteOrcaRpc(mockFetch)
    });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // GET /api/v1/jupiter/quote?force_replay=1 -> HTTP 400 FORCE_REPLAY_NOT_ALLOWED
    const qRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000&force_replay=1`
      ),
      env
    );
    expect(qRes.status).toBe(400);
    const qBody = (await qRes.json()) as { error: string; message: string };
    expect(qBody.error).toBe("FORCE_REPLAY_NOT_ALLOWED");
    expect(qBody.message).not.toMatch(CODENAME_PATTERN);

    // POST /api/actions/guard-swap/:pool?force_replay=1 -> HTTP 400 with Solana Actions v2.2.1 CORS headers
    const gsPost = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?amount=10&force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(gsPost.status).toBe(400);
    expect(gsPost.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(gsPost.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(gsPost.headers.get("X-Blockchain-Ids")).toBe("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
    expect(gsPost.headers.get("Access-Control-Expose-Headers")).toBe("X-Action-Version, X-Blockchain-Ids");
    const gsBody = (await gsPost.json()) as { error: string; message: string };
    expect(gsBody.error).toBe("FORCE_REPLAY_NOT_ALLOWED");
    expect(gsBody.message).not.toMatch(CODENAME_PATTERN);
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);

    // Read-only routes & POST /api/actions/attest/:pool still support ?force_replay=1
    const readPool = await worker.fetch(
      new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}?force_replay=1`),
      env
    );
    expect(readPool.status).toBe(200);
    expect(((await readPool.json()) as { provenance: { mode: string } }).provenance.mode).toBe("SNAPSHOT_REPLAY");

    const gsGet = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?force_replay=1`),
      env
    );
    expect(gsGet.status).toBe(200);

    const attestPost = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/attest/${SPYX_10BPS_POOL}?force_replay=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(attestPost.status).toBe(200);
  });

  it("enforces secondary MONERO_FAKE_MINT HTTP 400 HYGIENE_VETO parity across jupiter/quote and POST guard-swap", async () => {
    const altMoneroPool = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    const { mockFetch, calls } = createUpstreamMock();
    const synthFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes(`/pools/${altMoneroPool}`)) {
        // Low-TVL pool containing MONERO_FAKE_MINT that would otherwise classify VERIFIED (tradable=true)
        return Response.json({
          data: {
            id: `solana_${altMoneroPool}`,
            type: "pool",
            attributes: {
              address: altMoneroPool,
              name: "MONERO / SOL",
              base_token_price_usd: "1.0",
              reserve_in_usd: "5000",
              volume_usd: { h24: "4000" },
              pool_created_at: "2024-01-01T00:00:00Z",
              transactions: { h24: { buys: 50, sells: 50, buyers: 40, sellers: 40 } }
            },
            relationships: {
              base_token: { data: { id: `solana_${MONERO_FAKE_MINT}` } },
              quote_token: { data: { id: `solana_${WSOL_MINT}` } },
              dex: { data: { id: "raydium-clmm" } }
            }
          },
          included: [
            { id: `solana_${MONERO_FAKE_MINT}`, type: "token", attributes: { address: MONERO_FAKE_MINT, symbol: "MONERO", name: "Fake Monero", decimals: 6, coingecko_coin_id: null } },
            { id: `solana_${WSOL_MINT}`, type: "token", attributes: { address: WSOL_MINT, symbol: "SOL", name: "Wrapped SOL", decimals: 9, coingecko_coin_id: "solana" } }
          ]
        });
      }
      return mockFetch(input, init);
    };

    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: synthFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    // jupiter/quote keeps MONERO_FAKE_MINT veto (HTTP 400 HYGIENE_VETO) ahead of force_replay=1
    const qVeto = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${MONERO_POOL}&inputMint=${WSOL_MINT}&outputMint=${MONERO_FAKE_MINT}&amount=1000000&force_replay=1`
      ),
      env
    );
    expect(qVeto.status).toBe(400);
    const qVetoJson = (await qVeto.json()) as { error: string; hygiene_status: string };
    expect(qVetoJson.error).toBe("HYGIENE_VETO");
    expect(qVetoJson.hygiene_status).toBe("QUARANTINED");

    // POST guard-swap vetoes synthetic tradable pool carrying MONERO_FAKE_MINT with Actions v2.2.1 headers
    const gsVeto = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${altMoneroPool}?amount=1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(gsVeto.status).toBe(400);
    expect(gsVeto.headers.get("X-Action-Version")).toBe("2.2.1");
    const gsVetoJson = (await gsVeto.json()) as { error: string; hygiene_status: string };
    expect(gsVetoJson.error).toBe("HYGIENE_VETO");
    expect(gsVetoJson.hygiene_status).toBe("QUARANTINED");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("fails closed with HTTP 503 HYGIENE_UNAVAILABLE when upstream 429 causes silent SNAPSHOT_REPLAY fallback on execution routes", async () => {
    const jupCalled: string[] = [];
    const rateLimitedFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("jup.ag")) jupCalled.push(url);
      return new Response("Too Many Requests", { status: 429 });
    };
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: rateLimitedFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const qRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${SPYX_10BPS_POOL}&inputMint=${USDC_MINT}&outputMint=${SPYX_MINT}&amount=10000000`
      ),
      env
    );
    expect(qRes.status).toBe(503);
    const qBody = (await qRes.json()) as { error: string; message: string };
    expect(qBody.error).toBe("HYGIENE_UNAVAILABLE");
    expect(qBody.message).not.toMatch(CODENAME_PATTERN);

    const gsRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${SPYX_10BPS_POOL}?amount=10`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(gsRes.status).toBe(503);
    expect(gsRes.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(gsRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const gsBody = (await gsRes.json()) as { error: string; message: string };
    expect(gsBody.error).toBe("HYGIENE_UNAVAILABLE");
    expect(gsBody.message).not.toMatch(CODENAME_PATTERN);

    // Known QUARANTINED MONERO/SOL under upstream 429 still returns explicit HTTP 400 HYGIENE_VETO
    const monGs = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${MONERO_POOL}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(monGs.status).toBe(400);
    expect(((await monGs.json()) as { error: string }).error).toBe("HYGIENE_VETO");
    expect(jupCalled).toHaveLength(0);
  });

  it("fails closed with HTTP 503 HYGIENE_UNAVAILABLE when live rpc_state is null on execution routes", async () => {
    const { mockFetch, calls } = createUpstreamMock(); // default RPC mock returns [null] -> rpc_state=null
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: mockFetch });
    const env: Env = { DISABLE_UPSTREAM_PACING: "1" };

    const qRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000`
      ),
      env
    );
    expect(qRes.status).toBe(503);
    expect(((await qRes.json()) as { error: string }).error).toBe("HYGIENE_UNAVAILABLE");

    const gsRes = await worker.fetch(
      new Request(`https://x.workers.dev/api/actions/guard-swap/${ORCA_SOL_USDC}?amount=10`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: VALID_PAYER })
      }),
      env
    );
    expect(gsRes.status).toBe(503);
    expect(gsRes.headers.get("X-Action-Version")).toBe("2.2.1");
    expect(((await gsRes.json()) as { error: string }).error).toBe("HYGIENE_UNAVAILABLE");
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);
  });

  it("blocks execution (HTTP 503) and skips CACHE_KV persistence on partial-null 2nd-batch RPC reads, while persisting complete reads", async () => {
    const orcaBuf = buildOrcaPoolBuf();
    const wsolMint = buildSplMintBuf(9, 0n);
    const usdcMint = buildSplMintBuf(6, 8_058_129_390_497_373n);
    const usdcVault = buildSplVaultBuf(1_045_594_055_764n);

    const { mockFetch, calls } = createUpstreamMock();
    const partialOrcaFetch: typeof fetch = async (input, init) => {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if ((init?.method ?? "GET").toUpperCase() === "POST" && bodyStr.includes("getMultipleAccounts")) {
        const parsed = JSON.parse(bodyStr) as { params: [string[], unknown] };
        if (parsed.params[0].length === 1) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              context: { slot: 10 },
              value: [{ owner: ORCA_WHIRLPOOL_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(orcaBuf), "base64"] }]
            }
          });
        }
        // Missing vault0 (partial-null 2nd batch)
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 10 },
            value: [
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(wsolMint), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(usdcMint), "base64"] },
              null,
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(usdcVault), "base64"] }
            ]
          }
        });
      }
      return mockFetch(input, init);
    };

    const kvWritesPartial: string[] = [];
    const partialKv = {
      async get() {
        return null;
      },
      async put(key: string) {
        kvWritesPartial.push(key);
      }
    };
    const partialWorker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: partialOrcaFetch });
    const partialEnv: Env = { CACHE_KV: partialKv as unknown as Env["CACHE_KV"], DISABLE_UPSTREAM_PACING: "1" };

    // Read-only pool detail returns 200 (non-quarantined) but MUST NOT persist partial-null RPC to CACHE_KV
    const detailRes = await partialWorker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), partialEnv);
    expect(detailRes.status).toBe(200);
    expect(kvWritesPartial.some((k) => k.includes(`pool:detail:${ORCA_SOL_USDC}`))).toBe(false);

    // Live execution gates reject partial-null RPC with HTTP 503
    const qPartial = await partialWorker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000`
      ),
      partialEnv
    );
    expect(qPartial.status).toBe(503);
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);

    // Complete 2nd-batch RPC DOES persist pool:detail to CACHE_KV
    const kvWritesFull: string[] = [];
    const fullKv = {
      async get() {
        return null;
      },
      async put(key: string) {
        kvWritesFull.push(key);
      }
    };
    const fullWorker = createWorkerHandler({
      cache: new EdgeCacheManager(),
      fetcher: withCompleteOrcaRpc(createUpstreamMock().mockFetch)
    });
    const fullRes = await fullWorker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${ORCA_SOL_USDC}`), {
      CACHE_KV: fullKv as unknown as Env["CACHE_KV"],
      DISABLE_UPSTREAM_PACING: "1"
    });
    expect(fullRes.status).toBe(200);
    expect(kvWritesFull.some((k) => k.includes(`pool:detail:${ORCA_SOL_USDC}`))).toBe(true);
  });

  it("Raydium CLMM null cfgAcct never emits zero fees, fails isRpcStateComplete, skips KV persistence, and blocks execution with 503", async () => {
    const rayPoolBuf = buildRaydiumPoolBuf();
    const m0Buf = buildSplMintBuf(8, 9_523_027_090_341n);
    const m1Buf = buildSplMintBuf(6, 8_058_129_390_497_373n);
    const v0Buf = buildSplVaultBuf(130_951_464_503n);
    const v1Buf = buildSplVaultBuf(985_611_830_944n);

    const { mockFetch, calls } = createUpstreamMock();
    const nullCfgFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if (url.includes(`/pools/${SPYX_10BPS_POOL}`)) {
        return Response.json({
          data: {
            id: `solana_${SPYX_10BPS_POOL}`,
            type: "pool",
            attributes: {
              address: SPYX_10BPS_POOL,
              name: "SPYx / USDC",
              base_token_price_usd: "731.804",
              reserve_in_usd: "1942410",
              volume_usd: { h24: "535500" },
              pool_fee_percentage: "0.10",
              pool_created_at: "2026-06-30T14:00:00Z"
            },
            relationships: {
              base_token: { data: { id: `solana_${SPYX_MINT}` } },
              quote_token: { data: { id: `solana_${USDC_MINT}` } },
              dex: { data: { id: "raydium-clmm" } }
            }
          },
          included: [
            { id: `solana_${SPYX_MINT}`, type: "token", attributes: { address: SPYX_MINT, symbol: "SPYx", name: "SP500 xStock", decimals: 8, coingecko_coin_id: "sp500-xstock" } },
            { id: `solana_${USDC_MINT}`, type: "token", attributes: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", decimals: 6, coingecko_coin_id: "usd-coin" } }
          ]
        });
      }
      if ((init?.method ?? "GET").toUpperCase() === "POST" && bodyStr.includes("getMultipleAccounts")) {
        const parsed = JSON.parse(bodyStr) as { params: [string[], unknown] };
        if (parsed.params[0].length === 1) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              context: { slot: 20 },
              value: [{ owner: RAYDIUM_CLMM_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(rayPoolBuf), "base64"] }]
            }
          });
        }
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 20 },
            value: [
              null, // cfgAcct missing!
              { owner: TOKEN_2022_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(m0Buf), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(m1Buf), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(v0Buf), "base64"] },
              { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(v1Buf), "base64"] }
            ]
          }
        });
      }
      return mockFetch(input, init);
    };

    const directRpc = await fetchPoolRpcState(SPYX_10BPS_POOL, ["https://rpc.example.com"], 1_796_485_981, nullCfgFetch);
    expect(directRpc).not.toBeNull();
    expect(directRpc!.trade_fee_ppm).toBeNull();
    expect(directRpc!.protocol_fee_ppm).toBeNull();
    expect(directRpc!.fund_fee_ppm).toBeNull();
    expect(directRpc!.net_lp_fee_bps).toBeNull();
    expect(directRpc!.net_lp_fee_bps_exact).toBeNull();
    expect(directRpc!.fee_config_complete).toBe(false);
    expect(isRpcStateComplete(directRpc)).toBe(false);

    const kvWrites: string[] = [];
    const mockKv = {
      async get() {
        return null;
      },
      async put(key: string) {
        kvWrites.push(key);
      }
    };
    const worker = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: nullCfgFetch });
    const env: Env = { CACHE_KV: mockKv as unknown as Env["CACHE_KV"], DISABLE_UPSTREAM_PACING: "1" };

    const poolRes = await worker.fetch(new Request(`https://x.workers.dev/api/v1/pool/${SPYX_10BPS_POOL}`), env);
    const poolJson = (await poolRes.json()) as { pool: { fee_bps_gross: number | null; net_lp_fee_bps: number | null } };
    expect(poolJson.pool.net_lp_fee_bps).toBeNull(); // never 0
    expect(poolJson.pool.fee_bps_gross).toBe(10); // 0.10% * 100 bps fallback, never 0
    expect(kvWrites.some((k) => k.includes(`pool:detail:${SPYX_10BPS_POOL}`))).toBe(false);

    const quoteRes = await worker.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${SPYX_10BPS_POOL}&inputMint=${USDC_MINT}&outputMint=${SPYX_MINT}&amount=10000000`
      ),
      env
    );
    expect(quoteRes.status).toBe(503);
    expect(calls.some((c) => c.url.includes("jup.ag"))).toBe(false);

    // Contrast: when AmmConfig IS returned, fee fields decode cleanly and isRpcStateComplete === true
    const cfgBuf = buildRaydiumAmmConfigBuf(1000, 120_000, 40_000);
    const validCfgFetch: typeof fetch = async (input, init) => {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if ((init?.method ?? "GET").toUpperCase() === "POST" && bodyStr.includes("getMultipleAccounts")) {
        const parsed = JSON.parse(bodyStr) as { params: [string[], unknown] };
        if (parsed.params[0].length === 5) {
          return Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: {
              context: { slot: 21 },
              value: [
                { owner: RAYDIUM_CLMM_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(cfgBuf), "base64"] },
                { owner: TOKEN_2022_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(m0Buf), "base64"] },
                { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(m1Buf), "base64"] },
                { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(v0Buf), "base64"] },
                { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(v1Buf), "base64"] }
              ]
            }
          });
        }
      }
      return nullCfgFetch(input, init);
    };
    const fullRay = await fetchPoolRpcState(SPYX_10BPS_POOL, ["https://rpc.example.com"], 1_796_485_981, validCfgFetch);
    expect(fullRay?.net_lp_fee_bps).toBe(8.4);
    expect(fullRay?.fee_config_complete).toBe(true);
    expect(isRpcStateComplete(fullRay)).toBe(true);
  });

  it("isRpcStateComplete validates all 3 DEX protocols and all 9 embedded golden snapshot pools", () => {
    expect(isRpcStateComplete(null)).toBe(false);
    expect(isRpcStateComplete(undefined)).toBe(false);

    for (const pool of Object.values(SEED_SNAPSHOT_BUNDLE.pools)) {
      expect(isRpcStateComplete(pool.rpc_state)).toBe(true);
    }

    const ray = SEED_SNAPSHOT_BUNDLE.pools[SPYX_10BPS_POOL]!.rpc_state!;
    expect(isRpcStateComplete({ ...ray, amm_config: null })).toBe(false);
    expect(isRpcStateComplete({ ...ray, trade_fee_ppm: null })).toBe(false);
    expect(isRpcStateComplete({ ...ray, fee_config_complete: false })).toBe(false);
    expect(isRpcStateComplete({ ...ray, vault1_raw: null })).toBe(false);
    expect(isRpcStateComplete({ ...ray, token2022_mint0: null })).toBe(false);
    expect(isRpcStateComplete({ ...ray, protocol: "unknown" })).toBe(false);

    const met = SEED_SNAPSHOT_BUNDLE.pools[METEORA_SOL_USDC_POOL]!.rpc_state!;
    expect(isRpcStateComplete({ ...met, meteora_dlmm: null })).toBe(false);
  });

  it("narrows xStock exemption to symmetric trusted pairs (xStock + anchor/xStock) and evaluates Q8 per non-allowlisted mint", () => {
    const spyxMintInfo = {
      mint: SPYX_MINT,
      owner_program: TOKEN_2022_PROGRAM_ID,
      is_token_2022: true,
      byte_length: 676,
      mint_authority: VALID_PAYER,
      freeze_authority: null,
      supply_raw: "9523027090341",
      decimals: 8,
      is_initialized: true,
      account_type_at_165: 1,
      tlv_offset: 166,
      all_tlv_types: [12, 25, 26],
      transfer_fee_config: null,
      permanent_delegate: { tlv_type: 12 as const, byte_length: 32, delegate: VALID_PAYER },
      transfer_hook: null,
      scaled_ui_amount: null,
      pausable: { tlv_type: 26 as const, byte_length: 33 as const, authority: VALID_PAYER, paused: false }
    };
    const maliciousCounterparty = {
      mint: FAKE_COUNTERPARTY_MINT,
      owner_program: TOKEN_2022_PROGRAM_ID,
      is_token_2022: true,
      byte_length: 350,
      mint_authority: null,
      freeze_authority: null,
      supply_raw: "1000000000000",
      decimals: 6,
      is_initialized: true,
      account_type_at_165: 1,
      tlv_offset: 166,
      all_tlv_types: [1],
      transfer_fee_config: {
        tlv_type: 1 as const,
        byte_length: 108,
        transfer_fee_config_authority: VALID_PAYER,
        withdraw_withheld_authority: VALID_PAYER,
        withheld_amount: "0",
        older_transfer_fee: { epoch: "1", maximum_fee: "1000000", transfer_fee_basis_points: 150 },
        newer_transfer_fee: { epoch: "2", maximum_fee: "1000000", transfer_fee_basis_points: 150 }
      },
      permanent_delegate: null,
      transfer_hook: null,
      scaled_ui_amount: null,
      pausable: null
    };

    // High-TVL SPYx + fake Token-2022 mint -> QUARANTINED with Q1 CRITICAL + Q8 WARN on fake mint only
    const spoofPair = classifyPoolHygiene({
      mint0: SPYX_MINT,
      mint1: FAKE_COUNTERPARTY_MINT,
      dec0: 8,
      dec1: 6,
      vault0_raw: "100000000", // 1 SPYx
      vault1_raw: "500000000000",
      mint0_ref_usd: 725.28,
      mint1_ref_usd: null,
      token2022_mint0: spyxMintInfo,
      token2022_mint1: maliciousCounterparty,
      reported_tvl_usd: 1_500_000,
      volume_24h_usd: 400_000,
      created_at_utc: "2026-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 100
    });
    expect(spoofPair.is_allowlisted_xstock).toBe(false);
    expect(spoofPair.status).toBe("QUARANTINED");
    expect(spoofPair.tradable).toBe(false);
    expect(spoofPair.flags.find((f) => f.code === "Q1_ANCHOR_RESERVE_INFLATION")?.severity).toBe("CRITICAL");
    const q8Flags = spoofPair.flags.filter((f) => f.code === "Q8_TRANSFER_FEE_OR_HOOK_WARN");
    expect(q8Flags).toHaveLength(1);
    expect(q8Flags[0]!.message).toContain(FAKE_COUNTERPARTY_MINT.slice(0, 8));
    expect(q8Flags[0]!.metric).toBe(150);

    // Low-TVL (<= $50k) SPYx + fake Token-2022 mint -> WARN (NOT ISSUER_REGULATED_RWA), Q8 fires on fake mint
    const lowTvlMixed = classifyPoolHygiene({
      mint0: SPYX_MINT,
      mint1: FAKE_COUNTERPARTY_MINT,
      dec0: 8,
      dec1: 6,
      vault0_raw: "100000000",
      vault1_raw: "100000000",
      mint0_ref_usd: 725.28,
      mint1_ref_usd: null,
      token2022_mint0: spyxMintInfo,
      token2022_mint1: maliciousCounterparty,
      reported_tvl_usd: 25_000,
      volume_24h_usd: 15_000,
      created_at_utc: "2026-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 100
    });
    expect(lowTvlMixed.is_allowlisted_xstock).toBe(false);
    expect(lowTvlMixed.status).toBe("WARN");
    expect(lowTvlMixed.flags.some((f) => f.code === "Q8_TRANSFER_FEE_OR_HOOK_WARN")).toBe(true);
    expect(lowTvlMixed.flags.some((f) => f.code === "Q6_ISSUER_REGULATED_RWA")).toBe(false);

    // Legitimate SPYx + USDC and SPYx + NVDAx pairs retain ISSUER_REGULATED_RWA exemption with zero Q8
    const spyxUsdc = classifyPoolHygiene({
      mint0: SPYX_MINT,
      mint1: USDC_MINT,
      dec0: 8,
      dec1: 6,
      vault0_raw: "130951464503",
      vault1_raw: "985611830944",
      mint0_ref_usd: 725.28,
      mint1_ref_usd: 1.0,
      token2022_mint0: spyxMintInfo,
      token2022_mint1: null,
      reported_tvl_usd: 1_942_410,
      volume_24h_usd: 535_500,
      created_at_utc: "2026-06-30T14:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 184
    });
    expect(spyxUsdc.is_allowlisted_xstock).toBe(true);
    expect(spyxUsdc.status).toBe("ISSUER_REGULATED_RWA");
    expect(spyxUsdc.flags.map((f) => f.code)).toEqual(["Q6_ISSUER_REGULATED_RWA"]);

    const spyxNvdax = classifyPoolHygiene({
      mint0: SPYX_MINT,
      mint1: NVDAX_MINT,
      dec0: 8,
      dec1: 8,
      vault0_raw: "10000000000",
      vault1_raw: "50000000000",
      mint0_ref_usd: 725.28,
      mint1_ref_usd: 132.56,
      token2022_mint0: spyxMintInfo,
      token2022_mint1: { ...spyxMintInfo, mint: NVDAX_MINT },
      reported_tvl_usd: 140_000,
      volume_24h_usd: 50_000,
      created_at_utc: "2026-06-30T14:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 80
    });
    expect(spyxNvdax.is_allowlisted_xstock).toBe(true);
    expect(spyxNvdax.status).toBe("ISSUER_REGULATED_RWA");
    expect(spyxNvdax.flags.map((f) => f.code)).toEqual(["Q6_ISSUER_REGULATED_RWA"]);
  });

  it("guards Token-2022 TLV-25 fallback multiplier against 0, negative, NaN, and Infinity", () => {
    const buildTlv25Mint = (oldMult: number, effTs: bigint, newMult: number): Uint8Array => {
      const buf = new Uint8Array(166 + 4 + 56);
      buf[44] = 8;
      buf[45] = 1;
      buf[165] = 1; // Mint account type
      const dv = new DataView(buf.buffer);
      dv.setUint16(166, 25, true); // TLV type 25 ScaledUiAmountConfig
      dv.setUint16(168, 56, true);
      dv.setFloat64(170 + 32, oldMult, true);
      dv.setBigInt64(170 + 40, effTs, true);
      dv.setFloat64(170 + 48, newMult, true);
      return buf;
    };

    for (const badOld of [0, -1.25, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      // Pre-effective timestamp forces fallback to old multiplier -> must omit invalid TLV-25
      const decodedPre = decodeSplMintWithTlv(
        buildTlv25Mint(badOld, 2_000_000_000n, 1.05),
        SPYX_MINT,
        TOKEN_2022_PROGRAM_ID,
        1_700_000_000
      );
      expect(decodedPre.scaled_ui_amount).toBeNull();
      expect(decodedPre.all_tlv_types).toContain(25);

      // Post-effective timestamp with invalid newMultiplier also falls back to old -> must omit
      const decodedBothBad = decodeSplMintWithTlv(
        buildTlv25Mint(badOld, 1_600_000_000n, 0),
        SPYX_MINT,
        TOKEN_2022_PROGRAM_ID,
        1_700_000_000
      );
      expect(decodedBothBad.scaled_ui_amount).toBeNull();

      // Post-effective timestamp with VALID newMultiplier succeeds without leaking bad oldMultiplier
      const decodedValidNew = decodeSplMintWithTlv(
        buildTlv25Mint(badOld, 1_600_000_000n, 1.025),
        SPYX_MINT,
        TOKEN_2022_PROGRAM_ID,
        1_700_000_000
      );
      expect(decodedValidNew.scaled_ui_amount?.active_multiplier).toBe(1.025);
      expect(Number.isFinite(decodedValidNew.scaled_ui_amount!.multiplier)).toBe(true);
      expect(decodedValidNew.scaled_ui_amount!.multiplier).toBeGreaterThan(0);
    }
  });

  it("triggers Q1 CRITICAL when trustedTvlUsd === 0 and reportedTvl > $50k without affecting golden snapshot pools", () => {
    // 1) Canonical anchor vault exists on-chain with balance 0 -> trustedTvlUsd = 0
    const emptyAnchor = classifyPoolHygiene({
      mint0: WSOL_MINT,
      mint1: FAKE_ALPHA_MINT,
      dec0: 9,
      dec1: 6,
      vault0_raw: "0",
      vault1_raw: "999999999",
      mint0_ref_usd: 54.56,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 75_000,
      volume_24h_usd: 10_000,
      created_at_utc: "2024-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 120
    });
    expect(emptyAnchor.trusted_tvl_usd).toBe(0);
    expect(emptyAnchor.status).toBe("QUARANTINED");
    expect(emptyAnchor.flags.find((f) => f.code === "Q1_ANCHOR_RESERVE_INFLATION")?.severity).toBe("CRITICAL");

    // 2) Two non-anchor unpriced mints with readable vaults -> trustedTvlUsd = 0 -> Q1 CRITICAL
    const zeroAnchorPair = classifyPoolHygiene({
      mint0: FAKE_ALPHA_MINT,
      mint1: FAKE_BRAVO_MINT,
      dec0: 6,
      dec1: 6,
      vault0_raw: "1000000000",
      vault1_raw: "1000000000",
      mint0_ref_usd: null,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 75_000,
      volume_24h_usd: 25_000,
      created_at_utc: "2024-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 120
    });
    expect(zeroAnchorPair.trusted_tvl_usd).toBe(0);
    expect(zeroAnchorPair.status).toBe("QUARANTINED");
    expect(zeroAnchorPair.flags.find((f) => f.code === "Q1_ANCHOR_RESERVE_INFLATION")?.severity).toBe("CRITICAL");

    // 3) Below/at $50k threshold or RPC-free (null vaults) -> no Q1 CRITICAL
    const lowTvlZero = classifyPoolHygiene({
      mint0: FAKE_ALPHA_MINT,
      mint1: FAKE_BRAVO_MINT,
      dec0: 6,
      dec1: 6,
      vault0_raw: "1000000000",
      vault1_raw: "1000000000",
      mint0_ref_usd: null,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 50_000,
      volume_24h_usd: 25_000,
      created_at_utc: "2024-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 120
    });
    expect(lowTvlZero.flags.some((f) => f.code === "Q1_ANCHOR_RESERVE_INFLATION")).toBe(false);

    const rpcFreeZero = classifyPoolHygiene({
      mint0: FAKE_ALPHA_MINT,
      mint1: FAKE_BRAVO_MINT,
      dec0: 6,
      dec1: 6,
      vault0_raw: null,
      vault1_raw: null,
      mint0_ref_usd: null,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 150_000,
      volume_24h_usd: 50_000,
      created_at_utc: "2024-01-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 120
    });
    expect(rpcFreeZero.trusted_tvl_usd).toBeNull();
    expect(rpcFreeZero.flags.some((f) => f.code === "Q1_ANCHOR_RESERVE_INFLATION")).toBe(false);

    // 4) All 9 golden snapshot pools re-classified live produce exact expected statuses (0% FP)
    const refTs = SEED_SNAPSHOT_BUNDLE.captured_at_utc;
    const counts: Record<string, number> = {};
    for (const p of Object.values(SEED_SNAPSHOT_BUNDLE.pools)) {
      const rpc = p.rpc_state!;
      const reEval = classifyPoolHygiene({
        mint0: rpc.mint0,
        mint1: rpc.mint1,
        dec0: rpc.dec0,
        dec1: rpc.dec1,
        vault0_raw: rpc.vault0_raw,
        vault1_raw: rpc.vault1_raw,
        mint0_ref_usd: rpc.mint0 === p.base_token.address ? p.base_token.ref_price_usd : p.quote_token.ref_price_usd,
        mint1_ref_usd: rpc.mint1 === p.quote_token.address ? p.quote_token.ref_price_usd : p.base_token.ref_price_usd,
        token2022_mint0: rpc.token2022_mint0,
        token2022_mint1: rpc.token2022_mint1,
        reported_tvl_usd: p.reserve_in_usd,
        volume_24h_usd: p.volume_24h_usd,
        created_at_utc: p.created_at_utc,
        reference_ts_utc: refTs,
        unique_traders_24h: p.hygiene.unique_traders_24h
      });
      expect(reEval.status).toBe(p.hygiene.status);
      counts[reEval.status] = (counts[reEval.status] ?? 0) + 1;
    }
    expect(counts).toEqual({ ISSUER_REGULATED_RWA: 6, VERIFIED: 2, QUARANTINED: 1 });
  });

  it("pins verifyAndLoadExternalSnapshot to SEED_SNAPSHOT_SHA256 by default and allows explicit null for self-consistent custom fixtures", async () => {
    const customBody = {
      captured_at_utc: "2026-12-06T00:00:00Z",
      spot_prices: { solana: 61.25 }
    };
    const customSha = await sha256Hex(canonicalJson(customBody));
    expect(customSha).not.toBe(SEED_SNAPSHOT_SHA256);
    const rehashed = { ...customBody, snapshot_sha256: customSha };

    // Default call rejects rehashed payload whose digest != SEED_SNAPSHOT_SHA256
    const rejectedDefault = await verifyAndLoadExternalSnapshot(rehashed, "rehashed.json");
    expect(rejectedDefault.loaded).toBe(false);
    expect(rejectedDefault.verified).toBe(false);
    expect(rejectedDefault.reason).toMatch(/pin mismatch/i);
    expect(getSnapshotBundle()).toBe(SEED_SNAPSHOT_BUNDLE);
    expect(await getSnapshotSha256()).toBe(SEED_SNAPSHOT_SHA256);

    // Empty or malformed expectedSha256 pin fails closed
    const rejectedEmpty = await verifyAndLoadExternalSnapshot(rehashed, "rehashed.json", "");
    expect(rejectedEmpty.loaded).toBe(false);
    const rejectedBadPin = await verifyAndLoadExternalSnapshot(rehashed, "rehashed.json", "not-a-sha");
    expect(rejectedBadPin.loaded).toBe(false);

    // Matching custom pin succeeds
    const acceptedPin = await verifyAndLoadExternalSnapshot(rehashed, "custom_pinned.json", customSha);
    expect(acceptedPin.loaded).toBe(true);
    expect(acceptedPin.verified).toBe(true);
    expect(acceptedPin.snapshot_sha256).toBe(customSha);
    resetSnapshotToSeed();

    // Explicit null permits self-consistent custom test fixture, still rejecting un-rehashed tampering
    const acceptedNull = await verifyAndLoadExternalSnapshot(rehashed, "custom_self_consistent.json", null);
    expect(acceptedNull.loaded).toBe(true);
    expect(acceptedNull.verified).toBe(true);
    expect(getSnapshotBundle().spot_prices.solana).toBe(61.25);
    resetSnapshotToSeed();

    const corruptedNull = await verifyAndLoadExternalSnapshot(
      { ...rehashed, spot_prices: { solana: 9999 } },
      "corrupted.json",
      null
    );
    expect(corruptedNull.loaded).toBe(false);
    expect(corruptedNull.reason).toMatch(/mismatch/i);
  });

  it("converts fallback GeckoTerminal pool_fee_percentage from percent to bps (* 100) in golden_snapshot.v1 loader", () => {
    const customPoolAddr = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
    const res = loadExternalSnapshot(
      {
        schema_version: "tickproof.golden_snapshot.v1",
        captured_at_utc: "2026-12-05T15:53:01Z",
        captured_epoch_ts: 1_796_485_981,
        flagship_pools: [
          {
            address: customPoolAddr,
            label: "SOL / USDC (fallback fee)",
            dex: "orca",
            base_token: { address: WSOL_MINT, symbol: "SOL", name: "Wrapped SOL", decimals: 9 },
            quote_token: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", decimals: 6 },
            gt_attributes: {
              base_token_price_usd: "55.0",
              reserve_in_usd: "1000000",
              volume_usd: { h24: "500000" },
              pool_fee_percentage: "0.04" // 0.04% = 4 bps
            }
          }
        ],
        live_rpc_raw_b64: {},
        coingecko: { simple_price: { solana: { usd: 55 }, "usd-coin": { usd: 1 } } }
      },
      "fee_scale_test.json"
    );
    expect(res.loaded).toBe(true);
    const loaded = getSnapshotBundle().pools[customPoolAddr]!;
    expect(loaded).toBeDefined();
    expect(loaded.rpc_state).toBeNull();
    expect(loaded.gt_pool_fee_percentage).toBe(0.04);
    expect(loaded.fee_bps_gross).toBe(4);
    expect(loaded.net_lp_fee_bps).toBeNull();
  });

  it("evaluates live complete Solana RPC on GT HTTP 429 without KV persistence, while failing closed 503 on GT HTTP 500", async () => {
    const { mockFetch } = createUpstreamMock();
    const withRpc = withCompleteOrcaRpc(mockFetch);
    let gtStatus = 429;
    const hybridFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes(`/pools/${ORCA_SOL_USDC}`)) {
        return new Response(gtStatus === 429 ? "Too Many Requests" : "Internal Error", { status: gtStatus });
      }
      return withRpc(input, init);
    };
    const kvPuts: string[] = [];
    const fakeKv = {
      get: async () => null,
      put: async (k: string) => {
        kvPuts.push(k);
      }
    } as unknown as NonNullable<Env["CACHE_KV"]>;
    const env: Env = { DISABLE_UPSTREAM_PACING: "1", CACHE_KV: fakeKv };

    // GT 429 + complete live RPC -> live on-chain hygiene verified (200), skips 360s KV persist
    const w429 = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: hybridFetch });
    const q429 = await w429.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000`
      ),
      env
    );
    expect(q429.status).toBe(200);
    expect(kvPuts.some((k) => k.includes(`pool:detail:${ORCA_SOL_USDC}`))).toBe(false);

    // GT 500 (non-429 outage) -> strictly fails closed HTTP 503 HYGIENE_UNAVAILABLE
    gtStatus = 500;
    const w500 = createWorkerHandler({ cache: new EdgeCacheManager(), fetcher: hybridFetch });
    const q500 = await w500.fetch(
      new Request(
        `https://x.workers.dev/api/v1/jupiter/quote?pool=${ORCA_SOL_USDC}&inputMint=${USDC_MINT}&outputMint=${WSOL_MINT}&amount=10000000`
      ),
      env
    );
    expect(q500.status).toBe(503);
    expect(((await q500.json()) as { error: string }).error).toBe("HYGIENE_UNAVAILABLE");
  });
});
