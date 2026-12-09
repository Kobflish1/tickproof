# TickProof — Submission Packet

**Proof before every price.**

Verify real Solana liquidity, xStock multipliers, and net LP fees before you trade.

![TickProof machined aluminum counterweight poster](media/tickproof_v2_poster_1280x720.webp)

---

## Executive Summary

TickProof is a deterministic Solana DEX microstructure assay instrument and guarded Solana Actions (`Blinks v2.2.1`) service powered by the CoinGecko API, GeckoTerminal market feeds, and direct Solana binary RPC account parsing.

Standard pool aggregators frequently present misleading TVL totals, ignore Token-2022 dividend multipliers on tokenized equities, and quote gross headline fees rather than actual net LP capture. TickProof resolves all three gaps with shared `50`-digit decimal math verified to exact numerical agreement against a Python reference implementation, while enforcing fail-closed swap vetoes on quarantined spoof pools.

- **Public Web App**: `https://kobflish1.github.io/tickproof/` (static relative `./` base, offline-first deterministic replay)
- **Public Edge Worker**: `https://tickproof-edge.pulsepm-actions.workers.dev` (key-isolated proxy, `13` frozen routes, `0` browser API keys)
- **Repository**: `https://github.com/Kobflish1/tickproof`
- **Pinned Mainnet Snapshot**: `2026-12-05T15:53:01Z` · Solana Slot `477,834,446` · Epoch `1106` · `414,042` bytes · `22` provenance sources

---

## Headline Verified Discoveries

1. **4,087,317x Liquidity Spoof Quarantined (`MONERO/SOL`, Mainnet Pool)**
   - Headline reported pool reserve: **`$1,776,460,783.52`**
   - Verified anchor-side vault reserve: **`$217.31` single-side SOL reserve (`3.991070538 SOL × $54.45`) → `$434.63` (`2×` symmetric two-sided anchor estimate)**
   - Single-vault supply concentration: **`99.8154%`** (`99.8%` of total token supply held inside one pool vault)
   - Unique 24h traders: **`8`** (`23` buys, `27` sells, pool age `2.06` days)
   - Outcome: Quarantined under flags `Q1–Q5`; guarded swap actions fail closed with `HTTP 400 HYGIENE_VETO`.

2. **Token-2022 Scaled-UI Multiplier Sign Flip (`NVDAx`, `SPYx`, `QQQx`)**
   - Raw DEX feeds omit the Token-2022 `Scaled-UI` corporate-action multiplier stored past byte offset `166` (multiplicative scaling: `(raw / m − ref) / ref`).
   - **NVDAx/USDC (`10 bps`)**: `m = 1.002820` (`28.20 bps` phantom premium) flips apparent **`+20.30 bps`** premium to a **`-7.88 bps`** discount below CoinGecko spot (`$132.25`).
   - **SPYx/USDC (`10 bps` & `1 bps`)**: `m = 1.007474` removes **`74.74 bps`** phantom premium (`+120.30 -> +45.22 bps` and `+100.27 -> +25.34 bps`).
   - **QQQx/USDC (`10 bps`)**: `m = 1.003456` removes **`34.56 bps`** phantom premium (`+50.15 -> +15.54 bps`).

3. **Exact Single-Tick CLMM Venue Crossover (`SPYx/USDC` `1 bps` vs `10 bps`)**
   - The `1 bps` pool clears **`4.98x`** more 24h volume (`$1.89M` vs `$379.9k`) on **`8.14x`** thinner TVL (`$238.6k` vs `$1.94M`).
   - Exact buy-side crossover occurs at **`$70,564.03`** (`69.53 bps` total cost).
   - Curves terminate strictly at physical RPC vault exhaustion (**`$202,002.17`** gross buy wall on `1 bps`; **`$1,040,330.26`** on `10 bps`), never extrapolating phantom ticks.

4. **Raw Binary Fee Decoding Across Three Solana Venues**
   - **Raydium CLMM** (`1,544 B`, `0xf7ede3f5d7c3de46`): `10 bps` gross -> **`8.4000 bps`** net LP (`1 bps` -> **`0.8400 bps`** net LP).
   - **Orca Whirlpool** (`653 B`, `0x3f95d10ce1806309`): `4 bps` gross -> **`3.4800 bps`** net LP (`$230.32M` 24h vol, `14,698` unique traders).
   - **Meteora DLMM** (`904 B`, `0x210b3162b565b10d`): `10.00 + 0.36058` decayed variable fee -> **`9.324522 bps`** net LP (bin step `10`, active ID `-2916`).

5. **Cross-Venue Perpetual Funding & Delta-Hedge Lab**
   - `59` deterministic replay contracts (`100` indexed across `15` exchanges, `5` RWA perp references).
   - Alias-normalized exchange filters prevent silent misses; unmapped funding cadences are never annualized speculatively.
   - Whalley-Wilmott asymptotic rebalance calculator anchored to SOL spot (`$54.45`).

6. **Verifiable Solana Actions (`Blinks v2.2.1`) & `86`-Byte SPL Memo v2**
   - Clean pools prepare unsigned, deterministic `86`-byte `TICKPROOF:v1:<sha256>:<pool8>` attestation memos (pending wallet signature) hashed via RFC 8785 JCS + Web Crypto SHA-256.
   - Browser-side verification re-hashes the verbatim `414,042`-byte mainnet snapshot directly in client memory.

---

## Deliverable Index

| Deliverable | Path | Format / Details |
| --- | --- | --- |
| Production Web SPA | `web/dist/` | Static Vite + React + TypeScript bundle (`./` relative base, self-hosted `OFL-1.1` fonts, `0` CDNs) |
| Launch Film (Captioned) | `docs/media/tickproof_v2_launch_captioned_1080p60.mp4` | `1920x1080 @ 60 fps`, `75.00 s`, H.264 High@4.2 BT.709, AAC `256k` `48 kHz`, `-16.0 LUFS` |
| Launch Film (Clean Master) | `docs/media/tickproof_v2_launch_clean_1080p60.mp4` | Identical video/audio stream without burned captions |
| WebVTT Subtitles | `docs/media/tickproof_v2_launch.vtt` | `12` synchronized cues, pure ASCII punctuation |
| Launch Poster | `docs/media/tickproof_v2_poster_1280x720.webp` | `1280x720` WebP & PNG companion |
| Open Graph Social Card | `docs/media/tickproof_v2_og_1200x630.webp` | `1200x630` WebP & PNG companion |
| Video Thumbnail | `docs/media/tickproof_v2_youtube_thumb_1280x720.jpg` | `1280x720` progressive JPEG (`92 KB`, well under `2 MB`) |
| Curated Screenshots | `docs/screenshots/01..08_*.png` | `6` desktop (`1440x900`) + `2` mobile (`390x844`) captures |
| Architecture Spec | `docs/ARCHITECTURE.md` | Package graph, `13`-route Worker contract, byte layouts |
| Verification Guide | `docs/VERIFICATION.md` | `254/254` tests, `107/107` 50-digit oracle parity, Web Crypto replay |
| License Attributions | `docs/ATTRIBUTIONS.md` | Full CoinGecko, font, music, foley, IR, and library credits |

---

## Reproducible Judge Walkthrough (Under 3 Minutes)

1. **Assay View (`#/`)**: Review the counterweight readout showing `MONERO/SOL` reporting **`$1.78B`** against **`$217.31` single-side SOL reserve (`3.991070538 SOL × $54.45`) → `$434.63` (`2×` symmetric two-sided anchor estimate)**. Switch tabs across `TVL Assay`, `xStock Basis Flip`, and `SPYx Curve`.
2. **Quarantined Pool Dossier (`#/pool/EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp`)**: Inspect the active-tick slice, `Q1–Q5` quarantine flags, and click **Open Blink Drawer -> Guarded Swap** to verify the fail-closed `HYGIENE_VETO` refusal.
3. **xStocks & Weekend Gap (`#/xstocks`)**: Toggle `Raw DEX`, `Scaled-UI`, and `Both` on the Basis Waterfall to observe `NVDAx` flip from **`+20.30 bps`** to **`-7.88 bps`**, alongside the NYSE session status rail and Token-2022 mint byte anatomy (`0..166+`).
4. **SPYx Fee-Tier Duel (`#/compare`)**: Slide the Vernier caliper across **`$5k Retail`**, **`$70,564 Crossover`**, **`$198k Spot Vault0`**, **`$202k Gross Wall`**, and **`$500k Block`** to inspect exact physical vault exhaustion.
5. **Perp Funding & Carry (`#/carry`)**: Adjust LP capital, hedge ratio, and range bounds while filtering `59` contracts by underlying (`ALL`, `SOL`, `BTC`, `ETH`, `RWA`) and exchange.
6. **Verify & Receipts (`#/verify`)**: Inspect `GET /api/v1/health`, `/actions.json`, the `13`-route replay guard table, SPL/Token-2022 ATA rent exemption (`1,488,440` vs `1,539,240` lamports), and copy an exact `86`-byte SPL Memo v2 attestation.

---

## Quality & Security Summary

- **`254 / 254`** verified tests (`210` core + `44` web: `42` quant + `107` Python 50-digit oracle parity + `61` Worker + `44` Web SPA), zero skipped tests.
- **`0`** browser API keys, **`0`** third-party font CDNs, **`0`** console/page errors across desktop and mobile views.
- Full CoinGecko API and open-media license compliance documented in `docs/ATTRIBUTIONS.md`.

<details>
<summary>Cryptographic Provenance Digests</summary>

- Canonical snapshot payload: `956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`
- Fixture file (`fixtures/mainnet_golden_snapshot.json`, `414,042 B`): `5356d494d89699d8dd8d5e05a685ecf257bafdf7316ed5b82d82cb8cefae3cfd`
- Oracle (`oracle/tickproof_quant_oracle.py`): `bac22054d7bf94bd99370da0c144d148ded98e18f9a981a1152b8c535305c4cb`
- Edge config (`worker/wrangler.toml`): `a832ff3f25d47948f1837ad10b88aebc0d3c6a92012d0aa139963d1f1caa46cb`

</details>
