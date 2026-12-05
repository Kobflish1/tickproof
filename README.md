# TickProof

> **Exact fee tiers. Dividend-adjusted basis. Zero spoofed TVL.**
>
> Deterministic `Decimal(prec=50)` Solana CLMM/DLMM LP Fee-vs-LVR, Token-2022 `ScaledUiAmount` RWA `xStocks` Basis, Perpetual Delta-Hedge, and Anti-Spoofing Pool Hygiene Terminal — powered by the CoinGecko API.

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](./LICENSE)
[![Quant Parity](https://img.shields.io/badge/TS%E2%86%94Python_Oracle-107%2F107_(diff%3D0)-14B8A6.svg)](#verification-summary)
[![Test Suite](https://img.shields.io/badge/Tests-229%2F229_PASS-14B8A6.svg)](#verification-summary)
[![Solana Actions](https://img.shields.io/badge/Solana_Actions-v2.2.1_(sRFC_31)-F59E0B.svg)](https://tickproof-edge.pulsepm-actions.workers.dev/actions.json)
[![Playwright QA](https://img.shields.io/badge/Visual_QA-1440x900_%2B_390x844_PASS-38BDF8.svg)](#verification-summary)

---

## Live Deployment

| Surface | Live URL |
|---|---|
| **Live Web Terminal (SPA)** | **https://kobflish1.github.io/tickproof/** |
| **Live Edge Worker & Solana Actions API** | **https://tickproof-edge.pulsepm-actions.workers.dev** |
| **Origin-Root `actions.json` Manifest** | **https://tickproof-edge.pulsepm-actions.workers.dev/actions.json** |
| **Edge Health Endpoint** | **https://tickproof-edge.pulsepm-actions.workers.dev/api/v1/health** |
| **Source Repository** | **https://github.com/Kobflish1/tickproof** |

- **Zero API keys in browser**: All browser requests route exclusively through the anti-429 edge proxy (`tickproof-edge` Cloudflare Worker — Version `214f87ee-7ad8-4c3d-b0ae-7fc513b1331b`, `475.02 KiB` raw / `158.49 KiB` gzip, KV `CACHE_KV` = `beb78b1f327e430687735ad00c527c39` — or zero-account `local-proxy/server.mjs`).
- **Honest provenance**: Every `/api/v1/*` response stamps `LIVE`, `CACHED`, or `SNAPSHOT_REPLAY` with exact `captured_at_utc`, Solana context slot (`477,834,446`), and JCS SHA-256 digest (`956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`), cryptographically verified at build time in `gen_snapshot_data.mjs` and at runtime in `verifyAndLoadExternalSnapshot`.
- **Focused 4-view architecture**: Zero opaque `0–100` composite screener scores — every verdict is backed by discrete deterministic rule flags (`Q1`–`Q8`) and exact 50-digit math.

---

## Terminal Screenshots (`1440×900 @ 2x` Desktop + `390×844 @ 2x` Mobile)

### 1. Range & LVR Replay Planner (`#range`)
*Multi-AMM pool selector (Raydium CLMM, Orca Whirlpool, Meteora DLMM exact `9.324522 bps`, quarantined `MONERO/SOL` lock), diluted LP fee accrual vs Milionis continuous LVR, impermanent loss, break-even `σ`, and cumulative equity decomposition.*

![TickProof Range and LVR Replay Planner](docs/screenshots/01_range_lvr_desktop.png)

### 2. Same-Pair 3-Level Yield Trap & Sign Flip Comparator (`#compare`)
*Exposes how naive DEX screeners rank `SPYx/USDC (1 bps)` ~40× higher while true active-`L` math and Milionis LVR produce a full net APR sign flip, paired with 400ms Solana slot arbitrage `P_trade` (`8.87×`) and swap execution crossover `Q*`.*

![TickProof SPYx USDC 3-Level Yield Trap Comparator](docs/screenshots/02_cross_pool_compare_desktop.png)

### 3. 24/7 `xStocks` `ScaledUiAmount` Basis, Weekend Gap-VaR & Perp Hedge (`#rwa`)
*Decomposes Token-2022 `ScaledUiAmount` (`TLV 25`) phantom dividend/split basis across all 5 flagship Solana `xStocks`, verifies raw-vs-UI USD invariance (`|diff| = 0`), measures 65.5h NYSE weekend Gap-VaR/CVaR (`N_daily = 179`, `N_wknd = 25`), isolates EVM `bStocks` spot references, and calculates perp delta-hedge carry + Whalley-Wilmott rebalance bands.*

![TickProof 24/7 xStocks Basis and Weekend Gap-VaR Desk](docs/screenshots/03_rwa_basis_hedge_desktop.png)

### 4. Pool Hygiene Firewall, TLV `@166` Inspector & Blink Execution Guard (`#firewall`)
*Quarantines `MONERO/SOL` (`$1.776B` reported TVL backed by `3.991 SOL` = `$217.31` 1× → `$434.63` 2× anchor, `4.09M×` inflation, `unique_traders = 8`, null mint/freeze authorities!) in Row 1 above the fold while keeping Orca `SOL/USDC` and Meteora DLMM `SOL/USDC` `VERIFIED` (`0%` false positives), plus synthetic `SPYx TLV 26 Pause` simulation, Token-2022 byte inspector (`ConfidentialTransferMint` TLV `4`), Jupiter Swap API v1 pre-trade guard, and Solana Actions v2.2.1 Blink builder.*

![TickProof Hygiene Firewall and 9-Pool Scorecard](docs/screenshots/04_hygiene_firewall_desktop.png)

### 5. Deterministic RFC-8785 JCS Risk Receipt & Unsigned `86B` SPL Memo v2 Blink (`ReceiptDrawer`)
*Live WebCrypto SHA-256 digest, canonical sorted-key JCS JSON export, dynamic `TextEncoder` `86 / 86 B` SPL Memo v2 payload (`TICKPROOF:v1:<64hex>:<8prefix>`), and live unsigned `solana:devnet` transaction returned from `POST /api/actions/attest/:pool` with verified `✓ Memo SHA-256 matches JCS receipt` (`scope: view_receipt`) parity.*

![TickProof RFC-8785 JCS Risk Receipt Drawer and Unsigned Blink Memo TX](docs/screenshots/05_receipt_drawer_desktop.png)

<details>
<summary><strong>Mobile Responsive Preview (`390×844 @ 2x`, 0px horizontal overflow across all 4 tabs)</strong></summary>

![TickProof Mobile 390x844 Cross-Pool Comparator](docs/screenshots/06_mobile_390_compare.png)

</details>

---

## Four Live Mainnet Empirical Proofs

All figures below are anchored strictly to verified Solana Mainnet RPC binary captures and CoinGecko/GeckoTerminal snapshots (canonical golden snapshot captured `2026-12-05T15:53:01Z`, context slot **`477,834,446`**, epoch `1106`, JCS SHA-256 **`956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`** — cryptographically verified at build time in `gen_snapshot_data.mjs` and runtime in `verifyAndLoadExternalSnapshot`; zero fabricated numbers). Snapshot RPC provenance spans context slot `477,834,446` through batched `getMultipleAccounts` (`<= 10` accounts/call) reads at slots **`477,834,448..477,834,456`** (pool states `@477,834,448`, Raydium `AmmConfig`s `@477,834,450`, token vaults `@477,834,450` / `@477,834,453`, and mints `@477,834,456`).

### Proof 1 — `SPYx / USDC` 3-Level Yield Trap & Full Net APR Sign Flip
Comparing two live Raydium CLMM pools for the **exact same pair** (`SPYx/USDC`):
- **Pool #1 (`10 bps` tier, `8.40 bps` net LP):** `6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE` (`AmmConfig DrdecJVzkaRsf1TQu1g7iFncaokikVTHqpzPjenjRySY`)
- **Pool #2 (`1 bps` tier, `0.84 bps` net LP):** `4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw` (`AmmConfig 9iFER3bpjf1PTTCQCfTRu17EJgvsxo9pVyA9QWwEuX4x`)

| Evaluation Level | Reference Benchmark (`13:51Z`, `$10k`, `[26.5, 27.5]`, `σ=18%`) | Golden Snapshot (`15:53Z` slot `477,834,446`, `$10k`, `±3.7%`, `σ=18%`) | Diagnostic |
|---|---|---|---|
| **Level 0 · Naive `Vol / TVL`** | 1 bps looks **`39.62×`** higher (`11.00×` vs `0.28×`) | 1 bps looks **`40.50×`** higher (`7.92×` vs `0.20×`) | Screener trap (ignores 10× fee gap & active `L`) |
| **Level 1 · Fee-Adjusted `Gross / TVL`** | 1 bps still looks **`3.96×`** higher | 1 bps still looks **`4.05×`** higher (`24.3%` vs `6.0%`) | Still divides by inactive TVL |
| **Level 2 · Actual Active-`L` Yield** | **Flips:** 10 bps wins **`1.801×`** | **Flips:** 10 bps wins **`1.748×`** (`26.39%` vs `15.05%`) | Decoded `active_liquidity_raw` (`4.35T` vs `3.79T`) |
| **Level 3 · Net APR after Milionis LVR** | **`+15.70%` vs `-1.16%`** (`+15.74%` vs `-1.14%` at `s₀=27`) | **`+4.31%` vs `-7.03%`** | **Full sign flip** |
| **400ms Slot Arbitrage (`MMR P_trade`)** | **`8.87×`** more frequent (`0.12537` vs `0.01413`) | **`8.87×`** more frequent against 1 bps LPs | Theorem 1 (Milionis–Moallemi–Roughgarden) |
| **Break-Even `σ` / Swap Crossover** | `23.55%` vs `17.52%` break-even `σ` | Swap crossover `Q* ≈ $70.6K`* | Explains trader vs LP divergence |

*\*Single-tick crossover disclosure: `Q* ≈ $70.6K` is a constant-`L` active-curve extrapolation; immediate next-tick depth at slot `477,834,448` is **`$132.20`** on the `1 bps` pool and **`$745.04`** on the `10 bps` pool (`TickArray` PDAs are not traversed).*

### Proof 2 — Token-2022 `ScaledUiAmount` (`TLV 25`) Dividend-Adjusted RWA Basis
Backed Finance Solana `xStocks` carry SPL Token-2022 extensions starting at byte `@166`, including **TLV Type `4` (`ConfidentialTransferMint`, `65B`, live on all 5 flagship Backed `xStocks`)**, **TLV Type `25` (`ScaledUiAmountConfig`, `56B`)**, and **TLV Type `26` (`PausableConfig`, `33B`)** (with TLV Type `3` mapped distinctly as `MintCloseAuthority`, `32B`). Comparing unscaled AMM prices against CoinGecko USD spot creates phantom dividend basis; multiplying pre-scaled RPC `uiAmount` double-counts vault USD:
- **`NVDAx`** (mint `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`, pool `49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6`): `m_active = 1.0028200945446666` (**`+28.20 bps`**). At slot `477,834,446`, `NVDAx/USDC` appears **`+20.30 bps`** rich raw (`$132.518` vs CoinGecko `$132.250`) yet flips to **`-7.88 bps`** true UI basis (`$132.146`, inside 20 bps round-trip fees); in the `13:51Z` capture, `+40.13 bps` raw collapses to `+11.90 bps` true UI basis. Prevents **`+$5,613.33`** naive vault inflation.
- **`SPYx`** (mint `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W`, 10 bps pool `6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE`, 1 bps pool `4pCZCVEiYyT4efNdXUdL2tJF8VGMgiMXrZWq6FiNXhRw`): `m_active = 1.007474126658766` (**`+74.74 bps`**). Prevents **`+$7,160.58`** naive double-count vault error (`1,309.514645` raw vs `1,319.302123` UI floor at slot `477,834,446`).
- **`QQQx`** (mint `Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ`, pool `GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG`, `168h` snapshot candles + live `180d` daily OHLCV fetch enabled): `m_active = 1.0034560758968376` (**`+34.56 bps`**).
- **`CRCLx`** (mint `XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1`, pool `GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV`, `m_active = 1.0`) & **`TSLAx`** (mint `XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB`, pool `8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF`, `m_active = 1.0`).
- **Exact `ScaledUiAmount` USD invariance vs SPL `u64` floor truncation dust (`Decimal(prec=50)`):**
  - Exact identity: **`raw_u64 × P_raw == ui_exact × P_ui`** where `ui_exact = raw_u64 × m` (**`|diff_exact| = 0`**).
  - SPL RPC `u64` floor truncation dust (`usdFromRaw - usdFromUiFloored`):
    - Using **GeckoTerminal `base_token_price_usd`**: `NVDAx` = **`$0.000001266366749`** (crosses half-cent `.705`: `$1,990,476.705000...` vs `$1,990,476.704998...`), `SPYx 10 bps` = **`$0.000006145809417`**, `SPYx 1 bps` = **`$0.000005330575945`**.
    - Using **golden-snapshot RPC `sqrtPriceX64` implied raw price**: `NVDAx` = **`$0.000001264314582`**, `SPYx 10 bps` = **`$0.000006125572201`**, `SPYx 1 bps` = **`$0.000005318774604`**.
- **Strict chain/issuer separation**: **25** Solana Token-2022 `xStocks` are strictly segregated from **7** EVM `bStocks` cross-venue spot references and **8** other tokenized stock references.
- **65.5h NYSE Weekend Gap-VaR & CVaR**: Computed over **180 daily candles** (`N_daily = 179`, `N_wknd = 25` Friday→Monday closures, exact `√(65.5/24) = 1.6520×` scaling — never sample-starved 7d hourly candles), paired with `/api/v3/derivatives` simple APR + compounded APY funding carry (boundary-safe `1h`/`4h`/`8h` cadence lookup with `kraken_futures = 1h`, `paradex = 8h`; classifies **`17/100` live RWA rows** via `EQUITY_COMMODITY_PERP_SYMBOLS` even when `rwa_id` is omitted, **`5`** in golden snapshot replay) and corrected Whalley-Wilmott rebalance bands (`H = ((3/2)·k·S·Γ²/λ)^(1/3)`).

### Proof 3 — Anti-Spoofing Pool Hygiene Firewall (`0%` False Positives)
Deterministic precedence hierarchy: `QUARANTINED > PAUSED_MINT_HALT > ISSUER_REGULATED_RWA > WARN > VERIFIED`.
- **`MONERO / SOL`** (`EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp`, reversed `mint0 = WSOL`, **null mint & freeze authorities** defeating naive rug checkers): reports **`$1,776,460,783.52`** (`$1.776B`) TVL backed by only **`3.991070538 SOL`** (**`$217.31`** 1× SOL vault → **`$434.63`** 2× anchor at `$54.45/SOL` → **`4.09M×`** inflation), **`transactions.h24.unique_traders = 8`** (`Q4_LOW_UNIQUE_TRADERS` = **`CRITICAL <= 10`**), and **`99.8154%`** single-vault token supply share → **`QUARANTINED`** (`Q1`–`Q5`, sorted first in the scorecard above the fold).
- **Orca `SOL / USDC` (`4 bps`)** (`Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE`, `$12.84M` TVL) & **Meteora DLMM `SOL / USDC` (`bin10`)** (`BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y`, `$2.28M` TVL): dual-side trusted CoinGecko reference valuation (`both_ref_priced = true`) → **`VERIFIED`** (`0` false positives on asymmetric concentrated vaults!).
- **Backed `xStocks` pools**: Classified **`ISSUER_REGULATED_RWA`** (`Q6`), never false-quarantined for regulated permanent delegate / freeze authority.
- **Interactive `TLV 26` Pause Simulator**: Flipping `Simulate SPYx TLV 26 Pause` escalates both `SPYx` pools deterministically to **`PAUSED_MINT_HALT`** and blocks quote routing fail-closed.

### Proof 4 — Exact Pure-`BigInt` Multi-AMM Fee Decoders & 50-Digit Oracle Parity
Zero `float64` truncation on Solana `u64`/`u128` integers (`sqrtPriceX64`, `active_liquidity_raw`, vault balances):
- **Raydium CLMM** `PoolState` (`1544B`, `f7ede3f5d7c3de46`) + `AmmConfig` (`117B`, `daf42168cbcb2b6f`), `tick_spacing` decoded at **`AmmConfig @51 / PoolState @235`**: exact `8.40 bps` / `0.84 bps` net LP fee.
- **Orca Whirlpool** (`653B`, `3f95d10ce1806309`): exact `protocol_fee_rate / 10_000` denominator → **`3.48 bps`** net LP fee.
- **Meteora DLMM** `LbPair` (`904B`, `210b3162b565b10d`): exact `base_factor × bin_step` + decaying `variable_fee` (`volatility_accumulator`, `filter_period`, `decay_period`, `reduction_factor`) minus protocol share → **`9.324522 bps`** exact 6-decimal parity. Uses **honest TVL-proportional fee dilution** (`$100k ±5%` → `4.202%` share, `~145.5%` Fee APR vs naive `2,215%`), withholds synthetic snapshot bar Sharpe/PSR (`null`), and keeps `computeSingleTickImpact` anchored at honest `localDepthA = TVL / 2 ≈ $1.14M`.
- **Independent Python `Decimal(prec=50)` Oracle** (`oracle/tickproof_quant_oracle.py`): **`107 / 107` parity checks pass (`99` numeric + `8` exact hash/guard checks) with `max_abs_diff = 0`** against TypeScript `decimal.js` (`@tickproof/quant`).

### Pass-2 Adversarial Red-Team Remediation Highlights (`11 P0 + 10 P1`)
- **Cryptographic `ReceiptDrawer` ↔ Blink Memo Parity:** `POST /api/actions/attest/:pool` accepts the client's `receipt_sha256` (`attestation_scope: "view_receipt"`) so the unsigned `86B` SPL Memo v2 wire instruction (`TICKPROOF:v1:<64hex>:<8prefix>`) matches the downloaded RFC-8785 JCS JSON SHA-256 byte-for-byte, verified in the UI via the green `✓ Memo SHA-256 matches JCS receipt` pill.
- **Hardened Snapshot Seal & Fail-Closed Guards:** Golden snapshot JCS SHA-256 (`956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`) is verified at build time (`gen_snapshot_data.mjs`) and at runtime in `verifyAndLoadExternalSnapshot`, which defaults to pinned digest verification (`expectedSha256 = SEED_SNAPSHOT_SHA256 = 956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`) and requires explicit opt-in for canonical self-consistency mode (`computedSha256 === input.snapshot_sha256`). Live execution routes (`GET /api/v1/jupiter/quote` and `POST /api/actions/guard-swap/:pool`) reject `?force_replay=1` (`HTTP 400`), return `HTTP 404 (POOL_NOT_FOUND)` on unknown pools, fail closed with `HTTP 400` on missing/invalid parameters, quarantined/paused pools, mint mismatches, and `amount > U64_MAX`, and fail closed with `HTTP 503` on `SNAPSHOT_REPLAY` or incomplete on-chain RPC state (`?force_replay=1` remains available for read-only views and `POST /api/actions/attest/:pool` Devnet memo demos), with secret redaction on RPC errors. Of the `21` unique Solana Base58 addresses cited in this README, `20` appear verbatim in `fixtures/mainnet_golden_snapshot.json` (the 21st is the canonical SPL Memo v2 program ID `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
- **Byte-Level Decoder & Mint Precision:** Fixed `QQQx` mint vs pool mapping (`Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ` / `GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG`), `CRCLx` mint (`XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1`), Token-2022 TLV `3` (`MintCloseAuthority`, `32B`) & TLV `4` (`ConfidentialTransferMint`, `65B`), and Raydium `tick_spacing` offsets (`AmmConfig @51 / PoolState @235`).
- **Quant & Derivatives Honesty:** Separated exact `ScaledUiAmount` invariance (`|diff_exact| = 0`) from SPL `u64` floor truncation dust, switched Meteora DLMM replay to honest TVL-proportional fee dilution (`4.202%`, `~145.5%` APR) with withheld synthetic Sharpe/PSR, disclosed constant-`L` crossover vs immediate next-tick depth (`$132.20` / `$745.04`), aligned `kraken_futures = 1h` & `paradex = 8h` cadences, classified `17/100` live RWA perps without `rwa_id`, and sorted `MONERO/SOL` (`QUARANTINED`, `unique_traders = 8`) to Row 1.
- **Expanded Regression Suite:** **`+59` new tests (`170 → 229/229 PASS`)** across `@tickproof/quant` (`42`), Python `Decimal(prec=50)` oracle (`107`, `max_abs_diff = 0`), Worker (`61`), and Web (`19`).

---

## How CoinGecko API is Used

TickProof integrates **CoinGecko API** and **GeckoTerminal API** exclusively server-side through the anti-429 `tickproof-edge` Cloudflare Worker (and zero-account `local-proxy/server.mjs`), with **zero API keys ever shipped to or exposed in the browser**:

| Upstream Family | Endpoint & Parameters | Role in TickProof |
|---|---|---|
| **CoinGecko API** | `GET /api/v3/simple/price?ids=...&vs_currencies=usd&include_24hr_change=true` | Trusted USD reference spot anchors (`SOL`, `BTC`, `ETH`, `USDC`) powering dual-side vault valuation (`both_ref_priced`) and `MONERO/SOL` spoof inflation ratios |
| **CoinGecko API** | `GET /api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem` | Hydrates Solana Token-2022 Backed `xStocks` market rows including `sp500-xstock` (`SPYx`) and `nasdaq-xstock` (`QQQx`) spot references (with explicit coin-ID fallback) |
| **CoinGecko API** | `GET /api/v3/coins/markets?vs_currency=usd&category=tokenized-stock` | Hydrates broader tokenized equity universe so EVM `bStocks` (`7` rows) and other tokenized stocks (`8` rows) stay cleanly isolated as cross-venue spot references |
| **CoinGecko API** | `GET /api/v3/derivatives` | Perpetual futures funding rates, basis, open interest, and 24h volume (`100` rows incl. `17/100` live equity/commodity RWA perps classified via `EQUITY_COMMODITY_PERP_SYMBOLS` even when `rwa_id` is omitted; `5` in golden snapshot replay) for simple APR + compounded APY delta-hedge carry |
| **CoinGecko API** | `GET /api/v3/derivatives/exchanges` (+ Pro/detail `/{id}?include_tickers=unexpired`) | Open-interest-ranked venue roster (`15` exchanges) paired with boundary-safe `1h`/`4h`/`8h` funding settlement cadence mapping (`kraken_futures = 1h`, `paradex = 8h`) |
| **GeckoTerminal** | `GET /api/v2/networks/solana/pools/multi/{addrs}?include=base_token,quote_token` | Batched pool TVL, 24h volume, transaction/unique-trader counts, and joined token mint/decimal/`coingecko_coin_id` metadata |
| **GeckoTerminal** | `GET /api/v2/networks/solana/pools/{addr}/ohlcv/hour?aggregate=1&limit=168` | 7-day hourly OHLCV candles for diluted CLMM/DLMM historical fee-vs-LVR replay & CC/Parkinson/Rogers-Satchell volatility |
| **GeckoTerminal** | `GET /api/v2/networks/solana/pools/{addr}/ohlcv/day?aggregate=1&limit=180` | 180-day daily OHLCV candles (`25` full Friday→Monday weekends) eliminating sample starvation in NYSE 65.5h Weekend Gap-VaR & CVaR |
| **GeckoTerminal** | `GET /api/v2/networks/solana/pools/{addr}/trades` | Recent on-chain pool trade stream feeding trader telemetry and pool detail diagnostics |

- **4-Layer Anti-429 Edge Caching**: Because `caches.default` is a silent no-op on unzoned `*.workers.dev` subdomains, `tickproof-edge` layers **(L1)** bounded in-isolate TTL + stale-while-revalidate map, **(L2)** single-flight promise coalescing, **(L3)** native zoneless Workers Cache (`[cache] enabled = true`) + shared Cloudflare KV (`CACHE_KV`) for genuine cross-isolate `HIT_KV` persistence, and **(L4)** token-bucket pacing.
- **3-Tier Server Credential Switching**: Runs zero-config out of the box on keyless **`public`** tier, or upgrades seamlessly via Wrangler secret (`npx wrangler secret put COINGECKO_DEMO_API_KEY` or `COINGECKO_PRO_API_KEY` for `pro-api.coingecko.com/api/v3`, `500 RPM`, supporting Pro `/onchain/pools/megafilter` and `/top_holders`).
- **Strict Provenance Tiers**: Every response stamps `LIVE`, `CACHED`, or honest `SNAPSHOT_REPLAY` (never disguising cached fallback data as live).

Data attribution (per CoinGecko & GeckoTerminal brand guidelines):
- **[Powered by CoinGecko API](https://www.coingecko.com/en/api/)** — market spot references, tokenized-stock categories, and derivatives funding/OI.
- **[On-chain data provided by GeckoTerminal](https://www.geckoterminal.com/)** — Solana DEX pool metrics, OHLCV history, and trades.
- Solana account layouts/TLV extensions are labeled distinctly as **Solana Mainnet RPC**, and swap quotes as **Jupiter Swap API v1**.

---

## How Solana is Used

- **Direct Solana Mainnet RPC Pure-`BigInt` Binary Decoding**: Batched `getMultipleAccounts` (`<= 10` accounts/call) with Anchor discriminator and byte-length verification for:
  - Raydium CLMM `PoolState` (`1544B`, `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK`) & `AmmConfig` (`117B`), `tick_spacing` at `AmmConfig @51 / PoolState @235`
  - Orca `Whirlpool` (`653B`, `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`)
  - Meteora DLMM `LbPair` (`904B`, `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`)
  - SPL Token vault balances read strictly as raw `u64 LE` at byte `@64` (eliminating `uiAmount` double-counting), plus dynamic live ATA rent (`1,488,440` lamports for `165B` SPL / `1,539,240` for `175B` Token-2022).
- **SPL Token-2022 TLV `@166` Extension Parser** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`): Parses Mint TLV streams starting strictly at byte `166` for `TransferFeeConfig` (`1`), `MintCloseAuthority` (`3`, `32B`), `ConfidentialTransferMint` (`4`, `65B`, live on all 5 Backed `xStocks`), `PermanentDelegate` (`12`), `TransferHook` (`14`), `ScaledUiAmountConfig` (`25`, `56B`), and `PausableConfig` (`26`, `33B`).
- **Jupiter Swap API v1 Pre-Trade Quote Guard**: Proxies `api.jup.ag/swap/v1/{quote,swap}` (with `lite-api.jup.ag` fallback; zero dead `quote-api.jup.ag/v6` references), normalizes `priceImpactPct × 10,000` bps, and **fails closed** with `HTTP 400` (`HYGIENE_VETO`) on `QUARANTINED` or `PAUSED_MINT_HALT` pools, `HTTP 400` on `?force_replay=1`, `HTTP 404` (`POOL_NOT_FOUND`) on unknown pools, and `HTTP 503` on `SNAPSHOT_REPLAY` or incomplete RPC state.
- **RFC-8785 JCS SHA-256 Receipts & Exact `86B` SPL Memo v2 Attestation**: Deterministic canonical JSON hashed with SHA-256 (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) carrying payload `TICKPROOF:v1:<64-hex-sha256>:<8-char-pool-prefix>` measured dynamically via `TextEncoder` (**`86` UTF-8 bytes**), verified byte-for-byte between `ReceiptDrawer` and `POST /api/actions/attest/:pool` (`scope: view_receipt`).
- **Solana Actions v2.2.1 (`sRFC 31`) Blinks**: Origin-root `/actions.json`, `/api/actions/attest/:pool`, `/api/actions/guard-swap/:pool`, and XML-escaped sandboxed `/api/actions/icon/:pool.svg` (`Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`). Full `GET`/`HEAD`/`OPTIONS`/`POST` routing, `X-Action-Version: 2.2.1`, CAIP-2 `X-Blockchain-Ids`, and `Access-Control-Expose-Headers`.
- **Wallet Standard Integration**: Zero-custody Phantom / Solflare browser connection returning **100% unsigned transactions**, pinned to `solana:devnet` for zero-cost SPL Memo v2 receipt signing.

---

## Architecture

```mermaid
flowchart LR
    Browser["TickProof React SPA (GitHub Pages / Vite)"] -->|"HTTPS JSON (Zero API Keys)"| Edge["tickproof-edge Worker / local-proxy"]
    Edge --> Cache["4-Layer Cache (L1 SWR + Single-Flight + Workers Cache + KV)"]
    Edge -->|"pro | demo | public"| CG["CoinGecko API v3 (spot, xstocks-ecosystem, tokenized-stock, derivatives)"]
    Edge -->|"multi, ohlcv 168h/180d, trades"| GT["GeckoTerminal API v2"]
    Edge -->|"getMultipleAccounts <= 10 (BigInt)"| RPC["Solana Mainnet / Devnet RPC"]
    Edge -->|"Swap API v1 (Fail-Closed Guard)"| JUP["Jupiter v1 (api.jup.ag / lite-api)"]
    Edge -->|"Cold Upstream Fallback"| Snap["Golden Snapshot Vault (SHA-256 Verified)"]
    Browser --> Quant["@tickproof/quant (decimal.js prec=50)"]
    Oracle["Python Oracle (Decimal prec=50)"] -.->|"107/107 Parity (diff=0)"| Quant
    Wallet["Wallet Standard (Phantom / Solflare)"] -->|"Unsigned Devnet SPL Memo v2 (86B)"| Browser
    Blink["Solana Actions v2.2.1 Clients / dial.to"] -->|"/actions.json + /api/actions/*"| Edge
```

---

## API Surface (13 Endpoints)

Base URL: **`https://tickproof-edge.pulsepm-actions.workers.dev`** (or `http://127.0.0.1:8787` with `local-proxy/server.mjs`). All `:addr` / `:pool` / `account` inputs are validated against strict Base58 `^[1-9A-HJ-NP-Za-km-z]{32,44}$` (`HTTP 400` on invalid input).

| # | Methods | Route | Purpose |
|---:|---|---|---|
| 1 | `GET`, `HEAD` | `/api/v1/health` | Service status, active `cg_tier`, `cache_backend`, `solana_slot`, and `snapshot_sha256` |
| 2 | `GET`, `HEAD` | `/api/v1/overview` | Terminal overview: spot anchors, flagship pools, RWA markets, derivatives summary (`?force_replay=1` supported) |
| 3 | `GET`, `HEAD` | `/api/v1/pool/:addr` | Decoded pure-`BigInt` RPC pool state (`1544B`/`653B`/`904B`), Token-2022 TLV `@166`, and `Q1..Q8` hygiene verdict |
| 4 | `GET`, `HEAD` | `/api/v1/pool/:addr/ohlcv` | Pool OHLCV candles (`?tf=hour&limit=168` or `?tf=day&limit=180`) with clamp disclosure |
| 5 | `GET`, `HEAD` | `/api/v1/pool/:addr/trades` | Recent on-chain pool trades from GeckoTerminal |
| 6 | `GET`, `HEAD` | `/api/v1/compare/spyx` | Side-by-side `SPYx/USDC` `10 bps` vs `1 bps` comparator payload + hourly OHLCV + spot ref |
| 7 | `GET`, `HEAD` | `/api/v1/rwa/markets` | Partitioned Solana Token-2022 `xStocks`, EVM `bStocks` cross-venue refs, other tokenized stocks, NYSE session state |
| 8 | `GET`, `HEAD` | `/api/v1/derivatives` | Perpetual futures funding, basis, OI (`?asset=ALL\|SOL\|BTC\|ETH\|RWA`) + ranked exchange list |
| 9 | `GET`, `HEAD` | `/api/v1/jupiter/quote` | Jupiter Swap API v1 quote (`priceImpactPct × 10,000` bps); **fail-closed `HTTP 400`** on `?force_replay=1` / `QUARANTINED` / `PAUSED_MINT_HALT`, **`HTTP 404` (`POOL_NOT_FOUND`)** on unknown pool, **`HTTP 503`** on `SNAPSHOT_REPLAY` or incomplete RPC |
| 10 | `GET`, `HEAD`, `OPTIONS` | `/actions.json` | Origin-root Solana Actions v2.2.1 (`sRFC 31`) manifest with `X-Action-Version` & `Access-Control-Expose-Headers` |
| 11 | `GET`, `HEAD`, `OPTIONS`, `POST` | `/api/actions/attest/:pool` | Blink metadata & unsigned `86B` SPL Memo v2 receipt tx (`?cluster=devnet\|mainnet`, `?attest_quarantine=1` audit override, `?force_replay=1` allowed for Devnet demos) |
| 12 | `GET`, `HEAD`, `OPTIONS`, `POST` | `/api/actions/guard-swap/:pool` | Pre-trade guarded swap Blink (`disabled: true` on `GET`; `POST` fails closed: **`HTTP 400`** on `?force_replay=1` / quarantined / paused, **`HTTP 404` (`POOL_NOT_FOUND`)** on unknown pool, **`HTTP 503`** on `SNAPSHOT_REPLAY` or incomplete RPC) |
| 13 | `GET`, `HEAD` | `/api/actions/icon/:pool.svg` | XML-escaped dynamic pool risk badge SVG (`CSP: default-src 'none'; sandbox`, `nosniff`) |

---

## Quickstart & Reproducible Verification

### Prerequisites
- Node.js `>= 20` and `npm`
- Python `3.10+` (standard library `decimal` only — zero pip dependencies for `oracle/test_parity.py`)

### 1. Fresh-Clone Install, Build & Verify (Zero API Keys Required)
```bash
git clone https://github.com/Kobflish1/tickproof.git
cd tickproof

# Build @tickproof/quant first (install:all handles quant install+build before web links file:../packages/quant)
npm run install:all && npm run build:all && npm run test:all
```

*(Optional)* Copy `env.example` to `.env` if you want to supply a server-side `COINGECKO_DEMO_API_KEY` or `COINGECKO_PRO_API_KEY`; leaving them blank runs seamlessly in keyless `public` tier.

### 2. Run Locally (Zero Cloudflare Account Required)
```bash
# Terminal 1 — Zero-account local Node proxy mirroring all 13 Worker routes on :8787
npm run proxy:local

# Terminal 2 — Vite dev server pointing strictly at local proxy
npm run dev:web
```
Open `http://127.0.0.1:5173`.

### 3. Run All 229 Automated Tests + Independent Python Oracle Parity
```bash
npm run test:all
npm run typecheck:all
```

### 4. Run Live Edge Smoke, Dual-Viewport Playwright QA & Security Scan
```bash
# 23-check live Cloudflare Worker smoke test (CORS, KV cache, Blinks, Meteora 9.324522 bps, MONERO veto)
npm run smoke:edge

# Security, key-exposure & zero-direct-upstream scan (exits 0)
npm run qa:security

# Dual-viewport Playwright visual QA (1440x900@2x + 390x844@2x, requires playwright-core in qa/ + Chrome)
cd qa && npm install && cd ..
npm run build:web:prod
npm run qa:visual

# Live GitHub Pages smoke audit (read-only, does not overwrite docs/screenshots/)
npm run qa:visual:live
```

### 5. Deploy Cloudflare Worker (Optional Self-Hosting)
```bash
cd worker
# Create your own KV namespace ID in wrangler.toml, then optionally attach secrets:
# npx wrangler secret put COINGECKO_PRO_API_KEY
# npx wrangler secret put JUPITER_API_KEY
npm run deploy
```

---

## Verification Summary

| Suite / Gate | Command | Verified Result | Notes |
|---|---|---:|---|
| **Core Quant (`@tickproof/quant`)** | `npm run test:quant` | **42 / 42 PASS** | `decimal.js` `prec=50`, raw base64 RPC buffers, `SPYx`/`NVDAx` exact invariance + `u64` floor dust, `Q1..Q8` zero-FP & partial-null dual-ref hygiene |
| **Python Oracle Parity** | `npm run test:oracle` | **107 / 107 PASS** | `99` numeric + `8` exact hash/guard checks; **`max_abs_diff = 0`** (exact 50-digit parity) |
| **Edge Worker (`tickproof-edge`)** | `npm run test:worker` | **61 / 61 PASS** | `cache` (6), `solanaRpc` binary/TLV decoders (18), router/Actions/fail-closed execution/RPC completeness/symmetric allowlist/receipt parity (37) |
| **Web Adapters & Guardrails** | `npm run test:web` | **19 / 19 PASS** | Strict 4-tab cap, 9 flagship pools, catalog mint parity, TLV `3`/`4`, Meteora dilution, memo parity, null-crossover dominance, severity pills, `tsc --noEmit` 0 errors |
| **Total Automated Unit / Parity Tests** | `npm run test:all` | **229 / 229 PASS** | `+59` regression tests (`170 → 229`), 0 skips, 0 failures |
| **Live Edge Smoke Probe** | `npm run smoke:edge` | **23 / 23 PASS** | `0 WARN, 0 FAIL` on Worker `6cfbb199-70b4-4e8d-8925-16906dbd0e56` (`479.52 KiB` / `159.49 KiB` gzip, KV `beb78b1f327e430687735ad00c527c39`) |
| **Playwright Dual-Viewport Visual QA** | `npm run qa:visual` | **PASS (0 errors)** | `1440×900@2x` & `390×844@2x`: `0` console/page/HTTP errors, `0px` overflow, min font `12px`, min WCAG contrast **`6.05:1`** (`0` AA failures), `0` internal codenames, matched `ReceiptDrawer` ↔ Blink Memo SHA-256 pill + `ConfidentialTransferMint` TLV `4` + `MONERO/SOL` Row 1 & HTTP `400` veto + `SPYx` Jupiter v1 HTTP `200` + `TLV 26` pause toggle |
| **Security & Leak Scan** | `npm run qa:security` | **PASS (0 findings)** | `126` files scanned: `0` leaked keys/tokens, `0` dead `quote-api.jup.ag/v6`, `0` direct upstream calls in `web/src/` & `web/dist/` |

---

## Repository Structure

```text
tickproof/
├── packages/quant/       # Pure TypeScript Decimal(prec=50) math, fee decoders, LVR, RWA, hygiene & JCS receipts
├── oracle/               # Independent Python Decimal(prec=50) reference oracle & 107-check parity runner
├── fixtures/             # Timestamped, SHA-256 verified live Solana Mainnet & CoinGecko golden snapshot
├── worker/               # Cloudflare Worker anti-429 edge proxy, RPC decoders, Jupiter v1 & Actions v2.2.1 Blinks
├── local-proxy/          # Zero-account Node.js local proxy mirroring all 13 Worker routes
├── web/                  # React 18 + Vite 6 + Tailwind v4 institutional 4-view terminal UI
├── qa/                   # Live edge smoke probe, Playwright dual-viewport QA, and security boundary scanner
├── docs/screenshots/     # 1440x900@2x desktop & 390x844@2x mobile visual QA screenshots
├── env.example           # Clean zero-secret environment variable template
├── package.json          # Root convenience test, build, dev & QA scripts
└── LICENSE               # MIT License
```

---

## Disclaimer

TickProof is independent, open-source, read-only analytical research software. All on-chain transaction previews are 100% unsigned for explicit user review and default to zero-cost Solana Devnet memo attestations. Nothing in this repository or live terminal constitutes financial, investment, tax, or legal advice, nor any endorsement by or affiliation with CoinGecko, GeckoTerminal, Backed Finance, Raydium, Orca, Meteora, or Jupiter.
