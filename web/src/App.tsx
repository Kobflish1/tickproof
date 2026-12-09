import { useEffect } from "react";
import type { DataTierMode, GoldenReplayDump, GoldenSnapshotFixture } from "./api/types";
import { CalibrationBar } from "./components/CalibrationBar";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { DataProvider, useTickProofData } from "./context/DataContext";
import { FLAGSHIP_ADDRESSES } from "./lib/constants";
import { useHashRoute } from "./lib/router";
import { initSfxRegistry } from "./telemetry/sfx";
import { AssayView } from "./views/AssayView";
import { CarryView } from "./views/CarryView";
import { CompareView } from "./views/CompareView";
import { PoolDetailView } from "./views/PoolDetailView";
import { VerifyView } from "./views/VerifyView";
import { XStocksView } from "./views/XStocksView";

function AppShell({ initialHash }: { initialHash?: string }) {
  const { route, navigate } = useHashRoute(initialHash);
  const { dump, fixture, mode, isLoading, apiBaseUrl } = useTickProofData();

  useEffect(() => {
    initSfxRegistry();
  }, []);

  return (
    <div className="tp-shell">
      <a href="#main-content" className="tp-skip-link">
        Skip to content
      </a>

      <Header activeRoute={route.name} onNavigate={navigate} />
      <CalibrationBar />

      <main id="main-content" className="tp-main">
        {isLoading || !dump ? (
          <section className="tp-band" aria-live="polite" style={{ minHeight: "62vh" }}>
            <div className="tp-surface-plate" style={{ maxWidth: 520, margin: "48px auto" }}>
              <div className="tp-kicker">Deterministic Assay Bundle</div>
              <h1 className="tp-section-h2" style={{ marginTop: 6 }}>
                Loading verified Solana snapshot...
              </h1>
              <p style={{ fontSize: 14, color: "var(--tp-ink-muted)", marginTop: 8 }}>
                Reading slot 477,834,446 (2026-12-05T15:53:01Z) golden replay bundle locally.
              </p>
            </div>
          </section>
        ) : route.name === "assay" ? (
          <AssayView dump={dump} onNavigate={navigate} />
        ) : route.name === "compare" ? (
          <CompareView dump={dump} onNavigate={navigate} />
        ) : route.name === "pool" ? (
          <PoolDetailView
            address={route.poolAddress ?? FLAGSHIP_ADDRESSES.spyx10bps}
            dump={dump}
            fixture={fixture}
            mode={mode}
            apiBaseUrl={apiBaseUrl}
            onNavigate={navigate}
          />
        ) : route.name === "xstocks" ? (
          <XStocksView dump={dump} fixture={fixture} mode={mode} onNavigate={navigate} />
        ) : route.name === "carry" ? (
          <CarryView dump={dump} />
        ) : (
          <VerifyView dump={dump} fixture={fixture} mode={mode} apiBaseUrl={apiBaseUrl} />
        )}
      </main>

      <Footer />
    </div>
  );
}

export interface AppProps {
  initialDump?: GoldenReplayDump | null;
  initialFixture?: GoldenSnapshotFixture | null;
  initialMode?: DataTierMode;
  initialHash?: string;
}

export function App({
  initialDump = null,
  initialFixture = null,
  initialMode = "SNAPSHOT_REPLAY",
  initialHash,
}: AppProps) {
  return (
    <DataProvider
      initialDump={initialDump}
      initialFixture={initialFixture}
      initialMode={initialMode}
    >
      <AppShell initialHash={initialHash} />
    </DataProvider>
  );
}

export default App;
