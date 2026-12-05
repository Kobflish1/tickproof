import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  getSnapshotBundle,
  getSnapshotSha256,
  loadExternalSnapshot,
  resetSnapshotToSeed,
  verifyAndLoadExternalSnapshot
} from "../src/snapshotVault.js";
import { SEED_SNAPSHOT_BUNDLE, SEED_SNAPSHOT_SHA256 } from "../src/snapshot_data.js";
import {
  BACKED_XSTOCKS_ALLOWLIST,
  DISC_ORCA_WHIRLPOOL,
  DISC_RAYDIUM_AMM_CONFIG,
  DISC_RAYDIUM_POOL_STATE,
  METEORA_DLMM_PROGRAM_ID,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  RAYDIUM_CLMM_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  USDC_MINT,
  WSOL_MINT,
  base58Decode,
  base58Encode,
  base64ToBytes,
  bytesToBase64,
  classifyPoolHygiene,
  decodeMeteoraDlmmLbPair,
  decodeOrcaWhirlpool,
  decodeRaydiumAmmConfig,
  decodeRaydiumClmmPoolState,
  decodeSplMintWithTlv,
  decodeSplTokenAccount,
  fetchPoolRpcState,
  getMultipleAccountsBatched,
  hexToBytes,
  isValidBase58Pubkey
} from "../src/solanaRpc.js";

function writeU128LE(buf: Uint8Array, offset: number, val: bigint): void {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const mask64 = (1n << 64n) - 1n;
  dv.setBigUint64(offset, val & mask64, true);
  dv.setBigUint64(offset + 8, val >> 64n, true);
}

// First 220 bytes captured LIVE from Solana Mainnet Meteora DLMM LbPair
// BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y (SOL/USDC, bin_step=10, len=904)
const LIVE_METEORA_BGm1_HEADER_HEX =
  "210b3162b565b10d10271e0058028813409c0000305705005655ffffaaaa0000e803000000000000" +
  "a92b000099040000a3f4ffff000000008c30146b000000000000000000000000ff0a0000a4f4ffff" +
  "0a00000110270000069b8857feab8184fb687f634618c035dac439dc1aeb3b5598a0f00000000001" +
  "c6fa7af3bedbad3a3d65f36aabc97431b1bbe4c2d2f6e0e47ca60203452f5d61c046e6d4bd278a33" +
  "9a8c4079a7a7bf09e8f5ddfb25d4dba2500fc59a438a386031f569e89018ce0d6abc8043f691e958" +
  "1ab8ac26e22364f6b1f5bb0bae52f5b0d893e63c";

describe("Base58 & RPC batching (BR-07, BR-09, BR-16)", () => {
  it("round-trips Base58 pubkeys including leading zero bytes", () => {
    const keys = [
      WSOL_MINT,
      USDC_MINT,
      "11111111111111111111111111111111",
      "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
      "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"
    ];
    for (const k of keys) {
      const dec = base58Decode(k);
      expect(dec.length).toBe(32);
      expect(base58Encode(dec)).toBe(k);
      expect(isValidBase58Pubkey(k)).toBe(true);
    }
  });

  it("rejects invalid Base58 pubkeys (traversal, XSS, forbidden chars, bad byte len)", () => {
    const bad = [
      "",
      "../etc/passwd",
      "invalid..addr",
      "<script>alert(1)</script>",
      "0OIl11111111111111111111111111111111",
      "short",
      "1111111111111111111111111111111", // 31 bytes
      "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz" // >32 bytes
    ];
    for (const b of bad) {
      expect(isValidBase58Pubkey(b)).toBe(false);
    }
  });

  it("chunks getMultipleAccounts strictly to <= 10 accounts and falls back across RPC URLs", async () => {
    const batchSizes: number[] = [];
    const seenUrls: string[] = [];
    let failFirstPrimary = true;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.includes("primary") && failFirstPrimary) {
        failFirstPrimary = false;
        return new Response("rate limited", { status: 429 });
      }
      const body = JSON.parse(String(init?.body)) as { params: [string[], unknown] };
      const addrs = body.params[0];
      batchSizes.push(addrs.length);
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 310_000_123 },
            value: addrs.map(() => ({
              owner: SPL_TOKEN_PROGRAM_ID,
              lamports: 1_488_440,
              executable: false,
              data: [bytesToBase64(new Uint8Array(82)), "base64"]
            }))
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const addrs = Array.from({ length: 23 }, () => WSOL_MINT);
    const res = await getMultipleAccountsBatched(
      addrs,
      ["https://primary.rpc.test", "https://fallback.rpc.test"],
      mockFetch
    );
    expect(batchSizes).toEqual([10, 10, 3]);
    expect(res.accounts).toHaveLength(23);
    expect(res.slot).toBe(310_000_123);
    expect(seenUrls).toContain("https://fallback.rpc.test");
  });
});

describe("Anchor binary account decoders (BR-07, BR-09, CP-04)", () => {
  it("decodes Raydium CLMM PoolState (1544B) preserving >53-bit u128 strings", () => {
    const buf = new Uint8Array(1544);
    buf.set(hexToBytes(DISC_RAYDIUM_POOL_STATE), 0);
    buf[8] = 254;
    const cfg = "DrdecJVzkaRsf1TQu1g7iFncaokikVTHqpzPjenjRySY";
    const spyx = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    buf.set(base58Decode(cfg), 9);
    buf.set(base58Decode(spyx), 73);
    buf.set(base58Decode(USDC_MINT), 105);
    buf.set(base58Decode(WSOL_MINT), 137);
    buf.set(base58Decode(USDC_MINT), 169);
    buf[233] = 8;
    buf[234] = 6;
    const dv = new DataView(buf.buffer);
    dv.setUint16(235, 10, true);
    writeU128LE(buf, 237, 4280975837197n);
    // >53-bit sqrtPriceX64 value that IEEE-754 float64 would corrupt
    writeU128LE(buf, 253, 49864419074391966837n);
    dv.setInt32(269, 19888, true);

    const decoded = decodeRaydiumClmmPoolState(buf);
    expect(decoded.amm_config).toBe(cfg);
    expect(decoded.mint0).toBe(spyx);
    expect(decoded.mint1).toBe(USDC_MINT);
    expect(decoded.dec0).toBe(8);
    expect(decoded.dec1).toBe(6);
    expect(decoded.tick_spacing).toBe(10);
    expect(decoded.active_liquidity_raw).toBe("4280975837197");
    expect(decoded.sqrt_price_x64).toBe("49864419074391966837");
    expect(decoded.tick_current).toBe(19888);

    // Reject wrong discriminator / wrong length
    const bad = new Uint8Array(buf);
    bad[0] = (bad[0] ?? 0) ^ 0xff;
    expect(() => decodeRaydiumClmmPoolState(bad)).toThrow(/discriminator/i);
    expect(() => decodeRaydiumClmmPoolState(new Uint8Array(100))).toThrow(/length/i);
  });

  it("decodes Raydium CLMM AmmConfig (117B) exact net LP fee bps (8.4 bps & 0.84 bps)", () => {
    const makeCfg = (trade: number, proto: number, fund: number, ts: number) => {
      const buf = new Uint8Array(117);
      buf.set(hexToBytes(DISC_RAYDIUM_AMM_CONFIG), 0);
      const dv = new DataView(buf.buffer);
      dv.setUint32(43, proto, true);
      dv.setUint32(47, trade, true);
      dv.setUint16(51, ts, true);
      dv.setUint32(53, fund, true);
      return decodeRaydiumAmmConfig(buf);
    };

    const c10 = makeCfg(1000, 120_000, 40_000, 10);
    expect(c10.net_lp_fee_bps_exact).toBe("8.4");
    expect(c10.net_lp_fee_bps).toBe(8.4);
    expect(c10.tick_spacing).toBe(10);

    const c1 = makeCfg(100, 120_000, 40_000, 1);
    expect(c1.net_lp_fee_bps_exact).toBe("0.84");
    expect(c1.net_lp_fee_bps).toBe(0.84);
  });

  it("decodes Orca Whirlpool (653B) exact 3.48 bps net LP fee and lossless 64-bit sqrtPriceX64", () => {
    const buf = new Uint8Array(653);
    buf.set(hexToBytes(DISC_ORCA_WHIRLPOOL), 0);
    const dv = new DataView(buf.buffer);
    dv.setUint16(41, 4, true); // tick_spacing
    dv.setUint16(45, 400, true); // fee_rate_ppm (4 bps)
    dv.setUint16(47, 1300, true); // protocol_fee_rate (13% of fee, denom 10_000)
    writeU128LE(buf, 49, 142550607133087n);
    writeU128LE(buf, 65, 4324071897080007168n);
    dv.setInt32(81, -29024, true);
    buf.set(base58Decode(WSOL_MINT), 101);
    buf.set(base58Decode("EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9"), 133);
    buf.set(base58Decode(USDC_MINT), 181);
    buf.set(base58Decode("2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXbg9r21p5A4e"), 213);

    const wp = decodeOrcaWhirlpool(buf);
    expect(wp.net_lp_fee_bps_exact).toBe("3.48");
    expect(wp.net_lp_fee_bps).toBe(3.48);
    expect(wp.sqrt_price_x64).toBe("4324071897080007168");
    expect(wp.active_liquidity_raw).toBe("142550607133087");
    expect(wp.mint_a).toBe(WSOL_MINT);
    expect(wp.mint_b).toBe(USDC_MINT);
    expect(wp.tick_current).toBe(-29024);
  });

  it("decodes live Mainnet Meteora DLMM LbPair (904B) bytes + volatility decay", () => {
    const buf = new Uint8Array(904);
    buf.set(hexToBytes(LIVE_METEORA_BGm1_HEADER_HEX), 0);

    // At lastUpdateTs (no decay)
    const fresh = decodeMeteoraDlmmLbPair(buf, 1796485260);
    expect(fresh.discriminator_hex).toBe("210b3162b565b10d");
    expect(fresh.token_x_mint).toBe(WSOL_MINT);
    expect(fresh.token_y_mint).toBe(USDC_MINT);
    expect(fresh.reserve_x).toBe("DwZz4S1Z1LBXomzmncQRVKCYhjCqSAMQ6RPKbUAadr7H");
    expect(fresh.reserve_y).toBe("4N22J4vW2juHocTntJNmXywSonYjkndCwahjZ2cYLDgb");
    expect(fresh.extra.base_factor).toBe(10_000);
    expect(fresh.extra.bin_step).toBe(10);
    expect(fresh.extra.active_id).toBe(-2908);
    expect(fresh.extra.protocol_share_bps).toBe(1000);
    expect(fresh.extra.volatility_accumulator).toBe(11_177);
    expect(fresh.extra.volatility_accumulator_decayed).toBe(11_177);
    expect(fresh.extra.base_fee_bps).toBe(10);
    expect(fresh.extra.variable_fee_bps_raw).toBe(0.04998);
    expect(fresh.net_lp_fee_bps_exact).toBe("9.044982");
    expect(fresh.net_lp_fee_bps).toBe(9.044982);
    expect(fresh.extra.protocol_fee_bps_exact).toBe("1.004998");

    // After filter_period (30s <= elapsed=100s < 600s) -> 50% reduction (5000/10000)
    const mid = decodeMeteoraDlmmLbPair(buf, 1796485360);
    expect(mid.extra.volatility_accumulator_decayed).toBe(5588);
    expect(mid.extra.variable_fee_bps_decayed).toBeLessThan(fresh.extra.variable_fee_bps_raw);

    // After decay_period (elapsed=601s >= 600s) -> variable fee decays to 0, net LP = 9.0 bps
    const decayed = decodeMeteoraDlmmLbPair(buf, 1796485861);
    expect(decayed.extra.volatility_accumulator_decayed).toBe(0);
    expect(decayed.extra.variable_fee_bps_decayed).toBe(0);
    expect(decayed.net_lp_fee_bps_exact).toBe("9");
  });

  it("decodes SPL Token raw amount @64 (never double-counting uiAmount)", () => {
    const buf = new Uint8Array(165);
    const spyx = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    buf.set(base58Decode(spyx), 0);
    buf.set(base58Decode(WSOL_MINT), 32);
    new DataView(buf.buffer).setBigUint64(64, 129_427_599_099n, true);
    buf[108] = 1;

    const acct = decodeSplTokenAccount(buf);
    expect(acct.mint).toBe(spyx);
    expect(acct.amount_raw).toBe("129427599099");
    expect(acct.state).toBe(1);
  });

  it("decodes Token-2022 Mint TLV stream strictly @166 for types 1, 12, 14, 25, 26", () => {
    const auth = "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS";
    const pauseAuth = "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs";
    const hookProg = "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE";

    const chunks: Uint8Array[] = [];
    const base = new Uint8Array(166);
    const bdv = new DataView(base.buffer);
    bdv.setUint32(0, 1, true);
    base.set(base58Decode(auth), 4);
    bdv.setBigUint64(36, 9_523_027_090_341n, true);
    base[44] = 8;
    base[45] = 1;
    bdv.setUint32(46, 0, true); // null freeze authority
    base[165] = 1; // AccountType::Mint
    chunks.push(base);

    const pushTlv = (type: number, payload: Uint8Array) => {
      const hdr = new Uint8Array(4);
      const hdv = new DataView(hdr.buffer);
      hdv.setUint16(0, type, true);
      hdv.setUint16(2, payload.length, true);
      chunks.push(hdr, payload);
    };

    // Type 1: TransferFeeConfig (108B)
    const tf = new Uint8Array(108);
    const tfdv = new DataView(tf.buffer);
    tf.set(base58Decode(auth), 0);
    tf.set(base58Decode(pauseAuth), 32);
    tfdv.setBigUint64(64, 500n, true);
    tfdv.setBigUint64(72, 700n, true);
    tfdv.setBigUint64(80, 100_000n, true);
    tfdv.setUint16(88, 25, true);
    tfdv.setBigUint64(90, 701n, true);
    tfdv.setBigUint64(98, 200_000n, true);
    tfdv.setUint16(106, 50, true);
    pushTlv(1, tf);

    // Type 12: PermanentDelegate (32B)
    pushTlv(12, base58Decode(auth));

    // Type 14: TransferHook (64B)
    const th = new Uint8Array(64);
    th.set(base58Decode(auth), 0);
    th.set(base58Decode(hookProg), 32);
    pushTlv(14, th);

    // Type 25: ScaledUiAmountConfig (56B) — exact SPYx live values
    const su = new Uint8Array(56);
    const sudv = new DataView(su.buffer);
    su.set(base58Decode(auth), 0);
    sudv.setFloat64(32, 1.0057321559499792, true);
    sudv.setBigInt64(40, 1793454300n, true);
    sudv.setFloat64(48, 1.007474126658766, true);
    pushTlv(25, su);

    // Type 26: PausableConfig (33B) — paused = 1
    const pa = new Uint8Array(33);
    pa.set(base58Decode(pauseAuth), 0);
    pa[32] = 1;
    pushTlv(26, pa);

    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    const full = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      full.set(c, pos);
      pos += c.length;
    }

    const spyxMint = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    // After effective timestamp -> new_multiplier active
    const after = decodeSplMintWithTlv(full, spyxMint, TOKEN_2022_PROGRAM_ID, 1796478660);
    expect(after.tlv_offset).toBe(166);
    expect(after.all_tlv_types).toEqual([1, 12, 14, 25, 26]);
    expect(after.supply_raw).toBe("9523027090341");
    expect(after.mint_authority).toBe(auth);
    expect(after.freeze_authority).toBeNull();
    expect(after.transfer_fee_config?.newer_transfer_fee.transfer_fee_basis_points).toBe(50);
    expect(after.permanent_delegate?.delegate).toBe(auth);
    expect(after.transfer_hook?.program_id).toBe(hookProg);
    expect(after.scaled_ui_amount?.active_multiplier).toBe(1.007474126658766);
    expect(after.scaled_ui_amount?.phantom_premium_bps).toBeCloseTo(74.7413, 3);
    expect(after.pausable?.paused).toBe(true);

    // Before effective timestamp -> previous multiplier active
    const before = decodeSplMintWithTlv(full, spyxMint, TOKEN_2022_PROGRAM_ID, 1793454299);
    expect(before.scaled_ui_amount?.active_multiplier).toBe(1.0057321559499792);
  });
});

describe("Deterministic pool hygiene classifier (BR-03, BR-13, G03)", () => {
  it("quarantines MONERO/SOL spoof with Q1..Q5 despite null mint/freeze authorities", () => {
    const res = classifyPoolHygiene({
      mint0: WSOL_MINT,
      mint1: "4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ",
      dec0: 9,
      dec1: 6,
      vault0_raw: "3991070538",
      vault1_raw: "6488331817336",
      mint0_ref_usd: 55.222976,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: {
        mint: "4ZVn4snoK4vRXEKMomC7Tk3TaRMR3E4DjDF9gLBXu1VJ",
        owner_program: SPL_TOKEN_PROGRAM_ID,
        is_token_2022: false,
        byte_length: 82,
        mint_authority: null,
        freeze_authority: null,
        supply_raw: "6500330875921",
        decimals: 6,
        is_initialized: true,
        account_type_at_165: null,
        tlv_offset: null,
        all_tlv_types: [],
        transfer_fee_config: null,
        permanent_delegate: null,
        transfer_hook: null,
        scaled_ui_amount: null,
        pausable: null
      },
      reported_tvl_usd: 1_816_187_718.76,
      volume_24h_usd: 3_073_471.3328,
      created_at_utc: "2026-12-03T14:30:19Z",
      reference_ts_utc: "2026-12-05T13:51:00Z",
      unique_traders_24h: 9
    });
    expect(res.status).toBe("QUARANTINED");
    expect(res.tradable).toBe(false);
    expect(res.is_reversed_orientation).toBe(true);
    expect(res.inflation_ratio).toBeGreaterThan(4_000_000);
    const codes = res.flags.map((f) => f.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "Q1_ANCHOR_RESERVE_INFLATION",
        "Q2_VOL_TVL_ANOMALY",
        "Q3_IMMATURE_HIGH_TVL",
        "Q4_LOW_UNIQUE_TRADERS",
        "Q5_SINGLE_VAULT_SUPPLY_CONC"
      ])
    );
  });

  it("classifies asymmetric Orca SOL/USDC as VERIFIED (zero false positive via both_ref_priced)", () => {
    const res = classifyPoolHygiene({
      mint0: WSOL_MINT,
      mint1: USDC_MINT,
      dec0: 9,
      dec1: 6,
      vault0_raw: "208981650000000", // ~$11.4M SOL
      vault1_raw: "2150000000000",   // ~$2.15M USDC (heavily asymmetric!)
      mint0_ref_usd: 54.56,
      mint1_ref_usd: 0.99964,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 13_551_265,
      volume_24h_usd: 142_600_000,
      created_at_utc: "2023-03-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T13:51:00Z",
      unique_traders_24h: 18_420
    });
    expect(res.both_ref_priced).toBe(true);
    expect(res.status).toBe("VERIFIED");
    expect(res.tradable).toBe(true);
    expect(res.flags).toHaveLength(0);
  });

  it("enforces PAUSED_MINT_HALT > ISSUER_REGULATED_RWA precedence on paused xStock mint", () => {
    const spyxMint = "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W";
    const res = classifyPoolHygiene({
      mint0: spyxMint,
      mint1: USDC_MINT,
      dec0: 8,
      dec1: 6,
      vault0_raw: "129427599099",
      vault1_raw: "997685401277",
      mint0_ref_usd: 725.28,
      mint1_ref_usd: 0.99964,
      token2022_mint0: {
        mint: spyxMint,
        owner_program: TOKEN_2022_PROGRAM_ID,
        is_token_2022: true,
        byte_length: 676,
        mint_authority: "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS",
        freeze_authority: null,
        supply_raw: "9523027090341",
        decimals: 8,
        is_initialized: true,
        account_type_at_165: 1,
        tlv_offset: 166,
        all_tlv_types: [25, 26],
        transfer_fee_config: null,
        permanent_delegate: null,
        transfer_hook: null,
        scaled_ui_amount: null,
        pausable: {
          tlv_type: 26,
          byte_length: 33,
          authority: "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs",
          paused: true
        }
      },
      token2022_mint1: null,
      reported_tvl_usd: 1_929_000,
      volume_24h_usd: 535_500,
      created_at_utc: "2026-06-30T14:00:00Z",
      reference_ts_utc: "2026-12-05T13:51:00Z",
      unique_traders_24h: 184
    });
    expect(res.status).toBe("PAUSED_MINT_HALT");
    expect(res.tradable).toBe(false);
  });

  it("retains non-expiring RPC-free Vol/TVL quarantine past day 14", () => {
    const res = classifyPoolHygiene({
      mint0: WSOL_MINT,
      mint1: "99999999999999999999999999999999999999999999".slice(0, 44),
      dec0: 9,
      dec1: 6,
      vault0_raw: null,
      vault1_raw: null,
      mint0_ref_usd: 54.56,
      mint1_ref_usd: null,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 250_000_000,
      volume_24h_usd: 250_000, // 0.001 Vol/TVL
      created_at_utc: "2026-10-01T00:00:00Z", // 65 days old (>14d!)
      reference_ts_utc: "2026-12-05T13:51:00Z",
      unique_traders_24h: 100
    });
    expect(res.age_days).toBeGreaterThan(60);
    expect(res.status).toBe("QUARANTINED");
    expect(res.flags.some((f) => f.code === "Q2_VOL_TVL_ANOMALY")).toBe(true);
  });

  it("keeps BACKED_XSTOCKS_ALLOWLIST strictly Solana Token-2022 (zero bStocks, BR-03)", () => {
    const entries = Object.values(BACKED_XSTOCKS_ALLOWLIST);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const e of entries) {
      expect(e.coinId).not.toContain("bstock");
      expect(e.symbol.endsWith("x")).toBe(true);
    }
  });

  it("G02: decodes all 37 live Mainnet raw base64 accounts from golden snapshot fixture with 0 mismatches", async () => {
    const fixturePath = path.resolve(process.cwd(), "..", "fixtures", "mainnet_golden_snapshot.json");
    if (!fs.existsSync(fixturePath)) return;
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as {
      snapshot_sha256: string;
      captured_epoch_ts: number;
      live_rpc_raw_b64: Record<string, { kind: string; owner: string; byte_length: number; b64: string }>;
    };

    const rawEntries = Object.entries(fixture.live_rpc_raw_b64);
    expect(rawEntries.length).toBe(37);
    let poolsDecoded = 0;
    let cfgsDecoded = 0;
    let mintsDecoded = 0;
    let vaultsDecoded = 0;

    for (const [addr, item] of rawEntries) {
      const bytes = base64ToBytes(item.b64);
      expect(bytes.length).toBe(item.byte_length);
      if (item.kind === "pool") {
        if (item.owner === RAYDIUM_CLMM_PROGRAM_ID) {
          const d = decodeRaydiumClmmPoolState(bytes);
          expect(d.sqrt_price_x64).toMatch(/^\d+$/);
        } else if (item.owner === ORCA_WHIRLPOOL_PROGRAM_ID) {
          const d = decodeOrcaWhirlpool(bytes);
          expect(d.net_lp_fee_bps_exact).toBe("3.48");
        } else if (item.owner === METEORA_DLMM_PROGRAM_ID) {
          const d = decodeMeteoraDlmmLbPair(bytes, fixture.captured_epoch_ts);
          expect(d.token_x_mint).toBe(WSOL_MINT);
          expect(d.token_y_mint).toBe(USDC_MINT);
          expect(d.extra.base_fee_bps).toBe(10);
          expect(d.extra.variable_fee_bps_decayed).toBe(0.36058);
          expect(d.extra.total_fee_bps_decayed).toBe(10.36058);
          expect(d.extra.protocol_fee_bps_exact).toBe("1.036058");
          expect(d.net_lp_fee_bps_exact).toBe("9.324522");
          expect(d.net_lp_fee_bps).toBe(9.324522);
        }
        poolsDecoded++;
      } else if (item.kind === "amm_config") {
        const c = decodeRaydiumAmmConfig(bytes);
        expect(["8.4", "0.84"]).toContain(c.net_lp_fee_bps_exact);
        cfgsDecoded++;
      } else if (item.kind === "mint") {
        const m = decodeSplMintWithTlv(bytes, addr, item.owner, fixture.captured_epoch_ts);
        expect(m.is_initialized).toBe(true);
        if (addr === "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W") {
          expect(m.scaled_ui_amount?.active_multiplier).toBe(1.007474126658766);
          expect(m.pausable?.paused).toBe(false);
        }
        if (addr === "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh") {
          expect(m.scaled_ui_amount?.active_multiplier).toBe(1.0028200945446666);
        }
        mintsDecoded++;
      } else if (item.kind === "vault") {
        const v = decodeSplTokenAccount(bytes);
        expect(v.amount_raw).toMatch(/^\d+$/);
        vaultsDecoded++;
      }
    }

    expect(poolsDecoded).toBe(9);
    expect(cfgsDecoded).toBe(2);
    expect(mintsDecoded).toBe(8);
    expect(vaultsDecoded).toBe(18);

    // Also verify loadExternalSnapshot hydrates all 9 pools + exact SHA-256 + hygiene classifications
    try {
      const info = loadExternalSnapshot(fixture, "fixtures/mainnet_golden_snapshot.json");
      expect(info.loaded).toBe(true);
      expect(info.pool_count).toBe(9);
      expect(await getSnapshotSha256()).toBe(fixture.snapshot_sha256);

      const b = getSnapshotBundle();
      expect(b.pools["Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"]?.hygiene.status).toBe("VERIFIED");
      expect(b.pools["BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y"]?.hygiene.status).toBe("VERIFIED");
      expect(b.pools["6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"]?.hygiene.status).toBe("ISSUER_REGULATED_RWA");
      expect(b.pools["EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"]?.hygiene.status).toBe("QUARANTINED");
      expect(b.ohlcv_hour["6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE"]?.length).toBeGreaterThan(10);
      expect(b.rwa_xstocks.length).toBe(25);
      expect(b.rwa_bstocks_evm_refs.length).toBe(7);
      expect(b.rwa_other_tokenized_stock_refs?.length).toBe(8);
      expect(b.rwa_bstocks_evm_refs.every((r) => r.in_solana_allowlist === false)).toBe(true);
    } finally {
      resetSnapshotToSeed();
    }
  });

  it("matches Slice 1 packages/quant Meteora DLMM exact 6-decimal net_lp_fee_bps (9.324522) without float truncation", () => {
    const fixturePath = path.resolve(process.cwd(), "..", "fixtures", "mainnet_golden_snapshot.json");
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as {
      captured_epoch_ts: number;
      flagship_pools: Array<{ address: string; rpc_state: { net_lp_fee_bps?: string; gross_fee_bps?: string; base_fee_bps?: string; snapshot_dt_s?: number; snapshot_va_eff?: number } }>;
      live_rpc_raw_b64: Record<string, { b64: string }>;
    };
    const metAddr = "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y";
    const metBytes = base64ToBytes(fixture.live_rpc_raw_b64[metAddr]!.b64);
    const decoded = decodeMeteoraDlmmLbPair(metBytes, fixture.captured_epoch_ts);
    const expectedRpc = fixture.flagship_pools.find((p) => p.address === metAddr)!.rpc_state;

    // Exact 6th-decimal parity with packages/quant/src/fees.ts (BigInt ceiling, unrounded protocol split)
    expect(expectedRpc.net_lp_fee_bps).toBe("9.324522");
    expect(decoded.net_lp_fee_bps_exact).toBe("9.324522");
    expect(decoded.net_lp_fee_bps).toBe(9.324522);
    expect(decoded.extra.net_lp_fee_bps_exact).toBe("9.324522");
    expect(decoded.extra.total_fee_bps_decayed).toBe(10.36058);
    expect(decoded.extra.protocol_fee_bps_exact).toBe("1.036058");
    expect(decoded.extra.base_fee_bps).toBe(10);
    expect(decoded.extra.volatility_accumulator_decayed).toBe(expectedRpc.snapshot_va_eff);
    expect(decoded.trade_fee_ppm_decayed).toBe(1036.058);

    // Exact step-decay (dt = 30s -> va_eff = floor(30024 * 5000 / 10000) = 15012)
    // ceil((15012 * 10)^2 * 40000 / 1e11) = ceil(901440576000000 / 1e11) = 9015 => gross = 10.09015 bps
    // net_lp = 1009015 * 9000 / 1e9 = 9.081135 bps
    const lastTs = Number(decoded.extra.last_update_timestamp);
    const stepDecayed = decodeMeteoraDlmmLbPair(metBytes, lastTs + 30);
    expect(stepDecayed.extra.volatility_accumulator_decayed).toBe(15012);
    expect(stepDecayed.extra.variable_fee_bps_decayed).toBe(0.09015);
    expect(stepDecayed.net_lp_fee_bps_exact).toBe("9.081135");
    expect(stepDecayed.net_lp_fee_bps).toBe(9.081135);

    // Large power_factor & u32 volatility_accumulator: caps cleanly at 10% (1000 bps -> 900 bps net) with zero overflow
    const extreme = new Uint8Array(metBytes);
    extreme[34] = 18; // base_fee_power_factor = 18
    new DataView(extreme.buffer).setUint32(40, 0xffffffff, true);
    const extDec = decodeMeteoraDlmmLbPair(extreme, lastTs);
    expect(extDec.extra.total_fee_bps_decayed).toBe(1000);
    expect(extDec.net_lp_fee_bps_exact).toBe("900");
  });

  it("P0-05 & P1-03: keeps Orca SOL/USDC VERIFIED with trusted_tvl_usd=null on partial-null vault (no 6.14x false quarantine) and uses exact unique_traders=8 on MONERO/SOL", async () => {
    const partialOrca = classifyPoolHygiene({
      mint0: WSOL_MINT,
      mint1: USDC_MINT,
      dec0: 9,
      dec1: 6,
      vault0_raw: null, // Missing SOL vault (~$11.79M)
      vault1_raw: "1045000000000", // ~$1.045M USDC (2x single-anchor would yield $2.09M -> 6.14x false quarantine!)
      mint0_ref_usd: 54.56,
      mint1_ref_usd: 1.0,
      token2022_mint0: null,
      token2022_mint1: null,
      reported_tvl_usd: 12_840_000,
      volume_24h_usd: 142_600_000,
      created_at_utc: "2023-03-01T00:00:00Z",
      reference_ts_utc: "2026-12-05T15:53:01Z",
      unique_traders_24h: 14_698
    });
    expect(partialOrca.both_ref_priced).toBe(true);
    expect(partialOrca.trusted_tvl_usd).toBeNull();
    expect(partialOrca.inflation_ratio).toBeNull();
    expect(partialOrca.status).toBe("VERIFIED");
    expect(partialOrca.tradable).toBe(true);
    expect(partialOrca.flags).toHaveLength(0);

    // fetchPoolRpcState preserves null (never coerces missing vault to "0")
    const orcaBuf = new Uint8Array(653);
    orcaBuf.set(hexToBytes(DISC_ORCA_WHIRLPOOL), 0);
    orcaBuf.set(base58Decode(WSOL_MINT), 101);
    orcaBuf.set(base58Decode("EUuUbDcafPrmVTD5M6qoJAoyyNbihBhugADAxRMn5he9"), 133);
    orcaBuf.set(base58Decode(USDC_MINT), 181);
    orcaBuf.set(base58Decode("2WLWEuKDgkDUccTpbwYp1GToYktiSB1cXbg9r21p5A4e"), 213);
    const v1Buf = new Uint8Array(165);
    new DataView(v1Buf.buffer).setBigUint64(64, 1_045_000_000_000n, true);
    const partialFetch: typeof fetch = async (_input, init) => {
      const b = JSON.parse(String(init?.body)) as { params: [string[], unknown] };
      if (b.params[0].length === 1) {
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            context: { slot: 477834446 },
            value: [{ owner: ORCA_WHIRLPOOL_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(orcaBuf), "base64"] }]
          }
        });
      }
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: {
          context: { slot: 477834446 },
          value: [
            null,
            null,
            null, // vault0 missing
            { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1, executable: false, data: [bytesToBase64(v1Buf), "base64"] }
          ]
        }
      });
    };
    const rpcState = await fetchPoolRpcState(
      "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
      ["https://rpc.example.com"],
      1796485981,
      partialFetch
    );
    expect(rpcState?.vault0_raw).toBeNull();
    expect(rpcState?.vault1_raw).toBe("1045000000000");

    // P1-03: MONERO/SOL golden snapshot uses exact unique_traders=8 (not buyers+sellers=12) -> Q4 CRITICAL
    const mon = SEED_SNAPSHOT_BUNDLE.pools["EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"]!;
    expect(mon.hygiene.unique_traders_24h).toBe(8);
    expect(mon.transactions_24h?.unique_traders).toBe(8);
    const q4 = mon.hygiene.flags.find((f) => f.code === "Q4_LOW_UNIQUE_TRADERS");
    expect(q4?.severity).toBe("CRITICAL");
  });

  it("P0-03: verifyAndLoadExternalSnapshot accepts authentic golden fixture and rejects tampered payload while retaining SEED_SNAPSHOT_BUNDLE", async () => {
    const fixturePath = path.resolve(process.cwd(), "..", "fixtures", "mainnet_golden_snapshot.json");
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
    try {
      resetSnapshotToSeed();
      const tampered = structuredClone(fixture) as Record<string, unknown> & {
        coingecko: { simple_price: { solana: { usd: number } } };
      };
      tampered.coingecko.simple_price.solana.usd = 99999;
      const rejected = await verifyAndLoadExternalSnapshot(tampered, "tampered.json");
      expect(rejected.loaded).toBe(false);
      expect(rejected.verified).toBe(false);
      expect(rejected.reason).toMatch(/mismatch/i);
      expect(getSnapshotBundle()).toBe(SEED_SNAPSHOT_BUNDLE);
      expect(await getSnapshotSha256()).toBe(SEED_SNAPSHOT_SHA256);

      // Missing digest also rejected
      const missing = { captured_at_utc: "2026-12-05T16:00:00Z" };
      const noSha = await verifyAndLoadExternalSnapshot(missing, "nosha.json");
      expect(noSha.loaded).toBe(false);
      expect(getSnapshotBundle()).toBe(SEED_SNAPSHOT_BUNDLE);

      // Authentic fixture passes verification
      const accepted = await verifyAndLoadExternalSnapshot(fixture, "fixtures/mainnet_golden_snapshot.json");
      expect(accepted.loaded).toBe(true);
      expect(accepted.verified).toBe(true);
      expect(accepted.snapshot_sha256).toBe("956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4");
      expect(await getSnapshotSha256()).toBe("956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4");
    } finally {
      resetSnapshotToSeed();
    }
  });
});
