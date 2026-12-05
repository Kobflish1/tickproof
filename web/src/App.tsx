import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileCode2,
  GitCompareArrows,
  Landmark,
  LogOut,
  ShieldCheck,
  Sliders,
  Wallet
} from "lucide-react";
import type {
  OverviewResponse,
  PoolDetail,
  PoolSummary,
  Provenance,
  ReceiptDraft
} from "./types/api";
import { isAbortError, tickproofApi } from "./api/client";
import { NAV_TABS, POOL_ADDRESSES, type NavTabId } from "./lib/constants";
import { truncateAddress } from "./lib/format";
import { useWallet, WalletProvider } from "./wallet/WalletProvider";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BrandMark } from "./components/BrandMark";
import { ProvenanceBanner } from "./components/ProvenanceBanner";
import { AttributionBar } from "./components/AttributionBar";
import { ReceiptDrawer } from "./components/ReceiptDrawer";
import { RangeLvrPlannerView } from "./views/RangeLvrPlannerView";
import { CrossPoolCompareView } from "./views/CrossPoolCompareView";
import { RwaBasisHedgeView } from "./views/RwaBasisHedgeView";
import { HygieneFirewallView } from "./views/HygieneFirewallView";

const TAB_ICONS: Record<NavTabId, typeof Sliders> = {
  range: Sliders,
  compare: GitCompareArrows,
  rwa: Landmark,
  firewall: ShieldCheck
};

function parseHashTab(): NavTabId {
  if (typeof window === "undefined") return "range";
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0]?.toLowerCase() ?? "";
  if (raw === "compare" || raw === "rwa" || raw === "firewall" || raw === "range") {
    return raw;
  }
  return "range";
}

function WalletMenuButton() {
  const wallet = useWallet();
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        aria-expanded={menuOpen}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-[12px] font-medium transition-colors whitespace-nowrap ${
          wallet.connected
            ? "bg-[#0D2A29] border-[#14B8A6]/55 text-[#2DD4BF]"
            : "bg-[#141C2B] border-[#2B3B54] text-[#F1F5F9] hover:bg-[#1D293E]"
        }`}
      >
        <Wallet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="font-mono-num">
          {wallet.connected
            ? truncateAddress(wallet.publicKey, 4, 4)
            : wallet.connecting
              ? "Connecting…"
              : "Wallet"}
        </span>
      </button>

      {menuOpen && (
        <div
          role="dialog"
          aria-label="Solana wallet connection"
          className="absolute right-0 mt-2 w-[280px] max-w-[calc(100vw-24px)] rounded-xl border border-[#2B3B54] bg-[#0E1523] p-3.5 shadow-2xl z-40 space-y-3 text-[12px]"
        >
          <div className="flex items-center justify-between border-b border-[#1E293B] pb-2">
            <span className="font-semibold text-[#F1F5F9]">Solana Wallet Standard</span>
            <span className="font-mono-num text-[#2DD4BF]">Read-Only / Devnet</span>
          </div>

          {wallet.connected ? (
            <div className="space-y-2.5">
              <div className="tp-inset p-2.5 space-y-1 font-mono-num">
                <div className="text-[#94A3B8]">{wallet.walletName ?? "Connected"}</div>
                <div className="text-[#F1F5F9] break-all">{wallet.publicKey}</div>
              </div>
              <p className="text-[#94A3B8]">
                Signing is pinned strictly to <code className="text-[#2DD4BF]">solana:devnet</code>{" "}
                for zero-cost SPL Memo v2 receipt attestations.
              </p>
              <button
                type="button"
                onClick={() => {
                  void wallet.disconnect();
                  setMenuOpen(false);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F43F5E]/50 bg-[#31121D] hover:bg-[#431828] text-[#FDA4AF] font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Disconnect</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {wallet.availableWallets.length > 0 ? (
                <div className="space-y-1.5">
                  {wallet.availableWallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        void wallet.connect(w.id).then(() => setMenuOpen(false));
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg border border-[#2B3B54] bg-[#141C2B] hover:border-[#38BDF8] hover:bg-[#1A263A] text-[#F1F5F9] font-medium"
                    >
                      <span>{w.name}</span>
                      <span className="text-[#38BDF8]">Connect</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="tp-inset p-2.5 text-[#CBD5E1] space-y-1">
                  <div className="font-semibold text-[#F1F5F9]">No wallet extension detected</div>
                  <p className="text-[#94A3B8]">
                    Install Phantom or Solflare to sign Devnet memo receipts. All analytics, Jupiter
                    quote guards, and unsigned base64 Blink previews work fully without a wallet.
                  </p>
                </div>
              )}

              {wallet.error && (
                <div className="rounded-md border border-[#F59E0B]/45 bg-[#2C200C] p-2 text-[#FBBF24]">
                  {wallet.error}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TerminalShell() {
  const [activeTab, setActiveTab] = useState<NavTabId>(parseHashTab);
  const [selectedPoolAddr, setSelectedPoolAddr] = useState<string>(POOL_ADDRESSES.SPYX_10BPS);
  const [firewallFocusPool, setFirewallFocusPool] = useState<string | null>(null);

  const [forceReplay, setForceReplay] = useState<boolean>(false);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [provenance, setProvenance] = useState<Provenance | null>(null);
  const [solanaSlot, setSolanaSlot] = useState<number | null>(null);
  const [poolDetails, setPoolDetails] = useState<Record<string, PoolDetail>>({});

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [receiptDraft, setReceiptDraft] = useState<ReceiptDraft | null>(null);

  const inFlightRef = useRef<Map<string, Promise<PoolDetail | null>>>(new Map());
  const detailsRef = useRef<Record<string, PoolDetail>>({});
  detailsRef.current = poolDetails;

  // Monotonic request epoch prevents late live responses from overwriting Golden Replay state (P1-02 / RedTeam FLAW-2).
  // Advance synchronously when [forceReplay, refreshNonce] changes so child useEffects capture the new epoch.
  const reqEpochRef = useRef(0);
  const currentEpochKey = `${forceReplay ? "R" : "L"}:${refreshNonce}`;
  const epochKeyRef = useRef(currentEpochKey);
  if (epochKeyRef.current !== currentEpochKey) {
    epochKeyRef.current = currentEpochKey;
    reqEpochRef.current += 1;
    inFlightRef.current.clear();
  }

  // Sync hash changes (#range, #compare, #rwa, #firewall)
  useEffect(() => {
    const onHashChange = () => {
      setActiveTab(parseHashTab());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigateTab = useCallback((tab: NavTabId) => {
    setActiveTab(tab);
    const targetHash = `#${tab}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, "", targetHash);
    }
  }, []);

  const capturedEpoch = reqEpochRef.current;

  const handleProvenance = useCallback(
    (p: Provenance) => {
      if (capturedEpoch === reqEpochRef.current) {
        setProvenance(p);
      }
    },
    [capturedEpoch]
  );

  const handleSlotDiscovered = useCallback(
    (slot: number) => {
      if (capturedEpoch === reqEpochRef.current) {
        setSolanaSlot((prev) => (prev === null || slot > prev ? slot : prev));
      }
    },
    [capturedEpoch]
  );

  // Load overview on mount / refresh / forceReplay flip
  useEffect(() => {
    const myEpoch = reqEpochRef.current;
    const controller = new AbortController();
    setLoadingOverview(true);
    setErrorMessage(null);
    setSolanaSlot(null);

    tickproofApi
      .getOverview({ forceReplay, signal: controller.signal })
      .then((res) => {
        if (myEpoch === reqEpochRef.current) {
          setOverview(res);
          setProvenance(res.provenance);
          const metaSlot = res.snapshot_meta?.solana_slot ?? null;
          setSolanaSlot((prev) => {
            if (typeof metaSlot === "number" && metaSlot > 0) {
              return prev === null || metaSlot > prev ? metaSlot : prev;
            }
            return prev;
          });
        }
      })
      .catch((err) => {
        if (myEpoch === reqEpochRef.current && !isAbortError(err)) {
          setErrorMessage(err instanceof Error ? err.message : "Unable to load terminal overview.");
        }
      })
      .finally(() => {
        if (myEpoch === reqEpochRef.current) setLoadingOverview(false);
      });

    return () => {
      controller.abort();
    };
  }, [forceReplay, refreshNonce]);

  const ensurePoolDetail = useCallback(
    async (addr: string): Promise<PoolDetail | null> => {
      const myEpoch = reqEpochRef.current;
      const cacheKey = `${forceReplay ? "R" : "L"}:${refreshNonce}:${addr}`;
      const existing = detailsRef.current[addr];
      if (existing && (existing as PoolDetail & { __cacheKey?: string }).__cacheKey === cacheKey) {
        return existing;
      }
      const pending = inFlightRef.current.get(cacheKey);
      if (pending) return pending;

      const req = tickproofApi
        .getPool(addr, { forceReplay })
        .then((res) => {
          if (myEpoch !== reqEpochRef.current) {
            return null;
          }
          const tagged = Object.assign({}, res.pool, { __cacheKey: cacheKey });
          setPoolDetails((prev) => ({ ...prev, [addr]: tagged }));
          if (typeof res.pool.rpc_state?.slot === "number" && res.pool.rpc_state.slot > 0) {
            setSolanaSlot((prev) =>
              prev === null || res.pool.rpc_state!.slot! > prev ? res.pool.rpc_state!.slot! : prev
            );
          }
          setReceiptDraft((prev) => {
            if (prev || addr !== POOL_ADDRESSES.SPYX_10BPS) return prev;
            return {
              title: `Pool Verification Receipt · ${res.pool.label}`,
              subtitle: `${res.pool.dex_name} · ${res.pool.hygiene_status} · ${res.pool.net_lp_fee_bps?.toFixed(2) ?? "—"} bps net LP`,
              poolAddress: res.pool.address,
              poolLabel: res.pool.label,
              hygieneStatus: res.pool.hygiene_status,
              payload: {
                schema: "tickproof.receipt.v1",
                pool_address: res.pool.address,
                dex_id: res.pool.dex_id,
                hygiene_status: res.pool.hygiene_status,
                hygiene_flags: [...res.pool.hygiene_flags].sort(),
                reserve_in_usd: res.pool.reserve_in_usd,
                volume_24h_usd: res.pool.volume_24h_usd,
                net_lp_fee_bps: res.pool.net_lp_fee_bps,
                sqrt_price_x64: res.pool.rpc_state?.sqrt_price_x64 ?? null,
                active_liquidity_raw: res.pool.rpc_state?.active_liquidity_raw ?? null,
                scaled_ui_multiplier: res.pool.scaled_ui_multiplier,
                reference_ts_utc: res.provenance.captured_at_utc
              }
            };
          });
          return res.pool;
        })
        .catch(() => null)
        .finally(() => {
          inFlightRef.current.delete(cacheKey);
        });

      inFlightRef.current.set(cacheKey, req);
      return req;
    },
    [forceReplay, refreshNonce]
  );

  // Pre-hydrate default SPYx 10bps + Meteora DLMM 9th flagship pool once
  useEffect(() => {
    void ensurePoolDetail(POOL_ADDRESSES.SPYX_10BPS);
    void ensurePoolDetail(POOL_ADDRESSES.METEORA_SOL_USDC);
  }, [ensurePoolDetail]);

  const handleOpenReceipt = useCallback((draft: ReceiptDraft) => {
    setReceiptDraft(draft);
    setDrawerOpen(true);
  }, []);

  const handleNavigateFirewall = useCallback(
    (poolAddr?: string) => {
      if (poolAddr) setFirewallFocusPool(poolAddr);
      navigateTab("firewall");
    },
    [navigateTab]
  );

  const poolSummaries: PoolSummary[] = overview?.flagship_pools ?? [];

  return (
    <div className="min-h-screen tp-canvas-bg flex flex-col">
      {/* Sticky Institutional Topbar */}
      <header className="sticky top-0 z-30 border-b border-[#1E293B] bg-[#0B0F17]/95 backdrop-blur-md">
        <div className="max-w-[1400px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a
            href="#range"
            onClick={(e) => {
              e.preventDefault();
              navigateTab("range");
            }}
            className="min-w-0 focus-visible:outline-[#38BDF8]"
          >
            <BrandMark />
          </a>

          {/* Desktop 4-Tab Navigation (BR-02 / CP-05 strict cap: EXACTLY 4 tabs) */}
          <nav
            aria-label="Primary terminal views"
            className="hidden lg:flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#0D1320] p-1"
          >
            {NAV_TABS.map((tab) => {
              const Icon = TAB_ICONS[tab.id];
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => navigateTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? "bg-[#13253A] text-[#38BDF8] border border-[#38BDF8]/45 shadow-sm"
                      : "text-[#CBD5E1] hover:text-[#F1F5F9] hover:bg-[#141C2B] border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Topbar Right: Wallet + Receipt Drawer Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <WalletMenuButton />

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#38BDF8]/45 bg-[#0F2438] hover:bg-[#16324D] text-[#38BDF8] text-[12px] font-semibold transition-colors whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Receipt Drawer</span>
              <span className="sm:hidden">Receipt</span>
              {receiptDraft && (
                <span
                  className="inline-flex items-center justify-center w-2 h-2 rounded-full bg-[#14B8A6]"
                  aria-label="Active receipt loaded"
                />
              )}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet 4-Tab Bar (0px horizontal overflow at 390px!) */}
        <nav
          aria-label="Mobile terminal views"
          className="lg:hidden border-t border-[#1E293B] bg-[#0D1320] px-2 py-1.5 grid grid-cols-4 gap-1"
        >
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => navigateTab(tab.id)}
                className={`px-1 py-1.5 rounded-md text-[12px] font-medium text-center leading-tight transition-colors truncate ${
                  active
                    ? "bg-[#13253A] text-[#38BDF8] border border-[#38BDF8]/45"
                    : "text-[#CBD5E1] hover:text-[#F1F5F9] border border-transparent"
                }`}
              >
                {tab.shortLabel}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Live / Cached / Snapshot-Replay Provenance Strip */}
      <ProvenanceBanner
        provenance={provenance}
        solanaSlot={solanaSlot}
        snapshotShaFallback={overview?.snapshot_meta?.sha256 ?? null}
        forceReplay={forceReplay}
        onToggleForceReplay={() => setForceReplay((v) => !v)}
        onRefresh={() => setRefreshNonce((n) => n + 1)}
        loading={loadingOverview}
        errorMessage={errorMessage}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-3 sm:px-6 py-6 min-w-0">
        {activeTab === "range" && (
          <RangeLvrPlannerView
            selectedPoolAddr={selectedPoolAddr}
            onSelectPool={setSelectedPoolAddr}
            poolSummaries={poolSummaries}
            poolDetails={poolDetails}
            ensurePoolDetail={ensurePoolDetail}
            forceReplay={forceReplay}
            refreshNonce={refreshNonce}
            onProvenance={handleProvenance}
            onOpenReceipt={handleOpenReceipt}
            onNavigateFirewall={handleNavigateFirewall}
          />
        )}

        {activeTab === "compare" && (
          <CrossPoolCompareView
            forceReplay={forceReplay}
            refreshNonce={refreshNonce}
            onProvenance={handleProvenance}
            onSlotDiscovered={handleSlotDiscovered}
            onOpenReceipt={handleOpenReceipt}
          />
        )}

        {activeTab === "rwa" && (
          <RwaBasisHedgeView
            poolDetails={poolDetails}
            ensurePoolDetail={ensurePoolDetail}
            forceReplay={forceReplay}
            refreshNonce={refreshNonce}
            onProvenance={handleProvenance}
            onOpenReceipt={handleOpenReceipt}
          />
        )}

        {activeTab === "firewall" && (
          <HygieneFirewallView
            initialFocusPool={firewallFocusPool}
            poolDetails={poolDetails}
            ensurePoolDetail={ensurePoolDetail}
            forceReplay={forceReplay}
            refreshNonce={refreshNonce}
            onProvenance={handleProvenance}
            onOpenReceipt={handleOpenReceipt}
          />
        )}
      </main>

      {/* Persistent Official Attribution & Disclaimer Footer (BR-17) */}
      <AttributionBar />

      {/* Global Slide-Over RFC-8785 JCS Receipt & Devnet Memo TX Drawer */}
      <ReceiptDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        draft={receiptDraft}
        forceReplay={forceReplay}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WalletProvider>
        <TerminalShell />
      </WalletProvider>
    </ErrorBoundary>
  );
}
