import {
  CANONICAL_PYUSD_MINT,
  CANONICAL_USDC_MINT,
  CANONICAL_USDS_MINT,
  CANONICAL_USDT_MINT,
  CANONICAL_WSOL_MINT,
} from "./clmm.js";
import {
  D,
  type Dec,
  type NumericInput,
  TWO,
  ZERO,
  toBigIntStrict,
  toDec,
} from "./decimal.js";

export interface BackedXstockMeta {
  mint: string;
  symbol: string;
  name: string;
  coinGeckoId: string;
  issuer: "Backed Finance";
  chain: "solana";
  tokenProgram: "token-2022";
}

/**
 * STRICTLY Solana Token-2022 Backed Finance `xStocks` allowlist (BR-03).
 * NEVER include EVM/BNB Chain `bStocks` (e.g. nvidia-bstocks, circle-internet-group-bstock,
 * spacex-bstocks-tokenized-stock, alphabet-bstocks-tokenized-stock) — those are cross-venue
 * CoinGecko spot reference rows ONLY.
 */
export const BACKED_XSTOCKS_CATALOG: Readonly<Record<string, BackedXstockMeta>> = {
  XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W: {
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    symbol: "SPYx",
    name: "SP500 xStock",
    coinGeckoId: "sp500-xstock",
    issuer: "Backed Finance",
    chain: "solana",
    tokenProgram: "token-2022",
  },
  Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh: {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    symbol: "NVDAx",
    name: "NVIDIA xStock",
    coinGeckoId: "nvidia-xstock",
    issuer: "Backed Finance",
    chain: "solana",
    tokenProgram: "token-2022",
  },
  XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1: {
    mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    symbol: "CRCLx",
    name: "Circle xStock",
    coinGeckoId: "circle-xstock",
    issuer: "Backed Finance",
    chain: "solana",
    tokenProgram: "token-2022",
  },
  XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB: {
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    symbol: "TSLAx",
    name: "Tesla xStock",
    coinGeckoId: "tesla-xstock",
    issuer: "Backed Finance",
    chain: "solana",
    tokenProgram: "token-2022",
  },
  Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ: {
    mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ",
    symbol: "QQQx",
    name: "Nasdaq xStock",
    coinGeckoId: "nasdaq-xstock",
    issuer: "Backed Finance",
    chain: "solana",
    tokenProgram: "token-2022",
  },
};

export const BACKED_XSTOCKS_ALLOWLIST: ReadonlySet<string> = new Set(
  Object.keys(BACKED_XSTOCKS_CATALOG)
);

/** Canonical Solana anchor & reference mints with trusted CoinGecko spot feeds. */
export const TRUSTED_ANCHOR_MINTS: ReadonlySet<string> = new Set([
  CANONICAL_USDC_MINT,
  CANONICAL_USDT_MINT,
  CANONICAL_WSOL_MINT,
  CANONICAL_PYUSD_MINT,
  CANONICAL_USDS_MINT,
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // Wormhole wBTC
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // Wormhole wETH
]);

/** All Solana mints eligible for trusted dual-side reference vault valuation. */
export const TRUSTED_REF_MINTS: ReadonlySet<string> = new Set([
  ...TRUSTED_ANCHOR_MINTS,
  ...BACKED_XSTOCKS_ALLOWLIST,
]);

/**
 * Decoupled deterministic hygiene status hierarchy (BR-13):
 *   QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED
 */
export type HygieneStatus =
  | "QUARANTINED"
  | "PAUSED_MINT_HALT"
  | "ISSUER_REGULATED_RWA"
  | "WARN"
  | "VERIFIED";

export type HygieneFlagCode =
  | "Q1_ANCHOR_RESERVE_INFLATION"
  | "Q2_VOL_TVL_ANOMALY"
  | "Q3_IMMATURE_HIGH_TVL"
  | "Q4_LOW_UNIQUE_TRADERS"
  | "Q5_SINGLE_VAULT_SUPPLY_CONC"
  | "Q6_ISSUER_REGULATED_RWA"
  | "Q7_PAUSED_MINT_HALT"
  | "Q8_HIGH_TRANSFER_FEE";

export interface PoolHygieneInput {
  mint0: string;
  mint1: string;
  poolKind: "CLMM" | "DLMM" | "CPMM";
  reportedTvlUsd: NumericInput;
  vol24hUsd: NumericInput;
  /** Pool creation ISO-8601 UTC timestamp (or null if unavailable). */
  createdAtUtc?: string | null;
  /** Deterministic reference ISO-8601 UTC timestamp (NEVER wall-clock Date.now()!) (BR-13). */
  referenceTsUtc: string;
  /** Optional explicit USD valuation of vault0 using CoinGecko ref spot (null if unpriced). */
  vault0RefUsd?: NumericInput | null;
  /** Optional explicit USD valuation of vault1 using CoinGecko ref spot (null if unpriced). */
  vault1RefUsd?: NumericInput | null;
  /** Override dual-ref flag; inferred from both mints in TRUSTED_REF_MINTS + both vault USD provided when omitted. */
  bothRefPriced?: boolean;
  /** Optional RPC-free mode: when true, skip Q1 vault inflation (still runs non-expiring Q2/Q3/Q4!). */
  rpcAvailable?: boolean;
  /** Unique 24h traders (from GeckoTerminal transactions.h24 or trades). */
  uniqueTraders24h?: number | null;
  /** Unique 24h buyers. */
  buyers24h?: number | null;
  /** Non-anchor token vault raw atomic balance (u64 string | bigint) for Q5 supply concentration. */
  otherVaultRaw?: bigint | string | null;
  /** Non-anchor token total mint supply raw atomic (u64 string | bigint) for Q5. */
  otherSupplyRaw?: bigint | string | null;
  /** True if either mint is Token-2022 with PausableConfig (TLV 26) paused == 1. */
  isPaused?: boolean;
  /** True if either mint has active Token-2022/SPL issuer authority (mintAuth, freezeAuth, PermanentDelegate, TransferHook). */
  hasIssuerControls?: boolean;
  /** Active Token-2022 TransferFeeConfig (TLV 1) fee in bps (max across mint0/mint1). */
  transferFeeBps?: number;
  /** On-chain active liquidity raw u128 string | bigint (optional; 0 raises warning). */
  activeLiquidityRaw?: bigint | string | null;
}

export interface HygieneFlagDetail {
  code: HygieneFlagCode;
  severity: "CRITICAL" | "HALT" | "INFO_RWA" | "WARN";
  summary: string;
}

export interface HygieneDecision {
  status: HygieneStatus;
  /** True when execution / Jupiter v1 quote / Blink POST MUST fail closed (BR-14, BR-16). */
  blockExecution: boolean;
  flags: HygieneFlagCode[];
  details: HygieneFlagDetail[];
  bothRefPriced: boolean;
  isAllowlistedXstock: boolean;
  poolAgeHours: Dec | null;
  inflationRatio: Dec | null;
  volToTvlRatio: Dec | null;
  singleVaultSupplyShare: Dec | null;
  refVaultTotalUsd: Dec | null;
  anchorVaultUsd: Dec | null;
  referenceTsUtc: string;
}

function parseUtcMsStrict(iso: string, label: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    throw new RangeError(`${label}: invalid ISO-8601 UTC timestamp "${iso}"`);
  }
  return ms;
}

/**
 * Deterministic, symmetric, zero-false-positive pool hygiene classifier (BR-13, CP-03, G03).
 *
 * Key invariants:
 * - Never reads wall-clock `Date.now()`; pool age is always `referenceTsUtc - createdAtUtc`.
 * - Values BOTH vaults at trusted CoinGecko spot when `bothRefPriced == true`, preventing false
 *   quarantine of legitimate asymmetric CLMM pools such as Orca `SOL/USDC`.
 * - Non-expiring `Q2_VOL_TVL_ANOMALY` spoof check stays active past day 14 for non-allowlisted pools.
 * - `Q5_SINGLE_VAULT_SUPPLY_CONC` catches spoof pools even with null mint & freeze authorities (e.g. `MONERO/SOL`).
 * - Backed Finance Solana Token-2022 `xStocks` classify `ISSUER_REGULATED_RWA` (never falsely quarantined).
 * - Precedence: `QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED`.
 */
export function classifyPoolHygiene(input: PoolHygieneInput): HygieneDecision {
  const refMs = parseUtcMsStrict(input.referenceTsUtc, "referenceTsUtc");
  const reportedTvl = toDec(input.reportedTvlUsd, "reportedTvlUsd");
  const vol24 = toDec(input.vol24hUsd, "vol24hUsd");
  const rpcAvailable = input.rpcAvailable ?? true;

  let poolAgeHours: Dec | null = null;
  if (input.createdAtUtc !== undefined && input.createdAtUtc !== null && input.createdAtUtc.trim() !== "") {
    const createdMs = parseUtcMsStrict(input.createdAtUtc, "createdAtUtc");
    const diffHours = Math.max(0, (refMs - createdMs) / 3_600_000);
    poolAgeHours = new D(diffHours);
  }

  const m0IsXstock = BACKED_XSTOCKS_ALLOWLIST.has(input.mint0);
  const m1IsXstock = BACKED_XSTOCKS_ALLOWLIST.has(input.mint1);
  const isAllowlistedXstock = m0IsXstock || m1IsXstock;

  const v0Ref =
    input.vault0RefUsd !== undefined && input.vault0RefUsd !== null
      ? toDec(input.vault0RefUsd, "vault0RefUsd")
      : null;
  const v1Ref =
    input.vault1RefUsd !== undefined && input.vault1RefUsd !== null
      ? toDec(input.vault1RefUsd, "vault1RefUsd")
      : null;

  const m0Trusted = TRUSTED_REF_MINTS.has(input.mint0);
  const m1Trusted = TRUSTED_REF_MINTS.has(input.mint1);
  const inferredBothRef = m0Trusted && m1Trusted && v0Ref !== null && v1Ref !== null;
  const bothRefPriced = input.bothRefPriced ?? inferredBothRef;

  let refVaultTotalUsd: Dec | null = null;
  let anchorVaultUsd: Dec | null = null;
  let inflationRatio: Dec | null = null;

  const quarantineFlags: HygieneFlagCode[] = [];
  const warnFlags: HygieneFlagCode[] = [];
  const infoFlags: HygieneFlagCode[] = [];
  const details: HygieneFlagDetail[] = [];

  const pushFlag = (
    bucket: HygieneFlagCode[],
    code: HygieneFlagCode,
    severity: HygieneFlagDetail["severity"],
    summary: string
  ) => {
    if (!bucket.includes(code)) {
      bucket.push(code);
      details.push({ code, severity, summary });
    }
  };

  // Q1: Anchor / Dual-Ref Reserve Inflation
  if (rpcAvailable) {
    if (bothRefPriced) {
      if (v0Ref !== null && v1Ref !== null) {
        refVaultTotalUsd = v0Ref.plus(v1Ref);
        anchorVaultUsd = refVaultTotalUsd;
        if (refVaultTotalUsd.gt(ZERO) && reportedTvl.gt(ZERO)) {
          inflationRatio = reportedTvl.div(refVaultTotalUsd);
          const relDiff = reportedTvl.minus(refVaultTotalUsd).abs().div(refVaultTotalUsd);
          // Allow up to 35% snapshot-to-RPC timing drift on dual-ref valued vaults
          if (relDiff.gt(new D("0.35")) && reportedTvl.gt(new D("50000"))) {
            pushFlag(
              quarantineFlags,
              "Q1_ANCHOR_RESERVE_INFLATION",
              "CRITICAL",
              `Reported TVL ($${reportedTvl.toFixed(2)}) diverges by ${relDiff.mul(100).toFixed(1)}% from dual-ref RPC vaults ($${refVaultTotalUsd.toFixed(2)}).`
            );
          }
        }
      }
      // Partial-null dual-ref read: leave refVaultTotalUsd/anchorVaultUsd/inflationRatio null
      // rather than falling through to 2x single-anchor valuation.
    } else {
      const m0Anchor = TRUSTED_ANCHOR_MINTS.has(input.mint0) && v0Ref !== null;
      const m1Anchor = TRUSTED_ANCHOR_MINTS.has(input.mint1) && v1Ref !== null;
      const hasTrustedAnchor = m0Anchor || m1Anchor;
      if (m0Anchor && m1Anchor) {
        anchorVaultUsd = v0Ref!.plus(v1Ref!);
      } else if (m0Anchor) {
        anchorVaultUsd = v0Ref!;
      } else if (m1Anchor) {
        anchorVaultUsd = v1Ref!;
      } else if (v0Ref !== null || v1Ref !== null) {
        anchorVaultUsd = (v0Ref ?? ZERO).plus(v1Ref ?? ZERO);
      }

      if (!hasTrustedAnchor && reportedTvl.gt(new D("50000"))) {
        pushFlag(
          quarantineFlags,
          "Q1_ANCHOR_RESERVE_INFLATION",
          "CRITICAL",
          `No canonical anchor mint present for pool reporting $${reportedTvl.toFixed(2)} TVL.`
        );
      } else if (anchorVaultUsd !== null) {
        const twoAnchor = TWO.mul(anchorVaultUsd);
        if (twoAnchor.gt(ZERO)) {
          inflationRatio = reportedTvl.div(twoAnchor);
        }
        const multCap = input.poolKind === "CPMM" ? new D(5) : new D(10);
        if (reportedTvl.gt(new D("50000")) && anchorVaultUsd.lt(new D("5000"))) {
          pushFlag(
            quarantineFlags,
            "Q1_ANCHOR_RESERVE_INFLATION",
            "CRITICAL",
            `Dust anchor reserve ($${anchorVaultUsd.toFixed(2)}) backing reported $${reportedTvl.toFixed(2)} TVL (${inflationRatio ? inflationRatio.toFixed(2) + "x" : "inf"} vs 2x anchor).`
          );
        } else if (inflationRatio !== null && inflationRatio.gt(multCap)) {
          pushFlag(
            quarantineFlags,
            "Q1_ANCHOR_RESERVE_INFLATION",
            "CRITICAL",
            `Reported TVL is ${inflationRatio.toFixed(2)}x of 2x trusted anchor vault ($${twoAnchor.toFixed(2)}), exceeding ${multCap.toString()}x cap.`
          );
        }
      }
    }
  }

  // Q2: NON-EXPIRING Vol/TVL anomaly check (remains active past day 14 per BR-13!)
  // Skips dual-ref RPC-verified pools or allowlisted xStocks during quiet NYSE weekend sessions.
  const volToTvlRatio = reportedTvl.gt(ZERO) ? vol24.div(reportedTvl) : null;
  const dualRefClean = bothRefPriced && rpcAvailable && !quarantineFlags.includes("Q1_ANCHOR_RESERVE_INFLATION");
  if (
    volToTvlRatio !== null &&
    !isAllowlistedXstock &&
    !dualRefClean &&
    reportedTvl.gt(new D("10000000")) &&
    volToTvlRatio.lt(new D("0.005"))
  ) {
    pushFlag(
      quarantineFlags,
      "Q2_VOL_TVL_ANOMALY",
      "CRITICAL",
      `Non-expiring turnover spoof check: 24h Vol/TVL is ${volToTvlRatio.mul(100).toFixed(4)}% (< 0.50%) on $${reportedTvl.toFixed(0)} reported TVL.`
    );
  }

  // Q3: Immature mega-TVL pool (< 72h age and > $50M TVL)
  if (
    poolAgeHours !== null &&
    !isAllowlistedXstock &&
    !dualRefClean &&
    poolAgeHours.lt(new D(72)) &&
    reportedTvl.gt(new D("50000000"))
  ) {
    pushFlag(
      quarantineFlags,
      "Q3_IMMATURE_HIGH_TVL",
      "CRITICAL",
      `Pool is ${poolAgeHours.toFixed(1)}h old (< 72h) while reporting $${reportedTvl.toFixed(0)} TVL (> $50M).`
    );
  }

  // Q4: Low unique traders / wash-volume anomaly
  const traders = input.uniqueTraders24h;
  const buyers = input.buyers24h;
  if (
    !isAllowlistedXstock &&
    !dualRefClean &&
    ((traders !== undefined && traders !== null && vol24.gt(new D("500000")) && traders < 25) ||
      (buyers !== undefined && buyers !== null && vol24.gt(new D("1000000")) && buyers < 10))
  ) {
    pushFlag(
      quarantineFlags,
      "Q4_LOW_UNIQUE_TRADERS",
      "CRITICAL",
      `Low trader diversity on high volume ($${vol24.toFixed(0)} 24h vol; traders=${traders ?? "n/a"}, buyers=${buyers ?? "n/a"}).`
    );
  }

  // Q5: Single-vault token supply concentration (catches revoked-authority spoofs like MONERO/SOL!)
  let singleVaultSupplyShare: Dec | null = null;
  if (
    input.otherVaultRaw !== undefined &&
    input.otherVaultRaw !== null &&
    input.otherSupplyRaw !== undefined &&
    input.otherSupplyRaw !== null
  ) {
    const vRaw = toBigIntStrict(input.otherVaultRaw, "otherVaultRaw");
    const sRaw = toBigIntStrict(input.otherSupplyRaw, "otherSupplyRaw");
    if (sRaw > 0n && vRaw >= 0n) {
      singleVaultSupplyShare = new D(vRaw.toString()).div(new D(sRaw.toString()));
      if (
        !bothRefPriced &&
        !isAllowlistedXstock &&
        reportedTvl.gt(new D("1000000")) &&
        singleVaultSupplyShare.gt(new D("0.90"))
      ) {
        pushFlag(
          quarantineFlags,
          "Q5_SINGLE_VAULT_SUPPLY_CONC",
          "CRITICAL",
          `Single pool vault holds ${singleVaultSupplyShare.mul(100).toFixed(4)}% of total mint supply (> 90%).`
        );
      }
    }
  }

  // Q7: Token-2022 PausableConfig (TLV type 26) active halt
  const isPaused = input.isPaused === true;
  if (isPaused) {
    pushFlag(
      infoFlags,
      "Q7_PAUSED_MINT_HALT",
      "HALT",
      "Token-2022 PausableConfig (TLV type 26) reports paused == true; transfers & swaps halted by issuer."
    );
  }

  // Q6: Regulated Backed Finance Solana xStocks compliance controls
  if (isAllowlistedXstock) {
    pushFlag(
      infoFlags,
      "Q6_ISSUER_REGULATED_RWA",
      "INFO_RWA",
      "Verified Backed Finance Solana Token-2022 xStock with regulated issuer extensions (ScaledUiAmount TLV 25, Pausable TLV 26, PermanentDelegate TLV 12, TransferHook TLV 14)."
    );
  }

  // Q8: High Token-2022 TransferFeeConfig (TLV type 1)
  const tfBps = input.transferFeeBps ?? 0;
  if (Number.isFinite(tfBps) && tfBps > 100) {
    pushFlag(
      warnFlags,
      "Q8_HIGH_TRANSFER_FEE",
      "WARN",
      `Active Token-2022 TransferFeeConfig is ${tfBps} bps (> 100 bps).`
    );
  }

  // Soft warning for zero active liquidity (non-quarantine if pool is otherwise clean)
  let softWarn = false;
  if (input.activeLiquidityRaw !== undefined && input.activeLiquidityRaw !== null) {
    const liq = toBigIntStrict(input.activeLiquidityRaw, "activeLiquidityRaw");
    if (liq === 0n && reportedTvl.lt(new D("5000"))) {
      softWarn = true;
    }
  }
  if (!isAllowlistedXstock && !bothRefPriced && input.hasIssuerControls === true) {
    softWarn = true;
  }

  // Combine flags in canonical Q1..Q8 order
  const allFlags: HygieneFlagCode[] = [];
  const order: HygieneFlagCode[] = [
    "Q1_ANCHOR_RESERVE_INFLATION",
    "Q2_VOL_TVL_ANOMALY",
    "Q3_IMMATURE_HIGH_TVL",
    "Q4_LOW_UNIQUE_TRADERS",
    "Q5_SINGLE_VAULT_SUPPLY_CONC",
    "Q6_ISSUER_REGULATED_RWA",
    "Q7_PAUSED_MINT_HALT",
    "Q8_HIGH_TRANSFER_FEE",
  ];
  const present = new Set<HygieneFlagCode>([...quarantineFlags, ...infoFlags, ...warnFlags]);
  for (const code of order) {
    if (present.has(code)) allFlags.push(code);
  }

  // Strict decoupled status hierarchy (BR-13):
  // QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED
  let status: HygieneStatus;
  if (quarantineFlags.length > 0) {
    status = "QUARANTINED";
  } else if (isPaused) {
    status = "PAUSED_MINT_HALT";
  } else if (isAllowlistedXstock) {
    status = "ISSUER_REGULATED_RWA";
  } else if (warnFlags.length > 0 || softWarn) {
    status = "WARN";
  } else {
    status = "VERIFIED";
  }

  return {
    status,
    blockExecution: status === "QUARANTINED" || status === "PAUSED_MINT_HALT",
    flags: allFlags,
    details,
    bothRefPriced,
    isAllowlistedXstock,
    poolAgeHours,
    inflationRatio,
    volToTvlRatio,
    singleVaultSupplyShare,
    refVaultTotalUsd,
    anchorVaultUsd,
    referenceTsUtc: input.referenceTsUtc,
  };
}
