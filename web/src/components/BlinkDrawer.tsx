import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { BASE58_PUBKEY_REGEX } from "@tickproof/quant";
import { postLiveAction } from "../api/client";
import { buildWorkerUrl } from "../api/routes";
import type { DataTierMode, PoolDetail } from "../api/types";
import { DEMO_SIGNER_PUBKEY, FROZEN_CORE_LOCK } from "../lib/constants";
import { formatPoolLabel, formatStatusLabel, formatUsd, statusStampClass } from "../lib/format";
import {
  generateDeterministicReceiptMemo,
  inspectLegacySolanaTxBase64,
  parseSplMemoV2,
} from "../lib/splMemoV2";
import { emitSfx } from "../telemetry/sfx";

interface BlinkDrawerProps {
  open: boolean;
  pool: PoolDetail;
  mode: DataTierMode;
  apiBaseUrl: string;
  onClose: () => void;
}

export function BlinkDrawer({ open, pool, mode, apiBaseUrl, onClose }: BlinkDrawerProps) {
  const [tab, setTab] = useState<"attest" | "guard-swap">("attest");
  const [signer, setSigner] = useState<string>(DEMO_SIGNER_PUBKEY);
  const [attestQuarantine, setAttestQuarantine] = useState<boolean>(false);
  const [swapAmountUsd, setSwapAmountUsd] = useState<number>(250);
  const [copied, setCopied] = useState<boolean>(false);
  const [memoOut, setMemoOut] = useState<{
    canonicalJson: string;
    sha256Hex: string;
    memo: string;
    byteLength: number;
    programId: string;
  } | null>(null);
  const [liveResult, setLiveResult] = useState<{
    status: number;
    url: string;
    ok: boolean;
    body: string;
    decodedTxMemo?: string | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isQuarantined =
    pool.hygiene_status === "QUARANTINED" || pool.hygiene_status === "PAUSED_MINT_HALT";
  const signerValid = BASE58_PUBKEY_REGEX.test(signer.trim());

  const receiptBody = useMemo(
    () => ({
      actions_version: FROZEN_CORE_LOCK.actionsVersion,
      attest_quarantine: isQuarantined ? attestQuarantine : false,
      captured_at_utc: FROZEN_CORE_LOCK.capturedAtUtc,
      hygiene_status: pool.hygiene_status,
      net_lp_fee_bps: pool.net_lp_fee_bps,
      pool: pool.address,
      reported_tvl_usd: Number(pool.reserve_in_usd.toFixed(2)),
      scaled_ui_multiplier: pool.scaled_ui_multiplier ?? 1,
      snapshot_sha256: FROZEN_CORE_LOCK.snapshotSha256,
      solana_slot: FROZEN_CORE_LOCK.solanaSlot,
      tradable: pool.hygiene.tradable,
      trusted_tvl_usd: pool.hygiene.trusted_tvl_usd,
    }),
    [attestQuarantine, isQuarantined, pool]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    void generateDeterministicReceiptMemo(receiptBody, pool.address).then((res) => {
      if (active) setMemoOut(res);
    });
    return () => {
      active = false;
    };
  }, [open, pool.address, receiptBody]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedMemo = memoOut ? parseSplMemoV2(memoOut.memo) : null;

  const attestPostUrl = buildWorkerUrl(
    apiBaseUrl,
    "POST",
    `/api/actions/attest/${pool.address}`,
    isQuarantined && attestQuarantine ? { attest_quarantine: "1" } : undefined,
    mode !== "LIVE"
  );

  // Strictly NEVER appends ?force_replay=1 to POST /api/actions/guard-swap/:pool
  const guardSwapPostUrl = buildWorkerUrl(
    apiBaseUrl,
    "POST",
    `/api/actions/guard-swap/${pool.address}`,
    { amount: swapAmountUsd },
    false
  );

  const handleSimulateOrExecute = async () => {
    if (!signerValid) return;
    setSubmitting(true);
    setLiveResult(null);

    if (tab === "guard-swap" && isQuarantined) {
      emitSfx("low_felt_impact", "hygiene_veto");
      if (mode === "LIVE") {
        const res = await postLiveAction(
          "guard-swap",
          pool.address,
          signer.trim(),
          { amountUsd: swapAmountUsd, wantReplay: false },
          apiBaseUrl
        );
        setLiveResult({
          status: res.status || 400,
          url: res.url,
          ok: res.ok,
          body: JSON.stringify(
            res.data ?? {
              error: "HYGIENE_VETO",
              status: pool.hygiene_status,
              message: "Swap execution blocked by fail-closed hygiene gate.",
            },
            null,
            2
          ),
        });
      } else {
        setLiveResult({
          status: 400,
          url: guardSwapPostUrl,
          ok: false,
          body: JSON.stringify(
            {
              error: "HYGIENE_VETO",
              pool: pool.address,
              hygiene_status: pool.hygiene_status,
              flags: pool.hygiene_flags,
              force_replay_appended: false,
              message:
                "Swap execution rejected before Jupiter quote. Quarantined or paused pools cannot construct swap transactions.",
            },
            null,
            2
          ),
        });
      }
      setSubmitting(false);
      return;
    }

    if (tab === "attest" && isQuarantined && !attestQuarantine) {
      emitSfx("low_felt_impact", "attest_requires_flag");
      setLiveResult({
        status: 400,
        url: attestPostUrl,
        ok: false,
        body: JSON.stringify(
          {
            error: "QUARANTINE_ACK_REQUIRED",
            message:
              "Enable explicit quarantine attestation (?attest_quarantine=1) to record an immutable spoof-warning SPL Memo v2 receipt.",
          },
          null,
          2
        ),
      });
      setSubmitting(false);
      return;
    }

    if (mode === "LIVE") {
      const res = await postLiveAction(
        tab,
        pool.address,
        signer.trim(),
        {
          attestQuarantine: isQuarantined ? attestQuarantine : false,
          amountUsd: swapAmountUsd,
          wantReplay: false,
        },
        apiBaseUrl
      );
      const txB64 = typeof res.data?.transaction === "string" ? res.data.transaction : null;
      const decoded = txB64 ? inspectLegacySolanaTxBase64(txB64) : null;
      emitSfx(res.ok ? "trade_confirm" : "low_felt_impact", `blink:${tab}`);
      setLiveResult({
        status: res.status,
        url: res.url,
        ok: res.ok,
        body: JSON.stringify(res.data ?? { error: res.errorText ?? "Worker unavailable" }, null, 2),
        decodedTxMemo: decoded?.memoText ?? null,
      });
    } else {
      emitSfx("trade_confirm", `blink_preview:${tab}`);
      setLiveResult({
        status: 200,
        url: tab === "attest" ? attestPostUrl : guardSwapPostUrl,
        ok: true,
        body: JSON.stringify(
          tab === "attest"
            ? {
                mode: "SNAPSHOT_REPLAY_PREVIEW",
                program: memoOut?.programId,
                memo: memoOut?.memo,
                memo_utf8_bytes: memoOut?.byteLength,
                receipt_sha256: memoOut?.sha256Hex,
                signer: signer.trim(),
                attest_quarantine: isQuarantined ? attestQuarantine : false,
                post_body_bytes: new TextEncoder().encode(JSON.stringify({ account: signer.trim() }))
                  .byteLength,
              }
            : {
                mode: "LIVE_ONLY_PREVIEW",
                note: "POST /api/actions/guard-swap never accepts ?force_replay=1 (Worker returns HTTP 400 FORCE_REPLAY_NOT_ALLOWED). Switch to Live mode in the calibration bar to request a Jupiter-backed unsigned transaction.",
                pool: pool.address,
                amount_usd: swapAmountUsd,
                hygiene_status: pool.hygiene_status,
                tradable: true,
                endpoint: guardSwapPostUrl,
              },
          null,
          2
        ),
        decodedTxMemo: tab === "attest" ? memoOut?.memo ?? null : null,
      });
    }
    setSubmitting(false);
  };

  const handleCopyMemo = async () => {
    if (!memoOut) return;
    try {
      await navigator.clipboard.writeText(memoOut.memo);
      setCopied(true);
      emitSfx("ui_click_soft", "copy_memo");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="tp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="blink-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tp-drawer tp-anim-plate">
        <div className="tp-drawer-head">
          <div>
            <div className="tp-kicker">Solana Actions v{FROZEN_CORE_LOCK.actionsVersion}</div>
            <h2 id="blink-drawer-title" className="tp-section-h2">
              {formatPoolLabel(pool.label)}
            </h2>
          </div>
          <button
            type="button"
            className="tp-btn tp-btn-sm"
            aria-label="Close Blink drawer"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            Close
          </button>
        </div>

        <div className="tp-drawer-body">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <span className={statusStampClass(pool.hygiene_status)}>
              {formatStatusLabel(pool.hygiene_status)}
            </span>
            <div className="tp-seg tp-seg-lg" role="tablist" aria-label="Blink action type">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "attest"}
                className={`tp-seg-btn${tab === "attest" ? " is-active" : ""}`}
                onClick={() => {
                  setTab("attest");
                  setLiveResult(null);
                  emitSfx("lens_iris_detent", "blink_tab:attest");
                }}
              >
                Attest Memo v2
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "guard-swap"}
                className={`tp-seg-btn${tab === "guard-swap" ? " is-active" : ""}`}
                onClick={() => {
                  setTab("guard-swap");
                  setLiveResult(null);
                  emitSfx("lens_iris_detent", "blink_tab:guard-swap");
                }}
              >
                Guarded Swap
              </button>
            </div>
          </div>

          <div className="tp-kv-list">
            <div className="tp-kv-row">
              <span className="tp-kv-key">Reported TVL</span>
              <span className="tp-kv-val tp-num">{formatUsd(pool.reserve_in_usd)}</span>
            </div>
            <div className="tp-kv-row">
              <span className="tp-kv-key">Trusted Anchor TVL</span>
              <span
                className={`tp-kv-val tp-num${isQuarantined ? " tp-text-vermilion" : " tp-text-pine"}`}
              >
                {formatUsd(pool.hygiene.trusted_tvl_usd)}
              </span>
            </div>
            {isQuarantined && (
              <div className="tp-kv-row">
                <span className="tp-kv-key">Single-Side SOL Reserve</span>
                <span className="tp-kv-val tp-num">
                  $217.31 (3.991070538 SOL × $54.45 → 2× anchor)
                </span>
              </div>
            )}
            <div className="tp-kv-row">
              <span className="tp-kv-key">Max POST Body Cap</span>
              <span className="tp-kv-val tp-num">16,384 bytes</span>
            </div>
            <div className="tp-kv-row">
              <span className="tp-kv-key">Replay Query Policy</span>
              <span className="tp-kv-val">
                {tab === "attest" ? "Eligible (?force_replay=1)" : "Forbidden on POST (HTTP 400)"}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="blink-signer-input" className="tp-optselect-label" style={{ display: "block", marginBottom: 6 }}>
              Signer Public Key (Base58, unsigned preview)
            </label>
            <input
              id="blink-signer-input"
              type="text"
              className="tp-input tp-mono"
              value={signer}
              onChange={(e) => setSigner(e.target.value)}
              spellCheck={false}
            />
            {!signerValid && (
              <p className="tp-text-vermilion" style={{ fontSize: 12, marginTop: 4 }}>
                Enter a valid 32 to 44 character Solana Base58 public key.
              </p>
            )}
          </div>

          {tab === "attest" ? (
            <>
              {isQuarantined && (
                <div
                  className="tp-plot-well"
                  style={{
                    backgroundColor: "var(--tp-vermilion-tint)",
                    borderColor: "var(--tp-vermilion)",
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      cursor: "pointer",
                      fontSize: 13,
                      color: "var(--tp-vermilion)",
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={attestQuarantine}
                      onChange={(e) => {
                        setAttestQuarantine(e.target.checked);
                        emitSfx("ui_click_soft", "toggle_attest_quarantine");
                      }}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      Append <span className="tp-mono">attest_quarantine=1</span> to attest this
                      quarantined pool explicitly as a verified spoof warning.
                    </span>
                  </label>
                </div>
              )}

              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 6,
                  }}
                >
                  <span className="tp-optselect-label">
                    Blink Attestation Memo SHA-256 ({memoOut?.byteLength ?? 86} B, 12-field)
                  </span>
                  <button type="button" className="tp-btn tp-btn-sm" onClick={() => void handleCopyMemo()}>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <div className="tp-code-well" data-testid="blink-memo-payload">
                  {memoOut?.memo ?? "Computing JCS SHA-256..."}
                </div>
                {parsedMemo && (
                  <p style={{ fontSize: 12, color: "var(--tp-ink-muted)", marginTop: 6 }}>
                    12-field Solana Action attestation payload (core 8 pool fields +{" "}
                    <span className="tp-mono">actions_version</span>,{" "}
                    <span className="tp-mono">attest_quarantine</span>,{" "}
                    <span className="tp-mono">scaled_ui_multiplier</span>,{" "}
                    <span className="tp-mono">tradable</span>) — distinct from the 8-field Pool
                    Verification Memo SHA-256 on Verify. Format:{" "}
                    <span className="tp-mono">TICKPROOF:v1</span> + 64-hex JCS digest +{" "}
                    <span className="tp-mono">{parsedMemo.poolPrefix}</span>.
                  </p>
                )}
              </div>

              <div>
                <span className="tp-optselect-label" style={{ display: "block", marginBottom: 6 }}>
                  Target Endpoint
                </span>
                <div className="tp-code-well">{`POST ${attestPostUrl}`}</div>
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="tp-optselect-label" style={{ display: "block", marginBottom: 6 }}>
                  Order Size Preset (USDC)
                </span>
                <div className="tp-seg tp-seg-lg">
                  {[100, 250, 1000, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`tp-seg-btn tp-num${swapAmountUsd === amt ? " is-active" : ""}`}
                      onClick={() => {
                        setSwapAmountUsd(amt);
                        emitSfx("ui_click_soft", `swap_amt:${amt}`);
                      }}
                    >
                      ${amt.toLocaleString("en-US")}
                    </button>
                  ))}
                </div>
              </div>

              {isQuarantined ? (
                <div
                  className="tp-plot-well"
                  style={{
                    backgroundColor: "var(--tp-vermilion-tint)",
                    borderColor: "var(--tp-vermilion)",
                    color: "var(--tp-vermilion)",
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, marginBottom: 4 }}>
                    <ShieldAlert size={16} aria-hidden="true" />
                    Fail-Closed Hygiene Veto Active
                  </div>
                  This pool is flagged {pool.hygiene_status}. The Worker rejects swap construction
                  with <span className="tp-mono">HTTP 400 HYGIENE_VETO</span> before contacting
                  Jupiter.
                </div>
              ) : (
                <div
                  className="tp-plot-well"
                  style={{
                    backgroundColor: "var(--tp-pine-tint)",
                    borderColor: "var(--tp-pine-muted)",
                    color: "var(--tp-pine-muted)",
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, marginBottom: 4 }}>
                    <ShieldCheck size={16} aria-hidden="true" />
                    Hygiene Gate Cleared
                  </div>
                  Pool is tradable. Note that <span className="tp-mono">POST guard-swap</span> omits{" "}
                  <span className="tp-mono">?force_replay=1</span> unconditionally to avoid HTTP 400
                  FORCE_REPLAY_NOT_ALLOWED.
                </div>
              )}

              <div>
                <span className="tp-optselect-label" style={{ display: "block", marginBottom: 6 }}>
                  Target Endpoint (no force_replay parameter)
                </span>
                <div className="tp-code-well">{`POST ${guardSwapPostUrl}`}</div>
              </div>
            </>
          )}

          <button
            type="button"
            className={`tp-btn ${isQuarantined && tab === "guard-swap" ? "tp-btn-danger" : "tp-btn-primary"}`}
            disabled={!signerValid || submitting}
            onClick={() => void handleSimulateOrExecute()}
          >
            {submitting
              ? "Contacting Worker..."
              : tab === "guard-swap" && isQuarantined
                ? "Verify HTTP 400 HYGIENE_VETO Gate"
                : mode === "LIVE"
                  ? `Request Unsigned Tx (${tab === "attest" ? "Attest" : "Swap"})`
                  : `Inspect Deterministic ${tab === "attest" ? "Attestation" : "Swap"} Payload`}
          </button>

          {liveResult && (
            <div className="tp-anim-shutter">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <span className="tp-optselect-label">Response Inspection</span>
                <span
                  className={`tp-stamp ${liveResult.ok ? "tp-stamp-verified" : "tp-stamp-quarantined"}`}
                >
                  HTTP {liveResult.status || "ERR"}
                </span>
              </div>
              <pre className="tp-code-well" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
                {liveResult.body}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
