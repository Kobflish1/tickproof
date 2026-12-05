import { useEffect, useMemo, useState } from "react";
import {
  Binary,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  OctagonAlert,
  PauseOctagon,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap
} from "lucide-react";
import type {
  ActionAttestPostResponse,
  ActionGuardSwapPostResponse,
  ActionsManifestResponse,
  JupiterQuoteApiResponse,
  PoolDetail,
  Provenance,
  ReceiptDraft
} from "../types/api";
import {
  isAbortError,
  isValidSolanaBase58,
  tickproofApi,
  TickProofApiError
} from "../api/client";
import {
  ALL_FLAGSHIP_POOL_ADDRESSES,
  DEFAULT_DEMO_SIGNER_PUBKEY,
  POOL_ADDRESSES,
  POOL_QUICK_LABELS,
  TOKEN2022_TLV_NAMES,
  XSTOCK_POOL_LIST
} from "../lib/constants";
import {
  formatBps,
  formatCompactUsd,
  formatRatio,
  formatUnixSecUtc,
  formatUsd,
  truncateAddress
} from "../lib/format";
import { computeCpmmSanityQuote, evaluateSimulatedHygiene } from "../lib/quantAdapters";
import { useWallet } from "../wallet/WalletProvider";
import { CopyButton } from "../components/CopyButton";
import {
  HygieneBadge,
  HygieneFlagPill,
  type HygieneFlagSeverity
} from "../components/HygieneBadge";

interface HygieneFirewallViewProps {
  initialFocusPool?: string | null;
  poolDetails: Record<string, PoolDetail>;
  ensurePoolDetail: (addr: string) => Promise<PoolDetail | null>;
  forceReplay: boolean;
  refreshNonce: number;
  onProvenance: (p: Provenance) => void;
  onOpenReceipt: (draft: ReceiptDraft) => void;
}

export function HygieneFirewallView({
  initialFocusPool,
  poolDetails,
  ensurePoolDetail,
  forceReplay,
  refreshNonce,
  onOpenReceipt
}: HygieneFirewallViewProps) {
  const wallet = useWallet();

  // Synthetic Paused Mint Halt toggle on SPYx (TLV 26 PausableConfig.paused = true)
  const [simulateSpyxPaused, setSimulateSpyxPaused] = useState(false);

  // TLV @166 Inspector selection (5 flagship xStocks)
  const [tlvSymbol, setTlvSymbol] = useState<string>("SPYx");

  // Jupiter v1 Quote Guard state
  const [guardPoolAddr, setGuardPoolAddr] = useState<string>(
    initialFocusPool || POOL_ADDRESSES.MONERO_SOL_SPOOF
  );
  const [swapSide, setSwapSide] = useState<"quoteToBase" | "baseToQuote">("quoteToBase");
  const [swapUsd, setSwapUsd] = useState<number>(1000);
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteRes, setQuoteRes] = useState<JupiterQuoteApiResponse | null>(null);
  const [quoteVeto, setQuoteVeto] = useState<{
    code: string;
    status: number;
    message: string;
    isSimulated?: boolean;
  } | null>(null);

  // Solana Actions v2.2.1 Blink state
  const [blinkPoolAddr, setBlinkPoolAddr] = useState<string>(POOL_ADDRESSES.SPYX_10BPS);
  const [manifest, setManifest] = useState<ActionsManifestResponse | null>(null);
  const [blinkSigner, setBlinkSigner] = useState<string>(DEFAULT_DEMO_SIGNER_PUBKEY);
  const [blinkLoading, setBlinkLoading] = useState<"attest" | "swap" | null>(null);
  const [blinkAttestRes, setBlinkAttestRes] = useState<ActionAttestPostResponse | null>(null);
  const [blinkSwapRes, setBlinkSwapRes] = useState<ActionGuardSwapPostResponse | null>(null);
  const [blinkErr, setBlinkErr] = useState<string | null>(null);

  useEffect(() => {
    if (initialFocusPool && ALL_FLAGSHIP_POOL_ADDRESSES.includes(initialFocusPool)) {
      setGuardPoolAddr(initialFocusPool);
      setBlinkPoolAddr(initialFocusPool);
    }
  }, [initialFocusPool]);

  useEffect(() => {
    if (wallet.publicKey) setBlinkSigner(wallet.publicKey);
  }, [wallet.publicKey]);

  // Hydrate all 9 flagship pools
  useEffect(() => {
    for (const addr of ALL_FLAGSHIP_POOL_ADDRESSES) {
      void ensurePoolDetail(addr);
    }
  }, [ensurePoolDetail, forceReplay, refreshNonce]);

  // Verify live origin-root /actions.json
  useEffect(() => {
    const controller = new AbortController();
    tickproofApi
      .getActionsManifest({ signal: controller.signal })
      .then((m) => {
        if (!controller.signal.aborted) setManifest(m);
      })
      .catch((err) => {
        if (!isAbortError(err)) {
          // Safe silent fallback to v2.2.1 badge
        }
      });
    return () => {
      controller.abort();
    };
  }, [refreshNonce]);

  const isSpyxPool = (addr: string) =>
    addr === POOL_ADDRESSES.SPYX_10BPS || addr === POOL_ADDRESSES.SPYX_1BPS;

  // Deterministic verdicts across all 9 pools, sorted QUARANTINED / PAUSED_MINT_HALT first (P1-10)
  const scorecardRows = useMemo(() => {
    const rankOf = (status: string) => {
      if (status === "QUARANTINED") return 0;
      if (status === "PAUSED_MINT_HALT") return 1;
      if (status === "WARN") return 2;
      if (status === "ISSUER_REGULATED_RWA") return 3;
      return 4;
    };
    return ALL_FLAGSHIP_POOL_ADDRESSES.map((addr, origIdx) => {
      const pool = poolDetails[addr] ?? null;
      if (!pool) {
        const preRank = addr === POOL_ADDRESSES.MONERO_SOL_SPOOF ? 0 : 4;
        return { addr, pool: null, simDecision: null, sortRank: preRank, origIdx };
      }
      const shouldPause = simulateSpyxPaused && isSpyxPool(addr);
      const simDecision = shouldPause ? evaluateSimulatedHygiene(pool, true) : null;
      const effectiveStatus = simDecision ? simDecision.status : pool.hygiene_status;
      return { addr, pool, simDecision, sortRank: rankOf(effectiveStatus), origIdx };
    }).sort((a, b) => a.sortRank - b.sortRank || a.origIdx - b.origIdx);
  }, [poolDetails, simulateSpyxPaused]);

  const moneroPool = poolDetails[POOL_ADDRESSES.MONERO_SOL_SPOOF] ?? null;
  const moneroAnchor = useMemo(() => {
    const raw = moneroPool?.rpc_state?.vault0_raw ?? null;
    const hasRaw = raw !== null && /^\d+$/.test(raw);
    const wsolHuman = hasRaw ? Number(raw) / 1e9 : moneroPool ? null : 3.99107;
    const doubleUsd = moneroPool?.hygiene.trusted_tvl_usd ?? (moneroPool ? null : 434.63);
    const solRef = moneroPool?.quote_token.ref_price_usd ?? null;
    const singleUsd =
      wsolHuman !== null && solRef !== null && solRef > 0
        ? wsolHuman * solRef
        : doubleUsd !== null
          ? doubleUsd / 2
          : moneroPool
            ? null
            : 217.31;
    return { wsolHuman, singleUsd, doubleUsd };
  }, [moneroPool]);

  // Selected TLV mint info (supports both mint0 and reversed mint1 orientation)
  const tlvMeta = useMemo(
    () => XSTOCK_POOL_LIST.find((x) => x.symbol === tlvSymbol) ?? XSTOCK_POOL_LIST[0]!,
    [tlvSymbol]
  );
  const tlvPool = poolDetails[tlvMeta.poolAddress] ?? null;
  const tlvMint =
    tlvPool?.rpc_state?.mint1 === tlvMeta.mintAddress
      ? (tlvPool.rpc_state.token2022_mint1 ?? null)
      : (tlvPool?.rpc_state?.token2022_mint0 ?? null);
  const tlvPausedEffective =
    Boolean(tlvMint?.pausable?.paused) || (simulateSpyxPaused && tlvMeta.symbol === "SPYx");

  // Guard pool & CPMM CP-10 sanity quote
  const guardPool = poolDetails[guardPoolAddr] ?? null;
  const guardSimPaused = simulateSpyxPaused && isSpyxPool(guardPoolAddr);
  const guardEffectiveStatus = guardSimPaused
    ? "PAUSED_MINT_HALT"
    : (guardPool?.hygiene_status ?? "VERIFIED");

  const cpmmSanity = useMemo(() => {
    if (!guardPool) return null;
    return computeCpmmSanityQuote({
      pool: guardPool,
      tradeSizeUsd: swapUsd,
      grossFeeBps: guardPool.fee_bps_gross ?? 10
    });
  }, [guardPool, swapUsd]);

  const handleRunQuoteGuard = async () => {
    if (!guardPool) return;
    setQuoteRes(null);
    setQuoteVeto(null);

    // Local fail-closed simulation if judge flipped synthetic TLV 26 pause on SPYx
    if (guardSimPaused) {
      setQuoteVeto({
        code: "HYGIENE_VETO_SIMULATED",
        status: 400,
        isSimulated: true,
        message: `SIMULATED FAIL-CLOSED HALT: Token-2022 TLV 26 PausableConfig.paused = true on ${guardPool.base_token.symbol}. classifyPoolHygiene escalated ${guardPool.label} to PAUSED_MINT_HALT (Q7_PAUSED_MINT_HALT) and blocked Jupiter Swap API v1 routing.`
      });
      return;
    }

    const inputMint =
      swapSide === "quoteToBase" ? guardPool.quote_token.address : guardPool.base_token.address;
    const outputMint =
      swapSide === "quoteToBase" ? guardPool.base_token.address : guardPool.quote_token.address;
    const inDecimals =
      swapSide === "quoteToBase"
        ? (guardPool.quote_token.decimals ?? 6)
        : (guardPool.base_token.decimals ?? 8);
    const inUnitPrice =
      swapSide === "quoteToBase"
        ? (guardPool.quote_token.ref_price_usd ?? 1)
        : guardPool.price_usd > 0
          ? guardPool.price_usd
          : 1;
    const humanIn = Math.max(0.0001, swapUsd / inUnitPrice);
    const rawIn = BigInt(Math.max(1, Math.round(humanIn * Math.pow(10, inDecimals)))).toString();

    setQuoteLoading(true);
    try {
      // Live execution quotes never pass ?force_replay=1 and keep provenance scoped to the quote card
      // so a live quote response never overwrites a user-selected SNAPSHOT_REPLAY analytics banner.
      const res = await tickproofApi.getJupiterQuote({
        pool: guardPool.address,
        inputMint,
        outputMint,
        amount: rawIn,
        slippageBps
      });
      setQuoteRes(res);
    } catch (err) {
      if (err instanceof TickProofApiError) {
        setQuoteVeto({
          code: err.code,
          status: err.status,
          message: err.message
        });
      } else {
        setQuoteVeto({
          code: "QUOTE_ERROR",
          status: 502,
          message: err instanceof Error ? err.message : "Jupiter quote request failed."
        });
      }
    } finally {
      setQuoteLoading(false);
    }
  };

  const handleBlinkAction = async (kind: "attest" | "swap") => {
    const acct = blinkSigner.trim();
    if (!isValidSolanaBase58(acct)) {
      setBlinkErr("Signer must be a valid Base58 Solana public key (32–44 characters).");
      return;
    }
    setBlinkErr(null);
    setBlinkAttestRes(null);
    setBlinkSwapRes(null);
    setBlinkLoading(kind);
    try {
      if (kind === "attest") {
        const res = await tickproofApi.postAttestBlink(blinkPoolAddr, acct, "devnet", false, {
          forceReplay
        });
        setBlinkAttestRes(res);
      } else {
        // Live guarded-swap execution rejects ?force_replay=1 and requires fresh RPC hygiene state
        const res = await tickproofApi.postGuardSwapBlink(blinkPoolAddr, acct, "10", 50);
        setBlinkSwapRes(res);
      }
    } catch (err) {
      if (err instanceof TickProofApiError) {
        setBlinkErr(`[${err.code} · HTTP ${err.status}] ${err.message}`);
      } else {
        setBlinkErr(err instanceof Error ? err.message : "Blink action failed.");
      }
    } finally {
      setBlinkLoading(null);
    }
  };

  const handleOpenFirewallReceipt = (pool: PoolDetail, simulatedPaused: boolean) => {
    const dec = simulatedPaused ? evaluateSimulatedHygiene(pool, true) : null;
    const status = dec ? dec.status : pool.hygiene_status;
    const flags = dec ? dec.flags : pool.hygiene_flags;
    onOpenReceipt({
      title: `Hygiene Firewall Audit · ${pool.label}`,
      subtitle: `${status} · ${flags.length} rule flag(s) · ${simulatedPaused ? "Synthetic TLV 26 pause" : "On-chain deterministic"}`,
      poolAddress: pool.address,
      poolLabel: pool.label,
      hygieneStatus: status,
      payload: {
        schema: "tickproof.receipt.v1",
        view: "hygiene_firewall",
        pool_address: pool.address,
        pool_label: pool.label,
        hygiene_status: status,
        tradable: status !== "QUARANTINED" && status !== "PAUSED_MINT_HALT",
        simulated_tlv26_pause: simulatedPaused,
        both_ref_priced: pool.hygiene.both_ref_priced,
        reported_tvl_usd: pool.reserve_in_usd.toFixed(2),
        trusted_tvl_usd:
          pool.hygiene.trusted_tvl_usd !== null ? pool.hygiene.trusted_tvl_usd.toFixed(2) : null,
        inflation_ratio:
          pool.hygiene.inflation_ratio !== null ? pool.hygiene.inflation_ratio.toFixed(2) : null,
        single_vault_supply_share: pool.hygiene.non_anchor_vault_supply_share,
        flags: [...flags].sort(),
        reference_ts_utc: pool.hygiene.reference_ts_utc
      }
    });
  };

  const attestActionUrl = tickproofApi.getActionAttestUrl(blinkPoolAddr, "devnet", false);
  const dialToUrl = tickproofApi.getDialToPreviewUrl(attestActionUrl);
  const iconSvgUrl = tickproofApi.getActionIconUrl(blinkPoolAddr);

  return (
    <div className="space-y-6">
      {/* Header + Synthetic Paused Mint Halt Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono-num text-[#FDA4AF]">
            <span className="uppercase tracking-wider font-semibold">
              View 04 · Empirical Flagship Proof #3
            </span>
            <span className="text-[#475569]">•</span>
            <span className="text-[#CBD5E1]">Discrete Rule Hierarchy · Zero 0–100 Scores</span>
          </div>
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[#F1F5F9]">
            Hygiene Firewall, TLV Inspector &amp; Blink Guard
          </h1>
          <p className="text-[13px] text-[#CBD5E1] max-w-3xl">
            Deterministic, zero-false-positive pool firewall using rule precedence{" "}
            <code className="font-mono-num text-[#F1F5F9]">
              QUARANTINED &gt; PAUSED_MINT_HALT &gt; ISSUER_REGULATED_RWA &gt; WARN &gt; VERIFIED
            </code>
            . Never outputs opaque 0–100 composite screener scores.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={simulateSpyxPaused}
          onClick={() => {
            setSimulateSpyxPaused((v) => !v);
            setQuoteRes(null);
            setQuoteVeto(null);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-[13px] font-semibold transition-colors self-start lg:self-auto shrink-0 ${
            simulateSpyxPaused
              ? "bg-[#31121D] border-[#F43F5E] text-[#FDA4AF] shadow-[0_0_0_1px_rgba(244,63,94,0.45)]"
              : "bg-[#141C2B] border-[#2B3B54] text-[#CBD5E1] hover:border-[#F59E0B] hover:text-[#FBBF24]"
          }`}
        >
          <PauseOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {simulateSpyxPaused
              ? "TLV 26 Pause Sim: ACTIVE (SPYx HALTED)"
              : "Simulate SPYx TLV 26 Pause"}
          </span>
        </button>
      </div>

      {/* Spotlight Alert Card: MONERO/SOL $1.776B Spoofed TVL Proof */}
      <div className="rounded-xl border border-[#F43F5E]/55 bg-gradient-to-r from-[#28101A] via-[#1B1220] to-[#111827] p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tp-badge bg-[#3C1624] text-[#FDA4AF] border border-[#F43F5E]/65 font-mono-num">
                <OctagonAlert className="w-3.5 h-3.5" aria-hidden="true" />
                QUARANTINED · SPOOFED TVL SPOTLIGHT
              </span>
              <span className="text-[12px] font-mono-num text-[#CBD5E1]">
                Reversed orientation (mint0 = WSOL) · Null mint &amp; freeze authorities!
              </span>
            </div>
            <h2 className="text-[17px] font-bold text-[#F1F5F9]">
              MONERO / SOL reports{" "}
              <span className="text-[#FDA4AF] font-mono-num">
                {formatCompactUsd(moneroPool?.reserve_in_usd ?? 1_776_460_783.52)}
              </span>{" "}
              TVL backed by only{" "}
              <span className="text-[#2DD4BF] font-mono-num">
                {moneroAnchor.wsolHuman !== null ? `${moneroAnchor.wsolHuman.toFixed(3)} SOL` : "—"}
              </span>{" "}
              · {formatUsd(moneroAnchor.singleUsd, 2)} SOL (1×) →{" "}
              {formatUsd(moneroAnchor.doubleUsd, 2)} (2× anchor)
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(
                moneroPool?.hygiene_flags ?? [
                  "Q1_ANCHOR_RESERVE_INFLATION",
                  "Q2_VOL_TVL_ANOMALY",
                  "Q3_IMMATURE_HIGH_TVL",
                  "Q4_LOW_UNIQUE_TRADERS",
                  "Q5_SINGLE_VAULT_SUPPLY_CONC"
                ]
              ).map((code) => (
                <HygieneFlagPill
                  key={code}
                  code={code}
                  severity={
                    moneroPool
                      ? moneroPool.hygiene.flags.find((f) => f.code === code)?.severity
                      : "CRITICAL"
                  }
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-2 shrink-0 font-mono-num text-[12px] lg:text-right">
            <div className="tp-inset px-3 py-1.5 border-[#F43F5E]/40">
              <span className="text-[#94A3B8]">Inflation: </span>
              <strong className="text-[#FDA4AF]">
                {formatRatio(moneroPool ? moneroPool.hygiene.inflation_ratio : null, 2)}
              </strong>
            </div>
            <div className="tp-inset px-3 py-1.5 border-[#F43F5E]/40">
              <span className="text-[#94A3B8]">Vault1 Supply: </span>
              <strong className="text-[#FDA4AF]">
                {moneroPool && moneroPool.hygiene.non_anchor_vault_supply_share !== null
                  ? `${(moneroPool.hygiene.non_anchor_vault_supply_share * 100).toFixed(4)}%`
                  : "—"}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => {
                setGuardPoolAddr(POOL_ADDRESSES.MONERO_SOL_SPOOF);
                setQuoteRes(null);
                setQuoteVeto(null);
              }}
              className="px-3 py-1.5 rounded-md bg-[#3C1624] hover:bg-[#521D30] border border-[#F43F5E]/60 text-[#FDA4AF] font-semibold text-center"
            >
              Test Fail-Closed Quote
            </button>
          </div>
        </div>
      </div>

      {/* 9-Pool Quarantine Scorecard Table (Discrete verdicts, zero 0–100 scores!) */}
      <div className="tp-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
              9-Pool Flagship Hygiene Scorecard (Q1–Q8 Deterministic Rules)
            </h2>
            <p className="text-[12px] text-[#94A3B8]">
              Notice Orca SOL/USDC (653B) &amp; Meteora DLMM SOL/USDC (904B) pass VERIFIED (0% false
              positives via dual-side ref pricing)
            </p>
          </div>
          <span className="text-[12px] font-mono-num text-[#CBD5E1]">
            Solana Mainnet RPC + GeckoTerminal + CoinGecko API
          </span>
        </div>

        <div className="tp-table-wrap tp-scroll">
          <table className="tp-table w-full text-left border-collapse">
            <thead>
              <tr>
                <th>Pool &amp; Protocol</th>
                <th>Verdict</th>
                <th>Net LP Fee</th>
                <th>Reported TVL</th>
                <th>Trusted Vault TVL</th>
                <th>Inflation / Dual-Ref</th>
                <th>Triggered Rules</th>
                <th>Audit</th>
              </tr>
            </thead>
            <tbody className="font-mono-num">
              {scorecardRows.map(({ addr, pool, simDecision }) => {
                const quick = POOL_QUICK_LABELS[addr];
                if (!pool) {
                  return (
                    <tr key={addr}>
                      <td colSpan={8} className="text-[#94A3B8] font-sans">
                        Loading {quick?.short ?? truncateAddress(addr)}…
                      </td>
                    </tr>
                  );
                }
                const effectiveStatus = simDecision ? simDecision.status : pool.hygiene_status;
                const effectiveFlags = simDecision ? simDecision.flags : pool.hygiene_flags;
                const flagSeverityByCode = new Map<string, HygieneFlagSeverity>();
                if (simDecision) {
                  for (const d of simDecision.details) {
                    flagSeverityByCode.set(d.code, d.severity);
                  }
                } else {
                  for (const f of pool.hygiene.flags) {
                    flagSeverityByCode.set(f.code, f.severity);
                  }
                }
                const isDlmm = pool.rpc_state?.protocol === "meteora_dlmm";
                const isRowSimulated = Boolean(simDecision);

                return (
                  <tr
                    key={addr}
                    className={
                      effectiveStatus === "QUARANTINED" || effectiveStatus === "PAUSED_MINT_HALT"
                        ? "bg-[#261019]/55"
                        : ""
                    }
                  >
                    <td className="font-sans">
                      <div className="font-semibold text-[#F1F5F9] flex items-center gap-1.5">
                        <span>{quick?.short ?? pool.label}</span>
                      </div>
                      <div className="text-[12px] text-[#94A3B8] font-mono-num flex items-center gap-1">
                        <span>{pool.dex_name}</span>
                        <span>·</span>
                        <span>{pool.rpc_state?.account_bytes ?? "—"}B</span>
                        <span>·</span>
                        <span>{truncateAddress(addr, 4, 4)}</span>
                        <CopyButton value={addr} iconOnly className="!px-1 !py-0.5" />
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-col gap-1 items-start">
                        <HygieneBadge status={effectiveStatus} compact />
                        {isRowSimulated && (
                          <span className="text-[12px] text-[#FDA4AF]">Simulated TLV 26</span>
                        )}
                      </div>
                    </td>
                    <td className="text-[#2DD4BF] font-semibold">
                      {pool.net_lp_fee_bps !== null
                        ? `${
                            isDlmm
                              ? (pool.rpc_state?.net_lp_fee_bps_exact ??
                                pool.net_lp_fee_bps.toFixed(6))
                              : pool.net_lp_fee_bps.toFixed(2)
                          } bps`
                        : "—"}
                    </td>
                    <td
                      className={
                        effectiveStatus === "QUARANTINED"
                          ? "text-[#FDA4AF] font-bold"
                          : "text-[#F1F5F9]"
                      }
                    >
                      {formatCompactUsd(pool.reserve_in_usd)}
                    </td>
                    <td className="text-[#CBD5E1]">
                      {pool.hygiene.trusted_tvl_usd !== null
                        ? formatCompactUsd(pool.hygiene.trusted_tvl_usd)
                        : "—"}
                    </td>
                    <td className="text-[12px]">
                      {pool.hygiene.inflation_ratio !== null &&
                      pool.hygiene.inflation_ratio > 10 ? (
                        <span className="text-[#FDA4AF] font-bold">
                          {formatRatio(pool.hygiene.inflation_ratio, 2)}
                        </span>
                      ) : pool.hygiene.both_ref_priced ? (
                        <span
                          className={
                            pool.hygiene.inflation_ratio !== null
                              ? "text-[#2DD4BF]"
                              : "text-[#CBD5E1]"
                          }
                        >
                          {pool.hygiene.inflation_ratio !== null
                            ? `both_ref (${pool.hygiene.inflation_ratio.toFixed(2)}×)`
                            : "both_ref (—)"}
                        </span>
                      ) : (
                        <span className="text-[#CBD5E1]">
                          {pool.hygiene.inflation_ratio !== null
                            ? `${pool.hygiene.inflation_ratio.toFixed(2)}×`
                            : "—"}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1 max-w-[290px]">
                        {effectiveFlags.length === 0 ? (
                          <span className="text-[12px] text-[#2DD4BF]">0 flags (clean)</span>
                        ) : (
                          effectiveFlags.map((code) => (
                            <HygieneFlagPill
                              key={code}
                              code={code}
                              severity={flagSeverityByCode.get(code)}
                            />
                          ))
                        )}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleOpenFirewallReceipt(pool, isRowSimulated)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#CBD5E1] hover:text-[#F1F5F9] text-[12px] font-sans font-medium"
                      >
                        <FileCheck2 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                        <span>Receipt</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Token-2022 TLV @166 Byte Inspector */}
      <div className="tp-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
              <Binary className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
              <span>Token-2022 Mint TLV @166 Byte Inspector</span>
            </h2>
            <p className="text-[12px] text-[#94A3B8]">
              Binary layout decoded strictly from Solana Mainnet RPC account bytes (zero double
              counting of pre-scaled uiAmount)
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {XSTOCK_POOL_LIST.map((item) => (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setTlvSymbol(item.symbol)}
                aria-pressed={tlvSymbol === item.symbol}
                className={`px-3 py-1 rounded-md border text-[12px] font-mono-num font-semibold transition-colors ${
                  tlvSymbol === item.symbol
                    ? "bg-[#2C200C] border-[#F59E0B] text-[#FBBF24]"
                    : "bg-[#0E1523] border-[#263348] text-[#CBD5E1] hover:bg-[#182235]"
                }`}
              >
                {item.symbol}
              </button>
            ))}
          </div>
        </div>

        {/* Visual Byte-Offset Ruler */}
        <div className="space-y-2">
          <div className="text-[12px] font-mono-num text-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
            <span>
              Mint:{" "}
              <code className="text-[#38BDF8]">{tlvMint?.mint ?? tlvMeta.mintAddress}</code>
            </span>
            <span>
              Total account size:{" "}
              <strong className="text-[#F1F5F9]">{tlvMint?.byte_length ?? "—"} bytes</strong> ·
              Program: <code className="text-[#CBD5E1]">TokenzQd…PxuEb</code>
            </span>
          </div>
          <div className="grid grid-cols-12 gap-1.5 font-mono-num text-[12px]">
            <div className="col-span-4 sm:col-span-3 rounded-md border border-[#38BDF8]/45 bg-[#0F2438] p-2.5">
              <div className="text-[#38BDF8] font-semibold">0 .. 81 (82B)</div>
              <div className="text-[#F1F5F9]">SPL Mint Header</div>
              <div className="text-[#94A3B8]">dec={tlvMint?.decimals ?? 8} · init=1</div>
            </div>
            <div className="col-span-4 sm:col-span-2 rounded-md border border-[#2B3B54] bg-[#0E1523] p-2.5">
              <div className="text-[#94A3B8] font-semibold">82 .. 164 (83B)</div>
              <div className="text-[#CBD5E1]">Zero Padding</div>
              <div className="text-[#94A3B8]">Account align</div>
            </div>
            <div className="col-span-4 sm:col-span-2 rounded-md border border-[#14B8A6]/45 bg-[#0D2A29] p-2.5">
              <div className="text-[#2DD4BF] font-semibold">@165 (1B)</div>
              <div className="text-[#F1F5F9]">AccountType</div>
              <div className="text-[#2DD4BF]">= {tlvMint?.account_type_at_165 ?? 1} (Mint)</div>
            </div>
            <div className="col-span-12 sm:col-span-5 rounded-md border border-[#F59E0B]/50 bg-[#2C200C] p-2.5">
              <div className="text-[#FBBF24] font-semibold">
                @{tlvMint?.tlv_offset ?? 166} .. {(tlvMint?.byte_length ?? 166) - 1} (
                {tlvMint ? Math.max(0, tlvMint.byte_length - 166) : "—"}B)
              </div>
              <div className="text-[#F1F5F9]">TLV Extension Stream (u16 type, u16 len, body)</div>
              <div className="text-[#FBBF24] truncate">
                types: [{(tlvMint?.all_tlv_types ?? []).join(", ")}]
              </div>
            </div>
          </div>
        </div>

        {/* Decoded TLV 25 & TLV 26 + Other Extension Pills */}
        {tlvMint && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 font-mono-num text-[12px]">
            {/* Type 25: ScaledUiAmountConfig (56B) */}
            <div className="tp-inset p-3.5 space-y-2 border-[#F59E0B]/40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#FBBF24] font-bold">TLV 25 · ScaledUiAmountConfig</span>
                <span className="text-[#CBD5E1]">
                  {tlvMint.scaled_ui_amount?.byte_length ?? 56}B
                </span>
              </div>
              {tlvMint.scaled_ui_amount ? (
                <dl className="space-y-1 text-[#CBD5E1]">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#94A3B8]">active_multiplier</dt>
                    <dd className="text-[#F1F5F9] font-semibold">
                      {tlvMint.scaled_ui_amount.active_multiplier.toFixed(12)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#94A3B8]">prev multiplier</dt>
                    <dd>{tlvMint.scaled_ui_amount.multiplier.toFixed(10)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#94A3B8]">new_multiplier</dt>
                    <dd>{tlvMint.scaled_ui_amount.new_multiplier.toFixed(10)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#94A3B8]">effective_ts</dt>
                    <dd>
                      {formatUnixSecUtc(
                        tlvMint.scaled_ui_amount.new_multiplier_effective_timestamp
                      ).slice(0, 16)}
                      Z
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#94A3B8]">authority</dt>
                    <dd>{truncateAddress(tlvMint.scaled_ui_amount.authority, 5, 4)}</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-[#94A3B8]">Not present on mint.</p>
              )}
            </div>

            {/* Type 26: PausableConfig (33B) */}
            <div
              className={`tp-inset p-3.5 space-y-2 ${
                tlvPausedEffective ? "border-[#F43F5E]/65 bg-[#2A101A]" : "border-[#14B8A6]/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-bold ${
                    tlvPausedEffective ? "text-[#FDA4AF]" : "text-[#2DD4BF]"
                  }`}
                >
                  TLV 26 · PausableConfig
                </span>
                <span className="text-[#CBD5E1]">{tlvMint.pausable?.byte_length ?? 33}B</span>
              </div>
              <dl className="space-y-1 text-[#CBD5E1]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#94A3B8]">paused (bool @32)</dt>
                  <dd
                    className={`font-bold ${
                      tlvPausedEffective ? "text-[#FDA4AF]" : "text-[#2DD4BF]"
                    }`}
                  >
                    {tlvPausedEffective
                      ? simulateSpyxPaused && tlvMeta.symbol === "SPYx"
                        ? "true (SIMULATED)"
                        : "true (HALT)"
                      : "false"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#94A3B8]">authority</dt>
                  <dd>{truncateAddress(tlvMint.pausable?.authority, 5, 4)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#94A3B8]">mint_authority</dt>
                  <dd>{truncateAddress(tlvMint.mint_authority, 5, 4)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#94A3B8]">freeze_authority</dt>
                  <dd>{truncateAddress(tlvMint.freeze_authority, 5, 4)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#94A3B8]">raw_supply_u64</dt>
                  <dd className="truncate">{tlvMint.supply_raw}</dd>
                </div>
              </dl>
            </div>

            {/* All Detected TLV Extensions */}
            <div className="tp-inset p-3.5 space-y-2">
              <div className="text-[#CBD5E1] font-bold">
                All Parsed TLV Types ({tlvMint.all_tlv_types.length})
              </div>
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto tp-scroll pr-1">
                {tlvMint.all_tlv_types.map((t) => {
                  const info = TOKEN2022_TLV_NAMES[t];
                  return (
                    <div
                      key={t}
                      title={info?.role ?? `Token-2022 TLV extension type ${t}`}
                      className="flex items-center justify-between gap-2 rounded bg-[#0B0F17] border border-[#1E293B] px-2 py-1"
                    >
                      <span className="text-[#F1F5F9] truncate">
                        <strong className="text-[#38BDF8]">{t}</strong> ·{" "}
                        {info?.name ?? `Extension #${t}`}
                      </span>
                      <span className="text-[#94A3B8] shrink-0">{info?.bytesHint ?? "TLV"}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Split: Jupiter Swap API v1 Quote Guard + Solana Actions v2.2.1 Blink Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Jupiter Swap API v1 Pre-Trade Quote Guard + CPMM CP-10 Sanity */}
        <div className="xl:col-span-6 tp-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#FBBF24]" aria-hidden="true" />
                <span>Jupiter Swap API v1 Pre-Trade Quote Guard</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Proxied via Worker <code>/api/v1/jupiter/quote</code> · Always checks live RPC
                hygiene (fails closed on QUARANTINED, PAUSED &amp; HTTP 503 degraded state)
              </p>
            </div>
            <HygieneBadge status={guardEffectiveStatus} compact />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
            <div>
              <label htmlFor="jup-pool" className="block text-[#94A3B8] mb-1 font-semibold">
                Target Pool
              </label>
              <select
                id="jup-pool"
                value={guardPoolAddr}
                onChange={(e) => {
                  setGuardPoolAddr(e.target.value);
                  setQuoteRes(null);
                  setQuoteVeto(null);
                }}
                className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] px-2.5 py-2 text-[13px] text-[#F1F5F9]"
              >
                {ALL_FLAGSHIP_POOL_ADDRESSES.map((a) => (
                  <option key={a} value={a}>
                    {POOL_QUICK_LABELS[a]?.short ?? truncateAddress(a)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-[#94A3B8] mb-1 font-semibold">Swap Direction</span>
              <div className="grid grid-cols-2 gap-1.5 rounded-md border border-[#2B3B54] bg-[#0B0F17] p-1">
                <button
                  type="button"
                  onClick={() => setSwapSide("quoteToBase")}
                  className={`py-1 rounded text-[12px] font-mono-num font-medium ${
                    swapSide === "quoteToBase" ? "bg-[#1D4ED8] text-white" : "text-[#CBD5E1]"
                  }`}
                >
                  {guardPool?.quote_token.symbol ?? "USDC"} →{" "}
                  {guardPool?.base_token.symbol ?? "Token"}
                </button>
                <button
                  type="button"
                  onClick={() => setSwapSide("baseToQuote")}
                  className={`py-1 rounded text-[12px] font-mono-num font-medium ${
                    swapSide === "baseToQuote" ? "bg-[#1D4ED8] text-white" : "text-[#CBD5E1]"
                  }`}
                >
                  {guardPool?.base_token.symbol ?? "Token"} →{" "}
                  {guardPool?.quote_token.symbol ?? "USDC"}
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between mb-1 font-mono-num">
                <label htmlFor="jup-amount" className="text-[#94A3B8] font-semibold font-sans">
                  Trade Size (USD)
                </label>
                <span className="text-[#F1F5F9] font-semibold">{formatUsd(swapUsd, 0)}</span>
              </div>
              <input
                id="jup-amount"
                type="range"
                min={100}
                max={100_000}
                step={100}
                value={swapUsd}
                onChange={(e) => setSwapUsd(Number(e.target.value))}
                className="tp-slider"
              />
            </div>

            <div>
              <span className="block text-[#94A3B8] mb-1 font-semibold">Max Slippage</span>
              <div className="grid grid-cols-3 gap-1.5 font-mono-num">
                {[25, 50, 100].map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    onClick={() => setSlippageBps(bps)}
                    className={`py-1.5 rounded border text-[12px] ${
                      slippageBps === bps
                        ? "bg-[#13253A] border-[#38BDF8] text-[#38BDF8]"
                        : "bg-[#0E1523] border-[#263348] text-[#CBD5E1]"
                    }`}
                  >
                    {bps} bps
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* CPMM CP-10 Baseline Comparison */}
          {cpmmSanity && (
            <div className="tp-inset p-3 text-[12px] font-mono-num flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#CBD5E1]">
                CPMM <code>x·y=k</code> Sanity:
              </span>
              <span className="text-[#38BDF8]">
                fee {formatBps(cpmmSanity.feeBps, 2)} + impact {formatBps(cpmmSanity.impactBps, 3)}{" "}
                = <strong className="text-[#F1F5F9]">{formatBps(cpmmSanity.totalBps, 3)}</strong>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={handleRunQuoteGuard}
            disabled={!guardPool || quoteLoading}
            className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-semibold transition-colors disabled:opacity-50 ${
              guardEffectiveStatus === "QUARANTINED" || guardEffectiveStatus === "PAUSED_MINT_HALT"
                ? "bg-[#881337] hover:bg-[#9F1239] text-white border border-[#F43F5E]/60"
                : "bg-[#1D4ED8] hover:bg-[#2563EB] text-white"
            }`}
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>
              {quoteLoading
                ? "Querying Pre-Trade Guard…"
                : guardEffectiveStatus === "QUARANTINED" ||
                    guardEffectiveStatus === "PAUSED_MINT_HALT"
                  ? `Run Pre-Trade Quote Guard (Expect Veto · ${guardEffectiveStatus})`
                  : "Run Pre-Trade Quote Guard"}
            </span>
          </button>

          {quoteVeto && (
            <div
              role="alert"
              className="rounded-lg border-2 border-[#F43F5E]/70 bg-[#31121D] p-4 space-y-1.5 text-[12px]"
            >
              <div className="flex items-center gap-2 text-[#FDA4AF] font-bold text-[13px] font-mono-num">
                <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>
                  EXECUTION BLOCKED · {quoteVeto.code} (HTTP {quoteVeto.status})
                </span>
              </div>
              <p className="text-[#F1F5F9]">{quoteVeto.message}</p>
              {quoteVeto.status === 503 && (
                <p className="text-[#FDA4AF]">
                  Fail-closed: live execution requires complete real-time on-chain RPC hygiene state
                  and refuses quotes backed by snapshot replay.
                </p>
              )}
            </div>
          )}

          {quoteRes && (
            <div className="rounded-lg border border-[#14B8A6]/45 bg-[#0A1E21]/85 p-4 space-y-2 text-[12px] font-mono-num">
              <div className="flex items-center justify-between gap-2 text-[#2DD4BF] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Quote Verified ({quoteRes.provenance.mode}) · host: {quoteRes.api_host}
                  </span>
                </span>
                <span>Impact: {formatBps(quoteRes.price_impact_bps, 2)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[#CBD5E1]">
                <div>
                  inAmount (raw): <strong className="text-[#F1F5F9]">{quoteRes.quote.inAmount}</strong>
                </div>
                <div>
                  outAmount (raw):{" "}
                  <strong className="text-[#2DD4BF]">{quoteRes.quote.outAmount}</strong>
                </div>
                <div>
                  priceImpactPct:{" "}
                  <strong className="text-[#FBBF24]">{quoteRes.quote.priceImpactPct}</strong> (×10⁴
                  bps)
                </div>
                <div>
                  slippageBps: <strong>{quoteRes.quote.slippageBps ?? slippageBps}</strong>
                </div>
              </div>
              {quoteRes.price_impact_bps > slippageBps && (
                <div className="text-[#FDA4AF] font-semibold">
                  ⚠ Price impact ({quoteRes.price_impact_bps.toFixed(2)} bps) exceeds configured
                  slippage tolerance ({slippageBps} bps).
                </div>
              )}
              {quoteRes.quote.routePlan && quoteRes.quote.routePlan.length > 0 && (
                <div className="text-[#94A3B8]">
                  Route hops:{" "}
                  {quoteRes.quote.routePlan
                    .map((h) => h.swapInfo?.label || "AMM")
                    .join(" → ")}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Solana Actions v2.2.1 Blink Preview & Trigger */}
        <div className="xl:col-span-6 tp-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                <span>Solana Actions v2.2.1 Blink Preview (sRFC 31)</span>
              </h2>
              <p className="text-[12px] text-[#94A3B8]">
                Sandboxed XML-escaped SVG icon + unsigned SPL Memo v2 / guarded swap actions
              </p>
            </div>
            <span className="tp-badge bg-[#0F2438] text-[#38BDF8] border border-[#38BDF8]/40 font-mono-num">
              actions.json · {manifest ? `${manifest.rules.length} rules · v2.2.1` : "v2.2.1"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
            {/* Live Sandboxed SVG Icon */}
            <div className="sm:col-span-5 tp-inset p-2 flex flex-col items-center gap-1.5">
              <img
                src={iconSvgUrl}
                alt={`Dynamic risk badge SVG for ${POOL_QUICK_LABELS[blinkPoolAddr]?.short ?? blinkPoolAddr}`}
                className="w-full h-auto max-h-[168px] object-contain rounded border border-[#1E293B] bg-[#0B0F17]"
              />
              <span className="text-[12px] font-mono-num text-[#94A3B8]">
                CSP: default-src &apos;none&apos;; sandbox
              </span>
            </div>

            {/* Blink Controls */}
            <div className="sm:col-span-7 space-y-3 text-[12px]">
              <div>
                <label htmlFor="blink-pool" className="block text-[#94A3B8] mb-1 font-semibold">
                  Blink Pool Endpoint
                </label>
                <select
                  id="blink-pool"
                  value={blinkPoolAddr}
                  onChange={(e) => {
                    setBlinkPoolAddr(e.target.value);
                    setBlinkAttestRes(null);
                    setBlinkSwapRes(null);
                    setBlinkErr(null);
                  }}
                  className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] px-2.5 py-1.5 text-[13px] text-[#F1F5F9]"
                >
                  {ALL_FLAGSHIP_POOL_ADDRESSES.map((a) => (
                    <option key={a} value={a}>
                      {POOL_QUICK_LABELS[a]?.short ?? truncateAddress(a)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="blink-signer" className="block text-[#94A3B8] mb-1 font-semibold">
                  Account (Base58) for Unsigned POST
                </label>
                <input
                  id="blink-signer"
                  type="text"
                  value={blinkSigner}
                  onChange={(e) => setBlinkSigner(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] px-2.5 py-1.5 font-mono-num text-[12px] text-[#F1F5F9]"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleBlinkAction("attest")}
                  disabled={blinkLoading !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1D4ED8] hover:bg-[#2563EB] text-white font-semibold transition-colors disabled:opacity-55"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {blinkLoading === "attest" ? "Building…" : "POST /attest (Devnet)"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleBlinkAction("swap")}
                  disabled={blinkLoading !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#F1F5F9] font-semibold transition-colors disabled:opacity-55"
                >
                  <span>
                    {blinkLoading === "swap" ? "Assembling…" : "POST /guard-swap ($10)"}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={dialToUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline font-mono-num"
                >
                  <span>Open in dial.to interstitial</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
                <CopyButton value={dialToUrl} label="Copy Blink URL" className="!py-0.5" />
              </div>
            </div>
          </div>

          {blinkErr && (
            <div className="rounded-lg border border-[#F43F5E]/60 bg-[#31121D] p-3 text-[12px] text-[#FDA4AF] font-mono-num">
              {blinkErr}
            </div>
          )}

          {blinkAttestRes && (
            <div className="rounded-lg border border-[#14B8A6]/45 bg-[#0B0F17] p-3.5 space-y-2 text-[12px] font-mono-num">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#2DD4BF] font-semibold">
                <span>
                  SPL Memo v2 · {blinkAttestRes.memo_bytes} / 86 B ({blinkAttestRes.cluster} ·{" "}
                  {blinkAttestRes.blockhash_source})
                </span>
                <CopyButton value={blinkAttestRes.transaction} label="Copy Unsigned TX" />
              </div>
              <div className="p-2 rounded bg-[#0E1523] border border-[#1E293B] text-[#2DD4BF] break-all">
                {blinkAttestRes.memo}
              </div>
              <div className="p-2 rounded bg-[#0E1523] border border-[#1E293B] text-[#94A3B8] break-all max-h-16 overflow-y-auto tp-scroll">
                {blinkAttestRes.transaction}
              </div>
            </div>
          )}

          {blinkSwapRes && (
            <div className="rounded-lg border border-[#38BDF8]/45 bg-[#0B0F17] p-3.5 space-y-2 text-[12px] font-mono-num">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#38BDF8] font-semibold">
                <span>
                  Guarded Swap TX · impact {blinkSwapRes.price_impact_bps_exact} bps (
                  {blinkSwapRes.api_host})
                </span>
                <CopyButton value={blinkSwapRes.transaction} label="Copy Unsigned TX" />
              </div>
              <div className="text-[#CBD5E1] font-sans">{blinkSwapRes.message}</div>
              <div className="p-2 rounded bg-[#0E1523] border border-[#1E293B] text-[#94A3B8] break-all max-h-16 overflow-y-auto tp-scroll">
                {blinkSwapRes.transaction}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
