import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, FileCheck2, Upload, Zap } from "lucide-react";
import {
  type SnapshotVerifyResult,
  verifyBundledSnapshotFixture,
  verifySnapshotBytes,
} from "../api/offlineLoader";
import { WORKER_ROUTE_SPECS } from "../api/routes";
import type { DataTierMode, GoldenReplayDump, GoldenSnapshotFixture } from "../api/types";
import { BlinkDrawer } from "../components/BlinkDrawer";
import { OpticalSelect } from "../components/OpticalSelect";
import { FLAGSHIP_ADDRESSES, FROZEN_CORE_LOCK } from "../lib/constants";
import { formatInt, formatPoolLabel, formatShortHex, formatStatusLabel } from "../lib/format";
import { generateDeterministicReceiptMemo } from "../lib/splMemoV2";
import { emitSfx } from "../telemetry/sfx";

interface VerifyViewProps {
  dump: GoldenReplayDump;
  fixture: GoldenSnapshotFixture | null;
  mode: DataTierMode;
  apiBaseUrl: string;
}

export function VerifyView({ dump, fixture, mode, apiBaseUrl }: VerifyViewProps) {
  const [selectedPoolAddr, setSelectedPoolAddr] = useState<string>(FLAGSHIP_ADDRESSES.spyx10bps);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyRes, setVerifyRes] = useState<SnapshotVerifyResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [memoData, setMemoData] = useState<{
    canonicalJson: string;
    sha256Hex: string;
    memo: string;
    byteLength: number;
    programId: string;
  } | null>(null);

  const pool =
    dump.pools[selectedPoolAddr]?.pool ?? dump.pools[FLAGSHIP_ADDRESSES.spyx10bps]!.pool;

  const poolOptions = useMemo(
    () =>
      dump.overview.flagship_pools.map((p) => ({
        value: p.address,
        label: formatPoolLabel(p.label),
        sublabel: formatStatusLabel(p.hygiene_status),
      })),
    [dump.overview.flagship_pools]
  );

  useEffect(() => {
    let active = true;
    const receipt = {
      captured_at_utc: FROZEN_CORE_LOCK.capturedAtUtc,
      hygiene_status: pool.hygiene_status,
      net_lp_fee_bps: pool.net_lp_fee_bps,
      pool: pool.address,
      reported_tvl_usd: Number(pool.reserve_in_usd.toFixed(2)),
      snapshot_sha256: FROZEN_CORE_LOCK.snapshotSha256,
      solana_slot: FROZEN_CORE_LOCK.solanaSlot,
      trusted_tvl_usd: pool.hygiene.trusted_tvl_usd,
    };
    void generateDeterministicReceiptMemo(receipt, pool.address).then((out) => {
      if (active) setMemoData(out);
    });
    return () => {
      active = false;
    };
  }, [pool]);

  const handleVerifyBundled = async () => {
    setVerifying(true);
    emitSfx("lens_iris_detent", "verify_bundled_snapshot");
    try {
      const res = await verifyBundledSnapshotFixture();
      setVerifyRes(res);
      emitSfx(res.matchesLockedFileSha256 ? "trade_confirm" : "low_felt_impact", "sha_check");
    } catch (err) {
      setVerifyRes({
        fileName: "mainnet_golden_snapshot.json",
        byteLength: 0,
        computedFileSha256: "",
        expectedFileSha256: FROZEN_CORE_LOCK.fixtureFileSha256,
        matchesLockedFileSha256: false,
        embeddedSnapshotSha256: null,
        matchesEmbeddedSha256: false,
        capturedAtUtc: null,
        solanaSlot: null,
        schemaVersion: null,
        sourcesCount: 0,
        error: err instanceof Error ? err.message : "Failed to verify bundled fixture",
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleFile = async (file: File) => {
    setVerifying(true);
    emitSfx("ui_click_soft", "verify_uploaded_snapshot");
    const buf = await file.arrayBuffer();
    const res = await verifySnapshotBytes(file.name, buf);
    setVerifyRes(res);
    emitSfx(res.matchesLockedFileSha256 ? "trade_confirm" : "low_felt_impact", "sha_check_file");
    setVerifying(false);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  };

  const copyMemo = async () => {
    if (!memoData) return;
    try {
      await navigator.clipboard.writeText(memoData.memo);
      setCopiedMemo(true);
      emitSfx("ui_click_soft", "copy_verify_memo");
      setTimeout(() => setCopiedMemo(false), 1800);
    } catch {
      setCopiedMemo(false);
    }
  };

  const provenanceSources =
    fixture?.sources ?? dump.overview.provenance.sources ?? [];

  const rentDelta = FROZEN_CORE_LOCK.rentExempt175b - FROZEN_CORE_LOCK.rentExempt165b;

  return (
    <div className="tp-anim-plate">
      <section className="tp-page-banner">
        <div>
          <div className="tp-kicker">Determinism, Solana Actions &amp; Provenance</div>
          <h1 className="tp-page-h1">Verify Receipts, Blinks &amp; Snapshot Digests</h1>
          <p style={{ fontSize: 15, color: "var(--tp-ink-muted)", marginTop: 6, maxWidth: "68ch" }}>
            Every formula matches our 50-digit Python reference oracle with zero drift across{" "}
            <strong className="tp-num">107/107</strong> parity checks. Verify the verbatim{" "}
            <strong className="tp-num">414,042-byte</strong> golden snapshot directly in your
            browser using Web Crypto SHA-256.
          </p>
        </div>
        <span className="tp-stamp tp-stamp-verified">
          {FROZEN_CORE_LOCK.totalVerifiedTests}/{FROZEN_CORE_LOCK.totalVerifiedTests} verified tests (
          {FROZEN_CORE_LOCK.totalFrozenTests} core + {FROZEN_CORE_LOCK.webTests} web)
        </span>
      </section>

      {/* 65 / 35 horizontal_ribbon_deck */}
      <section className="tp-split-65-35" aria-label="Provenance and receipt verification">
        <div className="tp-verify-left">
          {/* Health & /actions.json Inspector */}
          <div className="tp-grid-2">
            <div className="tp-surface-plate">
              <div className="tp-kicker">GET /api/v1/health</div>
              <h2 className="tp-section-h3" style={{ marginBottom: 10 }}>
                Edge Worker Status
              </h2>
              <div className="tp-kv-list">
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Service</span>
                  <span className="tp-kv-val tp-mono">{dump.health.service}</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Actions Spec</span>
                  <span className="tp-kv-val tp-num">v{dump.health.actions_version}</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">CoinGecko Tier</span>
                  <span className="tp-kv-val">{dump.health.cg_tier} (key-isolated)</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Solana Slot</span>
                  <span className="tp-kv-val tp-num">{formatInt(dump.health.solana_slot)}</span>
                </div>
                <div className="tp-kv-row">
                  <span className="tp-kv-key">Snapshot SHA-256</span>
                  <span className="tp-kv-val tp-mono">
                    {formatShortHex(dump.health.snapshot_sha256, 14)}
                  </span>
                </div>
              </div>
            </div>

            <div className="tp-surface-plate">
              <div className="tp-kicker">GET /actions.json (sRFC 31)</div>
              <h2 className="tp-section-h3" style={{ marginBottom: 10 }}>
                Solana Actions Discovery Rules
              </h2>
              <pre
                className="tp-code-well"
                style={{
                  margin: 0,
                  fontSize: 10.75,
                  lineHeight: 1.5,
                  padding: "12px 13px",
                  whiteSpace: "pre",
                  overflowX: "auto",
                }}
              >
                {JSON.stringify(dump.actions_json, null, 2)}
              </pre>
            </div>
          </div>

          {/* 13-Route ?force_replay=1 Matrix */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 10 }}>
              <div>
                <div className="tp-kicker">Three-Way Replay Guard</div>
                <h2 className="tp-section-h2">Frozen 13-Route Worker Contract</h2>
              </div>
            </div>

            <div className="tp-table-wrap tp-table-scroll-y">
              <table className="tp-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Method</th>
                    <th>Route Template</th>
                    <th>?force_replay=1</th>
                    <th>Contract Note</th>
                  </tr>
                </thead>
                <tbody>
                  {WORKER_ROUTE_SPECS.map((spec) => (
                    <tr
                      key={spec.id}
                      className={spec.forceReplayPolicy === "forbidden" ? "is-quarantined" : undefined}
                    >
                      <td className="tp-num">{spec.index}</td>
                      <td className="tp-mono" style={{ fontWeight: 700 }}>
                        {spec.method}
                      </td>
                      <td className="tp-mono" style={{ whiteSpace: "nowrap" }}>
                        {spec.template}
                      </td>
                      <td>
                        <span
                          className={`tp-stamp ${
                            spec.forceReplayPolicy === "forbidden"
                              ? "tp-stamp-quarantined"
                              : spec.forceReplayPolicy === "eligible"
                                ? "tp-stamp-cobalt"
                                : ""
                          }`}
                        >
                          {spec.forceReplayPolicy === "forbidden"
                            ? "Forbidden (400)"
                            : spec.forceReplayPolicy === "eligible"
                              ? "Eligible"
                              : "Not Needed"}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5 }}>{spec.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Frozen Core SHA-256 Lock Ledger */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 10 }}>
              <div>
                <div className="tp-kicker">Immutable Read-Only Hash Lock</div>
                <h2 className="tp-section-h2">Frozen Core Verification Ledger</h2>
              </div>
            </div>
            <div className="tp-table-wrap">
              <table className="tp-table">
                <thead>
                  <tr>
                    <th>Artifact</th>
                    <th className="is-right">Size</th>
                    <th>SHA-256 Digest</th>
                    <th>Tests</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ fontWeight: 600 }}>oracle/tickproof_quant_oracle.py</td>
                    <td className="is-right tp-num">27,211 B</td>
                    <td className="tp-mono">{formatShortHex(FROZEN_CORE_LOCK.oracleSha256, 20)}</td>
                    <td className="tp-num">107/107 parity</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 600 }}>packages/quant (Decimal prec=50)</td>
                    <td className="is-right tp-num">10 modules</td>
                    <td className="tp-mono">max_abs_diff = 0</td>
                    <td className="tp-num">42/42 unit</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 600 }}>worker/wrangler.toml + Worker</td>
                    <td className="is-right tp-num">968 B</td>
                    <td className="tp-mono">{formatShortHex(FROZEN_CORE_LOCK.wranglerSha256, 20)}</td>
                    <td className="tp-num">61/61 route</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 600 }}>fixtures/mainnet_golden_snapshot.json</td>
                    <td className="is-right tp-num">414,042 B</td>
                    <td className="tp-mono">
                      {formatShortHex(FROZEN_CORE_LOCK.fixtureFileSha256, 20)}
                    </td>
                    <td className="tp-num">Verbatim copy</td>
                  </tr>
                  <tr>
                    <td style={{ fontWeight: 600 }}>web/ (Static React + TS SPA)</td>
                    <td className="is-right tp-num">./ relative</td>
                    <td className="tp-mono">0 browser API keys</td>
                    <td className="tp-num">44/44 web</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="tp-num" style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 6 }}>
              Total suite: 42 quant + 107 oracle parity + 61 worker + 44 web = 254/254 verified tests (210 core + 44 web).
            </p>
          </div>

          {/* 22-Source Provenance Log */}
          <div>
            <div className="tp-band-head" style={{ marginBottom: 10 }}>
              <div>
                <div className="tp-kicker">Upstream Data Attribution</div>
                <h2 className="tp-section-h2">
                  Provenance Source Log ({provenanceSources.length} Recorded Endpoints)
                </h2>
              </div>
            </div>
            <div className="tp-table-wrap tp-table-scroll-y">
              <table className="tp-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Provider</th>
                    <th>Endpoint</th>
                  </tr>
                </thead>
                <tbody>
                  {provenanceSources.map((src, i) => (
                    <tr key={`${src.name}-${src.endpoint}-${i}`}>
                      <td className="tp-num">{i + 1}</td>
                      <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{src.name}</td>
                      <td className="tp-mono" style={{ fontSize: 12 }}>
                        {src.endpoint}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column (35%): Interactive JCS Receipt, ATA Rent, Offline SHA-256 Verifier */}
        <div className="tp-verify-right">
          <div className="tp-surface-plate" style={{ display: "flex", flexDirection: "column", gap: 11 }}>
            <div>
              <div className="tp-kicker">RFC 8785 JCS + Web Crypto SHA-256</div>
              <h2 className="tp-section-h3">Pool Verification Memo SHA-256</h2>
            </div>

            <OpticalSelect
              id="verify-pool-select"
              label="Target Flagship Pool"
              value={selectedPoolAddr}
              options={poolOptions}
              onChange={setSelectedPoolAddr}
            />

            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 5,
                }}
              >
                <span className="tp-optselect-label">
                  Pool Memo ({memoData?.byteLength ?? 86} B, 8-field receipt)
                </span>
                <button type="button" className="tp-btn tp-btn-sm" onClick={() => void copyMemo()}>
                  {copiedMemo ? <Check size={14} /> : <Copy size={14} />}
                  {copiedMemo ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="tp-code-well">{memoData?.memo ?? "Computing..."}</div>
              <p style={{ fontSize: 12, lineHeight: 1.32, color: "var(--tp-ink-muted)", marginTop: 5 }}>
                Hashes 8 core pool state fields. Blink drawer adds 4 action fields (distinct 12-field
                Blink Attestation Memo SHA-256).
              </p>
            </div>

            <div className="tp-kv-list">
              <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                <span className="tp-kv-key">Payload Scope</span>
                <span className="tp-kv-val">8-field Pool Verification</span>
              </div>
              <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                <span className="tp-kv-key">Memo Program</span>
                <span className="tp-kv-val tp-mono">MemoSq4g...mfcHr</span>
              </div>
              <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                <span className="tp-kv-key">UTF-8 Length</span>
                <span className="tp-kv-val tp-num">{memoData?.byteLength ?? 86} / 86 bytes</span>
              </div>
              <div className="tp-kv-row" style={{ padding: "5px 0" }}>
                <span className="tp-kv-key">Pool Hygiene</span>
                <span className="tp-kv-val">{formatStatusLabel(pool.hygiene_status)}</span>
              </div>
            </div>

            <button
              type="button"
              className="tp-btn tp-btn-primary"
              data-modal-trigger="blink-drawer"
              onClick={() => {
                setDrawerOpen(true);
                emitSfx("lens_iris_detent", "verify_open_blink");
              }}
            >
              <Zap size={16} aria-hidden="true" />
              Open Interactive Blink Drawer
            </button>
          </div>

          {/* ATA Rent Comparison */}
          <div className="tp-surface-plate">
            <div className="tp-kicker">Solana Mainnet Rent-Exemption</div>
            <h2 className="tp-section-h3" style={{ marginBottom: 10 }}>
              Associated Token Account Rent
            </h2>
            <div className="tp-kv-list">
              <div className="tp-kv-row">
                <span className="tp-kv-key">SPL Token ATA (165 B)</span>
                <span className="tp-kv-val tp-num">
                  {formatInt(FROZEN_CORE_LOCK.rentExempt165b)} lamports
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Token-2022 ATA (175 B)</span>
                <span className="tp-kv-val tp-num">
                  {formatInt(FROZEN_CORE_LOCK.rentExempt175b)} lamports
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Extension Overhead (+10 B)</span>
                <span className="tp-kv-val tp-num tp-text-cobalt">
                  +{formatInt(rentDelta)} lamports
                </span>
              </div>
            </div>
            <p style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 8 }}>
              Measured at slot {formatInt(FROZEN_CORE_LOCK.solanaSlot)} via{" "}
              <span className="tp-mono">getMinimumBalanceForRentExemption</span>.
            </p>
          </div>

          {/* Drag-and-Drop / One-Click Offline Snapshot SHA-256 Verifier */}
          <div className="tp-surface-plate" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <div className="tp-kicker">Client-Side Web Crypto Audit</div>
              <h2 className="tp-section-h3">Offline Snapshot SHA-256 Verifier</h2>
            </div>

            <button
              type="button"
              className="tp-btn tp-btn-dark"
              disabled={verifying}
              onClick={() => void handleVerifyBundled()}
            >
              <FileCheck2 size={16} aria-hidden="true" />
              {verifying ? "Hashing 414,042 bytes..." : "Verify Bundled Golden Snapshot"}
            </button>

            <div
              className={`tp-dropzone${dragOver ? " is-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Upload a snapshot JSON file to verify SHA-256"
            >
              <Upload size={18} style={{ marginInline: "auto", marginBottom: 6 }} aria-hidden="true" />
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                Drop <span className="tp-mono">mainnet_golden_snapshot.json</span> or click to pick
              </div>
              <div style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 3 }}>
                Hashed locally via <span className="tp-mono">crypto.subtle.digest</span> (never
                uploaded)
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
              />
            </div>

            {verifyRes && (
              <div className="tp-plot-well tp-anim-shutter" role="status">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>{verifyRes.fileName}</strong>
                  <span
                    className={`tp-stamp ${
                      verifyRes.matchesLockedFileSha256
                        ? "tp-stamp-verified"
                        : "tp-stamp-quarantined"
                    }`}
                  >
                    {verifyRes.matchesLockedFileSha256 ? "EXACT MATCH" : "MISMATCH"}
                  </span>
                </div>
                {verifyRes.error ? (
                  <p className="tp-text-vermilion" style={{ fontSize: 12.5 }}>
                    {verifyRes.error}
                  </p>
                ) : (
                  <div className="tp-kv-list" style={{ fontSize: 12 }}>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Byte Length</span>
                      <span className="tp-kv-val tp-num">{formatInt(verifyRes.byteLength)} B</span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">File SHA-256</span>
                      <span className="tp-kv-val tp-mono">
                        {formatShortHex(verifyRes.computedFileSha256, 14)}
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Expected Lock</span>
                      <span className="tp-kv-val tp-mono">
                        {formatShortHex(verifyRes.expectedFileSha256, 14)}
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Embedded Snapshot ID</span>
                      <span className="tp-kv-val tp-mono">
                        {verifyRes.matchesEmbeddedSha256 ? "MATCH " : ""}
                        {formatShortHex(verifyRes.embeddedSnapshotSha256, 10)}
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Slot / Sources</span>
                      <span className="tp-kv-val tp-num">
                        {verifyRes.solanaSlot ? formatInt(verifyRes.solanaSlot) : "—"} /{" "}
                        {verifyRes.sourcesCount}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <BlinkDrawer
        open={drawerOpen}
        pool={pool}
        mode={mode}
        apiBaseUrl={apiBaseUrl}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
