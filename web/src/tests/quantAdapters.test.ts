import { describe, expect, it, vi } from "vitest";
import { BACKED_XSTOCKS_CATALOG } from "@tickproof/quant";
import {
  buildCanonicalReceipt,
  computeCpmmSanityQuote,
  computeHedgeBandAndCarry,
  computePoolXstockBasis,
  computeSingleTickImpact,
  computeSpyxComparison,
  evaluateSimulatedHygiene,
  resolveFeeBreakdown,
  resolvePoolHumanLiquidity,
  runRangeLvrSimulation,
  sortCandlesAsc
} from "../lib/quantAdapters";
import {
  isAbortError,
  isValidSolanaBase58,
  resolveApiBaseUrl,
  tickproofApi,
  TickProofApiError
} from "../api/client";
import {
  ALL_FLAGSHIP_POOL_ADDRESSES,
  NAV_TABS,
  POOL_ADDRESSES,
  TOKEN2022_TLV_NAMES,
  XSTOCK_POOL_LIST
} from "../lib/constants";
import { formatBps, formatCompactUsd, formatPct, truncateAddress } from "../lib/format";
import { evaluateReceiptMemoMatch } from "../components/ReceiptDrawer";
import { resolveFlagPillClass } from "../components/HygieneBadge";
import { getNullCrossoverLabel } from "../views/CrossPoolCompareView";
import type { OhlcvCandle, PoolDetail } from "../types/api";

function makeSpyxPool(is10Bps: boolean): PoolDetail {
  return {
    address: is10Bps ? POOL_ADDRESSES.SPYX_10BPS : POOL_ADDRESSES.SPYX_1BPS,
    label: is10Bps ? "SPYx / USDC (10 bps)" : "SPYx / USDC (1 bps)",
    dex_id: "raydium-clmm",
    dex_name: "Raydium CLMM",
    base_token: {
      address: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
      symbol: "SPYx",
      name: "SP500 xStock",
      decimals: 8,
      coingecko_coin_id: "sp500-xstock",
      ref_price_usd: 725.28
    },
    quote_token: {
      address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      symbol: "USDC",
      name: "USD Coin",
      decimals: 6,
      coingecko_coin_id: "usd-coin",
      ref_price_usd: 1.0
    },
    price_usd: is10Bps ? 730.705006 : 730.272935,
    ui_adjusted_price_usd: 725.284,
    reserve_in_usd: is10Bps ? 1_929_000 : 239_400,
    volume_24h_usd: is10Bps ? 535_500 : 2_633_000,
    vol_to_tvl_24h: is10Bps ? 535_500 / 1_929_000 : 2_633_000 / 239_400,
    fee_bps_gross: is10Bps ? 10 : 1,
    net_lp_fee_bps: is10Bps ? 8.4 : 0.84,
    price_change_24h_pct: 0.42,
    created_at_utc: "2025-07-01T00:00:00Z",
    transactions_24h: { buys: 400, sells: 380, buyers: 120, sellers: 110 },
    hygiene_status: "ISSUER_REGULATED_RWA",
    hygiene_flags: ["Q6_ISSUER_REGULATED_RWA"],
    scaled_ui_multiplier: 1.007474126658766,
    is_flagship: true,
    category: "xstock",
    gt_pool_fee_percentage: is10Bps ? 0.1 : 0.01,
    fdv_usd: null,
    market_cap_usd: null,
    cg_spot_ref_usd: 725.28,
    raw_basis_bps: 74.8,
    true_ui_basis_bps: 0.06,
    phantom_basis_bps: 74.7413,
    hygiene: {
      status: "ISSUER_REGULATED_RWA",
      tradable: true,
      both_ref_priced: true,
      reference_ts_utc: "2026-12-05T13:51:00Z",
      age_days: 522,
      trusted_tvl_usd: is10Bps ? 1_929_000 : 239_400,
      reported_tvl_usd: is10Bps ? 1_929_000 : 239_400,
      inflation_ratio: 1.0,
      vol_to_tvl_24h: is10Bps ? 0.2776 : 10.9983,
      non_anchor_vault_supply_share: 0.05,
      unique_traders_24h: 230,
      is_reversed_orientation: false,
      is_allowlisted_xstock: true,
      allowlisted_symbols: ["SPYx"],
      flags: [
        {
          code: "Q6_ISSUER_REGULATED_RWA",
          severity: "INFO",
          message: "Backed Finance xStock allowlist"
        }
      ],
      summary: "Regulated Token-2022 RWA"
    },
    rpc_state: {
      protocol: "raydium_clmm",
      program_id: "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
      discriminator_hex: "f7ede3f5d7c3de46",
      account_bytes: 1544,
      amm_config: is10Bps
        ? "DrdecJVzkaRsf1TQu1g7iFncaokikVTHqpzPjenjRySY"
        : "9iFER3bpjf1PTTCQCfTRu17EJgvsxo9pVyA9QWwEuX4x",
      sqrt_price_x64: "49862467679215499679",
      active_liquidity_raw: is10Bps ? "4280975837197" : "3791045828739",
      tick_current: 19860,
      tick_spacing: is10Bps ? 10 : 1,
      trade_fee_ppm: is10Bps ? 1000 : 100,
      protocol_fee_ppm: 120_000,
      fund_fee_ppm: 40_000,
      protocol_fee_denom: 1_000_000,
      net_lp_fee_bps: is10Bps ? 8.4 : 0.84,
      net_lp_fee_bps_exact: is10Bps ? "8.4" : "0.84",
      fee_disclosure: "Raydium CLMM",
      mint0: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
      mint1: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      dec0: 8,
      dec1: 6,
      vault0: null,
      vault1: null,
      vault0_raw: "129427599099",
      vault1_raw: "980000000000",
      token2022_mint0: {
        mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
        owner_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
        is_token_2022: true,
        byte_length: 410,
        mint_authority: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS",
        freeze_authority: "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs",
        supply_raw: "2500000000000",
        decimals: 8,
        is_initialized: true,
        account_type_at_165: 1,
        tlv_offset: 166,
        all_tlv_types: [18, 12, 6, 25, 26, 4, 14, 19],
        transfer_fee_config: null,
        permanent_delegate: null,
        transfer_hook: null,
        scaled_ui_amount: {
          tlv_type: 25,
          byte_length: 56,
          authority: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS",
          multiplier: 1.0057321559499792,
          new_multiplier_effective_timestamp: "1793454300",
          new_multiplier: 1.007474126658766,
          active_multiplier: 1.007474126658766,
          phantom_premium_bps: 74.7413,
          reference_ts_sec: 1796478660,
          disclosure: "Last 2 multipliers stored"
        },
        pausable: {
          tlv_type: 26,
          byte_length: 33,
          authority: "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs",
          paused: false
        }
      },
      token2022_mint1: null,
      implied_raw_price_0_in_1: is10Bps ? 730.705006 : 730.272935,
      implied_ui_price_0_in_1: 725.284,
      is_reversed_orientation: false,
      constant_active_l_disclosure: "Single tick band",
      slot: 477834448
    }
  };
}

describe("TickProof Web Config & Guardrails", () => {
  it("enforces strictly 4 navigation views (BR-02 / CP-05)", () => {
    expect(NAV_TABS).toHaveLength(4);
    expect(NAV_TABS.map((t) => t.id)).toEqual(["range", "compare", "rwa", "firewall"]);
  });

  it("registers all 9 flagship pools including Meteora DLMM and MONERO spoof", () => {
    expect(ALL_FLAGSHIP_POOL_ADDRESSES).toHaveLength(9);
    for (const addr of ALL_FLAGSHIP_POOL_ADDRESSES) {
      expect(isValidSolanaBase58(addr)).toBe(true);
    }
  });

  it("routes browser API calls exclusively through proxy base URL (zero direct upstream)", () => {
    const base = resolveApiBaseUrl("https://tickproof-edge.example.workers.dev/");
    expect(base).toBe("https://tickproof-edge.example.workers.dev");
    const icon = tickproofApi.getActionIconUrl(POOL_ADDRESSES.SPYX_10BPS);
    expect(icon).toContain("/api/actions/icon/");
    expect(icon).not.toContain("coingecko.com");
    expect(icon).not.toContain("jup.ag");
  });
});

describe("@tickproof/quant Web Adapters", () => {
  it("sorts descending GeckoTerminal OHLCV candles ascending", () => {
    const desc: OhlcvCandle[] = [
      [300, 10, 11, 9, 10.5, 1000],
      [100, 9.5, 10, 9, 9.8, 500],
      [200, 9.8, 10.2, 9.7, 10.0, 800]
    ];
    const asc = sortCandlesAsc(desc);
    expect(asc.map((c) => c[0])).toEqual([100, 200, 300]);
  });

  it("reproduces SPYx/USDC 3-level yield trap & full net APR sign flip at 13:51Z benchmark", () => {
    const p10 = makeSpyxPool(true);
    const p1 = makeSpyxPool(false);
    const cmp = computeSpyxComparison({
      pool10: p10,
      pool1: p1,
      mode: "benchmark_1351z",
      depositUsd: 10_000,
      rangeHalfPct: 3.7,
      sigmaAnnualPct: 18
    });

    expect(cmp.level0Ratio1Over10).toBeCloseTo(39.62, 1);
    expect(cmp.level1Ratio1Over10).toBeCloseTo(3.96, 1);
    expect(cmp.level2Ratio10Over1).toBeCloseTo(1.801, 2);
    expect(cmp.pool10.netAprPct).toBeCloseTo(15.7, 1);
    expect(cmp.pool1.netAprPct).toBeCloseTo(-1.16, 1);
    expect(cmp.signFlipActive).toBe(true);
    expect(cmp.mmrRatio1Over10).toBeCloseTo(8.87, 1);
  });

  it("verifies SPYx ScaledUiAmount exact USD invariance (diff == 0) and prevents double counting", () => {
    const p10 = makeSpyxPool(true);
    const basis = computePoolXstockBasis(p10);
    expect(basis.phantomDividendBps).toBeCloseTo(74.7413, 3);
    expect(basis.invariance).not.toBeNull();
    expect(Number(basis.invariance!.invariantDiffExact)).toBe(0);
    expect(basis.invariance!.doubleCountErrUsd).toBeGreaterThan(7000);
  });

  it("escalates SPYx deterministically to PAUSED_MINT_HALT under simulated TLV 26 pause", () => {
    const p10 = makeSpyxPool(true);
    const normal = evaluateSimulatedHygiene(p10, false);
    const halted = evaluateSimulatedHygiene(p10, true);
    expect(normal.status).toBe("ISSUER_REGULATED_RWA");
    expect(normal.blockExecution).toBe(false);
    expect(halted.status).toBe("PAUSED_MINT_HALT");
    expect(halted.blockExecution).toBe(true);
    expect(halted.flags).toContain("Q7_PAUSED_MINT_HALT");
  });

  it("runs Meteora DLMM exact fee breakdown with base + variable decay", () => {
    const p = makeSpyxPool(true);
    p.rpc_state!.protocol = "meteora_dlmm";
    p.rpc_state!.meteora_dlmm = {
      base_factor: 10000,
      filter_period: 30,
      decay_period: 600,
      reduction_factor: 5000,
      variable_fee_control: 40000,
      max_volatility_accumulator: 350000,
      min_bin_id: -43690,
      max_bin_id: 43690,
      protocol_share_bps: 1000,
      base_fee_power_factor: 0,
      volatility_accumulator: 30024,
      volatility_accumulator_decayed: 30024,
      volatility_reference: 24,
      index_reference: -2913,
      last_update_timestamp: "1796485954",
      active_id: -2916,
      bin_step: 10,
      pair_type: 0,
      status: 0,
      base_fee_bps: 10,
      variable_fee_bps_raw: 0.36058,
      variable_fee_bps_decayed: 0.36058,
      total_fee_bps_decayed: 10.36058,
      net_lp_fee_bps_exact: "9.324522"
    };
    const active = resolveFeeBreakdown(p, 0);
    const decayed = resolveFeeBreakdown(p, 650);
    expect(active.netLpFeeBps).toBeCloseTo(9.324522, 6);
    expect(decayed.netLpFeeBps).toBeCloseTo(9.0, 6);
  });

  it("computes range replay, Whalley-Wilmott band, CPMM sanity & exact 86B SPL Memo v2 receipt", async () => {
    const p10 = makeSpyxPool(true);
    const liq = resolvePoolHumanLiquidity(p10);
    expect(liq.isExactRpcActiveL).toBe(true);
    expect(liq.liquidityHuman).toBeCloseTo(428097.5837, 2);

    const candles: OhlcvCandle[] = Array.from({ length: 24 }, (_, i) => [
      1796400000 + i * 3600,
      730 + Math.sin(i / 4) * 2,
      732 + Math.sin(i / 4) * 2,
      728 + Math.sin(i / 4) * 2,
      730.5 + Math.cos(i / 4) * 1.5,
      25_000
    ]);
    const sim = runRangeLvrSimulation({
      pool: p10,
      candles,
      timeframe: "hour",
      depositUsd: 100_000,
      lowerPct: -5,
      upperPct: 5,
      applyDilution: true
    });
    expect(sim.dilutedSharePct).toBeLessThan(sim.naiveSharePct);
    expect(sim.replay.barCount).toBe(24);

    const hedge = computeHedgeBandAndCarry({
      lpCapitalUsd: 100_000,
      spotUsd: 55,
      rangeHalfPct: 5,
      fundingRatePctPerPeriod: 0.008875,
      intervalHours: 8,
      costBpsOneWay: 5,
      riskAversionLambda: 0.0005,
      borrowCostAprPct: 0,
      unmappedCadence: false
    });
    expect(hedge.grossSimpleAprPct).toBeCloseTo(9.718125, 4);
    expect(hedge.grossCompoundedApyPct).toBeCloseTo(10.2055, 3);
    expect(hedge.deltaHalfWidthBase).toBeGreaterThan(0);

    const cpmm = computeCpmmSanityQuote({ pool: p10, tradeSizeUsd: 10_000, grossFeeBps: 10 });
    expect(cpmm.totalBps).toBeGreaterThan(10);

    const receipt = await buildCanonicalReceipt(
      { b: 2, a: "tickproof", pool: POOL_ADDRESSES.SPYX_10BPS },
      POOL_ADDRESSES.SPYX_10BPS
    );
    expect(receipt.canonicalJson).toBe(
      `{"a":"tickproof","b":2,"pool":"${POOL_ADDRESSES.SPYX_10BPS}"}`
    );
    expect(receipt.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.memoByteLength).toBe(86);
    expect(new TextEncoder().encode(receipt.memo).length).toBe(86);
  });

  it("formats tabular strings cleanly without NaN", () => {
    expect(formatCompactUsd(1_776_460_783)).toBe("$1.776B");
    expect(formatPct(15.7, 2, true)).toBe("+15.70%");
    expect(formatBps(-7.88, 2, true)).toBe("-7.88 bps");
    expect(truncateAddress(POOL_ADDRESSES.SPYX_10BPS, 6, 4)).toBe("6truu3…nDDE");
    expect(formatPct(null)).toBe("—");
  });

  it("aligns XSTOCK_POOL_LIST mints 1-for-1 with BACKED_XSTOCKS_CATALOG and marks QQQx hasDailyOhlcv=true (P0-09)", () => {
    const catalogEntries = Object.values(BACKED_XSTOCKS_CATALOG);
    expect(XSTOCK_POOL_LIST).toHaveLength(catalogEntries.length);
    for (const item of XSTOCK_POOL_LIST) {
      const canonical = BACKED_XSTOCKS_CATALOG[item.mintAddress];
      expect(canonical).toBeDefined();
      expect(item.symbol).toBe(canonical!.symbol);
      expect(item.name).toBe(canonical!.name);
      expect(item.coinGeckoId).toBe(canonical!.coinGeckoId);
    }
    const crcl = XSTOCK_POOL_LIST.find((x) => x.symbol === "CRCLx");
    expect(crcl?.mintAddress).toBe("XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1");
    const qqq = XSTOCK_POOL_LIST.find((x) => x.symbol === "QQQx");
    expect(qqq?.hasDailyOhlcv).toBe(true);
  });

  it("maps SPL Token-2022 TLV discriminants 3 (MintCloseAuthority) and 4 (ConfidentialTransferMint 65B) accurately (P0-08)", () => {
    expect(TOKEN2022_TLV_NAMES[3]).toBeDefined();
    expect(TOKEN2022_TLV_NAMES[3]!.name).toBe("MintCloseAuthority");
    expect(TOKEN2022_TLV_NAMES[3]!.bytesHint).toBe("32B");
    expect(TOKEN2022_TLV_NAMES[4]).toBeDefined();
    expect(TOKEN2022_TLV_NAMES[4]!.name).toBe("ConfidentialTransferMint");
    expect(TOKEN2022_TLV_NAMES[4]!.bytesHint).toBe("65B");
  });

  it("decouples Meteora DLMM TVL-proportional fee dilution from honest single-tick localDepthA and withholds synthetic Sharpe/PSR (P0-10 / RedTeam FLAW-01)", () => {
    const dlmm = makeSpyxPool(true);
    dlmm.address = POOL_ADDRESSES.METEORA_SOL_USDC;
    dlmm.label = "SOL / USDC · DLMM bin10";
    dlmm.dex_id = "meteora-dlmm";
    dlmm.dex_name = "Meteora DLMM";
    dlmm.category = "crypto";
    dlmm.price_usd = 54.2377;
    dlmm.reserve_in_usd = 2_279_845.86;
    dlmm.volume_24h_usd = 10_175_000;
    dlmm.fee_bps_gross = 10.36058;
    dlmm.net_lp_fee_bps = 9.324522;
    dlmm.rpc_state!.protocol = "meteora_dlmm";
    dlmm.rpc_state!.active_liquidity_raw = "0";
    dlmm.rpc_state!.meteora_dlmm = {
      base_factor: 10000,
      filter_period: 30,
      decay_period: 600,
      reduction_factor: 5000,
      variable_fee_control: 40000,
      max_volatility_accumulator: 350000,
      min_bin_id: -43690,
      max_bin_id: 43690,
      protocol_share_bps: 1000,
      base_fee_power_factor: 0,
      volatility_accumulator: 30024,
      volatility_accumulator_decayed: 30024,
      volatility_reference: 24,
      index_reference: -2913,
      last_update_timestamp: "1796485954",
      active_id: -2916,
      bin_step: 10,
      pair_type: 0,
      status: 0,
      base_fee_bps: 10,
      variable_fee_bps_raw: 0.36058,
      variable_fee_bps_decayed: 0.36058,
      total_fee_bps_decayed: 10.36058,
      net_lp_fee_bps_exact: "9.324522"
    };

    const simA = runRangeLvrSimulation({
      pool: dlmm,
      candles: [],
      timeframe: "hour",
      depositUsd: 100_000,
      lowerPct: -5,
      upperPct: 5,
      applyDilution: true
    });
    const simB = runRangeLvrSimulation({
      pool: dlmm,
      candles: [],
      timeframe: "hour",
      depositUsd: 100_000,
      lowerPct: -5,
      upperPct: 5,
      applyDilution: true
    });

    // Honest TVL-proportional dilution: 100k / (2,279,845.86 + 100k) ≈ 4.202%, Fee APR ≈ 145.51% (NOT 2,215%!)
    expect(simA.usedSyntheticSnapshotBar).toBe(true);
    expect(simA.dilutedSharePct).toBeCloseTo(4.20195, 2);
    expect(simA.replay.feeAprPct.toNumber()).toBeCloseTo(145.514, 1);
    expect(simA.replay.feeAprPct.toNumber()).toBeLessThan(200);
    expect(simA.feeDilutionDisclosure).toContain("TVL-proportional DLMM share");

    // Deterministic synthetic timestamp anchored to reference_ts_utc (no Date.now() drift, P1-06)
    expect(simA.replay.equityCurve[0]!.timestampSec).toBe(simB.replay.equityCurve[0]!.timestampSec);
    const refSec = Math.floor(Date.parse(dlmm.hygiene.reference_ts_utc) / 1000);
    expect(simA.replay.equityCurve[simA.replay.equityCurve.length - 1]!.timestampSec).toBe(refSec);

    // Synthetic flat snapshot bars MUST withhold Sharpe, Sortino & PSR
    expect(simA.riskMetrics.sharpePerPeriod).toBeNull();
    expect(simA.riskMetrics.sharpeAnnualized).toBeNull();
    expect(simA.riskMetrics.sortinoAnnualized).toBeNull();
    expect(simA.psrProbPct).toBeNull();

    // RedTeam FLAW-01: computeSingleTickImpact keeps localDepthA honest at TVL / 2 (~$1.14M, NOT $46.13M!)
    const impact = computeSingleTickImpact({
      pool: dlmm,
      tradeSizeUsd: 50_000,
      userShareFrac: simA.dilutedSharePct / 100,
      grossFeeBps: simA.feeInfo.grossFeeBps,
      netLpFeeBps: simA.feeInfo.netLpFeeBps,
      liquidityHumanStr: simA.liquidityInfo.liquidityHumanStr
    });
    expect(impact.mode).toBe("dlmm_bin_approx");
    expect(impact.localDepthAUsd).toBeCloseTo(2_279_845.86 / 2, 0);
    expect(impact.localDepthAUsd).toBeLessThan(2_000_000);
    // deltaSqrtPricePct uses grossFeeRate (trader pays gross fee, not net LP fee, P1-06)
    const expectedDeltaSqrtPct =
      ((50_000 * (1 - simA.feeInfo.grossFeeBps / 10_000)) / impact.localDepthAUsd) * 100;
    expect(impact.deltaSqrtPricePct).toBeCloseTo(expectedDeltaSqrtPct, 8);
  });

  it("includes ScaledUiAmount m0 in evaluateSimulatedHygiene v0Usd and tolerates partial-null vault0_raw without false quarantine (P0-05 / P1-04)", () => {
    const spyx = makeSpyxPool(true);
    const dec = evaluateSimulatedHygiene(spyx, false);
    const expectedV0Usd =
      (129427599099 / 1e8) * 1.007474126658766 * 725.28;
    const expectedV1Usd = 980_000_000_000 / 1e6;
    expect(dec.refVaultTotalUsd).not.toBeNull();
    expect(dec.refVaultTotalUsd!.toNumber()).toBeCloseTo(expectedV0Usd + expectedV1Usd, 2);

    // Partial-null RPC vault on asymmetric dual-ref Orca SOL/USDC must NOT throw or false-quarantine
    const orca = makeSpyxPool(true);
    orca.address = POOL_ADDRESSES.ORCA_SOL_USDC;
    orca.label = "SOL / USDC · 4 bps";
    orca.category = "crypto";
    orca.base_token = {
      address: "So11111111111111111111111111111111111111112",
      symbol: "SOL",
      name: "Wrapped SOL",
      decimals: 9,
      coingecko_coin_id: "solana",
      ref_price_usd: 54.5
    };
    orca.reserve_in_usd = 12_840_000;
    orca.volume_24h_usd = 45_000_000;
    orca.hygiene_status = "VERIFIED";
    orca.hygiene_flags = [];
    orca.scaled_ui_multiplier = null;
    orca.hygiene.both_ref_priced = true;
    orca.hygiene.is_allowlisted_xstock = false;
    orca.hygiene.unique_traders_24h = 4200;
    orca.rpc_state!.protocol = "orca_whirlpool";
    orca.rpc_state!.mint0 = "So11111111111111111111111111111111111111112";
    orca.rpc_state!.dec0 = 9;
    orca.rpc_state!.vault0_raw = null;
    orca.rpc_state!.vault1_raw = "1045000000000"; // $1.045M USDC (only 8% of $12.84M TVL)
    orca.rpc_state!.token2022_mint0 = null;

    const orcaDecision = evaluateSimulatedHygiene(orca, false);
    expect(orcaDecision.status).toBe("VERIFIED");
    expect(orcaDecision.blockExecution).toBe(false);
    expect(orcaDecision.refVaultTotalUsd).toBeNull();
  });

  it("resolves reversed xStock orientation (mint1 === xStock) and exposes exact ui_floor dust on NVDAx (P0-11 / P1-04)", () => {
    const nvdax = makeSpyxPool(true);
    nvdax.address = POOL_ADDRESSES.NVDAX_10BPS;
    nvdax.base_token = {
      address: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
      symbol: "NVDAx",
      name: "NVIDIA xStock",
      decimals: 8,
      coingecko_coin_id: "nvidia-xstock",
      ref_price_usd: 132.0
    };
    nvdax.price_usd = 132.51847843633297;
    nvdax.cg_spot_ref_usd = 132.0;
    nvdax.scaled_ui_multiplier = 1.0028200945446666;

    const nvdaMintInfo = {
      ...nvdax.rpc_state!.token2022_mint0!,
      mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
      scaled_ui_amount: {
        ...nvdax.rpc_state!.token2022_mint0!.scaled_ui_amount!,
        active_multiplier: 1.0028200945446666,
        new_multiplier: 1.0028200945446666
      },
      pausable: {
        ...nvdax.rpc_state!.token2022_mint0!.pausable!,
        paused: true
      }
    };

    // Reversed on-chain layout: mint0 = USDC, mint1 = NVDAx
    nvdax.rpc_state!.mint0 = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    nvdax.rpc_state!.mint1 = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
    nvdax.rpc_state!.dec0 = 6;
    nvdax.rpc_state!.dec1 = 8;
    nvdax.rpc_state!.vault0_raw = "980000000000";
    nvdax.rpc_state!.vault1_raw = "1502037095873";
    nvdax.rpc_state!.token2022_mint0 = null;
    nvdax.rpc_state!.token2022_mint1 = nvdaMintInfo;
    nvdax.rpc_state!.is_reversed_orientation = true;

    const basis = computePoolXstockBasis(nvdax);
    expect(basis.activeMultiplier).toBeCloseTo(1.0028200945446666, 12);
    expect(basis.phantomDividendBps).toBeCloseTo(28.200945, 4);
    expect(basis.paused).toBe(true);
    expect(basis.invariance).not.toBeNull();
    expect(basis.invariance!.vaultSlotLabel).toBe("Vault1");
    expect(basis.invariance!.invariantDiffExact).toBe("0.000000000000");
    expect(basis.invariance!.usdFromRaw).toBeGreaterThan(1_990_476.705);
    expect(basis.invariance!.usdFromUiFloored).toBeLessThan(1_990_476.705);
    expect(basis.invariance!.floorDustDiffUsd).toBeCloseTo(0.000001266366749, 12);
  });

  it("classifies externally aborted requests as ABORTED (status 0) and forwards receipt_sha256 in postAttestBlink (P0-11 / P1-02)", async () => {
    const controller = new AbortController();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce((_url, init) => {
      return new Promise((_resolve, reject) => {
        const sig = init?.signal;
        const fail = () => reject(new DOMException("Aborted", "AbortError"));
        if (sig?.aborted) fail();
        else sig?.addEventListener("abort", fail, { once: true });
      });
    });

    const pending = tickproofApi.getHealth({ signal: controller.signal });
    controller.abort();
    let caught: unknown = null;
    try {
      await pending;
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(TickProofApiError);
    expect(isAbortError(caught)).toBe(true);
    expect((caught as TickProofApiError).status).toBe(0);

    const sampleHash = "A".repeat(64);
    let capturedBody = "";
    fetchSpy.mockImplementationOnce(async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          type: "transaction",
          transaction: "AAAA",
          message: "ok",
          memo: `TICKPROOF:v1:${sampleHash.toLowerCase()}:6truu3rZ`,
          memo_bytes: 86,
          receipt_sha256: sampleHash.toLowerCase(),
          server_pool_receipt_sha256: "b".repeat(64),
          attestation_scope: "view_receipt",
          cluster: "devnet",
          blockhash_source: "offline_fallback"
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const resp = await tickproofApi.postAttestBlink(
      POOL_ADDRESSES.SPYX_10BPS,
      "11111111111111111111111111111112",
      "devnet",
      false,
      undefined,
      sampleHash
    );
    expect(JSON.parse(capturedBody)).toEqual({
      account: "11111111111111111111111111111112",
      receipt_sha256: sampleHash.toLowerCase()
    });
    expect(resp.attestation_scope).toBe("view_receipt");
    expect(resp.receipt_sha256).toBe(sampleHash.toLowerCase());
    fetchSpy.mockRestore();
  });

  it("verifies exact 86B SPL Memo v2 parity (txResult.memo === computed.memo) and flags mismatches", () => {
    const hash = "a".repeat(64);
    const memo = `TICKPROOF:v1:${hash}:6truu3rZ`;
    const computed = { sha256Hex: hash, memo, memoByteLength: 86 };

    expect(
      evaluateReceiptMemoMatch(
        { receipt_sha256: hash, memo, memo_bytes: 86, attestation_scope: "view_receipt" },
        computed
      )
    ).toBe("exact_match");

    // Same receipt_sha256 field but altered memo prefix or byte count MUST flag memo_mismatch
    expect(
      evaluateReceiptMemoMatch(
        {
          receipt_sha256: hash,
          memo: `TICKPROOF:v1:${hash}:4pCZCVEi`,
          memo_bytes: 86,
          attestation_scope: "view_receipt"
        },
        computed
      )
    ).toBe("memo_mismatch");
    expect(
      evaluateReceiptMemoMatch(
        { receipt_sha256: hash, memo, memo_bytes: 85, attestation_scope: "view_receipt" },
        computed
      )
    ).toBe("memo_mismatch");

    // Distinct hash with pool_state scope vs unexpected view_receipt hash mismatch
    expect(
      evaluateReceiptMemoMatch(
        {
          receipt_sha256: "b".repeat(64),
          memo: `TICKPROOF:v1:${"b".repeat(64)}:6truu3rZ`,
          memo_bytes: 86,
          attestation_scope: "pool_state"
        },
        computed
      )
    ).toBe("pool_state_only");
    expect(
      evaluateReceiptMemoMatch(
        {
          receipt_sha256: "b".repeat(64),
          memo: `TICKPROOF:v1:${"b".repeat(64)}:6truu3rZ`,
          memo_bytes: 86,
          attestation_scope: "view_receipt"
        },
        computed
      )
    ).toBe("hash_mismatch");
  });

  it("labels null CLMM crossover honestly when 1 bps pool strictly dominates (f1 < f10 && A1 >= A10)", () => {
    const p10 = makeSpyxPool(true);
    const p1 = makeSpyxPool(false);
    // Make 1 bps active liquidity greater than 10 bps so no finite crossover exists
    p1.rpc_state!.active_liquidity_raw = "6000000000000";
    p10.rpc_state!.active_liquidity_raw = "4000000000000";
    const cmp = computeSpyxComparison({
      pool10: p10,
      pool1: p1,
      mode: "live_rpc",
      depositUsd: 10_000,
      rangeHalfPct: 3.7,
      sigmaAnnualPct: 18
    });
    expect(cmp.crossoverUsd).toBeNull();
    expect(getNullCrossoverLabel(cmp.pool1, cmp.pool10)).toBe("1 bps dominates");

    expect(
      getNullCrossoverLabel(
        { grossFeeBps: 1, localQuoteDepthUsd: 100_000 },
        { grossFeeBps: 10, localQuoteDepthUsd: 100_000 }
      )
    ).toBe("1 bps dominates");
    expect(
      getNullCrossoverLabel(
        { grossFeeBps: 10, localQuoteDepthUsd: 100_000 },
        { grossFeeBps: 1, localQuoteDepthUsd: 120_000 }
      )
    ).toBe("10 bps dominates");
    expect(
      getNullCrossoverLabel(
        { grossFeeBps: 10, localQuoteDepthUsd: 100_000 },
        { grossFeeBps: 10, localQuoteDepthUsd: 100_000 }
      )
    ).toBe("Parity (no cross)");
  });

  it("renders CRITICAL rose styling for Q4_LOW_UNIQUE_TRADERS when severity is CRITICAL and amber when WARN", () => {
    const critCls = resolveFlagPillClass("Q4_LOW_UNIQUE_TRADERS", "CRITICAL");
    expect(critCls).toContain("bg-[#31121D]");
    expect(critCls).toContain("text-[#FDA4AF]");
    expect(critCls).toContain("border-[#F43F5E]");

    const warnCls = resolveFlagPillClass("Q4_LOW_UNIQUE_TRADERS", "WARN");
    expect(warnCls).toContain("bg-[#2C200C]");
    expect(warnCls).toContain("text-[#FBBF24]");

    const defaultCls = resolveFlagPillClass("Q4_LOW_UNIQUE_TRADERS");
    expect(defaultCls).toContain("bg-[#2C200C]");

    const rwaCls = resolveFlagPillClass("Q6_ISSUER_REGULATED_RWA", "INFO");
    expect(rwaCls).toContain("bg-[#2C200C]");
    expect(rwaCls).toContain("text-[#FBBF24]");
  });
});
