export type CoinGeckoTier = "pro" | "demo" | "public";
export type ProvenanceMode = "LIVE" | "CACHED" | "SNAPSHOT_REPLAY";
export type CacheStatus = "HIT_L1" | "HIT_KV" | "HIT_EDGE" | "MISS" | "REPLAY";

export type SourceName =
  | "CoinGecko API"
  | "GeckoTerminal"
  | "Solana Mainnet RPC"
  | "Jupiter Swap API v1";

export interface SourceRef {
  name: SourceName;
  endpoint: string;
  url: string;
}

export interface Provenance {
  mode: ProvenanceMode;
  cg_tier: CoinGeckoTier;
  cache_status: CacheStatus;
  captured_at_utc: string;
  fetched_at_utc: string;
  snapshot_sha256: string | null;
  sources: SourceRef[];
  warnings: string[];
}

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
  | "Q8_TRANSFER_FEE_OR_HOOK_WARN"
  | "Q8_HIGH_TRANSFER_FEE";

export interface HygieneFlag {
  code: HygieneFlagCode;
  severity: "CRITICAL" | "HALT" | "INFO" | "WARN";
  message: string;
  metric?: number | string | null;
}

export interface HygieneResult {
  status: HygieneStatus;
  tradable: boolean;
  both_ref_priced: boolean;
  reference_ts_utc: string;
  age_days: number | null;
  trusted_tvl_usd: number | null;
  reported_tvl_usd: number;
  inflation_ratio: number | null;
  vol_to_tvl_24h: number | null;
  non_anchor_vault_supply_share: number | null;
  unique_traders_24h: number | null;
  is_reversed_orientation: boolean;
  is_allowlisted_xstock: boolean;
  allowlisted_symbols: string[];
  flags: HygieneFlag[];
  summary: string;
}

export interface TransferFeePeriod {
  epoch: string;
  maximum_fee: string;
  transfer_fee_basis_points: number;
}

export interface Token2022TransferFeeConfig {
  tlv_type: 1;
  byte_length: number;
  transfer_fee_config_authority: string;
  withdraw_withheld_authority: string;
  withheld_amount: string;
  older_transfer_fee: TransferFeePeriod;
  newer_transfer_fee: TransferFeePeriod;
}

export interface Token2022PermanentDelegate {
  tlv_type: 12;
  byte_length: number;
  delegate: string;
}

export interface Token2022TransferHook {
  tlv_type: 14;
  byte_length: number;
  authority: string;
  program_id: string;
}

export interface Token2022ScaledUiAmountConfig {
  tlv_type: 25;
  byte_length: 56;
  authority: string;
  multiplier: number;
  new_multiplier_effective_timestamp: string;
  new_multiplier: number;
  active_multiplier: number;
  phantom_premium_bps: number;
  reference_ts_sec: number;
  disclosure: string;
}

export interface Token2022PausableConfig {
  tlv_type: 26;
  byte_length: 33;
  authority: string;
  paused: boolean;
}

export interface Token2022MintInfo {
  mint: string;
  owner_program: string;
  is_token_2022: boolean;
  byte_length: number;
  mint_authority: string | null;
  freeze_authority: string | null;
  supply_raw: string;
  decimals: number;
  is_initialized: boolean;
  account_type_at_165: number | null;
  tlv_offset: number | null;
  all_tlv_types: number[];
  transfer_fee_config: Token2022TransferFeeConfig | null;
  permanent_delegate: Token2022PermanentDelegate | null;
  transfer_hook: Token2022TransferHook | null;
  scaled_ui_amount: Token2022ScaledUiAmountConfig | null;
  pausable: Token2022PausableConfig | null;
}

export type PoolProtocol = "raydium_clmm" | "orca_whirlpool" | "meteora_dlmm" | "unknown";

export interface MeteoraDlmmExtra {
  base_factor: number;
  filter_period: number;
  decay_period: number;
  reduction_factor: number;
  variable_fee_control: number;
  max_volatility_accumulator: number;
  min_bin_id: number;
  max_bin_id: number;
  protocol_share_bps: number;
  base_fee_power_factor: number;
  volatility_accumulator: number;
  volatility_accumulator_decayed: number;
  volatility_reference: number;
  index_reference: number;
  last_update_timestamp: string;
  active_id: number;
  bin_step: number;
  pair_type: number;
  status: number;
  base_fee_bps: number;
  variable_fee_bps_raw: number;
  variable_fee_bps_decayed: number;
  total_fee_bps_decayed: number;
  net_lp_fee_bps_exact: string;
}

export interface RpcPoolState {
  protocol: PoolProtocol;
  program_id: string;
  discriminator_hex: string;
  account_bytes: number;
  amm_config: string | null;
  sqrt_price_x64: string;
  active_liquidity_raw: string;
  tick_current: number;
  tick_spacing: number;
  trade_fee_ppm: number;
  protocol_fee_ppm: number;
  fund_fee_ppm: number;
  protocol_fee_denom: number;
  net_lp_fee_bps: number;
  net_lp_fee_bps_exact: string;
  fee_disclosure: string;
  mint0: string;
  mint1: string;
  dec0: number;
  dec1: number;
  vault0: string | null;
  vault1: string | null;
  vault0_raw: string | null;
  vault1_raw: string | null;
  token2022_mint0: Token2022MintInfo | null;
  token2022_mint1: Token2022MintInfo | null;
  implied_raw_price_0_in_1: number | null;
  implied_ui_price_0_in_1: number | null;
  is_reversed_orientation: boolean;
  constant_active_l_disclosure: string;
  meteora_dlmm?: MeteoraDlmmExtra | null;
  slot?: number | null;
}

export interface PoolTokenMeta {
  address: string;
  symbol: string;
  name: string;
  decimals: number | null;
  coingecko_coin_id: string | null;
  ref_price_usd: number | null;
}

export interface PoolSummary {
  address: string;
  label: string;
  dex_id: string;
  dex_name: string;
  base_token: PoolTokenMeta;
  quote_token: PoolTokenMeta;
  price_usd: number;
  ui_adjusted_price_usd: number | null;
  reserve_in_usd: number;
  volume_24h_usd: number;
  vol_to_tvl_24h: number;
  fee_bps_gross: number | null;
  net_lp_fee_bps: number | null;
  price_change_24h_pct: number | null;
  created_at_utc: string | null;
  transactions_24h: {
    buys: number;
    sells: number;
    buyers: number | null;
    sellers: number | null;
    unique_traders?: number | null;
  } | null;
  hygiene_status: HygieneStatus;
  hygiene_flags: HygieneFlagCode[];
  scaled_ui_multiplier: number | null;
  is_flagship: boolean;
  category: "xstock" | "crypto" | "spoof_demo";
}

export interface PoolDetail extends PoolSummary {
  gt_pool_fee_percentage: number | null;
  fdv_usd: number | null;
  market_cap_usd: number | null;
  rpc_state: RpcPoolState | null;
  hygiene: HygieneResult;
  cg_spot_ref_usd: number | null;
  raw_basis_bps: number | null;
  true_ui_basis_bps: number | null;
  phantom_basis_bps: number | null;
  ata_rent_lamports?: {
    spl_165b: number;
    token2022_175b: number;
    source: "rpc_live" | "mainnet_reference";
  };
}

export type OhlcvCandle = [number, number, number, number, number, number];

export interface PoolTrade {
  block_number: number;
  block_timestamp: string;
  tx_hash: string;
  kind: "buy" | "sell" | string;
  volume_usd: number;
  price_usd: number;
  from_amount: string;
  to_amount: string;
  trader: string;
}

export interface RwaMarketRow {
  id: string;
  symbol: string;
  name: string;
  current_price: number;
  market_cap: number | null;
  total_volume: number | null;
  price_change_percentage_24h: number | null;
  last_updated: string | null;
  asset_class: "solana_xstock" | "evm_bstock_ref" | "other_tokenized_stock";
  chain_label: string;
  solana_mint: string | null;
  in_solana_allowlist: boolean;
  source_category: string;
}

export interface NyseSession {
  status: "OPEN" | "PRE_MARKET" | "AFTER_HOURS" | "WEEKEND_CLOSED";
  next_open_utc: string;
  closure_hours: number;
  session_closure_hours?: number;
  et_time_label?: string;
}

export interface DerivRow {
  market: string;
  exchange_id: string;
  symbol: string;
  index_id: string | null;
  coin_id: string | null;
  rwa_id: string | null;
  is_rwa_ref?: boolean;
  contract_type: string;
  price: number;
  index: number | null;
  basis_pct: number | null;
  spread_pct: number | null;
  funding_rate_pct: number | null;
  funding_rate_decimal: number | null;
  funding_interval_hours: number | null;
  cadence_mapped: boolean;
  simple_apr_pct: number | null;
  compounded_apy_pct: number | null;
  open_interest_usd: number | null;
  volume_24h_usd: number | null;
  last_traded_at: number | null;
  expired_at: number | null;
}

export interface ExchangeRow {
  id: string;
  name: string;
  open_interest_btc: number | null;
  trade_volume_24h_btc: number | null;
  number_of_perpetual_pairs: number | null;
  number_of_futures_pairs: number | null;
  funding_interval_hours: number | null;
  cadence_mapped: boolean;
}

/* Endpoint response payloads matching worker/src/index.ts */
export interface HealthResponse {
  ok: boolean;
  service: string;
  cg_tier: CoinGeckoTier;
  cache_backend: string;
  timestamp_utc: string;
  snapshot_sha256: string | null;
  snapshot_source?: string;
  actions_version?: string;
}

export interface OverviewResponse {
  provenance: Provenance;
  spot_prices: Record<string, number>;
  flagship_pools: PoolSummary[];
  rwa_markets: RwaMarketRow[];
  derivatives_summary: {
    total_rows: number;
    rwa_rows: number;
    sol_funding_spread_apr_pct: number;
    venues: DerivRow[];
  };
  snapshot_meta: {
    captured_at_utc: string;
    sha256: string;
    source: string;
    schema_version: string;
    solana_slot?: number | null;
  };
}

export interface PoolDetailResponse {
  provenance: Provenance;
  pool: PoolDetail;
}

export interface OhlcvResponse {
  provenance: Provenance;
  pool_address: string;
  timeframe: "hour" | "day";
  candles: OhlcvCandle[];
  clamp_note: string | null;
}

export interface TradesResponse {
  provenance: Provenance;
  pool_address: string;
  trades: PoolTrade[];
}

export interface CompareSpyxResponse {
  provenance: Provenance;
  pool_10bps: PoolDetail;
  pool_1bps: PoolDetail;
  ohlcv_10bps: {
    timeframe: "hour";
    candles: OhlcvCandle[];
    clamp_note: string | null;
  };
  ohlcv_1bps: {
    timeframe: "hour";
    candles: OhlcvCandle[];
    clamp_note: string | null;
  };
  spot_ref_usd: number;
}

export interface RwaMarketsResponse {
  provenance: Provenance;
  xstocks: RwaMarketRow[];
  bstocks_evm_refs: RwaMarketRow[];
  other_tokenized_stock_refs?: RwaMarketRow[];
  nyse_session: NyseSession;
}

export interface DerivativesResponse {
  provenance: Provenance;
  rows: DerivRow[];
  exchanges: ExchangeRow[];
  rwa_row_count: number;
  total_row_count: number;
}

export interface JupiterQuoteObject {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: string;
  slippageBps?: number;
  priceImpactPct: string;
  routePlan?: Array<{
    swapInfo?: {
      ammKey?: string;
      label?: string;
      inputMint?: string;
      outputMint?: string;
      inAmount?: string;
      outAmount?: string;
      feeAmount?: string;
      feeMint?: string;
    };
    percent?: number;
  }>;
  contextSlot?: number;
  timeTaken?: number;
}

export interface JupiterQuoteApiResponse {
  provenance: Provenance;
  quote: JupiterQuoteObject;
  price_impact_bps: number;
  price_impact_bps_exact?: string;
  api_host: string;
}

export interface ActionsManifestResponse {
  rules: Array<{ pathPattern: string; apiPath: string }>;
}

export interface ActionGetMetadata {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  error?: { message: string };
  links?: {
    actions: Array<{
      type: "transaction";
      label: string;
      href: string;
      parameters?: Array<{ name: string; label: string; required?: boolean }>;
    }>;
  };
}

export interface ActionAttestPostResponse {
  type: "transaction";
  transaction: string;
  message: string;
  memo: string;
  memo_bytes: number;
  receipt_sha256: string;
  server_pool_receipt_sha256?: string;
  attestation_scope?: "view_receipt" | "pool_state";
  cluster: "devnet" | "mainnet";
  blockhash_source: "rpc_live" | "offline_fallback";
}

export interface ActionGuardSwapPostResponse {
  type: "transaction";
  transaction: string;
  message: string;
  price_impact_bps: number;
  price_impact_bps_exact: string;
  api_host: string;
  last_valid_block_height: number | null;
}

export interface ApiErrorBody {
  error: string;
  message: string;
  hygiene_status?: HygieneStatus;
  flags?: HygieneFlagCode[];
}

export interface ReceiptDraft {
  title: string;
  subtitle: string;
  poolAddress: string;
  poolLabel: string;
  hygieneStatus: HygieneStatus;
  payload: Record<string, unknown>;
}
