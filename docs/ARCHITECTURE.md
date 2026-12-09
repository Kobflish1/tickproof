# TickProof Architecture

TickProof separates deterministic quantitative computation, raw Solana binary decoding, key-isolated CoinGecko edge ingestion, and static client rendering into four strict layers.

## Monorepo Layout

```text
coingecko_long_tail_trading/
├── packages/quant/     # Shared exact Decimal TypeScript math, binary decoders & hygiene engine
├── oracle/             # Independent Python 50-digit decimal reference calculator & parity suite
├── worker/             # Cloudflare Worker edge API (key-isolated proxy, SWR cache, Blinks v2.2.1)
├── local-proxy/        # Optional local development proxy forwarding CoinGecko & Solana RPC
├── fixtures/           # Verbatim 414,042-byte pinned Solana mainnet golden snapshot
├── web/                # Static React + TypeScript + Vite SPA (./ relative base, zero API keys)
└── docs/               # Screenshots, 1080p60 launch film suite, specifications & attributions
```

## Design Principles

1. **Zero Browser Secrets** — CoinGecko API credentials remain exclusively on the Cloudflare Worker edge. The static web bundle can be hosted on any static origin (such as GitHub Pages under a subpath via `./` relative paths) without exposing keys.
2. **Deterministic Offline Replay First** — The SPA bootstraps directly from the pinned mainnet golden snapshot (`2026-12-05T15:53:01Z`, slot `477,834,446`, epoch `1106`), then optionally fetches fresh data from the Worker when the user toggles `Live` mode.
3. **Exact Precision Math** — Critical AMM calculations (single-tick CLMM slippage, vault exhaustion bounds, crossover sizing, Token-2022 basis adjustment, net LP fee ratios, funding carry annualization) use `50`-digit decimal arithmetic matched against `oracle/tickproof_quant_oracle.py` (`107 / 107` parity checks, max absolute error `0`).
4. **Strict Physical Boundaries** — Single-tick CLMM quotes never traverse unhydrated `TickArray` PDAs and never extrapolate past physical RPC vault balances (`$202,002.17` gross buy wall on SPYx `1 bps`).

## On-Chain Binary Decoders

| Program / Account | Size (Bytes) | 8-Byte Anchor Discriminator / Marker | Key Decoded Fields |
| --- | --- | --- | --- |
| **Raydium CLMM Pool** | `1,544` | `f7ede3f5d7c3de46` | `sqrtPriceX64`, `liquidity`, `ammConfig` PDA, gross/protocol/fund fee split (`84%` net LP) |
| **Orca Whirlpool** | `653` | `3f95d10ce1806309` | `feeRate`, `protocolFeeRate` (`87%` net LP), `sqrtPrice`, `liquidity` |
| **Meteora DLMM Pair** | `904` | `210b3162b565b10d` | `binStep` (`10`), `activeId` (`-2916`), `baseFactor`, decayed `volatilityAccumulator` (`90%` net LP) |
| **Token-2022 Mint** | `166+` | Byte `165 == 1` (`AccountType::Mint`) | TLV stream: `Scaled-UI Multiplier`, `Pausable Mint`, `Permanent Delegate`, `Transfer Hook` |

### Token-2022 ATA Rent-Exemption Reference

- Classic SPL Token ATA (`165 B`): **`1,488,440` lamports**
- Token-2022 ATA (`175 B` with extension header): **`1,539,240` lamports**

## Edge Worker 13-Route Contract

The Cloudflare Worker (`tickproof-edge`) serves read-only market assays and sRFC-31 / Solana Actions `v2.2.1` endpoints backed by L1 stale-while-revalidate caching, single-flight coalescing, and KV snapshot storage.

- **Three-Way `?force_replay=1` Matrix**:
  - *Not Needed*: diagnostic/discovery endpoints (`/api/v1/health`, `/actions.json`) always return deterministic metadata.
  - *Eligible (`GET`)*: overview, pool dossier, OHLCV, trades, SPYx compare, xStocks RWA matrix, derivatives funding, and provenance routes return the pinned replay payload when `?force_replay=1` is supplied.
  - *Forbidden (`POST`)*: `POST /api/actions/guard-swap/:pool` never appends `?force_replay=1`; quarantined pools fail closed with `HTTP 400 HYGIENE_VETO`.

## Hygiene Quarantine Rules (`Q1–Q8`)

| Code | Rule | Trigger Example in Pinned Snapshot |
| --- | --- | --- |
| `Q1` | Anchor reserve inflation (`reported / trusted`) | `MONERO/SOL`: `$1,776,460,783.52` reported vs **`$217.31`** single-side SOL reserve (`3.991070538 SOL × $54.45`) → **`$434.63`** (`2×` symmetric two-sided anchor estimate; `4,087,317.19x`) |
| `Q2` | Volume-to-TVL ratio anomaly | `MONERO/SOL` (`0.00027` 24h turnover) |
| `Q3` | Immature pool with extreme headline TVL | `MONERO/SOL` (`2.057` days old, `$1.78B` reported) |
| `Q4` | Low unique 24h trader count | `MONERO/SOL` (`8` unique traders) |
| `Q5` | Single-vault supply concentration | `MONERO/SOL` |
| `Q6` | Issuer-regulated tokenized equity (`Token-2022`) | All `6` flagship xStocks (informational, tradable) |
| `Q7` | Emergency mint pause active | None paused in pinned snapshot |
| `Q8` | Transfer fee / hook warning | Normalized uniformly across quant and Worker layers |

## SPL Memo v2 Attestation Format

For clean or regulated-tradable pools, TickProof canonicalizes the assay receipt using RFC 8785 JSON Canonicalization Scheme (JCS), hashes UTF-8 bytes via Web Crypto `SHA-256`, and constructs an exact `86`-byte UTF-8 memo targeting `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`:

```text
TICKPROOF:v1:<64-char lowercase sha256 hex>:<first 8 chars of pool address>
```

Two distinct canonical payload scopes are explicitly labeled in the UI:
- **Pool Verification Memo SHA-256 (`#/verify`, 8-field core receipt)**: canonicalizes `captured_at_utc`, `hygiene_status`, `net_lp_fee_bps`, `pool`, `reported_tvl_usd`, `snapshot_sha256`, `solana_slot`, and `trusted_tvl_usd`.
- **Blink Attestation Memo SHA-256 (Blink Drawer, 12-field action receipt)**: extends the 8 core pool fields with `actions_version`, `attest_quarantine`, `scaled_ui_multiplier`, and `tradable`, producing a distinct deterministic SHA-256 tailored to interactive Solana Actions attestations.
