import {
  SPL_MEMO_V2_PROGRAM_ID,
  base58Decode,
  base58Encode,
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  getLatestBlockhash,
  isValidBase58Pubkey
} from "./solanaRpc.js";
import {
  assembleJupiterV1SwapTx,
  assertPoolTradable,
  fetchJupiterV1Quote,
  poolMatchesMintPair,
  validatePositiveIntegerString
} from "./jupiter.js";
import type { Env, PoolDetail } from "./types.js";

// Verified CAIP-2 Solana blockchain identifiers (BR-15)
export const SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
// Verified live via getGenesisHash -> EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG (32-char prefix)
export const SOLANA_DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
export const ACTION_VERSION = "2.2.1";
export const MAX_ACTION_BODY_BYTES = 16 * 1024; // 16 KB hard guard (BR-16)
export const MAX_SPL_MEMO_BYTES = 566; // SPL Memo v2 payload cap within Solana 1232B packet budget

// Deterministic fallback dummy 32-byte blockhash (only used if RPC is offline during simulation)
const OFFLINE_FALLBACK_BLOCKHASH = "11111111111111111111111111111111";

export function buildActionsCorsHeaders(
  blockchainIds: string = `${SOLANA_MAINNET_CAIP2},${SOLANA_DEVNET_CAIP2}`,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS, HEAD",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
    "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
    "X-Action-Version": ACTION_VERSION,
    "X-Blockchain-Ids": blockchainIds,
    "X-Content-Type-Options": "nosniff",
    ...(extra ?? {})
  };
}

/**
 * Origin-root `/actions.json` manifest per Solana Actions v2.2.1 / sRFC 31 (BR-15).
 */
export function buildActionsManifest(): { rules: Array<{ pathPattern: string; apiPath: string }> } {
  return {
    rules: [
      {
        pathPattern: "/api/actions/attest/**",
        apiPath: "/api/actions/attest/**"
      },
      {
        pathPattern: "/api/actions/guard-swap/**",
        apiPath: "/api/actions/guard-swap/**"
      },
      {
        pathPattern: "/pool/**",
        apiPath: "/api/actions/attest/**"
      }
    ]
  };
}

/**
 * Recursive sorted-key canonical JSON serializer (hardened RFC 8785 subset for deterministic SHA-256).
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError(`Non-finite number: ${value}`);
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
      .join(",")}}`;
  }
  throw new TypeError(`Unsupported type: ${typeof value}`);
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function computePoolReceiptMemo(
  pool: PoolDetail,
  referenceTsUtc: string
): Promise<{
  memo: string;
  byteLength: number;
  sha256: string;
  canonicalPayload: string;
}> {
  const receiptBody = {
    schema: "tickproof.receipt.v1",
    pool_address: pool.address,
    dex_id: pool.dex_id,
    hygiene_status: pool.hygiene.status,
    hygiene_flags: [...pool.hygiene_flags].sort(),
    reserve_in_usd: pool.reserve_in_usd,
    volume_24h_usd: pool.volume_24h_usd,
    net_lp_fee_bps: pool.net_lp_fee_bps,
    sqrt_price_x64: pool.rpc_state?.sqrt_price_x64 ?? null,
    active_liquidity_raw: pool.rpc_state?.active_liquidity_raw ?? null,
    scaled_ui_multiplier: pool.scaled_ui_multiplier,
    reference_ts_utc: referenceTsUtc
  };
  const canonicalPayload = canonicalJson(receiptBody);
  const hash64 = await sha256Hex(canonicalPayload);
  const prefix8 = pool.address.slice(0, 8);
  const memo = `TICKPROOF:v1:${hash64}:${prefix8}`;
  // BR-15: Dynamically measure UTF-8 byte length via TextEncoder (86 bytes for ASCII Base58 + hex)
  const byteLength = new TextEncoder().encode(memo).length;
  return { memo, byteLength, sha256: hash64, canonicalPayload };
}

/**
 * Solana compact-u16 shortvec encoder (1 to 3 bytes).
 */
export function encodeCompactU16(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`compact-u16 out of range: ${value}`);
  }
  const out: number[] = [];
  let rem = value;
  for (;;) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    elem |= 0x80;
    out.push(elem);
  }
  return new Uint8Array(out);
}

export function decodeCompactU16(bytes: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let val = 0;
  let shift = 0;
  let pos = offset;
  for (let i = 0; i < 3; i++) {
    if (pos >= bytes.length) throw new Error("Truncated compact-u16");
    const b = bytes[pos++]!;
    if (i > 0 && b === 0) {
      throw new Error("Non-canonical overlong compact-u16 encoding");
    }
    if (i === 2 && b > 0x03) {
      throw new Error("compact-u16 overflow (> 0xffff)");
    }
    val |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      if (val > 0xffff) {
        throw new Error("compact-u16 overflow (> 0xffff)");
      }
      return { value: val, nextOffset: pos };
    }
    shift += 7;
  }
  throw new Error("Invalid compact-u16 (>3 bytes)");
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Build a genuine, wire-valid unsigned Legacy Solana Transaction carrying an SPL Memo v2 instruction.
 * Accounts: [feePayer (writable signer), MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr (readonly unsigned)].
 * Signatures: 1 placeholder of 64 zero bytes (100% unsigned for explicit Phantom/Solflare signing).
 * Memo data length is strictly derived from `new TextEncoder().encode(memoText).length`.
 */
export function buildUnsignedMemoTransaction(params: {
  feePayerBase58: string;
  recentBlockhashBase58: string;
  memoText: string;
}): { transactionBase64: string; transactionBytes: Uint8Array; memoByteLength: number } {
  if (!isValidBase58Pubkey(params.feePayerBase58)) {
    throw new Error("Invalid Base58 feePayer");
  }
  if (params.feePayerBase58 === SPL_MEMO_V2_PROGRAM_ID) {
    throw new Error("feePayer cannot equal SPL Memo v2 program ID (duplicate static account key)");
  }
  if (!isValidBase58Pubkey(params.recentBlockhashBase58)) {
    throw new Error("Invalid Base58 recentBlockhash");
  }
  const feePayerBytes = base58Decode(params.feePayerBase58);
  const memoProgramBytes = base58Decode(SPL_MEMO_V2_PROGRAM_ID);
  const blockhashBytes = base58Decode(params.recentBlockhashBase58);
  if (feePayerBytes.length !== 32 || blockhashBytes.length !== 32) {
    throw new Error("feePayer and recentBlockhash must decode to exactly 32 bytes");
  }
  const memoBytes = new TextEncoder().encode(params.memoText);
  if (memoBytes.length > MAX_SPL_MEMO_BYTES) {
    throw new Error(`SPL Memo v2 payload exceeds ${MAX_SPL_MEMO_BYTES} UTF-8 bytes (got ${memoBytes.length})`);
  }

  const txBytes = concatBytes([
    // Signature section: 1 unsigned 64-byte placeholder
    encodeCompactU16(1),
    new Uint8Array(64),
    // Legacy Message Header: [numRequiredSignatures=1, numReadonlySignedAccounts=0, numReadonlyUnsignedAccounts=1]
    new Uint8Array([1, 0, 1]),
    // Static Account Keys (2)
    encodeCompactU16(2),
    feePayerBytes,
    memoProgramBytes,
    // Recent Blockhash (32B)
    blockhashBytes,
    // Compiled Instructions (1)
    encodeCompactU16(1),
    // Instruction 0: MemoSq4g... (programIdIndex = 1), signer account index = [0], data = memoBytes
    new Uint8Array([1]),
    encodeCompactU16(1),
    new Uint8Array([0]),
    encodeCompactU16(memoBytes.length),
    memoBytes
  ]);

  return {
    transactionBase64: bytesToBase64(txBytes),
    transactionBytes: txBytes,
    memoByteLength: memoBytes.length
  };
}

export interface DecodedLegacyTransaction {
  signatureCount: number;
  signaturesAllZero: boolean;
  header: {
    numRequiredSignatures: number;
    numReadonlySignedAccounts: number;
    numReadonlyUnsignedAccounts: number;
  };
  accountKeys: string[];
  recentBlockhash: string;
  instructions: Array<{
    programIdIndex: number;
    programId: string;
    accountIndices: number[];
    data: Uint8Array;
    dataUtf8: string;
  }>;
}

/**
 * Decode a base64 Legacy Solana Transaction for round-trip verification in tests & diagnostics.
 */
export function decodeUnsignedLegacyTransaction(txBase64: string): DecodedLegacyTransaction {
  const bytes = base64ToBytes(txBase64);
  let pos = 0;

  const sigLen = decodeCompactU16(bytes, pos);
  pos = sigLen.nextOffset;
  let allZero = true;
  for (let i = 0; i < sigLen.value; i++) {
    const sig = bytes.subarray(pos, pos + 64);
    if (sig.length !== 64) throw new Error("Truncated signature");
    for (let j = 0; j < 64; j++) {
      if (sig[j] !== 0) allZero = false;
    }
    pos += 64;
  }

  const numRequiredSignatures = bytes[pos++]!;
  const numReadonlySignedAccounts = bytes[pos++]!;
  const numReadonlyUnsignedAccounts = bytes[pos++]!;

  const keyLen = decodeCompactU16(bytes, pos);
  pos = keyLen.nextOffset;
  const accountKeys: string[] = [];
  for (let i = 0; i < keyLen.value; i++) {
    const k = bytes.subarray(pos, pos + 32);
    if (k.length !== 32) throw new Error("Truncated account key");
    accountKeys.push(base58Encode(k));
    pos += 32;
  }

  const bh = bytes.subarray(pos, pos + 32);
  if (bh.length !== 32) throw new Error("Truncated blockhash");
  const recentBlockhash = base58Encode(bh);
  pos += 32;

  const ixLen = decodeCompactU16(bytes, pos);
  pos = ixLen.nextOffset;
  const instructions: DecodedLegacyTransaction["instructions"] = [];
  for (let i = 0; i < ixLen.value; i++) {
    const programIdIndex = bytes[pos++]!;
    const accLen = decodeCompactU16(bytes, pos);
    pos = accLen.nextOffset;
    const accountIndices: number[] = [];
    for (let j = 0; j < accLen.value; j++) {
      accountIndices.push(bytes[pos++]!);
    }
    const dataLen = decodeCompactU16(bytes, pos);
    pos = dataLen.nextOffset;
    const data = bytes.subarray(pos, pos + dataLen.value);
    if (data.length !== dataLen.value) throw new Error("Truncated instruction data");
    pos += dataLen.value;
    instructions.push({
      programIdIndex,
      programId: accountKeys[programIdIndex] ?? "",
      accountIndices,
      data,
      dataUtf8: new TextDecoder().decode(data)
    });
  }

  if (pos !== bytes.length) {
    throw new Error(`Trailing bytes after legacy tx decode: ${bytes.length - pos}`);
  }

  return {
    signatureCount: sigLen.value,
    signaturesAllZero: allZero,
    header: {
      numRequiredSignatures,
      numReadonlySignedAccounts,
      numReadonlyUnsignedAccounts
    },
    accountKeys,
    recentBlockhash,
    instructions
  };
}

export class PayloadTooLargeError extends Error {
  public readonly statusCode = 413;
  constructor(bytes: number) {
    super(`POST payload exceeds ${MAX_ACTION_BODY_BYTES} byte limit (received ${bytes} bytes)`);
  }
}

/**
 * Enforce strict <= 16 KB POST payload guard (HTTP 413 Payload Too Large),
 * streaming via `request.body.getReader()` so chunked requests without
 * `Content-Length` are cancelled immediately above the limit.
 */
export async function readJsonBodyBounded<T>(request: Request): Promise<T> {
  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const trimmed = contentLengthHeader.trim();
    if (/^\d+$/.test(trimmed)) {
      const declared = Number.parseInt(trimmed, 10);
      if (Number.isFinite(declared) && declared > MAX_ACTION_BODY_BYTES) {
        throw new PayloadTooLargeError(declared);
      }
    }
  }
  let merged: Uint8Array;
  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          total += value.byteLength;
          if (total > MAX_ACTION_BODY_BYTES) {
            await reader.cancel("Payload exceeds byte limit").catch(() => {});
            throw new PayloadTooLargeError(total);
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    merged = concatBytes(chunks);
  } else {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_ACTION_BODY_BYTES) {
      throw new PayloadTooLargeError(buf.byteLength);
    }
    merged = new Uint8Array(buf);
  }
  const text = new TextDecoder().decode(merged);
  if (text.trim().length === 0) {
    return {} as T;
  }
  return JSON.parse(text) as T;
}

export function resolveCluster(url: URL): { cluster: "devnet" | "mainnet"; caip2: string } {
  const raw = (url.searchParams.get("cluster") ?? "devnet").toLowerCase();
  if (raw === "mainnet" || raw === "mainnet-beta") {
    return { cluster: "mainnet", caip2: SOLANA_MAINNET_CAIP2 };
  }
  return { cluster: "devnet", caip2: SOLANA_DEVNET_CAIP2 };
}

export function buildAttestGetMetadata(
  origin: string,
  pool: PoolDetail,
  cluster: "devnet" | "mainnet",
  attestQuarantine: boolean
): Record<string, unknown> {
  const blocked = !pool.hygiene.tradable && !attestQuarantine;
  const pair = `${pool.base_token.symbol}/${pool.quote_token.symbol}`;
  const icon = `${origin}/api/actions/icon/${pool.address}.svg`;
  const qs = `cluster=${cluster}${attestQuarantine ? "&attest_quarantine=1" : ""}`;

  return {
    type: "action",
    icon,
    title: `TickProof Attest · ${pair} (${pool.hygiene.status})`,
    description: blocked
      ? `BLOCKED: ${pool.hygiene.summary} Pass ?attest_quarantine=1 only to record an explicit quarantine audit memo.`
      : `Anchor an unsigned SHA-256 TickProof risk receipt (${pool.hygiene.status}, net LP fee ${pool.net_lp_fee_bps?.toFixed(2) ?? "N/A"} bps) via SPL Memo v2 on Solana ${cluster}. Zero principal at risk.`,
    label: blocked ? "Quarantined (Blocked)" : `Attest Receipt (${cluster})`,
    disabled: blocked,
    ...(blocked ? { error: { message: pool.hygiene.summary } } : {}),
    links: {
      actions: [
        {
          type: "transaction",
          label: blocked ? "Blocked (Audit ?attest_quarantine=1)" : `Attest on ${cluster === "devnet" ? "Devnet (Zero Cost)" : "Mainnet"}`,
          href: `/api/actions/attest/${pool.address}?${qs}`
        }
      ]
    }
  };
}

export async function handleAttestPost(
  request: Request,
  pool: PoolDetail,
  referenceTsUtc: string,
  cluster: "devnet" | "mainnet",
  attestQuarantine: boolean,
  env: Env,
  fetcher: typeof fetch = fetch
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  if (!pool.hygiene.tradable && !attestQuarantine) {
    return {
      status: 400,
      body: {
        error: "HYGIENE_VETO",
        message: `Pool ${pool.address} is ${pool.hygiene.status}. Pass ?attest_quarantine=1 for explicit quarantine audit attestation.`,
        hygiene_status: pool.hygiene.status,
        flags: pool.hygiene_flags
      }
    };
  }

  let parsed: { account?: unknown; receipt_sha256?: unknown };
  try {
    parsed = await readJsonBodyBounded<{ account?: unknown; receipt_sha256?: unknown }>(request);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return { status: 413, body: { error: "PAYLOAD_TOO_LARGE", message: err.message } };
    }
    return { status: 400, body: { error: "INVALID_JSON", message: "Request body must be valid JSON" } };
  }

  const account = typeof parsed?.account === "string" ? parsed.account.trim() : "";
  if (!isValidBase58Pubkey(account) || account === SPL_MEMO_V2_PROGRAM_ID) {
    return {
      status: 400,
      body: {
        error: "INVALID_ACCOUNT",
        message:
          account === SPL_MEMO_V2_PROGRAM_ID
            ? "Body field `account` cannot equal the SPL Memo v2 program ID."
            : "Body field `account` must be a valid Base58 Solana public key (32 bytes)."
      }
    };
  }

  let customReceiptSha256: string | null = null;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.receipt_sha256 !== undefined) {
    if (typeof parsed.receipt_sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(parsed.receipt_sha256)) {
      return {
        status: 400,
        body: {
          error: "INVALID_RECEIPT_HASH",
          message: "receipt_sha256 must be a 64-character lowercase hex SHA-256 digest."
        }
      };
    }
    customReceiptSha256 = parsed.receipt_sha256.toLowerCase();
  }

  const serverPoolReceipt = await computePoolReceiptMemo(pool, referenceTsUtc);
  const attestedHash = customReceiptSha256 ?? serverPoolReceipt.sha256;
  const attestationScope: "view_receipt" | "pool_state" =
    customReceiptSha256 !== null ? "view_receipt" : "pool_state";
  const prefix8 = pool.address.slice(0, 8);
  const memo = `TICKPROOF:v1:${attestedHash}:${prefix8}`;
  const memoByteLength = new TextEncoder().encode(memo).length;
  if (memoByteLength !== 86) {
    return {
      status: 500,
      body: {
        error: "INVALID_MEMO_LENGTH",
        message: `Expected 86-byte SPL Memo v2 payload, got ${memoByteLength} bytes.`
      }
    };
  }

  const rpcUrls =
    cluster === "mainnet"
      ? [
          env.SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com",
          ...(env.SOLANA_MAINNET_RPC_FALLBACK_URL ? [env.SOLANA_MAINNET_RPC_FALLBACK_URL] : [])
        ]
      : [
          env.SOLANA_DEVNET_RPC_URL ?? "https://solana-devnet.gateway.tatum.io",
          "https://api.devnet.solana.com"
        ];

  let blockhash = OFFLINE_FALLBACK_BLOCKHASH;
  let blockhashSource: "rpc_live" | "offline_fallback" = "rpc_live";
  try {
    const bh = await getLatestBlockhash(rpcUrls, fetcher);
    blockhash = bh.blockhash;
  } catch {
    blockhashSource = "offline_fallback";
  }

  const tx = buildUnsignedMemoTransaction({
    feePayerBase58: account,
    recentBlockhashBase58: blockhash,
    memoText: memo
  });

  return {
    status: 200,
    body: {
      type: "transaction",
      transaction: tx.transactionBase64,
      message: `Unsigned SPL Memo v2 receipt (${tx.memoByteLength} UTF-8 bytes) for ${pool.base_token.symbol}/${pool.quote_token.symbol} [${pool.hygiene.status}] on Solana ${cluster}.`,
      memo,
      memo_bytes: tx.memoByteLength,
      receipt_sha256: attestedHash,
      server_pool_receipt_sha256: serverPoolReceipt.sha256,
      attestation_scope: attestationScope,
      cluster,
      blockhash_source: blockhashSource
    }
  };
}

export function buildGuardSwapGetMetadata(origin: string, pool: PoolDetail): Record<string, unknown> {
  const blocked = !pool.hygiene.tradable;
  const pair = `${pool.base_token.symbol}/${pool.quote_token.symbol}`;
  const quoteSym = pool.quote_token.symbol || "USDC";
  const icon = `${origin}/api/actions/icon/${pool.address}.svg`;

  return {
    type: "action",
    icon,
    title: `TickProof Guarded Swap · ${pair}`,
    description: blocked
      ? `EXECUTION BLOCKED (${pool.hygiene.status}): ${pool.hygiene.summary}`
      : `Pre-trade hygiene verified (${pool.hygiene.status}). Routes via Jupiter Swap API v1 (unsigned tx; wrapAndUnwrapSol enabled). Check Token-2022 TLV 25 multiplier (${pool.scaled_ui_multiplier ?? 1}x) before signing.`,
    label: blocked ? `Blocked (${pool.hygiene.status})` : `Guarded Swap -> ${pool.base_token.symbol}`,
    disabled: blocked,
    ...(blocked ? { error: { message: pool.hygiene.summary } } : {}),
    links: {
      actions: blocked
        ? []
        : [
            {
              type: "transaction",
              label: `Swap 10 ${quoteSym}`,
              href: `/api/actions/guard-swap/${pool.address}?amount=10`
            },
            {
              type: "transaction",
              label: `Swap 100 ${quoteSym}`,
              href: `/api/actions/guard-swap/${pool.address}?amount=100`
            },
            {
              type: "transaction",
              label: `Swap Custom ${quoteSym}`,
              href: `/api/actions/guard-swap/${pool.address}?amount={amount}`,
              parameters: [
                {
                  name: "amount",
                  label: `Amount in ${quoteSym}`,
                  required: true
                }
              ]
            }
          ]
    }
  };
}

function humanAmountToRawString(amountStr: string, decimals: number): string | null {
  const clean = amountStr.trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(clean);
  if (!m) return null;
  const intPart = m[1]!;
  const fracPart = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  const joined = `${intPart}${fracPart}`.replace(/^0+/, "");
  return joined.length > 0 ? joined : null;
}

export async function handleGuardSwapPost(
  request: Request,
  url: URL,
  pool: PoolDetail,
  env: Env,
  fetcher: typeof fetch = fetch
): Promise<{ status: number; body: Record<string, unknown> }> {
  // Always fail closed on QUARANTINED / PAUSED_MINT_HALT
  try {
    assertPoolTradable(pool.hygiene, pool.address);
  } catch (err) {
    return {
      status: 400,
      body: {
        error: "HYGIENE_VETO",
        message: err instanceof Error ? err.message : "Pool blocked by hygiene guard",
        hygiene_status: pool.hygiene.status,
        flags: pool.hygiene_flags
      }
    };
  }

  let parsed: { account?: unknown };
  try {
    parsed = await readJsonBodyBounded<{ account?: unknown }>(request);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return { status: 413, body: { error: "PAYLOAD_TOO_LARGE", message: err.message } };
    }
    return { status: 400, body: { error: "INVALID_JSON", message: "Request body must be valid JSON" } };
  }

  const account = typeof parsed?.account === "string" ? parsed.account.trim() : "";
  if (!isValidBase58Pubkey(account)) {
    return {
      status: 400,
      body: {
        error: "INVALID_ACCOUNT",
        message: "Body field `account` must be a valid Base58 Solana public key (32 bytes)."
      }
    };
  }

  const inputMint = url.searchParams.get("inputMint") ?? pool.quote_token.address;
  const outputMint = url.searchParams.get("outputMint") ?? pool.base_token.address;
  if (!isValidBase58Pubkey(inputMint) || !isValidBase58Pubkey(outputMint)) {
    return {
      status: 400,
      body: { error: "INVALID_MINT", message: "inputMint and outputMint must be valid Base58 public keys." }
    };
  }
  if (!poolMatchesMintPair(pool, inputMint, outputMint)) {
    return {
      status: 400,
      body: {
        error: "MINT_MISMATCH",
        message: "inputMint and outputMint must match the target pool's verified token pair."
      }
    };
  }

  const rawParam = url.searchParams.get("rawAmount");
  const humanParam = url.searchParams.get("amount") ?? "10";
  const inDecimals =
    inputMint === pool.quote_token.address
      ? (pool.quote_token.decimals ?? 6)
      : (pool.base_token.decimals ?? 8);
  const rawAmount = rawParam ?? humanAmountToRawString(humanParam, inDecimals);
  if (!rawAmount || !validatePositiveIntegerString(rawAmount)) {
    return {
      status: 400,
      body: {
        error: "INVALID_AMOUNT",
        message: "Swap amount must be a positive raw integer within Solana SPL u64::MAX."
      }
    };
  }

  const slippageRaw = url.searchParams.get("slippageBps");
  if (slippageRaw !== null && !/^\d+$/.test(slippageRaw.trim())) {
    return {
      status: 400,
      body: {
        error: "INVALID_SLIPPAGE",
        message: "Parameter `slippageBps` must be an integer between 1 and 5000."
      }
    };
  }
  const slippageBps = slippageRaw !== null ? Number.parseInt(slippageRaw.trim(), 10) : 50;
  if (!Number.isFinite(slippageBps) || slippageBps < 1 || slippageBps > 5000) {
    return {
      status: 400,
      body: {
        error: "INVALID_SLIPPAGE",
        message: "Parameter `slippageBps` must be an integer between 1 and 5000."
      }
    };
  }

  try {
    const q = await fetchJupiterV1Quote(
      {
        inputMint,
        outputMint,
        amount: rawAmount,
        slippageBps: Number.isFinite(slippageBps) ? slippageBps : 50
      },
      env,
      fetcher
    );
    const swap = await assembleJupiterV1SwapTx(q.quote, account, env, fetcher);
    return {
      status: 200,
      body: {
        type: "transaction",
        transaction: swap.swapTransaction,
        message: `Unsigned Jupiter Swap API v1 tx (${pool.base_token.symbol}/${pool.quote_token.symbol}, impact ${q.price_impact_bps_exact} bps, host ${swap.api_host}).`,
        price_impact_bps: q.price_impact_bps,
        price_impact_bps_exact: q.price_impact_bps_exact,
        api_host: swap.api_host,
        last_valid_block_height: swap.lastValidBlockHeight
      }
    };
  } catch (err) {
    return {
      status: 502,
      body: {
        error: "JUPITER_UPSTREAM_ERROR",
        message: err instanceof Error ? err.message : String(err)
      }
    };
  }
}
