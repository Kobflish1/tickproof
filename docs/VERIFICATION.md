# TickProof Verification & Parity Guide

Every quantitative claim in the TickProof web application, launch film, and documentation can be reproduced locally offline against the pinned `414,042`-byte mainnet snapshot (`fixtures/mainnet_golden_snapshot.json`).

## Full Test Matrix (`254 / 254` Verified Tests: `210` Core + `44` Web, `0` Skips)

| Layer | Command | Tests | Notes |
| --- | --- | --- | --- |
| `@tickproof/quant` | `npm --prefix packages/quant test` | `42 / 42` | Binary account decoding, CLMM quotes, Token-2022 TLV parser, hygiene rules, fee splits |
| Python Reference Oracle | `python3 oracle/test_parity.py` | `107 / 107` | Independent `50`-digit Python decimal verification; max absolute diff = **`0`** |
| Cloudflare Edge Worker | `npm --prefix worker test` | `61 / 61` | 13-route API contract, SWR cache, `HYGIENE_VETO`, Solana Actions `v2.2.1` |
| Web SPA | `npm --prefix web run test` | `44 / 44` | Route matrix, normalizers, Heckbert nice ticks, vault exhaustion, RWA spread, Memo v2, render smoke |
| TypeScript Strict Check | `npm --prefix web run typecheck` | `0` errors | `tsc --noEmit -p tsconfig.json` |

### Anchor-Reserve TVL Formula (`MONERO/SOL`)

For pools where only one token carries a canonical spot reference price, TickProof computes a symmetric two-sided anchor TVL estimate (`2 × single-side anchor reserve`). On quarantined mainnet pool `MONERO/SOL` (`EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp`), vault0 holds **`3.991070538 SOL`** (`3,991,070,538` lamports) at **`$54.45`**, giving **`$217.31` single-side SOL reserve (`3.991070538 SOL × $54.45`) → `$434.63` (`2×` symmetric two-sided anchor estimate)** against **`$1,776,460,783.52`** headline reported reserves (`4,087,317.19x` inflation).

### Dual SPL Memo v2 Digest Scopes

Both `#/verify` and the interactive Blink Drawer output exact `86`-byte UTF-8 `TICKPROOF:v1:<sha256>:<pool8>` memos over RFC 8785 JCS JSON. Their digests intentionally differ by payload scope: `#/verify` computes the **Pool Verification Memo SHA-256** (8 core pool state fields), while the Blink Drawer computes the **Blink Attestation Memo SHA-256** (12 fields adding `actions_version`, `attest_quarantine`, `scaled_ui_multiplier`, and `tradable`).

## Production Bundle Hygiene

```bash
npm run build:web:prod
```

- Relative Vite base (`./`) ensures all JS, CSS, self-hosted `.ttf` fonts, bespoke art, and golden fixtures resolve correctly under subpath deployments (`https://kobflish1.github.io/tickproof/`).
- Zero API keys or tokens appear in `web/dist/`.
- Zero external font CDN links (`Zilla Slab`, `Hanken Grotesk`, and `Fragment Mono` are self-hosted locally in `web/public/fonts/`).
- Zero native `<select>` or `<input type="range">` controls (replaced by accessible custom `OpticalSelect` and `VernierSlider` components).

## Browser-Side Snapshot Verification

1. Navigate to **Verify (`#/verify`)**.
2. Inspect the pinned mainnet metadata (`Slot 477,834,446`, `Epoch 1106`, `2026-12-05T15:53:01Z`).
3. Verify the verbatim `414,042`-byte snapshot directly via Web Crypto `crypto.subtle.digest("SHA-256", bytes)`.

## Live Edge Health Check

```bash
curl -sS https://tickproof-edge.pulsepm-actions.workers.dev/api/v1/health
```

Expected pinned fields:
- `"ok": true`
- `"service": "tickproof-edge"`
- `"cg_tier": "public"`
- `"solana_slot": 477834446`
- `"actions_version": "2.2.1"`

## Media Technical Verification

```bash
ffprobe -v error -show_streams -show_format docs/media/tickproof_v2_launch_captioned_1080p60.mp4
```

- Video: `1920x1080`, `60 fps`, `75.00 s` (`4,500` frames), H.264 High Profile Level `4.2`, BT.709 color tags (`colorspace=bt709`, `color_primaries=bt709`, `color_transfer=bt709`, `yuv420p` limited TV range, `faststart`).
- Audio: `48 kHz` stereo AAC (`256 kbps`), integrated loudness **`-16.0 LUFS`**, true peak **`-2.54 dBTP`**, loudness range **`5.5 LU`**.
- Captions: Synchronized `12`-cue WebVTT (`docs/media/tickproof_v2_launch.vtt`) using pure ASCII hyphens (`0` `U+2011` codepoints); burned light editorial scrim maintains high WCAG contrast with zero dark pill overlays on light frames.

<details>
<summary>Pinned SHA-256 Verification Digests</summary>

- Canonical snapshot payload: `956278c93485efbe0d74d8867e0add858208513c6c0ec4ee383f0c989bb1f4b4`
- `fixtures/mainnet_golden_snapshot.json`: `5356d494d89699d8dd8d5e05a685ecf257bafdf7316ed5b82d82cb8cefae3cfd`
- `oracle/tickproof_quant_oracle.py`: `bac22054d7bf94bd99370da0c144d148ded98e18f9a981a1152b8c535305c4cb`
- `worker/wrangler.toml`: `a832ff3f25d47948f1837ad10b88aebc0d3c6a92012d0aa139963d1f1caa46cb`

</details>
