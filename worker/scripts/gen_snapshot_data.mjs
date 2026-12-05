#!/usr/bin/env node
/**
 * Deterministic generator: reads `../fixtures/mainnet_golden_snapshot.json`
 * and emits `worker/src/snapshot_data.ts` with 100% of verified Mainnet golden
 * replay data (provenance, all 9 flagship pools & decoded RPC/fee/hygiene state,
 * 7x168 hourly OHLCV candles, 5x180 daily OHLCV candles, 3x50 recent trades,
 * 25 Solana xStocks, 7 EVM bStocks refs, 8 other tokenized stock refs, all
 * stored derivatives rows + total_row_count metadata, 15 derivatives exchanges,
 * and all 8 decoded SPL / Token-2022 TLV @166 mint records) while stripping
 * `live_rpc_raw_b64` raw base64 account blobs to keep Worker gzip compact.
 *
 * Uses the actual `src/solanaRpc.ts` and `src/coingecko.ts` modules compiled
 * in-memory via esbuild so zero binary decoder logic is duplicated.
 *
 * Usage:
 *   cd worker && node scripts/gen_snapshot_data.mjs
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerRoot = path.resolve(__dirname, "..");
const fixturePath = path.resolve(workerRoot, "..", "fixtures", "mainnet_golden_snapshot.json");
const outPath = path.resolve(workerRoot, "src", "snapshot_data.ts");

async function importTsModule(absPath) {
  const res = await build({
    entryPoints: [absPath],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20"
  });
  const code = res.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`;
  return import(dataUrl);
}

function toNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim().length > 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const FLAGSHIP_POOL_ADDRESSES = [
  "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE", // SPYx/USDC (10 bps) Raydium CLMM
  "4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw", // SPYx/USDC (1 bps) Raydium CLMM
  "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6", // NVDAx/USDC (10 bps) Raydium CLMM
  "GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV", // CRCLx/USDC (10 bps) Raydium CLMM
  "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF", // TSLAx/USDC (10 bps) Raydium CLMM
  "GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG", // QQQx/USDC (10 bps) Raydium CLMM
  "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE", // SOL/USDC (4 bps) Orca Whirlpool
  "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp", // MONERO/SOL (Spoof Demo) Raydium CLMM
  "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y"  // SOL/USDC (Meteora DLMM bin10)
];

const FLAGSHIP_POOL_META = {
  "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE": {
    label: "SPYx / USDC (10 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "sp500-xstock"
  },
  "4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw": {
    label: "SPYx / USDC (1 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "sp500-xstock"
  },
  "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6": {
    label: "NVDAx / USDC (10 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "nvidia-xstock"
  },
  "GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV": {
    label: "CRCLx / USDC (10 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "circle-xstock"
  },
  "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF": {
    label: "TSLAx / USDC (10 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "tesla-xstock"
  },
  "GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG": {
    label: "QQQx / USDC (10 bps)",
    category: "xstock",
    dexName: "Raydium CLMM",
    coinId: "nasdaq-xstock"
  },
  "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE": {
    label: "SOL / USDC (4 bps)",
    category: "crypto",
    dexName: "Orca Whirlpool",
    coinId: "solana"
  },
  "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp": {
    label: "MONERO / SOL (Spoof Demo)",
    category: "spoof_demo",
    dexName: "Raydium CLMM"
  },
  "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y": {
    label: "SOL / USDC (Meteora DLMM bin10)",
    category: "crypto",
    dexName: "Meteora DLMM",
    coinId: "solana"
  }
};

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`[gen_snapshot_data] Assertion failed: ${msg}`);
  }
}

async function main() {
  assert(fs.existsSync(fixturePath), `Missing golden snapshot fixture at ${fixturePath}`);
  const rawFixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

  const solanaRpc = await importTsModule(path.join(workerRoot, "src", "solanaRpc.ts"));
  const coingecko = await importTsModule(path.join(workerRoot, "src", "coingecko.ts"));
  const actions = await importTsModule(path.join(workerRoot, "src", "actions.ts"));

  const {
    BACKED_XSTOCKS_ALLOWLIST,
    METEORA_DLMM_PROGRAM_ID,
    ORCA_WHIRLPOOL_PROGRAM_ID,
    RAYDIUM_CLMM_PROGRAM_ID,
    REFERENCE_ATA_RENT_SPL_165B,
    REFERENCE_ATA_RENT_TOKEN2022_175B,
    USDC_MINT,
    USDT_MINT,
    WSOL_MINT,
    base64ToBytes,
    classifyPoolHygiene,
    computeIsReversedOrientation,
    decodeMeteoraDlmmLbPair,
    decodeOrcaWhirlpool,
    decodeRaydiumAmmConfig,
    decodeRaydiumClmmPoolState,
    decodeSplMintWithTlv,
    decodeSplTokenAccount,
    sqrtPriceX64ToDisplayPrice
  } = solanaRpc;

  const {
    EQUITY_COMMODITY_PERP_SYMBOLS,
    EXCHANGE_FUNDING_INTERVAL_HOURS,
    MARKET_NAME_TO_EXCHANGE_ID,
    XSTOCK_ID_TO_SOLANA_MINT,
    computeFundingAnnualized
  } = coingecko;

  const { canonicalJson } = actions;

  const snapshotSha256 = String(rawFixture.snapshot_sha256 ?? "").toLowerCase();
  assert(/^[a-f0-9]{64}$/.test(snapshotSha256), `Invalid snapshot_sha256: ${snapshotSha256}`);
  const { snapshot_sha256: _strippedSha, ...fixtureBody } = rawFixture;
  const computedSha256 = crypto
    .createHash("sha256")
    .update(canonicalJson(fixtureBody), "utf8")
    .digest("hex");
  assert(
    computedSha256 === snapshotSha256,
    `snapshot_sha256 verification failed: fixture declares ${snapshotSha256}, computed JCS SHA-256 is ${computedSha256}`
  );

  const schemaVersion = String(rawFixture.schema_version ?? "tickproof.golden_snapshot.v1");
  const capturedAt = String(rawFixture.captured_at_utc);
  const capturedEpochTs = Number(rawFixture.captured_epoch_ts);
  assert(Number.isFinite(capturedEpochTs) && capturedEpochTs > 0, "Invalid captured_epoch_ts");

  const rpcCtx = rawFixture.solana_rpc_context ?? {};
  const solanaSlot = toNum(rpcCtx.slot);
  const solanaEpoch = toNum(rpcCtx.epoch);
  const rent165 = toNum(rpcCtx.rent_exempt_lamports_165b) ?? REFERENCE_ATA_RENT_SPL_165B;
  const rent175 = toNum(rpcCtx.rent_exempt_lamports_175b) ?? REFERENCE_ATA_RENT_TOKEN2022_175B;

  const rawB64Map = rawFixture.live_rpc_raw_b64 ?? {};
  assert(Object.keys(rawB64Map).length > 0, "Fixture missing live_rpc_raw_b64");

  // Decode all SPL / Token-2022 TLV @166 mints strictly from raw binary accounts
  const rpcMints = {};
  for (const [addr, entry] of Object.entries(rawB64Map)) {
    if (entry?.kind === "mint" && entry.b64) {
      rpcMints[addr] = decodeSplMintWithTlv(
        base64ToBytes(entry.b64),
        addr,
        entry.owner,
        capturedEpochTs
      );
    }
  }
  assert(Object.keys(rpcMints).length === 8, `Expected 8 rpc_mints, got ${Object.keys(rpcMints).length}`);

  const decodeVaultAmt = (addr) => {
    const v = rawB64Map[addr];
    if (!v?.b64) return null;
    return decodeSplTokenAccount(base64ToBytes(v.b64)).amount_raw;
  };

  function decodePoolRpc(poolAddr) {
    const entry = rawB64Map[poolAddr];
    assert(entry?.b64, `Missing raw b64 account for flagship pool ${poolAddr}`);
    const raw = base64ToBytes(entry.b64);

    if (entry.owner === RAYDIUM_CLMM_PROGRAM_ID && raw.length === 1544) {
      const ps = decodeRaydiumClmmPoolState(raw);
      const cfgRaw = rawB64Map[ps.amm_config];
      const cfg = cfgRaw?.b64 ? decodeRaydiumAmmConfig(base64ToBytes(cfgRaw.b64)) : null;
      const m0 = rpcMints[ps.mint0] ?? null;
      const m1 = rpcMints[ps.mint1] ?? null;
      const pRaw = sqrtPriceX64ToDisplayPrice(BigInt(ps.sqrt_price_x64), ps.dec0, ps.dec1);
      const mult0 = m0?.scaled_ui_amount?.active_multiplier ?? 1;
      const mult1 = m1?.scaled_ui_amount?.active_multiplier ?? 1;
      const isRev = computeIsReversedOrientation(ps.mint0, ps.mint1);
      return {
        protocol: "raydium_clmm",
        program_id: RAYDIUM_CLMM_PROGRAM_ID,
        discriminator_hex: ps.discriminator_hex,
        account_bytes: ps.account_bytes,
        amm_config: ps.amm_config,
        sqrt_price_x64: ps.sqrt_price_x64,
        active_liquidity_raw: ps.active_liquidity_raw,
        tick_current: ps.tick_current,
        tick_spacing: cfg?.tick_spacing ?? ps.tick_spacing,
        trade_fee_ppm: cfg?.trade_fee_rate_ppm ?? 0,
        protocol_fee_ppm: cfg?.protocol_fee_rate_ppm ?? 0,
        fund_fee_ppm: cfg?.fund_fee_rate_ppm ?? 0,
        protocol_fee_denom: 1_000_000,
        net_lp_fee_bps: cfg?.net_lp_fee_bps ?? 0,
        net_lp_fee_bps_exact: cfg?.net_lp_fee_bps_exact ?? "0",
        fee_disclosure:
          "Raydium CLMM net LP fee = trade_ppm * (1,000,000 - protocol_ppm - fund_ppm) / 100,000,000; creator_fee_rate (if enabled) is deducted separately on pool state.",
        mint0: ps.mint0,
        mint1: ps.mint1,
        dec0: ps.dec0,
        dec1: ps.dec1,
        vault0: ps.vault0,
        vault1: ps.vault1,
        vault0_raw: decodeVaultAmt(ps.vault0),
        vault1_raw: decodeVaultAmt(ps.vault1),
        token2022_mint0: m0,
        token2022_mint1: m1,
        implied_raw_price_0_in_1: pRaw,
        implied_ui_price_0_in_1: pRaw !== null && mult0 > 0 ? pRaw * (mult1 / mult0) : pRaw,
        is_reversed_orientation: isRev,
        constant_active_l_disclosure:
          "Active liquidity reflects current initialized tick band; full TickArray PDA traversal is not loaded.",
        slot: entry.slot ?? solanaSlot ?? null
      };
    }

    if (entry.owner === ORCA_WHIRLPOOL_PROGRAM_ID && raw.length === 653) {
      const wp = decodeOrcaWhirlpool(raw);
      const m0 = rpcMints[wp.mint_a] ?? null;
      const m1 = rpcMints[wp.mint_b] ?? null;
      const dec0 = m0?.decimals ?? 9;
      const dec1 = m1?.decimals ?? 6;
      const pRaw = sqrtPriceX64ToDisplayPrice(BigInt(wp.sqrt_price_x64), dec0, dec1);
      const mult0 = m0?.scaled_ui_amount?.active_multiplier ?? 1;
      const mult1 = m1?.scaled_ui_amount?.active_multiplier ?? 1;
      return {
        protocol: "orca_whirlpool",
        program_id: ORCA_WHIRLPOOL_PROGRAM_ID,
        discriminator_hex: wp.discriminator_hex,
        account_bytes: wp.account_bytes,
        amm_config: wp.whirlpools_config,
        sqrt_price_x64: wp.sqrt_price_x64,
        active_liquidity_raw: wp.active_liquidity_raw,
        tick_current: wp.tick_current,
        tick_spacing: wp.tick_spacing,
        trade_fee_ppm: wp.fee_rate_ppm,
        protocol_fee_ppm: wp.protocol_fee_rate_bps * 100,
        fund_fee_ppm: 0,
        protocol_fee_denom: 10_000,
        net_lp_fee_bps: wp.net_lp_fee_bps,
        net_lp_fee_bps_exact: wp.net_lp_fee_bps_exact,
        fee_disclosure:
          "Orca Whirlpool net LP fee = fee_rate_ppm * (10,000 - protocol_fee_rate_bps) / 1,000,000.",
        mint0: wp.mint_a,
        mint1: wp.mint_b,
        dec0,
        dec1,
        vault0: wp.vault_a,
        vault1: wp.vault_b,
        vault0_raw: decodeVaultAmt(wp.vault_a),
        vault1_raw: decodeVaultAmt(wp.vault_b),
        token2022_mint0: m0,
        token2022_mint1: m1,
        implied_raw_price_0_in_1: pRaw,
        implied_ui_price_0_in_1: pRaw !== null && mult0 > 0 ? pRaw * (mult1 / mult0) : pRaw,
        is_reversed_orientation: computeIsReversedOrientation(wp.mint_a, wp.mint_b),
        constant_active_l_disclosure:
          "Active liquidity reflects current initialized tick band; full TickArray PDA traversal is not loaded.",
        slot: entry.slot ?? solanaSlot ?? null
      };
    }

    if (entry.owner === METEORA_DLMM_PROGRAM_ID && raw.length === 904) {
      const dlmm = decodeMeteoraDlmmLbPair(raw, capturedEpochTs);
      const m0 = rpcMints[dlmm.token_x_mint] ?? null;
      const m1 = rpcMints[dlmm.token_y_mint] ?? null;
      const dec0 = m0?.decimals ?? 9;
      const dec1 = m1?.decimals ?? 6;
      const pRaw =
        Math.pow(1 + dlmm.extra.bin_step / 10_000, dlmm.extra.active_id) *
        Math.pow(10, dec0 - dec1);
      const mult0 = m0?.scaled_ui_amount?.active_multiplier ?? 1;
      const mult1 = m1?.scaled_ui_amount?.active_multiplier ?? 1;
      return {
        protocol: "meteora_dlmm",
        program_id: METEORA_DLMM_PROGRAM_ID,
        discriminator_hex: dlmm.discriminator_hex,
        account_bytes: dlmm.account_bytes,
        amm_config: null,
        sqrt_price_x64: "0",
        active_liquidity_raw: "0",
        tick_current: dlmm.extra.active_id,
        tick_spacing: dlmm.extra.bin_step,
        trade_fee_ppm: dlmm.trade_fee_ppm_decayed,
        protocol_fee_ppm: dlmm.extra.protocol_share_bps * 100,
        fund_fee_ppm: 0,
        protocol_fee_denom: 10_000,
        net_lp_fee_bps: dlmm.net_lp_fee_bps,
        net_lp_fee_bps_exact: dlmm.net_lp_fee_bps_exact,
        fee_disclosure:
          "Meteora DLMM fee = min(base_fee + decayed variable_fee, 10%) minus protocol_share/10,000.",
        mint0: dlmm.token_x_mint,
        mint1: dlmm.token_y_mint,
        dec0,
        dec1,
        vault0: dlmm.reserve_x,
        vault1: dlmm.reserve_y,
        vault0_raw: decodeVaultAmt(dlmm.reserve_x),
        vault1_raw: decodeVaultAmt(dlmm.reserve_y),
        token2022_mint0: m0,
        token2022_mint1: m1,
        implied_raw_price_0_in_1: Number.isFinite(pRaw) ? pRaw : null,
        implied_ui_price_0_in_1: Number.isFinite(pRaw) && mult0 > 0 ? pRaw * (mult1 / mult0) : null,
        is_reversed_orientation: computeIsReversedOrientation(dlmm.token_x_mint, dlmm.token_y_mint),
        constant_active_l_disclosure:
          "Meteora DLMM uses discrete liquidity bins; BinArray PDAs are not traversed in the fast edge quote.",
        meteora_dlmm: dlmm.extra,
        slot: entry.slot ?? solanaSlot ?? null
      };
    }

    throw new Error(`Unsupported pool account owner=${entry.owner} len=${raw.length} for ${poolAddr}`);
  }

  // Spot prices
  const cg = rawFixture.coingecko ?? {};
  const spotPrices = {};
  const spotChanges = {};
  for (const [id, v] of Object.entries(cg.simple_price ?? {})) {
    if (typeof v?.usd === "number" && Number.isFinite(v.usd)) spotPrices[id] = v.usd;
    if (typeof v?.usd_24h_change === "number" && Number.isFinite(v.usd_24h_change)) {
      spotChanges[id] = v.usd_24h_change;
    }
  }

  // RWA markets (strictly separated: 25 Solana xStocks, 7 EVM bStocks, 8 other tokenized stock refs)
  const rwaObj = cg.rwa_markets ?? {};
  const mapRwa = (rows, assetClass, chainLabel) =>
    (Array.isArray(rows) ? rows : []).map((r) => {
      const id = String(r.id ?? "").toLowerCase();
      const mint = assetClass === "solana_xstock" ? (XSTOCK_ID_TO_SOLANA_MINT[id] ?? null) : null;
      const px = toNum(r.current_price) ?? 0;
      if (assetClass === "solana_xstock" && px > 0) {
        spotPrices[id] = px;
        const ch = toNum(r.price_change_percentage_24h);
        if (ch !== null) spotChanges[id] = ch;
      }
      return {
        id: String(r.id ?? ""),
        symbol: String(r.symbol ?? ""),
        name: String(r.name ?? ""),
        current_price: px,
        market_cap: toNum(r.market_cap),
        total_volume: toNum(r.total_volume),
        price_change_percentage_24h: toNum(r.price_change_percentage_24h),
        last_updated: typeof r.last_updated === "string" ? r.last_updated : capturedAt,
        asset_class: assetClass,
        chain_label: chainLabel,
        solana_mint: mint,
        in_solana_allowlist: mint !== null,
        source_category: assetClass === "solana_xstock" ? "xstocks-ecosystem" : "tokenized-stock"
      };
    });

  const rwaXstocks = mapRwa(rwaObj.xstocks, "solana_xstock", "Solana Token-2022 (Backed xStock)");
  const rwaBstocks = mapRwa(rwaObj.bstocks_evm_refs, "evm_bstock_ref", "Cross-venue EVM spot reference");
  const rwaOther = mapRwa(
    rwaObj.other_tokenized_stock_refs,
    "other_tokenized_stock",
    "Cross-venue tokenized stock reference"
  );
  assert(rwaXstocks.length === 25, `Expected 25 xstocks, got ${rwaXstocks.length}`);
  assert(rwaBstocks.length === 7, `Expected 7 bstocks_evm_refs, got ${rwaBstocks.length}`);
  assert(rwaOther.length === 8, `Expected 8 other_tokenized_stock_refs, got ${rwaOther.length}`);

  // Derivatives (preserve 100% of stored rows + original total_row_count=100 & rwa_row_count=5)
  const derivObj = cg.derivatives ?? {};
  const rawDerivList = [];
  const seenDeriv = new Set();
  for (const group of ["sol_perps", "btc_perps", "eth_perps", "rwa_perps"]) {
    const arr = derivObj[group];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      const k = `${String(item.market ?? "")}:${String(item.symbol ?? "")}`;
      if (seenDeriv.has(k)) continue;
      seenDeriv.add(k);
      rawDerivList.push({ item, isRwaGroup: group === "rwa_perps" });
    }
  }
  const derivatives = rawDerivList.map(({ item: r, isRwaGroup }) => {
    const marketName = String(r.market ?? "");
    const exId =
      typeof r.exchange_id === "string" && r.exchange_id.trim().length > 0
        ? r.exchange_id.trim().toLowerCase()
        : (MARKET_NAME_TO_EXCHANGE_ID[marketName.toLowerCase()] ??
            marketName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
    const interval = EXCHANGE_FUNDING_INTERVAL_HOURS[exId] ?? null;
    const frPct = toNum(r.funding_rate);
    const ann = computeFundingAnnualized(frPct, interval);
    const rwaId = typeof r.rwa_id === "string" && r.rwa_id.trim().length > 0 ? r.rwa_id : null;
    const isRwaRef =
      isRwaGroup ||
      rwaId !== null ||
      EQUITY_COMMODITY_PERP_SYMBOLS.has(String(r.index_id ?? "").trim().toUpperCase());
    return {
      market: marketName || exId,
      exchange_id: exId,
      symbol: String(r.symbol ?? ""),
      index_id: typeof r.index_id === "string" ? r.index_id : null,
      coin_id: typeof r.coin_id === "string" ? r.coin_id : null,
      rwa_id: rwaId,
      ...(isRwaRef ? { is_rwa_ref: true } : {}),
      contract_type: String(r.contract_type ?? "perpetual"),
      price: toNum(r.price) ?? 0,
      index: toNum(r.index),
      basis_pct: toNum(r.basis),
      spread_pct: toNum(r.spread),
      funding_rate_pct: frPct,
      funding_rate_decimal: ann.decimal,
      funding_interval_hours: interval,
      cadence_mapped: interval !== null,
      simple_apr_pct: ann.simpleAprPct,
      compounded_apy_pct: ann.compoundedApyPct,
      open_interest_usd: toNum(r.open_interest),
      volume_24h_usd: toNum(r.volume_24h),
      last_traded_at: toNum(r.last_traded_at),
      expired_at: toNum(r.expired_at)
    };
  });
  const derivTotalRowCount = toNum(derivObj.total_row_count) ?? derivatives.length;
  const derivRwaRowCount = toNum(derivObj.rwa_row_count) ?? derivatives.filter((d) => d.is_rwa_ref).length;

  const exchanges = (Array.isArray(derivObj.exchanges) ? derivObj.exchanges : []).map((e) => {
    const id = String(e.id ?? "").toLowerCase();
    const interval = EXCHANGE_FUNDING_INTERVAL_HOURS[id] ?? null;
    return {
      id,
      name: String(e.name ?? id),
      open_interest_btc: toNum(e.open_interest_btc),
      trade_volume_24h_btc: toNum(e.trade_volume_24h_btc),
      number_of_perpetual_pairs: toNum(e.number_of_perpetual_pairs),
      number_of_futures_pairs: toNum(e.number_of_futures_pairs),
      funding_interval_hours: interval,
      cadence_mapped: interval !== null
    };
  });
  assert(exchanges.length === 15, `Expected 15 derivatives exchanges, got ${exchanges.length}`);

  const refPxForMint = (mint, coinId) => {
    if (mint === USDC_MINT) return spotPrices["usd-coin"] ?? 1;
    if (mint === USDT_MINT) return spotPrices.tether ?? 1;
    if (mint === WSOL_MINT) return spotPrices.solana ?? null;
    const allow = BACKED_XSTOCKS_ALLOWLIST[mint];
    if (allow && spotPrices[allow.coinId] !== undefined) return spotPrices[allow.coinId];
    if (coinId && spotPrices[coinId] !== undefined) return spotPrices[coinId];
    return null;
  };

  // All 9 flagship pools
  const pools = {};
  let meteoraRef = undefined;
  assert(
    Array.isArray(rawFixture.flagship_pools) && rawFixture.flagship_pools.length === 9,
    `Expected 9 flagship_pools, got ${rawFixture.flagship_pools?.length}`
  );

  for (const fp of rawFixture.flagship_pools) {
    const addr = String(fp.address);
    const attrs = fp.gt_attributes ?? {};
    const bt = fp.gt_base_token ?? {};
    const qt = fp.gt_quote_token ?? {};
    const rpc = decodePoolRpc(addr);

    const baseAddr = String(bt.address ?? rpc.mint0);
    const quoteAddr = String(qt.address ?? rpc.mint1);
    const fMeta = FLAGSHIP_POOL_META[addr];
    const baseCoinId =
      typeof bt.coingecko_coin_id === "string"
        ? bt.coingecko_coin_id
        : (fMeta?.coinId ?? BACKED_XSTOCKS_ALLOWLIST[baseAddr]?.coinId ?? null);
    const quoteCoinId =
      typeof qt.coingecko_coin_id === "string"
        ? qt.coingecko_coin_id
        : (quoteAddr === USDC_MINT ? "usd-coin" : quoteAddr === WSOL_MINT ? "solana" : null);

    const baseRef = refPxForMint(baseAddr, baseCoinId);
    const quoteRef = refPxForMint(quoteAddr, quoteCoinId);
    const mint0 = rpc.mint0;
    const mint1 = rpc.mint1;
    const ref0 = refPxForMint(mint0, mint0 === baseAddr ? baseCoinId : quoteCoinId);
    const ref1 = refPxForMint(mint1, mint1 === quoteAddr ? quoteCoinId : baseCoinId);

    const txH24 = attrs.transactions?.h24 ?? null;
    const buyers = txH24 ? toNum(txH24.buyers) : null;
    const sellers = txH24 ? toNum(txH24.sellers) : null;
    const gtUniqueTraders = txH24 ? toNum(txH24.unique_traders) : null;
    const uniqueTraders =
      gtUniqueTraders ?? (buyers !== null || sellers !== null ? (buyers ?? 0) + (sellers ?? 0) : null);

    const reserveUsd = toNum(attrs.reserve_in_usd) ?? 0;
    const volUsd = toNum(attrs.volume_usd?.h24) ?? 0;
    const priceUsd = toNum(attrs.base_token_price_usd) ?? 0;
    const createdAt = typeof attrs.pool_created_at === "string" ? attrs.pool_created_at : null;

    const hygiene = classifyPoolHygiene({
      mint0,
      mint1,
      dec0: rpc.dec0,
      dec1: rpc.dec1,
      vault0_raw: rpc.vault0_raw,
      vault1_raw: rpc.vault1_raw,
      mint0_ref_usd: ref0,
      mint1_ref_usd: ref1,
      token2022_mint0: rpc.token2022_mint0,
      token2022_mint1: rpc.token2022_mint1,
      reported_tvl_usd: reserveUsd,
      volume_24h_usd: volUsd,
      created_at_utc: createdAt,
      reference_ts_utc: capturedAt,
      unique_traders_24h: uniqueTraders
    });

    const baseMi =
      rpc.mint0 === baseAddr
        ? rpc.token2022_mint0
        : rpc.mint1 === baseAddr
          ? rpc.token2022_mint1
          : null;
    const quoteMi =
      rpc.mint0 === quoteAddr
        ? rpc.token2022_mint0
        : rpc.mint1 === quoteAddr
          ? rpc.token2022_mint1
          : null;
    const mBase = baseMi?.scaled_ui_amount?.active_multiplier ?? 1;
    const mQuote = quoteMi?.scaled_ui_amount?.active_multiplier ?? 1;
    const uiPrice =
      priceUsd > 0 && mBase > 0 ? Number((priceUsd * (mQuote / mBase)).toFixed(6)) : priceUsd;

    const rawDex = String(fp.dex ?? "raydium-clmm");
    const dexId = rawDex === "raydium_clmm" ? "raydium-clmm" : rawDex;
    const dexName =
      rpc.protocol === "orca_whirlpool"
        ? "Orca Whirlpool"
        : rpc.protocol === "meteora_dlmm"
          ? "Meteora DLMM"
          : "Raydium CLMM";

    const detail = {
      address: addr,
      label: typeof fp.label === "string" ? fp.label : (fMeta?.label ?? `${bt.symbol} / ${qt.symbol}`),
      dex_id: dexId,
      dex_name: dexName,
      base_token: {
        address: baseAddr,
        symbol: String(bt.symbol ?? ""),
        name: String(bt.name ?? bt.symbol ?? ""),
        decimals: toNum(bt.decimals) ?? (mint0 === baseAddr ? rpc.dec0 : rpc.dec1),
        coingecko_coin_id: baseCoinId,
        ref_price_usd: baseRef
      },
      quote_token: {
        address: quoteAddr,
        symbol: String(qt.symbol ?? ""),
        name: String(qt.name ?? qt.symbol ?? ""),
        decimals: toNum(qt.decimals) ?? (mint1 === quoteAddr ? rpc.dec1 : rpc.dec0),
        coingecko_coin_id: quoteCoinId,
        ref_price_usd: quoteRef
      },
      price_usd: priceUsd,
      ui_adjusted_price_usd: uiPrice,
      reserve_in_usd: reserveUsd,
      volume_24h_usd: volUsd,
      vol_to_tvl_24h: reserveUsd > 0 ? Number((volUsd / reserveUsd).toFixed(6)) : 0,
      fee_bps_gross: rpc.meteora_dlmm?.total_fee_bps_decayed ?? Number((rpc.trade_fee_ppm / 100).toFixed(4)),
      net_lp_fee_bps: rpc.net_lp_fee_bps,
      price_change_24h_pct: toNum(attrs.price_change_percentage?.h24),
      created_at_utc: createdAt,
      transactions_24h: txH24
        ? {
            buys: toNum(txH24.buys) ?? 0,
            sells: toNum(txH24.sells) ?? 0,
            buyers,
            sellers,
            unique_traders: gtUniqueTraders
          }
        : null,
      hygiene_status: hygiene.status,
      hygiene_flags: hygiene.flags.map((f) => f.code),
      scaled_ui_multiplier: mBase,
      is_flagship: true,
      category:
        fMeta?.category ??
        (hygiene.is_allowlisted_xstock
          ? "xstock"
          : hygiene.status === "QUARANTINED"
            ? "spoof_demo"
            : "crypto"),
      gt_pool_fee_percentage: toNum(attrs.pool_fee_percentage),
      fdv_usd: toNum(attrs.fdv_usd),
      market_cap_usd: toNum(attrs.market_cap_usd),
      rpc_state: rpc,
      hygiene,
      cg_spot_ref_usd: baseRef,
      raw_basis_bps:
        baseRef && baseRef > 0 && priceUsd > 0
          ? Number((((priceUsd - baseRef) / baseRef) * 10_000).toFixed(2))
          : null,
      true_ui_basis_bps:
        baseRef && baseRef > 0 && uiPrice > 0
          ? Number((((uiPrice - baseRef) / baseRef) * 10_000).toFixed(2))
          : null,
      phantom_basis_bps: Number(((mBase - 1) * 10_000).toFixed(4)),
      ata_rent_lamports: {
        spl_165b: rent165,
        token2022_175b: rent175,
        source: "rpc_live"
      }
    };
    pools[addr] = detail;

    if (rpc.protocol === "meteora_dlmm") {
      assert(
        rpc.net_lp_fee_bps_exact === "9.324522" && rpc.net_lp_fee_bps === 9.324522,
        `Meteora DLMM net_lp_fee_bps parity failure: got ${rpc.net_lp_fee_bps_exact} (${rpc.net_lp_fee_bps})`
      );
      meteoraRef = { pool_address: addr, label: detail.label, rpc_state: rpc };
    }
  }

  assert(pools["Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"]?.hygiene.status === "VERIFIED", "Orca SOL/USDC must be VERIFIED");
  assert(pools["BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y"]?.hygiene.status === "VERIFIED", "Meteora SOL/USDC must be VERIFIED");
  assert(pools["6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"]?.hygiene.status === "ISSUER_REGULATED_RWA", "SPYx 10bps must be ISSUER_REGULATED_RWA");
  assert(pools["EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"]?.hygiene.status === "QUARANTINED", "MONERO/SOL must be QUARANTINED");
  assert(
    pools["EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"]?.hygiene.unique_traders_24h === 8,
    `MONERO/SOL unique_traders_24h must be 8 (got ${pools["EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"]?.hygiene.unique_traders_24h})`
  );

  // Full OHLCV (7x168 hour, 5x180 day)
  const ohlcvHour = rawFixture.ohlcv_hour ?? {};
  const ohlcvDay = rawFixture.ohlcv_day ?? {};
  assert(Object.keys(ohlcvHour).length === 7, `Expected 7 ohlcv_hour pools, got ${Object.keys(ohlcvHour).length}`);
  for (const [k, v] of Object.entries(ohlcvHour)) {
    assert(Array.isArray(v) && v.length === 168, `Expected 168 hourly candles for ${k}, got ${v?.length}`);
  }
  assert(Object.keys(ohlcvDay).length === 5, `Expected 5 ohlcv_day pools, got ${Object.keys(ohlcvDay).length}`);
  for (const [k, v] of Object.entries(ohlcvDay)) {
    assert(Array.isArray(v) && v.length === 180, `Expected 180 daily candles for ${k}, got ${v?.length}`);
  }

  // Full Trades (3x50)
  const trades = {};
  for (const [addr, arr] of Object.entries(rawFixture.trades ?? {})) {
    assert(Array.isArray(arr) && arr.length === 50, `Expected 50 trades for ${addr}, got ${arr?.length}`);
    trades[addr] = arr.map((t) => {
      const kind = String(t.kind ?? "buy");
      const px =
        toNum(t.price_usd) ??
        (kind === "buy" ? toNum(t.price_to_usd) : toNum(t.price_from_usd)) ??
        toNum(t.price_from_usd) ??
        0;
      return {
        block_number: toNum(t.block_number) ?? 0,
        block_timestamp: String(t.block_timestamp ?? ""),
        tx_hash: String(t.tx_hash ?? ""),
        kind,
        volume_usd: toNum(t.volume_usd) ?? 0,
        price_usd: px,
        from_amount: String(t.from_amount ?? t.from_token_amount ?? "0"),
        to_amount: String(t.to_amount ?? t.to_token_amount ?? "0"),
        trader: String(t.trader ?? t.tx_from_address ?? "")
      };
    });
  }
  assert(Object.keys(trades).length === 3, `Expected 3 trade pools, got ${Object.keys(trades).length}`);

  const sources = Array.isArray(rawFixture.sources) ? rawFixture.sources : [];
  const warnings = Array.isArray(rawFixture.warnings) ? rawFixture.warnings : [];

  const bundle = {
    schema_version: schemaVersion,
    snapshot_sha256: snapshotSha256,
    captured_at_utc: capturedAt,
    captured_epoch_ts: capturedEpochTs,
    solana_slot: solanaSlot ?? undefined,
    solana_epoch: solanaEpoch ?? undefined,
    rent_exempt_lamports_165b: rent165,
    rent_exempt_lamports_175b: rent175,
    note: "Generated deterministically from fixtures/mainnet_golden_snapshot.json (raw RPC base64 blobs stripped).",
    sources,
    warnings,
    spot_prices: spotPrices,
    spot_changes_24h: spotChanges,
    pools,
    rpc_mints: rpcMints,
    ohlcv_hour: ohlcvHour,
    ohlcv_day: ohlcvDay,
    trades,
    rwa_xstocks: rwaXstocks,
    rwa_bstocks_evm_refs: rwaBstocks,
    rwa_other_tokenized_stock_refs: rwaOther,
    derivatives,
    derivatives_total_row_count: derivTotalRowCount,
    derivatives_rwa_row_count: derivRwaRowCount,
    exchanges,
    meteora_reference: meteoraRef
  };

  // Sanity guard: zero raw base64 account blob keys or oversized base64 strings leaked into bundle
  const compactJson = JSON.stringify(bundle);
  assert(!("live_rpc_raw_b64" in bundle) && !compactJson.includes('"live_rpc_raw_b64"'), "live_rpc_raw_b64 leaked into generated snapshot!");
  assert(!compactJson.includes('"b64"'), "raw b64 key leaked into generated snapshot!");

  const tsContent = `// AUTO-GENERATED by worker/scripts/gen_snapshot_data.mjs from fixtures/mainnet_golden_snapshot.json
// DO NOT HAND-EDIT. Re-run: cd worker && npm run gen:snapshot
// Raw base64 RPC blobs (\`live_rpc_raw_b64\`) are stripped to keep Cloudflare Worker gzip compact.
import type { SnapshotBundle } from "./types.js";

/**
 * Canonical flagship pool addresses (9 live Mainnet pools: 6 xStocks + Orca SOL/USDC + MONERO/SOL spoof + Meteora DLMM SOL/USDC).
 */
export const FLAGSHIP_POOL_ADDRESSES = ${JSON.stringify(FLAGSHIP_POOL_ADDRESSES, null, 2)} as const;

export const SPYX_10BPS_POOL = "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE";
export const SPYX_1BPS_POOL = "4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw";
export const ORCA_SOL_USDC_POOL = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
export const METEORA_SOL_USDC_POOL = "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y";
export const MONERO_SOL_POOL = "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp";
export const MONERO_FAKE_MINT = "4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ";

export const SEED_SNAPSHOT_SHA256 = ${JSON.stringify(snapshotSha256)};
export const SEED_SOLANA_SLOT = ${JSON.stringify(solanaSlot)};
export const SEED_SOLANA_EPOCH = ${JSON.stringify(solanaEpoch)};

export const FLAGSHIP_POOL_META: Record<
  string,
  { label: string; category: "xstock" | "crypto" | "spoof_demo"; dexName: string; coinId?: string }
> = ${JSON.stringify(FLAGSHIP_POOL_META, null, 2)};

export const SEED_SNAPSHOT_BUNDLE: SnapshotBundle = ${compactJson} as unknown as SnapshotBundle;
`;

  fs.writeFileSync(outPath, tsContent, "utf8");
  const rawBytes = Buffer.byteLength(tsContent, "utf8");
  const gzBytes = gzipSync(Buffer.from(tsContent, "utf8"), { level: 9 }).length;

  console.log(
    JSON.stringify(
      {
        ok: true,
        output: path.relative(workerRoot, outPath),
        snapshot_sha256: snapshotSha256,
        captured_at_utc: capturedAt,
        solana_slot: solanaSlot,
        pools: Object.keys(pools).length,
        rpc_mints: Object.keys(rpcMints).length,
        ohlcv_hour_pools: Object.keys(ohlcvHour).length,
        ohlcv_hour_total_candles: Object.values(ohlcvHour).reduce((s, a) => s + a.length, 0),
        ohlcv_day_pools: Object.keys(ohlcvDay).length,
        ohlcv_day_total_candles: Object.values(ohlcvDay).reduce((s, a) => s + a.length, 0),
        trades_pools: Object.keys(trades).length,
        trades_total: Object.values(trades).reduce((s, a) => s + a.length, 0),
        rwa_xstocks: rwaXstocks.length,
        rwa_bstocks_evm_refs: rwaBstocks.length,
        rwa_other_tokenized_stock_refs: rwaOther.length,
        derivatives_stored: derivatives.length,
        derivatives_total_row_count: derivTotalRowCount,
        derivatives_rwa_row_count: derivRwaRowCount,
        exchanges: exchanges.length,
        meteora_net_lp_fee_bps: pools["BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y"].net_lp_fee_bps,
        raw_kib: Number((rawBytes / 1024).toFixed(2)),
        gzip_kib: Number((gzBytes / 1024).toFixed(2))
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
