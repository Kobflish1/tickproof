import { Decimal } from "decimal.js";

export const SPL_MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const BASE58_PUBKEY_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Canonical RFC-8785-style deterministic JSON (JCS) serializer.
 * - Sorts object keys recursively by UTF-16 code-unit order
 * - Omits undefined object properties (matching JSON.stringify)
 * - Normalizes -0 to 0 and rejects NaN / Infinity
 * - Serializes Decimal and bigint deterministically as base-10 strings
 * - Produces zero extraneous whitespace (`:` and `,` separators)
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Cannot canonicalize non-finite number: ${value}`);
    }
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value === "bigint") {
    return JSON.stringify(value.toString());
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Decimal.isDecimal(value)) {
    if (!value.isFinite()) {
      throw new RangeError("Cannot canonicalize non-finite Decimal");
    }
    return JSON.stringify(value.toString());
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? "null" : canonicalizeJson(item)));
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof (obj as { toJSON?: unknown }).toJSON === "function") {
      return canonicalizeJson((obj as { toJSON: () => unknown }).toJSON());
    }
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts: string[] = [];
    for (const k of keys) {
      const v = obj[k];
      if (v === undefined) continue;
      parts.push(`${JSON.stringify(k)}:${canonicalizeJson(v)}`);
    }
    return `{${parts.join(",")}}`;
  }
  throw new TypeError(`Unsupported value type in canonicalizeJson: ${typeof value}`);
}

/**
 * Async lowercase SHA-256 hex digest using Web Crypto API (`globalThis.crypto.subtle`).
 * Runs identically in Node.js 20+, Cloudflare Workers, and browsers with zero Node-only imports.
 */
export async function sha256HexUtf8(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto subtle.digest is unavailable in this runtime");
  }
  const digestBuf = await subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digestBuf);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Compute canonical JCS JSON SHA-256 hex digest for a TickProof risk receipt.
 */
export async function canonicalReceiptSha256(payload: unknown): Promise<string> {
  return sha256HexUtf8(canonicalizeJson(payload));
}

export interface SplMemoPayload {
  memo: string;
  /** Exact UTF-8 byte length computed dynamically via TextEncoder (86 bytes for valid inputs). */
  byteLength: number;
  programId: string;
  sha256Hex: string;
  poolPrefix: string;
}

/**
 * Build an SPL Memo v2 payload strictly matching BR-15:
 *   `TICKPROOF:v1:<64-hex-sha256>:<8-char-pool-prefix>`
 * Computes UTF-8 byte length dynamically via TextEncoder (asserting exact 86 bytes).
 */
export function buildSplMemoPayload(sha256Hex: string, poolAddr: string): SplMemoPayload {
  const cleanHex = sha256Hex.trim().toLowerCase();
  if (!SHA256_HEX_REGEX.test(cleanHex)) {
    throw new RangeError(`sha256Hex must be 64 hex characters, got "${sha256Hex}"`);
  }
  const cleanPool = poolAddr.trim();
  if (!BASE58_PUBKEY_REGEX.test(cleanPool)) {
    throw new RangeError(`poolAddr must be a valid Solana Base58 pubkey (32-44 chars), got "${poolAddr}"`);
  }
  const poolPrefix = cleanPool.slice(0, 8);
  const memo = `TICKPROOF:v1:${cleanHex}:${poolPrefix}`;
  const byteLength = new TextEncoder().encode(memo).byteLength;
  if (byteLength !== 86) {
    throw new Error(`Unexpected SPL Memo UTF-8 byteLength ${byteLength} (expected 86)`);
  }
  return {
    memo,
    byteLength,
    programId: SPL_MEMO_V2_PROGRAM_ID,
    sha256Hex: cleanHex,
    poolPrefix,
  };
}
