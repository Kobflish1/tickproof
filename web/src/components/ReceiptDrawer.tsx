import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  Send,
  ShieldAlert,
  Sparkles,
  X
} from "lucide-react";
import type { ActionAttestPostResponse, ReceiptDraft } from "../types/api";
import { buildCanonicalReceipt } from "../lib/quantAdapters";
import { DEFAULT_DEMO_SIGNER_PUBKEY } from "../lib/constants";
import { isValidSolanaBase58, tickproofApi, TickProofApiError } from "../api/client";
import { useWallet } from "../wallet/WalletProvider";
import { CopyButton } from "./CopyButton";
import { HygieneBadge } from "./HygieneBadge";

export type MemoMatchKind = "exact_match" | "memo_mismatch" | "pool_state_only" | "hash_mismatch";

export function evaluateReceiptMemoMatch(
  txResult: Pick<
    ActionAttestPostResponse,
    "receipt_sha256" | "memo" | "memo_bytes" | "attestation_scope"
  >,
  computed: { sha256Hex: string; memo: string; memoByteLength: number }
): MemoMatchKind {
  const hashMatches =
    txResult.receipt_sha256.toLowerCase() === computed.sha256Hex.toLowerCase();
  const memoExactMatches =
    txResult.memo === computed.memo && txResult.memo_bytes === computed.memoByteLength;
  if (hashMatches && memoExactMatches) return "exact_match";
  if (hashMatches) return "memo_mismatch";
  if (txResult.attestation_scope === "pool_state") return "pool_state_only";
  return "hash_mismatch";
}

interface ReceiptDrawerProps {
  open: boolean;
  onClose: () => void;
  draft: ReceiptDraft | null;
  forceReplay: boolean;
}

export function ReceiptDrawer({ open, onClose, draft, forceReplay }: ReceiptDrawerProps) {
  const wallet = useWallet();
  const [computed, setComputed] = useState<{
    canonicalJson: string;
    sha256Hex: string;
    memo: string;
    memoByteLength: number;
    programId: string;
    poolPrefix: string;
  } | null>(null);
  const [computeErr, setComputeErr] = useState<string | null>(null);

  const [signerInput, setSignerInput] = useState<string>(DEFAULT_DEMO_SIGNER_PUBKEY);
  const [attestQuarantine, setAttestQuarantine] = useState(false);
  const [buildingTx, setBuildingTx] = useState(false);
  const [txResult, setTxResult] = useState<ActionAttestPostResponse | null>(null);
  const [txErr, setTxErr] = useState<string | null>(null);

  const [sendingTx, setSendingTx] = useState(false);
  const [sentSig, setSentSig] = useState<{ signature: string; explorerUrl: string } | null>(null);
  const [sendErr, setSendErr] = useState<string | null>(null);

  useEffect(() => {
    if (wallet.publicKey) {
      setSignerInput(wallet.publicKey);
    }
  }, [wallet.publicKey]);

  useEffect(() => {
    setComputed(null);
    setComputeErr(null);
    setTxResult(null);
    setTxErr(null);
    setSentSig(null);
    setSendErr(null);
    setAttestQuarantine(false);

    if (!draft) {
      return;
    }
    let cancelled = false;

    buildCanonicalReceipt(draft.payload, draft.poolAddress)
      .then((res) => {
        if (!cancelled) setComputed(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setComputed(null);
          setComputeErr(err instanceof Error ? err.message : "Failed to canonicalize receipt.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [draft]);

  useEffect(() => {
    setTxResult(null);
    setTxErr(null);
    setSentSig(null);
    setSendErr(null);
  }, [forceReplay]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isQuarantinedOrHalted =
    draft?.hygieneStatus === "QUARANTINED" || draft?.hygieneStatus === "PAUSED_MINT_HALT";

  const handleDownload = () => {
    if (!computed || !draft) return;
    const blob = new Blob([computed.canonicalJson], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tickproof-receipt-${draft.poolAddress.slice(0, 8)}-${computed.sha256Hex.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleBuildBlinkTx = async () => {
    if (!draft || !computed) return;
    const acct = signerInput.trim();
    if (!isValidSolanaBase58(acct)) {
      setTxErr("Enter a valid Base58 Solana public key (32–44 characters).");
      return;
    }
    setBuildingTx(true);
    setTxErr(null);
    setTxResult(null);
    setSentSig(null);
    setSendErr(null);
    try {
      const res = await tickproofApi.postAttestBlink(
        draft.poolAddress,
        acct,
        "devnet",
        attestQuarantine,
        { forceReplay },
        computed?.sha256Hex
      );
      setTxResult(res);
    } catch (err) {
      if (err instanceof TickProofApiError) {
        setTxErr(`[${err.code} · HTTP ${err.status}] ${err.message}`);
      } else {
        setTxErr(err instanceof Error ? err.message : "Failed to assemble unsigned Blink memo TX.");
      }
    } finally {
      setBuildingTx(false);
    }
  };

  const handleSignAndSendDevnet = async () => {
    if (!txResult) return;
    setSendingTx(true);
    setSendErr(null);
    setSentSig(null);
    try {
      const res = await wallet.signAndSendDevnetBase64Tx(txResult.transaction);
      setSentSig(res);
    } catch (err) {
      setSendErr(err instanceof Error ? err.message : "Devnet transaction signing failed.");
    } finally {
      setSendingTx(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#020617]/75 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over panel */}
      <aside className="relative z-10 w-full max-w-[540px] h-full bg-[#0E1523] border-l border-[#2B3B54] shadow-[var(--tp-shadow-drawer)] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E293B] bg-[#0D1320] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[#38BDF8] text-[12px] font-mono-num font-semibold uppercase tracking-wider mb-1">
              <FileCode2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>RFC-8785 JCS Risk Receipt</span>
            </div>
            <h2
              id="receipt-drawer-title"
              className="text-[17px] font-semibold text-[#F1F5F9] truncate"
            >
              {draft?.title ?? "Deterministic Receipt Drawer"}
            </h2>
            {draft && (
              <p className="text-[12px] text-[#CBD5E1] mt-0.5 truncate">{draft.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt drawer"
            className="p-2 rounded-lg border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#CBD5E1] hover:text-[#F1F5F9] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto tp-scroll px-5 py-3.5 space-y-3.5">
          {!draft ? (
            <div className="tp-inset p-5 text-[13px] text-[#CBD5E1]">
              Trigger <strong className="text-[#F1F5F9]">Generate Risk Receipt</strong> from any view
              to inspect its canonical RFC-8785 JCS JSON, lowercase 64-hex SHA-256 digest, and exact
              86-byte SPL Memo v2 payload.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 tp-inset px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[12px] text-[#94A3B8]">Pool</div>
                  <div className="text-[13px] font-semibold text-[#F1F5F9] truncate">
                    {draft.poolLabel}
                  </div>
                  <code className="text-[12px] font-mono-num text-[#CBD5E1] break-all">
                    {draft.poolAddress}
                  </code>
                </div>
                <HygieneBadge status={draft.hygieneStatus} compact />
              </div>

              {computeErr && (
                <div className="rounded-lg border border-[#F43F5E]/50 bg-[#31121D] p-3 text-[12px] text-[#FDA4AF]">
                  {computeErr}
                </div>
              )}

              {!computed && !computeErr && (
                <div className="tp-inset p-3 text-[12px] text-[#94A3B8] font-mono-num">
                  Canonicalizing RFC-8785 JCS receipt…
                </div>
              )}

              {computed && (
                <>
                  {/* SHA-256 Digest */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        WebCrypto SHA-256 (64-hex lowercase)
                      </span>
                      <CopyButton value={computed.sha256Hex} label="Copy SHA-256" />
                    </div>
                    <div className="tp-inset p-3 font-mono-num text-[12px] text-[#38BDF8] break-all">
                      {computed.sha256Hex}
                    </div>
                  </div>

                  {/* Exact 86B SPL Memo v2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        SPL Memo v2 Payload
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`tp-badge font-mono-num ${
                            computed.memoByteLength === 86
                              ? "bg-[#0D2A29] text-[#2DD4BF] border border-[#14B8A6]/45"
                              : "bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50"
                          }`}
                        >
                          {computed.memoByteLength} / 86 B
                        </span>
                        <CopyButton value={computed.memo} label="Copy 86B Memo" />
                      </div>
                    </div>
                    <div className="tp-inset p-3 font-mono-num text-[12px] text-[#2DD4BF] break-all">
                      {computed.memo}
                    </div>
                    <p className="text-[12px] text-[#94A3B8] font-mono-num">
                      Program: {computed.programId} · Measured dynamically via TextEncoder
                    </p>
                  </div>

                  {/* Canonical JCS JSON */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                        Canonical JCS JSON (Sorted Keys)
                      </span>
                      <div className="flex items-center gap-2">
                        <CopyButton value={computed.canonicalJson} label="Copy JSON" />
                        <button
                          type="button"
                          onClick={handleDownload}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#2B3B54] bg-[#141C2B] hover:bg-[#1D293E] text-[#CBD5E1] hover:text-[#F1F5F9] text-[12px] font-medium px-2 py-1 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                          <span>.json</span>
                        </button>
                      </div>
                    </div>
                    <pre className="tp-inset p-2.5 font-mono-num text-[12px] text-[#CBD5E1] max-h-[140px] overflow-auto tp-scroll whitespace-pre-wrap break-all">
                      {JSON.stringify(JSON.parse(computed.canonicalJson), null, 2)}
                    </pre>
                  </div>

                  {/* Unsigned Solana Actions v2.2.1 Blink Memo TX Builder */}
                  <div className="tp-card p-4 space-y-3 border-[#38BDF8]/30">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[#F1F5F9] font-semibold text-[14px]">
                        <Sparkles className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                        <span>Unsigned Blink Memo TX</span>
                      </div>
                      <span className="tp-badge bg-[#0F2438] text-[#38BDF8] border border-[#38BDF8]/40 font-mono-num">
                        solana:devnet
                      </span>
                    </div>

                    <div className="rounded-md border border-[#14B8A6]/35 bg-[#0D2A29]/60 px-3 py-2 text-[12px] text-[#CBD5E1]">
                      Zero-cost <strong className="text-[#2DD4BF]">Devnet SPL Memo v2</strong>{" "}
                      attestation. Never prompts Mainnet fund transfers; returns a 100% unsigned
                      legacy transaction from{" "}
                      <code className="font-mono-num text-[#F1F5F9]">
                        POST /api/actions/attest/:pool
                      </code>
                      .
                    </div>

                    <div>
                      <label
                        htmlFor="receipt-signer-pubkey"
                        className="block text-[12px] font-medium text-[#CBD5E1] mb-1"
                      >
                        Fee-Payer / Signer Pubkey (Base58)
                      </label>
                      <input
                        id="receipt-signer-pubkey"
                        type="text"
                        value={signerInput}
                        onChange={(e) => {
                          setSignerInput(e.target.value);
                          setTxResult(null);
                          setTxErr(null);
                          setSentSig(null);
                          setSendErr(null);
                        }}
                        spellCheck={false}
                        className="w-full rounded-md border border-[#2B3B54] bg-[#0B0F17] px-3 py-2 font-mono-num text-[12px] text-[#F1F5F9] focus:border-[#38BDF8]"
                      />
                    </div>

                    {isQuarantinedOrHalted && (
                      <label className="flex items-start gap-2 rounded-md border border-[#F43F5E]/40 bg-[#31121D]/60 p-2.5 text-[12px] text-[#FDA4AF]">
                        <input
                          type="checkbox"
                          checked={attestQuarantine}
                          onChange={(e) => {
                            setAttestQuarantine(e.target.checked);
                            setTxResult(null);
                            setTxErr(null);
                            setSentSig(null);
                            setSendErr(null);
                          }}
                          className="mt-0.5 accent-[#F43F5E]"
                        />
                        <span>
                          Explicit audit override (<code>?attest_quarantine=1</code>): by default
                          quarantined pools fail closed with HTTP 400. Check to record an on-chain
                          quarantine audit memo.
                        </span>
                      </label>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleBuildBlinkTx}
                        disabled={buildingTx || !computed}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#2563EB] text-white text-[13px] font-medium transition-colors disabled:opacity-60"
                      >
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {buildingTx ? "Building TX…" : "Build Unsigned Blink Memo TX"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSignAndSendDevnet}
                        disabled={!wallet.connected || !txResult || sendingTx}
                        title={
                          !wallet.connected
                            ? "Connect a browser wallet (Phantom / Solflare) to sign on Devnet"
                            : !txResult
                              ? "Build the unsigned Blink Memo TX first"
                              : "Sign & send zero-cost SPL Memo v2 on Solana Devnet"
                        }
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#14B8A6]/50 bg-[#0D2A29] hover:bg-[#133A38] text-[#2DD4BF] text-[13px] font-medium transition-colors disabled:opacity-45"
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>{sendingTx ? "Signing…" : "Sign & Send on Devnet"}</span>
                      </button>
                    </div>

                    {!wallet.connected && (
                      <p className="text-[12px] text-[#94A3B8]">
                        No wallet connected — you can still inspect &amp; copy the wire-valid
                        unsigned base64 transaction below.
                      </p>
                    )}

                    {txErr && (
                      <div className="rounded-md border border-[#F43F5E]/55 bg-[#31121D] p-3 text-[12px] text-[#FDA4AF] flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{txErr}</span>
                      </div>
                    )}

                    {txResult && (() => {
                      const matchKind = evaluateReceiptMemoMatch(txResult, computed);
                      const isMismatch =
                        matchKind === "memo_mismatch" || matchKind === "hash_mismatch";
                      return (
                        <div
                          className={`rounded-md border bg-[#0B0F17] p-3 space-y-2 text-[12px] ${
                            isMismatch ? "border-[#F43F5E]/55" : "border-[#14B8A6]/45"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[#2DD4BF] font-medium">
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                Unsigned TX Ready ({txResult.memo_bytes}B memo ·{" "}
                                {txResult.blockhash_source})
                              </span>
                            </span>
                            <CopyButton value={txResult.transaction} label="Copy Base64 TX" />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {matchKind === "exact_match" ? (
                              <span className="tp-badge bg-[#0D2A29] text-[#2DD4BF] border border-[#14B8A6]/50 font-mono-num">
                                ✓ Memo SHA-256 matches JCS receipt
                              </span>
                            ) : matchKind === "pool_state_only" ? (
                              <span className="tp-badge bg-[#2C200C] text-[#FBBF24] border border-[#F59E0B]/50 font-mono-num">
                                Pool-state memo only (differs from view JCS hash)
                              </span>
                            ) : (
                              <span className="tp-badge bg-[#31121D] text-[#FDA4AF] border border-[#F43F5E]/50 font-mono-num">
                                {matchKind === "memo_mismatch"
                                  ? "⚠ Memo mismatch (server SPL Memo differs from 86B receipt)"
                                  : "⚠ Memo hash mismatch (differs from view JCS receipt)"}
                              </span>
                            )}
                            {txResult.attestation_scope && (
                              <span className="text-[12px] font-mono-num text-[#94A3B8]">
                                scope: {txResult.attestation_scope}
                              </span>
                            )}
                          </div>
                          <p className="text-[#CBD5E1]">{txResult.message}</p>
                          <div className="font-mono-num text-[#2DD4BF] break-all bg-[#0E1523] p-2 rounded border border-[#1E293B]">
                            {txResult.memo}
                          </div>
                          {txResult.attestation_scope === "view_receipt" &&
                            txResult.server_pool_receipt_sha256 && (
                              <div className="text-[12px] font-mono-num text-[#94A3B8] break-all">
                                Server pool-state SHA-256:{" "}
                                <code className="text-[#CBD5E1]">
                                  {txResult.server_pool_receipt_sha256}
                                </code>
                              </div>
                            )}
                          <div className="font-mono-num text-[#94A3B8] break-all max-h-20 overflow-y-auto tp-scroll bg-[#0E1523] p-2 rounded border border-[#1E293B]">
                            {txResult.transaction}
                          </div>
                        </div>
                      );
                    })()}

                    {sendErr && (
                      <div className="rounded-md border border-[#F59E0B]/50 bg-[#2C200C] p-3 text-[12px] text-[#FBBF24] flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{sendErr}</span>
                      </div>
                    )}

                    {sentSig && (
                      <div className="rounded-md border border-[#14B8A6]/60 bg-[#0D2A29] p-3 text-[12px] text-[#2DD4BF] flex items-center justify-between gap-2">
                        <span className="truncate font-mono-num">
                          Sent: {sentSig.signature.slice(0, 18)}…
                        </span>
                        <a
                          href={sentSig.explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#F1F5F9] underline shrink-0"
                        >
                          Explorer
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
