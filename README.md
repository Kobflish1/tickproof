# TickProof

**Proof before every price.**

Verify real Solana liquidity, xStock multipliers, and net LP fees before you trade.

[Live Application](https://kobflish1.github.io/tickproof/) · [Watch Launch Film (1080p60)](docs/media/tickproof_v2_launch_captioned_1080p60.mp4) · [Submission Packet](docs/SUBMISSION_PACKET.md) · [Architecture](docs/ARCHITECTURE.md) · [Verification](docs/VERIFICATION.md)

![TickProof machined aluminum counterweight balance instrument for Solana pool verification](docs/media/tickproof_v2_poster_1280x720.webp)

> Deterministic Solana DEX microstructure workstation and guarded Solana Actions (Blinks) service. Powered by CoinGecko API, GeckoTerminal market pools, and raw Solana binary RPC accounts with zero browser API keys.

---

## Why TickProof Exists

Headline liquidity feeds frequently misprice thin Solana pools and tokenized equities. TickProof weighs raw on-chain vault balances, decodes Token-2022 corporate-action multipliers at byte offset `166+`, parses exact fee tiers from binary accounts across three DEX programs, and refuses spoofed swaps before a wallet ever signs.

### Key Mainnet Findings (Pinned Slot `477,834,446`, `2026-12-05T15:53:01Z`)

| Finding | Naive Headline Feed | TickProof Verified Assay | Impact |
| --- | --- | --- | --- |
| **MONERO/SOL** (quarantined mainnet pool) | `$1,776,460,783.52` TVL | **`$217.31`** single-side SOL reserve (`3.991070538 SOL × $54.45`) → **`$434.63`** (`2×` symmetric two-sided anchor estimate) | **`4,087,317.19x` inflated** — quarantined (`Q1–Q5` veto, `8` unique 24h traders) |
| **NVDAx/USDC** (`10 bps`) | `+20.30 bps` raw basis | **`-7.88 bps`** scaled-UI basis (`m = 1.002820`) | **Sign flip** (`28.20 bps` phantom dividend premium removed) |
| **SPYx/USDC** (`10 bps` / `1 bps`) | `+120.30` / `+100.27 bps` | **`+45.22`** / **`+25.34 bps`** (`m = 1.007474`) | **`74.74 bps`** phantom premium removed from raw quotes |
| **QQQx/USDC** (`10 bps`) | `+50.15 bps` raw basis | **`+15.54 bps`** (`m = 1.003456`) | **`34.56 bps`** phantom premium removed |
| **SPYx** `1 bps` vs `10 bps` | Lower fee assumed cheaper | Crossover at **`$70,564.03`** (`69.53 bps` total cost) | `1 bps` clears **`4.98x`** volume on **`8.14x`** thinner TVL; vault exhausts at **`$202,002.17`** |
| **3-DEX Net LP Fees** | Gross headline fee | **`8.40` / `3.48` / `9.324522 bps`** net to LPs | Decoded directly from Raydium CLMM (`1,544 B`), Orca Whirlpool (`653 B`), Meteora DLMM (`904 B`) |

---

## Visual Tour

| Assay Overview (`1440x900`) | Pool Liquidity Workbench (`1440x900`) |
| --- | --- |
| ![Assay overview showing MONERO/SOL $1.78B reported TVL versus $434.63 trusted 2x symmetric anchor estimate](docs/screenshots/01_hero_1440x900.png) | ![SPYx/USDC 10 bps concentrated liquidity range and 168-hour OHLCV replay](docs/screenshots/02_pool_dossier_1440x900.png) |

| SPYx 1 bps vs 10 bps Duel (`1440x900`) | Token-2022 xStocks Basis Waterfall (`1440x900`) |
| --- | --- |
| ![SPYx single-tick slippage duel capped at physical vault exhaustion](docs/screenshots/03_spyx_duel_1440x900.png) | ![Raw DEX versus Scaled-UI basis waterfall highlighting the NVDAx sign flip](docs/screenshots/04_rwa_gap_1440x900.png) |

| Perpetual Funding & Delta Hedge (`1440x900`) | Receipt Verification & Blinks (`1440x900`) |
| --- | --- |
| ![Cross-venue perpetual funding carry and Whalley-Wilmott rebalance calculator](docs/screenshots/05_derivatives_1440x900.png) | ![Solana Actions discovery rules and 86-byte SPL Memo v2 receipt generator](docs/screenshots/06_verify_blink_1440x900.png) |

Mobile layouts (`390x844`): [Mobile Assay](docs/screenshots/07_mobile_hero_390x844.png) · [Mobile Pool Dossier](docs/screenshots/08_mobile_pool_390x844.png)

---

## Launch Film & Media Suite

- **Captioned Master (`1080p60`, H.264 High@4.2 BT.709, 48 kHz AAC 256k)**: [tickproof_v2_launch_captioned_1080p60.mp4](docs/media/tickproof_v2_launch_captioned_1080p60.mp4) (`75.00 s`, smooth light editorial scrim captions)
- **Clean Master (`1080p60`, no burned subtitles)**: [tickproof_v2_launch_clean_1080p60.mp4](docs/media/tickproof_v2_launch_clean_1080p60.mp4)
- **WebVTT Captions**: [tickproof_v2_launch.vtt](docs/media/tickproof_v2_launch.vtt)
- **Key Art**: [Poster (1280x720 WebP)](docs/media/tickproof_v2_poster_1280x720.webp) · [Open Graph Card (1200x630 WebP)](docs/media/tickproof_v2_og_1200x630.webp) · [Video Thumbnail (1280x720 JPEG, 92 KB)](docs/media/tickproof_v2_youtube_thumb_1280x720.jpg)

---

## Core Capabilities

1. **Counterweight TVL Hygiene (`Q1–Q8`)** — Cross-checks reported pool reserves against physical anchor-side SOL/USDC vault balances (`2×` symmetric two-sided anchor estimate when only one side carries a canonical reference price), volume-to-TVL anomalies, pool maturity, unique traders, and supply concentration.
2. **Token-2022 Scaled-UI Multiplier Decoder** — Parses base SPL mints (`0..81`), padding (`82..164`), account marker byte `165`, and byte `166+` TLV extensions (`Scaled-UI Multiplier`, `Pausable Mint`, `Permanent Delegate`, `Transfer Hook`) across `25` Solana xStocks, `7` EVM bStocks refs, and `8` additional tokenized stock refs.
3. **Exact Single-Tick CLMM Exhaustion & Crossover** — Computes exact `50`-digit decimal single-tick execution impact capped strictly at physical RPC vault reserves (`$202,002.17` gross buy wall on SPYx `1 bps`) without fabricating post-exhaustion ticks.
4. **Cross-Venue Perpetual Funding & Delta-Hedge Lab** — Normalizes `59` deterministic replay contracts (`100` indexed across `15` exchanges, `5` RWA perp refs) with cadence-aware APR/APY calculation and Whalley-Wilmott rebalance bands.
5. **Guarded Solana Actions (Blinks v2.2.1) & SPL Memo v2** — Refuses swaps on quarantined pools (`HTTP 400 HYGIENE_VETO`) and prepares unsigned `86`-byte RFC 8785 JCS SHA-256 `TICKPROOF:v1:...` memos for clean pools (pending wallet approval).
6. **Offline Deterministic Replay + Key-Isolated Edge Worker** — Loads the embedded `414,042`-byte mainnet snapshot instantly offline, or switches cleanly to the Cloudflare Worker edge with zero CoinGecko API keys exposed in the browser.

---

## Quick Start

```bash
# Install dependencies across workspace packages
npm install

# Run full verification suite (254/254 checks: quant, oracle parity, worker, web)
npm --prefix packages/quant test
python3 oracle/test_parity.py
npm --prefix worker test
npm --prefix web run test

# Type-check and build relative-base production SPA (./)
npm --prefix web run typecheck
npm run build:web:prod
```

Configure optional edge API keys in Worker secrets only (see [env.example](env.example) and [worker/.dev.vars.example](worker/.dev.vars.example)). The browser bundle ships with zero API keys and zero external font CDNs.

---

## Verified Test Coverage (`254 / 254` Verified Tests: `210` Core + `44` Web)

- **`@tickproof/quant`**: `42 / 42` deterministic TypeScript math tests
- **Python Reference Oracle (`oracle/tickproof_quant_oracle.py`)**: `107 / 107` parity checks (`50`-digit Python decimal arithmetic, max absolute diff `0`)
- **Cloudflare Edge Worker (`worker/`)**: `61 / 61` API contract, cache, hygiene veto, and Solana Actions v2.2.1 tests
- **Web SPA (`web/`)**: `44 / 44` component, route, normalizer, Heckbert tick, CLMM exhaustion, RWA attribution, and SPL Memo v2 tests

<details>
<summary>Cryptographic Snapshot &amp; Core Artifact Digests (Click to expand)</summary>

| Artifact | Purpose | SHA-256 |
| --- | --- | --- |
| Canonical replay snapshot payload | Slot `477,834,446`, Epoch `1106`, `2026-12-05T15:53:01Z` | `956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4` |
| `fixtures/mainnet_golden_snapshot.json` | Verbatim `414,042`-byte golden fixture file | `5356d494d89699d8dd8d5e05a685ecf257bafdf7316ed5b82d82cb8cefae3cfd` |
| `oracle/tickproof_quant_oracle.py` | 50-digit Python `Decimal` reference oracle | `bac22054d7bf94bd99370da0c144d148ded98e18f9a981a1152b8c535305c4cb` |
| `worker/wrangler.toml` | Cloudflare Worker edge configuration | `a832ff3f25d47948f1837ad10b88aebc0d3c6a92012d0aa139963d1f1caa46cb` |

</details>

---

## Documentation & Attributions

- [docs/SUBMISSION_PACKET.md](docs/SUBMISSION_PACKET.md) — Executive summary, deliverables, and reproducible judge walkthrough
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System design, 13-route Worker contract, and binary RPC byte layouts
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — Parity proof methodology, replay verification, and security guarantees
- [docs/ATTRIBUTIONS.md](docs/ATTRIBUTIONS.md) — Full CoinGecko API, font (`OFL-1.1`), music (`PD`), sample (`CC0-1.0`), impulse response (`CC-BY-4.0`), and tool licenses

**Data Attribution**: Spot prices, historical OHLCV candles, derivatives funding feeds, and pool references are powered by [CoinGecko API](https://www.coingecko.com/en/api) and [GeckoTerminal](https://www.geckoterminal.com/). Acoustic room impulse responses by Tim Lübeck, Johannes M. Arend, and Christoph Pörschmann (TH Köln, `CC-BY-4.0`, DOI `10.5281/zenodo.5031335`). See [docs/ATTRIBUTIONS.md](docs/ATTRIBUTIONS.md) for complete credits.

Licensed under the [MIT License](LICENSE).
