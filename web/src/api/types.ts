export type DataTierMode = "SNAPSHOT_REPLAY" | "LIVE" | "OFFLINE_BUNDLE";

export type ProvenanceMode = "LIVE" | "CACHED" | "SNAPSHOT_REPLAY" | "OFFLINE_BUNDLE";
export type CacheStatus = "HIT_L1" | "HIT_KV" | "HIT_EDGE" | "MISS" | "REPLAY" | "LOCAL";
export type CoinGeckoTier = "pro" | "demo" | "public";

export interface SourceRef {
  name: string;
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

export type RawHygieneFlagCode =
  | "Q1_ANCHOR_RESERVE_INFLATION"
  | "Q2_VOL_TVL_ANOMALY"
  | "Q3_IMMATURE_HIGH_TVL"
  | "Q4_LOW_UNIQUE_TRADERS"
  | "Q5_SINGLE_VAULT_SUPPLY_CONC"
  | "Q6_ISSUER_REGULATED_RWA"
  | "Q7_PAUSED_MINT_HALT"
  | "Q8_TRANSFER_FEE_OR_HOOK_WARN"
  | "Q8_HIGH_TRANSFER_FEE";

export type CanonicalHygieneFlagCode =
  | "Q1_ANCHOR_RESERVE_INFLATION"
  | "Q2_VOL_TVL_ANOMALY"
  | "Q3_IMMATURE_HIGH_TVL"
  | "Q4_LOW_UNIQUE_TRADERS"
  | "Q5_SINGLE_VAULT_SUPPLY_CONC"
  | "Q6_ISSUER_REGULATED_RWA"
  | "Q7_PAUSED_MINT_HALT"
  | "Q8_TRANSFER_FEE_OR_HOOK";

export interface HygieneFlag {
  code: RawHygieneFlagCode;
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
  transfer_fee_config: {
    tlv_type: 1;
    byte_length: number;
    transfer_fee_config_authority: string;
    withdraw_withheld_authority: string;
    withheld_amount: string;
    older_transfer_fee: TransferFeePeriod;
    newer_transfer_fee: TransferFeePeriod;
  } | null;
  permanent_delegate: {
    tlv_type: 12;
    byte_length: number;
    delegate: string;
  } | null;
  transfer_hook: {
    tlv_type: 14;
    byte_length: number;
    authority: string;
    program_id: string;
  } | null;
  scaled_ui_amount: {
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
  } | null;
  pausable: {
    tlv_type: 26;
    byte_length: 33;
    authority: string;
    paused: boolean;
  } | null;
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
  protocol_fee_bps_exact?: string;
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
  trade_fee_ppm: number | null;
  protocol_fee_ppm: number | null;
  fund_fee_ppm: number | null;
  protocol_fee_denom: number;
  net_lp_fee_bps: number | null;
  net_lp_fee_bps_exact: string | null;
  fee_config_complete?: boolean;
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
  hygiene_flags: RawHygieneFlagCode[];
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

export type OhlcvCandleTuple = [number, number, number, number, number, number];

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

export interface NyseSessionPayload {
  status: "OPEN" | "PRE_MARKET" | "AFTER_HOURS" | "WEEKEND_CLOSED";
  next_open_utc: string;
  closure_hours: number;
  session_closure_hours?: 0 | 17.5 | 65.5;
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

export interface HealthResponse {
  ok: boolean;
  service: string;
  cg_tier: string;
  cache_backend: string;
  timestamp_utc: string;
  captured_at_utc: string;
  solana_slot: number;
  snapshot_sha256: string;
  snapshot_source: string;
  actions_version: string;
}

export interface OverviewResponse {
  provenance: Provenance;
  spot_prices: Record<string, { usd?: number; usd_24h_change?: number } | number>;
  flagship_pools: PoolSummary[];
  rwa_markets: RwaMarketRow[];
  derivatives_summary: {
    total_rows: number;
    rwa_rows: number;
    sol_funding_spread_apr_pct: number | null;
    venues: DerivRow[];
  };
  snapshot_meta: {
    captured_at_utc: string;
    solana_slot: number;
    solana_epoch: number;
    sha256: string;
    source: string;
    schema_version: string;
  };
}

export interface CompareSpyxResponse {
  provenance: Provenance;
  pool_10bps: PoolDetail;
  pool_1bps: PoolDetail;
  ohlcv_10bps: {
    timeframe: string;
    candles: OhlcvCandleTuple[];
    clamp_note: string | null;
  };
  ohlcv_1bps: {
    timeframe: string;
    candles: OhlcvCandleTuple[];
    clamp_note: string | null;
  };
  spot_ref_usd: number;
}

export interface RwaMarketsResponse {
  provenance: Provenance;
  xstocks: RwaMarketRow[];
  bstocks_evm_refs: RwaMarketRow[];
  other_tokenized_stock_refs: RwaMarketRow[];
  nyse_session: NyseSessionPayload;
}

export interface DerivativesResponse {
  provenance: Provenance;
  rows: DerivRow[];
  exchanges: ExchangeRow[];
  rwa_row_count: number;
  total_row_count: number;
}

export interface ActionsJsonResponse {
  rules: Array<{ pathPattern: string; apiPath: string }>;
}

export interface PoolDetailResponse {
  provenance: Provenance;
  pool: PoolDetail;
}

export interface GoldenReplayDump {
  health: HealthResponse;
  overview: OverviewResponse;
  compare_spyx: CompareSpyxResponse;
  rwa_markets: RwaMarketsResponse;
  derivatives: DerivativesResponse;
  actions_json: ActionsJsonResponse;
  pools: Record<string, PoolDetailResponse>;
}

export interface GoldenSnapshotFixture {
  snapshot_sha256: string;
  schema_version: string;
  captured_at_utc: string;
  captured_epoch_ts: number;
  solana_rpc_context: {
    endpoint: string;
    slot: number;
    epoch: number;
    rent_exempt_lamports_165b: number;
    rent_exempt_lamports_175b: number;
  };
  sources: SourceRef[];
  warnings: string[];
  ohlcv_hour: Record<string, OhlcvCandleTuple[]>;
  ohlcv_day: Record<string, OhlcvCandleTuple[]>;
  trades: Record<string, Array<Record<string, unknown>>>;
}

export interface ActionGetPayload {
  type?: string;
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  error?: { message: string };
  links?: {
    actions: Array<{
      label: string;
      href: string;
      parameters?: Array<{ name: string; label?: string; required?: boolean }>;
    }>;
  };
}
