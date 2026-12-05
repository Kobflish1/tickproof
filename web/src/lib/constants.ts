import { BACKED_XSTOCKS_CATALOG, type BackedXstockMeta } from "@tickproof/quant";

export type NavTabId = "range" | "compare" | "rwa" | "firewall";

export const NAV_TABS: ReadonlyArray<{
  id: NavTabId;
  label: string;
  shortLabel: string;
  hash: string;
  subtitle: string;
}> = [
  {
    id: "range",
    label: "Range & LVR Planner",
    shortLabel: "Range & LVR",
    hash: "#range",
    subtitle: "CLMM/DLMM OHLCV replay, diluted fee share, Milionis LVR & single-tick impact"
  },
  {
    id: "compare",
    label: "Cross-Pool Compare",
    shortLabel: "Compare",
    hash: "#compare",
    subtitle: "SPYx/USDC 3-level yield trap, active-L sign flip & 400ms MMR slot arbitrage"
  },
  {
    id: "rwa",
    label: "RWA Basis & Hedge",
    shortLabel: "RWA & Hedge",
    hash: "#rwa",
    subtitle: "Token-2022 ScaledUiAmount basis, 65.5h NYSE gap-VaR & perp delta-hedge carry"
  },
  {
    id: "firewall",
    label: "Hygiene Firewall",
    shortLabel: "Firewall",
    hash: "#firewall",
    subtitle: "Q1–Q5 anti-spoofing verdict, TLV @166 inspector, Jupiter v1 guard & Actions v2.2.1 Blinks"
  }
] as const;

export const POOL_ADDRESSES = {
  SPYX_10BPS: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
  SPYX_1BPS: "4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw",
  NVDAX_10BPS: "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6",
  CRCLX_10BPS: "GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV",
  TSLAX_10BPS: "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF",
  QQQX_10BPS: "GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG",
  ORCA_SOL_USDC: "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE",
  METEORA_SOL_USDC: "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y",
  MONERO_SOL_SPOOF: "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp"
} as const;

export const ALL_FLAGSHIP_POOL_ADDRESSES: readonly string[] = [
  POOL_ADDRESSES.SPYX_10BPS,
  POOL_ADDRESSES.SPYX_1BPS,
  POOL_ADDRESSES.NVDAX_10BPS,
  POOL_ADDRESSES.CRCLX_10BPS,
  POOL_ADDRESSES.TSLAX_10BPS,
  POOL_ADDRESSES.QQQX_10BPS,
  POOL_ADDRESSES.ORCA_SOL_USDC,
  POOL_ADDRESSES.METEORA_SOL_USDC,
  POOL_ADDRESSES.MONERO_SOL_SPOOF
];

function canonicalXstock(symbol: string): BackedXstockMeta {
  const entry = Object.values(BACKED_XSTOCKS_CATALOG).find((m) => m.symbol === symbol);
  if (!entry) {
    throw new Error(`Missing canonical BACKED_XSTOCKS_CATALOG entry for ${symbol}`);
  }
  return entry;
}

function makeXstockPoolItem(symbol: string, poolAddress: string, hasDailyOhlcv: boolean) {
  const meta = canonicalXstock(symbol);
  return {
    symbol: meta.symbol,
    name: meta.name,
    poolAddress,
    mintAddress: meta.mint,
    coinGeckoId: meta.coinGeckoId,
    hasDailyOhlcv
  };
}

export const XSTOCK_POOL_LIST: ReadonlyArray<{
  symbol: string;
  name: string;
  poolAddress: string;
  mintAddress: string;
  coinGeckoId: string;
  hasDailyOhlcv: boolean;
}> = [
  makeXstockPoolItem("SPYx", POOL_ADDRESSES.SPYX_10BPS, true),
  makeXstockPoolItem("NVDAx", POOL_ADDRESSES.NVDAX_10BPS, true),
  makeXstockPoolItem("QQQx", POOL_ADDRESSES.QQQX_10BPS, true),
  makeXstockPoolItem("CRCLx", POOL_ADDRESSES.CRCLX_10BPS, true),
  makeXstockPoolItem("TSLAx", POOL_ADDRESSES.TSLAX_10BPS, true)
];

export const POOL_QUICK_LABELS: Record<
  string,
  { short: string; protocol: string; hint: string }
> = {
  [POOL_ADDRESSES.SPYX_10BPS]: {
    short: "SPYx / USDC · 10 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · 8.4 bps net LP"
  },
  [POOL_ADDRESSES.SPYX_1BPS]: {
    short: "SPYx / USDC · 1 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · 0.84 bps net LP"
  },
  [POOL_ADDRESSES.NVDAX_10BPS]: {
    short: "NVDAx / USDC · 10 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · ScaledUI m=1.0028"
  },
  [POOL_ADDRESSES.CRCLX_10BPS]: {
    short: "CRCLx / USDC · 10 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · 8.4 bps net LP"
  },
  [POOL_ADDRESSES.TSLAX_10BPS]: {
    short: "TSLAx / USDC · 10 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · 8.4 bps net LP"
  },
  [POOL_ADDRESSES.QQQX_10BPS]: {
    short: "QQQx / USDC · 10 bps",
    protocol: "Raydium CLMM",
    hint: "xStock · 8.4 bps net LP"
  },
  [POOL_ADDRESSES.ORCA_SOL_USDC]: {
    short: "SOL / USDC · 4 bps",
    protocol: "Orca Whirlpool",
    hint: "653B · 3.48 bps net LP"
  },
  [POOL_ADDRESSES.METEORA_SOL_USDC]: {
    short: "SOL / USDC · DLMM bin10",
    protocol: "Meteora DLMM",
    hint: "904B · dynamic variable fee"
  },
  [POOL_ADDRESSES.MONERO_SOL_SPOOF]: {
    short: "MONERO / SOL · SPOOF",
    protocol: "Raydium CLMM",
    hint: "QUARANTINED · $1.78B fake TVL"
  }
};

/**
 * Valid Base58 demo Solana public key for unsigned Blink memo tx previews
 * when no browser wallet extension is connected (0 principal touched; receive-only).
 */
export const DEFAULT_DEMO_SIGNER_PUBKEY = "11111111111111111111111111111112";

/**
 * Verified empirical benchmark anchor from Pass 1 blueprint dossier (`2026-12-05T13:51Z`),
 * referenced transparently alongside live/current API values in SPYx/USDC comparator.
 */
export const SPYX_BENCHMARK_1351Z = {
  capturedAtUtc: "2026-12-05T13:51:00Z",
  depositUsd: 10_000,
  sa: 26.5,
  sb: 27.5,
  sigmaAnnual: 0.18,
  pool10: {
    tvlUsd: 1_929_000,
    vol24hUsd: 535_500,
    activeLRaw: "4280975837197",
    spotUsd: 730.705006,
    netLpFeeBps: 8.4,
    grossFeeBps: 10,
    dailyNetFeeUsd: 449.82,
    netAprLiveSpotPct: 15.7,
    netAprCommonS0Pct: 15.74,
    breakEvenSigmaPct: 23.55,
    mmrPTrade400ms: 0.01413
  },
  pool1: {
    tvlUsd: 239_400,
    vol24hUsd: 2_633_000,
    activeLRaw: "3791045828739",
    spotUsd: 730.272935,
    netLpFeeBps: 0.84,
    grossFeeBps: 1,
    dailyNetFeeUsd: 221.172,
    netAprLiveSpotPct: -1.16,
    netAprCommonS0Pct: -1.14,
    breakEvenSigmaPct: 17.52,
    mmrPTrade400ms: 0.12537
  },
  volTvlRatio: 39.62,
  feeTvlRatio: 3.96,
  yieldPerLRatio: 1.801,
  mmrRatio: 8.8716
} as const;

export const TOKEN2022_TLV_NAMES: Record<number, { name: string; bytesHint: string; role: string }> = {
  1: { name: "TransferFeeConfig", bytesHint: "108B", role: "Epoch-gated transfer fee bps & max cap" },
  3: { name: "MintCloseAuthority", bytesHint: "32B", role: "Authority allowed to close zero-supply mint" },
  4: { name: "ConfidentialTransferMint", bytesHint: "65B", role: "ZK ElGamal confidential transfer mint configuration" },
  6: { name: "DefaultAccountState", bytesHint: "1B", role: "Default freeze state for new token accounts" },
  12: { name: "PermanentDelegate", bytesHint: "32B", role: "Regulated issuer delegate (transfer/burn authority)" },
  14: { name: "TransferHook", bytesHint: "64B", role: "Custom program hook evaluated on transfers" },
  18: { name: "MetadataPointer", bytesHint: "64B", role: "On-chain pointer to TokenMetadata account" },
  19: { name: "TokenMetadata", bytesHint: "var", role: "Embedded token name, symbol & URI" },
  25: { name: "ScaledUiAmountConfig", bytesHint: "56B", role: "Active/scheduled UI dividend & split multiplier" },
  26: { name: "PausableConfig", bytesHint: "33B", role: "Emergency issuer transfer/mint pause switch" }
};

export const OFFICIAL_ATTRIBUTION = {
  coingeckoText: "Powered by CoinGecko API",
  coingeckoUrl: "https://www.coingecko.com/en/api/",
  geckoTerminalText: "On-chain data provided by GeckoTerminal",
  geckoTerminalUrl: "https://www.geckoterminal.com/",
  solanaRpcText: "Solana Mainnet RPC",
  solanaRpcUrl: "https://solana.com/docs/rpc",
  jupiterText: "Jupiter Swap API v1",
  jupiterUrl: "https://dev.jup.ag/docs/swap-api"
} as const;

export const EQUITY_COMMODITY_PERP_SYMBOLS = new Set([
  "XAU",
  "XAG",
  "NVDA",
  "GOOGL",
  "GOOG",
  "AAPL",
  "TSLA",
  "SPY",
  "QQQ",
  "AMZN",
  "META",
  "MSFT",
  "MSTR",
  "COIN",
  "CRCL",
  "HOOD"
]);
