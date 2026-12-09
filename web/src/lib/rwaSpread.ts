import { D } from "@tickproof/quant";
import type { RwaMarketRow } from "../api/types";

export type TokenizedStockIssuer =
  | "Backed Finance (xStocks)"
  | "Backed Finance (bStocks)"
  | "Ondo"
  | "Reality Protocol"
  | "Securitize"
  | "Other Issuer";

export interface AttributedRwaRow extends RwaMarketRow {
  issuer: TokenizedStockIssuer;
  underlyingTicker: string;
}

export interface CrossVenueSpreadRow {
  ticker: string;
  name: string;
  xStockPrice: number | null;
  xStockSymbol: string | null;
  bStockPrice: number | null;
  bStockSymbol: string | null;
  otherPrice: number | null;
  otherSymbol: string | null;
  otherIssuer: TokenizedStockIssuer | null;
  /** Unsigned cross-venue dispersion: (max - min) / min * 10,000 bps (BR-SYNTH-09). */
  spreadBps: number;
  /** Signed directional spread: (xStock - bStock) / bStock * 10,000 bps when both exist. */
  xVsBBps: number | null;
  /** Signed directional spread: (xStock - other) / other * 10,000 bps when both exist. */
  xVsOtherBps: number | null;
  venueCount: number;
}

const EXPLICIT_ISSUER_BY_ID: Record<string, TokenizedStockIssuer> = {
  "spacex-reality-protocol": "Reality Protocol",
  "securitize-corp": "Securitize",
  "circle-internet-group-ondo-tokenized-stock": "Ondo",
  "strategy-stretch-preferred-ondo-tokenized": "Ondo",
  "nvidia-ondo-tokenized-stock": "Ondo",
  "micron-technology-ondo-tokenized-stock": "Ondo",
  "alphabet-class-a-ondo-tokenized-stock": "Ondo",
  "tesla-ondo-tokenized-stock": "Ondo",
};

const UNDERLYING_TICKER_BY_ID: Record<string, string> = {
  "nvidia-xstock": "NVDA",
  "nvidia-bstocks": "NVDA",
  "nvidia-ondo-tokenized-stock": "NVDA",
  "circle-xstock": "CRCL",
  "circle-internet-group-bstock": "CRCL",
  "circle-internet-group-ondo-tokenized-stock": "CRCL",
  "spacex-xstocks": "SPACEX",
  "spacex-bstocks-tokenized-stock": "SPACEX",
  "spacex-reality-protocol": "SPACEX",
  "alphabet-xstock": "GOOGL",
  "alphabet-bstocks-tokenized-stock": "GOOGL",
  "alphabet-class-a-ondo-tokenized-stock": "GOOGL",
  "tesla-xstock": "TSLA",
  "tesla-ondo-tokenized-stock": "TSLA",
  "strategy-pp-variable-xstock": "STRC",
  "strategy-stretch-preferred-ondo-tokenized": "STRC",
  "intel-xstock": "INTC",
  "intel-tokenized-bstocks": "INTC",
  "micron-technology-bstock": "MU",
  "micron-technology-ondo-tokenized-stock": "MU",
  "nebius-bstocks-tokenized-stock": "NBIS",
  "securitize-corp": "SECZ",
  "sp500-xstock": "SPY",
  "nasdaq-xstock": "QQQ",
};

/**
 * Exact issuer attribution strictly satisfying BR-SYNTH-09:
 * - spacex-reality-protocol (rSPCx, $130.74) -> Reality Protocol (NEVER Ondo)
 * - securitize-corp (secz) -> Securitize
 * - remaining 6 *-ondo-* refs -> Ondo
 */
export function attributeRwaIssuer(row: RwaMarketRow): TokenizedStockIssuer {
  const idLower = row.id.toLowerCase();
  const explicit = EXPLICIT_ISSUER_BY_ID[idLower];
  if (explicit) return explicit;
  if (row.asset_class === "solana_xstock") return "Backed Finance (xStocks)";
  if (row.asset_class === "evm_bstock_ref") return "Backed Finance (bStocks)";
  if (idLower.includes("reality-protocol") || row.symbol.toLowerCase() === "rspcx") {
    return "Reality Protocol";
  }
  if (idLower.includes("securitize") || row.symbol.toLowerCase() === "secz") {
    return "Securitize";
  }
  if (idLower.includes("ondo") || row.name.toLowerCase().includes("ondo")) {
    return "Ondo";
  }
  return "Other Issuer";
}

export function inferUnderlyingTicker(row: RwaMarketRow): string {
  const mapped = UNDERLYING_TICKER_BY_ID[row.id.toLowerCase()];
  if (mapped) return mapped;
  const sym = row.symbol.toUpperCase();
  if (sym.endsWith("ON") && sym.length > 3) return sym.slice(0, -2);
  if ((sym.endsWith("X") || sym.endsWith("B")) && sym.length > 2) return sym.slice(0, -1);
  return sym;
}

export function attributeRwaRows(rows: readonly RwaMarketRow[]): AttributedRwaRow[] {
  return rows.map((row) => ({
    ...row,
    issuer: attributeRwaIssuer(row),
    underlyingTicker: inferUnderlyingTicker(row),
  }));
}

export function countOtherIssuers(rows: readonly RwaMarketRow[]): {
  ondo: number;
  realityProtocol: number;
  securitize: number;
  other: number;
} {
  let ondo = 0;
  let realityProtocol = 0;
  let securitize = 0;
  let other = 0;
  for (const r of rows) {
    const issuer = attributeRwaIssuer(r);
    if (issuer === "Ondo") ondo++;
    else if (issuer === "Reality Protocol") realityProtocol++;
    else if (issuer === "Securitize") securitize++;
    else other++;
  }
  return { ondo, realityProtocol, securitize, other };
}

/** Compute exact cross-venue dispersion bps: (max - min) / min * 10,000. */
export function computeUnsignedSpreadBps(prices: readonly number[]): number {
  const valid = prices.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length < 2) return 0;
  let minP = new D(valid[0]!);
  let maxP = new D(valid[0]!);
  for (let i = 1; i < valid.length; i++) {
    const d = new D(valid[i]!);
    if (d.lt(minP)) minP = d;
    if (d.gt(maxP)) maxP = d;
  }
  return maxP.minus(minP).div(minP).mul(10_000).toNumber();
}

/** Signed directional spread bps: (a - b) / b * 10,000. */
export function computeDirectionalSpreadBps(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return 0;
  return new D(a).minus(b).div(b).mul(10_000).toNumber();
}

const DISPLAY_NAMES: Record<string, string> = {
  NVDA: "NVIDIA",
  CRCL: "Circle Internet Group",
  SPACEX: "SpaceX (Private Equity Ref)",
  GOOGL: "Alphabet Class A",
  TSLA: "Tesla",
  STRC: "Strategy Stretch Preferred",
  INTC: "Intel",
  MU: "Micron Technology",
};

/** Pair matching tokenized stocks across Solana xStocks, EVM bStocks, and other issuers. */
export function buildCrossVenueSpreadMatrix(
  xstocks: readonly RwaMarketRow[],
  bstocks: readonly RwaMarketRow[],
  others: readonly RwaMarketRow[]
): CrossVenueSpreadRow[] {
  const groups = new Map<
    string,
    {
      x?: AttributedRwaRow;
      b?: AttributedRwaRow;
      o?: AttributedRwaRow;
    }
  >();

  for (const row of attributeRwaRows(xstocks)) {
    const g = groups.get(row.underlyingTicker) ?? {};
    if (!g.x) g.x = row;
    groups.set(row.underlyingTicker, g);
  }
  for (const row of attributeRwaRows(bstocks)) {
    const g = groups.get(row.underlyingTicker) ?? {};
    if (!g.b) g.b = row;
    groups.set(row.underlyingTicker, g);
  }
  for (const row of attributeRwaRows(others)) {
    const g = groups.get(row.underlyingTicker) ?? {};
    if (!g.o) g.o = row;
    groups.set(row.underlyingTicker, g);
  }

  const out: CrossVenueSpreadRow[] = [];
  for (const [ticker, g] of groups.entries()) {
    const prices: number[] = [];
    if (g.x && g.x.current_price > 0) prices.push(g.x.current_price);
    if (g.b && g.b.current_price > 0) prices.push(g.b.current_price);
    if (g.o && g.o.current_price > 0) prices.push(g.o.current_price);
    if (prices.length < 2) continue;

    out.push({
      ticker,
      name: DISPLAY_NAMES[ticker] ?? g.x?.name ?? g.b?.name ?? g.o?.name ?? ticker,
      xStockPrice: g.x?.current_price ?? null,
      xStockSymbol: g.x ? g.x.symbol.toUpperCase() : null,
      bStockPrice: g.b?.current_price ?? null,
      bStockSymbol: g.b ? g.b.symbol.toUpperCase() : null,
      otherPrice: g.o?.current_price ?? null,
      otherSymbol: g.o ? g.o.symbol.toUpperCase() : null,
      otherIssuer: g.o?.issuer ?? null,
      spreadBps: computeUnsignedSpreadBps(prices),
      xVsBBps: g.x && g.b ? computeDirectionalSpreadBps(g.x.current_price, g.b.current_price) : null,
      xVsOtherBps:
        g.x && g.o ? computeDirectionalSpreadBps(g.x.current_price, g.o.current_price) : null,
      venueCount: prices.length,
    });
  }

  return out.sort((a, b) => b.spreadBps - a.spreadBps);
}
