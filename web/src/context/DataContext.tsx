import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { fetchLiveWorkerBundle } from "../api/client";
import { loadGoldenReplayDump, loadGoldenSnapshotFixture } from "../api/offlineLoader";
import { resolveApiBaseUrl } from "../api/routes";
import type { DataTierMode, GoldenReplayDump, GoldenSnapshotFixture } from "../api/types";
import { emitSfx } from "../telemetry/sfx";

export interface DataContextValue {
  mode: DataTierMode;
  isLoading: boolean;
  isSwitching: boolean;
  warning: string | null;
  apiBaseUrl: string;
  dump: GoldenReplayDump | null;
  fixture: GoldenSnapshotFixture | null;
  setDataMode: (next: "SNAPSHOT_REPLAY" | "LIVE") => Promise<void>;
  dismissWarning: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

export interface DataProviderProps {
  children: React.ReactNode;
  initialDump?: GoldenReplayDump | null;
  initialFixture?: GoldenSnapshotFixture | null;
  initialMode?: DataTierMode;
}

export function DataProvider({
  children,
  initialDump = null,
  initialFixture = null,
  initialMode = "SNAPSHOT_REPLAY",
}: DataProviderProps) {
  const [replayDump, setReplayDump] = useState<GoldenReplayDump | null>(initialDump);
  const [activeDump, setActiveDump] = useState<GoldenReplayDump | null>(initialDump);
  const [fixture, setFixture] = useState<GoldenSnapshotFixture | null>(initialFixture);
  const [mode, setMode] = useState<DataTierMode>(initialMode);
  const [isLoading, setIsLoading] = useState<boolean>(!initialDump);
  const [isSwitching, setIsSwitching] = useState<boolean>(false);
  const [warning, setWarning] = useState<string | null>(null);
  const apiBaseUrl = useMemo(() => resolveApiBaseUrl(), []);

  useEffect(() => {
    if (initialDump) return;
    let cancelled = false;

    async function bootstrap() {
      try {
        const dumpData = await loadGoldenReplayDump();
        if (cancelled) return;
        setReplayDump(dumpData);
        setActiveDump(dumpData);
        setIsLoading(false);

        const wantsLive =
          typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).get("mode")?.toLowerCase() === "live";

        if (wantsLive) {
          setIsSwitching(true);
          const live = await fetchLiveWorkerBundle(dumpData, apiBaseUrl);
          if (!cancelled) {
            setActiveDump(live.dump);
            setMode(live.tier);
            setWarning(live.warning);
            setIsSwitching(false);
          }
        }

        // Load verbatim 414 KB fixture in background for full 168h OHLCV, 180d gap risk, 50 trades & 22 sources
        const snap = await loadGoldenSnapshotFixture();
        if (!cancelled) setFixture(snap);
      } catch (err) {
        if (!cancelled) {
          setIsLoading(false);
          setWarning(
            err instanceof Error ? err.message : "Failed to initialize deterministic replay bundle."
          );
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, initialDump]);

  const setDataMode = useCallback(
    async (next: "SNAPSHOT_REPLAY" | "LIVE") => {
      emitSfx("lens_iris_detent", `mode:${next}`);
      if (next === "SNAPSHOT_REPLAY") {
        setMode("SNAPSHOT_REPLAY");
        setWarning(null);
        if (replayDump) setActiveDump(replayDump);
        return;
      }
      if (!replayDump) return;
      setIsSwitching(true);
      setWarning(null);
      const res = await fetchLiveWorkerBundle(replayDump, apiBaseUrl);
      setActiveDump(res.dump);
      setMode(res.tier);
      setWarning(res.warning);
      setIsSwitching(false);
    },
    [apiBaseUrl, replayDump]
  );

  const dismissWarning = useCallback(() => setWarning(null), []);

  const value = useMemo<DataContextValue>(
    () => ({
      mode,
      isLoading,
      isSwitching,
      warning,
      apiBaseUrl,
      dump: activeDump,
      fixture,
      setDataMode,
      dismissWarning,
    }),
    [mode, isLoading, isSwitching, warning, apiBaseUrl, activeDump, fixture, setDataMode, dismissWarning]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useTickProofData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useTickProofData must be used inside DataProvider");
  return ctx;
}
