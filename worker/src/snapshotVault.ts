import { canonicalJson, sha256Hex } from "./actions.js";
import {
  EQUITY_COMMODITY_PERP_SYMBOLS,
  EXCHANGE_FUNDING_INTERVAL_HOURS,
  MARKET_NAME_TO_EXCHANGE_ID,
  XSTOCK_ID_TO_SOLANA_MINT,
  computeFundingAnnualized
} from "./coingecko.js";
import { FLAGSHIP_POOL_META, SEED_SNAPSHOT_BUNDLE, SEED_SNAPSHOT_SHA256 } from "./snapshot_data.js";
import {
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
} from "./solanaRpc.js";
import type {
  DerivRow,
  ExchangeRow,
  OhlcvCandle,
  PoolDetail,
  PoolTrade,
  RpcPoolState,
  RwaMarketRow,
  SnapshotBundle,
  Token2022MintInfo
} from "./types.js";

let activeSnapshot: SnapshotBundle = SEED_SNAPSHOT_BUNDLE;
let cachedSha256: string | null = SEED_SNAPSHOT_SHA256;
let snapshotSourceLabel = "embedded_golden_snapshot";

export function getSnapshotBundle(): SnapshotBundle {
  return activeSnapshot;
}

export function getSnapshotSourceLabel(): string {
  return snapshotSourceLabel;
}

export async function getSnapshotSha256(): Promise<string> {
  if (!cachedSha256) {
    cachedSha256 = await sha256Hex(canonicalJson(activeSnapshot));
  }
  return cachedSha256;
}

export function resetSnapshotToSeed(): void {
  activeSnapshot = SEED_SNAPSHOT_BUNDLE;
  cachedSha256 = SEED_SNAPSHOT_SHA256;
  snapshotSourceLabel = "embedded_golden_snapshot";
}

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim().length > 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

interface RawB64Entry {
  kind: string;
  owner: string;
  slot?: number;
  b64: string;
}

function decodePoolFromRawB64(
  poolAddr: string,
  rawMap: Record<string, RawB64Entry>,
  refTsSec: number
): RpcPoolState | null {
  const entry = rawMap[poolAddr];
  if (!entry?.b64) return null;
  const raw = base64ToBytes(entry.b64);

  const decodeMint = (addr: string): Token2022MintInfo | null => {
    const m = rawMap[addr];
    if (!m?.b64) return null;
    return decodeSplMintWithTlv(base64ToBytes(m.b64), addr, m.owner, refTsSec);
  };
  const decodeVaultAmt = (addr: string): string | null => {
    const v = rawMap[addr];
    if (!v?.b64) return null;
    return decodeSplTokenAccount(base64ToBytes(v.b64)).amount_raw;
  };

  if (entry.owner === RAYDIUM_CLMM_PROGRAM_ID && raw.length === 1544) {
    const ps = decodeRaydiumClmmPoolState(raw);
    const cfgRaw = rawMap[ps.amm_config];
    const cfg = cfgRaw?.b64 ? decodeRaydiumAmmConfig(base64ToBytes(cfgRaw.b64)) : null;
    const m0 = decodeMint(ps.mint0);
    const m1 = decodeMint(ps.mint1);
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
      trade_fee_ppm: cfg?.trade_fee_rate_ppm ?? null,
      protocol_fee_ppm: cfg?.protocol_fee_rate_ppm ?? null,
      fund_fee_ppm: cfg?.fund_fee_rate_ppm ?? null,
      protocol_fee_denom: 1_000_000,
      net_lp_fee_bps: cfg?.net_lp_fee_bps ?? null,
      net_lp_fee_bps_exact: cfg?.net_lp_fee_bps_exact ?? null,
      fee_config_complete: cfg !== null,
      fee_disclosure: cfg
        ? "Raydium CLMM net LP fee = trade_ppm * (1,000,000 - protocol_ppm - fund_ppm) / 100,000,000; creator_fee_rate (if enabled) is deducted separately on pool state."
        : "Raydium CLMM AmmConfig account missing in snapshot; fee fields are null/unverified.",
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
      slot: entry.slot ?? null
    };
  }

  if (entry.owner === ORCA_WHIRLPOOL_PROGRAM_ID && raw.length === 653) {
    const wp = decodeOrcaWhirlpool(raw);
    const m0 = decodeMint(wp.mint_a);
    const m1 = decodeMint(wp.mint_b);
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
      slot: entry.slot ?? null
    };
  }

  if (entry.owner === METEORA_DLMM_PROGRAM_ID && raw.length === 904) {
    const dlmm = decodeMeteoraDlmmLbPair(raw, refTsSec);
    const m0 = decodeMint(dlmm.token_x_mint);
    const m1 = decodeMint(dlmm.token_y_mint);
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
      slot: entry.slot ?? null
    };
  }

  return null;
}

/**
 * Translate Slice 1's `fixtures/mainnet_golden_snapshot.json` (`tickproof.golden_snapshot.v1`)
 * into the Worker's `SnapshotBundle` contract using our live binary RPC decoders.
 */
function convertGoldenSnapshotV1(obj: Record<string, unknown>): {
  bundle: SnapshotBundle;
  pinnedSha256: string | null;
} {
  const capturedAt =
    typeof obj.captured_at_utc === "string"
      ? obj.captured_at_utc
      : SEED_SNAPSHOT_BUNDLE.captured_at_utc;
  const refTsSec =
    typeof obj.captured_epoch_ts === "number"
      ? obj.captured_epoch_ts
      : Math.floor(Date.parse(capturedAt) / 1000);

  const cg = (obj.coingecko ?? {}) as Record<string, unknown>;
  const simple = (cg.simple_price ?? {}) as Record<string, { usd?: number; usd_24h_change?: number }>;
  const spotPrices: Record<string, number> = { ...SEED_SNAPSHOT_BUNDLE.spot_prices };
  const spotChanges: Record<string, number> = { ...SEED_SNAPSHOT_BUNDLE.spot_changes_24h };
  for (const [id, v] of Object.entries(simple)) {
    if (typeof v?.usd === "number" && Number.isFinite(v.usd)) spotPrices[id] = v.usd;
    if (typeof v?.usd_24h_change === "number" && Number.isFinite(v.usd_24h_change)) {
      spotChanges[id] = v.usd_24h_change;
    }
  }

  const rwaObj = (cg.rwa_markets ?? {}) as Record<string, Array<Record<string, unknown>>>;
  const mapRwa = (
    rows: Array<Record<string, unknown>> | undefined,
    assetClass: RwaMarketRow["asset_class"],
    chainLabel: string
  ): RwaMarketRow[] =>
    (Array.isArray(rows) ? rows : []).map((r) => {
      const id = String(r.id ?? "").toLowerCase();
      const mint = assetClass === "solana_xstock" ? (XSTOCK_ID_TO_SOLANA_MINT[id] ?? null) : null;
      const px = toNum(r.current_price) ?? 0;
      if (assetClass === "solana_xstock" && px > 0) spotPrices[id] = px;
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

  const xstocks = mapRwa(rwaObj.xstocks, "solana_xstock", "Solana Token-2022 (Backed xStock)");
  const bstocks = mapRwa(rwaObj.bstocks_evm_refs, "evm_bstock_ref", "Cross-venue EVM spot reference");
  const otherTokenized = mapRwa(
    rwaObj.other_tokenized_stock_refs,
    "other_tokenized_stock",
    "Cross-venue tokenized stock reference"
  );

  // Derivatives
  const derivObj = (cg.derivatives ?? {}) as Record<string, unknown>;
  const rawDerivList: Array<{ item: Record<string, unknown>; isRwaGroup: boolean }> = [];
  const seenKey = new Set<string>();
  for (const group of ["sol_perps", "btc_perps", "eth_perps", "rwa_perps"]) {
    const arr = derivObj[group];
    if (!Array.isArray(arr)) continue;
    for (const item of arr as Array<Record<string, unknown>>) {
      const k = `${String(item.market ?? "")}:${String(item.symbol ?? "")}`;
      if (seenKey.has(k)) continue;
      seenKey.add(k);
      rawDerivList.push({ item, isRwaGroup: group === "rwa_perps" });
    }
  }
  const derivatives: DerivRow[] = rawDerivList.map(({ item: r, isRwaGroup }) => {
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
  const derivRwaRowCount =
    toNum(derivObj.rwa_row_count) ??
    derivatives.filter((r) => r.rwa_id !== null || r.is_rwa_ref === true).length;

  const exchanges: ExchangeRow[] = (
    Array.isArray(derivObj.exchanges) ? (derivObj.exchanges as Array<Record<string, unknown>>) : []
  ).map((e) => {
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

  const rpcCtx = (obj.solana_rpc_context ?? {}) as Record<string, unknown>;
  const rent165 = toNum(rpcCtx.rent_exempt_lamports_165b) ?? REFERENCE_ATA_RENT_SPL_165B;
  const rent175 = toNum(rpcCtx.rent_exempt_lamports_175b) ?? REFERENCE_ATA_RENT_TOKEN2022_175B;
  const rawB64Map = (obj.live_rpc_raw_b64 ?? {}) as Record<string, RawB64Entry>;

  const refPxForMint = (mint: string, coinId: string | null): number | null => {
    if (mint === USDC_MINT) return spotPrices["usd-coin"] ?? 1;
    if (mint === USDT_MINT) return spotPrices.tether ?? 1;
    if (mint === WSOL_MINT) return spotPrices.solana ?? null;
    const allow = BACKED_XSTOCKS_ALLOWLIST[mint];
    if (allow && spotPrices[allow.coinId] !== undefined) return spotPrices[allow.coinId]!;
    if (coinId && spotPrices[coinId] !== undefined) return spotPrices[coinId]!;
    return null;
  };

  const pools: Record<string, PoolDetail> = { ...SEED_SNAPSHOT_BUNDLE.pools };
  let meteoraRef = SEED_SNAPSHOT_BUNDLE.meteora_reference;

  const fpList = Array.isArray(obj.flagship_pools)
    ? (obj.flagship_pools as Array<Record<string, unknown>>)
    : [];

  for (const fp of fpList) {
    const addr = String(fp.address ?? "");
    if (!addr) continue;
    const attrs = (fp.gt_attributes ?? {}) as Record<string, unknown>;
    const bt = (fp.gt_base_token ?? {}) as Record<string, unknown>;
    const qt = (fp.gt_quote_token ?? {}) as Record<string, unknown>;
    const rpc = decodePoolFromRawB64(addr, rawB64Map, refTsSec) ?? SEED_SNAPSHOT_BUNDLE.pools[addr]?.rpc_state ?? null;

    const baseAddr = String(bt.address ?? rpc?.mint0 ?? "");
    const quoteAddr = String(qt.address ?? rpc?.mint1 ?? "");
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
    const mint0 = rpc?.mint0 ?? baseAddr;
    const mint1 = rpc?.mint1 ?? quoteAddr;
    const ref0 = refPxForMint(mint0, mint0 === baseAddr ? baseCoinId : quoteCoinId);
    const ref1 = refPxForMint(mint1, mint1 === quoteAddr ? quoteCoinId : baseCoinId);

    const txH24 = ((attrs.transactions as Record<string, unknown> | undefined)?.h24 ?? null) as
      | Record<string, unknown>
      | null;
    const buyers = txH24 ? toNum(txH24.buyers) : null;
    const sellers = txH24 ? toNum(txH24.sellers) : null;
    const gtUniqueTraders = txH24 ? toNum(txH24.unique_traders) : null;
    const uniqueTraders =
      gtUniqueTraders ?? (buyers !== null || sellers !== null ? (buyers ?? 0) + (sellers ?? 0) : null);

    const reserveUsd = toNum(attrs.reserve_in_usd) ?? 0;
    const volUsd = toNum((attrs.volume_usd as Record<string, unknown> | undefined)?.h24) ?? 0;
    const priceUsd = toNum(attrs.base_token_price_usd) ?? 0;
    const createdAt = typeof attrs.pool_created_at === "string" ? attrs.pool_created_at : null;

    const hygiene = classifyPoolHygiene({
      mint0,
      mint1,
      dec0: rpc?.dec0 ?? toNum(bt.decimals),
      dec1: rpc?.dec1 ?? toNum(qt.decimals),
      vault0_raw: rpc?.vault0_raw ?? null,
      vault1_raw: rpc?.vault1_raw ?? null,
      mint0_ref_usd: ref0,
      mint1_ref_usd: ref1,
      token2022_mint0: rpc?.token2022_mint0 ?? null,
      token2022_mint1: rpc?.token2022_mint1 ?? null,
      reported_tvl_usd: reserveUsd,
      volume_24h_usd: volUsd,
      created_at_utc: createdAt,
      reference_ts_utc: capturedAt,
      unique_traders_24h: uniqueTraders
    });

    const baseMi =
      rpc?.mint0 === baseAddr
        ? rpc.token2022_mint0
        : rpc?.mint1 === baseAddr
          ? rpc.token2022_mint1
          : null;
    const quoteMi =
      rpc?.mint0 === quoteAddr
        ? rpc.token2022_mint0
        : rpc?.mint1 === quoteAddr
          ? rpc.token2022_mint1
          : null;
    const mBase = baseMi?.scaled_ui_amount?.active_multiplier ?? 1;
    const mQuote = quoteMi?.scaled_ui_amount?.active_multiplier ?? 1;
    const uiPrice =
      priceUsd > 0 && mBase > 0 ? Number((priceUsd * (mQuote / mBase)).toFixed(6)) : priceUsd;

    const rawDex = String(fp.dex ?? "raydium-clmm");
    const dexId = rawDex === "raydium_clmm" ? "raydium-clmm" : rawDex;
    const dexName =
      rpc?.protocol === "orca_whirlpool"
        ? "Orca Whirlpool"
        : rpc?.protocol === "meteora_dlmm"
          ? "Meteora DLMM"
          : "Raydium CLMM";

    const gtFeePct = toNum(attrs.pool_fee_percentage);
    const gtFeeBps = gtFeePct !== null ? Number((gtFeePct * 100).toFixed(4)) : null;

    const detail: PoolDetail = {
      address: addr,
      label: typeof fp.label === "string" ? fp.label : (fMeta?.label ?? `${String(bt.symbol ?? "?")} / ${String(qt.symbol ?? "?")}`),
      dex_id: dexId,
      dex_name: dexName,
      base_token: {
        address: baseAddr,
        symbol: String(bt.symbol ?? ""),
        name: String(bt.name ?? bt.symbol ?? ""),
        decimals: toNum(bt.decimals) ?? (mint0 === baseAddr ? (rpc?.dec0 ?? null) : (rpc?.dec1 ?? null)),
        coingecko_coin_id: baseCoinId,
        ref_price_usd: baseRef
      },
      quote_token: {
        address: quoteAddr,
        symbol: String(qt.symbol ?? ""),
        name: String(qt.name ?? qt.symbol ?? ""),
        decimals: toNum(qt.decimals) ?? (mint1 === quoteAddr ? (rpc?.dec1 ?? null) : (rpc?.dec0 ?? null)),
        coingecko_coin_id: quoteCoinId,
        ref_price_usd: quoteRef
      },
      price_usd: priceUsd,
      ui_adjusted_price_usd: uiPrice,
      reserve_in_usd: reserveUsd,
      volume_24h_usd: volUsd,
      vol_to_tvl_24h: reserveUsd > 0 ? Number((volUsd / reserveUsd).toFixed(6)) : 0,
      fee_bps_gross: rpc
        ? (rpc.meteora_dlmm?.total_fee_bps_decayed ??
            (rpc.trade_fee_ppm !== null ? Number((rpc.trade_fee_ppm / 100).toFixed(4)) : gtFeeBps))
        : gtFeeBps,
      net_lp_fee_bps: rpc?.net_lp_fee_bps ?? null,
      price_change_24h_pct: toNum((attrs.price_change_percentage as Record<string, unknown> | undefined)?.h24),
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
      is_flagship: Boolean(fMeta) || rpc?.protocol === "meteora_dlmm",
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

    if (rpc?.protocol === "meteora_dlmm") {
      meteoraRef = { pool_address: addr, label: detail.label, rpc_state: rpc };
    }
  }

  const tradesOut: Record<string, PoolTrade[]> = {};
  if (obj.trades && typeof obj.trades === "object") {
    for (const [addr, arr] of Object.entries(obj.trades as Record<string, unknown>)) {
      if (!Array.isArray(arr)) continue;
      tradesOut[addr] = (arr as Array<Record<string, unknown>>).map((t) => {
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
  }

  const ohlcvHour: Record<string, OhlcvCandle[]> = { ...SEED_SNAPSHOT_BUNDLE.ohlcv_hour };
  if (obj.ohlcv_hour && typeof obj.ohlcv_hour === "object") {
    for (const [k, v] of Object.entries(obj.ohlcv_hour as Record<string, unknown>)) {
      if (Array.isArray(v)) ohlcvHour[k] = v as OhlcvCandle[];
    }
  }
  const ohlcvDay: Record<string, OhlcvCandle[]> = { ...SEED_SNAPSHOT_BUNDLE.ohlcv_day };
  if (obj.ohlcv_day && typeof obj.ohlcv_day === "object") {
    for (const [k, v] of Object.entries(obj.ohlcv_day as Record<string, unknown>)) {
      if (Array.isArray(v)) ohlcvDay[k] = v as OhlcvCandle[];
    }
  }

  const pinnedSha256 =
    typeof obj.snapshot_sha256 === "string" && /^[a-f0-9]{64}$/i.test(obj.snapshot_sha256)
      ? obj.snapshot_sha256.toLowerCase()
      : null;

  const decodedMints: Record<string, Token2022MintInfo> = { ...(SEED_SNAPSHOT_BUNDLE.rpc_mints ?? {}) };
  for (const [addr, entry] of Object.entries(rawB64Map)) {
    if (entry.kind === "mint" && entry.b64) {
      decodedMints[addr] = decodeSplMintWithTlv(base64ToBytes(entry.b64), addr, entry.owner, refTsSec);
    }
  }

  return {
    bundle: {
      schema_version: String(obj.schema_version ?? "tickproof.golden_snapshot.v1"),
      snapshot_sha256: pinnedSha256 ?? SEED_SNAPSHOT_BUNDLE.snapshot_sha256,
      captured_at_utc: capturedAt,
      captured_epoch_ts: refTsSec,
      solana_slot: toNum(rpcCtx.slot) ?? SEED_SNAPSHOT_BUNDLE.solana_slot,
      solana_epoch: toNum(rpcCtx.epoch) ?? SEED_SNAPSHOT_BUNDLE.solana_epoch,
      rent_exempt_lamports_165b: rent165,
      rent_exempt_lamports_175b: rent175,
      note: "Loaded from verified live Mainnet golden snapshot fixture.",
      spot_prices: spotPrices,
      spot_changes_24h: spotChanges,
      pools,
      rpc_mints: decodedMints,
      ohlcv_hour: ohlcvHour,
      ohlcv_day: ohlcvDay,
      trades: tradesOut,
      rwa_xstocks: xstocks.length > 0 ? xstocks : SEED_SNAPSHOT_BUNDLE.rwa_xstocks,
      rwa_bstocks_evm_refs: bstocks.length > 0 ? bstocks : SEED_SNAPSHOT_BUNDLE.rwa_bstocks_evm_refs,
      rwa_other_tokenized_stock_refs:
        otherTokenized.length > 0
          ? otherTokenized
          : (SEED_SNAPSHOT_BUNDLE.rwa_other_tokenized_stock_refs ?? []),
      derivatives: derivatives.length > 0 ? derivatives : SEED_SNAPSHOT_BUNDLE.derivatives,
      derivatives_total_row_count: derivTotalRowCount,
      derivatives_rwa_row_count: derivRwaRowCount,
      exchanges: exchanges.length > 0 ? exchanges : SEED_SNAPSHOT_BUNDLE.exchanges,
      meteora_reference: meteoraRef
    },
    pinnedSha256
  };
}

/**
 * Runtime hook allowing `local-proxy/server.mjs` (or a fixture sync command) to overlay
 * `fixtures/mainnet_golden_snapshot.json` (either `SnapshotBundle` or Slice 1's
 * `tickproof.golden_snapshot.v1` schema) onto the active replay vault without rebuilding.
 */
export function loadExternalSnapshot(input: unknown, label = "external_fixture"): {
  loaded: boolean;
  captured_at_utc: string;
  pool_count: number;
  label: string;
  snapshot_sha256: string | null;
} {
  if (!input || typeof input !== "object") {
    return {
      loaded: false,
      captured_at_utc: activeSnapshot.captured_at_utc,
      pool_count: Object.keys(activeSnapshot.pools).length,
      label: snapshotSourceLabel,
      snapshot_sha256: cachedSha256
    };
  }
  const obj = input as Partial<SnapshotBundle> & Record<string, unknown>;

  if (obj.schema_version === "tickproof.golden_snapshot.v1" || Array.isArray(obj.flagship_pools)) {
    const converted = convertGoldenSnapshotV1(obj);
    activeSnapshot = converted.bundle;
    cachedSha256 = converted.pinnedSha256;
    snapshotSourceLabel = label;
    return {
      loaded: true,
      captured_at_utc: activeSnapshot.captured_at_utc,
      pool_count: Object.keys(activeSnapshot.pools).length,
      label,
      snapshot_sha256: cachedSha256
    };
  }

  const mergedPools: Record<string, PoolDetail> = { ...SEED_SNAPSHOT_BUNDLE.pools };
  if (obj.pools && typeof obj.pools === "object" && !Array.isArray(obj.pools)) {
    for (const [addr, detail] of Object.entries(obj.pools)) {
      if (detail && typeof detail === "object" && "address" in detail && "hygiene" in detail) {
        mergedPools[addr] = detail as PoolDetail;
      }
    }
  }

  const mergedOhlcvHour: Record<string, OhlcvCandle[]> = { ...SEED_SNAPSHOT_BUNDLE.ohlcv_hour };
  if (obj.ohlcv_hour && typeof obj.ohlcv_hour === "object") {
    for (const [k, v] of Object.entries(obj.ohlcv_hour)) {
      if (Array.isArray(v)) mergedOhlcvHour[k] = v as OhlcvCandle[];
    }
  }

  const mergedOhlcvDay: Record<string, OhlcvCandle[]> = { ...SEED_SNAPSHOT_BUNDLE.ohlcv_day };
  if (obj.ohlcv_day && typeof obj.ohlcv_day === "object") {
    for (const [k, v] of Object.entries(obj.ohlcv_day)) {
      if (Array.isArray(v)) mergedOhlcvDay[k] = v as OhlcvCandle[];
    }
  }

  const mergedTrades: Record<string, PoolTrade[]> = { ...SEED_SNAPSHOT_BUNDLE.trades };
  if (obj.trades && typeof obj.trades === "object") {
    for (const [k, v] of Object.entries(obj.trades)) {
      if (Array.isArray(v)) mergedTrades[k] = v as PoolTrade[];
    }
  }

  activeSnapshot = {
    schema_version:
      typeof obj.schema_version === "string" ? obj.schema_version : SEED_SNAPSHOT_BUNDLE.schema_version,
    captured_at_utc:
      typeof obj.captured_at_utc === "string"
        ? obj.captured_at_utc
        : SEED_SNAPSHOT_BUNDLE.captured_at_utc,
    note: typeof obj.note === "string" ? obj.note : SEED_SNAPSHOT_BUNDLE.note,
    spot_prices:
      obj.spot_prices && typeof obj.spot_prices === "object"
        ? { ...SEED_SNAPSHOT_BUNDLE.spot_prices, ...(obj.spot_prices as Record<string, number>) }
        : SEED_SNAPSHOT_BUNDLE.spot_prices,
    spot_changes_24h:
      obj.spot_changes_24h && typeof obj.spot_changes_24h === "object"
        ? { ...SEED_SNAPSHOT_BUNDLE.spot_changes_24h, ...(obj.spot_changes_24h as Record<string, number>) }
        : SEED_SNAPSHOT_BUNDLE.spot_changes_24h,
    pools: mergedPools,
    ohlcv_hour: mergedOhlcvHour,
    ohlcv_day: mergedOhlcvDay,
    trades: mergedTrades,
    rwa_xstocks:
      Array.isArray(obj.rwa_xstocks) && obj.rwa_xstocks.length > 0
        ? obj.rwa_xstocks
        : SEED_SNAPSHOT_BUNDLE.rwa_xstocks,
    rwa_bstocks_evm_refs:
      Array.isArray(obj.rwa_bstocks_evm_refs) && obj.rwa_bstocks_evm_refs.length > 0
        ? obj.rwa_bstocks_evm_refs
        : SEED_SNAPSHOT_BUNDLE.rwa_bstocks_evm_refs,
    rwa_other_tokenized_stock_refs:
      Array.isArray(obj.rwa_other_tokenized_stock_refs) && obj.rwa_other_tokenized_stock_refs.length > 0
        ? obj.rwa_other_tokenized_stock_refs
        : SEED_SNAPSHOT_BUNDLE.rwa_other_tokenized_stock_refs,
    derivatives:
      Array.isArray(obj.derivatives) && obj.derivatives.length > 0
        ? obj.derivatives
        : SEED_SNAPSHOT_BUNDLE.derivatives,
    derivatives_total_row_count:
      typeof obj.derivatives_total_row_count === "number"
        ? obj.derivatives_total_row_count
        : SEED_SNAPSHOT_BUNDLE.derivatives_total_row_count,
    derivatives_rwa_row_count:
      typeof obj.derivatives_rwa_row_count === "number"
        ? obj.derivatives_rwa_row_count
        : SEED_SNAPSHOT_BUNDLE.derivatives_rwa_row_count,
    solana_slot:
      typeof obj.solana_slot === "number" ? obj.solana_slot : SEED_SNAPSHOT_BUNDLE.solana_slot,
    solana_epoch:
      typeof obj.solana_epoch === "number" ? obj.solana_epoch : SEED_SNAPSHOT_BUNDLE.solana_epoch,
    rpc_mints: obj.rpc_mints ?? SEED_SNAPSHOT_BUNDLE.rpc_mints,
    exchanges:
      Array.isArray(obj.exchanges) && obj.exchanges.length > 0
        ? obj.exchanges
        : SEED_SNAPSHOT_BUNDLE.exchanges,
    meteora_reference: obj.meteora_reference ?? SEED_SNAPSHOT_BUNDLE.meteora_reference
  };

  cachedSha256 = null;
  snapshotSourceLabel = label;

  return {
    loaded: true,
    captured_at_utc: activeSnapshot.captured_at_utc,
    pool_count: Object.keys(activeSnapshot.pools).length,
    label,
    snapshot_sha256: null
  };
}

/**
 * Cryptographically verify `snapshot_sha256` (RFC-8785 subset JCS SHA-256 over the
 * payload without `snapshot_sha256`) before overlaying an external snapshot onto the vault.
 *
 * By default, `expectedSha256` pins trust to `SEED_SNAPSHOT_SHA256` so even a rehashed
 * untrusted payload is rejected. Pass `expectedSha256 = null` ONLY for custom test fixtures
 * that explicitly require self-consistency checking without a pinned digest.
 * Refuses missing, malformed, unpinned, or tampered payloads while retaining the active snapshot.
 */
export async function verifyAndLoadExternalSnapshot(
  input: unknown,
  label = "external_fixture",
  expectedSha256: string | null = SEED_SNAPSHOT_SHA256
): Promise<{
  loaded: boolean;
  verified: boolean;
  reason?: string;
  captured_at_utc: string;
  pool_count: number;
  label: string;
  snapshot_sha256: string | null;
}> {
  const reject = (reason: string) => ({
    loaded: false,
    verified: false,
    reason,
    captured_at_utc: activeSnapshot.captured_at_utc,
    pool_count: Object.keys(activeSnapshot.pools).length,
    label: snapshotSourceLabel,
    snapshot_sha256: cachedSha256
  });

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return reject("External snapshot input must be a JSON object.");
  }

  const obj = input as Record<string, unknown>;
  const declaredRaw = obj.snapshot_sha256;
  if (typeof declaredRaw !== "string" || !/^[a-f0-9]{64}$/i.test(declaredRaw)) {
    return reject("Missing or malformed snapshot_sha256 (expected 64-character hex SHA-256).");
  }
  const declared = declaredRaw.toLowerCase();

  const { snapshot_sha256: _stripped, ...rest } = obj;
  let computed: string;
  try {
    computed = await sha256Hex(canonicalJson(rest));
  } catch (err) {
    return reject(
      `Canonical JSON serialization failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (computed !== declared) {
    return reject(`snapshot_sha256 mismatch: expected ${declared}, computed ${computed}`);
  }

  if (expectedSha256 !== null) {
    const pinned = typeof expectedSha256 === "string" ? expectedSha256.trim().toLowerCase() : "";
    if (!/^[a-f0-9]{64}$/.test(pinned)) {
      return reject(
        "Malformed expectedSha256 pin (expected 64-character hex SHA-256 or explicit null)."
      );
    }
    if (computed !== pinned) {
      return reject(`snapshot_sha256 pin mismatch: expected pinned ${pinned}, computed ${computed}`);
    }
  }

  const res = loadExternalSnapshot(input, label);
  if (res.loaded) {
    cachedSha256 = declared;
  }
  return {
    ...res,
    verified: res.loaded,
    snapshot_sha256: res.loaded ? declared : res.snapshot_sha256
  };
}
