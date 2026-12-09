import { FROZEN_CORE_LOCK } from "../lib/constants";
import { formatInt } from "../lib/format";

export function Footer() {
  return (
    <footer className="tp-footer">
      <div className="tp-footer-inner">
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontWeight: 600 }}>
            Data powered by{" "}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noopener noreferrer"
            >
              CoinGecko API
            </a>{" "}
            and{" "}
            <a
              href="https://www.geckoterminal.com"
              target="_blank"
              rel="noopener noreferrer"
            >
              GeckoTerminal
            </a>
          </div>
          <div className="tp-footer-meta">
            <span className="tp-num">
              Solana Mainnet RPC slot {formatInt(FROZEN_CORE_LOCK.solanaSlot)}
            </span>
            <span>Snapshot {FROZEN_CORE_LOCK.capturedAtUtc}</span>
            <span>Zero browser API keys</span>
            <span>MIT License</span>
          </div>
        </div>

        <div className="tp-footer-meta" style={{ alignItems: "center" }}>
          <span>254/254 verified tests (210 core + 44 web)</span>
          <span>107/107 exact 50-digit parity</span>
          <a href="#/verify">Provenance ledger</a>
        </div>
      </div>
    </footer>
  );
}
