import { FROZEN_CORE_LOCK } from "../lib/constants";
import { sha256HexBytes } from "../lib/splMemoV2";
import type { GoldenReplayDump, GoldenSnapshotFixture } from "./types";

let cachedDump: GoldenReplayDump | null = null;
let cachedFixture: GoldenSnapshotFixture | null = null;

export async function loadGoldenReplayDump(): Promise<GoldenReplayDump> {
  if (cachedDump) return cachedDump;
  const res = await fetch("./data/golden_replay_dump.json", { cache: "force-cache" });
  if (!res.ok) {
    throw new Error(`Unable to load golden replay bundle (HTTP ${res.status})`);
  }
  const data = (await res.json()) as GoldenReplayDump;
  cachedDump = data;
  return data;
}

export async function loadGoldenSnapshotFixture(): Promise<GoldenSnapshotFixture> {
  if (cachedFixture) return cachedFixture;
  const res = await fetch("./snapshots/mainnet_golden_snapshot.json", { cache: "force-cache" });
  if (!res.ok) {
    throw new Error(`Unable to load golden snapshot fixture (HTTP ${res.status})`);
  }
  const data = (await res.json()) as GoldenSnapshotFixture;
  cachedFixture = data;
  return data;
}

export interface SnapshotVerifyResult {
  fileName: string;
  byteLength: number;
  computedFileSha256: string;
  expectedFileSha256: string;
  matchesLockedFileSha256: boolean;
  embeddedSnapshotSha256: string | null;
  matchesEmbeddedSha256: boolean;
  capturedAtUtc: string | null;
  solanaSlot: number | null;
  schemaVersion: string | null;
  sourcesCount: number;
  error?: string;
}

export async function verifySnapshotBytes(
  fileName: string,
  buffer: ArrayBuffer
): Promise<SnapshotVerifyResult> {
  const computedFileSha256 = await sha256HexBytes(buffer);
  const expectedFileSha256 = FROZEN_CORE_LOCK.fixtureFileSha256;
  let embeddedSnapshotSha256: string | null = null;
  let capturedAtUtc: string | null = null;
  let solanaSlot: number | null = null;
  let schemaVersion: string | null = null;
  let sourcesCount = 0;
  let parseError: string | undefined;

  try {
    const text = new TextDecoder("utf-8").decode(buffer);
    const parsed = JSON.parse(text) as Partial<GoldenSnapshotFixture>;
    embeddedSnapshotSha256 =
      typeof parsed.snapshot_sha256 === "string" ? parsed.snapshot_sha256 : null;
    capturedAtUtc = typeof parsed.captured_at_utc === "string" ? parsed.captured_at_utc : null;
    solanaSlot =
      typeof parsed.solana_rpc_context?.slot === "number"
        ? parsed.solana_rpc_context.slot
        : null;
    schemaVersion = typeof parsed.schema_version === "string" ? parsed.schema_version : null;
    sourcesCount = Array.isArray(parsed.sources) ? parsed.sources.length : 0;
  } catch (err) {
    parseError = err instanceof Error ? err.message : "Invalid JSON file";
  }

  return {
    fileName,
    byteLength: buffer.byteLength,
    computedFileSha256,
    expectedFileSha256,
    matchesLockedFileSha256: computedFileSha256 === expectedFileSha256,
    embeddedSnapshotSha256,
    matchesEmbeddedSha256: embeddedSnapshotSha256 === FROZEN_CORE_LOCK.snapshotSha256,
    capturedAtUtc,
    solanaSlot,
    schemaVersion,
    sourcesCount,
    error: parseError,
  };
}

export async function verifyBundledSnapshotFixture(): Promise<SnapshotVerifyResult> {
  const res = await fetch("./snapshots/mainnet_golden_snapshot.json");
  if (!res.ok) {
    throw new Error(`Failed to fetch bundled snapshot fixture (HTTP ${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  return verifySnapshotBytes("mainnet_golden_snapshot.json", buffer);
}
