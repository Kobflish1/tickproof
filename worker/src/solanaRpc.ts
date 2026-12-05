import type {
  HygieneFlag,
  HygieneResult,
  HygieneStatus,
  MeteoraDlmmExtra,
  RpcPoolState,
  Token2022MintInfo,
  Token2022PausableConfig,
  Token2022PermanentDelegate,
  Token2022ScaledUiAmountConfig,
  Token2022TransferFeeConfig,
  Token2022TransferHook
} from "./types.js";

// Program IDs (Solana Mainnet)
export const RAYDIUM_CLMM_PROGRAM_ID = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
export const ORCA_WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const METEORA_DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const SPL_MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

// Verified Anchor discriminators (8-byte sha256("account:<Name>")[0..8])
export const DISC_RAYDIUM_POOL_STATE = "f7ede3f5d7c3de46";
export const DISC_RAYDIUM_AMM_CONFIG = "daf42168cbcb2b6f";
export const DISC_ORCA_WHIRLPOOL = "3f95d10ce1806309";
export const DISC_METEORA_LB_PAIR = "210b3162b565b10d";

// Canonical Solana quote/anchor mints
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
export const SYSTEM_ZERO_PUBKEY = "11111111111111111111111111111111";

export const CANONICAL_ANCHOR_MINTS = new Set<string>([WSOL_MINT, USDC_MINT, USDT_MINT]);

/**
 * BR-03: STRICTLY Solana Token-2022 Backed Finance xStocks allowlist.
 * EVM/BNB Chain bStocks (nvdab, crclb, spcxb, googlb) are NEVER included here.
 */
export const BACKED_XSTOCKS_ALLOWLIST: Record<string, { symbol: string; coinId: string; name: string }> = {
  XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W: {
    symbol: "SPYx",
    coinId: "sp500-xstock",
    name: "SP500 xStock"
  },
  Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh: {
    symbol: "NVDAx",
    coinId: "nvidia-xstock",
    name: "NVIDIA xStock"
  },
  XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB: {
    symbol: "TSLAx",
    coinId: "tesla-xstock",
    name: "Tesla xStock"
  },
  XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1: {
    symbol: "CRCLx",
    coinId: "circle-xstock",
    name: "Circle xStock"
  },
  Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ: {
    symbol: "QQQx",
    coinId: "nasdaq-xstock",
    name: "Nasdaq xStock"
  }
};

// Live Mainnet rent references (BR-09: never hardcode stale 2,039,280 lamports!)
export const REFERENCE_ATA_RENT_SPL_165B = 1_488_440;
export const REFERENCE_ATA_RENT_TOKEN2022_175B = 1_539_240;

export const MAX_ACCOUNTS_PER_RPC_BATCH = 10;
export const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE58_ALPHABET.length; i++) {
  BASE58_MAP[BASE58_ALPHABET.charCodeAt(i)] = i;
}

export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros++;
  }
  let num = 0n;
  for (let i = leadingZeros; i < bytes.length; i++) {
    num = (num << 8n) | BigInt(bytes[i]!);
  }
  const chars: string[] = [];
  while (num > 0n) {
    const rem = Number(num % 58n);
    num /= 58n;
    chars.push(BASE58_ALPHABET[rem]!);
  }
  for (let i = 0; i < leadingZeros; i++) {
    chars.push("1");
  }
  return chars.reverse().join("");
}

export function base58Decode(str: string): Uint8Array {
  if (str.length === 0) return new Uint8Array(0);
  let leadingOnes = 0;
  while (leadingOnes < str.length && str[leadingOnes] === "1") {
    leadingOnes++;
  }
  let num = 0n;
  for (let i = leadingOnes; i < str.length; i++) {
    const code = str.charCodeAt(i);
    const val = code < 128 ? BASE58_MAP[code]! : -1;
    if (val < 0) {
      throw new Error(`Invalid Base58 character at index ${i}`);
    }
    num = num * 58n + BigInt(val);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  const out = new Uint8Array(leadingOnes + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leadingOnes + i] = bytes[bytes.length - 1 - i]!;
  }
  return out;
}

export function isValidBase58Pubkey(value: string): boolean {
  if (typeof value !== "string" || !BASE58_REGEX.test(value)) return false;
  try {
    return base58Decode(value).length === 32;
  } catch {
    return false;
  }
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0) throw new Error("Odd hex string length");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function readU64LE(bytes: Uint8Array, offset: number): bigint {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return dv.getBigUint64(offset, true);
}

export function readI64LE(bytes: Uint8Array, offset: number): bigint {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return dv.getBigInt64(offset, true);
}

export function readU128LE(bytes: Uint8Array, offset: number): bigint {
  const lo = readU64LE(bytes, offset);
  const hi = readU64LE(bytes, offset + 8);
  return (hi << 64n) | lo;
}

export function readPubkey(bytes: Uint8Array, offset: number): string {
  return base58Encode(bytes.subarray(offset, offset + 32));
}

export function formatBigIntScaled(value: bigint, decimals: number): string {
  if (decimals <= 0) return value.toString();
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const s = abs.toString().padStart(decimals + 1, "0");
  const intPart = s.slice(0, s.length - decimals);
  const fracPart = s.slice(s.length - decimals).replace(/0+$/, "");
  const body = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return neg ? `-${body}` : body;
}

/**
 * Compute approximate human display price from u128 sqrtPriceX64 (Q64.64).
 * Exact arithmetic remains on the string `sqrt_price_x64` field via `decimal.js` prec=50 (BR-07).
 */
export function sqrtPriceX64ToDisplayPrice(sqrtPriceX64: bigint, dec0: number, dec1: number): number | null {
  if (sqrtPriceX64 <= 0n) return null;
  // Scale numerator by 10^18 in BigInt to avoid premature truncation before dividing by 2^128
  const sq = sqrtPriceX64 * sqrtPriceX64;
  const scaled = (sq * 1_000_000_000_000_000_000n) >> 128n;
  const rawRatio = Number(scaled) / 1e18;
  const decAdj = Math.pow(10, dec0 - dec1);
  const px = rawRatio * decAdj;
  return Number.isFinite(px) && px > 0 ? px : null;
}

export interface DecodedRaydiumPoolState {
  discriminator_hex: string;
  account_bytes: number;
  bump: number;
  amm_config: string;
  owner: string;
  mint0: string;
  mint1: string;
  vault0: string;
  vault1: string;
  observation_key: string;
  dec0: number;
  dec1: number;
  tick_spacing: number;
  active_liquidity_raw: string;
  sqrt_price_x64: string;
  tick_current: number;
}

/**
 * Raydium CLMM PoolState (1544B, Anchor disc f7ede3f5d7c3de46).
 */
export function decodeRaydiumClmmPoolState(data: Uint8Array): DecodedRaydiumPoolState {
  if (data.length !== 1544) {
    throw new Error(`Raydium PoolState length mismatch: expected 1544, got ${data.length}`);
  }
  const disc = bytesToHex(data.subarray(0, 8));
  if (disc !== DISC_RAYDIUM_POOL_STATE) {
    throw new Error(`Raydium PoolState discriminator mismatch: expected ${DISC_RAYDIUM_POOL_STATE}, got ${disc}`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    discriminator_hex: disc,
    account_bytes: data.length,
    bump: data[8]!,
    amm_config: readPubkey(data, 9),
    owner: readPubkey(data, 41),
    mint0: readPubkey(data, 73),
    mint1: readPubkey(data, 105),
    vault0: readPubkey(data, 137),
    vault1: readPubkey(data, 169),
    observation_key: readPubkey(data, 201),
    dec0: data[233]!,
    dec1: data[234]!,
    tick_spacing: dv.getUint16(235, true),
    active_liquidity_raw: readU128LE(data, 237).toString(),
    sqrt_price_x64: readU128LE(data, 253).toString(),
    tick_current: dv.getInt32(269, true)
  };
}

export interface DecodedRaydiumAmmConfig {
  discriminator_hex: string;
  account_bytes: number;
  bump: number;
  index: number;
  owner: string;
  protocol_fee_rate_ppm: number;
  trade_fee_rate_ppm: number;
  tick_spacing: number;
  fund_fee_rate_ppm: number;
  net_lp_fee_bps: number;
  net_lp_fee_bps_exact: string;
}

/**
 * Raydium CLMM AmmConfig (117B, Anchor disc daf42168cbcb2b6f).
 * Exact net LP fee bps = trade_ppm * (1_000_000 - proto_ppm - fund_ppm) / 100_000_000 (BR-09).
 */
export function decodeRaydiumAmmConfig(data: Uint8Array): DecodedRaydiumAmmConfig {
  if (data.length !== 117) {
    throw new Error(`Raydium AmmConfig length mismatch: expected 117, got ${data.length}`);
  }
  const disc = bytesToHex(data.subarray(0, 8));
  if (disc !== DISC_RAYDIUM_AMM_CONFIG) {
    throw new Error(`Raydium AmmConfig discriminator mismatch: expected ${DISC_RAYDIUM_AMM_CONFIG}, got ${disc}`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const proto = dv.getUint32(43, true);
  const trade = dv.getUint32(47, true);
  const tickSpacing = dv.getUint16(51, true);
  const fund = dv.getUint32(53, true);

  const lpSharePpm = Math.max(0, 1_000_000 - proto - fund);
  const numer = BigInt(trade) * BigInt(lpSharePpm);
  const exact = formatBigIntScaled(numer, 8);
  return {
    discriminator_hex: disc,
    account_bytes: data.length,
    bump: data[8]!,
    index: dv.getUint16(9, true),
    owner: readPubkey(data, 11),
    protocol_fee_rate_ppm: proto,
    trade_fee_rate_ppm: trade,
    tick_spacing: tickSpacing,
    fund_fee_rate_ppm: fund,
    net_lp_fee_bps: Number(exact),
    net_lp_fee_bps_exact: exact
  };
}

export interface DecodedOrcaWhirlpool {
  discriminator_hex: string;
  account_bytes: number;
  whirlpools_config: string;
  bump: number;
  tick_spacing: number;
  fee_rate_ppm: number;
  protocol_fee_rate_bps: number;
  active_liquidity_raw: string;
  sqrt_price_x64: string;
  tick_current: number;
  mint_a: string;
  vault_a: string;
  mint_b: string;
  vault_b: string;
  net_lp_fee_bps: number;
  net_lp_fee_bps_exact: string;
}

/**
 * Orca Whirlpool (653B, Anchor disc 3f95d10ce1806309).
 * `protocol_fee_rate` denominator is 10_000 (bps of fee).
 * Exact net LP fee bps = fee_ppm * (10_000 - proto_bps) / 1_000_000 (BR-09).
 */
export function decodeOrcaWhirlpool(data: Uint8Array): DecodedOrcaWhirlpool {
  if (data.length !== 653) {
    throw new Error(`Orca Whirlpool length mismatch: expected 653, got ${data.length}`);
  }
  const disc = bytesToHex(data.subarray(0, 8));
  if (disc !== DISC_ORCA_WHIRLPOOL) {
    throw new Error(`Orca Whirlpool discriminator mismatch: expected ${DISC_ORCA_WHIRLPOOL}, got ${disc}`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const feeRatePpm = dv.getUint16(45, true);
  const protoBps = dv.getUint16(47, true);
  const lpShareBps = Math.max(0, 10_000 - protoBps);
  const numer = BigInt(feeRatePpm) * BigInt(lpShareBps);
  const exact = formatBigIntScaled(numer, 6);

  return {
    discriminator_hex: disc,
    account_bytes: data.length,
    whirlpools_config: readPubkey(data, 8),
    bump: data[40]!,
    tick_spacing: dv.getUint16(41, true),
    fee_rate_ppm: feeRatePpm,
    protocol_fee_rate_bps: protoBps,
    active_liquidity_raw: readU128LE(data, 49).toString(),
    sqrt_price_x64: readU128LE(data, 65).toString(),
    tick_current: dv.getInt32(81, true),
    mint_a: readPubkey(data, 101),
    vault_a: readPubkey(data, 133),
    mint_b: readPubkey(data, 181),
    vault_b: readPubkey(data, 213),
    net_lp_fee_bps: Number(exact),
    net_lp_fee_bps_exact: exact
  };
}

export interface DecodedMeteoraLbPair {
  discriminator_hex: string;
  account_bytes: number;
  token_x_mint: string;
  token_y_mint: string;
  reserve_x: string;
  reserve_y: string;
  extra: MeteoraDlmmExtra;
  net_lp_fee_bps: number;
  net_lp_fee_bps_exact: string;
  trade_fee_ppm_decayed: number;
}

const METEORA_MAX_FEE_RATE = 100_000_000n; // 10% at FEE_PRECISION = 1e9
const METEORA_VAR_FEE_SCALE = 100_000_000_000n; // 1e11

function computeMeteoraVariableFee(va: bigint, binStep: number, variableFeeControl: number): bigint {
  if (va <= 0n || binStep <= 0 || variableFeeControl <= 0) return 0n;
  const prod = va * BigInt(binStep);
  const sq = prod * prod;
  const vfc = BigInt(variableFeeControl);
  // Ceiling division matching lb_clmm on-chain formula & packages/quant/src/fees.ts
  return (sq * vfc + (METEORA_VAR_FEE_SCALE - 1n)) / METEORA_VAR_FEE_SCALE;
}

/**
 * Meteora DLMM LbPair (904B, Anchor disc 210b3162b565b10d).
 * Verified live against 4 Mainnet SOL/USDC pools (`BGm1tav5...`, `5rCf1DM8...`, `HTvjzsfX...`, `BVRbyLjj...`):
 * - StaticParameters @8..40 (32B):
 *   base_factor u16 @8, filter_period u16 @10, decay_period u16 @12, reduction_factor u16 @14,
 *   variable_fee_control u32 @16, max_volatility_accumulator u32 @20, min_bin_id i32 @24,
 *   max_bin_id i32 @28, protocol_share u16 @32, base_fee_power_factor u8 @34, padding [u8;5] @35
 * - VariableParameters @40..72 (32B):
 *   volatility_accumulator u32 @40, volatility_reference u32 @44, index_reference i32 @48,
 *   padding [u8;4] @52, last_update_timestamp i64 @56, padding_1 [u8;8] @64
 * - Header @72..88:
 *   bump_seed @72, bin_step_seed @73, pair_type u8 @75, active_id i32 @76, bin_step u16 @80, status u8 @82
 * - Pubkeys @88..216:
 *   token_x_mint @88, token_y_mint @120, reserve_x @152, reserve_y @184
 */
export function decodeMeteoraDlmmLbPair(
  data: Uint8Array,
  referenceTsSec?: number
): DecodedMeteoraLbPair {
  if (data.length !== 904) {
    throw new Error(`Meteora LbPair length mismatch: expected 904, got ${data.length}`);
  }
  const disc = bytesToHex(data.subarray(0, 8));
  if (disc !== DISC_METEORA_LB_PAIR) {
    throw new Error(`Meteora LbPair discriminator mismatch: expected ${DISC_METEORA_LB_PAIR}, got ${disc}`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);

  // StaticParameters @8
  const baseFactor = dv.getUint16(8, true);
  const filterPeriod = dv.getUint16(10, true);
  const decayPeriod = dv.getUint16(12, true);
  const reductionFactor = dv.getUint16(14, true);
  const variableFeeControl = dv.getUint32(16, true);
  const maxVolatilityAccumulator = dv.getUint32(20, true);
  const minBinId = dv.getInt32(24, true);
  const maxBinId = dv.getInt32(28, true);
  const protocolShare = dv.getUint16(32, true);
  const baseFeePowerFactor = data[34]!;

  // VariableParameters @40
  const vaRaw = dv.getUint32(40, true);
  const vr = dv.getUint32(44, true);
  const indexRef = dv.getInt32(48, true);
  const lastUpdateTs = readI64LE(data, 56);

  // Header @75
  const pairType = data[75]!;
  const activeId = dv.getInt32(76, true);
  const binStep = dv.getUint16(80, true);
  const status = data[82]!;

  // Pubkeys @88..216
  const tokenXMint = readPubkey(data, 88);
  const tokenYMint = readPubkey(data, 120);
  const reserveX = readPubkey(data, 152);
  const reserveY = readPubkey(data, 184);

  // Apply Meteora time-decay to volatility_accumulator (pure BigInt matching packages/quant/src/fees.ts)
  const vaRawBig = BigInt(vaRaw);
  let vaDecayedBig = vaRawBig;
  if (referenceTsSec !== undefined && Number.isFinite(referenceTsSec)) {
    const elapsed = BigInt(Math.trunc(referenceTsSec)) - lastUpdateTs;
    if (elapsed >= BigInt(decayPeriod)) {
      vaDecayedBig = 0n;
    } else if (elapsed >= BigInt(filterPeriod)) {
      vaDecayedBig = (vaRawBig * BigInt(reductionFactor)) / 10_000n;
    }
  }
  const vaDecayed = Number(vaDecayedBig);

  const clampedPower = Math.min(baseFeePowerFactor, 18);
  const baseFeeRate =
    BigInt(baseFactor) * BigInt(binStep) * 10n * 10n ** BigInt(clampedPower);
  const varFeeRaw = computeMeteoraVariableFee(vaRawBig, binStep, variableFeeControl);
  const varFeeDecayed = computeMeteoraVariableFee(vaDecayedBig, binStep, variableFeeControl);

  const totalRaw = baseFeeRate + varFeeDecayed;
  const totalFeeRate = totalRaw > METEORA_MAX_FEE_RATE ? METEORA_MAX_FEE_RATE : totalRaw;

  // Exact pure-BigInt fee split matching packages/quant/src/fees.ts with zero premature integer truncation:
  //   FEE_PRECISION = 1e9 => 1 bps = 1e5 units; protocol_share has denominator 10_000 (1e4).
  //   grossFeeBps = totalFeeRate / 1e5
  //   netLpFeeBps = totalFeeRate * (10_000 - protocolShare) / 1e9
  const clampedProtoShare = Math.min(10_000, Math.max(0, protocolShare));
  const lpShareBps = BigInt(10_000 - clampedProtoShare);
  const netLpExact = formatBigIntScaled(totalFeeRate * lpShareBps, 9);
  const protoFeeExact = formatBigIntScaled(totalFeeRate * BigInt(clampedProtoShare), 9);
  const baseFeeBps = Number(formatBigIntScaled(baseFeeRate, 5));
  const varFeeBpsRaw = Number(formatBigIntScaled(varFeeRaw, 5));
  const varFeeBpsDecayed = Number(formatBigIntScaled(varFeeDecayed, 5));
  const totalFeeBpsDecayed = Number(formatBigIntScaled(totalFeeRate, 5));

  return {
    discriminator_hex: disc,
    account_bytes: data.length,
    token_x_mint: tokenXMint,
    token_y_mint: tokenYMint,
    reserve_x: reserveX,
    reserve_y: reserveY,
    net_lp_fee_bps: Number(netLpExact),
    net_lp_fee_bps_exact: netLpExact,
    trade_fee_ppm_decayed: Number(formatBigIntScaled(totalFeeRate, 3)),
    extra: {
      base_factor: baseFactor,
      filter_period: filterPeriod,
      decay_period: decayPeriod,
      reduction_factor: reductionFactor,
      variable_fee_control: variableFeeControl,
      max_volatility_accumulator: maxVolatilityAccumulator,
      min_bin_id: minBinId,
      max_bin_id: maxBinId,
      protocol_share_bps: protocolShare,
      base_fee_power_factor: baseFeePowerFactor,
      volatility_accumulator: vaRaw,
      volatility_accumulator_decayed: vaDecayed,
      volatility_reference: vr,
      index_reference: indexRef,
      last_update_timestamp: lastUpdateTs.toString(),
      active_id: activeId,
      bin_step: binStep,
      pair_type: pairType,
      status,
      base_fee_bps: baseFeeBps,
      variable_fee_bps_raw: varFeeBpsRaw,
      variable_fee_bps_decayed: varFeeBpsDecayed,
      total_fee_bps_decayed: totalFeeBpsDecayed,
      protocol_fee_bps_exact: protoFeeExact,
      net_lp_fee_bps_exact: netLpExact
    }
  };
}

export interface DecodedSplTokenAccount {
  mint: string;
  owner: string;
  amount_raw: string;
  state: number;
}

/**
 * SPL Token / Token-2022 Token Account (>= 165B).
 * Reads raw u64 LE `amount` strictly at byte offset 64 — NEVER pre-scaled `uiAmount` (BR-10).
 */
export function decodeSplTokenAccount(data: Uint8Array): DecodedSplTokenAccount {
  if (data.length < 165) {
    throw new Error(`SPL Token account length mismatch: expected >= 165, got ${data.length}`);
  }
  return {
    mint: readPubkey(data, 0),
    owner: readPubkey(data, 32),
    amount_raw: readU64LE(data, 64).toString(),
    state: data[108]!
  };
}

/**
 * SPL Mint / Token-2022 Mint (>= 82B) + Token-2022 TLV stream starting strictly at byte 166
 * when `accountType @165 === 1` (BR-10).
 * Supports TLV types:
 *  - 1  TransferFeeConfig (108B)
 *  - 12 PermanentDelegate (32B)
 *  - 14 TransferHook (64B)
 *  - 25 ScaledUiAmountConfig (56B)
 *  - 26 PausableConfig (33B)
 */
export function decodeSplMintWithTlv(
  data: Uint8Array,
  mintAddress: string,
  ownerProgram: string,
  referenceTsSec: number
): Token2022MintInfo {
  if (data.length < 82) {
    throw new Error(`SPL Mint length mismatch: expected >= 82, got ${data.length}`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const mintAuthOpt = dv.getUint32(0, true);
  const mintAuthority = mintAuthOpt === 1 ? readPubkey(data, 4) : null;
  const supplyRaw = readU64LE(data, 36).toString();
  const decimals = data[44]!;
  const isInitialized = data[45]! === 1;
  const freezeAuthOpt = dv.getUint32(46, true);
  const freezeAuthority = freezeAuthOpt === 1 ? readPubkey(data, 50) : null;

  const isToken2022 = ownerProgram === TOKEN_2022_PROGRAM_ID;
  const accountTypeAt165 = isToken2022 && data.length > 165 ? data[165]! : null;
  const hasTlv = isToken2022 && data.length > 166 && accountTypeAt165 === 1;

  const allTlvTypes: number[] = [];
  let transferFeeConfig: Token2022TransferFeeConfig | null = null;
  let permanentDelegate: Token2022PermanentDelegate | null = null;
  let transferHook: Token2022TransferHook | null = null;
  let scaledUiAmount: Token2022ScaledUiAmountConfig | null = null;
  let pausable: Token2022PausableConfig | null = null;

  if (hasTlv) {
    let pos = 166;
    while (pos + 4 <= data.length) {
      const extType = dv.getUint16(pos, true);
      const extLen = dv.getUint16(pos + 2, true);
      if (extType === 0 && extLen === 0) break;
      const valStart = pos + 4;
      const valEnd = valStart + extLen;
      if (valEnd > data.length) break;

      allTlvTypes.push(extType);
      const val = data.subarray(valStart, valEnd);
      const vdv = new DataView(val.buffer, val.byteOffset, val.byteLength);

      if (extType === 1 && extLen >= 108) {
        transferFeeConfig = {
          tlv_type: 1,
          byte_length: extLen,
          transfer_fee_config_authority: readPubkey(val, 0),
          withdraw_withheld_authority: readPubkey(val, 32),
          withheld_amount: readU64LE(val, 64).toString(),
          older_transfer_fee: {
            epoch: readU64LE(val, 72).toString(),
            maximum_fee: readU64LE(val, 80).toString(),
            transfer_fee_basis_points: vdv.getUint16(88, true)
          },
          newer_transfer_fee: {
            epoch: readU64LE(val, 90).toString(),
            maximum_fee: readU64LE(val, 98).toString(),
            transfer_fee_basis_points: vdv.getUint16(106, true)
          }
        };
      } else if (extType === 12 && extLen >= 32) {
        permanentDelegate = {
          tlv_type: 12,
          byte_length: extLen,
          delegate: readPubkey(val, 0)
        };
      } else if (extType === 14 && extLen >= 64) {
        transferHook = {
          tlv_type: 14,
          byte_length: extLen,
          authority: readPubkey(val, 0),
          program_id: readPubkey(val, 32)
        };
      } else if (extType === 25 && extLen === 56) {
        const authority = readPubkey(val, 0);
        const rawMultiplier = vdv.getFloat64(32, true);
        const effTs = readI64LE(val, 40);
        const rawNewMultiplier = vdv.getFloat64(48, true);
        const hasValidOld = Number.isFinite(rawMultiplier) && rawMultiplier > 0;
        const hasValidNew = Number.isFinite(rawNewMultiplier) && rawNewMultiplier > 0;
        const useNew = BigInt(Math.floor(referenceTsSec)) >= effTs && hasValidNew;
        if (useNew || hasValidOld) {
          const activeMultiplier = useNew ? rawNewMultiplier : rawMultiplier;
          const multiplier = hasValidOld ? rawMultiplier : rawNewMultiplier;
          const newMultiplier = hasValidNew ? rawNewMultiplier : rawMultiplier;
          const phantomPremiumBps = Number(((activeMultiplier - 1) * 10_000).toFixed(4));
          scaledUiAmount = {
            tlv_type: 25,
            byte_length: 56,
            authority,
            multiplier,
            new_multiplier_effective_timestamp: effTs.toString(),
            new_multiplier: newMultiplier,
            active_multiplier: activeMultiplier,
            phantom_premium_bps: phantomPremiumBps,
            reference_ts_sec: Math.floor(referenceTsSec),
            disclosure:
              "On-chain Token-2022 TLV type 25 stores only the 2 most recent multipliers (multiplier, new_multiplier)."
          };
        }
      } else if (extType === 26 && extLen === 33) {
        pausable = {
          tlv_type: 26,
          byte_length: 33,
          authority: readPubkey(val, 0),
          paused: val[32]! !== 0
        };
      }

      pos = valEnd;
    }
  }

  return {
    mint: mintAddress,
    owner_program: ownerProgram,
    is_token_2022: isToken2022,
    byte_length: data.length,
    mint_authority: mintAuthority,
    freeze_authority: freezeAuthority,
    supply_raw: supplyRaw,
    decimals,
    is_initialized: isInitialized,
    account_type_at_165: accountTypeAt165,
    tlv_offset: hasTlv ? 166 : null,
    all_tlv_types: allTlvTypes,
    transfer_fee_config: transferFeeConfig,
    permanent_delegate: permanentDelegate,
    transfer_hook: transferHook,
    scaled_ui_amount: scaledUiAmount,
    pausable
  };
}

export interface HygieneEvalInput {
  mint0: string;
  mint1: string;
  dec0: number | null;
  dec1: number | null;
  vault0_raw: string | null;
  vault1_raw: string | null;
  mint0_ref_usd: number | null;
  mint1_ref_usd: number | null;
  token2022_mint0: Token2022MintInfo | null;
  token2022_mint1: Token2022MintInfo | null;
  reported_tvl_usd: number;
  volume_24h_usd: number;
  created_at_utc: string | null;
  reference_ts_utc: string;
  unique_traders_24h: number | null;
}

function rawToHumanApprox(raw: string | null, decimals: number | null): number | null {
  if (raw === null || decimals === null || decimals < 0) return null;
  try {
    const bi = BigInt(raw);
    return Number(formatBigIntScaled(bi, decimals));
  } catch {
    return null;
  }
}

export function computeIsReversedOrientation(mint0: string, mint1: string): boolean {
  const mint0IsAnchor = CANONICAL_ANCHOR_MINTS.has(mint0);
  const mint1IsAnchor = CANONICAL_ANCHOR_MINTS.has(mint1);
  return (
    (mint0IsAnchor && !mint1IsAnchor) ||
    ((mint0 === USDC_MINT || mint0 === USDT_MINT) && mint1 === WSOL_MINT)
  );
}

export function isTrustedRefMint(mint: string): boolean {
  return CANONICAL_ANCHOR_MINTS.has(mint) || Boolean(BACKED_XSTOCKS_ALLOWLIST[mint]);
}

export function redactUrlHostOnly(rawUrl: string): string {
  try {
    return new URL(rawUrl).host || "<redacted-rpc>";
  } catch {
    return "<redacted-rpc>";
  }
}

function sanitizeRpcError(err: unknown, rpcUrl: string): Error {
  const host = redactUrlHostOnly(rpcUrl);
  let msg = err instanceof Error ? err.message : String(err ?? "RPC call failed");
  if (rpcUrl && msg.includes(rpcUrl)) {
    msg = msg.split(rpcUrl).join(host);
  }
  // Redact any embedded HTTP(S) URLs (including query strings, auth credentials, or path API tokens)
  msg = msg.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => redactUrlHostOnly(match));
  // Redact residual api-key / token query parameters if any leaked without scheme
  msg = msg.replace(/([?&](?:api[-_]?key|key|token|x[-_]cg[-_][^=&]+)=)[^&\s"'<>]+/gi, "$1<redacted>");
  return new Error(msg);
}

/**
 * Deterministic symmetric pool hygiene classifier (BR-13).
 * Precedence: QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED.
 * - Values BOTH vaults when `both_ref_priced === true` (zero false positive on Orca SOL/USDC).
 * - Leaves `trusted_tvl_usd = null` when either vault is missing on a dual-ref pool (never falls through to 2x single-anchor).
 * - Uses deterministic `reference_ts_utc` (never wall-clock Date.now()).
 * - Retains non-expiring RPC-free Vol/TVL spoof check past day 14.
 * - Flags Q5 single-vault supply concentration (>99%) even when mint/freeze authorities are null.
 */
export function classifyPoolHygiene(input: HygieneEvalInput): HygieneResult {
  const flags: HygieneFlag[] = [];
  const mint0IsAnchor = CANONICAL_ANCHOR_MINTS.has(input.mint0);
  const mint1IsAnchor = CANONICAL_ANCHOR_MINTS.has(input.mint1);
  // Reversed if mint0 is canonical quote/anchor and mint1 is non-anchor (e.g. MONERO/SOL where mint0=WSOL)
  // For SOL/USDC, mint0=WSOL and mint1=USDC: standard orientation (SOL is base, USDC is quote).
  const isReversedOrientation = computeIsReversedOrientation(input.mint0, input.mint1);

  const allowlistedSymbols: string[] = [];
  const a0 = BACKED_XSTOCKS_ALLOWLIST[input.mint0];
  const a1 = BACKED_XSTOCKS_ALLOWLIST[input.mint1];
  if (a0) allowlistedSymbols.push(a0.symbol);
  if (a1) allowlistedSymbols.push(a1.symbol);
  const mint0IsTrusted = mint0IsAnchor || Boolean(a0);
  const mint1IsTrusted = mint1IsAnchor || Boolean(a1);
  const isAllowlistedXstock = allowlistedSymbols.length > 0;
  // Require BOTH sides to be trusted (canonical anchor or allowlisted xStock) before relaxing Q1..Q5 or assigning ISSUER_REGULATED_RWA.
  const isAllowlistedXstockPair = isAllowlistedXstock && mint0IsTrusted && mint1IsTrusted;

  const ref0 =
    input.mint0_ref_usd !== null && Number.isFinite(input.mint0_ref_usd) && input.mint0_ref_usd > 0
      ? input.mint0_ref_usd
      : null;
  const ref1 =
    input.mint1_ref_usd !== null && Number.isFinite(input.mint1_ref_usd) && input.mint1_ref_usd > 0
      ? input.mint1_ref_usd
      : null;
  const bothRefPriced =
    ref0 !== null && ref1 !== null && isTrustedRefMint(input.mint0) && isTrustedRefMint(input.mint1);

  const rawM0 = input.token2022_mint0?.scaled_ui_amount?.active_multiplier;
  const rawM1 = input.token2022_mint1?.scaled_ui_amount?.active_multiplier;
  const m0 = typeof rawM0 === "number" && Number.isFinite(rawM0) && rawM0 > 0 ? rawM0 : 1;
  const m1 = typeof rawM1 === "number" && Number.isFinite(rawM1) && rawM1 > 0 ? rawM1 : 1;

  const v0HumanRaw = rawToHumanApprox(input.vault0_raw, input.dec0);
  const v1HumanRaw = rawToHumanApprox(input.vault1_raw, input.dec1);

  let trustedTvlUsd: number | null = null;
  if (bothRefPriced) {
    if (v0HumanRaw !== null && v1HumanRaw !== null) {
      // Full two-sided vault valuation (prevents false quarantine on asymmetric concentrated CLMM pools!)
      trustedTvlUsd = v0HumanRaw * m0 * ref0 + v1HumanRaw * m1 * ref1;
    }
    // If either vault is null on a dual-ref pool, leave trustedTvlUsd = null
    // (never fall through to 2x single-anchor, avoiding false 6.14x quarantine on Orca SOL/USDC).
  } else if (mint0IsAnchor && ref0 !== null && v0HumanRaw !== null) {
    trustedTvlUsd = 2 * (v0HumanRaw * m0 * ref0);
  } else if (mint1IsAnchor && ref1 !== null && v1HumanRaw !== null) {
    trustedTvlUsd = 2 * (v1HumanRaw * m1 * ref1);
  } else if (
    v0HumanRaw !== null &&
    v1HumanRaw !== null &&
    !mint0IsAnchor &&
    !mint1IsAnchor &&
    !isAllowlistedXstockPair
  ) {
    // Both vaults were decoded, but neither mint is a canonical anchor (nor an allowlisted xStock pair).
    trustedTvlUsd = 0;
  }

  const reportedTvl = Number.isFinite(input.reported_tvl_usd) && input.reported_tvl_usd >= 0
    ? input.reported_tvl_usd
    : 0;
  const vol24h = Number.isFinite(input.volume_24h_usd) && input.volume_24h_usd >= 0
    ? input.volume_24h_usd
    : 0;

  const inflationRatio =
    trustedTvlUsd !== null && trustedTvlUsd > 0 ? reportedTvl / trustedTvlUsd : null;
  const volToTvl = reportedTvl > 0 ? vol24h / reportedTvl : null;

  let ageDays: number | null = null;
  if (input.created_at_utc) {
    const createdMs = Date.parse(input.created_at_utc);
    const refMs = Date.parse(input.reference_ts_utc);
    if (Number.isFinite(createdMs) && Number.isFinite(refMs)) {
      ageDays = (refMs - createdMs) / 86_400_000;
    }
  }

  // Q1: Anchor reserve inflation (> 5x vs full/2x-anchor trusted TVL, or zero trusted anchor reserve on > $50k TVL)
  let severeQ1 = false;
  if (trustedTvlUsd === 0 && reportedTvl > 50_000) {
    if (!isAllowlistedXstockPair) {
      severeQ1 = true;
      flags.push({
        code: "Q1_ANCHOR_RESERVE_INFLATION",
        severity: "CRITICAL",
        message: `Zero trusted on-chain anchor vault value ($0.00) backing $${reportedTvl.toFixed(2)} reported TVL.`,
        metric: null
      });
    } else {
      flags.push({
        code: "Q1_ANCHOR_RESERVE_INFLATION",
        severity: "WARN",
        message: `Trusted on-chain vault value reads $0.00 against $${reportedTvl.toFixed(2)} reported TVL.`,
        metric: null
      });
    }
  } else if (inflationRatio !== null) {
    if (!isAllowlistedXstockPair && inflationRatio > 5) {
      severeQ1 = true;
      flags.push({
        code: "Q1_ANCHOR_RESERVE_INFLATION",
        severity: "CRITICAL",
        message: `Reported TVL is ${inflationRatio.toFixed(2)}x trusted on-chain vault value ($${trustedTvlUsd!.toFixed(2)}).`,
        metric: Number(inflationRatio.toFixed(2))
      });
    } else if (inflationRatio > 2.5) {
      flags.push({
        code: "Q1_ANCHOR_RESERVE_INFLATION",
        severity: "WARN",
        message: `Reported TVL diverges ${inflationRatio.toFixed(2)}x from trusted vault estimate.`,
        metric: Number(inflationRatio.toFixed(2))
      });
    }
  }

  // Q2: Non-expiring Vol/TVL anomaly (retains RPC-free spoof protection past day 14!)
  let severeQ2 = false;
  let hasQ2 = false;
  if (!isAllowlistedXstockPair && volToTvl !== null) {
    if (reportedTvl >= 1_000_000 && volToTvl < 0.005) {
      hasQ2 = true;
      severeQ2 = (reportedTvl >= 50_000_000) || (reportedTvl >= 10_000_000 && volToTvl < 0.002);
      flags.push({
        code: "Q2_VOL_TVL_ANOMALY",
        severity: severeQ2 ? "CRITICAL" : "WARN",
        message: `24h Vol/TVL is ${(volToTvl * 100).toFixed(4)}% on $${(reportedTvl / 1e6).toFixed(2)}M reported TVL (non-expiring check).`,
        metric: Number(volToTvl.toFixed(6))
      });
    } else if (reportedTvl >= 250_000 && volToTvl < 0.002) {
      hasQ2 = true;
      flags.push({
        code: "Q2_VOL_TVL_ANOMALY",
        severity: "WARN",
        message: `Low 24h Vol/TVL (${(volToTvl * 100).toFixed(4)}%) relative to reported TVL.`,
        metric: Number(volToTvl.toFixed(6))
      });
    }
  }

  // Q3: Immature pool (< 14d relative to deterministic reference_ts_utc) with huge TVL
  let hasQ3 = false;
  if (!isAllowlistedXstockPair && ageDays !== null && ageDays < 14 && reportedTvl >= 10_000_000) {
    hasQ3 = true;
    flags.push({
      code: "Q3_IMMATURE_HIGH_TVL",
      severity: "CRITICAL",
      message: `Pool is only ${Math.max(0, ageDays).toFixed(2)} days old with $${(reportedTvl / 1e6).toFixed(2)}M reported TVL.`,
      metric: Number(Math.max(0, ageDays).toFixed(2))
    });
  }

  // Q4: Low unique traders on high TVL pool
  let hasQ4 = false;
  if (
    !isAllowlistedXstockPair &&
    reportedTvl >= 1_000_000 &&
    input.unique_traders_24h !== null &&
    input.unique_traders_24h < 25
  ) {
    hasQ4 = true;
    flags.push({
      code: "Q4_LOW_UNIQUE_TRADERS",
      severity: input.unique_traders_24h <= 10 ? "CRITICAL" : "WARN",
      message: `Only ${input.unique_traders_24h} unique 24h traders on $${(reportedTvl / 1e6).toFixed(2)}M TVL pool.`,
      metric: input.unique_traders_24h
    });
  }

  // Q5: Single-vault supply concentration (>99% of non-anchor/non-allowlisted mint supply trapped in pool)
  let nonAnchorSupplyShare: number | null = null;
  let severeQ5 = false;
  if (!isAllowlistedXstockPair) {
    const checkSide = (vaultRaw: string | null, mintInfo: Token2022MintInfo | null): number | null => {
      if (!vaultRaw || !mintInfo?.supply_raw) return null;
      try {
        const v = BigInt(vaultRaw);
        const s = BigInt(mintInfo.supply_raw);
        if (s <= 0n) return null;
        return Number((v * 1_000_000n) / s) / 1_000_000;
      } catch {
        return null;
      }
    };
    const share0 = !mint0IsTrusted ? checkSide(input.vault0_raw, input.token2022_mint0) : null;
    const share1 = !mint1IsTrusted ? checkSide(input.vault1_raw, input.token2022_mint1) : null;
    nonAnchorSupplyShare =
      share0 !== null && share1 !== null ? Math.max(share0, share1) : (share0 ?? share1);

    if (nonAnchorSupplyShare !== null && nonAnchorSupplyShare > 0.99) {
      severeQ5 = true;
      flags.push({
        code: "Q5_SINGLE_VAULT_SUPPLY_CONC",
        severity: "CRITICAL",
        message: `Single pool vault holds ${(nonAnchorSupplyShare * 100).toFixed(4)}% of total token supply (catches revoked-authority TVL spoofs).`,
        metric: Number(nonAnchorSupplyShare.toFixed(6))
      });
    }
  }

  // Q7: Paused Token-2022 mint (TLV 26 paused === true)
  const pausedMint =
    input.token2022_mint0?.pausable?.paused === true ||
    input.token2022_mint1?.pausable?.paused === true;
  if (pausedMint) {
    flags.push({
      code: "Q7_PAUSED_MINT_HALT",
      severity: "HALT",
      message: "Token-2022 PausableConfig (TLV 26) reports paused=1; transfers and swaps halted.",
      metric: 1
    });
  }

  // Q6: Issuer-regulated Solana Token-2022 xStock pair (allowlisted Backed Finance paired with canonical anchor or allowlisted xStock)
  if (isAllowlistedXstockPair) {
    flags.push({
      code: "Q6_ISSUER_REGULATED_RWA",
      severity: "INFO",
      message: `Allowlisted Backed Finance Solana Token-2022 xStock (${allowlistedSymbols.join(", ")}): issuer-managed PermanentDelegate/Pausable/ScaledUiAmount extensions expected.`,
      metric: allowlistedSymbols.join(",")
    });
  }

  // Q8: Unexpected Token-2022 transfer fee / hook / permanent delegate evaluated independently per non-allowlisted mint
  for (const mi of [input.token2022_mint0, input.token2022_mint1]) {
    if (!mi || !mi.is_token_2022) continue;
    if (BACKED_XSTOCKS_ALLOWLIST[mi.mint]) continue;
    const feeBps = Math.max(
      mi.transfer_fee_config?.older_transfer_fee.transfer_fee_basis_points ?? 0,
      mi.transfer_fee_config?.newer_transfer_fee.transfer_fee_basis_points ?? 0
    );
    const hasActiveHook =
      mi.transfer_hook !== null && mi.transfer_hook.program_id !== SYSTEM_ZERO_PUBKEY;
    const hasDelegate =
      mi.permanent_delegate !== null && mi.permanent_delegate.delegate !== SYSTEM_ZERO_PUBKEY;
    if (feeBps > 0 || hasActiveHook || hasDelegate) {
      flags.push({
        code: "Q8_TRANSFER_FEE_OR_HOOK_WARN",
        severity: "WARN",
        message: `Non-allowlisted Token-2022 mint ${mi.mint.slice(0, 8)}... carries fee=${feeBps}bps hook=${hasActiveHook} delegate=${hasDelegate}.`,
        metric: feeBps
      });
    }
  }

  // Strict precedence: QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED
  const isQuarantined =
    severeQ1 ||
    severeQ5 ||
    severeQ2 ||
    (hasQ2 && (hasQ3 || hasQ4)) ||
    (hasQ3 && hasQ4);

  let status: HygieneStatus;
  let summary: string;
  if (isQuarantined) {
    status = "QUARANTINED";
    summary = "FAIL-CLOSED: Spoofed TVL / extreme supply concentration detected. Swap & quote execution blocked.";
  } else if (pausedMint) {
    status = "PAUSED_MINT_HALT";
    summary = "FAIL-CLOSED: Token-2022 mint is paused on-chain (TLV 26). Swap & quote execution blocked.";
  } else if (isAllowlistedXstockPair) {
    status = "ISSUER_REGULATED_RWA";
    summary = `Verified Backed Finance Solana Token-2022 xStock (${allowlistedSymbols.join(", ")}). Check ScaledUiAmount multiplier before quoting.`;
  } else if (flags.some((f) => f.severity === "WARN" || f.severity === "CRITICAL")) {
    status = "WARN";
    summary = "Pool passed critical anti-spoofing gates with advisory warning flags.";
  } else {
    status = "VERIFIED";
    summary = bothRefPriced
      ? trustedTvlUsd !== null
        ? "Verified: both on-chain vaults priced against trusted reference spots with zero critical flags."
        : "Verified: partial on-chain vault read omitted two-sided TVL ratio; turnover and maturity within healthy bounds."
      : "Verified: on-chain vault reserves and turnover within healthy bounds.";
  }

  return {
    status,
    tradable: status !== "QUARANTINED" && status !== "PAUSED_MINT_HALT",
    both_ref_priced: bothRefPriced,
    reference_ts_utc: input.reference_ts_utc,
    age_days: ageDays !== null ? Number(ageDays.toFixed(3)) : null,
    trusted_tvl_usd: trustedTvlUsd !== null ? Number(trustedTvlUsd.toFixed(2)) : null,
    reported_tvl_usd: reportedTvl,
    inflation_ratio: inflationRatio !== null ? Number(inflationRatio.toFixed(2)) : null,
    vol_to_tvl_24h: volToTvl !== null ? Number(volToTvl.toFixed(6)) : null,
    non_anchor_vault_supply_share:
      nonAnchorSupplyShare !== null ? Number(nonAnchorSupplyShare.toFixed(6)) : null,
    unique_traders_24h: input.unique_traders_24h,
    is_reversed_orientation: isReversedOrientation,
    is_allowlisted_xstock: isAllowlistedXstockPair,
    allowlisted_symbols: allowlistedSymbols,
    flags,
    summary
  };
}

export interface RpcAccountInfo {
  owner: string;
  lamports: number;
  data: Uint8Array;
  executable: boolean;
}

export interface RpcMultipleAccountsResult {
  accounts: Array<RpcAccountInfo | null>;
  slot: number | null;
  rpcUrl: string;
}

type FetchFn = typeof fetch;

async function jsonRpcPost(
  rpcUrls: string[],
  method: string,
  params: unknown[],
  fetcher: FetchFn = fetch,
  timeoutMs = 8000
): Promise<{ result: unknown; rpcUrl: string }> {
  const urls = rpcUrls.filter((u) => typeof u === "string" && u.trim().length > 0);
  if (urls.length === 0) throw new Error("No Solana RPC URLs configured");

  let lastErr: unknown = null;
  for (const rpcUrl of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetcher(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "TickProof-Edge/1.0 (+https://kobflish1.github.io/tickproof/)"
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal
      });
      if (!resp.ok) {
        lastErr = new Error(`RPC HTTP ${resp.status} from ${redactUrlHostOnly(rpcUrl)}`);
        continue;
      }
      const json = (await resp.json()) as { result?: unknown; error?: { code?: number; message?: string } };
      if (json.error) {
        lastErr = sanitizeRpcError(`RPC error ${json.error.code}: ${json.error.message}`, rpcUrl);
        continue;
      }
      return { result: json.result, rpcUrl: redactUrlHostOnly(rpcUrl) };
    } catch (err) {
      lastErr = sanitizeRpcError(err, rpcUrl);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "RPC call failed"));
}

/**
 * Strictly chunks `getMultipleAccounts` to <= 10 accounts per JSON-RPC call (BR-09).
 */
export async function getMultipleAccountsBatched(
  addresses: string[],
  rpcUrls: string[],
  fetcher: FetchFn = fetch
): Promise<RpcMultipleAccountsResult> {
  for (const a of addresses) {
    if (!isValidBase58Pubkey(a)) {
      throw new Error(`Invalid Base58 address in RPC batch: ${a}`);
    }
  }
  const out: Array<RpcAccountInfo | null> = [];
  let lastSlot: number | null = null;
  let usedUrl = rpcUrls[0] ? redactUrlHostOnly(rpcUrls[0]) : "";

  for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS_PER_RPC_BATCH) {
    const chunk = addresses.slice(i, i + MAX_ACCOUNTS_PER_RPC_BATCH);
    const { result, rpcUrl } = await jsonRpcPost(
      rpcUrls,
      "getMultipleAccounts",
      [chunk, { encoding: "base64", commitment: "confirmed" }],
      fetcher
    );
    usedUrl = rpcUrl;
    const typed = result as {
      context?: { slot?: number };
      value?: Array<{
        owner: string;
        lamports: number;
        executable: boolean;
        data: [string, string] | string;
      } | null>;
    };
    if (typeof typed?.context?.slot === "number") {
      lastSlot = typed.context.slot;
    }
    const vals = typed?.value ?? [];
    for (let j = 0; j < chunk.length; j++) {
      const v = vals[j];
      if (!v) {
        out.push(null);
        continue;
      }
      const b64 = Array.isArray(v.data) ? v.data[0] : v.data;
      out.push({
        owner: v.owner,
        lamports: v.lamports,
        executable: v.executable,
        data: base64ToBytes(b64)
      });
    }
  }

  return { accounts: out, slot: lastSlot, rpcUrl: usedUrl };
}

export async function getLatestBlockhash(
  rpcUrls: string[],
  fetcher: FetchFn = fetch
): Promise<{ blockhash: string; lastValidBlockHeight: number | null; rpcUrl: string }> {
  const { result, rpcUrl } = await jsonRpcPost(
    rpcUrls,
    "getLatestBlockhash",
    [{ commitment: "confirmed" }],
    fetcher
  );
  const typed = result as { value?: { blockhash?: string; lastValidBlockHeight?: number } };
  const blockhash = typed?.value?.blockhash;
  if (!blockhash || !isValidBase58Pubkey(blockhash)) {
    throw new Error("RPC returned invalid blockhash");
  }
  return {
    blockhash,
    lastValidBlockHeight: typed?.value?.lastValidBlockHeight ?? null,
    rpcUrl
  };
}

export async function getMinimumBalanceForRentExemption(
  dataLen: number,
  rpcUrls: string[],
  fetcher: FetchFn = fetch
): Promise<number> {
  const { result } = await jsonRpcPost(
    rpcUrls,
    "getMinimumBalanceForRentExemption",
    [dataLen, { commitment: "confirmed" }],
    fetcher
  );
  if (typeof result !== "number" || !Number.isFinite(result)) {
    throw new Error("Invalid rent exemption RPC response");
  }
  return result;
}

/**
 * Shared fail-closed RPC completeness predicate across Raydium CLMM, Orca Whirlpool,
 * and Meteora DLMM. Returns true only when `rpc` is present and every required
 * 2nd-batch account (both vault balances, both SPL/Token-2022 mint accounts, and
 * protocol fee configuration) was decoded without partial-null fallback.
 */
export function isRpcStateComplete(rpc: RpcPoolState | null | undefined): rpc is RpcPoolState {
  if (!rpc) return false;
  if (
    rpc.protocol !== "raydium_clmm" &&
    rpc.protocol !== "orca_whirlpool" &&
    rpc.protocol !== "meteora_dlmm"
  ) {
    return false;
  }
  if (rpc.vault0_raw === null || rpc.vault1_raw === null) return false;
  if (rpc.token2022_mint0 === null || rpc.token2022_mint1 === null) return false;
  if (rpc.fee_config_complete === false) return false;
  if (
    rpc.trade_fee_ppm === null ||
    !Number.isFinite(rpc.trade_fee_ppm) ||
    rpc.protocol_fee_ppm === null ||
    !Number.isFinite(rpc.protocol_fee_ppm) ||
    rpc.fund_fee_ppm === null ||
    !Number.isFinite(rpc.fund_fee_ppm) ||
    rpc.net_lp_fee_bps === null ||
    !Number.isFinite(rpc.net_lp_fee_bps) ||
    rpc.net_lp_fee_bps_exact === null ||
    rpc.net_lp_fee_bps_exact.length === 0
  ) {
    return false;
  }
  if (rpc.protocol === "raydium_clmm" && !rpc.amm_config) return false;
  if (rpc.protocol === "meteora_dlmm" && !rpc.meteora_dlmm) return false;
  return true;
}

/**
 * Fetch and decode full live on-chain state for a Raydium CLMM, Orca Whirlpool, or Meteora DLMM pool
 * in at most 2 RPC calls (pool account + 1 batched <= 5-account getMultipleAccounts).
 */
export async function fetchPoolRpcState(
  poolAddress: string,
  rpcUrls: string[],
  referenceTsSec: number,
  fetcher: FetchFn = fetch
): Promise<RpcPoolState | null> {
  const poolRes = await getMultipleAccountsBatched([poolAddress], rpcUrls, fetcher);
  const poolAcct = poolRes.accounts[0];
  if (!poolAcct) return null;

  const owner = poolAcct.owner;
  const raw = poolAcct.data;

  if (owner === RAYDIUM_CLMM_PROGRAM_ID && raw.length === 1544) {
    const ps = decodeRaydiumClmmPoolState(raw);
    const deps = await getMultipleAccountsBatched(
      [ps.amm_config, ps.mint0, ps.mint1, ps.vault0, ps.vault1],
      rpcUrls,
      fetcher
    );
    const cfgAcct = deps.accounts[0];
    const m0Acct = deps.accounts[1];
    const m1Acct = deps.accounts[2];
    const v0Acct = deps.accounts[3];
    const v1Acct = deps.accounts[4];

    const cfg = cfgAcct ? decodeRaydiumAmmConfig(cfgAcct.data) : null;
    const mint0Info = m0Acct ? decodeSplMintWithTlv(m0Acct.data, ps.mint0, m0Acct.owner, referenceTsSec) : null;
    const mint1Info = m1Acct ? decodeSplMintWithTlv(m1Acct.data, ps.mint1, m1Acct.owner, referenceTsSec) : null;
    const v0 = v0Acct ? decodeSplTokenAccount(v0Acct.data) : null;
    const v1 = v1Acct ? decodeSplTokenAccount(v1Acct.data) : null;

    const pRaw = sqrtPriceX64ToDisplayPrice(BigInt(ps.sqrt_price_x64), ps.dec0, ps.dec1);
    const mult0 = mint0Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const mult1 = mint1Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const pUi = pRaw !== null && mult0 > 0 ? pRaw * (mult1 / mult0) : pRaw;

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
        : "Raydium CLMM AmmConfig account missing in RPC batch; fee fields are null/unverified.",
      mint0: ps.mint0,
      mint1: ps.mint1,
      dec0: ps.dec0,
      dec1: ps.dec1,
      vault0: ps.vault0,
      vault1: ps.vault1,
      vault0_raw: v0?.amount_raw ?? null,
      vault1_raw: v1?.amount_raw ?? null,
      token2022_mint0: mint0Info,
      token2022_mint1: mint1Info,
      implied_raw_price_0_in_1: pRaw,
      implied_ui_price_0_in_1: pUi,
      is_reversed_orientation: isRev,
      constant_active_l_disclosure:
        "Active liquidity reflects current initialized tick band; full TickArray PDA traversal is not loaded.",
      slot: deps.slot ?? poolRes.slot
    };
  }

  if (owner === ORCA_WHIRLPOOL_PROGRAM_ID && raw.length === 653) {
    const wp = decodeOrcaWhirlpool(raw);
    const deps = await getMultipleAccountsBatched(
      [wp.mint_a, wp.mint_b, wp.vault_a, wp.vault_b],
      rpcUrls,
      fetcher
    );
    const m0Acct = deps.accounts[0];
    const m1Acct = deps.accounts[1];
    const v0Acct = deps.accounts[2];
    const v1Acct = deps.accounts[3];

    const mint0Info = m0Acct ? decodeSplMintWithTlv(m0Acct.data, wp.mint_a, m0Acct.owner, referenceTsSec) : null;
    const mint1Info = m1Acct ? decodeSplMintWithTlv(m1Acct.data, wp.mint_b, m1Acct.owner, referenceTsSec) : null;
    const v0 = v0Acct ? decodeSplTokenAccount(v0Acct.data) : null;
    const v1 = v1Acct ? decodeSplTokenAccount(v1Acct.data) : null;

    const dec0 = mint0Info?.decimals ?? 9;
    const dec1 = mint1Info?.decimals ?? 6;
    const pRaw = sqrtPriceX64ToDisplayPrice(BigInt(wp.sqrt_price_x64), dec0, dec1);
    const mult0 = mint0Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const mult1 = mint1Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const pUi = pRaw !== null && mult0 > 0 ? pRaw * (mult1 / mult0) : pRaw;

    const isRev = computeIsReversedOrientation(wp.mint_a, wp.mint_b);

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
      protocol_fee_ppm: wp.protocol_fee_rate_bps * 100, // normalized to ppm; raw bps denom noted below
      fund_fee_ppm: 0,
      protocol_fee_denom: 10_000,
      net_lp_fee_bps: wp.net_lp_fee_bps,
      net_lp_fee_bps_exact: wp.net_lp_fee_bps_exact,
      fee_config_complete: true,
      fee_disclosure:
        "Orca Whirlpool net LP fee = fee_rate_ppm * (10,000 - protocol_fee_rate_bps) / 1,000,000.",
      mint0: wp.mint_a,
      mint1: wp.mint_b,
      dec0,
      dec1,
      vault0: wp.vault_a,
      vault1: wp.vault_b,
      vault0_raw: v0?.amount_raw ?? null,
      vault1_raw: v1?.amount_raw ?? null,
      token2022_mint0: mint0Info,
      token2022_mint1: mint1Info,
      implied_raw_price_0_in_1: pRaw,
      implied_ui_price_0_in_1: pUi,
      is_reversed_orientation: isRev,
      constant_active_l_disclosure:
        "Active liquidity reflects current initialized tick band; full TickArray PDA traversal is not loaded.",
      slot: deps.slot ?? poolRes.slot
    };
  }

  if (owner === METEORA_DLMM_PROGRAM_ID && raw.length === 904) {
    const dlmm = decodeMeteoraDlmmLbPair(raw, referenceTsSec);
    const deps = await getMultipleAccountsBatched(
      [dlmm.token_x_mint, dlmm.token_y_mint, dlmm.reserve_x, dlmm.reserve_y],
      rpcUrls,
      fetcher
    );
    const m0Acct = deps.accounts[0];
    const m1Acct = deps.accounts[1];
    const v0Acct = deps.accounts[2];
    const v1Acct = deps.accounts[3];

    const mint0Info = m0Acct
      ? decodeSplMintWithTlv(m0Acct.data, dlmm.token_x_mint, m0Acct.owner, referenceTsSec)
      : null;
    const mint1Info = m1Acct
      ? decodeSplMintWithTlv(m1Acct.data, dlmm.token_y_mint, m1Acct.owner, referenceTsSec)
      : null;
    const v0 = v0Acct ? decodeSplTokenAccount(v0Acct.data) : null;
    const v1 = v1Acct ? decodeSplTokenAccount(v1Acct.data) : null;

    const dec0 = mint0Info?.decimals ?? 9;
    const dec1 = mint1Info?.decimals ?? 6;
    const pRaw =
      Math.pow(1 + dlmm.extra.bin_step / 10_000, dlmm.extra.active_id) *
      Math.pow(10, dec0 - dec1);
    const mult0 = mint0Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const mult1 = mint1Info?.scaled_ui_amount?.active_multiplier ?? 1;
    const pUi = Number.isFinite(pRaw) && mult0 > 0 ? pRaw * (mult1 / mult0) : null;

    const isRev = computeIsReversedOrientation(dlmm.token_x_mint, dlmm.token_y_mint);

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
      fee_config_complete: true,
      fee_disclosure:
        "Meteora DLMM fee = min(base_fee + decayed variable_fee, 10%) minus protocol_share/10,000.",
      mint0: dlmm.token_x_mint,
      mint1: dlmm.token_y_mint,
      dec0,
      dec1,
      vault0: dlmm.reserve_x,
      vault1: dlmm.reserve_y,
      vault0_raw: v0?.amount_raw ?? null,
      vault1_raw: v1?.amount_raw ?? null,
      token2022_mint0: mint0Info,
      token2022_mint1: mint1Info,
      implied_raw_price_0_in_1: Number.isFinite(pRaw) ? pRaw : null,
      implied_ui_price_0_in_1: pUi,
      is_reversed_orientation: isRev,
      constant_active_l_disclosure:
        "Meteora DLMM uses discrete liquidity bins; BinArray PDAs are not traversed in the fast edge quote.",
      meteora_dlmm: dlmm.extra,
      slot: deps.slot ?? poolRes.slot
    };
  }

  return null;
}
