import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { verifySnapshotBytes } from "../api/offlineLoader";
import { FLAGSHIP_ADDRESSES, FROZEN_CORE_LOCK } from "../lib/constants";
import {
  generateDeterministicReceiptMemo,
  inspectLegacySolanaTxBase64,
  parseSplMemoV2,
} from "../lib/splMemoV2";

describe("SPL Memo v2, Legacy Tx Decoder & Offline Snapshot SHA-256", () => {
  it("generates an exact 86-byte deterministic JCS SPL Memo v2 payload regardless of key order", async () => {
    const a = await generateDeterministicReceiptMemo(
      { z: 1, a: "test", nested: { b: 2, a: 1 } },
      FLAGSHIP_ADDRESSES.spyx10bps
    );
    const b = await generateDeterministicReceiptMemo(
      { nested: { a: 1, b: 2 }, a: "test", z: 1 },
      FLAGSHIP_ADDRESSES.spyx10bps
    );
    expect(a.sha256Hex).toBe(b.sha256Hex);
    expect(a.memo).toBe(b.memo);
    expect(a.byteLength).toBe(86);
    expect(a.memo.startsWith("TICKPROOF:v1:")).toBe(true);
    expect(a.memo.endsWith(`:${FLAGSHIP_ADDRESSES.spyx10bps.slice(0, 8)}`)).toBe(true);
  });

  it("parses valid 86-byte memo and rejects truncated or uppercase-hex memos", () => {
    const valid = `TICKPROOF:v1:${FROZEN_CORE_LOCK.snapshotSha256}:${FLAGSHIP_ADDRESSES.orcaSolUsdc.slice(0, 8)}`;
    const parsed = parseSplMemoV2(valid);
    expect(parsed.valid).toBe(true);
    expect(parsed.byteLength).toBe(86);
    expect(parsed.poolPrefix).toBe("Czfq3xZZ");

    expect(parseSplMemoV2("TICKPROOF:v1:deadbeef:12345678").valid).toBe(false);
    expect(parseSplMemoV2(valid.toUpperCase()).valid).toBe(false);
  });

  it("decodes a minimal Solana legacy wire transaction containing an 86-byte memo instruction", () => {
    const memoStr = `TICKPROOF:v1:${FROZEN_CORE_LOCK.snapshotSha256}:${FLAGSHIP_ADDRESSES.spyx10bps.slice(0, 8)}`;
    const memoBytes = new TextEncoder().encode(memoStr);
    // Construct valid legacy tx: 1 sig (64 zero bytes), header (1,0,1), 2 pubkeys (64 B), blockhash (32 B), 1 ix
    const parts: number[] = [
      1, // signature count
      ...new Array<number>(64).fill(0),
      1, // numRequiredSignatures
      0, // numReadonlySigned
      1, // numReadonlyUnsigned
      2, // account key count
      ...new Array<number>(64).fill(7),
      ...new Array<number>(32).fill(9), // recent blockhash
      1, // instruction count
      1, // programIdIndex (memo program)
      1, // account indices len
      0, // signer index
      memoBytes.length, // shortvec data len (86 < 128)
      ...Array.from(memoBytes),
    ];
    const b64 = globalThis.btoa(String.fromCharCode(...parts));
    const decoded = inspectLegacySolanaTxBase64(b64);
    expect(decoded.valid).toBe(true);
    expect(decoded.signatureCount).toBe(1);
    expect(decoded.accountKeyCount).toBe(2);
    expect(decoded.instructionCount).toBe(1);
    expect(decoded.memoText).toBe(memoStr);
  });

  it("rejects malformed or truncated base64 payloads gracefully", () => {
    const bad = inspectLegacySolanaTxBase64("AAAA");
    expect(bad.valid).toBe(false);
    expect(bad.error).toBeDefined();
  });

  it("verifies verbatim web/public/snapshots/mainnet_golden_snapshot.json SHA-256 and exact 414,042 bytes", async () => {
    const raw = readFileSync(
      path.resolve(__dirname, "../../public/snapshots/mainnet_golden_snapshot.json")
    );
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const res = await verifySnapshotBytes("mainnet_golden_snapshot.json", ab);
    expect(res.byteLength).toBe(414_042);
    expect(res.matchesLockedFileSha256).toBe(true);
    expect(res.computedFileSha256).toBe(FROZEN_CORE_LOCK.fixtureFileSha256);
    expect(res.matchesEmbeddedSha256).toBe(true);
    expect(res.solanaSlot).toBe(477_834_446);
    expect(res.sourcesCount).toBe(22);
  });
});
