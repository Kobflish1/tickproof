# Third-Party Attributions & Licenses

TickProof is distributed under the [MIT License](../LICENSE). The project incorporates and credits the following market data services, open-licensed typefaces, public-domain recordings, audio samples, acoustic impulse responses, and open-source software tools.

## Market Data & Blockchain Sources

- **CoinGecko API** — Spot reference prices, 24-hour market changes, tokenized equity reference tickers, and cross-venue perpetual futures funding data (`Powered by CoinGecko API`, [coingecko.com/en/api](https://www.coingecko.com/en/api)).
- **GeckoTerminal** — Solana DEX pool metadata, 168-hour OHLCV candles, transaction/trader counts, and recent swap logs ([geckoterminal.com](https://www.geckoterminal.com/)).
- **Solana Mainnet RPC** — Raw binary account state for Raydium CLMM, Orca Whirlpool, Meteora DLMM, Token-2022 mints, and SPL token vaults (pinned snapshot at slot `477,834,446`, epoch `1106`, `2026-12-05T15:53:01Z`).

## Typefaces (Self-Hosted, Zero External CDNs)

All fonts are licensed under the **SIL Open Font License 1.1 (`OFL-1.1`)** with no Reserved Font Name restrictions:

- **Zilla Slab** (`regular`, `medium`, `semibold`, `bold`, `italic`) — Mozilla / Typotheque (`OFL-1.1`).
- **Hanken Grotesk** (`variable`, `italic-variable`) — Hanken Design Co. (`OFL-1.1`).
- **Fragment Mono** (`regular`, `italic`) — Wei Huang (`OFL-1.1`).

## Launch Film Audio Assets

| Asset | Creator / Source | License | Notes |
| --- | --- | --- | --- |
| *Nocturne in E-flat major, Op. 55, No. 2* | Frédéric Chopin; recorded via Musopen ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Frederic_Chopin_-_nocturne_no._2_in_e_flat_major,_op._55.ogg), OTRS ticket `2008012110017088`) | **Public Domain (`PD`)** | Native `64 BPM` (`12/8`) live acoustic solo grand piano excerpt (`270.90–345.90 s`, resolving closing coda) |
| Interface & mechanical click foley samples | Kenney Vleugels (`kenney.nl`) | **`CC0-1.0`** | Subtle low-passed optical and mechanical detent foley synchronized to UI interactions |
| Acoustic Room Impulse Response (`THK Audiolab P1`) | Tim Lübeck, Johannes M. Arend, and Christoph Pörschmann — TH Köln (Audio Group), DOI `10.5281/zenodo.5031335` | **`CC-BY-4.0`** | Shared band-limited studio room acoustic convolution (`240 Hz – 4.8 kHz`) across narration, foley, and piano |

### Required `CC-BY-4.0` Notice (TH Köln Impulse Response)

> The acoustic room impulse response (`THK Audiolab P1`) is provided by **Tim Lübeck, Johannes M. Arend, and Christoph Pörschmann** (TH Köln — University of Applied Sciences), licensed under **Creative Commons Attribution 4.0 International (`CC-BY-4.0`)**, DOI: [10.5281/zenodo.5031335](https://doi.org/10.5281/zenodo.5031335). Band-limiting (`240 Hz – 4.8 kHz`) and wet-return gain scaling were applied for audio mastering.

## Open-Source Libraries & Tooling

- **React**, **Vite**, **TypeScript**, **Vitest**, **Lucide Icons** (`MIT` / `ISC`)
- **Decimal.js** (`MIT`) — Arbitrary-precision decimal arithmetic in `@tickproof/quant`
- **Cloudflare Workers / Wrangler** (`MIT` / `Apache-2.0`)
- **FFmpeg** (`LGPL` / `GPL`), **Playwright** (`Apache-2.0`)
- **Kokoro-82M v1.0** (`hexgrad`, `Apache-2.0`, `af_heart` + `af_bella` voices via `mlx-audio` / `Misaki`) & **faster-whisper (`small.en`)** (`MIT`) — Local neural voice synthesis & transcript verification for the launch film master
