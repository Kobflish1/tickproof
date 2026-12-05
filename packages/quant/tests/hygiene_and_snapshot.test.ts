import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BACKED_XSTOCKS_ALLOWLIST,
  BACKED_XSTOCKS_CATALOG,
  CANONICAL_USDC_MINT,
  CANONICAL_WSOL_MINT,
  D,
  TRUSTED_REF_MINTS,
  canonicalReceiptSha256,
  classifyPoolHygiene,
  meteoraDlmmFeeBps,
  nyseWeekendGapRisk,
  orcaWhirlpoolNetLpFeeBps,
  poolLiquidityRawToHuman,
  raydiumClmmNetLpFeeBps,
  resolvePoolOrientation,
  sqrtPriceX64ToHumanPrice,
  token2022UiAmountFloor,
  vaultUsdInvarianceCheck,
  type OhlcvCandle,
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_PATH = path.resolve(__dirname, "../../../fixtures/mainnet_golden_snapshot.json");

describe("hygiene.ts — G03 zero-false-positive anti-spoofing hierarchy (BR-03, BR-13, CP-03)", () => {
  it("keeps Backed xStocks allowlist strictly Solana Token-2022 (zero bStocks)", () => {
    expect(BACKED_XSTOCKS_ALLOWLIST.size).toBe(5);
    for (const meta of Object.values(BACKED_XSTOCKS_CATALOG)) {
      expect(meta.chain).toBe("solana");
      expect(meta.tokenProgram).toBe("token-2022");
      expect(meta.coinGeckoId.toLowerCase()).not.toContain("bstock");
      expect(meta.symbol.toLowerCase()).not.toContain("bstock");
      expect(TRUSTED_REF_MINTS.has(meta.mint)).toBe(true);
    }
  });

  it("quarantines golden MONERO/SOL spoof with Q1..Q5 despite null mint & freeze authorities", () => {
    const decision = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: "4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ",
      poolKind: "CLMM",
      reportedTvlUsd: "1816187718.7605",
      vol24hUsd: "3073471.3328",
      createdAtUtc: "2026-12-03T14:30:19Z",
      referenceTsUtc: "2026-12-05T15:00:00Z",
      vault0RefUsd: new D("3.991070538").mul("55.222976"),
      vault1RefUsd: null,
      uniqueTraders24h: 9,
      buyers24h: 8,
      otherVaultRaw: "6488331817336",
      otherSupplyRaw: "6500330875921",
      hasIssuerControls: false,
      isPaused: false,
    });
    expect(decision.status).toBe("QUARANTINED");
    expect(decision.blockExecution).toBe(true);
    expect(decision.bothRefPriced).toBe(false);
    expect(decision.flags).toEqual([
      "Q1_ANCHOR_RESERVE_INFLATION",
      "Q2_VOL_TVL_ANOMALY",
      "Q3_IMMATURE_HIGH_TVL",
      "Q4_LOW_UNIQUE_TRADERS",
      "Q5_SINGLE_VAULT_SUPPLY_CONC",
    ]);
    expect(decision.inflationRatio!.gt(4_120_000)).toBe(true);
    expect(decision.singleVaultSupplyShare!.gt(new D("0.998"))).toBe(true);
  });

  it("verifies heavily asymmetric Orca SOL/USDC as VERIFIED (0% false positive via both_ref_priced)", () => {
    // 90.28% SOL / 9.72% USDC skew would fail naive 2x single-side check, passes dual-ref!
    const solUsd = new D("214485.269899540").mul("55.204595");
    const usdcUsd = new D("1244374.327940");
    const decision = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: CANONICAL_USDC_MINT,
      poolKind: "CLMM",
      reportedTvlUsd: solUsd.plus(usdcUsd),
      vol24hUsd: "230000000",
      createdAtUtc: "2023-01-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:00:00Z",
      vault0RefUsd: solUsd,
      vault1RefUsd: usdcUsd,
      uniqueTraders24h: 15000,
      buyers24h: 7500,
      isPaused: false,
    });
    expect(decision.bothRefPriced).toBe(true);
    expect(decision.status).toBe("VERIFIED");
    expect(decision.blockExecution).toBe(false);
    expect(decision.flags).toEqual([]);
  });

  it("classifies regulated Backed xStocks (SPYx, NVDAx) as ISSUER_REGULATED_RWA, not quarantined", () => {
    const spyx = classifyPoolHygiene({
      mint0: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
      mint1: CANONICAL_USDC_MINT,
      poolKind: "CLMM",
      reportedTvlUsd: "1943419.35",
      vol24hUsd: "379873.85",
      createdAtUtc: "2025-07-01T00:00:00Z",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "945733.95",
      vault1RefUsd: "997685.40",
      hasIssuerControls: true,
      isPaused: false,
    });
    expect(spyx.status).toBe("ISSUER_REGULATED_RWA");
    expect(spyx.blockExecution).toBe(false);
    expect(spyx.flags).toEqual(["Q6_ISSUER_REGULATED_RWA"]);
  });

  it("halts synthetic paused Token-2022 mint (TLV 26 paused=1) as PAUSED_MINT_HALT", () => {
    const paused = classifyPoolHygiene({
      mint0: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
      mint1: CANONICAL_USDC_MINT,
      poolKind: "CLMM",
      reportedTvlUsd: "2346608",
      vol24hUsd: "3187792",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "1173000",
      vault1RefUsd: "1173608",
      hasIssuerControls: true,
      isPaused: true,
    });
    expect(paused.status).toBe("PAUSED_MINT_HALT");
    expect(paused.blockExecution).toBe(true);
    expect(paused.flags).toContain("Q7_PAUSED_MINT_HALT");
    expect(paused.flags).toContain("Q6_ISSUER_REGULATED_RWA");
  });

  it("enforces QUARANTINED > PAUSED_MINT_HALT precedence", () => {
    const both = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: "FakePausedMint11111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "100000000",
      vol24hUsd: "50000",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault0RefUsd: "100",
      isPaused: true,
    });
    expect(both.status).toBe("QUARANTINED");
    expect(both.flags).toContain("Q1_ANCHOR_RESERVE_INFLATION");
    expect(both.flags).toContain("Q7_PAUSED_MINT_HALT");
  });

  it("retains non-expiring RPC-free Vol/TVL spoof check past day 14 (aged 60-day spoof)", () => {
    const aged = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: "AgedSpoofMint111111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "50000000",
      vol24hUsd: "50000", // 0.1% < 0.5%
      createdAtUtc: "2026-10-01T00:00:00Z", // 65 days old!
      referenceTsUtc: "2026-12-05T15:53:01Z",
      rpcAvailable: false,
    });
    expect(aged.poolAgeHours!.gt(14 * 24)).toBe(true);
    expect(aged.status).toBe("QUARANTINED");
    expect(aged.flags).toContain("Q2_VOL_TVL_ANOMALY");
  });

  it("flags high Token-2022 TransferFeeConfig (> 100 bps) as WARN (Q8)", () => {
    const res = classifyPoolHygiene({
      mint0: "CleanLongTail111111111111111111111111111111",
      mint1: CANONICAL_USDC_MINT,
      poolKind: "CLMM",
      reportedTvlUsd: "200000",
      vol24hUsd: "150000",
      referenceTsUtc: "2026-12-05T15:53:01Z",
      vault1RefUsd: "100000",
      transferFeeBps: 250,
    });
    expect(res.status).toBe("WARN");
    expect(res.flags).toContain("Q8_HIGH_TRANSFER_FEE");
    expect(res.blockExecution).toBe(false);
  });

  it("evaluates pool age deterministically from referenceTsUtc (never Date.now())", () => {
    const d1 = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: "TestMint11111111111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "80000000",
      vol24hUsd: "5000000",
      createdAtUtc: "2026-12-04T00:00:00Z",
      referenceTsUtc: "2026-12-05T00:00:00Z", // 24h -> Q3 fires
      rpcAvailable: false,
    });
    expect(d1.poolAgeHours!.toString()).toBe("24");
    expect(d1.flags).toContain("Q3_IMMATURE_HIGH_TVL");

    const d2 = classifyPoolHygiene({
      mint0: CANONICAL_WSOL_MINT,
      mint1: "TestMint11111111111111111111111111111111111",
      poolKind: "CLMM",
      reportedTvlUsd: "80000000",
      vol24hUsd: "5000000",
      createdAtUtc: "2026-12-04T00:00:00Z",
      referenceTsUtc: "2026-12-10T00:00:00Z", // 144h -> Q3 does not fire
      rpcAvailable: false,
    });
    expect(d2.poolAgeHours!.toString()).toBe("144");
    expect(d2.flags).not.toContain("Q3_IMMATURE_HIGH_TVL");
  });
});

describe("fixtures/mainnet_golden_snapshot.json — live empirical verification (G02, G03)", () => {
  it("loads live snapshot, validates canonical SHA-256, decodes all 9 pools & classifies hygiene accurately", async () => {
    const rawText = fs.readFileSync(SNAPSHOT_PATH, "utf-8");
    expect(Buffer.byteLength(rawText, "utf-8")).toBeLessThan(600 * 1024);

    const doc = JSON.parse(rawText) as Record<string, unknown>;
    const recordedSha = doc.snapshot_sha256 as string;
    expect(recordedSha).toMatch(/^[0-9a-f]{64}$/);
    const body = { ...doc };
    delete body.snapshot_sha256;
    const computedSha = await canonicalReceiptSha256(body);
    expect(computedSha).toBe(recordedSha);

    const pools = doc.flagship_pools as Array<Record<string, any>>;
    expect(pools).toHaveLength(9);

    const simplePrice = (doc.coingecko as any).simple_price;
    const solUsd = new D(simplePrice.solana.usd);
    const usdcUsd = new D(simplePrice["usd-coin"].usd);
    const xstocks = (doc.coingecko as any).rwa_markets.xstocks as Array<any>;
    const bstocks = (doc.coingecko as any).rwa_markets.bstocks_evm_refs as Array<any>;
    expect(bstocks.length).toBeGreaterThan(0);

    const priceByCgId = new Map<string, number>();
    for (const r of xstocks) {
      if (r.id && typeof r.current_price === "number") {
        priceByCgId.set(r.id, r.current_price);
      }
    }
    for (const reqId of ["sp500-xstock", "nasdaq-xstock", "nvidia-xstock", "tesla-xstock", "circle-xstock"]) {
      expect(priceByCgId.has(reqId)).toBe(true);
    }

    const rpcMints = doc.rpc_mints as Record<string, any>;
    const refTs = doc.captured_at_utc as string;

    for (const pl of pools) {
      const rs = pl.rpc_state;
      const gt = pl.gt_attributes;
      expect(typeof rs.vault0_raw).toBe("string");
      expect(typeof rs.vault1_raw).toBe("string");

      if (rs.layout === "raydium_clmm_pool_state") {
        expect(rs.byte_length).toBe(1544);
        expect(rs.discriminator_hex).toBe("f7ede3f5d7c3de46");
        expect(typeof rs.sqrt_price_x64).toBe("string");
        expect(typeof rs.active_liquidity_raw).toBe("string");
        const feeBps = raydiumClmmNetLpFeeBps(rs.trade_fee_ppm, rs.protocol_fee_ppm, rs.fund_fee_ppm);
        expect(feeBps.toString()).toBe(rs.net_lp_fee_bps);
        const lHum = poolLiquidityRawToHuman(rs.active_liquidity_raw, rs.dec0, rs.dec1);
        expect(lHum.gte(0)).toBe(true);
        const ori = resolvePoolOrientation(rs.mint0, rs.mint1);
        const p = sqrtPriceX64ToHumanPrice(rs.sqrt_price_x64, rs.dec0, rs.dec1, { invert: ori.inverted });
        expect(p.gt(0)).toBe(true);
      } else if (rs.layout === "orca_whirlpool") {
        expect(rs.byte_length).toBe(653);
        expect(rs.discriminator_hex).toBe("3f95d10ce1806309");
        expect(orcaWhirlpoolNetLpFeeBps(rs.trade_fee_ppm, rs.protocol_fee_bps_of_fee).toString()).toBe("3.48");
      } else if (rs.layout === "meteora_dlmm_lbpair") {
        expect(rs.byte_length).toBe(904);
        expect(rs.discriminator_hex).toBe("210b3162b565b10d");
        const mf = meteoraDlmmFeeBps({
          baseFactor: rs.base_factor,
          binStep: rs.bin_step,
          powerFactor: rs.base_fee_power_factor,
          variableFeeControl: rs.variable_fee_control,
          volatilityAccumulator: rs.volatility_accumulator,
          filterPeriod: rs.filter_period,
          decayPeriod: rs.decay_period,
          reductionFactor: rs.reduction_factor,
          elapsedSeconds: rs.snapshot_dt_s,
          protocolShare: rs.protocol_share,
        });
        expect(mf.netLpFeeBps.toString()).toBe(rs.net_lp_fee_bps);
      }

      // Live hygiene checks on flagship pools
      const m0Meta = BACKED_XSTOCKS_CATALOG[rs.mint0];
      const v0RawHuman = new D(rs.vault0_raw).div(new D(10).pow(rs.dec0));
      const v1RawHuman = new D(rs.vault1_raw).div(new D(10).pow(rs.dec1));

      if (pl.address === "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp") {
        const fakeMint = rpcMints[rs.mint1];
        expect(fakeMint.mint_authority).toBeNull();
        expect(fakeMint.freeze_authority).toBeNull();
        const tx24 = gt.transactions?.h24 ?? {};
        const dec = classifyPoolHygiene({
          mint0: rs.mint0,
          mint1: rs.mint1,
          poolKind: "CLMM",
          reportedTvlUsd: gt.reserve_in_usd,
          vol24hUsd: gt.volume_usd.h24,
          createdAtUtc: gt.pool_created_at,
          referenceTsUtc: refTs,
          vault0RefUsd: v0RawHuman.mul(solUsd),
          uniqueTraders24h: tx24.buyers != null && tx24.sellers != null ? tx24.buyers + tx24.sellers : null,
          buyers24h: tx24.buyers ?? null,
          otherVaultRaw: rs.vault1_raw,
          otherSupplyRaw: fakeMint.supply_raw,
        });
        expect(dec.status).toBe("QUARANTINED");
        expect(dec.flags).toContain("Q1_ANCHOR_RESERVE_INFLATION");
        expect(dec.flags).toContain("Q5_SINGLE_VAULT_SUPPLY_CONC");
      } else if (pl.address === "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE") {
        const dec = classifyPoolHygiene({
          mint0: rs.mint0,
          mint1: rs.mint1,
          poolKind: "CLMM",
          reportedTvlUsd: gt.reserve_in_usd,
          vol24hUsd: gt.volume_usd.h24,
          createdAtUtc: gt.pool_created_at,
          referenceTsUtc: refTs,
          vault0RefUsd: v0RawHuman.mul(solUsd),
          vault1RefUsd: v1RawHuman.mul(usdcUsd),
        });
        expect(dec.status).toBe("VERIFIED");
      } else if (m0Meta) {
        const m0Rpc = rpcMints[rs.mint0];
        const mActive = m0Rpc.extensions.scaled_ui_amount.active_multiplier;
        const cgSpot = new D(priceByCgId.get(m0Meta.coinGeckoId)!);
        // Raw vault scaled by active_multiplier equals UI tokens, valued at CoinGecko UI spot!
        const uiBal = token2022UiAmountFloor(rs.vault0_raw, rs.dec0, mActive);
        const pRaw = sqrtPriceX64ToHumanPrice(rs.sqrt_price_x64, rs.dec0, rs.dec1);
        const inv = vaultUsdInvarianceCheck(rs.vault0_raw, rs.dec0, pRaw, mActive);
        expect(inv.invariantDiffExact.toNumber()).toBeLessThanOrEqual(1e-35);
        const dec = classifyPoolHygiene({
          mint0: rs.mint0,
          mint1: rs.mint1,
          poolKind: "CLMM",
          reportedTvlUsd: gt.reserve_in_usd,
          vol24hUsd: gt.volume_usd.h24,
          createdAtUtc: gt.pool_created_at,
          referenceTsUtc: refTs,
          vault0RefUsd: uiBal.mul(cgSpot),
          vault1RefUsd: v1RawHuman.mul(usdcUsd),
          hasIssuerControls: true,
          isPaused: m0Rpc.extensions.pausable.paused,
        });
        expect(dec.status).toBe("ISSUER_REGULATED_RWA");
      }
    }

    // Verify real 180-day SPYx daily OHLCV yields >= 20 real empirical NYSE weekends!
    const spyxDaily = (doc.ohlcv_day as Record<string, OhlcvCandle[]>)[
      "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"
    ]!;
    expect(spyxDaily.length).toBeGreaterThanOrEqual(150);
    const gap = nyseWeekendGapRisk(spyxDaily);
    expect(gap.sampleSizeWeekends).toBeGreaterThanOrEqual(20);
    expect(gap.lowSampleWarning).toBe(false);
    expect(gap.parametricCvar95Pct!.gt(0)).toBe(true);
    expect(gap.empiricalAbsCvar95Pct!.gt(0)).toBe(true);
  });

  it("verifies raw base64 RPC buffers match decoded discriminators, sizes, vault @64 & TLV @166 (G02)", () => {
    const doc = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf-8")) as Record<string, any>;
    const rawMap = doc.live_rpc_raw_b64 as Record<string, { kind: string; byte_length: number; b64: string; owner: string }>;
    expect(Object.keys(rawMap).length).toBeGreaterThanOrEqual(30);

    const readU128LE = (buf: Buffer, off: number): bigint =>
      buf.readBigUInt64LE(off) + (buf.readBigUInt64LE(off + 8) << 64n);

    // 1. Raydium CLMM SPYx/USDC 10bps (1544B, disc f7ede3f5d7c3de46)
    const spyxAddr = "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE";
    const spyxBuf = Buffer.from(rawMap[spyxAddr]!.b64, "base64");
    expect(spyxBuf.byteLength).toBe(1544);
    expect(spyxBuf.subarray(0, 8).toString("hex")).toBe("f7ede3f5d7c3de46");
    const spyxState = (doc.flagship_pools as any[]).find((p) => p.address === spyxAddr).rpc_state;
    expect(readU128LE(spyxBuf, 237).toString()).toBe(spyxState.active_liquidity_raw);
    expect(readU128LE(spyxBuf, 253).toString()).toBe(spyxState.sqrt_price_x64);

    // 2. Raydium AmmConfig (117B, disc daf42168cbcb2b6f)
    const cfgBuf = Buffer.from(rawMap[spyxState.amm_config]!.b64, "base64");
    expect(cfgBuf.byteLength).toBe(117);
    expect(cfgBuf.subarray(0, 8).toString("hex")).toBe("daf42168cbcb2b6f");
    expect(cfgBuf.readUInt32LE(43)).toBe(spyxState.protocol_fee_ppm);
    expect(cfgBuf.readUInt32LE(47)).toBe(spyxState.trade_fee_ppm);
    expect(cfgBuf.readUInt16LE(51)).toBe(spyxState.tick_spacing);
    expect(cfgBuf.readUInt32LE(53)).toBe(spyxState.fund_fee_ppm);

    // 3. Orca Whirlpool SOL/USDC (653B, disc 3f95d10ce1806309)
    const orcaAddr = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
    const orcaBuf = Buffer.from(rawMap[orcaAddr]!.b64, "base64");
    expect(orcaBuf.byteLength).toBe(653);
    expect(orcaBuf.subarray(0, 8).toString("hex")).toBe("3f95d10ce1806309");
    const orcaState = (doc.flagship_pools as any[]).find((p) => p.address === orcaAddr).rpc_state;
    expect(orcaBuf.readUInt16LE(45)).toBe(400);
    expect(orcaBuf.readUInt16LE(47)).toBe(1300);
    expect(readU128LE(orcaBuf, 49).toString()).toBe(orcaState.active_liquidity_raw);
    expect(readU128LE(orcaBuf, 65).toString()).toBe(orcaState.sqrt_price_x64);

    // 4. Meteora DLMM SOL/USDC LbPair (904B, disc 210b3162b565b10d)
    const metAddr = "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y";
    const metBuf = Buffer.from(rawMap[metAddr]!.b64, "base64");
    expect(metBuf.byteLength).toBe(904);
    expect(metBuf.subarray(0, 8).toString("hex")).toBe("210b3162b565b10d");
    const metState = (doc.flagship_pools as any[]).find((p) => p.address === metAddr).rpc_state;
    expect(metBuf.readUInt16LE(8)).toBe(metState.base_factor);
    expect(metBuf.readUInt16LE(10)).toBe(metState.filter_period);
    expect(metBuf.readUInt16LE(12)).toBe(metState.decay_period);
    expect(metBuf.readUInt16LE(14)).toBe(metState.reduction_factor);
    expect(metBuf.readUInt32LE(16)).toBe(metState.variable_fee_control);
    expect(metBuf.readUInt16LE(32)).toBe(metState.protocol_share);
    expect(metBuf.readUInt8(34)).toBe(metState.base_fee_power_factor);
    expect(metBuf.readUInt32LE(40)).toBe(metState.volatility_accumulator);
    expect(metBuf.readInt32LE(76)).toBe(metState.active_id);
    expect(metBuf.readUInt16LE(80)).toBe(metState.bin_step);

    // 5. SPL Token raw vault amount @64 (zero pre-scaled uiAmount double-counting)
    const v0Buf = Buffer.from(rawMap[spyxState.vault0]!.b64, "base64");
    expect(v0Buf.readBigUInt64LE(64).toString()).toBe(spyxState.vault0_raw);

    // 6. Token-2022 Mint TLV @166 for SPYx & NVDAx: type 25 (56B) & type 26 (33B)
    for (const mintAddr of [
      "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
      "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    ]) {
      const mBuf = Buffer.from(rawMap[mintAddr]!.b64, "base64");
      expect(mBuf.readUInt8(165)).toBe(1); // AccountType::Mint
      let pos = 166;
      const found = new Map<number, Buffer>();
      while (pos + 4 <= mBuf.byteLength) {
        const t = mBuf.readUInt16LE(pos);
        const l = mBuf.readUInt16LE(pos + 2);
        if (t === 0 && l === 0) break;
        pos += 4;
        found.set(t, mBuf.subarray(pos, pos + l));
        pos += l;
      }
      expect(found.get(25)?.byteLength).toBe(56);
      expect(found.get(26)?.byteLength).toBe(33);
      expect(found.get(26)?.readUInt8(32)).toBe(0); // not paused
      const scBody = found.get(25)!;
      const mult = scBody.readDoubleLE(32);
      const effTs = Number(scBody.readBigInt64LE(40));
      const newMult = scBody.readDoubleLE(48);
      const decSc = doc.rpc_mints[mintAddr].extensions.scaled_ui_amount;
      expect(mult.toString()).toBe(decSc.multiplier);
      expect(effTs).toBe(decSc.new_multiplier_effective_timestamp);
      expect(newMult.toString()).toBe(decSc.new_multiplier);
    }
  });
});
