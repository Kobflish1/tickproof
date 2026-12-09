import { useTickProofData } from "../context/DataContext";
import { FROZEN_CORE_LOCK } from "../lib/constants";
import { formatInt, formatShortHex } from "../lib/format";

/**
 * Sub-header machined calibration strip positioned OUTSIDE <header> (BR-SYNTH-04).
 * Houses the REPLAY / LIVE mode toggle, Solana slot, capture timestamp, and snapshot digest.
 */
export function CalibrationBar() {
  const { mode, isSwitching, warning, dump, setDataMode, dismissWarning } = useTickProofData();

  const slot = dump?.overview.snapshot_meta.solana_slot ?? FROZEN_CORE_LOCK.solanaSlot;
  const epoch = dump?.overview.snapshot_meta.solana_epoch ?? FROZEN_CORE_LOCK.solanaEpoch;
  const captured = dump?.overview.snapshot_meta.captured_at_utc ?? FROZEN_CORE_LOCK.capturedAtUtc;
  const sha = dump?.overview.snapshot_meta.sha256 ?? FROZEN_CORE_LOCK.snapshotSha256;

  return (
    <>
      <div className="tp-calibration-bar" role="region" aria-label="Calibration telemetry">
        <div className="tp-calbar-inner">
          <div className="tp-calbar-group">
            <div className="tp-calbar-item">
              <div className="tp-seg" role="group" aria-label="Data source mode">
                <button
                  type="button"
                  className={`tp-seg-btn${mode === "SNAPSHOT_REPLAY" ? " is-active" : ""}`}
                  aria-pressed={mode === "SNAPSHOT_REPLAY"}
                  onClick={() => void setDataMode("SNAPSHOT_REPLAY")}
                  disabled={isSwitching}
                >
                  Replay
                </button>
                <button
                  type="button"
                  className={`tp-seg-btn${mode === "LIVE" ? " is-active" : ""}`}
                  aria-pressed={mode === "LIVE"}
                  onClick={() => void setDataMode("LIVE")}
                  disabled={isSwitching}
                >
                  {isSwitching ? "Syncing..." : "Live"}
                </button>
              </div>
            </div>

            <div className="tp-calbar-item">
              <span className="tp-calbar-label">State</span>
              <span
                className={
                  mode === "OFFLINE_BUNDLE"
                    ? "tp-text-vermilion"
                    : mode === "LIVE"
                      ? "tp-text-pine"
                      : "tp-text-cobalt"
                }
                style={{ fontWeight: 700 }}
              >
                {mode === "SNAPSHOT_REPLAY"
                  ? "Snapshot Replay"
                  : mode === "LIVE"
                    ? "Worker Live"
                    : "Offline Bundle"}
              </span>
            </div>
          </div>

          <div className="tp-calbar-group">
            <div className="tp-calbar-item">
              <span className="tp-calbar-label">Slot</span>
              <span className="tp-num" style={{ fontWeight: 600 }}>
                {formatInt(slot)}
              </span>
            </div>
            <div className="tp-calbar-item tp-calbar-hide-sm">
              <span className="tp-calbar-label">Epoch</span>
              <span className="tp-num" style={{ fontWeight: 600 }}>
                {formatInt(epoch)}
              </span>
            </div>
            <div className="tp-calbar-item tp-calbar-hide-sm">
              <span className="tp-calbar-label">Captured</span>
              <span className="tp-num" style={{ fontWeight: 600 }}>
                {captured}
              </span>
            </div>
            <div className="tp-calbar-item tp-calbar-hide-sm">
              <span className="tp-calbar-label">SHA-256</span>
              <span className="tp-mono">{formatShortHex(sha, 12)}</span>
            </div>
          </div>
        </div>
      </div>

      {warning && (
        <div className="tp-warning-strip" role="status">
          <div className="tp-warning-strip-inner">
            <span>{warning}</span>
            <button type="button" className="tp-btn tp-btn-sm" onClick={dismissWarning}>
              Dismiss
            </button>
          </div>
        </div>
      )}
    </>
  );
}
