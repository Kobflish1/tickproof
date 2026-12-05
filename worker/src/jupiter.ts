import { isValidBase58Pubkey } from "./solanaRpc.js";
import type { Env, HygieneResult, SourceRef } from "./types.js";

// BR-14: Jupiter Swap API v1 endpoints (primary + public lite fallback).
export const JUPITER_V1_PRIMARY_BASE = "https://api.jup.ag/swap/v1";
export const JUPITER_V1_FALLBACK_BASE = "https://lite-api.jup.ag/swap/v1";

/**
 * Exact decimal string conversion: `priceImpactPct * 10_000` bps with zero IEEE-754 float drift (BR-14).
 * Example: `"0.006738"` -> `"67.38"` (NOT `0.67`).
 * Supports signs (`-0.00125` -> `-12.5`) and scientific notation (`1.2e-5` -> `0.12`).
 */
export function decimalPctToBpsExact(priceImpactPct: string | number | null | undefined): string {
  if (priceImpactPct === null || priceImpactPct === undefined) return "0";
  let s = String(priceImpactPct).trim();
  if (s.length === 0) return "0";

  let neg = false;
  if (s.startsWith("-")) {
    neg = true;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }

  // Parse optional exponent (e.g., 1.23e-5)
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!match) {
    throw new Error(`Invalid priceImpactPct decimal string: ${String(priceImpactPct)}`);
  }

  const intPart = match[1]!;
  const fracPart = match[2] ?? "";
  const exp = match[3] ? Number.parseInt(match[3], 10) : 0;

  // Combine digits and shift decimal point right by (exp + 4) to multiply by 10_000
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp + 4;

  let rawResult: string;
  if (decimalPos <= 0) {
    rawResult = `0.${"0".repeat(-decimalPos)}${digits}`;
  } else if (decimalPos >= digits.length) {
    rawResult = `${digits}${"0".repeat(decimalPos - digits.length)}`;
  } else {
    rawResult = `${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
  }

  // Trim redundant leading/trailing zeros
  let [outInt, outFrac = ""] = rawResult.split(".");
  outInt = (outInt ?? "0").replace(/^0+(?=\d)/, "");
  outFrac = outFrac.replace(/0+$/, "");
  const normalized = outFrac.length > 0 ? `${outInt}.${outFrac}` : outInt;
  if (normalized === "0") return "0";
  return neg ? `-${normalized}` : normalized;
}

export class HygieneVetoError extends Error {
  public readonly statusCode = 400;
  public readonly hygieneStatus: HygieneResult["status"];
  public readonly flags: HygieneResult["flags"];

  constructor(hygiene: HygieneResult, poolAddress: string) {
    super(
      `Fail-closed veto: pool ${poolAddress} is classified ${hygiene.status}. ${hygiene.summary}`
    );
    this.hygieneStatus = hygiene.status;
    this.flags = hygiene.flags;
  }
}

/**
 * BR-14 & BR-16: Fail closed on QUARANTINED or PAUSED_MINT_HALT pools.
 */
export function assertPoolTradable(hygiene: HygieneResult, poolAddress: string): void {
  if (hygiene.status === "QUARANTINED" || hygiene.status === "PAUSED_MINT_HALT") {
    throw new HygieneVetoError(hygiene, poolAddress);
  }
}

export interface JupiterQuoteParams {
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
}

export interface JupiterQuoteResponse {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: string;
  slippageBps?: number;
  priceImpactPct: string;
  routePlan?: unknown[];
  contextSlot?: number;
  timeTaken?: number;
  [k: string]: unknown;
}

export interface JupiterQuoteResult {
  quote: JupiterQuoteResponse;
  price_impact_bps: number;
  price_impact_bps_exact: string;
  api_host: string;
  source: SourceRef;
}

function getJupiterBases(env: Env): Array<{ base: string; host: string; headers: Record<string, string> }> {
  const apiKey = env.JUPITER_API_KEY?.trim();
  const ua = "TickProof-Edge/1.0 (+https://kobflish1.github.io/tickproof/)";
  const primaryHeaders: Record<string, string> = { Accept: "application/json", "User-Agent": ua };
  if (apiKey) {
    primaryHeaders["x-api-key"] = apiKey;
  }
  return [
    { base: JUPITER_V1_PRIMARY_BASE, host: "api.jup.ag", headers: primaryHeaders },
    { base: JUPITER_V1_FALLBACK_BASE, host: "lite-api.jup.ag", headers: { Accept: "application/json", "User-Agent": ua } }
  ];
}

export const U64_MAX = 18_446_744_073_709_551_615n;

export function validatePositiveIntegerString(amount: string): boolean {
  if (!/^[1-9]\d{0,19}$/.test(amount)) return false;
  try {
    return BigInt(amount) <= U64_MAX;
  } catch {
    return false;
  }
}

export function poolMatchesMintPair(
  pool: { base_token: { address: string }; quote_token: { address: string } },
  inputMint: string,
  outputMint: string
): boolean {
  if (inputMint === outputMint) return false;
  const a = pool.base_token.address;
  const b = pool.quote_token.address;
  return (inputMint === a && outputMint === b) || (inputMint === b && outputMint === a);
}

export async function fetchJupiterV1Quote(
  params: JupiterQuoteParams,
  env: Env,
  fetcher: typeof fetch = fetch,
  timeoutMs = 8000
): Promise<JupiterQuoteResult> {
  if (!isValidBase58Pubkey(params.inputMint)) {
    throw new Error("Invalid Base58 inputMint");
  }
  if (!isValidBase58Pubkey(params.outputMint)) {
    throw new Error("Invalid Base58 outputMint");
  }
  if (params.inputMint === params.outputMint) {
    throw new Error("inputMint and outputMint must differ");
  }
  if (!validatePositiveIntegerString(params.amount)) {
    throw new Error("amount must be a positive raw integer string");
  }
  const slippage = Math.max(1, Math.min(5000, Math.floor(params.slippageBps)));

  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amount,
    slippageBps: String(slippage)
  });

  let lastErr: unknown = null;
  for (const target of getJupiterBases(env)) {
    const url = `${target.base}/quote?${qs.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetcher(url, {
        method: "GET",
        headers: target.headers,
        signal: controller.signal
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        lastErr = new Error(`Jupiter ${target.host} HTTP ${resp.status}: ${bodyText.slice(0, 180)}`);
        continue;
      }
      const quote = (await resp.json()) as JupiterQuoteResponse;
      const exactBps = decimalPctToBpsExact(quote.priceImpactPct ?? "0");
      return {
        quote,
        price_impact_bps: Number(exactBps),
        price_impact_bps_exact: exactBps,
        api_host: target.host,
        source: {
          name: "Jupiter Swap API v1",
          endpoint: `${target.host}/swap/v1/quote`,
          url: "https://dev.jup.ag/docs/swap-api"
        }
      };
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Jupiter quote failed"));
}

export async function assembleJupiterV1SwapTx(
  quoteResponse: JupiterQuoteResponse,
  userPublicKey: string,
  env: Env,
  fetcher: typeof fetch = fetch,
  timeoutMs = 10_000
): Promise<{ swapTransaction: string; lastValidBlockHeight: number | null; api_host: string }> {
  if (!isValidBase58Pubkey(userPublicKey)) {
    throw new Error("Invalid Base58 userPublicKey");
  }
  let lastErr: unknown = null;
  for (const target of getJupiterBases(env)) {
    const url = `${target.base}/swap`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetcher(url, {
        method: "POST",
        headers: {
          ...target.headers,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          quoteResponse,
          userPublicKey,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true
        }),
        signal: controller.signal
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        lastErr = new Error(`Jupiter ${target.host}/swap HTTP ${resp.status}: ${bodyText.slice(0, 180)}`);
        continue;
      }
      const json = (await resp.json()) as {
        swapTransaction?: string;
        lastValidBlockHeight?: number;
      };
      if (!json.swapTransaction || typeof json.swapTransaction !== "string") {
        lastErr = new Error(`Jupiter ${target.host}/swap missing swapTransaction`);
        continue;
      }
      return {
        swapTransaction: json.swapTransaction,
        lastValidBlockHeight: json.lastValidBlockHeight ?? null,
        api_host: target.host
      };
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Jupiter swap build failed"));
}
