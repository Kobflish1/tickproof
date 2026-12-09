import {
  SPL_MEMO_V2_PROGRAM_ID,
  buildSplMemoPayload,
  canonicalReceiptSha256,
  canonicalizeJson,
} from "@tickproof/quant";

export interface ParsedSplMemo {
  valid: boolean;
  prefix: string;
  version: string;
  sha256Hex: string;
  poolPrefix: string;
  byteLength: number;
  programId: string;
  error?: string;
}

const MEMO_PATTERN = /^TICKPROOF:(v1):([0-9a-f]{64}):([1-9A-HJ-NP-Za-km-z]{8})$/;

export function parseSplMemoV2(rawMemo: string): ParsedSplMemo {
  const byteLength = new TextEncoder().encode(rawMemo).byteLength;
  const match = MEMO_PATTERN.exec(rawMemo);
  if (!match || byteLength !== 86) {
    return {
      valid: false,
      prefix: "",
      version: "",
      sha256Hex: "",
      poolPrefix: "",
      byteLength,
      programId: SPL_MEMO_V2_PROGRAM_ID,
      error: `Expected exact 86-byte TICKPROOF:v1:<64-hex>:<prefix8>, got ${byteLength} bytes`,
    };
  }
  return {
    valid: true,
    prefix: "TICKPROOF",
    version: match[1]!,
    sha256Hex: match[2]!,
    poolPrefix: match[3]!,
    byteLength,
    programId: SPL_MEMO_V2_PROGRAM_ID,
  };
}

export interface DecodedLegacyTxSummary {
  valid: boolean;
  totalBytes: number;
  signatureCount: number;
  numRequiredSignatures: number;
  numReadonlySigned: number;
  numReadonlyUnsigned: number;
  accountKeyCount: number;
  instructionCount: number;
  memoText: string | null;
  error?: string;
}

function readShortVec(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let value = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const b = bytes[pos++]!;
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value, next: pos };
    shift += 7;
    if (shift > 21) throw new Error("Invalid compact-u16 shortvec");
  }
  throw new Error("Truncated compact-u16 shortvec");
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim();
  if (typeof globalThis.atob === "function") {
    const bin = globalThis.atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const stripped = clean.replace(/[\r\n\s=]+/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < stripped.length; i += 4) {
    const c0 = alphabet.indexOf(stripped[i] ?? "");
    const c1 = alphabet.indexOf(stripped[i + 1] ?? "");
    const c2 = i + 2 < stripped.length ? alphabet.indexOf(stripped[i + 2] ?? "") : -1;
    const c3 = i + 3 < stripped.length ? alphabet.indexOf(stripped[i + 3] ?? "") : -1;
    if (c0 < 0 || c1 < 0) throw new Error("Invalid base64 character");
    bytes.push((c0 << 2) | (c1 >> 4));
    if (c2 >= 0) bytes.push(((c1 & 0x0f) << 4) | (c2 >> 2));
    if (c3 >= 0) bytes.push(((c2 & 0x03) << 6) | c3);
  }
  return new Uint8Array(bytes);
}

/**
 * Lightweight zero-dependency Solana legacy transaction wire decoder
 * for inspecting Solana Actions v2.2.1 base64 attestation payloads.
 */
export function inspectLegacySolanaTxBase64(b64: string): DecodedLegacyTxSummary {
  try {
    const bytes = decodeBase64ToBytes(b64);
    if (bytes.length < 70) {
      return {
        valid: false,
        totalBytes: bytes.length,
        signatureCount: 0,
        numRequiredSignatures: 0,
        numReadonlySigned: 0,
        numReadonlyUnsigned: 0,
        accountKeyCount: 0,
        instructionCount: 0,
        memoText: null,
        error: "Transaction too short for Solana legacy wire format",
      };
    }

    const sigs = readShortVec(bytes, 0);
    let pos = sigs.next + sigs.value * 64;
    if (pos + 3 > bytes.length) throw new Error("Truncated message header");

    const numRequiredSignatures = bytes[pos++]!;
    const numReadonlySigned = bytes[pos++]!;
    const numReadonlyUnsigned = bytes[pos++]!;

    const keys = readShortVec(bytes, pos);
    pos = keys.next + keys.value * 32;
    pos += 32; // recent blockhash
    if (pos >= bytes.length) throw new Error("Truncated blockhash section");

    const ixs = readShortVec(bytes, pos);
    pos = ixs.next;

    let memoText: string | null = null;
    const decoder = new TextDecoder("utf-8", { fatal: false });
    for (let i = 0; i < ixs.value; i++) {
      if (pos >= bytes.length) throw new Error("Truncated instruction program index");
      pos += 1; // programIdIndex
      const acctLen = readShortVec(bytes, pos);
      pos = acctLen.next + acctLen.value;
      const dataLen = readShortVec(bytes, pos);
      const dataSlice = bytes.slice(dataLen.next, dataLen.next + dataLen.value);
      pos = dataLen.next + dataLen.value;
      const candidate = decoder.decode(dataSlice);
      if (candidate.startsWith("TICKPROOF:v1:")) {
        memoText = candidate;
      }
    }

    return {
      valid: true,
      totalBytes: bytes.length,
      signatureCount: sigs.value,
      numRequiredSignatures,
      numReadonlySigned,
      numReadonlyUnsigned,
      accountKeyCount: keys.value,
      instructionCount: ixs.value,
      memoText,
    };
  } catch (err) {
    return {
      valid: false,
      totalBytes: 0,
      signatureCount: 0,
      numRequiredSignatures: 0,
      numReadonlySigned: 0,
      numReadonlyUnsigned: 0,
      accountKeyCount: 0,
      instructionCount: 0,
      memoText: null,
      error: err instanceof Error ? err.message : "Unable to decode transaction",
    };
  }
}

export async function generateDeterministicReceiptMemo(
  receiptBody: Record<string, unknown>,
  poolAddress: string
): Promise<{
  canonicalJson: string;
  sha256Hex: string;
  memo: string;
  byteLength: number;
  programId: string;
}> {
  const canonicalJson = canonicalizeJson(receiptBody);
  const sha256Hex = await canonicalReceiptSha256(receiptBody);
  const built = buildSplMemoPayload(sha256Hex, poolAddress);
  return {
    canonicalJson,
    sha256Hex,
    memo: built.memo,
    byteLength: built.byteLength,
    programId: built.programId,
  };
}

export async function sha256HexBytes(buffer: ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto subtle.digest unavailable");
  }
  const digest = await subtle.digest("SHA-256", buffer);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}
