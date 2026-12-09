import type {
  CanonicalHygieneFlagCode,
  DerivRow,
  HygieneFlag,
  HygieneResult,
  OhlcvCandleTuple,
  PoolTrade,
  RawHygieneFlagCode,
} from "./types";

/**
 * Exact 5 verified exchange ID alias mappings for client-side derivatives replay filtering.
 * Worker's /api/v1/derivatives replay returns canonical CoinGecko ticker exchange_ids,
 * while the exchanges catalog uses derivative venue slugs.
 */
export const DERIVATIVES_EXCHANGE_ALIASES: Readonly<Record<string, string>> = {
  gate_futures: "gate",
  "tapbit-futures": "tapbit_futures",
  toobit_derivatives: "toobit_futures",
  "weex-futures": "weex_futures",
  xt_derivatives: "xt_com_derivatives",
};

export function normalizeExchangeId(exchangeId: string): string {
  const key = exchangeId.trim().toLowerCase();
  return DERIVATIVES_EXCHANGE_ALIASES[key] ?? key;
}

export function filterDerivativesClientSide(
  rows: readonly DerivRow[],
  options: { asset?: string; exchange?: string }
): DerivRow[] {
  const asset = (options.asset ?? "ALL").trim().toUpperCase();
  const exchange = (options.exchange ?? "ALL").trim().toLowerCase();
  const canonicalExchange = exchange === "all" ? "all" : normalizeExchangeId(exchange);

  return rows.filter((row) => {
    if (asset !== "ALL") {
      if (asset === "RWA") {
        if (!row.is_rwa_ref && !row.rwa_id) return false;
      } else {
        const idx = (row.index_id ?? "").toUpperCase();
        const sym = row.symbol.toUpperCase();
        if (idx !== asset && !sym.startsWith(asset)) return false;
      }
    }

    if (canonicalExchange !== "all") {
      const rowEx = normalizeExchangeId(row.exchange_id);
      if (rowEx !== canonicalExchange) return false;
    }

    return true;
  });
}

/** Unify Q8_HIGH_TRANSFER_FEE (@tickproof/quant) and Q8_TRANSFER_FEE_OR_HOOK_WARN (worker). */
export function normalizeHygieneFlagCode(
  code: RawHygieneFlagCode | string
): CanonicalHygieneFlagCode {
  if (code === "Q8_HIGH_TRANSFER_FEE" || code === "Q8_TRANSFER_FEE_OR_HOOK_WARN") {
    return "Q8_TRANSFER_FEE_OR_HOOK";
  }
  return code as CanonicalHygieneFlagCode;
}

export interface HygieneRuleDefinition {
  code: CanonicalHygieneFlagCode;
  shortCode: "Q1" | "Q2" | "Q3" | "Q4" | "Q5" | "Q6" | "Q7" | "Q8";
  title: string;
  severityDefault: "CRITICAL" | "HALT" | "WARN" | "INFO";
  workerRule: string;
  quantRule: string;
  divergenceNote?: string;
}

/** Complete Q1-Q8 forensic matrix including transparent Q4 & Q8 worker-vs-quant notes. */
export const HYGIENE_RULE_CATALOG: readonly HygieneRuleDefinition[] = [
  {
    code: "Q1_ANCHOR_RESERVE_INFLATION",
    shortCode: "Q1",
    title: "Anchor Reserve Inflation",
    severityDefault: "CRITICAL",
    workerRule:
      "Reported TVL exceeds 5x trusted anchor TVL (2x symmetric two-sided anchor estimate from single-side canonical SOL/USDC vault).",
    quantRule: "Identical 5x inflation ceiling against 2x symmetric trusted anchor vaults.",
  },
  {
    code: "Q2_VOL_TVL_ANOMALY",
    shortCode: "Q2",
    title: "Volume-to-TVL Anomaly",
    severityDefault: "CRITICAL",
    workerRule: "High reported TVL (>= $10M) paired with dormant 24h turnover (< 0.1%).",
    quantRule: "Identical low-turnover spoof signature test.",
  },
  {
    code: "Q3_IMMATURE_HIGH_TVL",
    shortCode: "Q3",
    title: "Immature High-TVL Pool",
    severityDefault: "CRITICAL",
    workerRule: "Pool age under 7 days carrying >= $10M reported reserve.",
    quantRule: "Identical pool age vs reported TVL gate.",
  },
  {
    code: "Q4_LOW_UNIQUE_TRADERS",
    shortCode: "Q4",
    title: "Low Unique Trader Count",
    severityDefault: "CRITICAL",
    workerRule: "Triggers when reported TVL >= $1,000,000 and 24h unique traders < 25.",
    quantRule: "Triggers when 24h volume >= $500,000 and 24h unique traders < 25.",
    divergenceNote:
      "Dual-threshold adapter note: MONERO/SOL has $479,009.54 24h volume (below the $500k quant volume floor) and $1.776B reported TVL (above the $1M Worker TVL floor). UI always consumes authoritative Worker flags.",
  },
  {
    code: "Q5_SINGLE_VAULT_SUPPLY_CONC",
    shortCode: "Q5",
    title: "Single-Vault Supply Concentration",
    severityDefault: "CRITICAL",
    workerRule: "One non-anchor pool vault holds >= 80% of total token mint supply.",
    quantRule: "Identical >= 80% vault supply concentration check.",
  },
  {
    code: "Q6_ISSUER_REGULATED_RWA",
    shortCode: "Q6",
    title: "Issuer-Regulated RWA Mint",
    severityDefault: "INFO",
    workerRule: "Allowlisted Backed Finance xStock carrying Token-2022 issuer authority extensions.",
    quantRule: "Informational badge; remains tradable unless paused (Q7).",
  },
  {
    code: "Q7_PAUSED_MINT_HALT",
    shortCode: "Q7",
    title: "Paused Mint Transfer Halt",
    severityDefault: "HALT",
    workerRule: "Token-2022 pausable mint extension has paused == true; halts swap execution.",
    quantRule: "Identical hard execution halt on paused mints.",
  },
  {
    code: "Q8_TRANSFER_FEE_OR_HOOK",
    shortCode: "Q8",
    title: "Transfer Fee or Hook Extension",
    severityDefault: "WARN",
    workerRule: "Emits Q8_TRANSFER_FEE_OR_HOOK_WARN when transfer fee > 100 bps or hook is active.",
    quantRule: "Emits Q8_HIGH_TRANSFER_FEE for excessive transfer fee rates.",
    divergenceNote:
      "Unified canonical code combining Worker Q8_TRANSFER_FEE_OR_HOOK_WARN and quant Q8_HIGH_TRANSFER_FEE.",
  },
] as const;

export interface NormalizedHygieneFlag {
  canonicalCode: CanonicalHygieneFlagCode;
  rawCode: RawHygieneFlagCode;
  shortCode: HygieneRuleDefinition["shortCode"];
  title: string;
  severity: HygieneFlag["severity"];
  message: string;
  metric?: number | string | null;
  triggered: boolean;
  divergenceNote?: string;
}

/** Merge authoritative Worker hygiene flags with the full Q1-Q8 catalog. */
export function buildNormalizedHygieneMatrix(
  hygiene: HygieneResult | null | undefined,
  fallbackRawCodes: readonly RawHygieneFlagCode[] = []
): NormalizedHygieneFlag[] {
  const byCanonical = new Map<CanonicalHygieneFlagCode, HygieneFlag>();

  if (hygiene?.flags) {
    for (const f of hygiene.flags) {
      byCanonical.set(normalizeHygieneFlagCode(f.code), f);
    }
  } else {
    for (const raw of fallbackRawCodes) {
      const canonical = normalizeHygieneFlagCode(raw);
      if (!byCanonical.has(canonical)) {
        byCanonical.set(canonical, {
          code: raw,
          severity: raw === "Q6_ISSUER_REGULATED_RWA" ? "INFO" : "CRITICAL",
          message: "Flagged by Worker hygiene gate.",
        });
      }
    }
  }

  return HYGIENE_RULE_CATALOG.map((rule) => {
    const active = byCanonical.get(rule.code);
    return {
      canonicalCode: rule.code,
      rawCode: (active?.code ??
        (rule.code === "Q8_TRANSFER_FEE_OR_HOOK"
          ? "Q8_TRANSFER_FEE_OR_HOOK_WARN"
          : rule.code)) as RawHygieneFlagCode,
      shortCode: rule.shortCode,
      title: rule.title,
      severity: active?.severity ?? rule.severityDefault,
      message: active?.message ?? rule.workerRule,
      metric: active?.metric ?? null,
      triggered: Boolean(active),
      divergenceNote: rule.divergenceNote,
    };
  });
}

/** Sort OHLCV tuples strictly ascending by UNIX timestamp and reject malformed/non-positive bars. */
export function normalizeCandlesAscending(
  candles: readonly OhlcvCandleTuple[] | null | undefined
): OhlcvCandleTuple[] {
  if (!candles || candles.length === 0) return [];
  const valid = candles.filter(
    (c) =>
      Array.isArray(c) &&
      c.length >= 6 &&
      Number.isFinite(c[0]) &&
      Number.isFinite(c[1]) &&
      Number.isFinite(c[2]) &&
      Number.isFinite(c[3]) &&
      Number.isFinite(c[4]) &&
      Number.isFinite(c[5]) &&
      c[1] > 0 &&
      c[2] > 0 &&
      c[3] > 0 &&
      c[4] > 0
  );
  const copy = valid.map((c): OhlcvCandleTuple => [c[0], c[1], c[2], c[3], c[4], c[5]]);
  copy.sort((a, b) => a[0] - b[0]);
  return copy;
}

/** Normalize raw GeckoTerminal trade records from mainnet_golden_snapshot.json into PoolTrade[]. */
export function normalizeSnapshotTrades(
  rawList: readonly Record<string, unknown>[] | null | undefined
): PoolTrade[] {
  if (!rawList || rawList.length === 0) return [];
  return rawList.map((r) => {
    const kind = String(r.kind ?? "trade");
    const volUsd = Number(r.volume_usd ?? 0);
    const directPrice = r.price_usd !== undefined ? Number(r.price_usd) : Number.NaN;
    const priceFrom = Number(r.price_from_usd ?? 0);
    const priceTo = Number(r.price_to_usd ?? 0);
    const priceUsd = Number.isFinite(directPrice)
      ? directPrice
      : kind === "sell"
        ? priceFrom || priceTo
        : priceTo || priceFrom;
    return {
      block_number: Number(r.block_number ?? 0),
      block_timestamp: String(r.block_timestamp ?? ""),
      tx_hash: String(r.tx_hash ?? ""),
      kind,
      volume_usd: Number.isFinite(volUsd) ? volUsd : 0,
      price_usd: Number.isFinite(priceUsd) ? priceUsd : 0,
      from_amount: String(r.from_amount ?? r.from_token_amount ?? "0"),
      to_amount: String(r.to_amount ?? r.to_token_amount ?? "0"),
      trader: String(r.trader ?? r.tx_from_address ?? ""),
    };
  });
}
